import type { GmailConnection, Prisma } from "@prisma/client";

import { decryptGmailToken, encryptGmailToken } from "@/features/gmail/crypto";
import { cleanGmailLabelName, isGmailMessageId, isGmailUserLabelId, providerLabelChange, userGmailLabels, type GmailMessageMutation } from "@/features/gmail/labels";
import { applyLocalLabelChange, MAILFLARE_ID_PREFIX, PRIVATE_SUBJECT, type MailViewer } from "@/features/mail/mailflare-core";
import { activeMailflare, sendViaMailflare, syncMailflare } from "@/features/mail/mailflare";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

const CONNECTION_KEY = "primary";
const GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";
const GMAIL_API = "https://gmail.googleapis.com/gmail/v1/users/me";

type GmailTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
};

type GmailHeader = { name?: string; value?: string };
type GmailPart = {
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: GmailPart[];
};
type GmailMessageResource = {
  id?: string;
  threadId?: string;
  labelIds?: string[];
  snippet?: string;
  historyId?: string;
  internalDate?: string;
  payload?: GmailPart;
};

function gmailOAuthConfig() {
  const clientId = process.env.GMAIL_CLIENT_ID ?? "";
  const clientSecret = process.env.GMAIL_CLIENT_SECRET ?? "";
  if (!clientId || !clientSecret) throw new Error("Gmail OAuth is not configured.");
  return {
    clientId,
    clientSecret,
    redirectUri: `${getEnv().appUrl.replace(/\/$/, "")}/api/v1/integrations/gmail/callback`,
  };
}

export function gmailAuthorizationUrl(state: string) {
  const config = gmailOAuthConfig();
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("redirect_uri", config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GMAIL_SCOPE);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("include_granted_scopes", "true");
  url.searchParams.set("state", state);
  return url.toString();
}

async function tokenRequest(params: URLSearchParams): Promise<GmailTokenResponse & { access_token: string }> {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params,
    cache: "no-store",
  });
  const data = await response.json() as GmailTokenResponse;
  if (!response.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || "Google token exchange failed.");
  }
  return data as GmailTokenResponse & { access_token: string };
}

export async function connectGmailAccount(code: string, connectedBy: string) {
  const config = gmailOAuthConfig();
  const tokens = await tokenRequest(new URLSearchParams({
    code,
    client_id: config.clientId,
    client_secret: config.clientSecret,
    redirect_uri: config.redirectUri,
    grant_type: "authorization_code",
  }));
  const profileResponse = await fetch(`${GMAIL_API}/profile`, {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    cache: "no-store",
  });
  const profile = await profileResponse.json() as { emailAddress?: string; historyId?: string; error?: { message?: string } };
  if (!profileResponse.ok || !profile.emailAddress) throw new Error(profile.error?.message || "Gmail profile unavailable.");
  const allowedAddress = (process.env.GMAIL_ALLOWED_ADDRESS || "info@rolan-pro.com").trim().toLowerCase();
  if (profile.emailAddress.toLowerCase() !== allowedAddress) {
    throw new Error(`Connect the company mailbox ${allowedAddress}, not ${profile.emailAddress}.`);
  }

  const existing = await prisma.gmailConnection.findUnique({ where: { connection_key: CONNECTION_KEY } });
  const refreshToken = tokens.refresh_token || (existing ? decryptGmailToken(existing.refresh_token_encrypted) : "");
  if (!refreshToken) throw new Error("Google did not return a refresh token. Reconnect the mailbox and approve offline access.");
  const expiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000);
  return prisma.gmailConnection.upsert({
    where: { connection_key: CONNECTION_KEY },
    create: {
      connection_key: CONNECTION_KEY,
      email_address: profile.emailAddress.toLowerCase(),
      access_token_encrypted: encryptGmailToken(tokens.access_token),
      refresh_token_encrypted: encryptGmailToken(refreshToken),
      token_expires_at: expiresAt,
      scope: tokens.scope || GMAIL_SCOPE,
      history_id: profile.historyId || null,
      connected_by: connectedBy,
      is_active: true,
    },
    update: {
      email_address: profile.emailAddress.toLowerCase(),
      access_token_encrypted: encryptGmailToken(tokens.access_token),
      refresh_token_encrypted: encryptGmailToken(refreshToken),
      token_expires_at: expiresAt,
      scope: tokens.scope || GMAIL_SCOPE,
      history_id: profile.historyId || existing?.history_id || null,
      connected_by: connectedBy,
      sync_error: null,
      is_active: true,
    },
  });
}

