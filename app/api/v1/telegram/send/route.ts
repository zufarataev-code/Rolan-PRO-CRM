import { NextRequest } from "next/server";

import { LEGACY_WORKSPACE_VIEW_ROLES } from "@/features/legacy-crm/api";
import { sendTelegramToTeamChat } from "@/features/telegram/service";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/**
 * The working CRM's Telegram notices (project status, task reminders, «принял замер») go out here: the bot
 * token stays on the server, and the message goes only to a chat linked to an employee card.
 */
export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, LEGACY_WORKSPACE_VIEW_ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Telegram is for the team.");
  if (auth.session.preview) return apiError(403, "preview_read_only", "Просмотр глазами сотрудника — только чтение.");
  const body = (await request.json().catch(() => null)) as { chat_id?: unknown; text?: unknown } | null;
  const text = typeof body?.text === "string" ? body.text : "";
  if (!text.trim() || text.length > 4000) return apiError(400, "invalid_payload", "Нужен текст до 4000 знаков.");
  const result = await sendTelegramToTeamChat(body?.chat_id, text);
  return apiSuccess(result.ok ? { ok: true } : { ok: false, error: result.error });
}
