import type { NextRequest } from "next/server";

import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { applyEmployeeDirectory, loadDirectoryMembers } from "@/features/team/directory";

/**
 * Owner, 2026-12-22: a manager sees his plan, his stages and what he earned. The state endpoint hides the
 * installers' pay from managers, so a manager's browser counted the profit of his projects too high. The
 * count runs here, over the whole workspace, and only the signed-in manager's own numbers leave the server.
 */
export async function myPayResponse(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.MANAGER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const from = new Date(request.nextUrl.searchParams.get("from") ?? "");
  const to = new Date(request.nextUrl.searchParams.get("to") ?? "");
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to < from) {
    return apiError(400, "invalid_period", "A valid period is required.");
  }
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
  if (!workspace) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  const { session } = auth;
  // The same employee cards as the state endpoint: PostgreSQL decides who is who; a preview writes nothing.
  const members = await loadDirectoryMembers((workspace.payload as { users?: unknown }).users ?? [], { persist: !session.preview });
  const viewerMembers = session.preview
    ? members.map((member) => (member.userId === session.user.user_id ? { ...member, roles: session.roles } : member))
    : members;
  let result: Record<string, unknown>;
  try {
    result = runCrmEngine<Record<string, unknown>>(
      applyEmployeeDirectory(workspace.payload as Record<string, unknown>, viewerMembers),
      {
        legacyUserIds: members.find((member) => member.userId === session.user.user_id)?.legacyUserIds ?? session.user.legacy_user_ids ?? [],
        role: "manager",
        timeZone: request.nextUrl.searchParams.get("tz") ?? undefined,
      },
      { model: "myPay", from: from.toISOString(), to: to.toISOString() },
    );
  } catch (error) {
    console.error("[crm-shell] my pay calculation failed", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать зарплату.");
  }
  if (result.error) return apiError(409, String(result.error), "К вашему входу не привязаны условия оплаты менеджера.");
  const response = apiSuccess(result);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
