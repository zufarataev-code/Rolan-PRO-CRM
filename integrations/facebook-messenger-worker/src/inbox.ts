// The conversation in the CRM (owner, 2026-12-28): every message of the page goes to the CRM, and the CRM asks
// this Worker to send a manager's answer. The page token stays here. Nothing in this file may stop the bot:
// when the CRM does not answer, the customer is served as before.

import { postToCrm, signCrmBody, type CrmEnv } from "./crm";

const GRAPH_API = "https://graph.facebook.com/v21.0";
const CRM_WAIT_MS = 4000;
const MAX_CLOCK_SKEW_SECONDS = 300;
const MESSAGES_PATH = "/api/integrations/facebook-messenger/messages";

export type InboxPlatform = "messenger" | "instagram";
export type InboxEnv = CrmEnv & { PAGE_TOKEN: string; PAGE_ID: string; IG_ID?: string };
export type InboxAttachment = { type: string; url?: string; name?: string };
export type InboxMessage = {
  external_message_id?: string;
  direction: "in" | "out";
  author: "client" | "bot" | "page";
  text: string;
  attachments?: InboxAttachment[];
  status?: "sent" | "failed";
  error?: string;
  sent_at: string;
};
export type InboxConversation = {
  platform: InboxPlatform;
  page_id: string;
  external_contact_id: string;
  contact_name?: string;
  messages: InboxMessage[];
};

export const conversationKey = (platform: string, contactId: string) => `${platform}:${contactId}`;

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
const text = (value: unknown) => typeof value === "string" ? value : "";

function isoTime(value: unknown) {
  const date = new Date(typeof value === "number" || typeof value === "string" ? value : NaN);
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString();
}

/** Everything people wrote in one webhook: customers' messages, and answers typed on the page by hand (echoes). */
export function webhookConversations(body: unknown, env: Pick<InboxEnv, "PAGE_ID" | "IG_ID">): InboxConversation[] {
  const source = record(body);
  if (source.object !== "page" && source.object !== "instagram") return [];
  const platform: InboxPlatform = source.object === "instagram" ? "instagram" : "messenger";
  const target = platform === "messenger" ? env.PAGE_ID : env.IG_ID;
  const byContact = new Map<string, InboxConversation>();
  for (const entry of Array.isArray(source.entry) ? source.entry.map(record) : []) {
    if (target && entry.id !== target) continue;
    for (const raw of Array.isArray(entry.messaging) ? entry.messaging.map(record) : []) {
      const message = record(raw.message);
      const postback = record(raw.postback);
      if (message.is_deleted) continue;
      const echo = message.is_echo === true;
      const page = text(record(echo ? raw.sender : raw.recipient).id);
      const contactId = text(record(echo ? raw.recipient : raw.sender).id);
      if (!contactId || (target && page !== target)) continue;
      const attachments = (Array.isArray(message.attachments) ? message.attachments : []).map(record).map((item) => ({
        type: text(item.type) || "file",
        ...(text(record(item.payload).url) && { url: text(record(item.payload).url) }),
      }));
      const words = text(message.text).trim() || text(postback.title).trim();
      if (!words && !attachments.length) continue;
      const key = conversationKey(platform, contactId);
      const conversation = byContact.get(key) ||
        { platform, page_id: env.PAGE_ID, external_contact_id: contactId, messages: [] };
      const mid = text(message.mid) || text(postback.mid);
      conversation.messages.push({
        ...(mid && { external_message_id: mid }),
        direction: echo ? "out" : "in",
        author: echo ? "page" : "client",
        text: words,
        ...(attachments.length && { attachments }),
        sent_at: isoTime(raw.timestamp),
      });
      byContact.set(key, conversation);
    }
  }
  return [...byContact.values()];
}

