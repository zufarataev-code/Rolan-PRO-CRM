import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

import type { ClientCabinetSettings, Row } from "./types";
import { CABINET_COOKIE } from "./types";

const SESSION_SCOPE = "client-cabinet:v1:";
const CODE_SCOPE = "client-cabinet-code:v1:";

export type PortalAccess = {
  enabled?: boolean;
  token?: string;
  grantedAt?: string;
  grantedBy?: string;
  revokedAt?: string | null;
};

export type CabinetLogin = {
  codeHash: string;
  expiresAt: string;
  issuedAt: string;
  issuedBy: string;
};

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export function hashCabinetCode(code: string, secret: string) {
  return createHmac("sha256", secret).update(CODE_SCOPE + code.trim()).digest("hex");
}

export function newCabinetToken() {
  return randomBytes(24).toString("hex");
}

export function newCabinetCode(length: number) {
  const size = Math.min(8, Math.max(4, length));
  let code = "";
  for (let i = 0; i < size; i += 1) code += String(randomInt(0, 10));
  return code;
}

export function portalAccessOf(client: Row): PortalAccess | null {
  const access = client.portalAccess;
  if (!access || typeof access !== "object") return null;
  return access as PortalAccess;
}

export function activePortalToken(client: Row, settings: ClientCabinetSettings, now = new Date()) {
  const access = portalAccessOf(client);
  if (!access?.enabled || !access.token || access.revokedAt) return null;
  if (access.grantedAt) {
    const granted = Date.parse(access.grantedAt);
    if (Number.isFinite(granted) && granted + settings.linkHours * 3_600_000 <= now.getTime()) return null;
  }
  return access.token;
}

export function findClientByPortalToken(clients: Row[], token: string, settings: ClientCabinetSettings, now = new Date()) {
  if (!token || token.length < 16 || token.length > 128) return null;
  return clients.find((client) => activePortalToken(client, settings, now) === token) ?? null;
}

export function cabinetLoginOf(client: Row): CabinetLogin | null {
  const login = client.cabinetLogin;
  if (!login || typeof login !== "object") return null;
  const row = login as CabinetLogin;
  return row.codeHash && row.expiresAt ? row : null;
}

export function findClientByCabinetCode(clients: Row[], code: string, secret: string, now = new Date()) {
  const trimmed = String(code ?? "").trim();
  if (!/^\d{4,8}$/.test(trimmed)) return null;
  const hash = hashCabinetCode(trimmed, secret);
  return clients.find((client) => {
    const login = cabinetLoginOf(client);
    if (!login || Date.parse(login.expiresAt) <= now.getTime()) return false;
    return safeEqual(login.codeHash, hash);
  }) ?? null;
}

export function issuePortalAccess(client: Row, actorId: string, rotate: boolean, now = new Date(), linkHours = 168): Row {
  const previous = portalAccessOf(client);
  const granted = previous?.grantedAt ? Date.parse(previous.grantedAt) : NaN;
  const expired = Number.isFinite(granted) && granted + linkHours * 3_600_000 <= now.getTime();
  const keep = !rotate && previous?.enabled && previous.token && !previous.revokedAt && !expired;
  return {
    ...client,
    portalAccess: {
      enabled: true,
      token: keep ? previous!.token : newCabinetToken(),
      grantedAt: keep && previous?.grantedAt ? previous.grantedAt : now.toISOString(),
      grantedBy: actorId,
      revokedAt: null,
    },
    updatedAt: now.toISOString(),
  };
}

export function revokePortalAccess(client: Row, actorId: string, now = new Date()): Row {
  return {
    ...client,
    portalAccess: { ...(portalAccessOf(client) ?? {}), enabled: false, revokedAt: now.toISOString(), revokedBy: actorId },
    cabinetLogin: null,
    updatedAt: now.toISOString(),
  };
}

export function issueCabinetCode(client: Row, actorId: string, settings: ClientCabinetSettings, secret: string, now = new Date()) {
  const code = newCabinetCode(settings.codeLength);
  const expiresAt = new Date(now.getTime() + settings.codeMinutes * 60_000).toISOString();
  return {
    code,
    expiresAt,
    client: {
      ...client,
      cabinetLogin: { codeHash: hashCabinetCode(code, secret), expiresAt, issuedAt: now.toISOString(), issuedBy: actorId },
      updatedAt: now.toISOString(),
    },
  };
}

function sessionSignature(secret: string, payload: string) {
  return createHmac("sha256", secret).update(SESSION_SCOPE + payload).digest("base64url");
}

export function signCabinetSession(clientId: string, secret: string, hours: number, now = new Date()) {
  const expires = now.getTime() + hours * 3_600_000;
  const payload = Buffer.from(`${clientId}|${expires}`).toString("base64url");
  return `${payload}.${sessionSignature(secret, payload)}`;
}

export function readCabinetSession(token: string | undefined, secret: string, now = new Date()) {
  if (!token || token.length > 240) return null;
  const [payload, sig, extra] = token.split(".");
  if (!payload || !sig || extra !== undefined) return null;
  const expected = sessionSignature(secret, payload);
  if (!safeEqual(expected, sig)) return null;
  const [clientId, expires] = Buffer.from(payload, "base64url").toString("utf8").split("|");
  if (!clientId || !/^\d{10,16}$/.test(expires ?? "")) return null;
  if (Number(expires) <= now.getTime()) return null;
  return { clientId };
}

export function cabinetCookieHeader(value: string, maxAgeSeconds: number) {
  return `${CABINET_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}`;
}

export function hashTokenHint(token: string) {
  return createHash("sha256").update(token).digest("hex").slice(0, 8);
}