export async function primaryGmailConnection() {
  return prisma.gmailConnection.findUnique({ where: { connection_key: CONNECTION_KEY } });
}

async function activeAccessToken(connection: GmailConnection) {
  if (connection.token_expires_at && connection.token_expires_at.getTime() > Date.now() + 60_000) {
    return decryptGmailToken(connection.access_token_encrypted);
  }
  const config = gmailOAuthConfig();
  const tokens = await tokenRequest(new URLSearchParams({
    client_id: config.clientId,
    client_secret: config.clientSecret,
    refresh_token: decryptGmailToken(connection.refresh_token_encrypted),
    grant_type: "refresh_token",
  }));
  await prisma.gmailConnection.update({
    where: { gmail_connection_id: connection.gmail_connection_id },
    data: {
      access_token_encrypted: encryptGmailToken(tokens.access_token!),
      token_expires_at: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000),
      scope: tokens.scope || connection.scope,
      sync_error: null,
    },
  });
  return tokens.access_token!;
}

async function gmailRequest<T>(connection: GmailConnection, path: string, init?: RequestInit) {
  const token = await activeAccessToken(connection);
  const response = await fetch(`${GMAIL_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const data = await response.json() as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message || `Gmail API error ${response.status}.`);
  return data;
}

function headerValue(headers: GmailHeader[] | undefined, name: string) {
  return headers?.find(item => item.name?.toLowerCase() === name.toLowerCase())?.value || "";
}

function decodeBase64Url(value: string | undefined) {
  if (!value) return "";
  return Buffer.from(value, "base64url").toString("utf8");
}

function htmlToText(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n[ \t]+/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

export function gmailPartText(part: GmailPart | undefined): string {
  if (!part) return "";
  if (part.mimeType === "text/plain" && part.body?.data) return decodeBase64Url(part.body.data).trim();
  for (const child of part.parts || []) {
    const text = gmailPartText(child);
    if (text) return text;
  }
  if (part.mimeType === "text/html" && part.body?.data) return htmlToText(decodeBase64Url(part.body.data));
  return "";
}

function attachmentMeta(part: GmailPart | undefined): Array<{ name: string; mime_type: string; size: number; attachment_id: string | null }> {
  if (!part) return [];
  const current = part.filename ? [{
    name: part.filename,
    mime_type: part.mimeType || "application/octet-stream",
    size: Number(part.body?.size || 0),
    attachment_id: part.body?.attachmentId || null,
  }] : [];
  return current.concat((part.parts || []).flatMap(attachmentMeta));
}

export function parseEmailAddresses(value: string) {
  return value.split(",").map(part => {
    const match = part.match(/^(.*?)\s*<([^>]+)>$/);
    return (match?.[2] || part).trim().toLowerCase();
  }).filter(address => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(address));
}

function senderParts(value: string) {
  const match = value.match(/^(.*?)\s*<([^>]+)>$/);
  return {
    name: (match?.[1] || "").replace(/^"|"$/g, "").trim() || null,
    email: (match?.[2] || value).trim().toLowerCase() || null,
  };
}

async function matchLegacyRecord(addresses: string[]) {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload)
    ? workspace.payload as Record<string, unknown>
    : null;
  const clients = Array.isArray(payload?.clients) ? payload.clients as Array<Record<string, unknown>> : [];
  const client = clients.find(item => addresses.includes(String(item.email || "").trim().toLowerCase()));
  if (!client) return { clientId: null, orderId: null };
  const orders = (Array.isArray(payload?.orders) ? payload.orders as Array<Record<string, unknown>> : [])
    .filter(order => order.clientId === client.id)
    .sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
  return { clientId: String(client.id || "") || null, orderId: String(orders[0]?.id || "") || null };
}

async function storeMessage(connection: GmailConnection, message: GmailMessageResource, explicit?: { orderId?: string | null; clientId?: string | null }) {
  if (!message.id || !message.threadId) return null;
  const headers = message.payload?.headers || [];
  // A private mail (a password-recovery link) is never kept; a copy stored earlier is removed.
  if (isPrivateCrmMail(headers)) {
    await prisma.gmailMessage.deleteMany({ where: { gmail_message_id: message.id } });
    return null;
  }
  const from = senderParts(headerValue(headers, "From"));
  const recipients = parseEmailAddresses(headerValue(headers, "To"));
  const cc = parseEmailAddresses(headerValue(headers, "Cc"));
  const direction = (message.labelIds || []).includes("SENT") ? "outbound" : "inbound";
  const externalAddresses = [from.email, ...recipients, ...cc]
    .filter((email): email is string => Boolean(email && email !== connection.email_address));
  const matched = await matchLegacyRecord(externalAddresses);
  return prisma.gmailMessage.upsert({
    where: { gmail_message_id: message.id },
    create: {
      gmail_message_id: message.id,
      gmail_thread_id: message.threadId,
      gmail_connection_id: connection.gmail_connection_id,
      direction,
      sender_email: from.email,
      sender_name: from.name,
      recipient_emails: recipients,
      cc_emails: cc,
      subject: headerValue(headers, "Subject").slice(0, 500),
      snippet: message.snippet || "",
      body_text: gmailPartText(message.payload),
      label_ids: message.labelIds || [],
      is_unread: (message.labelIds || []).includes("UNREAD"),
      sent_at: new Date(Number(message.internalDate || Date.now())),
      legacy_client_id: explicit?.clientId || matched.clientId,
      legacy_order_id: explicit?.orderId || matched.orderId,
      raw_headers: Object.fromEntries(headers.filter(h => h.name).map(h => [h.name!, h.value || ""])) as Prisma.InputJsonValue,
      attachment_meta: attachmentMeta(message.payload) as Prisma.InputJsonValue,
    },
    update: {
      label_ids: message.labelIds || [],
      is_unread: (message.labelIds || []).includes("UNREAD"),
      legacy_client_id: explicit?.clientId || matched.clientId,
      legacy_order_id: explicit?.orderId || matched.orderId,
    },
  });
}

export async function syncPrimaryGmail() {
  const connection = await primaryGmailConnection();
  // After the move off Google Workspace the work mailbox is Mailflare; its letters go into the same table.
  const mailflare = activeMailflare();
  if (mailflare && connection) return syncMailflare(mailflare, connection);
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  try {
    const list = await gmailRequest<{ messages?: Array<{ id?: string }>; resultSizeEstimate?: number }>(
      connection,
      "/messages?maxResults=100&q=newer_than%3A30d",
    );
    let newestHistoryId = connection.history_id;
    for (const item of list.messages || []) {
      if (!item.id) continue;
      const message = await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(item.id)}?format=full`);
      newestHistoryId = message.historyId || newestHistoryId;
      await storeMessage(connection, message);
    }
    // Password-recovery mails stored before 2026-12-11 (they carried a working link) are removed.
    await prisma.gmailMessage.deleteMany({
      where: { gmail_connection_id: connection.gmail_connection_id, subject: PASSWORD_RESET_SUBJECT },
    });
    await prisma.gmailConnection.update({
      where: { gmail_connection_id: connection.gmail_connection_id },
      data: { last_synced_at: new Date(), history_id: newestHistoryId, sync_error: null },
    });
    return { synced: list.messages?.length || 0, estimated: list.resultSizeEstimate || 0 };
  } catch (error) {
    await prisma.gmailConnection.update({
      where: { gmail_connection_id: connection.gmail_connection_id },
      data: { sync_error: error instanceof Error ? error.message : String(error) },
    });
    throw error;
  }
}

