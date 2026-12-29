import { createHmac, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getSpacesConfig, isValidStorageKey, presignUrl } from "@/lib/storage/spaces";
import { localSignedUrl } from "@/lib/storage/local";

type JsonObject = Record<string, unknown>;

function env(name: string) {
  return (process.env[name] ?? "").trim();
}

function asObject(value: unknown): JsonObject | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : null;
}

function asArray(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.filter((item): item is JsonObject => Boolean(asObject(item))) : [];
}

function normalizePhone(value: unknown) {
  const raw = String(value ?? "").trim().replace(/^whatsapp:/i, "");
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (raw.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return `+${digits}`;
}

export function detectTwilioChannel(value: unknown) {
  return /^whatsapp:/i.test(String(value ?? "").trim()) ? "whatsapp" : "sms";
}

export function twilioWhatsAppAddress(value: unknown) {
  const phone = normalizePhone(value);
  return phone ? `whatsapp:${phone}` : "";
}

const TERMINAL_TWILIO_STATUSES = new Set(["delivered", "undelivered", "failed", "canceled"]);

export function resolveTwilioStatusUpdate(currentStatus: string, nextStatus: string, errorCode?: string | null) {
  const current = currentStatus.trim().toLowerCase();
  let next = nextStatus.trim().toLowerCase();
  const error = String(errorCode ?? "").trim() || null;

  // Twilio can deliver callbacks out of order. Never replace a final delivery
  // result with an earlier queued/sent event. An error code always means that
  // the message was not delivered, even if a stale callback says "queued".
  if (error && !TERMINAL_TWILIO_STATUSES.has(next)) next = "undelivered";
  if (TERMINAL_TWILIO_STATUSES.has(current)) {
    return { status: current, errorCode: error };
  }
  return { status: next || current, errorCode: error };
}

export function twilioErrorDetail(status: string, errorCode: string | null) {
  if (!errorCode) return `Twilio: ${status}`;
  if (errorCode === "30007") return "Не доставлено: оператор отфильтровал сообщение (Twilio 30007)";
  if (errorCode === "11751" || errorCode === "30019") return `Не доставлено: файл слишком большой для SMS, отправьте его в WhatsApp (Twilio ${errorCode})`;
  if (errorCode === "63016") return "Не доставлено: клиент не писал нам в WhatsApp последние 24 часа (Twilio 63016)";
  return `Twilio ${status}, code ${errorCode}`;
}

/**
 * Twilio 63016 (Dec 24, Jan's КП): WhatsApp takes free text only within 24 hours of the client's own last
 * WhatsApp message. Twilio still accepts the message («queued») and reports «undelivered» minutes later,
 * so the check is made before sending.
 */
export const WHATSAPP_SESSION_MS = 24 * 60 * 60 * 1000;
export const WHATSAPP_WINDOW_CLOSED = "WhatsApp не доставит: клиент не писал нам в WhatsApp последние 24 часа (Twilio 63016)";

export async function whatsappSessionOpen(phone: string, now = new Date()) {
  const from = normalizePhone(phone);
  if (!from) return false;
  const last = await prisma.twilioMessage.findFirst({
    where: {
      direction: "in",
      from_number: from,
      sent_at: { gte: new Date(now.getTime() - WHATSAPP_SESSION_MS) },
      raw_payload: { path: ["channel"], equals: "whatsapp" },
    },
    select: { message_sid: true },
  });
  return Boolean(last);
}

const FAILED_TWILIO_STATUSES = new Set(["undelivered", "failed"]);

export function getTwilioConfig() {
  const accountSid = env("TWILIO_ACCOUNT_SID");
  const authToken = env("TWILIO_AUTH_TOKEN");
  const apiKeySid = env("TWILIO_API_KEY_SID");
  const apiKeySecret = env("TWILIO_API_KEY_SECRET");
  const fromNumber = normalizePhone(env("TWILIO_FROM_NUMBER"));
  const messagingServiceSid = env("TWILIO_MESSAGING_SERVICE_SID");
  const verifyServiceSid = env("TWILIO_VERIFY_SERVICE_SID");
  const whatsappFrom = normalizePhone(env("TWILIO_WHATSAPP_FROM"));
  const publicBaseUrl = (env("TWILIO_WEBHOOK_BASE_URL") || env("APP_URL")).replace(/\/$/, "");
  return {
    accountSid, authToken, apiKeySid, apiKeySecret, fromNumber,
    messagingServiceSid, verifyServiceSid, whatsappFrom, publicBaseUrl,
    ready: Boolean(accountSid && (authToken || (apiKeySid && apiKeySecret)) && (fromNumber || messagingServiceSid)),
    whatsappReady: Boolean(accountSid && (authToken || (apiKeySid && apiKeySecret)) && whatsappFrom),
  };
}

export function getTwilioPublicStatus() {
  const config = getTwilioConfig();
  return {
    connected: config.ready,
    sender: config.fromNumber || (config.messagingServiceSid ? "Messaging Service" : ""),
    inboundWebhook: config.publicBaseUrl ? `${config.publicBaseUrl}/api/webhooks/twilio/inbound` : "",
    verifyEnabled: Boolean(config.verifyServiceSid),
    whatsappConnected: config.whatsappReady,
    whatsappSender: config.whatsappFrom ? twilioWhatsAppAddress(config.whatsappFrom) : "",
    whatsappInboundWebhook: config.publicBaseUrl ? `${config.publicBaseUrl}/api/webhooks/twilio/inbound` : "",
  };
}

async function twilioRequest(url: string, body: URLSearchParams, config = getTwilioConfig()) {
  const username = config.apiKeySid || config.accountSid;
  const password = config.apiKeySecret || config.authToken;
  if (!username || !password) throw new Error("Twilio server credentials are not configured.");
  const response = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: body.toString(),
  });
  const result = await response.json().catch(() => null) as JsonObject | null;
  if (!response.ok) throw new Error(String(result?.message ?? `Twilio request failed (${response.status}).`));
  return result ?? {};
}

