import { createHash, createHmac, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/db";

const ZADARMA_API = "https://api.zadarma.com";

type ZadarmaPayload = Record<string, string>;

function env(name: string) {
  return (process.env[name] ?? "").trim();
}

export function normalizeZadarmaPhone(value: unknown) {
  const raw = String(value ?? "").trim();
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (raw.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+1${digits}`;
  return `+${digits}`;
}

export function getZadarmaConfig() {
  const apiKey = env("ZADARMA_API_KEY");
  const apiSecret = env("ZADARMA_API_SECRET");
  const publicBaseUrl = (env("ZADARMA_WEBHOOK_BASE_URL") || env("APP_URL")).replace(/\/$/, "");
  return {
    apiKey,
    apiSecret,
    publicBaseUrl,
    ready: Boolean(apiKey && apiSecret),
    webhookUrl: publicBaseUrl ? `${publicBaseUrl}/api/webhooks/zadarma` : "",
  };
}

// Zadarma signs PHP_QUERY_RFC1738 query strings and Base64 of the *hex* SHA-1 HMAC.
// https://zadarma.com/en/support/api/ (Authorization and call notifications).
function rfc1738(value: string) {
  return encodeURIComponent(value)
    .replace(/[!'()*~]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase())
    .replace(/%20/g, "+");
}

function sortedParams(params: Record<string, string>) {
  return Object.entries(params)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, value]) => `${rfc1738(key)}=${rfc1738(value)}`)
    .join("&");
}

function zadarmaHmacSignature(source: string, secret: string) {
  const hex = createHmac("sha1", secret).update(source).digest("hex");
  return Buffer.from(hex, "ascii").toString("base64");
}

export function createZadarmaApiSignature(method: string, params: Record<string, string>, secret: string) {
  const paramsString = sortedParams(params);
  const md5 = createHash("md5").update(paramsString).digest("hex");
  return zadarmaHmacSignature(`${method}${paramsString}${md5}`, secret);
}

async function zadarmaRequest(method: string, params: Record<string, string> = {}) {
  const config = getZadarmaConfig();
  if (!config.ready) throw new Error("Zadarma credentials are not configured on the CRM server.");
  const query = sortedParams(params);
  const url = `${ZADARMA_API}${method}${query ? `?${query}` : ""}`;
  const response = await fetch(url, {
    headers: { Authorization: `${config.apiKey}:${createZadarmaApiSignature(method, params, config.apiSecret)}` },
    cache: "no-store",
  });
  const result = await response.json().catch(() => null) as Record<string, unknown> | null;
  if (!response.ok || result?.status === "error") {
    throw new Error(String(result?.message ?? result?.error ?? `Zadarma request failed (${response.status}).`));
  }
  return result ?? {};
}

export async function getZadarmaExtensions() {
  const result = await zadarmaRequest("/v1/pbx/internal/");
  return Array.isArray(result.numbers) ? result.numbers.map(String) : [];
}

export async function requestZadarmaCallback(input: { to: string; extension: string }) {
  const to = normalizeZadarmaPhone(input.to);
  const extension = input.extension.replace(/\D/g, "");
  if (!/^\+\d{8,15}$/.test(to)) throw new Error("Client phone must be in international format.");
  if (!/^\d{3}$/.test(extension)) throw new Error("A three-digit Zadarma PBX extension is required.");
  const extensions = await getZadarmaExtensions();
  if (!extensions.includes(extension)) throw new Error("This PBX extension does not belong to the connected Zadarma account.");
  const result = await zadarmaRequest("/v1/request/callback/", { from: extension, to, sip: extension });
  return { status: String(result.status ?? "success"), to, extension };
}

function safeEqual(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function webhookSignatureSource(payload: ZadarmaPayload) {
  switch (payload.event) {
    case "NOTIFY_START":
    case "NOTIFY_END":
    case "NOTIFY_IVR":
      return `${payload.caller_id ?? ""}${payload.called_did ?? ""}${payload.call_start ?? ""}`;
    case "NOTIFY_ANSWER":
      return `${payload.caller_id ?? ""}${payload.destination ?? ""}${payload.call_start ?? ""}`;
    case "NOTIFY_OUT_START":
    case "NOTIFY_OUT_END":
      return `${payload.internal ?? ""}${payload.destination ?? ""}${payload.call_start ?? ""}`;
    case "NOTIFY_RECORD":
      return `${payload.pbx_call_id ?? ""}${payload.call_id_with_rec ?? ""}`;
    default:
      return "";
  }
}

export function validateZadarmaWebhook(payload: ZadarmaPayload, signature: string | null) {
  const secret = getZadarmaConfig().apiSecret;
  const source = webhookSignatureSource(payload);
  if (!secret || !source || !signature) return false;
  const expected = zadarmaHmacSignature(source, secret);
  return safeEqual(expected, signature.trim());
}

/** Zadarma sends the recording id on the end event and again when the file is ready. */
export function zadarmaRecordingMark(payload: { event?: string; is_recorded?: string; call_id_with_rec?: string }) {
  const recordingId = String(payload.call_id_with_rec || "").trim();
  return {
    recordingId: recordingId || null,
    recorded: payload.is_recorded === "1" || payload.event === "NOTIFY_RECORD" || Boolean(recordingId),
  };
}

/** A finished conversation can be asked for a recording even if the ready-notice never arrived. */
export function callMayHaveRecording(call: { is_recorded?: boolean; recording_id?: string | null; disposition?: string | null; duration_seconds?: number }) {
  if (call.is_recorded || call.recording_id) return true;
  return String(call.disposition || "").toLowerCase() === "answered" && (call.duration_seconds || 0) > 0;
}

function callTime(value: string | undefined) {
  if (!value) return new Date();
  if (/^\d{10,13}$/.test(value)) {
    const number = Number(value);
    return new Date(value.length === 10 ? number * 1000 : number);
  }
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

export async function recordZadarmaWebhook(payload: ZadarmaPayload) {
  const event = payload.event || "";
  const pbxCallId = payload.pbx_call_id || payload.call_id_with_rec;
  if (!pbxCallId) return null;
  const direction = event.startsWith("NOTIFY_OUT") ? "outgoing" : "incoming";
  const phone = normalizeZadarmaPhone(direction === "outgoing" ? payload.destination : payload.caller_id);
  const internal = payload.internal?.replace(/\D/g, "") || null;
  const startedAt = callTime(payload.call_start);
  const duration = Math.max(0, Number.parseInt(payload.duration || "0", 10) || 0);
  const disposition = (payload.disposition || (event === "NOTIFY_ANSWER" ? "answered" : "")).trim().toLowerCase() || null;
  const isEnd = event === "NOTIFY_END" || event === "NOTIFY_OUT_END";
  const isAnswer = event === "NOTIFY_ANSWER";
  const isRecord = event === "NOTIFY_RECORD";
  const recording = zadarmaRecordingMark(payload);
  return prisma.zadarmaCall.upsert({
    where: { pbx_call_id: pbxCallId },
    create: {
      pbx_call_id: pbxCallId,
      direction,
      phone_number: phone,
      internal_number: internal,
      called_did: normalizeZadarmaPhone(payload.called_did) || null,
      disposition,
      duration_seconds: duration,
      is_recorded: recording.recorded,
      recording_id: recording.recordingId,
      started_at: startedAt,
      answered_at: isAnswer ? new Date() : null,
      ended_at: isEnd ? new Date() : null,
      raw_payload: payload,
    },
    update: {
      direction: isRecord ? undefined : direction,
      phone_number: phone || undefined,
      internal_number: internal || undefined,
      called_did: normalizeZadarmaPhone(payload.called_did) || undefined,
      disposition: disposition || undefined,
      duration_seconds: duration || undefined,
      // A later event without a recording must not erase an id that already arrived.
      is_recorded: recording.recorded || undefined,
      recording_id: recording.recordingId || undefined,
      answered_at: isAnswer ? new Date() : undefined,
      ended_at: isEnd ? new Date() : undefined,
      raw_payload: payload,
    },
  });
}

// The call list is read by managers too, so the owner-only review and transcript never travel with it;
// the owner reads them from /api/v1/integrations/zadarma/analyze/[pbxCallId].
export async function listZadarmaCalls(since?: Date) {
  return prisma.zadarmaCall.findMany({
    where: since ? { updated_at: { gt: since } } : undefined,
    orderBy: { started_at: "desc" },
    omit: { transcript: true, analysis: true },
    take: 100,
  });
}

export function pickZadarmaRecordingLink(result: Record<string, unknown>) {
  const direct = typeof result.link === "string" ? result.link : "";
  const list = Array.isArray(result.links) ? result.links.filter((item): item is string => typeof item === "string") : [];
  const url = direct || list[0] || "";
  if (!/^https:\/\//i.test(url)) return null;
  const expiresRaw = result.lifetime_till;
  const expiresAt = typeof expiresRaw === "string" || typeof expiresRaw === "number" ? callTime(String(expiresRaw)).toISOString() : null;
  return { url, expiresAt };
}

/** Temporary download link for a call recording (Zadarma keeps the audio, the CRM never stores it). */
export async function getZadarmaRecordingLink(pbxCallId: string, lifetimeSeconds = 1800, recordingId?: string | null) {
  const id = pbxCallId.trim();
  if (!/^[\w.\-:]{3,100}$/.test(id)) throw new Error("Invalid Zadarma call id.");
  const lifetime = String(Math.min(Math.max(Math.floor(lifetimeSeconds), 180), 5_184_000));
  const attempts: Array<Record<string, string>> = [{ pbx_call_id: id, lifetime }];
  const callId = String(recordingId || "").trim();
  if (callId && /^[\w.\-:]{3,120}$/.test(callId)) attempts.push({ call_id: callId, lifetime });
  let lastError: unknown = null;
  for (const params of attempts) {
    try {
      const link = pickZadarmaRecordingLink(await zadarmaRequest("/v1/pbx/record/request/", params));
      if (link) return link;
    } catch (error) {
      lastError = error;
    }
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error("Zadarma has no recording for this call yet.");
}
