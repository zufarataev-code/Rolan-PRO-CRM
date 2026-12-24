// Owner, 2026-11-01: «клиент не может отменить назначение монтажа или замера —
// ссылка ведёт его внутрь CRM». The client's only public page is the proposal
// link, so the next visit and the reschedule / cancel request live there. The
// request lands in the CRM project (clientRequests) for the manager to decide.

import { COMPANY_PHONE_DISPLAY } from "../sales/lead-first-touch-core";

type Row = Record<string, any>;
export type VisitType = "consultation" | "measure" | "install";
export type VisitCrewMember = { name: string; role: string; photo: string | null; phone: string | null };
/**
 * Owner, 2026-11-28: «пока бригада не выехала, клиент сам переносит или отменяет;
 * когда ребята уже едут — только через менеджера». locked: «en_route» once the
 * crew / measurer pressed «Выехал», «started» once the visit time has come.
 */
export type VisitLock = "en_route" | "started" | null;
export type PublicVisit = {
  type: VisitType;
  at: string;
  /** End of the arrival window (Owner, 2026-12-18: «клиент видит то же окно»); null for an exact time. */
  until: string | null;
  address: string;
  crew?: VisitCrewMember[];
  locked: VisitLock;
  /** Who to call when the client can no longer change the visit himself. */
  contact: { name: string; phone: string | null } | null;
  pending: { type: "reschedule" | "cancel"; requested_at: string | null; created_at: string } | null;
};

const FIELD: Record<VisitType, string> = { consultation: "consultationAt", measure: "measurementAt", install: "installationAt" };
const TITLE: Record<VisitType, string> = { consultation: "Консультация", measure: "Замер", install: "Монтаж" };
const INSTALL_STATUSES = ["proposal_accepted", "installation_scheduled", "installation_accepted", "installation_en_route", "installation_in_progress"];

/** The client's next visit, as the CRM portal chooses it (orderClientActiveEvent). */
export function nextVisit(order: Row | null | undefined, now = new Date()): { type: VisitType; at: string } | null {
  if (!order || order.status === "cancelled") return null;
  const candidates: VisitType[] = [];
  if (["new", "consultation_scheduled"].includes(order.status) && order.consultationAt) candidates.push("consultation");
  if (["new", "consultation_scheduled", "measurement_scheduled"].includes(order.status) && order.measurementAt) candidates.push("measure");
  if (INSTALL_STATUSES.includes(order.status) && order.installationAt) candidates.push("install");
  // A draft install plan at «КП принято» is not a date the client was told.
  const confirmed = candidates.filter(type => !(type === "install" && order.status === "proposal_accepted" && Array.isArray(order.serviceSchedules) && order.serviceSchedules.length));
  const dated = confirmed
    .map(type => ({ type, at: String(order[FIELD[type]]) }))
    .filter(item => !Number.isNaN(Date.parse(item.at)) && Date.parse(item.at) >= now.getTime() - 12 * 3600 * 1000)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  return dated[0] || null;
}

function pendingRequest(order: Row, type: VisitType) {
  const open = (Array.isArray(order.clientRequests) ? order.clientRequests : []).filter((r: Row) => (!r.status || r.status === "new") && r.eventType === type);
  const last = open[open.length - 1];
  return last ? { type: last.type === "cancel" ? "cancel" as const : "reschedule" as const, requested_at: last.requestedAt || null, created_at: String(last.createdAt || "") } : null;
}

const INSTALL_DEPARTED = ["installation_en_route", "installation_in_progress"];

/** The crew (install) or measurer (measure) is on the way or the visit time has come. */
export function visitLock(order: Row, visit: { type: VisitType; at: string }, now = new Date()): VisitLock {
  if (visit.type === "install" && INSTALL_DEPARTED.includes(order.status)) return "en_route";
  const trip = order.measureVisit && typeof order.measureVisit === "object" ? order.measureVisit : {};
  // A departure belongs to this appointment only from the day before it: after a
  // rebooking the old «Выехал»/«Начал» must not lock the new date (Codex, PR 651).
  const since = Date.parse(visit.at) - 24 * 3600 * 1000;
  const departed = [trip.enRouteAt, trip.startedAt].some(stamp => Date.parse(String(stamp || "")) >= since);
  if (visit.type === "measure" && departed) return "en_route";
  return Date.parse(visit.at) <= now.getTime() ? "started" : null;
}

function cleanPhone(value: unknown) {
  const phone = String(value || "").trim();
  return /\d{7}/.test(phone.replace(/\D/g, "")) ? phone : null;
}

/**
 * Owner, 2026-12-21: «не нужно личные номера отправлять клиентам». The proposal
 * page gets the company's own number, never a phone from an employee's card.
 */
export const COMPANY_CONTACT = { name: "RolanPRO", phone: COMPANY_PHONE_DISPLAY };

/** Visit page (/visit) only: the project's manager, or the owner when the manager has no phone. */
export function visitContact(payload: Row, order: Row): PublicVisit["contact"] {
  const users = (Array.isArray(payload?.users) ? payload.users : []).filter((user: Row) => user && user.active !== false);
  const manager = users.find((user: Row) => String(user.id) === String(order.managerId || ""));
  const owner = users.find((user: Row) => user.role === "owner" && cleanPhone(user.phone));
  const person = manager && cleanPhone(manager.phone) ? manager : owner || manager;
  if (!person) return null;
  return { name: String(person.name || "").split(" ")[0] || "RolanPRO", phone: cleanPhone(person.phone) };
}