type MessageFile = { key: string; contentType: string };

function sendableFiles(files?: MessageFile[]) {
  return (files ?? []).filter((item) => isValidStorageKey(item.key)).slice(0, 10);
}

/** Twilio downloads each file once from a short-lived signed link to our storage. */
function signedFileUrls(media: MessageFile[], publicBaseUrl: string) {
  if (!media.length) return [];
  const spaces = getSpacesConfig();
  // Files on the CRM server's disk: Twilio fetches them by an absolute signed link.
  if (!spaces && !publicBaseUrl) throw new Error("APP_URL is not set on the CRM server, so Twilio cannot fetch the file.");
  return media.map((item) => spaces
    ? presignUrl({ config: spaces, method: "GET", key: item.key, expiresSeconds: 3600 })
    : localSignedUrl({ method: "GET", key: item.key, expiresSeconds: 3600, baseUrl: publicBaseUrl }));
}

export async function sendSms(input: {
  to: string;
  body: string;
  orderId?: string | null;
  clientId?: string | null;
  actorUserId?: string | null;
  rawPayload?: Record<string, unknown> | null;
  /** Files make it an MMS: Twilio fits photos to the phone company's limit, anything else goes as it is (toll-free: up to 600 KB). */
  media?: MessageFile[];
}) {
  const config = getTwilioConfig();
  if (!config.ready) throw new Error("Twilio SMS is not configured on the CRM server.");
  const to = normalizePhone(input.to);
  const media = sendableFiles(input.media);
  const body = input.body.trim();
  if (!/^\+\d{8,15}$/.test(to)) throw new Error("Client phone must be in international format.");
  if ((!body && !media.length) || body.length > 1600) throw new Error("SMS text must contain 1–1600 characters.");
  const mediaUrls = signedFileUrls(media, config.publicBaseUrl);

  const callbackUrl = config.publicBaseUrl ? `${config.publicBaseUrl}/api/webhooks/twilio/status` : undefined;
  const form = new URLSearchParams({ To: to });
  if (body) form.set("Body", body);
  mediaUrls.forEach((url) => form.append("MediaUrl", url));
  if (config.messagingServiceSid) form.set("MessagingServiceSid", config.messagingServiceSid);
  else form.set("From", config.fromNumber);
  if (callbackUrl) form.set("StatusCallback", callbackUrl);
  const message = await twilioRequest(
    `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`,
    form,
    config,
  );
  const sid = String(message.sid ?? "");
  const status = String(message.status ?? "queued");
  if (!sid) throw new Error("Twilio did not return a message SID.");
  const payload = { channel: "sms", ...(input.rawPayload ?? {}), ...(media.length ? { media } : {}) };
  await prisma.twilioMessage.upsert({
    where: { message_sid: sid },
    create: {
      message_sid: sid,
      direction: "out",
      status,
      from_number: String(message.from ?? config.fromNumber),
      to_number: to,
      body,
      legacy_order_id: input.orderId ?? null,
      legacy_client_id: input.clientId ?? null,
      actor_user_id: input.actorUserId ?? null,
      raw_payload: payload,
      sent_at: message.date_created ? new Date(String(message.date_created)) : new Date(),
    },
    update: {
      status,
      raw_payload: payload,
    },
  });
  return { sid, status, to };
}

