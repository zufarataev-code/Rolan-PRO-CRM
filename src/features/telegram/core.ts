/**
 * Telegram for the team (owner, 2026-12-10: «нам нужно подключить сейчас бота Telegram для уведомлений»).
 * Pure helpers: no database, no network. The bot token lives on the server only (encrypted, see service.ts);
 * the browser never holds it — the working CRM used to keep it in its settings, where the server blanks it on
 * every save, so nothing was ever sent.
 */

import { stripMoney } from "@/features/push/events";

const MONEY = /\$|USD|доллар|dollar/i;

/** A BotFather token: «123456789:AA…». */
export const TELEGRAM_TOKEN_PATTERN = /^\d{6,12}:[A-Za-z0-9_-]{30,64}$/;

export type TelegramTeamUser = { id: string; name: string; role: string; phone: string; telegramChatId: string; active: boolean };

type Row = Record<string, unknown>;

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

/** The employee cards of the working CRM, as Telegram needs them. */
export function telegramTeam(payload: Row | null | undefined): TelegramTeamUser[] {
  return rows(payload?.users).map((user) => ({
    id: String(user.id ?? ""),
    name: String(user.name ?? "").trim() || "Сотрудник",
    role: String(user.role ?? ""),
    phone: String(user.phone ?? ""),
    telegramChatId: String(user.telegramChatId ?? "").trim(),
    active: user.active !== false && user.archived !== true,
  })).filter((user) => user.id);
}

