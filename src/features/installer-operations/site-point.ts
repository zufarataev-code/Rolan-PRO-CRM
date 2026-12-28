type Row = Record<string, unknown>;

export type SitePoint = { lat: number; lon: number };

export function point(lat: unknown, lon: unknown): SitePoint | null {
  // An empty value is no place at all, not the point 0, 0.
  if (lat == null || lon == null || lat === "" || lon === "") return null;
  const latitude = Number(lat);
  const longitude = Number(lon);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
  return { lat: latitude, lon: longitude };
}

/** Where the job is: the saved point first, then its address on the same open map the page uses. */
export async function sitePoint(order: Row, clients: Row[]) {
  const saved = point(order.siteLat, order.siteLon);
  if (saved) return saved;
  const client = clients.find((item) => String(item.id ?? "") === String(order.clientId ?? ""));
  return addressPoint(String(order.address || order.siteAddress || client?.address || client?.siteAddress || ""));
}

const known = new Map<string, SitePoint>();

export async function addressPoint(value: unknown): Promise<SitePoint | null> {
  const address = String(value || "").trim();
  if (!address) return null;
  const saved = known.get(address);
  if (saved) return saved;
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(address)}`;
  const response = await fetch(url, { headers: { "User-Agent": "RolanPRO-CRM-geofence" }, signal: AbortSignal.timeout(4000) }).catch(() => null);
  const rows = response?.ok ? ((await response.json().catch(() => null)) as { lat?: string; lon?: string }[] | null) : null;
  const found = point(rows?.[0]?.lat, rows?.[0]?.lon);
  if (found) {
    if (known.size > 500) known.clear();
    known.set(address, found);
  }
  return found;
}
