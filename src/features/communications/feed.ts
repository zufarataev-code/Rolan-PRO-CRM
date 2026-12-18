export type Channel = "gmail" | "sms" | "whatsapp";
export type Filter = "all" | Channel;
export type Attachment = { name: string; href: string };
export type FeedMessage = {
  id: string;
  threadId: string;
  channel: Channel;
  direction: "inbound" | "outbound";
  contact: string;
  address: string;
  subject: string;
  body: string;
  snippet: string;
  at: string;
  unread: boolean | null;
  status: string | null;
  orderId: string | null;
  attachments: Attachment[];
};
export type GmailRow = {
  id: string; thread_id: string; direction: "inbound" | "outbound";
  sender_name: string | null; sender_email: string | null; recipient_emails: string[];
  subject: string; snippet: string; body: string; sent_at: string; is_unread: boolean;
  label_ids: string[]; legacy_order_id: string | null;
  attachments: { name?: string; attachment_id?: string | null }[] | null;
};
export type TwilioRow = {
  id: string; at: string; orderId: string | null; channel: "sms" | "whatsapp";
  direction: "in" | "out"; status: string; body: string; detail?: string;
  media: { contentType: string; url: string }[];
  meta: { from: string; to: string };
};
export const CHANNEL_LABELS: Record<Channel, string> = { gmail: "Email", sms: "SMS", whatsapp: "WhatsApp" };

export function gmailFeed(rows: readonly GmailRow[]): FeedMessage[] {
  return rows.filter(row => row.id && !row.label_ids.some(label => ["SPAM", "TRASH", "DRAFT"].includes(label))).map(row => {
    const inbound = row.direction === "inbound";
    const address = inbound ? row.sender_email || "" : row.recipient_emails.join(", ");
    return {
      id: "gmail:" + row.id, threadId: "gmail:" + (row.thread_id || row.id),
      channel: "gmail", direction: row.direction, contact: (inbound && row.sender_name) || address || "Email",
      address, subject: row.subject || "(без темы)", body: row.body || row.snippet || "",
      snippet: row.snippet || row.body || "", at: row.sent_at, unread: row.is_unread,
      status: null, orderId: row.legacy_order_id,
      attachments: (row.attachments || []).flatMap(file => file.attachment_id ? [{
        name: file.name || "Вложение",
        href: "/api/v1/integrations/gmail/messages/" + encodeURIComponent(row.id) + "/attachments/" + encodeURIComponent(file.attachment_id),
      }] : []),
    };
  });
}

function phoneKey(value: string) {
  const digits = String(value || "").replace(/^whatsapp:/i, "").replace(/\D/g, "");
  return digits.length === 10 ? "1" + digits : digits;
}

function isSafeTwilioAttachment(url: string) {
  // Only the existing authenticated, same-origin CRM media endpoints, never
  // an arbitrary URL supplied inside a provider payload.
  return /^\/api\/v1\/(?:files\/view\?key=|integrations\/twilio\/media\?sid=)/.test(url) && !/[\r\n]/.test(url);
}

export function twilioFeed(rows: readonly TwilioRow[]): FeedMessage[] {
  return rows.filter(row => row.id && (row.channel === "sms" || row.channel === "whatsapp") &&
    (row.direction === "in" || row.direction === "out")).map(row => {
    const inbound = row.direction === "in";
    const address = String(inbound ? row.meta?.from || "" : row.meta?.to || "").replace(/^whatsapp:/i, "");
    return {
      id: "twilio:" + row.id, threadId: row.channel + ":" + (phoneKey(address) || "message:" + row.id),
      channel: row.channel, direction: inbound ? "inbound" : "outbound",
      contact: address || CHANNEL_LABELS[row.channel], address, subject: "", body: row.body || "",
      snippet: row.body || ((row.media || []).length ? "Вложение" : ""),
      at: row.at, unread: null, status: row.status || null, orderId: row.orderId,
      attachments: (row.media || []).filter(file => isSafeTwilioAttachment(file.url)).map(file => ({
        name: file.contentType || "Вложение", href: file.url,
      })),
    };
  });
}

function timestamp(value: string) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : -Infinity;
}
export function mergeFeed(...sources: readonly FeedMessage[][]): FeedMessage[] {
  const byId = new Map<string, FeedMessage>();
  for (const source of sources) for (const message of source) if (!byId.has(message.id)) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => {
    const at = timestamp(a.at); const bt = timestamp(b.at);
    return at === bt ? a.id.localeCompare(b.id) : bt > at ? 1 : -1;
  });
}

export type Conversation = { id: string; latest: FeedMessage; messages: FeedMessage[]; unread: number };
export function conversations(feed: readonly FeedMessage[], filter: Filter, query: string): Conversation[] {
  const groups = new Map<string, Conversation>();
  const needle = query.trim().toLocaleLowerCase();
  for (const message of feed) {
    if (filter !== "all" && message.channel !== filter) continue;
    let group = groups.get(message.threadId);
    if (!group) {
      group = { id: message.threadId, latest: message, messages: [], unread: 0 };
      groups.set(message.threadId, group);
    }
    group.messages.push(message);
    if (message.unread === true && message.direction === "inbound") group.unread++;
  }
  return [...groups.values()].filter(group => !needle || group.messages.some(message => [
    message.contact, message.address, message.subject, message.snippet, message.body, message.orderId || "",
  ].some(value => value.toLocaleLowerCase().includes(needle))));
}