/** Clients' letters → leads (mail-leads.ts): brings the inbox letters of the last days that the CRM does not hold yet. */
export async function pullNewInboxMail(connection: GmailConnection, days: number) {
  const mailflare = activeMailflare();
  if (mailflare) return (await syncMailflare(mailflare, connection)).synced;
  const fresh: string[] = [];
  let pageToken = "";
  for (let page = 0; page < 5; page += 1) {
    const list = await gmailRequest<{ messages?: Array<{ id?: string }>; nextPageToken?: string }>(
      connection,
      `/messages?maxResults=100&q=${encodeURIComponent(`in:inbox -from:me newer_than:${days}d`)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
    );
    const ids = (list.messages || []).map((item) => item.id).filter((id): id is string => Boolean(id));
    const stored = new Set((await prisma.gmailMessage.findMany({ where: { gmail_message_id: { in: ids } }, select: { gmail_message_id: true } })).map((item) => item.gmail_message_id));
    fresh.push(...ids.filter((id) => !stored.has(id)));
    pageToken = list.nextPageToken || "";
    if (!pageToken) break;
  }
  for (const id of fresh) await storeMessage(connection, await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(id)}?format=full`));
  await prisma.gmailConnection.update({
    where: { gmail_connection_id: connection.gmail_connection_id },
    data: { last_synced_at: new Date(), sync_error: null },
  });
  return fresh.length;
}

