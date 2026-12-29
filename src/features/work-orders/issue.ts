/**
 * The installer work order is issued when the installation date is confirmed
 * and is versioned when the scope or the date changes. No pay fields are read.
 */

type Row = Record<string, unknown>;

export const WORK_ORDER_LIVE_STATUSES = new Set([
  "installation_scheduled",
  "installation_accepted",
  "installation_en_route",
  "installation_in_progress",
]);

export type WorkOrderIssue = {
  version: number;
  createdAt: string;
  updatedAt: string;
  fingerprint: string;
  sentVersion?: number;
  sentAt?: string;
};

function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];
}

function text(value: unknown) {
  return String(value ?? "");
}

function sorted(value: unknown) {
  return Array.isArray(value) ? value.map(text).filter(Boolean).sort() : [];
}

/** Scope and date only: sizes, film, crew, visit time, address and notes. */
export function workOrderFingerprint(order: Row) {
  const rooms = rows((order.measurements as Row | undefined)?.rooms).map((room) => ({
    id: text(room.id),
    name: text(room.name),
    windows: rows(room.windows).map((win) => ({
      id: text(win.id),
      name: text(win.name),
      width: Number(win.width) || 0,
      height: Number(win.height) || 0,
      qty: Number(win.qty) || 1,
      actualWidth: Number(win.actualWidth) || 0,
      actualHeight: Number(win.actualHeight) || 0,
      actualQty: Number(win.actualQty) || 0,
      panelCount: Number(win.panelCount) || 0,
      frenchCols: Number(win.frenchCols) || 0,
      frenchRows: Number(win.frenchRows) || 0,
      panels: rows(win.panels).map((panel) => ({
        label: text(panel.label),
        width: Number(panel.actualWidth || panel.width) || 0,
        height: Number(panel.actualHeight || panel.height) || 0,
      })),
      glassType: text(win.glassType),
      orientation: text(win.orientation),
      side: text(win.side),
      access: text(win.access),
      catalogId: text(win.catalogId),
      filmType: text(win.filmType),
      winType: text(win.winType),
    })),
  }));
  const schedules = rows(order.serviceSchedules).map((item) => ({
    id: text(item.id),
    installationAt: text(item.installationAt),
    installerIds: sorted(item.installerIds),
    hiredNames: sorted(item.hiredNames),
  }));
  const lines = rows(order.extraServices).map((item) => ({
    id: text(item.id),
    label: text(item.label || item.name),
    qty: Number(item.qty) || 0,
  }));
  return JSON.stringify({
    installationAt: text(order.installationAt),
    installerIds: sorted(order.installerIds),
    address: text(order.address),
    notes: text(order.notes),
    schedules,
    rooms,
    lines,
  });
}

export function readWorkOrderIssue(order: Row | null | undefined): WorkOrderIssue | null {
  const raw = order?.workOrder;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const issue = raw as Row;
  const version = Number(issue.version) || 0;
  if (version < 1) return null;
  return {
    version,
    createdAt: text(issue.createdAt),
    updatedAt: text(issue.updatedAt),
    fingerprint: text(issue.fingerprint),
    sentVersion: Number(issue.sentVersion) || undefined,
    sentAt: text(issue.sentAt) || undefined,
  };
}

export function workOrderAutoSendOn(payload: Row | null | undefined) {
  const settings = payload?.settings;
  if (!settings || typeof settings !== "object" || Array.isArray(settings)) return false;
  const automations = (settings as Row).automations;
  if (!automations || typeof automations !== "object" || Array.isArray(automations)) return false;
  return (automations as Row).workOrderAutoSend === true;
}

function ordersOf(payload: unknown): Row[] {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) return [];
  return rows((payload as Row).orders);
}

/**
 * Create version 1 when the project first reaches a confirmed installation,
 * and raise the version when the fingerprint changes. Existing issued sheets
 * stay on the project after the visit is closed.
 */
export function issueWorkOrders(before: unknown, after: unknown, now = new Date().toISOString()) {
  const previous = new Map(ordersOf(before).map((order) => [text(order.id), order]));
  const issued: { orderId: string; version: number; created: boolean; bumped: boolean }[] = [];
  for (const order of ordersOf(after)) {
    const id = text(order.id);
    if (!id) continue;
    const prior = previous.get(id);
    const kept = readWorkOrderIssue(prior) || readWorkOrderIssue(order);
    const live = WORK_ORDER_LIVE_STATUSES.has(text(order.status));
    if (!live) {
      if (kept) order.workOrder = { ...kept };
      continue;
    }
    const fingerprint = workOrderFingerprint(order);
    if (!kept) {
      order.workOrder = { version: 1, createdAt: now, updatedAt: now, fingerprint };
      issued.push({ orderId: id, version: 1, created: true, bumped: false });
      continue;
    }
    if (kept.fingerprint !== fingerprint) {
      const version = kept.version + 1;
      order.workOrder = { ...kept, version, updatedAt: now, fingerprint };
      issued.push({ orderId: id, version, created: false, bumped: true });
      continue;
    }
    order.workOrder = { ...kept, fingerprint };
  }
  return issued;
}

export function assignedInstallerIds(order: Row) {
  const ids = new Set(sorted(order.installerIds));
  for (const item of rows(order.serviceSchedules)) sorted(item.installerIds).forEach((id) => ids.add(id));
  return [...ids];
}
