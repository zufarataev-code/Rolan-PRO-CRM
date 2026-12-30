import { NextRequest } from "next/server";

import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { buildLeadAccessWhere, getRecordManagerScope, isLeadUuid } from "@/features/sales/access";
import { MANAGER_ROLES } from "@/features/sales/api";
import { finishLeadCallback, readLeadCallback, scheduleLeadCallback } from "@/features/sales/lead-callback";
import { parseCallbackInput } from "@/features/sales/lead-callback-core";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

async function visibleLead(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return { error: apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead call-back denied.") } as const;
  const { leadId } = await context.params;
  if (!isLeadUuid(leadId)) return { error: apiError(404, "not_found", "Лид не найден.") } as const;
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(auth.session);
  const lead = await prisma.lead.findFirst({ where: buildLeadAccessWhere(leadId, scope), select: { lead_id: true } });
  if (!lead) return { error: apiError(404, "not_found", "Лид не найден.") } as const;
  return { lead, session: auth.session } as const;
}

/** «Перезвонить» in the lead card (Owner, 2026-12-26): when, what the client said, his status then. */
export async function GET(request: NextRequest, context: RouteContext) {
  const found = await visibleLead(request, context);
  if ("error" in found) return found.error;
  return apiSuccess({ callback: await readLeadCallback(found.lead.lead_id) });
}

/** Marks the call-back: `{ quick: "tomorrow" | "3d" | "week" | "month" }` or `{ at: "2026-12-30T10:00" }`, and `note`. */
export async function POST(request: NextRequest, context: RouteContext) {
  const found = await visibleLead(request, context);
  if ("error" in found) return found.error;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = parseCallbackInput(body ?? {}, new Date());
  if ("error" in parsed) return apiError(400, "invalid_callback", parsed.error);
  const result = await scheduleLeadCallback({ leadId: found.lead.lead_id, at: parsed.at, note: parsed.note, actor: found.session.user });
  if (result.status === "not_found") return apiError(404, "not_found", "Лид не найден.");
  return apiSuccess({ callback: await readLeadCallback(found.lead.lead_id), task: result.task });
}

/** `?outcome=done` — called back; `?outcome=cleared` — the pause is taken off. */
export async function DELETE(request: NextRequest, context: RouteContext) {
  const found = await visibleLead(request, context);
  if ("error" in found) return found.error;
  const outcome = request.nextUrl.searchParams.get("outcome") === "done" ? "done" : "cleared";
  const result = await finishLeadCallback({ leadId: found.lead.lead_id, actorUserId: found.session.user.user_id, outcome });
  return apiSuccess({ status: result.status, callback: null });
}