export async function sendWhatsApp(input: {
  to: string;
  body: string;
  orderId?: string | null;
  clientId?: string | null;
  actorUserId?: string | null;
  rawPayload?: Record<string, unknown> | null;
  media?: MessageFile[];
}) {
  const config = getTwilioConfig();
  if (!config.whatsappReady) throw new Error("Twilio WhatsApp sender is not configured on the CRM server.");
  const to = normalizePhone(input.to);
  const media = sendableFiles(input.media);
  const body = input.body.trim();
  if (!/^\+\d{8,15}$/.test(to)) throw new Error("Client WhatsApp number must be in international format.");
  if ((!body && !media.length) || body.length > 1600) throw new Error("WhatsApp text must contain 1–1600 characters.");
  const mediaUrls = signedFileUrls(media, config.publicBaseUrl);

  const callbackUrl = config.publicBaseUrl ? `${config.publicBaseUrl}/api/webhooks/twilio/status` : undefined;
  const form = new URLSearchParams({
    To: twilioWhatsAppAddress(to),
    From: twilioWhatsAppAddress(config.whatsappFrom),
  });
  if (body) form.set("Body", body);
  mediaUrls.forEach((url) => form.append("MediaUrl", url));
  if (callbackUrl) form.set("StatusCallback", callbackUrl);
  const message = await twilioRequest(
    `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Messages.json`,
    form,
    config,
  );
  const sid = String(message.sid ?? "");
  const status = String(message.status ?? "queued");
  if (!sid) throw new Error("Twilio did not return a WhatsApp message SID.");
  const payload = { ...(input.rawPayload ?? {}), channel: "whatsapp", ...(media.length ? { media } : {}) };
  await prisma.twilioMessage.upsert({
    where: { message_sid: sid },
    create: {
      message_sid: sid,
      direction: "out",
      status,
      from_number: normalizePhone(message.from ?? config.whatsappFrom),
      to_number: to,
      body,
      legacy_order_id: input.orderId ?? null,
      legacy_client_id: input.clientId ?? null,
      actor_user_id: input.actorUserId ?? null,
      raw_payload: payload,
      sent_at: message.date_created ? new Date(String(message.date_created)) : new Date(),
    },
    update: { status, raw_payload: payload },
  });
  return { sid, status, to, channel: "whatsapp" };
}

/**
 * A send whose answer was lost on the way back is tried again with the same client_ref. Returns the message that
 * already went to this phone, so the client does not get it twice. One that Twilio failed to deliver may go again.
 */
export async function sentWithClientRef(toValue: string, clientRef: string, now = new Date()) {
  const message = await prisma.twilioMessage.findFirst({
    where: {
      direction: "out",
      to_number: normalizePhone(toValue),
      sent_at: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) },
      status: { notIn: [...FAILED_TWILIO_STATUSES] },
      raw_payload: { path: ["client_ref"], equals: clientRef },
    },
    select: { message_sid: true, status: true, body: true, to_number: true },
  });
  return message ? { sid: message.message_sid, status: message.status, to: message.to_number, body: message.body, already_sent: true } : null;
}