/** The last ten digits of a phone: «+1 (818) 555-01-00» and «8185550100» are one number. */
export function phoneKey(value: unknown) {
  const digits = String(value ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

/** The active employee card with this phone. Two cards with one phone — the office one first (owner, manager). */
export function teamUserByPhone(payload: Row | null | undefined, phone: unknown) {
  const key = phoneKey(phone);
  if (!key) return null;
  const order = ["owner", "manager", "sales", "measurer", "installer"];
  const matches = telegramTeam(payload).filter((user) => user.active && phoneKey(user.phone) === key);
  matches.sort((a, b) => (order.indexOf(a.role) + 1 || 99) - (order.indexOf(b.role) + 1 || 99));
  return matches[0] ?? null;
}

/**
 * Writes the chat into every active card with this phone (one person can have an owner card and a measurer
 * card). Returns the changed payload and the cards, or null when no card has the phone.
 */
export function linkTelegramChat<T extends Row>(payload: T, phone: unknown, chatId: string | number) {
  const key = phoneKey(phone);
  const chat = String(chatId).trim();
  if (!key || !/^-?\d{3,20}$/.test(chat)) return null;
  const next = structuredClone(payload) as T;
  const linked: { id: string; name: string }[] = [];
  for (const user of rows(next.users)) {
    if (user.active === false || user.archived === true || phoneKey(user.phone) !== key) continue;
    user.telegramChatId = chat;
    linked.push({ id: String(user.id ?? ""), name: String(user.name ?? "").trim() || "Сотрудник" });
  }
  return linked.length ? { payload: next, linked } : null;
}

/** Chats of the given cards, each chat once (a person with two cards gets one message). */
export function telegramChatsOf(payload: Row | null | undefined, userIds: Iterable<string>) {
  const wanted = new Set(Array.from(userIds).map(String));
  return Array.from(new Set(telegramTeam(payload).filter((user) => user.active && wanted.has(user.id) && user.telegramChatId).map((user) => user.telegramChatId)));
}

/** Is this chat one of the team's? The CRM sends only to its own people. */
export function isTeamChat(payload: Row | null | undefined, chatId: unknown) {
  const chat = String(chatId ?? "").trim();
  return Boolean(chat) && telegramTeam(payload).some((user) => user.telegramChatId === chat);
}

const OFFICE_CARDS = new Set(["owner", "manager", "sales"]);
/**
 * What this chat may read. A chat that belongs to no office card (an installer, a measurer) never gets the
 * client's page with the prices or a sum, whatever the page that asked for the message wrote: a CRM tab left
 * open from before an update keeps sending the old text.
 */
export function textForTeamChat(payload: Row | null | undefined, chatId: unknown, html: string) {
  const chat = String(chatId ?? "").trim();
  if (telegramTeam(payload).some((user) => user.active && user.telegramChatId === chat && OFFICE_CARDS.has(user.role))) return html;
  return html
    .replace(/<a\s[^>]*href=["'][^"']*\/proposal\/[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, "")
    .replace(/https?:\/\/[^\s"'<>]*\/proposal\/[^\s"'<>]*/gi, "")
    .split("\n").map((line) => (MONEY.test(line) ? stripMoney(line) : line)).join("\n")
    .replace(/\n{3,}/g, "\n\n").trim();
}

/** Text for Telegram's HTML mode: the three characters it reads as markup. */
export function telegramEscape(value: unknown) {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** «🔔 <b>Title</b>» and the text under it, cut to what one Telegram message holds. */
export function telegramNotice(title: string, message: string) {
  return `🔔 <b>${telegramEscape(title.trim())}</b>\n${telegramEscape(message.trim())}`.slice(0, 3900);
}

export type TelegramIncoming = {
  chatId: string;
  /** Only a private chat with the bot links a person: a group has no single owner. */
  privateChat: boolean;
  text: string;
  /** The phone the person shared with the button — Telegram vouches that it is their own. */
  ownPhone: string;
  firstName: string;
};

/** What the bot needs from an update; null for anything that is not a message to the bot. */
export function readTelegramUpdate(update: unknown): TelegramIncoming | null {
  const message = (update as { message?: Row } | null)?.message;
  if (!message || typeof message !== "object") return null;
  const chat = message.chat as Row | undefined;
  const from = message.from as Row | undefined;
  const contact = message.contact as Row | undefined;
  if (!chat || chat.id === undefined || chat.id === null) return null;
  // A forwarded contact card of somebody else carries another user_id (or none): it links nobody.
  const ownPhone = contact && from && contact.user_id !== undefined && String(contact.user_id) === String(from.id) ? String(contact.phone_number ?? "") : "";
  return {
    chatId: String(chat.id),
    privateChat: chat.type === "private",
    text: typeof message.text === "string" ? message.text.trim().slice(0, 500) : "",
    ownPhone,
    firstName: String(from?.first_name ?? "").trim().slice(0, 60),
  };
}

export const TELEGRAM_SHARE_PHONE_BUTTON = "📱 Отправить мой номер";

/** The bot's answers to the team (Russian: the team's language). */
export const TELEGRAM_REPLIES = {
  start: (firstName: string) =>
    `Здравствуйте${firstName ? `, ${firstName}` : ""}! Это бот уведомлений Rolan PRO CRM.\n\nНажмите кнопку «${TELEGRAM_SHARE_PHONE_BUTTON}» внизу — я найду вашу карточку сотрудника по номеру и буду присылать сюда уведомления CRM.`,
  linked: (names: string[]) => `Готово, ${names[0]}. Уведомления Rolan PRO CRM теперь приходят сюда. Кто работает на монтаже, получит здесь свои заказ-наряды: адрес, время и размеры.`,
  unknownPhone: (chatId: string) =>
    `Этого номера нет в карточках сотрудников CRM. Попросите владельца вписать ваш телефон в вашу карточку («Команда») и нажмите кнопку ещё раз.\n\nВаш Chat ID: ${chatId}`,
  notOwnPhone: `Нужен ваш собственный номер. Нажмите кнопку «${TELEGRAM_SHARE_PHONE_BUTTON}» внизу — пересланный контакт не подходит.`,
  groupChat: "Напишите мне в личные сообщения — уведомления CRM привязываются к сотруднику, а не к группе.",
};
