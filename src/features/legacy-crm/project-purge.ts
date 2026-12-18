/**
 * Permanent delete of a project (Owner, 2026-12-18): «когда я удаляю проекты, они должны
 * удаляться полностью. Не в архив, а полностью из CRM-системы. Для того, чтобы я мог повторно
 * создавать». The archive keeps the contact, so a new order with the same phone or email
 * finds it again. A permanent delete is the owner's alone and takes the project, and — when
 * no other project needs it, or the owner asks for it — the contact with everything that
 * points at them, so the phone and email are free again.
 *
 * Kept on purpose (the company's own money and stock history, as for an archived project):
 * bank transactions, payroll payments, inventory movements, and purchases already ordered
 * from a vendor (they lose the link to the project, nothing else).
 *
 * The ids of what was deleted stay in `purgedRecords` (ids only, no client data), so a
 * browser that still holds the old copy cannot save the project or the contact back.
 */
type JsonRecord = Record<string, unknown>;

export const PURGED_RECORDS_KEY = "purgedRecords";
const TOMBSTONE_LIMIT = 2000;

/** Lists whose entries belong to one project or one contact and go with them. */
const OWNED_LISTS = ["tasks", "proposals", "calls", "smsLog", "reviews", "messages"] as const;
const OPEN_PURCHASE_STATUSES = new Set(["draft", "cancelled"]);

export type ProjectPurgePlan = {
  orderIds: string[];
  orderNumbers: string[];
  clientId: string | null;
  clientName: string;
  contactRemoved: boolean;
  /** Projects of the same contact besides the one asked for (only when the contact stays). */
  otherProjectCount: number;
  removed: Record<string, number>;
};

export type ProjectPurgeResult =
  | { ok: true; payload: JsonRecord; plan: ProjectPurgePlan }
  | { ok: false; code: "not_found"; message: string };

/** `topNumber` is the highest number of a deleted project, so a new project never repeats it. */
type Tombstones = { orders: string[]; clients: string[]; topNumber: number };

