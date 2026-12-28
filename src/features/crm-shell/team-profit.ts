import type { NextRequest } from "next/server";

import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { applyEmployeeDirectory, loadDirectoryMembers } from "@/features/team/directory";
import { teamProfitForViewer } from "@/features/crm-shell/team-profit-view";

/**
 * Owner, 2026-12-28 (call): a manager sees the profit of his project, counted by the CRM itself from the film,
 * the crew and the materials. The state endpoint hides those costs from a manager's browser, so the count runs
 * here over the whole workspace, for a project this person may see the money of, and only the totals leave.
 */
export async function teamProfitResponse(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const projectId = String(request.nextUrl.searchParams.get("projectId") ?? "").trim();
  if (!projectId || projectId.length > 120) return apiError(400, "invalid_project", "A project id is required.");
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
  if (!workspace) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  const { session } = auth;
  const members = await loadDirectoryMembers((workspace.payload as { users?: unknown }).users ?? [], { persist: !session.preview });
  const viewerMembers = session.preview
    ? members.map((member) => (member.userId === session.user.user_id ? { ...member, roles: session.roles } : member))
    : members;
  const owner = session.roles.includes(ROLE_CODES.OWNER);
  let result: Record<string, unknown>;
  try {
    result = runCrmEngine<Record<string, unknown>>(
      applyEmployeeDirectory(workspace.payload as Record<string, unknown>, viewerMembers),
      {
        legacyUserIds: members.find((member) => member.userId === session.user.user_id)?.legacyUserIds ?? session.user.legacy_user_ids ?? [],
        role: owner ? "owner" : "manager",
      },
      { model: "teamProfit", projectId },
    );
  } catch (error) {
    console.error("[crm-shell] team profit calculation failed", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать прибыль проекта.");
  }
  if (result.error === "not_found") return apiError(404, "not_found", "Проект не найден.");
  if (result.error) return apiError(403, String(result.error), "Деньги этого проекта вам не видны.");
  const response = apiSuccess(teamProfitForViewer(result));
  response.headers.set("Cache-Control", "no-store");
  return response;
}
