/**
 * Points the orders map can trust. A failed lookup from the billing-off period
 * was sometimes stored as 0,0 or as an empty coordinate, and one such point
 * pulls Google's fitBounds out to the whole world.
 */

export type MapPoint = { lat: number; lng: number };

/** Greater Los Angeles, including Ventura County and the near Inland Empire. */
export const GREATER_LA = { south: 33.4, north: 34.9, west: -119.6, east: -117.4 };

export const LA_FALLBACK: MapPoint = { lat: 34.15, lng: -118.8 };

export function usablePoint(lat: unknown, lng: unknown): MapPoint | null {
  const point = { lat: Number(lat), lng: Number(lng) };
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  if (point.lat === 0 && point.lng === 0) return null;
  if (Math.abs(point.lat) > 90 || Math.abs(point.lng) > 180) return null;
  return point;
}

export function inGreaterLA(point: MapPoint) {
  return point.lat >= GREATER_LA.south && point.lat <= GREATER_LA.north && point.lng >= GREATER_LA.west && point.lng <= GREATER_LA.east;
}

/**
 * Opening view: the order pins in Greater LA. The office star is added only when
 * it sits with those orders. A pin outside the county stays on the map, but it
 * does not open the view on the whole world. With no local pin, every usable
 * point is used, and an empty list falls back to Los Angeles.
 */
export function pointsForOpeningView(orderPoints: MapPoint[], office: MapPoint | null): MapPoint[] {
  const orders = orderPoints.map((point) => usablePoint(point.lat, point.lng)).filter((point): point is MapPoint => Boolean(point));
  const local = orders.filter(inGreaterLA);
  const focus = [...(local.length ? local : orders)];
  const officePoint = office ? usablePoint(office.lat, office.lng) : null;
  // Keep the office in the opening view only when it sits with the orders being framed.
  if (officePoint && (!local.length || inGreaterLA(officePoint))) focus.push(officePoint);
  return focus.length ? focus : [LA_FALLBACK];
}

/** Pins that share a spot (about 40 m) become one cluster so they do not hide each other. */
export function clusterPins<T extends { point: MapPoint }>(pins: T[], cell = 0.0004): { point: MapPoint; items: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const pin of pins) {
    const point = usablePoint(pin.point.lat, pin.point.lng);
    if (!point) continue;
    const key = `${Math.round(point.lat / cell)}:${Math.round(point.lng / cell)}`;
    const list = groups.get(key) ?? [];
    list.push(pin);
    groups.set(key, list);
  }
  return [...groups.values()].map((items) => ({
    point: {
      lat: items.reduce((sum, item) => sum + item.point.lat, 0) / items.length,
      lng: items.reduce((sum, item) => sum + item.point.lng, 0) / items.length,
    },
    items,
  }));
}

/** A remembered lookup is reused only when it is a real point. Failures are looked up again. */
export function cachedPoint(value: unknown): MapPoint | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { lat?: unknown; lng?: unknown; lon?: unknown; notFound?: unknown };
  if (row.notFound) return null;
  return usablePoint(row.lat, row.lng ?? row.lon);
}
