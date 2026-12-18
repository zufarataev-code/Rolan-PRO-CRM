import { NextRequest } from "next/server";

import { MANAGER_ROLES } from "@/features/sales/api";
import { startLeadCall } from "@/features/zadarma/lead-calls";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

/**
 * «Позвонить» in the lead card (Owner, 2026-12-17). Answers how the call goes: `callback` — Zadarma is ringing
 * the manager's Zadarma app and will connect the client; `dial` — the device dials `phone` itself (tel:).
 * Either way the tap is written to the lead's history.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead call denied.");
  const { leadId } = await context.params;
  try {
    const body = (await request.json().catch(() => null)) as { dial?: unknown } | null;
    const start = await startLeadCall(auth.session, leadId, { dialOnly: body?.dial === true });
    if (!start) return apiError(404, "not_found", "Лид не найден.");
    return apiSuccess(start);
  } catch (error) {
    return apiError(400, "lead_call_failed", error instanceof Error ? error.message : "Не удалось начать звонок.");
  }
}
