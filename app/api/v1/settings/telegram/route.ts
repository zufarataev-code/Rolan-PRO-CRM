import { NextRequest } from "next/server";

import { clearTelegramToken, saveTelegramToken } from "@/features/telegram/service";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";

/** The owner connects or removes the team's Telegram bot. The status for everyone is `/api/v1/telegram/status`. */
export async function PUT(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner sets the Telegram bot.");
  const body = (await request.json().catch(() => null)) as { token?: string } | null;
  try {
    return apiSuccess(await saveTelegramToken(body?.token, auth.session.user.user_id));
  } catch (error) {
    return apiError(400, "invalid_telegram_token", error instanceof Error ? error.message : "Не удалось подключить бота.");
  }
}

export async function DELETE(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Only the owner removes the Telegram bot.");
  return apiSuccess(await clearTelegramToken());
}
