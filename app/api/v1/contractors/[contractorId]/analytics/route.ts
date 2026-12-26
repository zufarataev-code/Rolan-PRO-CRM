import { NextRequest } from "next/server";

import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { prisma } from "@/lib/db";
import { contractorAnalytics, contractorPeriod } from "@/features/contractors/analytics";
import { clampPeriodOffset, isProjectPeriodUnit } from "@/features/crm-shell/project-period";
import { CONTRACTOR_ROLES, getContractor } from "@/features/contractors/service";

export const dynamic = "force-dynamic";

type Context = { params: Promise<{ contractorId: string }> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Read-only works for one hired contractor. Nothing on the project is changed. */
export async function GET(request: NextRequest, context: Context) {
  const auth = await requireRequestSession(request, CONTRACTOR_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Contractor directory access denied.");
  const { contractorId } = await context.params;
  if (!UUID.test(contractorId)) return apiError(404, "not_found", "Подрядчик не найден.");
  const contractor = await getContractor(contractorId);
  if (!contractor) return apiError(404, "not_found", "Подрядчик не найден.");
  const asked = request.nextUrl.searchParams.get("period");
  const mode = isProjectPeriodUnit(asked) ? asked : "week";
  const shift = clampPeriodOffset(Number(request.nextUrl.searchParams.get("shift")));
  const period = contractorPeriod(mode, shift);
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as { orders?: unknown }) : null;
  return apiSuccess({ contractor, period: mode, shift, ...contractorAnalytics(payload?.orders, contractor, period) });
}