/** The last 500 texts; with a phone, only the dialog with this number. */
export async function listSmsMessages(phone?: string) {
  const digits = (phone ?? "").replace(/\D/g, "").slice(-10);
  if (phone !== undefined && digits.length < 10) return [];
  const where = phone === undefined ? {} : { OR: [{ from_number: { endsWith: digits } }, { to_number: { endsWith: digits } }] };
  const messages = await prisma.twilioMessage.findMany({ where, orderBy: { sent_at: "desc" }, take: 500 });
  return messages.map((message) => ({
    id: `msg_${message.message_sid}`,
    at: message.sent_at.toISOString(),
    by: message.actor_user_id,
    orderId: message.legacy_order_id,
    clientId: message.legacy_client_id,
    channel: String(asObject(message.raw_payload)?.channel ?? "sms") === "whatsapp" ? "whatsapp" : "sms",
    direction: message.direction,
    status: message.status,
    body: message.body,
    detail: twilioErrorDetail(message.status, message.error_code),
    kind: typeof asObject(message.raw_payload)?.kind === "string" ? String(asObject(message.raw_payload)?.kind) : null,
    media: twilioMessageMediaList(message.raw_payload).map((item) => ({
      contentType: item.contentType,
      url: item.key
        ? `/api/v1/files/view?key=${encodeURIComponent(item.key)}`
        : `/api/v1/integrations/twilio/media?sid=${encodeURIComponent(message.message_sid)}&i=${item.index}`,
    })),
    meta: { twilioSid: message.message_sid, from: message.from_number, to: message.to_number },
  }));
}

export async function startVerification(toValue: string) {
  const config = getTwilioConfig();
  if (!config.verifyServiceSid) throw new Error("Twilio Verify is not configured.");
  const result = await twilioRequest(
    `https://verify.twilio.com/v2/Services/${config.verifyServiceSid}/Verifications`,
    new URLSearchParams({ To: normalizePhone(toValue), Channel: "sms" }),
    config,
  );
  return { sid: String(result.sid ?? ""), status: String(result.status ?? "pending"), to: String(result.to ?? "") };
}

export async function checkVerification(toValue: string, code: string) {
  const config = getTwilioConfig();
  if (!config.verifyServiceSid) throw new Error("Twilio Verify is not configured.");
  const result = await twilioRequest(
    `https://verify.twilio.com/v2/Services/${config.verifyServiceSid}/VerificationCheck`,
    new URLSearchParams({ To: normalizePhone(toValue), Code: code.trim() }),
    config,
  );
  return { status: String(result.status ?? "pending"), valid: Boolean(result.valid), to: String(result.to ?? "") };
}

