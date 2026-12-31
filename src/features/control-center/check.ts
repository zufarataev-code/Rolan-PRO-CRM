import { META_GRAPH_VERSION } from "@/features/meta-capi/payload";
import { UpsApiError, upsToken } from "@/features/film-parcels/ups-api";
import { createZadarmaApiSignature } from "@/features/zadarma/service";

import type { ServiceId } from "./services";

/** `ok` false only when the service itself says the key is wrong. null: it did not answer, or it has no such check. */
export type KeyCheck = { ok: boolean | null; note: string; expires_at: Date | null };

type Fetcher = typeof fetch;
const TIMEOUT_MS = 8000;

const refused = (note: string): KeyCheck => ({ ok: false, note, expires_at: null });
const unknown = (note = "Сервис не ответил, ключ не проверен"): KeyCheck => ({ ok: null, note, expires_at: null });

function date(value: unknown) {
  if (typeof value !== "string" || !value) return null;
  // GitHub writes «2027-12-28 20:00:00 UTC».
  const parsed = new Date(value.replace(/^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) UTC$/, "$1T$2Z"));
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString("base64")}`;

/** One reading request per service. It changes nothing, sends nothing and costs nothing. */
function request(id: ServiceId, key: Record<string, string>): { url: string; headers: Record<string, string> } | null {
  const bearer = { Authorization: `Bearer ${key.token}` };
  switch (id) {
    case "cloudflare": return { url: "https://api.cloudflare.com/client/v4/user/tokens/verify", headers: bearer };
    case "digitalocean": return { url: "https://api.digitalocean.com/v2/account", headers: bearer };
    case "github": return { url: "https://api.github.com/user", headers: { ...bearer, Accept: "application/vnd.github+json", "User-Agent": "crm" } };
    case "meta": return { url: `https://graph.facebook.com/${META_GRAPH_VERSION}/me/permissions`, headers: bearer };
    case "openai": return { url: "https://api.openai.com/v1/models", headers: bearer };
    case "anthropic": return { url: "https://api.anthropic.com/v1/models", headers: { "x-api-key": key.token, "anthropic-version": "2023-06-01" } };
    case "twilio": return { url: `https://api.twilio.com/2010-04-01/Accounts/${key.account_sid}/Messages.json?PageSize=1`, headers: { Authorization: basic(key.key_sid, key.key_secret) } };
    case "zadarma": return { url: "https://api.zadarma.com/v1/info/balance/", headers: { Authorization: `${key.api_key}:${createZadarmaApiSignature("/v1/info/balance/", {}, key.api_secret)}` } };
    case "stripe": return { url: "https://api.stripe.com/v1/checkout/sessions?limit=1", headers: bearer };
    default: return null;
  }
}

/** UPS gives a short pass for the pair of keys; asking for it is the check. */
async function checkUps(key: Record<string, string>, fetcher: Fetcher): Promise<KeyCheck> {
  try {
    await upsToken({ client_id: key.client_id, client_secret: key.client_secret }, fetcher);
    return { ok: true, note: "Ключ работает", expires_at: null };
  } catch (error) {
    return error instanceof UpsApiError && [400, 401, 403].includes(error.status) ? refused("UPS не принял ключ") : unknown();
  }
}

export async function checkServiceKey(id: ServiceId, key: Record<string, string>, fetcher: Fetcher = fetch): Promise<KeyCheck> {
  if (id === "ups") return checkUps(key, fetcher);
  const probe = request(id, key);
  if (!probe) return unknown("Этот сервис проверки ключа не даёт");
  let response: Response;
  let body: Record<string, unknown> | null = null;
  try {
    // A key never follows a redirect to another address.
    response = await fetcher(probe.url, { headers: probe.headers, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(TIMEOUT_MS) });
    body = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  } catch {
    // The error may carry the request, so it is neither logged nor shown.
    return unknown();
  }
  // Graph answers 400 with code 190 to a wrong or expired token.
  const metaCode = id === "meta" ? (body?.error as { code?: number } | undefined)?.code : undefined;
  if (response.status === 401 || metaCode === 190) {
    return refused(id === "cloudflare" ? "Cloudflare не принял ключ. Нужен токен из My Profile → API Tokens" : "Сервис не принял ключ");
  }
  // The CRM takes payments by this key: one that cannot see checkout sessions would stop them.
  if (id === "stripe" && response.status === 403) return refused("У ключа Stripe нет прав на Checkout Sessions");
  if (response.status === 403) return { ok: true, note: "Ключ принят, прав мало", expires_at: null };
  if (!response.ok) return unknown();

  if (id === "cloudflare") {
    const result = body?.result as { status?: string; expires_on?: string } | undefined;
    if (result?.status && result.status !== "active") return refused("Cloudflare отвечает, что ключ выключен");
    return { ok: true, note: "Ключ работает", expires_at: date(result?.expires_on) };
  }
  if (id === "github") return { ok: true, note: "Ключ работает", expires_at: date(response.headers.get("github-authentication-token-expiration")) };
  if (id === "meta") {
    const granted = (Array.isArray(body?.data) ? (body.data as { permission?: string; status?: string }[]) : []).filter((item) => item.status === "granted").map((item) => item.permission);
    if (granted.includes("ads_management")) return { ok: true, note: "Ключ работает: рекламу можно видеть и менять", expires_at: null };
    if (granted.includes("ads_read")) return { ok: true, note: "Ключ работает: рекламу можно только видеть", expires_at: null };
    return { ok: true, note: "Ключ принят, прав на рекламу нет", expires_at: null };
  }
  return { ok: true, note: "Ключ работает", expires_at: null };
}
