// «Перезвонить» (Owner, 2026-12-26): «часто звоним, а клиент говорит: наберите меня через неделю». The manager marks
// the date and time, the CRM reminds him then with what the client said and his status, and no automatic message
// goes to that client until the date, so we do not annoy him. Pure: no database, no clock of its own.
import { laAt, laDay } from "./lead-touch-chain-core";

/** The FollowUp kind of a call-back the manager promised the client. */
export const CALLBACK_FOLLOW_UP_TYPE = "callback";
/** The manager's task «Перезвонить» on a lead in «Задачи». */
export const LEAD_RECALL_TASK_SOURCE = "lead_recall_task";
/** The same task on a client or a project, made in the working CRM. */
export const LEGACY_CALLBACK_TASK_SOURCE = "callback";
/** Every task that is a call-back at a time the client asked for: the reminder pops up for these. */
export const CALLBACK_TASK_SOURCES = [LEAD_RECALL_TASK_SOURCE, LEGACY_CALLBACK_TASK_SOURCE] as const;

export const LEAD_CALLBACK_SCHEDULED_ACTION = "lead.callback_scheduled";
export const LEAD_CALLBACK_DONE_ACTION = "lead.callback_done";
export const LEAD_CALLBACK_CLEARED_ACTION = "lead.callback_cleared";

/**
 * The manager already ticked this call-back's task «Перезвонить» in «Задачи» (the working CRM's payload.tasks):
 * the call was made there, so the promise is kept and the pause is over even before anyone opens the lead.
 */
export function callbackTaskDone(payload: unknown, followUpId: string) {
  if (!payload || typeof payload !== "object" || !followUpId) return false;
  const tasks = (payload as { tasks?: unknown }).tasks;
  return Array.isArray(tasks) && tasks.some((task) => Boolean(task) && typeof task === "object" && (task as Record<string, unknown>).followUpId === followUpId && (task as Record<string, unknown>).status === "done");
}

export type CallbackQuick = "tomorrow" | "3d" | "week" | "month";
export const CALLBACK_QUICK: { key: CallbackQuick; label: string }[] = [
  { key: "tomorrow", label: "Завтра" },
  { key: "3d", label: "Через 3 дня" },
  { key: "week", label: "Через неделю" },
  { key: "month", label: "Через месяц" },
];

const DAY_MS = 86_400_000;
/** A call-back further away than this is a typo. */
export const CALLBACK_MAX_DAYS = 366;
/** Calls go in working hours: an earlier time moves to 9:00, a later one to 18:00 (Los Angeles). */
const FIRST_HOUR = 9;
const LAST_HOUR = 18;

function addDaysTo(day: string, days: number) {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function addMonthTo(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  const next = new Date(Date.UTC(year, month, 1, 12));
  const last = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0, 12)).getUTCDate();
  next.setUTCDate(Math.min(date, last));
  return next.toISOString().slice(0, 10);
}

function laClock(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  return { hour: get("hour"), minute: get("minute") };
}

/**
 * The time of a quick choice: the same time of day as now, rounded up to the half hour and kept inside 9:00–18:00,
 * on a working day (Sunday moves to Monday).
 */
export function callbackAt(quick: CallbackQuick, now: Date) {
  const today = laDay(now);
  const day = quick === "tomorrow" ? addDaysTo(today, 1) : quick === "3d" ? addDaysTo(today, 3) : quick === "week" ? addDaysTo(today, 7) : addMonthTo(today);
  const clock = laClock(now);
  // Owner's rule (Dec 26): a quick choice lands in working hours. During the day it keeps the hour, rounded up to
  // :30; at night, early in the morning or after 18:00 it is the morning of the working day, 9:00.
  let minutes = Math.ceil((clock.hour * 60 + clock.minute) / 30) * 30;
  if (minutes < FIRST_HOUR * 60 || minutes > LAST_HOUR * 60) minutes = FIRST_HOUR * 60;
  const weekday = new Date(`${day}T12:00:00Z`).getUTCDay();
  const workDay = weekday === 0 ? addDaysTo(day, 1) : day;
  return laAt(workDay, Math.floor(minutes / 60), minutes % 60);
}

export type CallbackInput = { quick?: unknown; at?: unknown; note?: unknown };

/** The date the manager picked, checked: a quick choice, or his own date and time in the future, within a year. */
export function parseCallbackInput(input: CallbackInput, now: Date): { at: Date; note: string } | { error: string } {
  const note = typeof input.note === "string" ? input.note.replace(/\s+/g, " ").trim().slice(0, 500) : "";
  const quick = CALLBACK_QUICK.find((item) => item.key === input.quick)?.key;
  if (quick) return { at: callbackAt(quick, now), note };
  if (typeof input.at !== "string" || !input.at.trim()) return { error: "Выберите, когда перезвонить." };
  const raw = input.at.trim();
  // A date and time from the form (no zone) is Los Angeles time; a full ISO time is taken as written.
  const at = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw) ? new Date(raw) : wallToInstant(raw);
  if (Number.isNaN(at.getTime())) return { error: "Не понял дату. Выберите день и время." };
  if (at.getTime() <= now.getTime() + 60_000) return { error: "Это время уже прошло. Выберите время позже." };
  if (at.getTime() > now.getTime() + CALLBACK_MAX_DAYS * DAY_MS) return { error: "Не дальше чем через год." };
  return { at, note };
}

/** «2026-12-30T10:00» on a Los Angeles wall clock → the instant. */
export function wallToInstant(raw: string) {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})/.exec(raw);
  if (!match) return new Date(NaN);
  return laAt(match[1], Number(match[2]), Number(match[3]));
}

/** Automatic messages to the client wait while a call-back is ahead. Service messages (a booked visit, a reply) do not. */
export function callbackPauseActive(until: Date | null | undefined, now: Date) {
  return Boolean(until && until.getTime() > now.getTime());
}

/** «30 дек, 10:00» in Los Angeles time, for notes and texts. */
export function callbackWhenRu(at: Date) {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: "America/Los_Angeles", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at).replace(".", "").replace(" в ", ", ");
}
