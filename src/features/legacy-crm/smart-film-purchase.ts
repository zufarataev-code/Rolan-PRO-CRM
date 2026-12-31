// Owner, 2026-12-22: smart film is bought from the factory for each project, so its cost is the
// owner's own purchase entered in the project (order.smartFilmPurchase), not a warehouse price.
// «Закупку материала будет не менеджер делать, а я» — only the owner enters it and sees its sum.
// The same holds for «Сумма» in a smart film purchase request; other films keep it for the manager.

type Row = Record<string, any>;

const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : [];

function purchaseEntered(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const amount = Number((value as Row).amount);
  return Number.isFinite(amount) && amount > 0;
}

/** The purchase requests for smart film in this workspace; the catalog says which film is smart. */
function smartFilmRequests(payload: Row, ...catalogs: Row[]): Row[] {
  const smart = new Set([payload, ...catalogs].flatMap((source) => rows(source.settings?.catalog))
    .filter((item) => isSmartFilmCategory(item.category)).map((item) => String(item.id ?? "")));
  return rows(payload.purchaseRequests).filter((request) => request.kind === "film" && smart.has(String(request.itemId ?? "")));
}

const REQUEST_SUM_HOLDERS = ["offer", "invoice"] as const;

/** «Сумма» of a smart film request in a save from anyone but the owner: the stored one stays, a new one is dropped. */
function protectSmartFilmRequestSum(current: Row, next: Row): void {
  const stored = new Map(smartFilmRequests(current, next).map((request) => [String(request.id ?? ""), request]));
  const own = new Set(smartFilmRequests(next, current));
  for (const request of rows(next.purchaseRequests)) {
    // A request that was for smart film stays protected even when the save names another film in it.
    const previous = stored.get(String(request.id ?? ""));
    if (!previous && !own.has(request)) continue;
    for (const key of REQUEST_SUM_HOLDERS) {
      const holder = request[key];
      if (!holder || typeof holder !== "object") continue;
      const before = previous?.[key];
      // Another invoice is another sum; the owner's own figure stays in the request itself.
      const same = key === "offer" || String(before?.attachedAt ?? "") === String(holder.attachedAt ?? "");
      if (same && before?.amount !== undefined) holder.amount = before.amount;
      else delete holder.amount;
    }
  }
}

/** A save from anyone but the owner keeps each project's stored purchase as it is. */
export function protectSmartFilmPurchase(current: Row, next: Row, owner: boolean): void {
  if (owner) return;
  const stored = new Map(rows(current.orders).map((order) => [String(order.id ?? ""), order]));
  for (const order of rows(next.orders)) {
    const previous = stored.get(String(order.id ?? ""));
    if (previous && previous.smartFilmPurchase !== undefined) order.smartFilmPurchase = structuredClone(previous.smartFilmPurchase);
    else delete order.smartFilmPurchase;
  }
  protectSmartFilmRequestSum(current, next);
}

/** Everyone but the owner sees only whether the purchase is entered, never its sum or invoice. */
export function redactSmartFilmPurchase(payload: Row, owner: boolean): void {
  if (owner) return;
  for (const order of rows(payload.orders)) {
    if (order.smartFilmPurchase === undefined) continue;
    if (purchaseEntered(order.smartFilmPurchase)) order.smartFilmPurchase = { entered: true };
    else delete order.smartFilmPurchase;
  }
  for (const request of smartFilmRequests(payload)) {
    for (const key of REQUEST_SUM_HOLDERS) if (request[key] && typeof request[key] === "object") delete request[key].amount;
  }
}

const SMART_CATEGORIES = new Set(["smart", "smart_film", "pdlc", "switchable", "switchable_film", "смарт", "смарт_пленка"]);

/** Same reading of a catalog category as canonicalCatalogCategory() in the legacy CRM. */
export function isSmartFilmCategory(category: unknown): boolean {
  const normalized = String(category ?? "").trim().toLowerCase().replace(/ё/g, "е")
    .replace(/[^a-zа-я0-9]+/g, "_").replace(/^_+|_+$/g, "");
  return SMART_CATEGORIES.has(normalized);
}

/** The stored purchase as compared between saves (a change triggers the owner's cost correction). */
export function smartFilmPurchaseFact(order: Row): string {
  const value = order?.smartFilmPurchase;
  if (!value || typeof value !== "object") return "";
  return String(Number((value as Row).amount) || 0);
}
