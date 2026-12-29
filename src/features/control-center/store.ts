import { Prisma } from "@prisma/client";

import { listAiClients } from "@/features/ai-assistant/oauth";
import { decryptBankSecret, encryptBankSecret } from "@/features/bank/crypto";
import { clearServiceAccount, googleCredentialSummary, saveServiceAccount } from "@/features/google-ads/credentials";
import { AI_GATEWAY_INTEGRATIONS, integrationKeySummary } from "@/features/integrations/api-keys";
import { clearStripeSecretKey, getStripeKeySummary, saveStripeSecretKey } from "@/features/payments/stripe-settings";
import { getTwilioConfig } from "@/features/twilio/service";
import { getZadarmaConfig } from "@/features/zadarma/service";
import { prisma } from "@/lib/db";

import { checkServiceKey } from "./check";
import { EXTERNAL_SERVICES, externalService, keyHint, logEntry, readKeyFields, type AssistantView, type ControlCenterView, type ServiceId, type ServiceView } from "./services";

/**
 * Keys of «Центр управления». Encrypted with the envelope of the bank secrets (AES-256-GCM). A key goes in by the
 * owner's form and never comes back to the browser, a log, an error or the assistants' connector.
 * Stripe and Google Ads keep their own tables: the CRM already takes payments and sends conversions by them.
 */

const LOG_ACTIONS = ["operations_agent.request", "service_key.saved", "service_key.removed"];
const env = (name: string) => Boolean(process.env[name]?.trim());

export class ServiceKeyError extends Error {}

/** Services whose key already stands on the CRM server. */
function onServer(id: ServiceId) {
  if (id === "twilio") return getTwilioConfig().ready;
  if (id === "zadarma") return getZadarmaConfig().ready;
  if (id === "marketing_email") return env("MARKETING_EMAIL_API_KEY");
  if (id === "openai") return env("OPENAI_API_KEY");
  if (id === "anthropic") return env("ANTHROPIC_API_KEY");
  return false;
}

export async function servicesView(): Promise<ServiceView[]> {
  const [rows, stripe, google, gmail] = await Promise.all([
    // Without the secret: a list of services has no use for it.
    prisma.serviceKey.findMany({ select: { service_id: true, key_hint: true, check_ok: true, check_note: true, expires_at: true, updated_at: true } }),
    getStripeKeySummary(),
    googleCredentialSummary(),
    prisma.gmailConnection.findFirst({ where: { is_active: true }, select: { sync_error: true } }),
  ]);
  const leadForms = env("META_LEAD_ADS_PAGE_ACCESS_TOKEN");

  return EXTERNAL_SERVICES.map((service): ServiceView => {
    const { id } = service;
    const base: ServiceView = { id, state: "none", hint: null, detail: "Ключа нет", ok: true, canEnter: service.fields.length > 0, saved_at: null, expires_at: null };
    const server: ServiceView = { ...base, state: "server", detail: "Ключ стоит на сервере CRM", canEnter: false };

    if (id === "whatsapp") return getTwilioConfig().whatsappReady ? { ...base, state: "linked", detail: "Работает через Twilio" } : { ...base, detail: "Номер WhatsApp в Twilio не подключён" };
    if (id === "gmail") {
      if (!gmail) return { ...base, detail: "Почта не подключена" };
      return { ...base, state: "linked", ok: !gmail.sync_error, detail: gmail.sync_error ? "Почта подключена, письма не обновляются" : "Подключена входом Google" };
    }
    if (service.group === "login") return { ...base, state: "login", detail: service.purpose };
    if (id === "stripe") {
      if (stripe.source === "server") return { ...server, hint: stripe.hint?.slice(-4) ?? null };
      return stripe.configured ? { ...base, state: "crm", hint: stripe.hint?.slice(-4) ?? null, detail: stripe.mode === "live" ? "Ключ стоит" : "Ключ стоит, это тестовый ключ" } : base;
    }
    if (id === "google_ads") {
      if (google.source === "env_oauth" || google.source === "env_service_account") return server;
      return google.configured ? { ...base, state: "crm", detail: "Ключ стоит", saved_at: "updated_at" in google ? google.updated_at?.toISOString() ?? null : null } : base;
    }
    if (onServer(id)) return server;
    const row = rows.find((item) => item.service_id === id);
    if (!row) return id === "meta" && leadForms ? { ...base, detail: "Заявки из форм приходят. Для рекламы ключа нет" } : base;
    return {
      ...base, state: "crm", ok: row.check_ok, hint: row.key_hint || null, detail: row.check_note || "Ключ стоит",
      saved_at: row.updated_at.toISOString(), expires_at: row.expires_at?.toISOString() ?? null,
    };
  });
}

