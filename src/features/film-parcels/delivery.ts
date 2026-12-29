import { leadTaskDueAt } from "@/features/sales/lead-first-touch-core";
import { legacyCallbackPausedUntil } from "@/features/sales/legacy-callback-pause";
import { addDays, laDay, type ParcelStatus } from "./core";

/**
 * What the project shows about its film. Owner, 2026-12-28: «Менеджер не должен видеть, откуда приходит плёнка». So the
 * CRM workspace, which a manager's browser receives, gets only this: on the way or here, and the day. The supplier,
 * the number, the letters, customs and places stay in the owner's table (film_parcels).
 */
export type DeliveryStatus = "waiting" | "transit" | "today" | "late" | "delivered";
export type FilmDelivery = {
  status: DeliveryStatus;
  /** The day the last parcel of this project is expected; for delivered film, the day it came. */
  eta: string;
  time: string;
  total: number;
  arrived: number;
  /** The day it was expected before the move, and when the CRM learnt of it. */
  movedFrom: string;
  movedAt: string;
  /** The apology letter: one per planned installation day. */
  letter?: FilmLetter;
};
/** «pending» until the letter really is in the queue: a round that failed in between tries it again. */
export type FilmLetter = { install: string; eta: string; at: string; pending?: true };

type Row = Record<string, any>;
export type LinkedParcel = { status: ParcelStatus | string; eta: string | null; etaTime: string; movedFrom: string | null; movedAt: Date | null; deliveredOn: string | null };

const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object") : []);
const later = (a: string, b: string) => (a > b ? a : b);

export function deliveryOf(parcels: LinkedParcel[], now = new Date()): Omit<FilmDelivery, "letter"> | null {
  if (!parcels.length) return null;
  const today = laDay(now);
  const live = parcels.filter((parcel) => parcel.status !== "delivered");
  const arrived = parcels.length - live.length;
  const base = { total: parcels.length, arrived, movedFrom: "", movedAt: "", time: "" };
  if (!live.length) return { ...base, status: "delivered", eta: parcels.map((parcel) => parcel.deliveredOn ?? parcel.eta ?? "").reduce(later, "") };
  const last = live.reduce((worst, parcel) => ((parcel.eta ?? "") >= (worst.eta ?? "") ? parcel : worst));
  const eta = last.eta ?? "";
  const stuck = live.some((parcel) => ["delayed", "attempt", "returned", "pickup"].includes(parcel.status));
  const status: DeliveryStatus = !eta ? (live.every((parcel) => ["new", "label"].includes(parcel.status)) ? "waiting" : "transit")
    : eta < today ? "late"
    : eta === today ? "today"
    : stuck && last.movedFrom && last.movedFrom < eta ? "late" : "transit";
  const moved = last.movedFrom && eta && last.movedFrom !== eta;
  return { ...base, status, eta, time: live.length === 1 ? last.etaTime : "", movedFrom: moved ? last.movedFrom! : "", movedAt: moved && last.movedAt ? last.movedAt.toISOString() : "" };
}

const OVER = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received", "cancelled", "canceled", "lost", "archived"]);

/** Finished, cancelled, archived and imported old projects take no task and no letter. */
export function projectRuns(order: Row) {
  return !OVER.has(String(order.status ?? "")) && !order.archivedAt && order.archived !== true
    && order.quickEntry !== true && order.quickEntryDraft !== true && order.quickProjectImportedCompleted !== true;
}

function dayOfVisit(value: unknown) {
  const text = String(value ?? "");
  if (!/^\d{4}-\d{2}-\d{2}/.test(text)) return "";
  if (!/(Z|[+-]\d{2}:\d{2})$/.test(text)) return text.slice(0, 10);
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? "" : laDay(date);
}

/**
 * The first planned installation day that has not passed, «» when none is planned. A service done in stages keeps its
 * earliest stage as the service's day, also after that stage is over, so its unfinished stages are read themselves.
 */
export function installDayOf(order: Row, now = new Date()) {
  const progress = order.serviceProgress && typeof order.serviceProgress === "object" ? (order.serviceProgress as Record<string, Row>) : {};
  const stages = rows(order.productionStages);
  const staged = new Set(stages.map((stage) => String(stage.serviceId)));
  const plans = [
    ...stages.filter((stage) => stage.startsAt && stage.status !== "done" && progress[String(stage.serviceId)]?.status !== "done").map((stage) => dayOfVisit(stage.startsAt)),
    ...rows(order.serviceSchedules).filter((plan) => plan.installationAt && !staged.has(String(plan.id)) && progress[String(plan.id)]?.status !== "done").map((plan) => dayOfVisit(plan.installationAt)),
  ];
  const days = (plans.length ? plans : [dayOfVisit(order.installationAt)]).filter((day) => day && day >= laDay(now)).sort();
  return days[0] ?? "";
}

