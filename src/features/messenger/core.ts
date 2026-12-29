// Messenger and Instagram conversations in the CRM (owner, 2026-12-28): the rules without the database and the
// network, so they can be tested.

export const MESSENGER_PLATFORMS = ["messenger", "instagram"] as const;
export type MessengerPlatform = (typeof MESSENGER_PLATFORMS)[number];
export type MessengerAuthor = "client" | "bot" | "manager" | "page";
/** `key` is a file in the CRM's own storage: our file, or the copy of a client's one (Meta's links live for days). */
export type MessengerAttachment = { type: string; url?: string; name?: string; key?: string };

/** The same 12 hours as in WhatsApp: after a manager's answer the bot does not interrupt. */
export const MESSENGER_BOT_PAUSE_MS = 12 * 60 * 60 * 1000;
/** Meta lets a business write only within 24 hours after the client's last message. */
export const MESSENGER_WINDOW_MS = 24 * 60 * 60 * 1000;
export const MESSENGER_TEXT_LIMIT = { messenger: 2000, instagram: 1000 } as const;
/** Meta takes files up to 25 MB. */
export const MESSENGER_FILE_LIMIT_BYTES = 25 * 1024 * 1024;
export const MESSENGER_WINDOW_CLOSED =
  "Facebook пропускает ответ только в течение 24 часов после сообщения клиента. Это время прошло: напишите SMS или позвоните.";

export type IncomingMessage = {
  externalMessageId: string | null;
  direction: "in" | "out";
  author: Exclude<MessengerAuthor, "manager">;
  text: string;
  attachments: MessengerAttachment[];
  status: "sent" | "failed";
  error: string | null;
  sentAt: Date;
};
export type IncomingConversation = {
  platform: MessengerPlatform;
  pageId: string;
  externalContactId: string;
  contactName: string | null;
  messages: IncomingMessage[];
};

const object = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const text = (value: unknown, limit: number) => (typeof value === "string" ? value.trim().slice(0, limit) : "");

/** Only https links of Meta are kept: an address from outside never gets into the page as it is. */
export function safeAttachmentUrl(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) return undefined;
  try {
    const url = new URL(value);
    const known = /(^|\.)(fbcdn\.net|fbsbx\.com|facebook\.com|cdninstagram\.com|instagram\.com)$/.test(url.hostname);
    return url.protocol === "https:" && known ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function readAttachments(value: unknown): MessengerAttachment[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 10).flatMap((raw) => {
    const item = object(raw);
    if (!item) return [];
    const url = safeAttachmentUrl(item.url);
    const name = text(item.name, 160);
    return [{ type: text(item.type, 20) || "file", ...(url && { url }), ...(name && { name }) }];
  });
}

/** What the Worker sends. A message that cannot be read is dropped, the others stay. */
export function readConversations(payload: unknown): IncomingConversation[] | null {
  const list = object(payload)?.conversations;
  if (!Array.isArray(list)) return null;
  return list.slice(0, 50).flatMap((raw) => {
    const item = object(raw);
    const platform = MESSENGER_PLATFORMS.find((name) => name === item?.platform);
    const pageId = text(item?.page_id, 64);
    const externalContactId = text(item?.external_contact_id, 128);
    if (!item || !platform || !pageId || !externalContactId || !Array.isArray(item.messages)) return [];
    const messages = item.messages.slice(0, 100).flatMap((entry): IncomingMessage[] => {
      const message = object(entry);
      if (!message) return [];
      const direction = message.direction === "in" ? "in" : message.direction === "out" ? "out" : null;
      const sentAt = new Date(typeof message.sent_at === "string" ? message.sent_at : NaN);
      const body = text(message.text, 8000);
      const attachments = readAttachments(message.attachments);
      const id = typeof message.external_message_id === "string" ? message.external_message_id : "";
      if (!direction || Number.isNaN(sentAt.getTime()) || id.length > 255 || (!body && !attachments.length)) return [];
      return [{
        externalMessageId: id || null,
        direction,
        author: direction === "in" ? "client" : message.author === "bot" ? "bot" : "page",
        text: body,
        attachments,
        status: message.status === "failed" ? "failed" : "sent",
        error: text(message.error, 500) || null,
        sentAt,
      }];
    });
    return [{ platform, pageId, externalContactId, contactName: text(item.contact_name, 160) || null, messages }];
  });
}

export function botIsSilent(pausedUntil: Date | null | undefined, now = new Date()) {
  return Boolean(pausedUntil && pausedUntil.getTime() > now.getTime());
}

export function replyWindowEnds(lastInboundAt: Date | null | undefined) {
  return lastInboundAt ? new Date(lastInboundAt.getTime() + MESSENGER_WINDOW_MS) : null;
}