function records(value: unknown): JsonRecord[] {
  return Array.isArray(value) ? value.filter((item): item is JsonRecord => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

const idOf = (record: JsonRecord) => String(record.id ?? "");
const text = (value: unknown) => (typeof value === "string" ? value : value == null ? "" : String(value));

export function purgeTombstones(payload: JsonRecord | null | undefined): Tombstones {
  const raw = (payload?.[PURGED_RECORDS_KEY] ?? {}) as Partial<Record<keyof Tombstones, unknown>>;
  const list = (value: unknown) => (Array.isArray(value) ? value.map(text).filter(Boolean) : []);
  const top = Number((raw as { topNumber?: unknown }).topNumber);
  return { orders: list(raw.orders), clients: list(raw.clients), topNumber: Number.isFinite(top) && top > 0 ? Math.floor(top) : 0 };
}

function projectNumberOf(record: JsonRecord): number {
  const match = /-(\d+)$/.exec(text(record.number));
  return match ? Number(match[1]) : 0;
}

function addTombstones(current: Tombstones, orders: string[], clients: string[], topNumber: number): Tombstones {
  const merge = (left: string[], right: string[]) => [...new Set([...left, ...right])].slice(-TOMBSTONE_LIMIT);
  return { orders: merge(current.orders, orders), clients: merge(current.clients, clients), topNumber: Math.max(current.topNumber, topNumber) };
}

/**
 * The plan for one permanent delete. `withContact` asks to delete the contact even when they
 * have other projects (those go too). A contact with no other project always goes with the
 * project: that is what frees the phone and email.
 */
export function planProjectPurge(payload: JsonRecord, projectId: string, withContact: boolean): ProjectPurgeResult {
  const allProjects = [...records(payload.orders), ...records(payload.archivedOrders)];
  const project = allProjects.find(order => idOf(order) === projectId);
  if (!projectId || !project) return { ok: false, code: "not_found", message: "Проект не найден. Возможно, его уже удалили." };

  const clientId = text(project.clientId) || null;
  const client = clientId ? records(payload.clients).find(item => idOf(item) === clientId) : undefined;
  const others = clientId ? allProjects.filter(order => idOf(order) !== projectId && text(order.clientId) === clientId) : [];
  const contactRemoved = Boolean(clientId && client && (withContact || !others.length));
  const targets = contactRemoved ? [project, ...others] : [project];
  const orderIds = [...new Set(targets.map(idOf).filter(Boolean))];
  const orderSet = new Set(orderIds);
  const removed: Record<string, number> = {};
  const count = (key: string, amount: number) => { if (amount) removed[key] = (removed[key] ?? 0) + amount; };

  const belongs = (record: JsonRecord) =>
    orderSet.has(text(record.orderId)) || (contactRemoved && clientId !== null && text(record.clientId) === clientId);

  const next: JsonRecord = { ...payload };
  for (const key of ["orders", "archivedOrders"] as const) {
    if (!Array.isArray(payload[key])) continue;
    const kept = (payload[key] as unknown[]).filter(item => !(item && typeof item === "object" && orderSet.has(idOf(item as JsonRecord))));
    count(key, (payload[key] as unknown[]).length - kept.length);
    next[key] = kept;
  }
  if (contactRemoved && Array.isArray(payload.clients)) {
    const kept = (payload.clients as unknown[]).filter(item => !(item && typeof item === "object" && idOf(item as JsonRecord) === clientId));
    count("clients", (payload.clients as unknown[]).length - kept.length);
    next.clients = kept;
  }
  for (const key of OWNED_LISTS) {
    if (!Array.isArray(payload[key])) continue;
    const kept = (payload[key] as unknown[]).filter(item => !(item && typeof item === "object" && belongs(item as JsonRecord)));
    count(key, (payload[key] as unknown[]).length - kept.length);
    next[key] = kept;
  }
  if (Array.isArray(payload.notifications)) {
    const kept = (payload.notifications as unknown[]).filter(item => {
      const link = text((item as JsonRecord | null)?.link);
      const match = /^#\/order\/(.+)$/.exec(link);
      return !(match && orderSet.has(match[1]));
    });
    count("notifications", (payload.notifications as unknown[]).length - kept.length);
    next.notifications = kept;
  }
  if (Array.isArray(payload.purchaseRequests)) {
    let unlinked = 0;
    const kept: unknown[] = [];
    for (const item of payload.purchaseRequests as unknown[]) {
      const request = item as JsonRecord | null;
      if (!request || typeof request !== "object" || !orderSet.has(text(request.orderId))) { kept.push(item); continue; }
      if (OPEN_PURCHASE_STATUSES.has(text(request.status))) { count("purchaseRequests", 1); continue; }
      // Ordered or received from a vendor: real money and stock, kept without the project.
      unlinked += 1;
      kept.push({ ...request, orderId: null, projectDeletedAt: new Date().toISOString() });
    }
    count("purchaseRequestsUnlinked", unlinked);
    next.purchaseRequests = kept;
  }
  if (contactRemoved && Array.isArray(payload.coldProspects)) {
    next.coldProspects = (payload.coldProspects as unknown[]).map(item => {
      const prospect = item as JsonRecord | null;
      return prospect && typeof prospect === "object" && text(prospect.clientId) === clientId ? { ...prospect, clientId: null } : item;
    });
  }
  next[PURGED_RECORDS_KEY] = addTombstones(purgeTombstones(payload), orderIds, contactRemoved && clientId ? [clientId] : [], Math.max(0, ...targets.map(projectNumberOf)));

  return {
    ok: true,
    payload: next,
    plan: {
      orderIds,
      orderNumbers: targets.map(order => text(order.number)).filter(Boolean),
      clientId,
      clientName: text(client?.name),
      contactRemoved,
      otherProjectCount: contactRemoved ? 0 : others.length,
      removed,
    },
  };
}

/**
 * Every save keeps the server's list of deleted ids and never brings a deleted project or
 * contact back, whoever sends it (a browser that was offline, a stale tab, a field device).
 */
export function enforcePurgeTombstones<T extends JsonRecord>(current: JsonRecord, next: T): T {
  const tombstones = purgeTombstones(current);
  const result = { ...next } as JsonRecord;
  if (current[PURGED_RECORDS_KEY] === undefined) delete result[PURGED_RECORDS_KEY];
  else result[PURGED_RECORDS_KEY] = current[PURGED_RECORDS_KEY];
  if (!tombstones.orders.length && !tombstones.clients.length) return result as T;
  const orders = new Set(tombstones.orders);
  const clients = new Set(tombstones.clients);
  for (const key of ["orders", "archivedOrders"] as const) {
    if (Array.isArray(result[key])) result[key] = (result[key] as unknown[]).filter(item => !(item && typeof item === "object" && orders.has(idOf(item as JsonRecord))));
  }
  if (Array.isArray(result.clients)) result.clients = (result.clients as unknown[]).filter(item => !(item && typeof item === "object" && clients.has(idOf(item as JsonRecord))));
  // A stale tab that edited a task, call or message of a deleted project must not bring it back.
  const belongs = (record: JsonRecord) => orders.has(text(record.orderId)) || clients.has(text(record.clientId));
  for (const key of OWNED_LISTS) {
    if (Array.isArray(result[key])) result[key] = (result[key] as unknown[]).filter(item => !(item && typeof item === "object" && belongs(item as JsonRecord)));
  }
  if (Array.isArray(result.notifications)) {
    result.notifications = (result.notifications as unknown[]).filter(item => {
      const match = /^#\/order\/(.+)$/.exec(text((item as JsonRecord | null)?.link));
      return !(match && orders.has(match[1]));
    });
  }
  if (Array.isArray(result.purchaseRequests)) {
    const kept: unknown[] = [];
    for (const item of result.purchaseRequests as unknown[]) {
      const request = item as JsonRecord | null;
      if (!request || typeof request !== "object" || !orders.has(text(request.orderId))) { kept.push(item); continue; }
      if (OPEN_PURCHASE_STATUSES.has(text(request.status))) continue;
      kept.push({ ...request, orderId: null });
    }
    result.purchaseRequests = kept;
  }
  if (Array.isArray(result.coldProspects)) {
    result.coldProspects = (result.coldProspects as unknown[]).map(item => {
      const prospect = item as JsonRecord | null;
      return prospect && typeof prospect === "object" && clients.has(text(prospect.clientId)) ? { ...prospect, clientId: null } : item;
    });
  }
  return result as T;
}

/** The highest number of a project deleted for good, so no creation flow ever reuses it. */
export function purgedTopProjectNumber(payload: JsonRecord | null | undefined): number {
  return purgeTombstones(payload).topNumber;
}
