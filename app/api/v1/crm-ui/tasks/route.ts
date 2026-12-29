import type { NextRequest } from "next/server";

import { crmShellResponse, CRM_SHELL_ROLES } from "@/features/crm-shell/server";
import { readTaskForm, saveOfficeTask } from "@/features/crm-shell/task-form-server";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  if (params.get("form") === "1") {
    const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
    if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
    const result = await readTaskForm({
      userId: auth.session.user.user_id,
      legacyUserIds: auth.session.user.legacy_user_ids ?? [],
      roles: auth.session.roles,
      preview: Boolean(auth.session.preview),
      taskId: params.get("id") ?? "",
      query: params.get("q") ?? "",
    });
    if (!result.ok) return apiError(result.status, "task_form", result.message);
    return apiSuccess(result.data);
  }
  return crmShellResponse(request, { model: "tasks" });
}

/** Writes one task into the same `db.tasks` list the «Задачи» section already uses. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, CRM_SHELL_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) return apiError(400, "invalid_payload", "Нужно название задачи.");
  const result = await saveOfficeTask({
    legacyUserIds: auth.session.user.legacy_user_ids ?? [],
    roles: auth.session.roles,
    actorUserId: auth.session.user.user_id,
    preview: Boolean(auth.session.preview),
    body,
  });
  if (!result.ok) return apiError(result.status, "task_save", result.message);
  return apiSuccess(result.data);
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}