export function canReply(lastInboundAt: Date | null | undefined, now = new Date()) {
  const ends = replyWindowEnds(lastInboundAt);
  return Boolean(ends && ends.getTime() > now.getTime());
}

export const MESSENGER_PLATFORM_LABEL: Record<MessengerPlatform, string> = { messenger: "Messenger", instagram: "Instagram" };

/** The kinds of files Meta knows. */
export function attachmentType(contentType: string) {
  const kind = contentType.split("/")[0];
  return ["image", "video", "audio"].includes(kind) ? kind : "file";
}

/** Files a manager attached: already in the CRM's storage, at most ten. */
export function readOutgoingFiles(value: unknown, isKey: (key: string) => boolean): Array<MessengerAttachment & { key: string }> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw) => {
    const item = object(raw);
    if (!item || typeof item.key !== "string" || !isKey(item.key)) return [];
    const name = text(item.name, 160);
    return [{ type: attachmentType(text(item.contentType, 100)), key: item.key, ...(name && { name }) }];
  }).slice(0, 10);
}

/** What the browser opens: the CRM's own copy when there is one. */
export function attachmentHref(attachment: MessengerAttachment) {
  return attachment.key ? `/api/v1/files/view?key=${encodeURIComponent(attachment.key)}` : attachment.url;
}

/** One line about a message without words: a photo is a message too. */
export function attachmentLabel(attachments: MessengerAttachment[]) {
  if (!attachments.length) return "";
  const word = attachments.every((item) => item.type === "image") ? "📷 Фото"
    : attachments.every((item) => item.type === "video") ? "🎬 Видео" : "📎 Файл";
  return attachments.length > 1 ? `${word} · ${attachments.length}` : word;
}

export function messagePreview(body: string, attachments: MessengerAttachment[], limit = 180) {
  const words = body.replace(/\s+/g, " ").trim();
  return (words || attachmentLabel(attachments)).slice(0, limit);
}

/** Two records of one message: Meta may name it differently in the webhook and in the page's history. */
export function sameMessage(
  left: { direction: string; body: string; sentAt: Date },
  right: { direction: string; body: string; sentAt: Date },
) {
  return left.direction === right.direction && left.body === right.body && Boolean(left.body) &&
    Math.abs(left.sentAt.getTime() - right.sentAt.getTime()) < 60_000;
}

export type KnownMessage = {
  messageId: string;
  externalMessageId: string | null;
  direction: string;
  author: string;
  body: string;
  sentAt: Date;
};

/** Which of the messages are new, and what the known ones learn from them. */
export function planMessages(known: KnownMessage[], incoming: IncomingMessage[], fromHistory: boolean) {
  const create: IncomingMessage[] = [];
  const update: Array<{ messageId: string; author?: string; externalMessageId?: string }> = [];
  const taken = new Set<string>();
  // A row that its own id names in this delivery is spoken for: a second «да» must not hide behind it.
  const named = new Set(incoming.flatMap((message) => message.externalMessageId ?? []));
  for (const message of incoming) {
    const id = message.externalMessageId;
    if (id && create.some((item) => item.externalMessageId === id)) continue;
    const byId = id ? known.find((row) => row.externalMessageId === id) : undefined;
    // Two different ids are one message only when the history brings it: a client may write «да» twice.
    const row = byId ?? known.find((item) =>
      !taken.has(item.messageId) && !named.has(item.externalMessageId ?? "") && (fromHistory || !id || !item.externalMessageId) &&
      sameMessage(item, { direction: message.direction, body: message.text, sentAt: message.sentAt }));
    if (!row) {
      create.push(message);
      continue;
    }
    taken.add(row.messageId);
    const change = {
      ...(row.author === "page" && message.author === "bot" && { author: "bot" }),
      ...(id && !row.externalMessageId && { externalMessageId: id }),
    };
    if (Object.keys(change).length) update.push({ messageId: row.messageId, ...change });
  }
  return { create, update };
}

/** What to tell the manager when the answer did not go. */
export function sendRefusalText(code: string, platform: MessengerPlatform) {
  if (code === "window_closed") return MESSENGER_WINDOW_CLOSED;
  if (code === "not_connected") return `${MESSENGER_PLATFORM_LABEL[platform]} ещё не подключён к CRM: ответ не ушёл.`;
  if (code === "graph_refused") return "Facebook не принял сообщение. Ответьте со страницы Facebook или напишите SMS.";
  if (code === "not_confirmed") return "Facebook не подтвердил отправку. Откройте переписку через минуту и проверьте, прежде чем писать ещё раз.";
  if (code === "no_storage") return "Хранилище файлов не отвечает: файл не ушёл. Попробуйте ещё раз через минуту.";
  return "Нет связи с Facebook, ответ не ушёл. Попробуйте ещё раз через минуту.";
}
