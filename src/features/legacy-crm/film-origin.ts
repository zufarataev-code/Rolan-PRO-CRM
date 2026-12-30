// Owner, 2026-12-28: «Меня будет спрашивать, потому что я отвечаю. Менеджер не должен видеть, откуда приходит плёнка».
// In «Подготовка материала» the supplier, the order number, the sum and the tracking number are the owner's alone:
// nobody else receives them from the server, and a save from anyone else keeps the stored ones.

type Row = Record<string, any>;

const ORIGIN_FIELDS = ["supplier", "po", "cost", "tracking"] as const;

const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];

export function redactFilmOrigin(payload: Row, owner: boolean): void {
  if (owner) return;
  for (const order of rows(payload.orders)) {
    if (!order.materialReadiness || typeof order.materialReadiness !== "object") continue;
    for (const field of ORIGIN_FIELDS) delete order.materialReadiness[field];
  }
}

export function protectFilmOrigin(current: Row, next: Row, owner: boolean): void {
  if (owner) return;
  const stored = new Map(rows(current.orders).map((order) => [String(order.id ?? ""), order]));
  for (const order of rows(next.orders)) {
    if (!order.materialReadiness || typeof order.materialReadiness !== "object") continue;
    const previous = stored.get(String(order.id ?? ""))?.materialReadiness;
    for (const field of ORIGIN_FIELDS) {
      if (previous && previous[field] !== undefined) order.materialReadiness[field] = previous[field];
      else delete order.materialReadiness[field];
    }
  }
  // The automatic apology to clients is the owner's switch.
  if (next.settings && typeof next.settings === "object") {
    if (current.settings?.filmDelivery === undefined) delete next.settings.filmDelivery;
    else next.settings.filmDelivery = structuredClone(current.settings.filmDelivery);
  }
}
