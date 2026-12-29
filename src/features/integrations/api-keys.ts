import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/db";

/**
 * Owner, 2026-10-25: «сделай API ключ нашей CRM, чтобы подключить Google Ads».
 * One active key per integration. The key is shown once; the CRM keeps only its
 * SHA-256 hash, so a database copy does not reveal it.
 */
export const INTEGRATION_KEY_PREFIX = "rpk_";
// Owner, 2026-11-22 21:55: «дай API ключ нашей CRM для бота-ассистента… полный доступ».
// The assistant key acts as the owner who issued it, on every /api/v1 route.
// Owner, 2026-12-07: «чтобы тебе CRM была доступна… и талисман… GPT». One key per AI
// connector of the CRM gateway (/api/mcp); each reads, and writes only when the owner allows.
// The pwi_phone key opens only /phone-crm/v1 (contacts, Do Not Call, finished calls).
export const INTEGRATIONS = ["google_ads", "assistant", "claude", "chatgpt", "pwi_phone"] as const;
export type IntegrationName = (typeof INTEGRATIONS)[number];
export const AI_GATEWAY_INTEGRATIONS = ["claude", "chatgpt"] as const;
export type AiGatewayIntegration = (typeof AI_GATEWAY_INTEGRATIONS)[number];

export function isAiGatewayIntegration(value: unknown): value is AiGatewayIntegration {
  return typeof value === "string" && (AI_GATEWAY_INTEGRATIONS as readonly string[]).includes(value);
}

export function isIntegrationName(value: unknown): value is IntegrationName {
  return typeof value === "string" && (INTEGRATIONS as readonly string[]).includes(value);
}

export function hashIntegrationKey(key: string) {
  return createHash("sha256").update(key, "utf8").digest("hex");
}

export function generateIntegrationKey() {
  return `${INTEGRATION_KEY_PREFIX}${randomBytes(30).toString("base64url")}`;
}

/** Bearer token from the Authorization header (or X-Api-Key). */
export function integrationKeyFromHeaders(headers: Headers) {
  const auth = headers.get("authorization")?.trim() ?? "";
  if (auth.toLowerCase().startsWith("bearer ")) return auth.slice(7).trim();
  return headers.get("x-api-key")?.trim() ?? "";
}

export async function createIntegrationKey(
  integration: IntegrationName,
  actorUserId: string | null,
  options: { allowWrites?: boolean } = {},
) {
  const key = generateIntegrationKey();
  const allowWrites = isAiGatewayIntegration(integration) && options.allowWrites === true;
  const now = new Date();
  // A new key replaces the old one: the old script stops working at once.
  await prisma.$transaction([
    prisma.integrationApiKey.updateMany({ where: { integration, revoked_at: null }, data: { revoked_at: now } }),
    prisma.integrationApiKey.create({
      data: {
        integration,
        key_hash: hashIntegrationKey(key),
        key_prefix: key.slice(0, 10),
        created_by: actorUserId,
        allow_writes: allowWrites,
      },
    }),
  ]);
  return { key, key_prefix: key.slice(0, 10), created_at: now.toISOString(), allow_writes: allowWrites };
}

export async function revokeIntegrationKeys(integration: IntegrationName) {
  const result = await prisma.integrationApiKey.updateMany({ where: { integration, revoked_at: null }, data: { revoked_at: new Date() } });
  return { revoked: result.count };
}

export async function integrationKeySummary(integration: IntegrationName) {
  const active = await prisma.integrationApiKey.findFirst({
    where: { integration, revoked_at: null },
    orderBy: { created_at: "desc" },
    select: { key_prefix: true, created_at: true, last_used_at: true, allow_writes: true },
  });
  return active
    ? { active: true, key_prefix: active.key_prefix, created_at: active.created_at, last_used_at: active.last_used_at, allow_writes: active.allow_writes }
    : { active: false, key_prefix: null, created_at: null, last_used_at: null, allow_writes: false };
}

/** Owner only: let the active AI gateway key write into the CRM, or take that back. */
export async function setAiGatewayWrites(integration: AiGatewayIntegration, allowWrites: boolean) {
  const result = await prisma.integrationApiKey.updateMany({
    where: { integration, revoked_at: null },
    data: { allow_writes: allowWrites },
  });
  return { updated: result.count, allow_writes: allowWrites };
}

/** The active AI gateway key behind `key`: which connector it is and whether it may write. */
export async function verifyAiGatewayKey(key: string) {
  if (!key.startsWith(INTEGRATION_KEY_PREFIX) || key.length < 30 || key.length > 120) return null;
  const hash = hashIntegrationKey(key);
  const row = await prisma.integrationApiKey.findUnique({
    where: { key_hash: hash },
    select: { key_id: true, key_hash: true, integration: true, revoked_at: true, allow_writes: true },
  });
  if (!row || row.revoked_at || !isAiGatewayIntegration(row.integration)) return null;
  if (!timingSafeEqual(Buffer.from(row.key_hash, "utf8"), Buffer.from(hash, "utf8"))) return null;
  await prisma.integrationApiKey.update({ where: { key_id: row.key_id }, data: { last_used_at: new Date() } });
  return { integration: row.integration, allowWrites: row.allow_writes };
}

/** The key is valid for this integration and not revoked; marks it used. */
export async function verifyIntegrationKey(integration: IntegrationName, key: string) {
  if (!key.startsWith(INTEGRATION_KEY_PREFIX) || key.length < 30 || key.length > 120) return false;
  const hash = hashIntegrationKey(key);
  const row = await prisma.integrationApiKey.findUnique({ where: { key_hash: hash }, select: { key_id: true, key_hash: true, integration: true, revoked_at: true } });
  if (!row || row.integration !== integration || row.revoked_at) return false;
  if (!timingSafeEqual(Buffer.from(row.key_hash, "utf8"), Buffer.from(hash, "utf8"))) return false;
  await prisma.integrationApiKey.update({ where: { key_id: row.key_id }, data: { last_used_at: new Date() } });
  return true;
}

/** Ties the PWI Phone key to the first PWI Phone company that uses it; false for any other company. */
export async function pinIntegrationKeyOrganization(key: string, organizationId: string) {
  const key_hash = hashIntegrationKey(key);
  await prisma.integrationApiKey.updateMany({ where: { key_hash, organization_id: null }, data: { organization_id: organizationId } });
  const row = await prisma.integrationApiKey.findUnique({ where: { key_hash }, select: { organization_id: true } });
  return row?.organization_id === organizationId;
}

/** The owner an assistant key acts for, or null (wrong, revoked, or the owner is gone). */
export async function assistantKeyOwnerId(key: string) {
  if (!(await verifyIntegrationKey("assistant", key))) return null;
  const row = await prisma.integrationApiKey.findUnique({ where: { key_hash: hashIntegrationKey(key) }, select: { created_by: true } });
  return row?.created_by ?? null;
}