/** The film has to be here the day before the installation, to be cut (the rule of «Плёнка под заказ»). */
export function installAtRisk(delivery: Pick<FilmDelivery, "status" | "eta"> | null, install: string, now = new Date()) {
  if (!delivery?.eta || !install || delivery.status === "delivered") return false;
  return later(delivery.eta, laDay(now)) >= install;
}

export function russianDay(day: string, weekday = true) {
  const [y, m, d] = day.split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "UTC", day: "numeric", month: "long", ...(weekday ? { weekday: "short" } : {}) }).format(new Date(Date.UTC(y, m - 1, d)));
}

/** What is worth telling about the film's day: it got one, it moved, or the film is here. */
export function dayNotice(label: string, before: { status: string; eta: string | null } | null, next: { status: string; eta: string | null; time?: string }) {
  const day = next.eta ? russianDay(next.eta) : "";
  if (next.status === "delivered") return before?.status === "delivered" ? null : { title: `Плёнка приехала: ${label}`, body: day ? `Доставлена ${day}.` : "Доставлена." };
  if (!day) return null;
  if (!before?.eta) return { title: `Плёнка в пути: ${label}`, body: `Приедет ${day}${next.time ? `, ${next.time}` : ""}.` };
  return before.eta === next.eta ? null : { title: `Дата плёнки изменилась: ${label}`, body: `Была ${russianDay(before.eta)}, теперь ${day}.` };
}

/** The project's place for this in the CRM workspace. Returns what the manager should hear about, or null. */
export function applyDelivery(order: Row, payload: Row, delivery: Omit<FilmDelivery, "letter"> | null, now = new Date()): { changed: boolean; notice: { title: string; body: string } | null } {
  const before = order.filmDelivery as FilmDelivery | undefined;
  if (!delivery) {
    if (!before) return { changed: false, notice: null };
    delete order.filmDelivery;
    return { changed: true, notice: null };
  }
  const next: FilmDelivery = { ...delivery, ...(before?.letter ? { letter: before.letter } : {}) };
  const same = before && (Object.keys(next) as Array<keyof FilmDelivery>).every((key) => JSON.stringify(before[key]) === JSON.stringify(next[key]));
  let changed = !same;
  order.filmDelivery = next;

  if (next.eta && next.status !== "delivered") {
    const tracker = order.materialReadiness as Row | undefined;
    if (tracker?.stage && tracker.eta !== next.eta) { tracker.eta = next.eta; changed = true; }
    // One film order on its way: its day follows UPS, and with it everything that already counts from that day.
    const ordered = rows(payload.purchaseRequests).filter((item) => item.kind === "film" && item.orderId === order.id && !["received", "cancelled"].includes(String(item.status)));
    if (ordered.length === 1 && ["paid", "ordered"].includes(String(ordered[0].status)) && ordered[0].offer && ordered[0].offer.eta !== next.eta) {
      ordered[0].offer = { ...ordered[0].offer, eta: next.eta, etaChangedAt: now.toISOString() };
      changed = true;
    }
  }
  if (same) return { changed, notice: null };

  const number = String(order.number || "проект");
  const notice = dayNotice(number, before ?? null, next);
  if (notice) {
    order.timeline = Array.isArray(order.timeline) ? order.timeline : [];
    order.timeline.push({ at: now.toISOString(), key: "film_delivery", by: null, note: `${notice.title.split(":")[0]}. ${notice.body}` });
  }
  return { changed, notice };
}

export function addNotice(payload: Row, input: { userId: string; orderId: string | null; title: string; body: string; id: string; now: Date }) {
  payload.notifications = Array.isArray(payload.notifications) ? payload.notifications : [];
  payload.notifications.push({
    id: input.id, userId: input.userId, kind: "film_parcel", orderId: input.orderId, title: input.title, body: input.body,
    link: input.orderId ? `#/order/${input.orderId}` : null, readAt: null, createdAt: input.now.toISOString(),
  });
}

