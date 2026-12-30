import { NextRequest } from "next/server";

import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { buildLeadAccessWhere, getRecordManagerScope, isLeadUuid } from "@/features/sales/access";
import { MANAGER_ROLES } from "@/features/sales/api";
import { leadTouchSummary } from "@/features/sales/lead-touch-chain";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type RouteContext = { params: Promise<{ leadId: string }> };

export const dynamic = "force-dynamic";

/** «Касания» in the lead card: every message and call to the client, and where the 15-touch chain stands. */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Lead touches denied.");
  const { leadId } = await context.params;
  if (!isLeadUuid(leadId)) return apiError(404, "not_found", "Лид не найден.");
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(auth.session);
  const visible = await prisma.lead.findFirst({ where: buildLeadAccessWhere(leadId, scope), select: { lead_id: true } });
  if (!visible) return apiError(404, "not_found", "Лид не найден.");
  const summary = await leadTouchSummary(visible.lead_id);
  if (!summary) return apiError(404, "not_found", "Лид не найден.");
  return apiSuccess(summary);
}
