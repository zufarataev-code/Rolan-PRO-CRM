/**
 * «Заказ-наряд исполнителя»: each performer's own sheet of a project (owner, 2026-12-29: «на разную услугу свои
 * исполнители», «чтобы каждый получал по боту ссылку, размеры»). One person gets the services put on them, each
 * with its own date, and the windows of those services only.
 *
 * Pure helpers over the workspace payload: no database, no network. The sheet has no field for a price, a pay or
 * an employee's phone, so none of them can reach the page, the PDF or the bot message from here.
 */

import { createHash } from "node:crypto";

import { stripMoney } from "@/features/push/events";
import { canonicalFilmCategory, canonicalServiceDirection, scopeApprovalServiceIds, serviceGroupName } from "@/features/legacy-crm/service-solutions";

type Row = Record<string, unknown>;

export type PerformerKind = "employee" | "hired";
export type Performer = { key: string; kind: PerformerKind; name: string };
export type SheetWindow = {
  name: string; width: string; height: string; qty: number; areaSqft: number; film: string; side: string; notes: string[];
};
export type SheetRoom = { name: string; windows: SheetWindow[] };
export type SheetVisit = { title: string; at: string; endsAt: string; crew: string[] };
export type SheetService = {
  id: string; name: string; visits: SheetVisit[]; quantity: string; film: string; rooms: SheetRoom[]; pieces: number; areaSqft: number; done: boolean;
};
export type WorkOrderSheet = {
  orderId: string; number: string; performer: Performer; address: string; unit: string;
  client: { name: string; phone: string } | null; siteContact: string; access: string; notes: string;
  services: SheetService[]; firstAt: string; lastAt: string;
};
export type SheetState = "open" | "not_confirmed" | "closed" | "not_assigned";

export const SCHEDULED_STATUSES = new Set(["installation_scheduled", "installation_accepted", "installation_en_route", "installation_in_progress"]);
export const CLOSED_STATUSES = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received", "cancelled", "canceled", "lost"]);
export const WORK_TIME_ZONE = "America/Los_Angeles";
/** The page with the client's address closes two weeks after the last visit, like the contractor's job page. */
export const SHEET_LINK_DAYS = 14;
export const TIME_NOT_SET = "время не назначено";
const NO_FILM = "плёнка не выбрана";
const DAY_MS = 24 * 60 * 60 * 1000;

const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter(isRow) : []);
const row = (value: unknown): Row => (isRow(value) ? value : {});
const text = (value: unknown, max = 1000) => (typeof value === "string" || typeof value === "number" ? String(value).replace(/\s+/g, " ").trim().slice(0, max) : "");
const ids = (value: unknown) => (Array.isArray(value) ? value.map((item) => String(item ?? "")).filter(Boolean) : []);
const positive = (...values: unknown[]) => values.map(Number).find((value) => Number.isFinite(value) && value > 0) ?? 0;

/* ---------- time ---------- */

/** Minutes the company's clock is ahead of UTC at this instant (negative in Los Angeles). */
function zoneOffset(instant: number) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: WORK_TIME_ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).formatToParts(new Date(instant)).map((part) => [part.type, Number(part.value)]));
  return Math.round((Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - instant) / 60000);
}

/**
 * The CRM keeps a visit either as an instant («…Z») or as the wall clock of the office («2026-12-29T09:00:00»).
 * The server runs in UTC, so the second form is read in Los Angeles, never in the server's own zone.
 */
export function visitInstant(value: unknown): string {
  const raw = text(value, 40);
  const local = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?)?$/.exec(raw);
  if (!local) {
    const time = Date.parse(raw);
    return raw && Number.isFinite(time) ? new Date(time).toISOString() : "";
  }
  const wall = Date.UTC(+local[1], +local[2] - 1, +local[3], +(local[4] ?? 9), +(local[5] ?? 0));
  if (!Number.isFinite(wall)) return "";
  let instant = wall - zoneOffset(wall) * 60000;
  instant = wall - zoneOffset(instant) * 60000;
  return new Date(instant).toISOString();
}

