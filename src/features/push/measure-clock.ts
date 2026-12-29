/**
 * Owner, 2026-12-18: «менеджер ставит точное время или окно (например 8–9). За час
 * до начала, если замерщик не нажал „Выехал“, — напоминание ему и менеджеру. Окно
 * закончилось, а замерщик не отметился на объекте — красный флаг, пуш владельцу и
 * менеджеру.» These pushes come from the clock, not from a save, so the push cycle
 * looks at the booked measurements once a minute. For an exact time the window is
 * that minute. The same rules drive the CRM's bell and badges (production-stages.js,
 * measureArrivalState); the keys make each push go out once per booking.
 */

import { clip, type LegacyPeople, type PushEvent } from "./events";

type JsonObject = Record<string, unknown>;

export const MEASURE_REMINDER_MS = 60 * 60 * 1000;
/** A server that was down when the window ended still flags it, but not older ones. */
export const MEASURE_PUSH_FRESH_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const TIME_ZONE = "America/Los_Angeles";

export type MeasureWindow = { start: number; end: number; exact: boolean };

export function measureWindowOf(order: JsonObject): MeasureWindow | null {
  const start = Date.parse(String(order.measurementAt ?? ""));
  if (!Number.isFinite(start)) return null;
  const until = Date.parse(String(order.measurementWindowEndAt ?? ""));
  const end = Number.isFinite(until) && until > start ? until : start;
  return { start, end, exact: end === start };
}

function clock(ms: number) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" }).format(new Date(ms));
}

export function measureWindowText(window: MeasureWindow) {
  return window.exact ? clock(window.start) : `${clock(window.start)}–${clock(window.end)}`;
}

/** A «Выехал»/«Начал» stamp that belongs to this booking (not to an earlier date). */
function stampFor(window: MeasureWindow, value: unknown) {
  const time = Date.parse(String(value ?? ""));
  return Number.isFinite(time) && time >= window.start - DAY_MS ? time : null;
}

function isDraft(order: JsonObject) {
  return Boolean(order.quickEntryDraft) && !order.quickProjectImportedCompleted;
}

/**
 * When the booked visit was handed in, null while it is still ahead (Owner, 2026-12-28). Sizes marked «со слов
 * клиента» and a hand-in older than the last booking do not close the visit. The CRM page twin has the same name.
 */
export function measurementHandedInAt(order: JsonObject): string | null {
  const done = typeof order.measurementDoneAt === "string" && order.measurementDoneAt ? order.measurementDoneAt : null;
  if (!done || order.status !== "measurement_scheduled") return done;
  if (order.measurementBy === "client" && !order.measurementSurveyAt) return null;
  const booked = (Array.isArray(order.timeline) ? order.timeline : []).reduce<number>((last, entry) => {
    const row = entry && typeof entry === "object" ? (entry as JsonObject) : {};
    return row.key === "measurement_scheduled" ? Math.max(last, Date.parse(String(row.at ?? "")) || 0) : last;
  }, 0);
  return booked > Date.parse(done) ? null : done;
}

export type MeasureClients = Map<string, { name: string; address: string }>;

/** The reminders and red flags due now for the booked measurements. */
export function measureClockEvents(orders: unknown[], clients: MeasureClients, map: Omit<LegacyPeople, "actorUserId">, now = Date.now()): PushEvent[] {
  const events: PushEvent[] = [];
  for (const raw of orders) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const order = raw as JsonObject;
    const id = String(order.id ?? "");
    if (!id || order.status !== "measurement_scheduled" || measurementHandedInAt(order) || isDraft(order)) continue;
    const window = measureWindowOf(order);
    if (!window) continue;
    const visit = order.measureVisit && typeof order.measureVisit === "object" ? (order.measureVisit as JsonObject) : {};
    if (stampFor(window, visit.startedAt)) continue;
    const departed = Boolean(stampFor(window, visit.enRouteAt));
    const number = typeof order.number === "string" && order.number ? order.number : "Проект";
    const client = clients.get(String(order.clientId ?? ""));
    const address = typeof order.address === "string" && order.address ? order.address : client?.address ?? "";
    const url = `/legacy-crm#/order/${encodeURIComponent(id)}`;
    const person = (legacyId: unknown) => (typeof legacyId === "string" && legacyId ? map.userIdForLegacy(legacyId) : null);
    const slot = measureWindowText(window);

    if (!departed && now >= window.start - MEASURE_REMINDER_MS && now < window.start) {
      const recipients = [...new Set([person(order.measurerId), person(order.managerId)].filter((user): user is string => Boolean(user)))];
      events.push({
        key: `legacy:measure-reminder:${id}:${window.start}`,
        kind: "measure_reminder",
        title: clip(`Замер в ${slot} — ещё не выехал`, 90),
        body: [number, client?.name, address, "нажмите «Выехал на замер», когда поедете"].filter(Boolean).join(" · "),
        url,
        recipients,
      });
    }

    if (now >= window.end && now - window.end < MEASURE_PUSH_FRESH_MS) {
      const recipients = [...new Set([...map.ownerUserIds, person(order.managerId)].filter((user): user is string => Boolean(user)))];
      events.push({
        key: `legacy:measure-missed:${id}:${window.start}:${window.end}`,
        kind: "measure_missed",
        title: `🚩 Замерщик не прибыл ${window.exact ? "к" : "до"} ${clock(window.end)}`,
        body: [number, client?.name, address, departed ? "выехал, но не отметился на объекте" : "не нажал «Выехал»"].filter(Boolean).join(" · "),
        url,
        recipients,
      });
    }
  }
  return events.filter((event) => event.recipients.length > 0);
}
