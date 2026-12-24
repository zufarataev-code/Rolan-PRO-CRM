import { handleTelegramUpdate, telegramWebhookSecretMatches } from "@/features/telegram/service";

/** Telegram delivers the team's messages to the bot here. The secret header is the one set with the webhook. */
export async function POST(request: Request) {
  if (!(await telegramWebhookSecretMatches(request.headers.get("x-telegram-bot-api-secret-token")))) {
    return new Response("Forbidden", { status: 403 });
  }
  const update = await request.json().catch(() => null);
  await handleTelegramUpdate(update);
  // Always 200: Telegram retries anything else, and a retry of a handled message would answer twice.
  return Response.json({ ok: true });
}
