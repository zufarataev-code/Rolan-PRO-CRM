import { cookies } from "next/headers";

import { getEnv } from "@/lib/env";

import { activePortalToken, findClientByPortalToken, readCabinetSession } from "./access";
import { readBuildings } from "./buildings";
import { buildClientCabinetView } from "./model";
import { clientEligibleForCabinet, readCabinetSettings } from "./settings";
import type { ClientCabinetView, Row } from "./types";
import { CABINET_COOKIE } from "./types";
import { clientsOf, payloadOf, readWorkspace } from "./workspace";

export async function loadPublicCabinet(token?: string): Promise<{ view: ClientCabinetView | null; reason: "off" | "closed" | "ok" }> {
  const row = await readWorkspace();
  const payload = payloadOf(row?.payload);
  if (!payload) return { view: null, reason: "closed" };
  const settings = readCabinetSettings(payload);
  if (!settings.enabled) return { view: null, reason: "off" };
  const clients = clientsOf(payload);
  let client: Row | null = null;
  if (token) client = findClientByPortalToken(clients, token, settings);
  if (!client) {
    const jar = await cookies();
    const session = readCabinetSession(jar.get(CABINET_COOKIE)?.value, getEnv().authSecret);
    if (session) client = clients.find((item) => String(item.id) === session.clientId) ?? null;
  }
  // A revoked or expired link closes the cookie session too.
  if (!client || !activePortalToken(client, settings) || !clientEligibleForCabinet(client, settings)) return { view: null, reason: "closed" };
  return { view: buildClientCabinetView(payload, client, readBuildings(payload)), reason: "ok" };
}
