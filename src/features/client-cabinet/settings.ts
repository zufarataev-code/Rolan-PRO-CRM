import type { CabinetEligible, ClientCabinetSettings, Row } from "./types";

export const DEFAULT_CABINET_SETTINGS: ClientCabinetSettings = {
  enabled: false,
  linkHours: 168,
  codeMinutes: 60,
  codeLength: 6,
  eligible: "regular_or_b2b",
};

const ELIGIBLE = new Set<CabinetEligible>(["regular_or_b2b", "regular", "b2b", "all"]);

function num(value: unknown, fallback: number, min: number, max: number) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Missing settings mean the cabinet stays off. Nothing here is hardcoded as "on". */
export function readCabinetSettings(payload: { settings?: Row } | null | undefined): ClientCabinetSettings {
  const raw = payload?.settings && typeof payload.settings === "object" ? (payload.settings.clientCabinet as Row | undefined) : undefined;
  const src = raw && typeof raw === "object" ? raw : {};
  const eligible = ELIGIBLE.has(src.eligible as CabinetEligible) ? (src.eligible as CabinetEligible) : DEFAULT_CABINET_SETTINGS.eligible;
  return {
    enabled: src.enabled === true,
    linkHours: num(src.linkHours, DEFAULT_CABINET_SETTINGS.linkHours, 1, 24 * 90),
    codeMinutes: num(src.codeMinutes, DEFAULT_CABINET_SETTINGS.codeMinutes, 5, 24 * 60),
    codeLength: num(src.codeLength, DEFAULT_CABINET_SETTINGS.codeLength, 4, 8),
    eligible,
  };
}

export function clientIsB2b(client: Row) {
  return String(client.accountType ?? "") === "b2b" || client.b2b === true;
}

export function clientIsRegular(client: Row) {
  return String(client.relationshipType ?? client.relationship ?? "") === "regular";
}

export function clientEligibleForCabinet(client: Row, settings: ClientCabinetSettings) {
  const b2b = clientIsB2b(client);
  const regular = clientIsRegular(client);
  if (settings.eligible === "all") return true;
  if (settings.eligible === "b2b") return b2b;
  if (settings.eligible === "regular") return regular;
  return b2b || regular;
}

export function writeCabinetSettings(payload: Row, patch: Partial<ClientCabinetSettings>): Row {
  const settings = payload.settings && typeof payload.settings === "object" ? { ...(payload.settings as Row) } : {};
  const current = readCabinetSettings({ settings });
  settings.clientCabinet = readCabinetSettings({ settings: { clientCabinet: { ...current, ...patch, enabled: patch.enabled === undefined ? current.enabled : patch.enabled === true } } });
  return { ...payload, settings };
}