/** A measurement booked as a window (8–9): its end, when it is after the start. */
export function visitWindowEnd(order: Row, visit: { type: VisitType; at: string }): string | null {
  if (visit.type !== "measure") return null;
  const end = Date.parse(String(order?.measurementWindowEndAt || ""));
  return Number.isFinite(end) && end > Date.parse(visit.at) ? new Date(end).toISOString() : null;
}

function orderAddress(order: Row, client: Row | undefined) {
  const own = order.address || [order.addressStreet, order.addressCity, order.addressState, order.addressZip].filter(Boolean).join(", ");
  return String(own || client?.address || "");
}

export function publicVisitFromPayload(payload: Row, orderId: string, now = new Date()): PublicVisit | null {
  const order = (Array.isArray(payload?.orders) ? payload.orders : []).find((item: Row) => item?.id === orderId);
  const visit = nextVisit(order, now);
  if (!order || !visit) return null;
  const client = (Array.isArray(payload.clients) ? payload.clients : []).find((item: Row) => item?.id === order.clientId);
  return { ...visit, until: visitWindowEnd(order, visit), address: orderAddress(order, client), locked: visitLock(order, visit, now), contact: { ...COMPANY_CONTACT }, pending: pendingRequest(order, visit.type) };
}

export type VisitChangeInput = { action: "reschedule" | "cancel"; requestedAt?: string | null; reason: string };
export type VisitChangeError = "not_found" | "no_visit" | "already_requested" | "invalid_time" | "invalid_reason" | "en_route";

/** Adds the client's request to the project; the manager confirms or calls back. */
export function applyVisitChange(payload: Row, orderId: string, input: VisitChangeInput, now = new Date()): VisitChangeError | PublicVisit {
  const reason = String(input.reason || "").trim().slice(0, 500);
  if (reason.length < 2) return "invalid_reason";
  const order = (Array.isArray(payload.orders) ? payload.orders : []).find((item: Row) => item?.id === orderId);
  if (!order) return "not_found";
  const visit = nextVisit(order, now);
  if (!visit) return "no_visit";
  // Once the crew left (or the time came), only the manager can change the visit.
  if (visitLock(order, visit, now)) return "en_route";
  if (pendingRequest(order, visit.type)) return "already_requested";
  let requestedAt: string | null = null;
  if (input.action === "reschedule") {
    const at = Date.parse(String(input.requestedAt || ""));
    if (Number.isNaN(at) || at < now.getTime() || at > now.getTime() + 366 * 24 * 3600 * 1000) return "invalid_time";
    requestedAt = new Date(at).toISOString();
  }
  const createdAt = now.toISOString();
  const id = `cr_${now.getTime().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  order.clientRequests = Array.isArray(order.clientRequests) ? order.clientRequests : [];
  order.clientRequests.push({ id, type: input.action, eventType: visit.type, currentAt: visit.at, requestedAt, reason, status: "new", createdAt, source: "proposal_page" });
  order.timeline = Array.isArray(order.timeline) ? order.timeline : [];
  order.timeline.push({ at: createdAt, key: input.action === "cancel" ? "client_cancel_requested" : "client_reschedule_requested", by: order.clientId || null, note: `${TITLE[visit.type]}: ${reason}` });
  const client = (Array.isArray(payload.clients) ? payload.clients : []).find((item: Row) => item?.id === order.clientId);
  const owners = (Array.isArray(payload.users) ? payload.users : []).filter((user: Row) => user?.role === "owner" && user.active !== false).map((user: Row) => user.id);
  const recipients = [...new Set([order.managerId, ...owners].filter(Boolean))];
  payload.notifications = Array.isArray(payload.notifications) ? payload.notifications : [];
  for (const userId of recipients) {
    payload.notifications.push({
      id: `n_${id}_${userId}`, userId,
      title: input.action === "cancel" ? "Клиент просит отмену" : "Клиент просит перенос",
      body: `${client?.name || "Клиент"} · ${order.number || ""} · ${TITLE[visit.type]}`,
      link: `#/order/${order.id}`, readAt: null, createdAt,
    });
  }
  return { ...visit, until: visitWindowEnd(order, visit), address: orderAddress(order, client), locked: null, contact: { ...COMPANY_CONTACT }, pending: pendingRequest(order, visit.type) };
}


const ROLE_TITLE: Record<string, string> = { measurer: "Замерщик", installer: "Специалист по установке", manager: "Менеджер", owner: "Руководитель" };

/** Who comes to the client: the surveyor for a measurement, the crew for an installation (Owner, 2026-11-27). */
export function visitCrewFromPayload(payload: Row, orderId: string, type: VisitType): VisitCrewMember[] {
  const order = (Array.isArray(payload?.orders) ? payload.orders : []).find((item: Row) => item?.id === orderId);
  if (!order) return [];
  const ids: string[] = type === "install"
    ? (Array.isArray(order.installerIds) ? order.installerIds : [])
    : type === "measure" ? [order.measurerId] : [order.managerId];
  const users = Array.isArray(payload.users) ? payload.users : [];
  return [...new Set(ids.filter(Boolean).map(String))]
    .map(id => users.find((user: Row) => String(user?.id) === id))
    .filter((user: Row | undefined): user is Row => !!user && user.active !== false)
    .map(user => ({
      name: String(user.name || "").split(" ")[0] || "RolanPRO",
      role: ROLE_TITLE[String(user.role)] || "RolanPRO",
      // Only a picture the browser can show without a staff sign-in.
      photo: typeof user.photo === "string" && /^(data:image\/|https:\/\/)/.test(user.photo) ? user.photo : null,
      // Owner, 2026-11-28: «фотография монтажника, имя и телефон».
      phone: cleanPhone(user.phone),
    }));
}