/** The connector's own keys (Claude, ChatGPT) and the assistants that signed in to the CRM and used it. */
async function assistantsView(): Promise<AssistantView[]> {
  const [keys, clients] = await Promise.all([Promise.all(AI_GATEWAY_INTEGRATIONS.map((name) => integrationKeySummary(name))), listAiClients()]);
  return [
    ...AI_GATEWAY_INTEGRATIONS.map((name, index): AssistantView => ({
      id: name, kind: "key", name: name === "claude" ? "Claude" : "ChatGPT", active: keys[index].active, writes: keys[index].allow_writes,
      last_used_at: keys[index].last_used_at?.toISOString() ?? null,
    })),
    ...clients
      .filter((client) => client.last_used_at)
      .sort((a, b) => Number(b.last_used_at) - Number(a.last_used_at))
      .slice(0, 6)
      .map((client): AssistantView => ({
        id: client.client_id, kind: "login", name: client.client_name, active: true, writes: client.scopes.includes("crm.write"),
        last_used_at: client.last_used_at?.toISOString() ?? null,
      })),
  ];
}

export async function controlCenterView(): Promise<ControlCenterView> {
  const [services, assistants, log] = await Promise.all([
    servicesView(),
    assistantsView(),
    prisma.activityLog.findMany({ where: { action_key: { in: LOG_ACTIONS } }, orderBy: { created_at: "desc" }, take: 20, select: { activity_id: true, action_key: true, metadata: true, created_at: true } }),
  ]);
  return { services, assistants, log: log.map(logEntry) };
}

function logKey(action: "saved" | "removed", id: ServiceId, name: string, userId: string, hint = "") {
  return prisma.activityLog.create({
    data: {
      actor_user_id: userId, entity_type: "service_key", action_key: `service_key.${action}`,
      message: action === "saved" ? `Поставлен ключ сервиса: ${name}${hint ? ` …${hint}` : ""}` : `Убран ключ сервиса: ${name}`,
      metadata: { service: id, ...(hint ? { hint } : {}) } as Prisma.InputJsonValue,
    },
  });
}

/** Checks the key at the service, then keeps it encrypted. A key the service refuses is not kept. */
export async function saveServiceKey(id: unknown, input: unknown, userId: string) {
  const service = externalService(id);
  if (!service) throw new ServiceKeyError("Такого сервиса нет.");
  const read = readKeyFields(service, input);
  if ("error" in read) throw new ServiceKeyError(read.error);
  const current = (await servicesView()).find((item) => item.id === service.id);
  if (!current?.canEnter) throw new ServiceKeyError("Ключ этого сервиса уже стоит на сервере CRM.");

  if (service.id === "stripe") {
    // Clients pay by the present key, so only a key that Stripe itself accepted takes its place.
    const check = await checkServiceKey("stripe", read.values);
    if (check.ok !== true) throw new ServiceKeyError(`${check.note}. Ключ не сохранён${current.state === "crm" ? ", прежний работает дальше" : ""}.`);
  }
  if (service.id === "stripe" || service.id === "google_ads") {
    try {
      if (service.id === "stripe") await saveStripeSecretKey(read.values.token, userId);
      else await saveServiceAccount(read.values.json, userId);
    } catch (error) {
      // Both name what is wrong with the form of the key and never repeat it; a database error is not theirs to show.
      const known = error instanceof Error && /[а-яё]/i.test(error.message);
      throw new ServiceKeyError(known ? error.message : "Ключ не сохранился. Попробуйте ещё раз.");
    }
  } else {
    const check = await checkServiceKey(service.id, read.values);
    if (check.ok === false) throw new ServiceKeyError(`${check.note}. Ключ не сохранён.`);
    const data = {
      secret_encrypted: encryptBankSecret(JSON.stringify(read.values)), key_hint: keyHint(service, read.values),
      check_ok: check.ok, check_note: check.note, expires_at: check.expires_at, updated_by: userId,
    };
    await prisma.serviceKey.upsert({ where: { service_id: service.id }, create: { service_id: service.id, ...data }, update: data });
  }
  await logKey("saved", service.id, service.name, userId, keyHint(service, read.values));
}

export async function removeServiceKey(id: unknown, userId: string) {
  const service = externalService(id);
  if (!service) throw new ServiceKeyError("Такого сервиса нет.");
  if (service.id === "stripe") await clearStripeSecretKey();
  else if (service.id === "google_ads") await clearServiceAccount();
  else await prisma.serviceKey.deleteMany({ where: { service_id: service.id } });
  await logKey("removed", service.id, service.name, userId);
}

/** For the CRM's own server calls to a service. Never return this from an API route or a connector tool. */
export async function getServiceKey(id: ServiceId): Promise<Record<string, string> | null> {
  const row = await prisma.serviceKey.findUnique({ where: { service_id: id }, select: { secret_encrypted: true } });
  if (!row) return null;
  try {
    return JSON.parse(decryptBankSecret(row.secret_encrypted)) as Record<string, string>;
  } catch {
    return null;
  }
}
