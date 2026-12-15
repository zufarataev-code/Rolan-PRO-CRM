import { randomBytes, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";

import { decryptBankSecret, encryptBankSecret } from "@/features/bank/crypto";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

import {
  isTeamChat,
  personalTelegramChat,
  linkTelegramChat,
  readTelegramUpdate,
  TELEGRAM_REPLIES,
  TELEGRAM_SHARE_PHONE_BUTTON,
  TELEGRAM_TOKEN_PATTERN,
  telegramChatsOf,
  telegramTeam,
} from "./core";

/**
 * The team's Telegram bot, on the server (owner, 2026-12-10: «нам нужно подключить сейчас бота Telegram для
 * уведомлений»). The owner pastes the BotFather token once in Настройки → Telegram; it is stored encrypted
 * (the same envelope as the Stripe key) and never goes back to a browser. TELEGRAM_BOT_TOKEN on the server wins.
 * An employee is linked by pressing «Отправить мой номер» in the bot: the phone is matched to his card.
 */

const WORKSPACE_ID = "primary";
const TELEGRAM_TIMEOUT_MS = 15000;
type Row = Record<string, unknown>;

export type TelegramSummary = {
  configured: boolean;
  source: "server" | "crm" | null;
  /** «rolanpro_crm_bot» — for the link the team opens. */
  bot: string | null;
  /** Does Telegram deliver the team's messages to the CRM (the «Отправить мой номер» button)? */
  webhook: boolean;
  linked: number;
  personalLinked: boolean;
};

async function settingsRow() {
  return prisma.telegramSettings.findUnique({ where: { settings_id: "primary" } }).catch(() => null);
}

export async function getTelegramToken(): Promise<string | null> {
  const fromEnv = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (fromEnv) return fromEnv;
  try {
    const row = await settingsRow();
    return row ? decryptBankSecret(row.token_encrypted) : null;
  } catch (error) {
    console.error("[Telegram] bot token from CRM settings is unreadable", error instanceof Error ? error.message : error);
    return null;
  }
}

async function workspacePayload() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
  const raw = workspace?.payload;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Row) : null;
}

export async function getTelegramSummary(viewerIds: readonly string[] = []): Promise<TelegramSummary> {
  const row = await settingsRow();
  const fromEnv = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  const configured = fromEnv || Boolean(row);
  const connected = configured ? telegramTeam(await workspacePayload()).filter(personalTelegramChat) : [];
  const linked = new Set(connected.map((user) => user.telegramChatId)).size;
  const personalLinked = connected.some((user) => viewerIds.includes(user.id));
  return { configured, source: fromEnv ? "server" : row ? "crm" : null, bot: row?.bot_username ?? null, webhook: Boolean(row?.webhook_secret), linked, personalLinked };
}

async function telegramCall(token: string, method: string, body: Row, fetchImpl: typeof fetch = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TELEGRAM_TIMEOUT_MS);
  try {
    const response = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const json = (await response.json().catch(() => null)) as { ok?: boolean; description?: string; result?: Row } | null;
    return json?.ok ? { ok: true as const, result: json.result ?? {} } : { ok: false as const, error: json?.description || `Telegram HTTP ${response.status}` };
  } catch (error) {
    // Never the URL: it carries the token.
    return { ok: false as const, error: error instanceof Error && error.name === "AbortError" ? "Telegram не ответил за 15 секунд." : "Нет связи с Telegram." };
  } finally {
    clearTimeout(timer);
  }
}

function webhookUrl() {
  const base = getEnv().appUrl.replace(/\/$/, "");
  return /^https:\/\//.test(base) && !/localhost|127\.0\.0\.1/.test(base) ? `${base}/api/webhooks/telegram` : null;
}

/** The owner saved the token: check it with Telegram, store it encrypted, point Telegram at the CRM. */
export async function saveTelegramToken(input: unknown, userId: string, fetchImpl: typeof fetch = fetch) {
  const token = String(input ?? "").trim();
  if (!TELEGRAM_TOKEN_PATTERN.test(token)) throw new Error("Это не токен бота. Нужен токен из @BotFather вида 123456789:AA…");
  const me = await telegramCall(token, "getMe", {}, fetchImpl);
  if (!me.ok) throw new Error(`Telegram не принял токен: ${me.error}`);
  const bot = String(me.result.username ?? "").slice(0, 64);
  const secret = randomBytes(24).toString("base64url");
  const url = webhookUrl();
  const hooked = url ? await telegramCall(token, "setWebhook", { url, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true }, fetchImpl) : { ok: false as const, error: "no public address" };
  const data = { token_encrypted: encryptBankSecret(token), bot_username: bot, webhook_secret: hooked.ok ? secret : "", updated_by: userId };
  await prisma.telegramSettings.upsert({ where: { settings_id: "primary" }, create: { settings_id: "primary", ...data }, update: data });
  return getTelegramSummary();
}

