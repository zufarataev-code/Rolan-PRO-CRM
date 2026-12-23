import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { requiredFieldRules, type RequiredFieldKey } from "@/features/crm-shell/contact-field-rules";

export const CONTACT_FILL_DAYS = 14;
const SCOPE = "contact-fill:v1:";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ContactFillLink = {
  nonceHash: string;
  clientId: string;
  managerId: string;
  expiresAt: string;
  usedAt: string | null;
  attempts: number;
};

export type ContactFillValues = Record<RequiredFieldKey, string> & { channel: string };

function signature(secret: string, payload: string) {
  return createHmac("sha256", secret).update(SCOPE + payload).digest("base64url");
}

export function hashNonce(nonce: string) {
  return createHash("sha256").update(nonce).digest("hex");
}

export function signContactFillToken(clientId: string, secret: string, now = new Date(), days = CONTACT_FILL_DAYS) {
  const nonce = randomBytes(16).toString("base64url");
  const expires = now.getTime() + days * 86_400_000;
  const payload = Buffer.from(`${clientId}|${nonce}|${expires}`).toString("base64url");
  return { token: `${payload}.${signature(secret, payload)}`, nonce, expiresAt: new Date(expires).toISOString() };
}

export function readContactFillToken(token: string, secret: string, now = new Date()) {
  if (typeof token !== "string" || token.length > 240) return null;
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = Buffer.from(signature(secret, payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const [clientId, nonce, expires] = Buffer.from(payload, "base64url").toString("utf8").split("|");
  if (!clientId || !nonce || !/^\d{10,16}$/.test(expires ?? "")) return null;
  if (Number(expires) <= now.getTime()) return null;
  return { clientId, nonce };
}

export function contactFillSms(firstName: string, link: string) {
  const first = firstName.trim().split(/\s+/)[0] || "";
  return `Hi${first ? ` ${first}` : ""}, this is Rolan Pro. Please fill in your contact details here so we can email you the proposal: ${link}`;
}

function text(value: unknown) {
  return String(value ?? "").trim();
}

export function clientFillFields(client: Record<string, unknown>, settings: unknown) {
  const rules = requiredFieldRules(settings);
  const values: ContactFillValues = {
    firstName: text(client.firstName || client.name),
    lastName: text(client.lastName),
    phone: text(client.phone),
    email: text(client.email),
    address: text(client.address),
    channel: text(client.preferredChannel),
  };
  const keys = (["firstName", "lastName", "phone", "email", "address"] as RequiredFieldKey[]).filter((key) => {
    const required = rules.clientCreate[key] || rules.projectCreate[key] || rules.proposalSend[key];
    return required || !values[key];
  });
  return { values, keys, required: rules.proposalSend };
}

export function readContactFillInput(body: Record<string, unknown> | null, keys: RequiredFieldKey[], required: Record<RequiredFieldKey, boolean>) {
  const input = {
    firstName: text(body?.firstName).slice(0, 80),
    lastName: text(body?.lastName).slice(0, 80),
    phone: text(body?.phone).slice(0, 40),
    email: text(body?.email).toLowerCase().slice(0, 191),
    address: text(body?.address).slice(0, 300),
    channel: text(body?.channel).slice(0, 40),
  };
  for (const key of keys) {
    if (required[key] && !input[key]) return { error: "Please fill in every required field." };
  }
  if (keys.includes("email") && input.email && !EMAIL.test(input.email)) return { error: "Please check your email address." };
  if (keys.includes("phone") && input.phone && input.phone.replace(/\D/g, "").length < 10) return { error: "Please enter a 10-digit phone number." };
  return { input };
}

export function applyContactFill(
  client: Record<string, unknown>,
  input: ContactFillValues,
  keys: RequiredFieldKey[],
) {
  const next = { ...client };
  const filled: string[] = [];
  const conflicts: Array<{ field: string; current: string; offered: string }> = [];
  for (const key of keys) {
    const current = text(client[key === "address" ? "address" : key]);
    const offered = text(input[key]);
    if (!offered) continue;
    if (!current) {
      next[key] = offered;
      filled.push(key);
    } else if (current.toLowerCase() !== offered.toLowerCase()) {
      conflicts.push({ field: key, current, offered });
    }
  }
  if (input.channel && !text(client.preferredChannel)) {
    next.preferredChannel = input.channel;
    filled.push("channel");
  }
  return { next, filled, conflicts };
}
