/**
 * «Создать событие» without a project (Owner, 2026-12-28): a person's own event with a colour they choose.
 * Pure rules, shared by the window and the server: the palette, the check of what was typed, the calendar card.
 */
import type { CrmCalendarEvent } from "@/features/crm-shell/types";
import { laInstant, laWallClock } from "@/features/client-hours/core";

/** None of these is the blue, yellow, green or red of the project visits, so a visit never reads as an own event. */
export const OWN_EVENT_COLORS = [
  { id: "violet", title: "Фиолетовый", color: "#8b5cf6" },
  { id: "pink", title: "Розовый", color: "#ec4899" },
  { id: "teal", title: "Бирюзовый", color: "#14b8a6" },
  { id: "brown", title: "Коричневый", color: "#a16244" },
  { id: "gray", title: "Серый", color: "#64748b" },
  { id: "lilac", title: "Сиреневый", color: "#d8b4fe" },
] as const;

export const OWN_EVENT_TITLE_MAX = 120;
export const OWN_EVENT_NOTE_MAX = 1000;

export type OwnEventInput = { title: string; note: string; color: string; date: string; time: string };
export type OwnEventErrors = Partial<Record<keyof OwnEventInput, string>>;

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** A real calendar day and an office clock time, as an instant; null for «31 февраля» or «25:00». */
export function ownEventInstant(date: string, time: string): Date | null {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const clock = /^(\d{2}):(\d{2})$/.exec(time);
  if (!day || !clock) return null;
  const [y, m, d] = day.slice(1).map(Number);
  const [hour, minute] = clock.slice(1).map(Number);
  const check = new Date(Date.UTC(y, m - 1, d));
  if (y < 2020 || y > 2100 || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d || hour > 23 || minute > 59) return null;
  return laInstant(y, m, d, hour, minute);
}

export function ownEventInput(raw: unknown): OwnEventInput {
  const body = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return { title: text(body.title), note: text(body.note), color: text(body.color).toLowerCase(), date: text(body.date), time: text(body.time) };
}

export function ownEventErrors(input: OwnEventInput): OwnEventErrors {
  const errors: OwnEventErrors = {};
  if (!input.title) errors.title = "Напишите название события.";
  else if (input.title.length > OWN_EVENT_TITLE_MAX) errors.title = `Название длиннее ${OWN_EVENT_TITLE_MAX} знаков.`;
  if (input.note.length > OWN_EVENT_NOTE_MAX) errors.note = `Заметка длиннее ${OWN_EVENT_NOTE_MAX} знаков.`;
  if (!OWN_EVENT_COLORS.some((item) => item.color === input.color)) errors.color = "Выберите цвет.";
  if (!input.date) errors.date = "Укажите дату.";
  if (!input.time) errors.time = "Укажите время.";
  if (input.date && input.time && !ownEventInstant(input.date, input.time)) errors.date = "Проверьте дату и время.";
  return errors;
}

export type OwnEventRow = { event_id: string; title: string; note: string; color: string; starts_at: Date };

const pad = (value: number) => String(value).padStart(2, "0");

/** The calendar card of an own event: office day and clock, no project, no client, no address. */
export function ownEventCard(row: OwnEventRow): CrmCalendarEvent {
  const wall = laWallClock(row.starts_at);
  return {
    id: `own_${row.event_id}`,
    kind: "event",
    ownId: row.event_id,
    title: row.title,
    color: row.color,
    at: row.starts_at.toISOString(),
    day: `${wall.y}-${pad(wall.m)}-${pad(wall.d)}`,
    time: `${pad(wall.hour)}:${pad(wall.minute)}`,
    client: "",
    people: "",
    address: "",
    lat: null,
    lon: null,
    note: row.note,
    number: "",
    projectId: "",
    mine: true,
  };
}

/** The instants that cover the office days from…to (both included). */
export function ownEventRange(from: string, to: string) {
  const start = ownEventInstant(from, "00:00");
  const last = ownEventInstant(to, "00:00");
  if (!start || !last) return null;
  const next = new Date(Date.UTC(Number(to.slice(0, 4)), Number(to.slice(5, 7)) - 1, Number(to.slice(8, 10)) + 1));
  return { gte: start, lt: laInstant(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate(), 0) };
}

/** Own events stand among the visits in the order of the day. */
export function withOwnEvents(events: CrmCalendarEvent[], rows: OwnEventRow[]) {
  return [...events, ...rows.map(ownEventCard)].sort((a, b) => a.at.localeCompare(b.at));
}