async function withinCrmWait<T>(work: Promise<T>): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), CRM_WAIT_MS); });
  try {
    return await Promise.race([work, late]);
  } catch (error) {
    console.error("crm_inbox", error instanceof Error ? error.message : "failed");
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Saves the messages in the CRM; answers with the conversations where a manager has taken over from the bot. */
export async function saveWebhookToCrm(env: InboxEnv, body: unknown): Promise<Set<string>> {
  const conversations = webhookConversations(body, env);
  if (!conversations.length) return new Set();
  const result = await withinCrmWait(
    postToCrm<{ silent?: Array<{ platform: string; external_contact_id: string }> }>(env, MESSAGES_PATH, { conversations }),
  );
  return new Set((result?.silent || []).map((item) => conversationKey(item.platform, item.external_contact_id)));
}

export async function saveBotMessageToCrm(
  env: InboxEnv,
  contact: { platform: InboxPlatform; senderId: string },
  words: string,
  response: Response,
) {
  const answer = record(await response.clone().json().catch(() => null));
  const mid = text(answer.message_id);
  await withinCrmWait(postToCrm(env, MESSAGES_PATH, {
    conversations: [{
      platform: contact.platform,
      page_id: env.PAGE_ID,
      external_contact_id: contact.senderId,
      messages: [{
        ...(mid && { external_message_id: mid }),
        direction: "out",
        author: "bot",
        text: words,
        status: response.ok ? "sent" : "failed",
        ...(!response.ok && { error: text(record(answer.error).message).slice(0, 300) }),
        sent_at: new Date().toISOString(),
      }],
    }],
  }));
}

function reply(status: number, payload: unknown) {
  return new Response(JSON.stringify(payload), { status, headers: { "content-type": "application/json" } });
}
const refuse = (status: number, code: string, message: string) => reply(status, { errors: [{ code, message }] });

function sameText(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
}

/** «Only 24 hours after the customer's last message» is Meta's rule; its refusal is told apart from the others. */
export function graphRefusal(payload: unknown) {
  const error = record(record(payload).error);
  const closed = [2018278, 2534022].includes(Number(error.error_subcode)) || /outside (?:of )?(?:the )?allowed window/i.test(text(error.message));
  return { code: closed ? "window_closed" : "graph_refused", message: text(error.message).slice(0, 300) || "Meta refused the request." };
}

function messagesEndpoint(env: InboxEnv, platform: InboxPlatform) {
  return platform === "instagram" && env.IG_ID ? `${env.IG_ID}/messages` : `${env.PAGE_ID}/messages`;
}

async function sendFromCrm(env: InboxEnv, input: Record<string, unknown>, afterSend: AfterSend) {
  const platform: InboxPlatform = input.platform === "instagram" ? "instagram" : "messenger";
  const contactId = text(input.external_contact_id);
  const words = text(input.text).trim();
  const file = record(input.attachment);
  const fileType = ["image", "video", "audio", "file"].includes(text(file.type)) ? text(file.type) : "file";
  const fileUrl = text(file.url).startsWith("https://") ? text(file.url) : "";
  if (!contactId || (!words && !fileUrl)) return refuse(400, "invalid_payload", "Contact and text or file are required.");
  // Meta takes a text or one file in a message. The file it downloads itself by the CRM's short-lived link.
  const message = fileUrl ? { attachment: { type: fileType, payload: { url: fileUrl } } } : { text: words };
  const response = await fetch(`${GRAPH_API}/${messagesEndpoint(env, platform)}?access_token=${env.PAGE_TOKEN}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ recipient: { id: contactId }, messaging_type: "RESPONSE", message }),
  });
  const answer = await response.json().catch(() => null);
  if (!response.ok) {
    const refusal = graphRefusal(answer);
    return refuse(502, refusal.code, refusal.message);
  }
  await afterSend({ platform, senderId: contactId }, fileUrl ? `[${fileType} sent to the customer]` : words).catch(() => console.error("manager_reply_history"));
  return reply(200, { data: { message_id: text(record(answer).message_id) || null } });
}

/** One page of the page's own conversations, newest first: the past ones and what was answered in Facebook itself. */
export function graphConversations(payload: unknown, platform: InboxPlatform, env: Pick<InboxEnv, "PAGE_ID" | "IG_ID">): InboxConversation[] {
  const own = new Set([env.PAGE_ID, env.IG_ID].filter(Boolean));
  const list = (value: unknown) => {
    const data = record(value).data;
    return Array.isArray(data) ? data.map(record) : [];
  };
  return list(payload).flatMap((conversation) => {
    const person = list(conversation.participants).find((item) => text(item.id) && !own.has(text(item.id)));
    if (!person) return [];
    const messages = list(conversation.messages).flatMap((message): InboxMessage[] => {
      const attachments = list(message.attachments).map((item) => {
        const mime = text(item.mime_type);
        const url = text(record(item.image_data).url) || text(record(item.video_data).url) || text(item.file_url);
        return {
          type: mime.startsWith("image/") || item.image_data ? "image" : mime.startsWith("video/") || item.video_data ? "video" : "file",
          ...(url && { url }),
          ...(text(item.name) && { name: text(item.name) }),
        };
      });
      const words = text(message.message).trim();
      if (!text(message.id) || (!words && !attachments.length)) return [];
      const mine = own.has(text(record(message.from).id));
      return [{
        external_message_id: text(message.id),
        direction: mine ? "out" : "in",
        author: mine ? "page" : "client",
        text: words,
        ...(attachments.length && { attachments }),
        sent_at: isoTime(message.created_time),
      }];
    });
    if (!messages.length) return [];
    return [{
      platform,
      page_id: env.PAGE_ID,
      external_contact_id: text(person.id),
      ...((text(person.name) || text(person.username)) && { contact_name: text(person.name) || text(person.username) }),
      messages,
    }];
  });
}

async function readConversations(env: InboxEnv, input: Record<string, unknown>) {
  const platform: InboxPlatform = input.platform === "instagram" ? "instagram" : "messenger";
  // Meta gives the details of a conversation's 20 newest messages only; an older one answers «deleted».
  const query = new URLSearchParams({
    platform,
    limit: "10",
    fields: "id,updated_time,participants,messages.limit(20){id,message,from,created_time,attachments}",
    access_token: env.PAGE_TOKEN,
  });
  if (text(input.after)) query.set("after", text(input.after));
  const response = await fetch(`${GRAPH_API}/${env.PAGE_ID}/conversations?${query}`);
  const answer = await response.json().catch(() => null);
  if (!response.ok) {
    const refusal = graphRefusal(answer);
    return refuse(502, "graph_refused", refusal.message);
  }
  const paging = record(record(answer).paging);
  const after = paging.next ? text(record(paging.cursors).after) : "";
  return reply(200, { data: { conversations: graphConversations(answer, platform, env), after: after || null } });
}

type AfterSend = (contact: { platform: InboxPlatform; senderId: string }, words: string) => Promise<void>;

/** Requests from the CRM, signed with the same shared secret as the Worker's own requests to the CRM. */
export async function handleCrmRequest(request: Request, env: InboxEnv, afterSend: AfterSend): Promise<Response> {
  if (!env.ROLANPRO_CRM_SHARED_SECRET || !env.PAGE_ID) return refuse(503, "unconfigured", "The Worker is not configured.");
  const raw = await request.text();
  const timestamp = request.headers.get("x-rolanpro-timestamp") || "";
  const signature = request.headers.get("x-rolanpro-signature") || "";
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!/^\d{10}$/.test(timestamp) || !(age <= MAX_CLOCK_SKEW_SECONDS) ||
      !sameText(signature, await signCrmBody(raw, timestamp, env.ROLANPRO_CRM_SHARED_SECRET))) {
    return refuse(401, "invalid_signature", "Request signature is invalid.");
  }
  let input: Record<string, unknown>;
  try {
    input = record(JSON.parse(raw));
  } catch {
    return refuse(400, "invalid_json", "Request body must be valid JSON.");
  }
  if (input.action === "send") return sendFromCrm(env, input, afterSend);
  if (input.action === "conversations") return readConversations(env, input);
  return refuse(400, "unknown_action", "Unknown action.");
}
