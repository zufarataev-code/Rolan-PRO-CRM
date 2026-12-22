import type { Prisma } from "@prisma/client";

import {
  applyContactFill,
  clientFillFields,
  contactFillSms,
  hashNonce,
  readContactFillInput,
  readContactFillToken,
  signContactFillToken,
  type ContactFillLink,
} from "@/features/crm-shell/contact-fill";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

const hits = new Map<string, { count: number; reset: number }>();

export function contactFillRateLimited(key: string, now = Date.now()) {
  const row = hits.get(key);
  if (!row || row.reset < now) {
    hits.set(key, { count: 1, reset: now + 60 * 60 * 1000 });
    return false;
  }
  row.count += 1;
  return row.count > 20;
}

function payloadOf(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function linksOf(payload: Record<string, unknown>) {
  return Array.isArray(payload.contactFillLinks) ? payload.contactFillLinks as ContactFillLink[] : [];
}

async function savePayload(revision: number, payload: Record<string, unknown>) {
  const updated = await prisma.legacyWorkspace.updateMany({
    where: { workspace_id: "primary", revision },
    data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
  });
  return updated.count === 1;
}

export async function createContactFillLink(clientId: string, managerId: string) {
  const row = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
  const payload = payloadOf(row?.payload);
  if (!row || !payload) return null;
  const clients = Array.isArray(payload.clients) ? payload.clients as Array<Record<string, unknown>> : [];
  const client = clients.find((item) => String(item.id ?? "") === clientId);
  if (!client) return null;
  const signed = signContactFillToken(clientId, getEnv().authSecret);
  const link: ContactFillLink = {
    nonceHash: hashNonce(signed.nonce),
    clientId,
    managerId,
    expiresAt: signed.expiresAt,
    usedAt: null,
    attempts: 0,
  };
  const next = { ...payload, contactFillLinks: [...linksOf(payload).filter((item) => item.clientId !== clientId || item.usedAt), link].slice(-200) };
  if (!(await savePayload(row.revision, next))) return null;
  const url = `${getEnv().appUrl.replace(/\/$/, "")}/c/${signed.token}`;
  return { url, sms: contactFillSms(String(client.firstName || client.name || ""), url), expiresAt: signed.expiresAt };
}

async function openLink(token: string) {
  const parsed = readContactFillToken(token, getEnv().authSecret);
  if (!parsed) return null;
  const row = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
  const payload = payloadOf(row?.payload);
  if (!row || !payload) return null;
  const link = linksOf(payload).find((item) => item.nonceHash === hashNonce(parsed.nonce) && item.clientId === parsed.clientId);
  if (!link || link.usedAt || Date.parse(link.expiresAt) <= Date.now()) return null;
  const clients = Array.isArray(payload.clients) ? payload.clients as Array<Record<string, unknown>> : [];
  const client = clients.find((item) => String(item.id ?? "") === parsed.clientId);
  if (!client) return null;
  return { row, payload, link, client, parsed };
}

export async function readContactFillForm(token: string) {
  const open = await openLink(token);
  if (!open) return null;
  const shown = clientFillFields(open.client, (open.payload.settings ?? {}) as Record<string, unknown>);
  const fields: Record<string, string> = {};
  for (const key of shown.keys) fields[key] = shown.values[key];
  return { fields, keys: shown.keys, required: shown.required, channel: shown.values.channel };
}

export async function saveContactFillForm(token: string, body: Record<string, unknown> | null) {
  const open = await openLink(token);
  if (!open) return { error: "gone" as const };
  if (open.link.attempts >= 8) return { error: "gone" as const };
  const shown = clientFillFields(open.client, (open.payload.settings ?? {}) as Record<string, unknown>);
  const parsed = readContactFillInput(body, shown.keys, shown.required);
  if (!parsed.input) {
    open.link.attempts += 1;
    await savePayload(open.row.revision, open.payload);
    return { error: "invalid" as const, message: parsed.error };
  }
  const applied = applyContactFill(open.client, parsed.input, shown.keys);
  const clients = (open.payload.clients as Array<Record<string, unknown>>).map((item) => String(item.id ?? "") === open.parsed.clientId ? applied.next : item);
  const links = linksOf(open.payload).map((item) => item.nonceHash === open.link.nonceHash ? { ...item, usedAt: new Date().toISOString(), attempts: item.attempts + 1 } : item);
  const notifications = Array.isArray(open.payload.notifications) ? open.payload.notifications as Array<Record<string, unknown>> : [];
  const note = applied.conflicts.length
    ? `Клиент прислал другие данные. Проверьте расхождение, карточка сама не перезаписана.`
    : `Клиент заполнил контактные данные.`;
  notifications.push({
    id: `n${Date.now().toString(36)}`,
    userId: open.link.managerId,
    title: "Данные клиента",
    body: note,
    link: `#/client/${open.parsed.clientId}`,
    readAt: null,
    createdAt: new Date().toISOString(),
  });
  const pending = Array.isArray(open.payload.contactFillDiffs) ? open.payload.contactFillDiffs as unknown[] : [];
  if (applied.conflicts.length) pending.push({ clientId: open.parsed.clientId, at: new Date().toISOString(), conflicts: applied.conflicts, source: "client form" });
  const history = Array.isArray(applied.next.history) ? applied.next.history as unknown[] : [];
  if (applied.filled.length) {
    applied.next.history = [...history, { at: new Date().toISOString(), source: "client form", fields: applied.filled }];
  }
  const next = { ...open.payload, clients, contactFillLinks: links, notifications, contactFillDiffs: pending.slice(-100) };
  if (!(await savePayload(open.row.revision, next))) return { error: "busy" as const };
  return { ok: true as const, conflicts: applied.conflicts.length };
}
