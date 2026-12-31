import type { MessengerAttachment, MessengerPlatform } from "@/features/messenger/core";

export type LeadMessageChannel = MessengerPlatform | "sms" | "whatsapp";
export type LeadMessage = {
  id: string;
  at: string;
  channel: LeadMessageChannel;
  direction: "in" | "out";
  who: string;
  body: string;
  files: Array<{ image: boolean; url: string | null; name: string }>;
  failed: string | null;
};
export type LeadReplyChannel = { channel: LeadMessageChannel; contactId: string | null; blocked: string | null };
export type LeadConversation = { phone: string | null; messages: LeadMessage[]; reply: LeadReplyChannel[] };

type MessengerPart = {
  threads: Array<{ id: string; platform: MessengerPlatform; canReply: boolean }>;
  messages: Array<{
    id: string; contactId: string; at: string; direction: "in" | "out"; author: string; authorName: string | null;
    body: string; attachments: MessengerAttachment[]; status: string; error: string | null;
  }>;
};
type TextRow = {
  id: string; at: string; channel: string; direction: string; body: string; status: string; detail?: string | null;
  kind: string | null; media: Array<{ contentType: string; url: string }>;
};

/** Who wrote it, in the words of the CRM. */
export function messengerAuthorName(message: { author: string; authorName: string | null }) {
  if (message.author === "client") return "Клиент";
  if (message.author === "bot") return "Gene, бот";
  if (message.author === "manager") return message.authorName || "Менеджер";
  return "Страница RolanPRO";
}

/** One list for the lead card, oldest first, and the channels where the client can be answered. */
export function leadConversation(phone: string | null, messenger: MessengerPart, texts: TextRow[], take = 200): LeadConversation {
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
    })),
  ].sort((left, right) => left.at.localeCompare(right.at)).slice(-take);

  const reply: LeadReplyChannel[] = messenger.threads.map((thread) => ({
    channel: thread.platform,
    contactId: thread.id,
    blocked: thread.canReply ? null : "прошло 24 часа",
  }));
  if (phone) {
    reply.push({ channel: "sms", contactId: null, blocked: null });
    // Without a template WhatsApp takes only an answer to a client who has written there.
    if (texts.some((row) => row.channel === "whatsapp" && row.direction === "in")) reply.push({ channel: "whatsapp", contactId: null, blocked: null });
  }
  // The channel of the client's last message goes first: that is where they wait for the answer.
  const last = [...messages].reverse().find((message) => message.direction === "in")?.channel;
  reply.sort((left, right) => Number(Boolean(left.blocked)) - Number(Boolean(right.blocked)) || Number(right.channel === last) - Number(left.channel === last));
  return { phone, messages, reply };
}
