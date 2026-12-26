import { NextRequest } from "next/server";

import { MANAGER_ROLES } from "@/features/sales/api";
import { markCallbackDone, readDueCallbacks } from "@/features/sales/callback-tasks";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

function legacyIdsOf(user: { legacy_user_ids?: string[] | null }) {
  return (user.legacy_user_ids ?? []).filter((id) => typeof id === "string" && id.trim());
}

/** «Пора перезвонить» (Owner, 2026-12-26): the call-backs of the person signed in whose time has come. */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Call-backs denied.");
  return apiSuccess({ items: await readDueCallbacks(legacyIdsOf(auth.session.user)) });
}

/** `{ taskId }` — the manager called back. */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, MANAGER_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Call-backs denied.");
  const body = (await request.json().catch(() => null)) as { taskId?: unknown } | null;
  const taskId = typeof body?.taskId === "string" ? body.taskId.trim() : "";
  if (!taskId) return apiError(400, "invalid_task", "Нет задачи.");
  const result = await markCallbackDone({ taskId, legacyIds: legacyIdsOf(auth.session.user), actorUserId: auth.session.user.user_id });
  if (result.status === "not_found") return apiError(404, "not_found", "Задача не найдена.");
  if (result.status === "forbidden") return apiError(403, "forbidden", "Это не ваша задача.");
  if (result.status === "busy") return apiError(409, "busy", "CRM сейчас сохраняет другие изменения, попробуйте ещё раз.");
  return apiSuccess({ status: result.status });
}
