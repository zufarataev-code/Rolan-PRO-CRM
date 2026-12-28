import type { MessengerAttachment, MessengerPlatform } from "@/features/messenger/core";

export type LeadMessageChannel = MessengerPlatform | "sms" | "whatsapp";
/** What is known about an SMS or WhatsApp we sent. «Доставлено» only when the phone company confirmed it. */
export type LeadDelivery = { state: "scheduled" | "pending" | "delivered" | "failed"; text: string };
export type LeadMessage = {
  id: string;
  at: string;
  channel: LeadMessageChannel;
  direction: "in" | "out";
  who: string;
  body: string;
  files: Array<{ image: boolean; url: string | null; name: string }>;
  failed: string | null;
  delivery?: LeadDelivery | null;
};
export type LeadReplyChannel = { channel: LeadMessageChannel; contactId: string | null; blocked: string | null };
/** For a first SMS: the number it goes from (server settings), and whether the client's consent is on record. */
export type LeadSmsInfo = { sender: string | null; consent: boolean; stopped: boolean };
export type LeadConversation = { phone: string | null; messages: LeadMessage[]; reply: LeadReplyChannel[]; sms?: LeadSmsInfo | null };

type MessengerPart = {
  threads: Array<{ id: string; platform: MessengerPlatform; canReply: boolean }>;
  messages: Array<{
    id: string; contactId: string; at: string; direction: "in" | "out"; author: string; authorName: string | null;
    body: string; attachments: MessengerAttachment[]; status: string; error: string | null;
  }>;
};
type TextRow = {
  id: string; at: string; channel: string; direction: string; body: string; status: string; detail?: string | null;
  kind?: string | null; media: Array<{ contentType: string; url: string }>; sendAtLabel?: string | null;
};

const FAILURE_RU: Record<string, string> = {
  "21610": "клиент отписался от SMS (STOP)",
  "30003": "телефон клиента выключен или вне сети",
  "30004": "сообщение заблокировано у клиента или оператора",
  "30005": "такого номера нет",
  "30006": "это городской номер, SMS он не принимает",
  "30007": "оператор отфильтровал сообщение",
  "30008": "оператор не назвал причину",
  "30032": "номер RolanPRO не подтверждён для SMS",
  "30034": "номер RolanPRO не зарегистрирован для SMS",
};

/** Queued, handed over, delivered or lost: each status in words a manager can act on. Null for the client's own. */
export function textDelivery(row: { direction: string; status: string; detail?: string | null; sendAtLabel?: string | null }): LeadDelivery | null {
  if (row.direction === "in") return null;
  if (row.status === "scheduled") return { state: "scheduled", text: `ещё не отправлено, уйдёт ${row.sendAtLabel || "в часы для клиентов"}` };
  if (["failed", "undelivered", "canceled"].includes(row.status)) {
    const code = row.detail?.match(/\b\d{5}\b/)?.[0] ?? "";
    const reason = FAILURE_RU[code] || (row.detail ?? "").replace(/^Не доставлено:\s*/, "") || "причина неизвестна";
    return { state: "failed", text: `не доставлено: ${reason}` };
  }
  if (row.status === "delivered" || row.status === "read") return { state: "delivered", text: "доставлено" };
  return { state: "pending", text: row.status === "sent" ? "передано оператору, доставка ещё не подтверждена" : "отправляется, доставка ещё не подтверждена" };
}

/** Who wrote it, in the words of the CRM. */
export function messengerAuthorName(message: { author: string; authorName: string | null }) {
  if (message.author === "client") return "Клиент";
  if (message.author === "bot") return "Gene, бот";
  if (message.author === "manager") return message.authorName || "Менеджер";
  return "Страница RolanPRO";
}

/** One list for the lead card, oldest first, and the channels where the client can be answered. */
export function leadConversation(phone: string | null, messenger: MessengerPart, texts: TextRow[], sms: LeadSmsInfo | null = null, take = 200): LeadConversation {
  const platformOf = new Map(messenger.threads.map((thread) => [thread.id, thread.platform]));
  const messages: LeadMessage[] = [
    ...messenger.messages.map((message): LeadMessage => ({
      id: message.id,
      at: message.at,
      channel: platformOf.get(message.contactId) ?? "messenger",
      direction: message.direction,
      who: messengerAuthorName(message),
      body: message.body,
      files: message.attachments.map((file) => ({ image: file.type === "image", url: file.url ?? null, name: file.name || (file.type === "image" ? "Фото" : "Файл") })),
      failed: message.status === "failed" ? message.error || "не доставлено" : null,
    })),
    ...texts.map((row): LeadMessage => ({
      id: row.id,
      at: row.at,
      channel: row.channel === "whatsapp" ? "whatsapp" : "sms",
      direction: row.direction === "in" ? "in" : "out",
      who: row.direction === "in" ? "Клиент" : "RolanPRO",
      body: row.body,
      files: row.media.map((file) => ({ image: file.contentType.startsWith("image/"), url: file.url, name: file.contentType.startsWith("image/") ? "Фото" : "Файл" })),
      failed: ["failed", "undelivered"].includes(row.status) ? row.detail || "не доставлено" : null,
      delivery: textDelivery(row),
    })),
  ].sort((left, right) => left.at.localeCompare(right.at)).slice(-take);

  const reply: LeadReplyChannel[] = messenger.threads.map((thread) => ({
    channel: thread.platform,
    contactId: thread.id,
    blocked: thread.canReply ? null : "прошло 24 часа",
  }));
  if (phone) {
    reply.push({ channel: "sms", contactId: null, blocked: sms?.stopped ? "клиент ответил STOP" : null });
    // Without a template WhatsApp takes only an answer to a client who has written there.
    if (texts.some((row) => row.channel === "whatsapp" && row.direction === "in")) reply.push({ channel: "whatsapp", contactId: null, blocked: null });
  }
  // The channel of the client's last message goes first: that is where they wait for the answer.
  const last = [...messages].reverse().find((message) => message.direction === "in")?.channel;
  reply.sort((left, right) => Number(Boolean(left.blocked)) - Number(Boolean(right.blocked)) || Number(right.channel === last) - Number(left.channel === last));
  return { phone, messages, reply, sms: phone ? sms : null };
}
