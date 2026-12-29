import type { NextRequest } from "next/server";

import { findClientByCabinetCode, signCabinetSession } from "@/features/client-cabinet/access";
import { clientEligibleForCabinet, readCabinetSettings } from "@/features/client-cabinet/settings";
import { CABINET_COOKIE } from "@/features/client-cabinet/types";
import { clientsOf, payloadOf, readWorkspace } from "@/features/client-cabinet/workspace";
import { getEnv } from "@/lib/env";
import { apiError, apiSuccess } from "@/lib/http/api-response";

export const dynamic = "force-dynamic";

const hits = new Map<string, { count: number; reset: number }>();

function limited(key: string) {
  const now = Date.now();
  const row = hits.get(key);
  if (!row || row.reset < now) {
    hits.set(key, { count: 1, reset: now + 15 * 60_000 });
    return false;
  }
  row.count += 1;
  return row.count > 12;
}

/** Code login. The CRM never sends the code: the owner copies it from the client card. */
export async function POST(request: NextRequest) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (limited(ip)) return apiError(429, "rate_limited", "Please wait and try again.");
  const body = (await request.json().catch(() => null)) as { code?: string } | null;
  const code = String(body?.code ?? "").trim();
  const row = await readWorkspace();
  const payload = payloadOf(row?.payload);
  if (!payload) return apiError(404, "not_found", "This cabinet is not available.");
  const settings = readCabinetSettings(payload);
  if (!settings.enabled) return apiError(403, "cabinet_off", "The client cabinet is turned off.");
  const client = findClientByCabinetCode(clientsOf(payload), code, getEnv().authSecret);
  if (!client || !clientEligibleForCabinet(client, settings)) return apiError(401, "invalid_code", "That code is not valid.");
  const token = signCabinetSession(String(client.id), getEnv().authSecret, settings.linkHours);
  const response = apiSuccess({ ok: true, next: "/cabinet" });
  response.cookies.set(CABINET_COOKIE, token, { httpOnly: true, sameSite: "lax", path: "/", maxAge: settings.linkHours * 3600 });
  return response;
}