/** The conversation as it is in Gmail now: who wrote what and when, without the texts. */
export async function gmailThreadMessages(connection: GmailConnection, threadId: string) {
  if (activeMailflare()) {
    // The work mailbox is Mailflare: the conversation is what the CRM already holds, Google is not asked.
    const rows = await prisma.gmailMessage.findMany({
      where: { gmail_connection_id: connection.gmail_connection_id, gmail_thread_id: threadId },
      select: { gmail_message_id: true, label_ids: true, sender_email: true, sent_at: true },
    });
    return rows.map((row) => ({ id: row.gmail_message_id, labels: row.label_ids, from: row.sender_email || "", at: row.sent_at.getTime() }));
  }
  const thread = await gmailRequest<{ messages?: GmailMessageResource[] }>(connection, `/threads/${encodeURIComponent(threadId)}?format=metadata&metadataHeaders=From`);
  return (thread.messages || []).map((message) => ({
    id: message.id || "",
    labels: message.labelIds || [],
    from: senderParts(headerValue(message.payload?.headers, "From")).email || "",
    at: Number(message.internalDate || 0),
  }));
}

/** One letter by its id: from the CRM, or from Gmail when the CRM does not hold it yet. Null — there is no such letter. */
export async function loadPrimaryGmailMessage(messageId: string) {
  if (!isGmailMessageId(messageId)) return null;
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) return null;
  const stored = await prisma.gmailMessage.findUnique({ where: { gmail_message_id: messageId } });
  if (stored) return stored.gmail_connection_id === connection.gmail_connection_id ? stored : null;
  if (activeMailflare() || messageId.startsWith(MAILFLARE_ID_PREFIX)) return null;
  try {
    return await storeMessage(connection, await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(messageId)}?format=full`));
  } catch (error) {
    console.error("[gmail] message was not loaded", error instanceof Error ? error.message : error);
    return null;
  }
}

function safeHeader(value: string) {
  return value.replace(/[\r\n]+/g, " ").trim();
}

export function encodeGmailHeader(value: string) {
  const safe = safeHeader(value);
  if (/^[\x20-\x7E]*$/.test(safe)) return safe;

  const chunks: string[] = [];
  let current = "";
  for (const character of Array.from(safe)) {
    if (current && Buffer.byteLength(current + character, "utf8") > 42) {
      chunks.push(current);
      current = character;
    } else {
      current += character;
    }
  }
  if (current) chunks.push(current);
  return chunks
    .map((chunk) => `=?UTF-8?B?${Buffer.from(chunk, "utf8").toString("base64")}?=`)
    .join("\r\n ");
}

/**
 * Owner, 2026-12-11 (CRM review, step 1): a password-recovery mail goes out from the shared work
 * mailbox, which managers read in the CRM («Почта»). Its link lets whoever opens it set the
 * account's password, the owner's included. Such a mail is marked with this header: the CRM never
 * stores it, and its copy in «Отправленные» is moved to the trash right after sending.
 */
export const PRIVATE_MAIL_HEADER = "X-RolanPRO-Private";
export const PASSWORD_RESET_SUBJECT = PRIVATE_SUBJECT;

/** True for a mail the CRM must not keep: marked private, or a password-recovery mail sent before the mark. */
export function isPrivateCrmMail(headers: GmailHeader[] | undefined) {
  if (headerValue(headers, PRIVATE_MAIL_HEADER)) return true;
  return headerValue(headers, "Subject").trim() === PASSWORD_RESET_SUBJECT;
}

export function buildRawGmailMessage(input: { from: string; to: string; subject: string; body: string; inReplyTo?: string | null; privateKind?: string | null }) {
  const headers = [
    `From: ${safeHeader(input.from)}`,
    `To: ${safeHeader(input.to)}`,
    `Subject: ${encodeGmailHeader(input.subject)}`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  if (input.privateKind) headers.push(`${PRIVATE_MAIL_HEADER}: ${safeHeader(input.privateKind)}`);
  if (input.inReplyTo) {
    headers.push(`In-Reply-To: ${safeHeader(input.inReplyTo)}`, `References: ${safeHeader(input.inReplyTo)}`);
  }
  return Buffer.from(`${headers.join("\r\n")}\r\n\r\n${input.body}`, "utf8").toString("base64url");
}

export async function sendPrimaryGmail(input: {
  to: string;
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  legacyOrderId?: string | null;
  legacyClientId?: string | null;
  /** Mailflare only: who writes and which of their mailboxes the letter goes from. Gmail has one account. */
  viewer?: MailViewer | null;
  from?: string | null;
  fromChecked?: string | null;
}): Promise<{ id?: string; threadId?: string; from?: string }> {
  const connection = await primaryGmailConnection();
  // CRM_MAIL_PROVIDER=mailflare with a complete setup sends every CRM letter (КП, auto-replies,
  // client-hours queue, password recovery) through Mailflare; otherwise nothing changes.
  const mailflare = activeMailflare();
  if (mailflare) return sendViaMailflare(mailflare, connection, input);
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  const result = await gmailRequest<GmailMessageResource>(connection, "/messages/send", {
    method: "POST",
    body: JSON.stringify({
      raw: buildRawGmailMessage({
        from: connection.email_address,
        to: input.to,
        subject: input.subject,
        body: input.body,
        inReplyTo: input.inReplyTo,
      }),
      ...(input.threadId ? { threadId: input.threadId } : {}),
    }),
  });
  if (!result.id) throw new Error("Gmail did not return the sent message id.");
  const full = await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(result.id)}?format=full`);
  await storeMessage(connection, full, { orderId: input.legacyOrderId, clientId: input.legacyClientId });
  return full;
}