function wall(date: Date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:00`;
}

/**
 * «Ставим Данилу задачу, либо Мише, связаться с клиентом и объяснить ситуацию» (owner, 2026-12-28). One open task per
 * project; it follows the day, closes by itself when the film is in time again, and comes back only for a later day.
 */
export function syncLateTask(order: Row, payload: Row, input: { responsibleId: string; now: Date; id: string }): "added" | "moved" | "closed" | null {
  const { now } = input;
  const install = installDayOf(order, now);
  const delivery = order.filmDelivery as FilmDelivery | undefined;
  const risk = projectRuns(order) && installAtRisk(delivery ?? null, install, now);
  payload.tasks = Array.isArray(payload.tasks) ? payload.tasks : [];
  const tasks = rows(payload.tasks).filter((task) => task.source === "film_late" && task.orderId === order.id);
  const open = tasks.find((task) => task.status !== "done");
  if (!risk || !delivery) {
    if (!open) return null;
    open.status = "done"; open.doneAt = now.toISOString(); open.closedReason = "film_in_time";
    return "closed";
  }
  const arrives = later(delivery.eta, laDay(now));
  const notes = `Плёнка ${delivery.eta < laDay(now) ? `должна была приехать ${russianDay(delivery.eta)} и ещё не доставлена` : `приедет ${russianDay(delivery.eta)}`}, а монтаж стоит на ${russianDay(install)}. Позвоните клиенту, объясните и договоритесь о новой дате: не раньше ${russianDay(addDays(arrives, 1))}.`;
  if (open) {
    if (open.notes === notes) return null;
    open.notes = notes; open.filmLateEta = delivery.eta; open.filmLateInstall = install;
    return "moved";
  }
  // The manager closed the task himself: it returns only when the film slips further or the installation is moved.
  if (tasks.some((task) => task.closedReason !== "film_in_time" && task.filmLateInstall === install && String(task.filmLateEta) >= delivery.eta)) return null;
  if (!input.responsibleId) return null;
  payload.tasks.push({
    id: input.id, title: `Плёнка опаздывает, связаться с клиентом · ${order.number || "проект"}`, dueAt: wall(leadTaskDueAt(now)),
    teamIds: [input.responsibleId], responsibleId: input.responsibleId, clientId: order.clientId || null, orderId: order.id, notes,
    status: "open", createdAt: now.toISOString(), createdBy: input.responsibleId, doneAt: null,
    source: "film_late", filmLateInstall: install, filmLateEta: delivery.eta,
  });
  return "added";
}

export function clientLetterOn(payload: Row) {
  return (payload.settings as Row | undefined)?.filmDelivery?.clientLetter === true;
}

/** UPS often moves a day and moves it back: a new day must hold this long before the client hears of it. */
export const LETTER_HOLD_MS = 6 * 3_600_000;

/**
 * Whether the client gets the apology now. Off until the owner turns it on. One letter per planned installation day:
 * after it the manager talks to the client, and only a newly agreed day that slips again gives another letter.
 */
export function clientLetterDue(order: Row, payload: Row, now = new Date()): { to: string; name: string; install: string } | null {
  if (!clientLetterOn(payload) || !projectRuns(order)) return null;
  const delivery = order.filmDelivery as FilmDelivery | undefined;
  const install = installDayOf(order, now);
  if (!delivery || !installAtRisk(delivery, install, now) || (delivery.letter?.install === install && !delivery.letter.pending)) return null;
  // Only a day that UPS moved later. A film that was late from the start is the manager's call alone.
  if (!delivery.movedFrom || delivery.movedFrom >= delivery.eta) return null;
  const soon = install <= addDays(laDay(now), 2);
  if (!soon && now.getTime() - Date.parse(delivery.movedAt || now.toISOString()) < LETTER_HOLD_MS) return null;
  const client = rows(payload.clients).find((item) => item.id === order.clientId);
  const to = String(client?.email ?? "").trim();
  if (!client || client.emailOptOut === true || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(to) || /^(no|none|test|noemail)@/i.test(to)) return null;
  if (legacyCallbackPausedUntil(payload, String(order.id), now)) return null;
  return { to, name: String(client.name ?? ""), install };
}

/** The letters that are now in the queue are no longer «pending». */
export function markLettersQueued(payload: Row, queued: Map<string, string>) {
  let changed = false;
  for (const order of rows(payload.orders)) {
    const letter = (order.filmDelivery as FilmDelivery | undefined)?.letter;
    if (!letter?.pending || queued.get(String(order.id)) !== letter.install) continue;
    delete letter.pending;
    changed = true;
  }
  return changed;
}

/** Clients read English only (owner, 2026-12-17). No supplier, no carrier, no number, and no promise of a new day. */
export function lateFilmLetter(input: { name: string; install: string }) {
  const first = input.name.trim().split(/\s+/)[0] ?? "";
  const [y, m, d] = input.install.split("-").map(Number);
  const day = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(Date.UTC(y, m - 1, d)));
  return {
    subject: "Your window film delivery is running late",
    body: [
      `Hi ${/^[A-Za-z][A-Za-z'’-]+$/.test(first) ? first : "there"},`, "",
      `We are sorry: the window film for your project is running late. Its delivery date has changed, and the film may not arrive in time for your installation on ${day}.`, "",
      "You do not need to do anything right now. Your project manager will contact you shortly to agree on a new time that works for you.", "",
      "We apologize for the inconvenience, and thank you for your patience.", "",
      "Questions? Call or text us at (424) 325-0512.", "",
      "Rolan PRO",
    ].join("\n"),
  };
}