export async function clearTelegramToken(fetchImpl: typeof fetch = fetch) {
  const token = await getTelegramToken();
  if (token) await telegramCall(token, "deleteWebhook", {}, fetchImpl);
  await prisma.telegramSettings.deleteMany({ where: { settings_id: "primary" } });
  return getTelegramSummary();
}

/** One message to one chat. Never throws; `{ ok: false, error }` when Telegram is not connected or refuses. */
export async function sendTelegramMessage(chatId: string, html: string, extra: Row = {}, fetchImpl: typeof fetch = fetch) {
  const token = await getTelegramToken();
  if (!token) return { ok: false as const, error: "Telegram не подключён." };
  const chat = String(chatId ?? "").trim();
  if (!chat || !html.trim()) return { ok: false as const, error: "Нет получателя или текста." };
  return telegramCall(token, "sendMessage", { chat_id: chat, text: html.slice(0, 4000), parse_mode: "HTML", disable_web_page_preview: true, ...extra }, fetchImpl);
}

/** A message from a CRM screen: only to a chat of the team, so the CRM cannot be used to write to strangers. */
export async function sendTelegramToTeamChat(chatId: unknown, html: unknown) {
  const chat = String(chatId ?? "").trim();
  const text = String(html ?? "");
  if (!isTeamChat(await workspacePayload(), chat)) return { ok: false as const, error: "Этот Chat ID не привязан ни к одному сотруднику." };
  return sendTelegramMessage(chat, text);
}

/** The same notice to several employee cards (each person once). Never throws. */
export async function sendTelegramToUsers(userIds: Iterable<string>, html: string) {
  try {
    if (!(await getTelegramToken())) return { sent: 0, failed: 0 };
    const chats = telegramChatsOf(await workspacePayload(), userIds);
    const results = await Promise.all(chats.map((chat) => sendTelegramMessage(chat, html)));
    return { sent: results.filter((item) => item.ok).length, failed: results.filter((item) => !item.ok).length };
  } catch (error) {
    console.error("[Telegram] team notice failed", error instanceof Error ? error.message : error);
    return { sent: 0, failed: 0 };
  }
}

export async function telegramWebhookSecretMatches(header: string | null) {
  const row = await settingsRow();
  const expected = Buffer.from(row?.webhook_secret ?? "");
  const given = Buffer.from(header ?? "");
  return expected.length > 0 && expected.length === given.length && timingSafeEqual(expected, given);
}

/** Writes the chat into the employee's card(s), with the workspace revision check so nobody's save is lost. */
async function linkEmployeeChat(phone: string, chatId: string) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const result = linkTelegramChat(raw as Row, phone, chatId);
    if (!result) return null;
    // A shared company number is not proof that two different employees own this chat.
    // Multiple roles belonging to one active account are fine.
    const cardIds = result.linked.map((card) => card.id);
    const accounts = await prisma.user.findMany({
      where: { is_active: true, legacy_user_ids: { hasSome: cardIds } },
      select: { legacy_user_ids: true },
    });
    if (accounts.length !== 1 || !cardIds.every((id) => accounts[0].legacy_user_ids.includes(id))) return null;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: result.payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return result.linked;
  }
  return null;
}

/** A message to the bot: «/start» shows the button, the shared own phone links the employee. Never throws. */
export async function handleTelegramUpdate(update: unknown) {
  try {
    const incoming = readTelegramUpdate(update);
    if (!incoming) return;
    if (!incoming.privateChat) {
      if (/^\/start/.test(incoming.text)) await sendTelegramMessage(incoming.chatId, TELEGRAM_REPLIES.groupChat);
      return;
    }
    const button = { reply_markup: { keyboard: [[{ text: TELEGRAM_SHARE_PHONE_BUTTON, request_contact: true }]], resize_keyboard: true, one_time_keyboard: true } };
    const message = (update as { message?: Row }).message ?? {};
    if (incoming.ownPhone) {
      const linked = await linkEmployeeChat(incoming.ownPhone, incoming.chatId);
      await sendTelegramMessage(
        incoming.chatId,
        linked ? TELEGRAM_REPLIES.linked(linked.map((user) => user.name)) : TELEGRAM_REPLIES.unknownPhone(incoming.chatId),
        linked ? { reply_markup: { remove_keyboard: true } } : button,
      );
      return;
    }
    if (message.contact) {
      await sendTelegramMessage(incoming.chatId, TELEGRAM_REPLIES.notOwnPhone, button);
      return;
    }
    await sendTelegramMessage(incoming.chatId, TELEGRAM_REPLIES.start(incoming.firstName), button);
  } catch (error) {
    console.error("[Telegram] update failed", error instanceof Error ? error.message : error);
  }
}