/**
 * Sends a private mail (see PRIVATE_MAIL_HEADER): nothing is stored in the CRM, and the copy in
 * «Отправленные» of the shared mailbox is moved to the trash at once.
 */
export async function sendPrivatePrimaryGmail(input: { to: string; subject: string; body: string; privateKind: string }) {
  // With Mailflare the private mail goes from the shared box and is not stored in the CRM; the sync
  // skips it by subject too (mailflareRowToStored), so managers never see it in «Почта».
  const mailflare = activeMailflare();
  if (mailflare) {
    const sent = await sendViaMailflare(mailflare, null, { to: input.to, subject: input.subject, body: input.body, viewer: null });
    return { id: sent.id };
  }
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  const result = await gmailRequest<GmailMessageResource>(connection, "/messages/send", {
    method: "POST",
    body: JSON.stringify({
      raw: buildRawGmailMessage({
        from: connection.email_address,
        to: input.to,
        subject: input.subject,
        body: input.body,
        privateKind: input.privateKind,
      }),
    }),
  });
  if (!result.id) throw new Error("Gmail did not return the sent message id.");
  // A mail to the shared mailbox itself is the same message as its inbox copy: it stays.
  if (input.to.trim().toLowerCase() === connection.email_address.trim().toLowerCase()) return { id: result.id };
  try {
    await gmailRequest(connection, `/messages/${encodeURIComponent(result.id)}/trash`, { method: "POST" });
  } catch (error) {
    // The mail is delivered; the CRM still never shows it (storeMessage skips private mail).
    console.error("[Gmail] could not move a private mail to the trash", error);
  }
  return { id: result.id };
}

export async function listPrimaryGmailLabels() {
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  const result = await gmailRequest<{ labels?: unknown }>(connection, "/labels");
  return userGmailLabels(result.labels);
}

export async function createPrimaryGmailLabel(input: string) {
  const name = cleanGmailLabelName(input);
  if (!name) throw new Error("Invalid label name.");
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  const result = await gmailRequest<{ id?: string; name?: string; type?: string }>(connection, "/labels", {
    method: "POST",
    body: JSON.stringify({ name, labelListVisibility: "labelShow", messageListVisibility: "show" }),
  });
  const [label] = userGmailLabels([{ ...result, type: result.type || "user" }]);
  if (!label) throw new Error("Gmail did not confirm the new label.");
  return label;
}