export function validateTwilioWebhook(request: Request, params: Record<string, string>) {
  const config = getTwilioConfig();
  if (!config.authToken || !config.publicBaseUrl) return false;
  const signature = request.headers.get("x-twilio-signature") ?? "";
  const path = new URL(request.url).pathname;
  const data = `${config.publicBaseUrl}${path}` + Object.keys(params).sort().map((key) => `${key}${params[key]}`).join("");
  const expected = createHmac("sha1", config.authToken).update(data).digest();
  const supplied = Buffer.from(signature, "base64");
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export function resolveConversationReferences(
  outbound: { legacy_client_id: string | null; legacy_order_id: string | null } | null,
  fallback: { clientId: string | null; orderId: string | null },
) {
  if (outbound?.legacy_client_id || outbound?.legacy_order_id) {
    return {
      clientId: outbound.legacy_client_id ?? fallback.clientId,
      orderId: outbound.legacy_order_id ?? fallback.orderId,
    };
  }
  return fallback;
}

async function resolveLegacyReferences(phone: string) {
  // A phone number can exist in more than one imported client card. Thread an
  // inbound reply to the most recent outbound conversation instead of the
  // first matching client in the legacy workspace.
  const outbound = await prisma.twilioMessage.findFirst({
    where: {
      direction: "out",
      to_number: phone,
      OR: [{ legacy_client_id: { not: null } }, { legacy_order_id: { not: null } }],
    },
    orderBy: { sent_at: "desc" },
    select: { legacy_client_id: true, legacy_order_id: true },
  });
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = asObject(workspace?.payload) ?? {};
  const client = asArray(payload.clients).find((item) => normalizePhone(item.phone) === phone) ?? null;
  const clientId = client ? String(client.id ?? "") || null : null;
  const order = asArray(payload.orders)
    .filter((item) => String(item.clientId ?? "") === clientId)
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")))[0] ?? null;
  return resolveConversationReferences(outbound, {
    clientId,
    orderId: order ? String(order.id ?? "") || null : null,
  });
}

// A later form checkbox cannot undo a STOP. Check authenticated inbound messages from
// this recipient on the configured sender or Messaging Service. Twilio also enforces its block.
export async function websiteServiceSmsBlocked(phone: string) {
  const { messagingServiceSid, fromNumber } = getTwilioConfig();
  // For a pool without a fixed sender, older webhooks may lack the service ID.
  // Treat an unattributed STOP as effective, without accepting an unrelated START.
  const sender = Prisma.sql`(to_number = ${fromNumber} OR
    (${messagingServiceSid} <> '' AND raw_payload->>'messagingServiceSid' = ${messagingServiceSid}))`;
  const rows = await prisma.$queryRaw<{ blocked: boolean }[]>`
    WITH commands AS (
      SELECT sent_at, message_sid, ${sender} AS known_sender,
        CASE
          WHEN raw_payload->>'optOutType' IN ('STOP','START','HELP') THEN raw_payload->>'optOutType'
          WHEN upper(regexp_replace(body, '^[[:space:]]+|[[:space:]]+$', '', 'g')) IN ('STOP','STOPALL','CANCEL','END','QUIT','UNSUBSCRIBE','REVOKE','OPTOUT') THEN 'STOP'
          WHEN upper(regexp_replace(body, '^[[:space:]]+|[[:space:]]+$', '', 'g')) IN ('START','UNSTOP') THEN 'START'
        END AS command
      FROM twilio_messages
      WHERE direction = 'in' AND from_number = ${normalizePhone(phone)}
        AND coalesce(raw_payload->>'channel', 'sms') = 'sms'
        AND (${sender} OR (${messagingServiceSid} <> '' AND coalesce(raw_payload->>'messagingServiceSid','') = ''))
    )
    SELECT command = 'STOP' AS blocked FROM commands
    WHERE command = 'STOP' OR (command = 'START' AND known_sender)
    ORDER BY sent_at DESC, (command = 'STOP') DESC, message_sid DESC LIMIT 1`;
  return rows[0]?.blocked === true;
}

export async function recordIncomingSms(params: Record<string, string>) {
  const channel = detectTwilioChannel(params.From || params.To);
  const from = normalizePhone(params.From);
  const to = normalizePhone(params.To);
  const sid = String(params.MessageSid ?? params.SmsSid ?? "");
  if (!sid) throw new Error("Twilio message SID is missing.");
  const refs = await resolveLegacyReferences(from);
  const optOutType = ["STOP", "START", "HELP"].includes(params.OptOutType) ? params.OptOutType : null;
  const raw = { channel, numMedia: Number(params.NumMedia ?? 0), media: twilioInboundMedia(params),
    ...(optOutType ? { optOutType } : {}),
    ...(params.MessagingServiceSid ? { messagingServiceSid: params.MessagingServiceSid } : {}),
  };
  return prisma.twilioMessage.upsert({
    select: { sent_at: true },
    where: { message_sid: sid },
    create: {
      message_sid: sid,
      direction: "in",
      status: "received",
      from_number: from,
      to_number: to,
      body: String(params.Body ?? "").slice(0, 1600),
      legacy_client_id: refs.clientId,
      legacy_order_id: refs.orderId,
      raw_payload: raw,
      sent_at: new Date(),
    },
    update: { status: "received", raw_payload: raw },
  });
}

/** Photos / PDFs a customer sent: Twilio media URLs (fetched later through the CRM with server credentials). */
export function twilioInboundMedia(params: Record<string, string>) {
  const count = Math.min(10, Math.max(0, Number(params.NumMedia ?? 0) || 0));
  const media: Array<{ url: string; contentType: string }> = [];
  for (let index = 0; index < count; index += 1) {
    const url = String(params[`MediaUrl${index}`] ?? "");
    if (!/^https:\/\/api\.twilio\.com\//.test(url)) continue;
    media.push({ url, contentType: String(params[`MediaContentType${index}`] ?? "application/octet-stream").slice(0, 100) });
  }
  return media;
}

/** Media of one stored message, as the CRM may show it (no Twilio URLs leave the server). */
export function twilioMessageMediaList(rawPayload: unknown) {
  const media = asObject(rawPayload)?.media;
  if (!Array.isArray(media)) return [];
  return media
    .map((item, index) => {
      const value = asObject(item);
      if (!value) return null;
      const contentType = String(value.contentType ?? "application/octet-stream");
      if (typeof value.key === "string") return { index, contentType, key: value.key };
      if (typeof value.url === "string") return { index, contentType };
      return null;
    })
    .filter((item): item is { index: number; contentType: string; key?: string } => Boolean(item));
}

/** Downloads an inbound Twilio media file with the server credentials (staff-only proxy). */
export async function fetchTwilioMessageMedia(messageSid: string, index: number) {
  const message = await prisma.twilioMessage.findUnique({ where: { message_sid: messageSid }, select: { raw_payload: true } });
  const media = asObject(message?.raw_payload)?.media;
  const item = Array.isArray(media) ? asObject(media[index]) : null;
  const url = typeof item?.url === "string" ? item.url : "";
  if (!/^https:\/\/api\.twilio\.com\//.test(url)) return null;
  const config = getTwilioConfig();
  const username = config.apiKeySid || config.accountSid;
  const password = config.apiKeySecret || config.authToken;
  if (!username || !password) return null;
  const response = await fetch(url, {
    headers: { Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString("base64")}` },
    redirect: "follow",
  });
  if (!response.ok || !response.body) return null;
  return { body: response.body, contentType: response.headers.get("content-type") || String(item?.contentType || "application/octet-stream") };
}

export async function updateMessageStatus(params: Record<string, string>) {
  const sid = String(params.MessageSid ?? params.SmsSid ?? "");
  const status = String(params.MessageStatus ?? params.SmsStatus ?? "");
  if (!sid || !status) return;
  const current = await prisma.twilioMessage.findUnique({
    where: { message_sid: sid },
    select: { status: true, error_code: true },
  });
  if (!current) return;
  const resolved = resolveTwilioStatusUpdate(current.status, status, params.ErrorCode || current.error_code);
  await prisma.twilioMessage.update({
    where: { message_sid: sid },
    data: { status: resolved.status, error_code: resolved.errorCode },
  });
  if (FAILED_TWILIO_STATUSES.has(resolved.status)) await sendWhatsAppSmsFallback(sid);
}

/**
 * A WhatsApp message sent with an SMS fallback (a КП link) that Twilio reports undelivered goes again as an SMS
 * from the CRM's SMS number, through the same sendSms as the CRM's «SMS клиенту» window. The flag is taken
 * in one statement, so a repeated callback sends nothing twice.
 */
export async function sendWhatsAppSmsFallback(sid: string) {
  const message = await prisma.twilioMessage.findUnique({
    where: { message_sid: sid },
    select: { direction: true, to_number: true, body: true, raw_payload: true, legacy_order_id: true, legacy_client_id: true, actor_user_id: true },
  });
  const payload = message?.raw_payload && typeof message.raw_payload === "object" && !Array.isArray(message.raw_payload)
    ? (message.raw_payload as Record<string, unknown>)
    : null;
  if (!message || message.direction !== "out" || payload?.channel !== "whatsapp" || payload.sms_fallback !== true || !message.body) return null;
  if (!getTwilioConfig().ready) return null;
  const claimed = await prisma.twilioMessage.updateMany({
    where: { message_sid: sid, raw_payload: { path: ["sms_fallback"], equals: true } },
    data: { raw_payload: { ...payload, sms_fallback: "sending" } as Prisma.InputJsonValue },
  });
  if (claimed.count !== 1) return null;
  try {
    const sms = await sendSms({
      to: message.to_number,
      body: message.body,
      orderId: message.legacy_order_id,
      clientId: message.legacy_client_id,
      actorUserId: message.actor_user_id,
      rawPayload: { fallback_of: sid, ...(typeof payload.proposal_id === "string" ? { proposal_id: payload.proposal_id } : {}) },
    });
    await prisma.twilioMessage.update({ where: { message_sid: sid }, data: { raw_payload: { ...payload, sms_fallback: "sent", sms_fallback_sid: sms.sid } as Prisma.InputJsonValue } });
    return sms;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    await prisma.twilioMessage.update({ where: { message_sid: sid }, data: { raw_payload: { ...payload, sms_fallback: "failed", sms_fallback_error: detail.slice(0, 300) } as Prisma.InputJsonValue } });
    return null;
  }
}