/** «вт, 29 декабря, 08:00» */
export function visitWhen(at: string, endsAt = "") {
  if (!at) return TIME_NOT_SET;
  const part = (value: string, options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ru-RU", { timeZone: WORK_TIME_ZONE, ...options }).format(new Date(value));
  const day = (value: string) => part(value, { day: "numeric", month: "long" });
  const clock = (value: string) => part(value, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const start = `${part(at, { weekday: "short" })}, ${day(at)}, ${clock(at)}`;
  if (!endsAt || endsAt <= at) return start;
  return day(at) === day(endsAt) ? `${start}–${clock(endsAt)}` : `${start} – ${day(endsAt)}, ${clock(endsAt)}`;
}

/* ---------- sizes ---------- */

/** «42», «78 1/2»: inches in eighths, as the measurer reads them off the tape. */
export function sizeLabel(mm: unknown, inches = true) {
  const value = Number(mm);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (!inches) return String(Math.round(value));
  let whole = Math.floor(value / 25.4 + 1e-6);
  let eighths = Math.round((value / 25.4 - whole) * 8);
  if (eighths === 8) { whole += 1; eighths = 0; }
  if (!eighths) return String(whole);
  const divisor = eighths % 4 === 0 ? 4 : eighths % 2 === 0 ? 2 : 1;
  return `${whole ? `${whole} ` : ""}${eighths / divisor}/${8 / divisor}`;
}

const sqft = (width: number, height: number) => (width * height) / 92903.04;
const paneSizes = (value: unknown) => rows(value)
  .map((pane) => ({ width: positive(pane.actualWidth, pane.width, pane.w), height: positive(pane.actualHeight, pane.height, pane.h) }))
  .filter((pane) => pane.width && pane.height);

/** The same area as «Все размеры» (windowActualAreaSqft): measured panes, or the size of the window. */
function windowArea(win: Row) {
  const panes = Array.isArray(win.panels) && win.actualPanels == null ? rows(win.panels).map((pane) => ({ width: positive(pane.width), height: positive(pane.height) })).filter((pane) => pane.width && pane.height) : [];
  if (panes.length) return panes.reduce((sum, pane) => sum + sqft(pane.width, pane.height), 0) * (positive(win.qty) || 1);
  return sqft(positive(win.actualWidth, win.width), positive(win.actualHeight, win.height)) * (positive(win.actualQty, win.qty) || 1);
}

/** The glasses somebody measured inside one window; panes drawn from the window's type are left out. */
function windowPanes(win: Row, inches: boolean) {
  const actual = paneSizes(win.actualPanels);
  const drawn = paneSizes(win.panels);
  const panes = actual.length ? actual : drawn.length ? (win.panelsAuto === false ? drawn : []) : [paneSizes(win.cells), paneSizes(win.fragments)].find((list) => list.length) ?? [];
  if (panes.length < 2) return "";
  const counts = new Map<string, number>();
  for (const pane of panes) {
    const size = `${sizeLabel(pane.width, inches)} × ${sizeLabel(pane.height, inches)}`;
    counts.set(size, (counts.get(size) ?? 0) + 1);
  }
  const several = positive(win.actualQty, win.qty) > 1;
  return `стёкла${several ? " в каждом окне" : ""}: ${[...counts].map(([size, count]) => (count > 1 ? `${count} шт. ${size}` : size)).join(", ")}`;
}

const SIDES: Record<string, string> = { top: "сверху", bottom: "снизу", left: "слева", right: "справа", custom: "особая точка" };
/** «Сверху» is what the program writes into every new smart window: without a note beside it nobody decided it. */
function connectionSide(win: Row) {
  const smart = row(win.smart);
  const side = String(smart.connectionPointSide || smart.busbarSide || "");
  if (side === "top" && !text(smart.connectionPointDetail)) return "уточнить";
  return SIDES[side] ?? "уточнить";
}

const UNITS: Record<string, string> = { sqft: "sq ft", lft: "lin ft", piece: "шт.", fixed: "", custom: "" };
/** «1 зона», «3 зоны», «5 зон» */
const zones = (count: number) => (!Number.isInteger(count) ? "зоны" : count % 10 === 1 && count % 100 !== 11 ? "зона" : count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 12 || count % 100 > 14) ? "зоны" : "зон");

/* ---------- who does what ---------- */

const hiredKey = (name: string) => `h_${createHash("sha256").update(name.trim().toLowerCase()).digest("hex").slice(0, 16)}`;
const EMPLOYEE_KEY = /^[A-Za-z0-9_-]{1,80}$/;

type Plan = { visit: SheetVisit; installerIds: string[]; hired: string[] };

function employeeName(payload: Row, id: string) {
  return text(rows(payload.users).find((user) => String(user.id ?? "") === id)?.name, 80);
}

/** Every visit of one service: its stages when it has them, otherwise the date and crew of the service. */
function servicePlans(payload: Row, order: Row, serviceId: string, serviceName: string): Plan[] {
  const names = (list: string[], hired: string[]) => [...new Set([...list.map((id) => employeeName(payload, id)), ...hired])].filter(Boolean);
  const plan = (source: { title: string; at: unknown; endsAt: unknown; installerIds: string[]; hired: string[] }): Plan => ({
    visit: { title: source.title, at: visitInstant(source.at), endsAt: visitInstant(source.endsAt), crew: names(source.installerIds, source.hired) },
    installerIds: source.installerIds, hired: source.hired,
  });
  const stages = rows(order.productionStages).filter((stage) => String(stage.serviceId ?? "") === serviceId);
  if (stages.length) {
    return stages.map((stage) => plan({
      title: text(stage.title, 120) || serviceName, at: stage.startsAt, endsAt: stage.endsAt,
      installerIds: [...new Set([...ids(stage.installerIds), ...ids([stage.responsibleId])])],
      hired: rows(stage.contractors).map((item) => text(item.name, 80)).filter(Boolean),
    }));
  }
  const saved = rows(order.serviceSchedules);
  const hiredOf = (source: Row) => ids(source.hiredNames).map((name) => text(name, 80)).filter((name) => name && name !== "Наёмный");
  if (saved.length) {
    // Once services are planned one by one, a service without its own plan has nobody on it.
    const own = saved.find((item) => String(item.id ?? "") === serviceId) ?? {};
    return [plan({ title: "", at: own.installationAt, endsAt: own.endsAt, installerIds: ids(own.installerIds), hired: hiredOf(own) })];
  }
  const line = rows(order.extraServices).find((item) => `line:${item.id}` === serviceId) ?? {};
  const crew = ids(line.installerIds);
  return [plan({
    title: "", at: line.startDate ? `${line.startDate}T09:00:00` : order.installationAt, endsAt: line.endDate ? `${line.endDate}T17:00:00` : "",
    installerIds: crew.length ? crew : ids(order.installerIds), hired: hiredOf(order),
  })];
}

const CATEGORY_DIRECTION: Record<string, string> = { smart: "smart_film", solar: "solar_film", protective: "protective_film", decorative: "decorative_film", privacy: "privacy_film", general: "general_works" };
function directionKey(payload: Row, direction: unknown, offeringId: unknown) {
  const offering = rows(row(payload.settings).serviceOfferings).find((item) => offeringId && item.id === offeringId);
  const category = canonicalServiceDirection(offering?.direction || direction || "solar_film");
  return CATEGORY_DIRECTION[category] ?? String(direction || "solar_film");
}

type Unit = { room: Row; win: Row };
const windowServiceId = (order: Row, win: Row) => (typeof win.offeringId === "string" && win.offeringId ? `offering:${win.offeringId}` : `direction:${win.measureScope || order.serviceType || "solar_film"}`);
const orderWindows = (order: Row): Unit[] => rows(row(order.measurements).rooms).flatMap((room) => rows(room.windows).map((win) => ({ room, win })));

/** The project's services that are still in the project: a direction switched off in the КП is not work. */
function activeServices(payload: Row, order: Row) {
  const off = new Set(ids(order.excludedProjectDirections));
  return scopeApprovalServiceIds(order).filter((id) => {
    if (!off.size) return true;
    if (id.startsWith("line:")) {
      const line = rows(order.extraServices).find((item) => `line:${item.id}` === id) ?? {};
      return !off.has(directionKey(payload, line.serviceType, line.offeringId));
    }
    const win = orderWindows(order).find((unit) => windowServiceId(order, unit.win) === id)?.win ?? {};
    return !off.has(directionKey(payload, win.measureScope || order.serviceType, win.offeringId));
  });
}

/** Everyone who has work in the project: employees by their card, outside people by their name. */
export function orderPerformers(payload: Row, order: Row): Performer[] {
  const found = new Map<string, Performer>();
  for (const id of activeServices(payload, order)) {
    for (const plan of servicePlans(payload, order, id, "")) {
      for (const installerId of plan.installerIds) {
        const name = employeeName(payload, installerId);
        if (name && EMPLOYEE_KEY.test(installerId)) found.set(installerId, { key: installerId, kind: "employee", name });
      }
      for (const name of plan.hired) found.set(hiredKey(name), { key: hiredKey(name), kind: "hired", name });
    }
  }
  return [...found.values()];
}

function orderAddress(payload: Row, order: Row) {
  const client = rows(payload.clients).find((item) => String(item.id ?? "") === String(order.clientId ?? "")) ?? {};
  const book = rows(client.addresses);
  const saved = order.addressId ? book.find((item) => item.id === order.addressId) : undefined;
  const primary = book.find((item) => item.id === client.primaryAddressId) ?? book.find((item) => item.isPrimary === true);
  return text(saved?.address, 240) || text(order.address, 240) || text(primary?.address, 240) || text(client.address, 240);
}

function siteAccess(order: Row) {
  const site = row(order.siteInfo);
  return [
    text(site.gateCode) ? `код доступа: ${text(site.gateCode)}` : "",
    site.parkingAvailable === true ? "парковка есть" : site.parkingAvailable === false ? "парковки нет" : "",
    site.customerParking === true ? "место даёт клиент" : "",
    text(site.parkingInstructions), text(site.accessRestrictions), text(site.loadingInstructions), text(site.notes),
  ].filter(Boolean).join(" · ");
}

/** The performer's own sheet, or null when nothing in the project is on them any more. */
export function workOrderSheet(payload: Row, order: Row, performerKey: string): WorkOrderSheet | null {
  const performer = orderPerformers(payload, order).find((person) => person.key === performerKey);
  if (!performer) return null;
  const inches = row(payload.settings).inputUnits !== "mm";
  const catalog = rows(row(payload.settings).catalog);
  const filmOf = (item: Row) => {
    const film = item.catalogId ? catalog.find((entry) => entry.id === item.catalogId)
      : item.filmType ? catalog.find((entry) => `${entry.brand} ${entry.model}` === item.filmType || entry.model === item.filmType) : undefined;
    return { film, name: film ? text(`${film.brand ?? ""} ${film.model ?? ""}`, 160) : text(item.filmType, 160) };
  };
  const mine = (plan: Plan) => (performer.kind === "employee" ? plan.installerIds.includes(performer.key) : plan.hired.some((name) => hiredKey(name) === performer.key));
  const progress = row(order.serviceProgress);
  const services: SheetService[] = [];

  for (const id of activeServices(payload, order)) {
    const name = serviceName(payload, order, id);
    const visits = servicePlans(payload, order, id, name).filter(mine).map((plan) => plan.visit).sort((a, b) => (a.at || "9").localeCompare(b.at || "9"));
    if (!visits.length) continue;
    const service: SheetService = { id, name, visits, quantity: "", film: "", rooms: [], pieces: 0, areaSqft: 0, done: row(progress[id]).status === "done" };
    if (id.startsWith("line:")) {
      const line = rows(order.extraServices).find((item) => `line:${item.id}` === id) ?? {};
      const qty = Number(line.qty) || 0;
      const work = !line.quickProjectLine && !line.offeringId;
      const unit = work ? (line.unit === "sqft" ? "sq ft" : "") : line.unit === "zone" ? zones(qty) : UNITS[String(line.unit ?? "")] ?? "";
      const custom = !work && line.unit === "custom" ? text(line.unitLabel, 30) : "";
      service.film = filmOf(line).name;
      if (qty > 0 && (unit || custom || qty !== 1)) service.quantity = `${Number(qty.toFixed(2))}${unit || custom ? ` ${unit || custom}` : ""}`;
    } else {
      const units = orderWindows(order).filter((unit) => windowServiceId(order, unit.win) === id);
      let area = 0;
      units.forEach(({ room, win }, index) => {
        const { film, name: filmName } = filmOf(win);
        const smart = film ? canonicalFilmCategory(film.category) === "smart" : (win.measureScope || order.serviceType) === "smart_film";
        const width = positive(win.actualWidth, win.width);
        const height = positive(win.actualHeight, win.height);
        const placeholder = row(win.sizePlaceholder);
        const notes = [
          !width || !height ? "размер не снят" : placeholder.width || placeholder.height ? "размер не снят, стоит типовой" : "",
          windowPanes(win, inches),
        ].filter(Boolean);
        const windowAreaSqft = windowArea(win);
        area += windowAreaSqft;
        const qty = positive(win.actualQty, win.qty) || 1;
        service.pieces += qty;
        const roomName = text(room.name, 80) || "Помещение";
        let group = service.rooms.at(-1);
        if (!group || group.name !== roomName) service.rooms.push((group = { name: roomName, windows: [] }));
        group.windows.push({
          name: text(win.name, 80) || `Окно ${index + 1}`, width: sizeLabel(width, inches), height: sizeLabel(height, inches), qty,
          areaSqft: Math.round(windowAreaSqft * 100) / 100, film: filmName || NO_FILM, side: smart ? connectionSide(win) : "", notes,
        });
      });
      service.areaSqft = Math.round(area * 100) / 100;
      const films = [...new Set(service.rooms.flatMap((room) => room.windows.map((win) => win.film)))];
      service.film = films.length === 1 ? films[0] : "";
    }
    services.push(service);
  }
  if (!services.length) return null;
  services.sort((a, b) => (a.visits[0].at || "9").localeCompare(b.visits[0].at || "9"));
  const times = services.flatMap((service) => service.visits.flatMap((visit) => [visit.at, visit.endsAt])).filter(Boolean).sort();
  const client = rows(payload.clients).find((item) => String(item.id ?? "") === String(order.clientId ?? "")) ?? {};
  const site = row(order.siteInfo);
  // An outside person gets where, when and what. The gate code and the client's phone stay with the company.
  const team = performer.kind === "employee";
  return {
    orderId: String(order.id ?? ""), number: text(order.number, 40) || "Проект", performer, address: orderAddress(payload, order), unit: inches ? "дюймы" : "мм",
    client: team ? { name: text(client.name, 120), phone: text(client.phone, 40) } : null,
    siteContact: team ? [text(site.contactName, 120), text(site.contactPhone, 40)].filter(Boolean).join(", ") : "",
    access: team ? siteAccess(order) : "", notes: team ? stripMoney(text(order.notes, 1500)) : "",
    services, firstAt: times[0] ?? "", lastAt: times.at(-1) ?? "",
  };
}

function serviceName(payload: Row, order: Row, id: string) {
  if (id === "direction:general_works") return "Общее по объекту";
  return text(serviceGroupName(order, id, payload), 120) || "Услуга";
}

/** Whether the performer's link shows the sheet. A plan that is not confirmed is still a draft of the office. */
export function sheetState(payload: Row, order: Row | undefined, sheet: WorkOrderSheet | null, now = Date.now()): SheetState {
  if (!order || order.archived === true || order.deletedAt) return "closed";
  const status = String(order.status ?? "");
  if (CLOSED_STATUSES.has(status)) return "closed";
  if (!sheet) return "not_assigned";
  if (sheet.performer.kind === "employee") {
    const user = rows(payload.users).find((item) => String(item.id ?? "") === sheet.performer.key);
    if (!user || user.active === false || user.archived === true) return "not_assigned";
  }
  if (!SCHEDULED_STATUSES.has(status)) return "not_confirmed";
  if (sheet.lastAt && Date.parse(sheet.lastAt) < now - SHEET_LINK_DAYS * DAY_MS) return "closed";
  return "open";
}

export function findOrder(payload: Row | null | undefined, orderId: string) {
  return rows(payload?.orders).find((order) => String(order.id ?? "") === orderId);
}

/* ---------- what the bot says ---------- */

/** `was` is the person's plan before the save: null when nothing was on them. */
export type WorkOrderNotice = { orderId: string; performerKey: string; was: string | null };
/** A save that would tell more people than this is an import or a mass edit: nobody is told. */
export const MAX_NOTICES_PER_SAVE = 20;

/** The person's plan as one line of text to compare: own services, dates, address. Null: nothing to tell about. */
export function performerPlan(payload: unknown, order: Row | undefined, performerKey: string, now = Date.now()): string | null {
  if (!order || !SCHEDULED_STATUSES.has(String(order.status ?? ""))) return null;
  const sheet = workOrderSheet(row(payload), order, performerKey);
  if (!sheet || sheet.performer.kind !== "employee") return null;
  const plan = sheet.services.filter((service) => !service.done).flatMap((service) => service.visits.map((visit) => ({ key: `${service.id}|${visit.title}|${visit.at}|${visit.endsAt}`, at: visit.at, until: visit.endsAt > visit.at ? visit.endsAt : visit.at })));
  // Yesterday's work entered afterwards is not news, and a visit without a date is not a plan yet. A visit of several days counts until its end.
  if (!plan.some((item) => item.at && Date.parse(item.until) >= now - DAY_MS)) return null;
  return `${plan.map((item) => item.key).sort().join("\n")}\n@${sheet.address}`;
}

/** Who has to hear about this save: newly on the project, or their own service, date or address has moved. */
export function workOrderNotices(before: unknown, after: unknown, now = Date.now()): WorkOrderNotice[] {
  const next = row(after);
  const old = new Map(rows(row(before).orders).map((order) => [String(order.id ?? ""), order]));
  const notices: WorkOrderNotice[] = [];
  for (const order of rows(next.orders)) {
    const orderId = String(order.id ?? "");
    if (!orderId || !SCHEDULED_STATUSES.has(String(order.status ?? ""))) continue;
    const prior = old.get(orderId);
    for (const { key, kind } of orderPerformers(next, order)) {
      const plan = kind === "employee" ? performerPlan(next, order, key, now) : null;
      if (!plan) continue;
      const was = performerPlan(before, prior, key, now);
      // Finishing one of several services shortens the plan: the rest is where it was, so nobody is disturbed.
      if (was === plan || (was && plan.split("\n").every((line) => was.split("\n").includes(line)))) continue;
      notices.push({ orderId, performerKey: key, was });
    }
  }
  return notices.length > MAX_NOTICES_PER_SAVE ? [] : notices;
}

/** The lines of the bot message under its title; the link goes in as a button. No prices, no pay. */
export function workOrderNoticeText(sheet: WorkOrderSheet) {
  const lines = [sheet.number, sheet.address || "адрес уточните в офисе", ""];
  for (const service of sheet.services.filter((item) => !item.done)) {
    for (const visit of service.visits) {
      const title = visit.title && visit.title !== service.name ? `${service.name}, ${visit.title}` : service.name;
      const what = [service.film, service.pieces ? `окон: ${service.pieces}` : service.quantity].filter(Boolean).join(", ");
      lines.push(`• ${visitWhen(visit.at, visit.endsAt)}: ${title}${what ? ` (${what})` : ""}`);
    }
  }
  return lines.join("\n").slice(0, 3000);
}
