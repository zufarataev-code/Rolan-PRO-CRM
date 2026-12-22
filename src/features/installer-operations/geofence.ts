/**
 * Installer start and finish stay inside the project radius when the owner turns the switch on.
 * The switch ships off. Hours are start to finish. Pay still waits for the signed act.
 */

type Row = Record<string, unknown>;

export const GEOFENCE_OFF_MESSAGE = "Вы дальше 1 мили от объекта";

export function geofenceSettings(settings: unknown) {
  const row = settings && typeof settings === "object" ? (settings as Row) : {};
  const radius = Number(row.installerGeofenceRadiusMiles);
  return {
    enabled: row.installerGeofenceEnabled === true,
    radiusMiles: Number.isFinite(radius) && radius > 0 ? radius : 1,
  };
}

export function milesBetween(from: { lat: number; lon: number }, to: { lat: number; lon: number }) {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(to.lat - from.lat);
  const dLon = rad(to.lon - from.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function outsideGeofence(
  settings: unknown,
  site: { lat: number; lon: number } | null,
  here: { lat: number; lon: number } | null,
) {
  const rule = geofenceSettings(settings);
  if (!rule.enabled) return false;
  if (!site || !here) return true;
  return milesBetween(site, here) > rule.radiusMiles + 1e-6;
}

function sessions(order: Row) {
  const current = order.siteSessions;
  return current && typeof current === "object" && !Array.isArray(current) ? { ...(current as Row) } : {};
}

export function applyGeofenceAction(
  order: Row,
  input: {
    action: "start" | "finish" | "override";
    userId: string;
    at: string;
    reason?: string;
    actorId?: string;
  },
) {
  const next = sessions(order);
  const open = next[input.userId] && typeof next[input.userId] === "object" ? { ...(next[input.userId] as Row) } : {};
  if (input.action === "start") {
    if (open.startedAt && !open.finishedAt) return "already_started" as const;
    next[input.userId] = { startedAt: input.at };
  } else {
    if (!open.startedAt || open.finishedAt) return "not_started" as const;
    const started = Date.parse(String(open.startedAt));
    const finished = Date.parse(input.at);
    const hours = Number.isFinite(started) && Number.isFinite(finished) ? Math.max(0, (finished - started) / 3_600_000) : 0;
    next[input.userId] = {
      ...open,
      finishedAt: input.at,
      hours: Math.round(hours * 100) / 100,
      ...(input.action === "override" ? { overrideReason: String(input.reason || "").trim(), overrideBy: input.actorId || "" } : {}),
    };
    const labor = order.laborHours && typeof order.laborHours === "object" ? { ...(order.laborHours as Row) } : {};
    labor[input.userId] = Math.round(hours * 100) / 100;
    order.laborHours = labor;
  }
  order.siteSessions = next;
  return "ok" as const;
}

/** While the switch is on, a browser save cannot invent a start or finish. */
export function keepGeofenceSessions(current: Row, next: Row, owner = false) {
  if (!geofenceSettings(current.settings).enabled) return;
  const before = new Map(
    (Array.isArray(current.orders) ? current.orders : [])
      .filter((item): item is Row => Boolean(item) && typeof item === "object")
      .map((order) => [String(order.id ?? ""), order]),
  );
  for (const order of Array.isArray(next.orders) ? next.orders : []) {
    if (!order || typeof order !== "object") continue;
    const row = order as Row;
    const saved = before.get(String(row.id ?? ""));
    if (!saved) continue;
    if (saved.siteSessions === undefined) delete row.siteSessions;
    else row.siteSessions = saved.siteSessions;
    if (saved.laborHours === undefined) delete row.laborHours;
    else row.laborHours = saved.laborHours;
  }
  const settings = next.settings && typeof next.settings === "object" ? (next.settings as Row) : null;
  const savedSettings = current.settings && typeof current.settings === "object" ? (current.settings as Row) : {};
  if (settings && !owner) {
    settings.installerGeofenceEnabled = savedSettings.installerGeofenceEnabled === true;
    settings.installerGeofenceRadiusMiles = geofenceSettings(savedSettings).radiusMiles;
  }
}
