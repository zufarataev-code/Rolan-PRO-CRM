import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

import { prisma } from "@/lib/db";

export const AI_SCOPES = ["crm.read", "crm.write"] as const;
export type AiScope = (typeof AI_SCOPES)[number];

export function hashAiSecret(value: string) {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function pkceChallengeS256(verifier: string) {
  return createHash("sha256").update(verifier, "utf8").digest("base64url");
}

export function pkceMatches(verifier: string, challenge: string) {
  const actual = Buffer.from(pkceChallengeS256(verifier));
  const expected = Buffer.from(challenge);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function newAiSecret(prefix: string) {
  return `${prefix}${randomBytes(30).toString("base64url")}`;
}

export function allowedRedirectUri(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  } catch {
    return false;
  }
}

export function normalizeScopes(value: unknown, writeAllowed: boolean): AiScope[] {
  const raw = Array.isArray(value) ? value : typeof value === "string" ? value.split(/\s+/) : [];
  const scopes = new Set<AiScope>(["crm.read"]);
  if (writeAllowed && raw.includes("crm.write")) scopes.add("crm.write");
  return [...scopes];
}

export async function aiAssistantEnabled() {
  const row = await prisma.aiAssistantSettings.findUnique({ where: { settings_id: "primary" } });
  return row?.enabled === true;
}

export async function setAiAssistantEnabled(enabled: boolean, userId: string) {
  return prisma.aiAssistantSettings.upsert({
    where: { settings_id: "primary" },
    create: { settings_id: "primary", enabled, updated_by: userId },
    update: { enabled, updated_by: userId },
  });
}

export async function registerAiClient(input: { clientName: string; redirectUris: string[] }) {
  const name = input.clientName.trim().slice(0, 120) || "AI client";
  const redirectUris = [...new Set(input.redirectUris.map((item) => item.trim()).filter(allowedRedirectUri))].slice(0, 8);
  if (!redirectUris.length) return null;
  const clientId = newAiSecret("aic_");
  await prisma.aiOauthClient.create({
    data: { client_id: clientId, client_name: name, redirect_uris: redirectUris, scopes: ["crm.read"] },
  });
  return { client_id: clientId, client_name: name, redirect_uris: redirectUris };
}

export async function issueAiCode(input: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  ownerUserId: string;
  scopes: AiScope[];
}) {
  const client = await prisma.aiOauthClient.findFirst({ where: { client_id: input.clientId, revoked_at: null } });
  if (!client || !client.redirect_uris.includes(input.redirectUri)) return null;
  const code = newAiSecret("code_");
  await prisma.aiOauthCode.create({
    data: {
      code_hash: hashAiSecret(code),
      client_id: client.client_id,
      redirect_uri: input.redirectUri,
      code_challenge: input.challenge,
      owner_user_id: input.ownerUserId,
      scopes: input.scopes,
      expires_at: new Date(Date.now() + 5 * 60_000),
    },
  });
  await prisma.aiOauthClient.update({ where: { client_id: client.client_id }, data: { scopes: input.scopes } });
  return code;
}

async function storeToken(clientId: string, kind: string, scopes: string[], createdBy: string | null, ttlMs: number | null) {
  const token = newAiSecret(kind === "static" ? "rpk_ai_" : "rpk_at_");
  await prisma.aiOauthToken.create({
    data: {
      token_hash: hashAiSecret(token),
      token_prefix: token.slice(0, 12),
      client_id: clientId,
      kind,
      scopes,
      created_by: createdBy,
      expires_at: ttlMs ? new Date(Date.now() + ttlMs) : null,
    },
  });
  return token;
}

export async function exchangeAiCode(input: { code: string; verifier: string; clientId: string; redirectUri: string }) {
  const row = await prisma.aiOauthCode.findUnique({ where: { code_hash: hashAiSecret(input.code) } });
  if (!row || row.used_at || row.expires_at.getTime() < Date.now()) return null;
  if (row.client_id !== input.clientId || row.redirect_uri !== input.redirectUri) return null;
  if (!pkceMatches(input.verifier, row.code_challenge)) return null;
  await prisma.aiOauthCode.update({ where: { code_hash: row.code_hash }, data: { used_at: new Date() } });
  const access = await storeToken(row.client_id, "access", row.scopes, row.owner_user_id, 60 * 60_000);
  const refresh = await storeToken(row.client_id, "refresh", row.scopes, row.owner_user_id, 30 * 24 * 60 * 60_000);
  return { access_token: access, refresh_token: refresh, token_type: "Bearer", expires_in: 3600, scope: row.scopes.join(" ") };
}

export async function refreshAiToken(refreshToken: string, clientId: string) {
  const row = await prisma.aiOauthToken.findUnique({ where: { token_hash: hashAiSecret(refreshToken) } });
  if (!row || row.kind !== "refresh" || row.revoked_at || row.client_id !== clientId) return null;
  if (row.expires_at && row.expires_at.getTime() < Date.now()) return null;
  const client = await prisma.aiOauthClient.findFirst({ where: { client_id: clientId, revoked_at: null } });
  if (!client) return null;
  const access = await storeToken(clientId, "access", row.scopes, row.created_by, 60 * 60_000);
  return { access_token: access, refresh_token: refreshToken, token_type: "Bearer", expires_in: 3600, scope: row.scopes.join(" ") };
}

export async function createStaticAiToken(clientName: string, scopes: AiScope[], userId: string) {
  const clientId = newAiSecret("aic_");
  const name = clientName.trim().slice(0, 120) || "Grok Bot";
  await prisma.aiOauthClient.create({ data: { client_id: clientId, client_name: name, redirect_uris: [], scopes } });
  const token = await storeToken(clientId, "static", scopes, userId, null);
  return { client_id: clientId, client_name: name, token, scopes };
}

export async function verifyAiBearer(token: string) {
  if (!token) return null;
  const row = await prisma.aiOauthToken.findUnique({ where: { token_hash: hashAiSecret(token) } });
  if (!row || row.revoked_at || (row.kind !== "access" && row.kind !== "static")) return null;
  if (row.expires_at && row.expires_at.getTime() < Date.now()) return null;
  const client = await prisma.aiOauthClient.findFirst({ where: { client_id: row.client_id, revoked_at: null } });
  if (!client) return null;
  const now = new Date();
  await prisma.aiOauthToken.update({ where: { token_id: row.token_id }, data: { last_used_at: now } });
  await prisma.aiOauthClient.update({ where: { client_id: client.client_id }, data: { last_used_at: now } });
  return { clientId: client.client_id, clientName: client.client_name, scopes: row.scopes, ownerUserId: row.created_by };
}

export async function listAiClients() {
  return prisma.aiOauthClient.findMany({
    where: { revoked_at: null },
    orderBy: { created_at: "desc" },
    select: { client_id: true, client_name: true, scopes: true, last_used_at: true, created_at: true },
  });
}

export async function revokeAiClient(clientId: string) {
  const now = new Date();
  await prisma.aiOauthToken.updateMany({ where: { client_id: clientId, revoked_at: null }, data: { revoked_at: now } });
  const result = await prisma.aiOauthClient.updateMany({ where: { client_id: clientId, revoked_at: null }, data: { revoked_at: now } });
  return result.count;
}