export async function updatePrimaryGmailMessage(messageId: string, mutation: GmailMessageMutation) {
  if (!isGmailMessageId(messageId)) throw new Error("Invalid Gmail message identifier.");
  if (mutation.action === "label" && !isGmailUserLabelId(mutation.labelId)) throw new Error("Invalid custom Gmail label.");
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  const stored = await prisma.gmailMessage.findUnique({ where: { gmail_message_id: messageId } });
  if (!stored || stored.gmail_connection_id !== connection.gmail_connection_id) throw new Error("Gmail message was not found.");
  if (messageId.startsWith(MAILFLARE_ID_PREFIX)) {
    const labels = applyLocalLabelChange(stored.label_ids, providerLabelChange(mutation));
    return prisma.gmailMessage.update({
      where: { gmail_message_id: messageId },
      data: { is_unread: labels.includes("UNREAD"), label_ids: { set: labels } },
    });
  }
  const resource = await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(messageId)}/modify`, {
    method: "POST",
    body: JSON.stringify(providerLabelChange(mutation)),
  });
  if (resource.id !== messageId || (resource.labelIds !== undefined && !Array.isArray(resource.labelIds))) {
    throw new Error("Gmail did not confirm the message update.");
  }
  // Gmail can omit the repeated field when a fully unlabeled message has no labels left.
  const labels = resource.labelIds ?? [];
  return prisma.gmailMessage.update({
    where: { gmail_message_id: messageId },
    data: { is_unread: labels.includes("UNREAD"), label_ids: { set: labels } },
  });
}

export async function markGmailMessageRead(messageId: string) {
  return updatePrimaryGmailMessage(messageId, { action: "read" });
}

export async function getGmailAttachment(messageId: string, attachmentId: string) {
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) throw new Error("Gmail is not connected.");
  const stored = await prisma.gmailMessage.findUnique({ where: { gmail_message_id: messageId } });
  if (!stored || stored.gmail_connection_id !== connection.gmail_connection_id) throw new Error("Gmail message was not found.");
  const files = Array.isArray(stored.attachment_meta) ? stored.attachment_meta as Array<Record<string, unknown>> : [];
  const file = files.find(item => item.attachment_id === attachmentId);
  if (!file) throw new Error("Gmail attachment was not found.");
  const result = await gmailRequest<{ data?: string; size?: number }>(
    connection,
    `/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(attachmentId)}`,
  );
  if (!result.data) throw new Error("Gmail attachment data is empty.");
  return {
    data: Buffer.from(result.data, "base64url"),
    name: String(file.name || "attachment"),
    mimeType: String(file.mime_type || "application/octet-stream"),
  };
}

/**
 * Plaud by e-mail (Owner, 2026-11-12: no paid Zapier). Reads recent messages
 * sent to `<mailbox>+plaud@…` (Plaud «share by e-mail» or a free Zapier Plaud → Gmail
 * zap), with plain-text attachments. Plaud's own marketing mail never matches.
 */
export function plaudMailboxAlias(email: string) {
  const [local, domain] = email.split("@");
  return local && domain ? `${local.split("+")[0]}+plaud@${domain}` : "";
}

type PlaudEmail = { id: string; subject: string; sentAt: string; body: string; attachmentsText: string[] };

/** Text attachments, whether Gmail stores them by attachmentId or inline in body.data (Codex #507). */
export function plaudTextParts(part: GmailPart | undefined): Array<{ attachmentId: string | null; data: string | null }> {
  if (!part) return [];
  const name = part.filename || "";
  const textual = name && (/^text\//.test(part.mimeType || "") || /\.(txt|srt|md)$/i.test(name)) && Number(part.body?.size || 0) <= 1_000_000;
  const own = textual ? [{ attachmentId: part.body?.attachmentId || null, data: part.body?.data || null }] : [];
  return own.concat((part.parts || []).flatMap(plaudTextParts));
}

/**
 * Pages through every matching message (Codex #507: nothing is lost past page one);
 * `isKnown` skips messages already imported so a poll does not re-download them.
 */
export async function fetchPlaudEmails(isKnown: (gmailId: string) => Promise<boolean> | boolean = () => false) {
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) return { alias: "", messages: [] as PlaudEmail[] };
  const alias = plaudMailboxAlias(connection.email_address);
  const query = encodeURIComponent(`newer_than:14d to:${alias}`);
  const messages: PlaudEmail[] = [];
  let pageToken = "";
  for (let page = 0; page < 10; page += 1) {
    const list = await gmailRequest<{ messages?: Array<{ id?: string }>; nextPageToken?: string }>(
      connection, `/messages?maxResults=50&q=${query}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
    for (const item of list.messages || []) {
      if (!item.id || await isKnown(item.id)) continue;
      const message = await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(item.id)}?format=full`);
      const attachmentsText: string[] = [];
      for (const part of plaudTextParts(message.payload)) {
        let data = part.data;
        if (!data && part.attachmentId) {
          data = (await gmailRequest<{ data?: string }>(connection, `/messages/${encodeURIComponent(item.id)}/attachments/${encodeURIComponent(part.attachmentId)}`)).data || null;
        }
        if (data) attachmentsText.push(decodeBase64Url(data));
      }
      messages.push({
        id: item.id,
        subject: headerValue(message.payload?.headers, "Subject"),
        sentAt: new Date(Number(message.internalDate || Date.now())).toISOString(),
        body: gmailPartText(message.payload),
        attachmentsText,
      });
    }
    if (!list.nextPageToken) break;
    pageToken = list.nextPageToken;
  }
  return { alias, messages };
}

export type ParcelLetter = { id: string; from: string; subject: string; body: string; sentAt: Date; headers: Record<string, string> };

/**
 * Film on its way (Owner, 2026-12-28): the letters of the last days that may be about a parcel, from UPS itself and from
 * suppliers. Reading only. The letters the CRM already keeps are looked at too, whatever mailbox brought them.
 */
export async function fetchParcelLetters(days: number, isKnown: (messageId: string) => Promise<boolean>) {
  const found = new Map<string, ParcelLetter>();
  const connection = await primaryGmailConnection();
  if (connection?.is_active) {
    const queries = [
      `from:(pkginfo@ups.com OR mcinfo@ups.com) newer_than:${days}d`,
      `newer_than:${days}d -in:sent -from:ups.com -category:promotions (tracking OR shipped OR shipment OR UPS OR трек OR трекер)`,
    ];
    for (const query of queries) {
      let pageToken = "";
      for (let page = 0; page < 3; page += 1) {
        const list = await gmailRequest<{ messages?: Array<{ id?: string }>; nextPageToken?: string }>(
          connection, `/messages?maxResults=100&q=${encodeURIComponent(query)}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`);
        for (const item of list.messages || []) {
          if (!item.id || found.has(item.id) || await isKnown(item.id)) continue;
          const message = await gmailRequest<GmailMessageResource>(connection, `/messages/${encodeURIComponent(item.id)}?format=full`);
          const headers = message.payload?.headers || [];
          found.set(item.id, {
            id: item.id,
            from: senderParts(headerValue(headers, "From")).email || "",
            subject: headerValue(headers, "Subject"),
            body: gmailPartText(message.payload),
            sentAt: new Date(Number(message.internalDate || Date.now())),
            headers: Object.fromEntries(headers.filter(h => h.name).map(h => [h.name!, h.value || ""])),
          });
        }
        pageToken = list.nextPageToken || "";
        if (!pageToken) break;
      }
    }
  }
  const stored = await prisma.gmailMessage.findMany({
    where: {
      direction: "inbound", sent_at: { gte: new Date(Date.now() - days * 86_400_000) },
      OR: [{ sender_email: { endsWith: "@ups.com" } }, { body_text: { contains: "1Z" } }, { subject: { contains: "1Z" } }],
    },
    orderBy: { sent_at: "desc" }, take: 300,
  });
  for (const message of stored) {
    if (found.has(message.gmail_message_id) || await isKnown(message.gmail_message_id)) continue;
    found.set(message.gmail_message_id, {
      id: message.gmail_message_id, from: message.sender_email || "", subject: message.subject, body: message.body_text, sentAt: message.sent_at,
      headers: message.raw_headers && typeof message.raw_headers === "object" && !Array.isArray(message.raw_headers) ? message.raw_headers as Record<string, string> : {},
    });
  }
  return [...found.values()];
}
