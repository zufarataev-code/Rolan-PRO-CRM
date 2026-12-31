/**
 * The one period model of the CRM. It began on the projects list (Owner, 2026-12-24); since 2026-12-26 it is the
 * standard of every section but the funnel: «день неделя месяц год все … через стрелки … на всех уровнях кроме
 * воронки». День / Неделя / Месяц / Год / Всё, with arrows that step by the chosen unit.
 * Each screen names the date that counts for it. The working CRM has the same rules in crmPeriod* functions of
 * private/legacy/rolanpro-crm-cloud.html; period-bar.test.ts holds the two together.
 * Weeks start on Monday. Borders are in the viewer's own time, like the rest of the CRM.
 */

import { periodDate, periodDayKey, type PeriodDateOf, type PeriodDateValue } from "./period";

export const PROJECT_PERIOD_UNITS = [
  { id: "day", title: "День" },
  { id: "week", title: "Неделя" },
  { id: "month", title: "Месяц" },
  { id: "year", title: "Год" },
  { id: "all", title: "Всё" },
] as const;

export type ProjectPeriodUnit = (typeof PROJECT_PERIOD_UNITS)[number]["id"];
export type PeriodChoice = { unit: ProjectPeriodUnit; offset: number };

const MONTHS_SHORT = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
const MONTHS_LONG = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
/** Monday of the week that holds `date`. */
const startOfWeek = (date: Date) => addDays(startOfDay(date), -((date.getDay() + 6) % 7));

export function isProjectPeriodUnit(value: string | null | undefined): value is ProjectPeriodUnit {
  return PROJECT_PERIOD_UNITS.some((item) => item.id === value);
}

/** Clamp a step so a bad URL cannot walk thousands of years. */
export function clampPeriodOffset(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-240, Math.min(240, Math.trunc(value)));
}

/** The day the chosen unit currently sits on, after `offset` steps from today. */
export function projectPeriodAnchor(unit: ProjectPeriodUnit, offset: number, now = new Date()) {
  const step = clampPeriodOffset(offset);
  const today = startOfDay(now);
  if (unit === "day") return addDays(today, step);
  if (unit === "week") return addDays(startOfWeek(now), step * 7);
  if (unit === "month") return new Date(now.getFullYear(), now.getMonth() + step, 1);
  if (unit === "year") return new Date(now.getFullYear() + step, 0, 1);
  return today;
}

/** [from, to) of the chosen unit and step; null for «Всё время». */
export function projectPeriodRange(unit: string, offset = 0, now = new Date()): [Date, Date] | null {
  if (!isProjectPeriodUnit(unit) || unit === "all") return null;
  const start = projectPeriodAnchor(unit, offset, now);
  if (unit === "day") return [start, addDays(start, 1)];
  if (unit === "week") return [start, addDays(start, 7)];
  if (unit === "month") return [start, new Date(start.getFullYear(), start.getMonth() + 1, 1)];
  return [start, new Date(start.getFullYear() + 1, 0, 1)];
}

const datesOf = <T,>(dateOf: PeriodDateOf<T>, row: T): PeriodDateValue[] => {
  const value = dateOf(row);
  return Array.isArray(value) ? value : [value];
};

/** The moment falls in [from, to). */
export function inProjectPeriodRange(value: string | Date | null | undefined, range: [Date, Date] | null) {
  if (!range) return true;
  const date = periodDate(value);
  if (!date) return false;
  const at = date.getTime();
  return at >= range[0].getTime() && at < range[1].getTime();
}

/** Rows of the period. A row with several dates counts once. «Всё время» keeps a row with no date. */
export function rowsInProjectPeriod<T>(rows: T[], dateOf: PeriodDateOf<T>, unit: string, offset = 0, now = new Date()) {
  const range = projectPeriodRange(unit, offset, now);
  if (!range) return rows;
  return rows.filter((row) => datesOf(dateOf, row).some((value) => inProjectPeriodRange(value, range)));
}

/**
 * How many rows each unit holds. The chosen unit uses the current step
 * (yesterday, last week…); the other units stay on today / this week / this month / this year.
 */
export function projectPeriodCounts<T>(rows: T[], dateOf: PeriodDateOf<T>, selected: string = "all", offset = 0, now = new Date()) {
  return new Map<ProjectPeriodUnit, number>(
    PROJECT_PERIOD_UNITS.map((item) => [
      item.id,
      rowsInProjectPeriod(rows, dateOf, item.id, item.id === selected && item.id !== "all" ? offset : 0, now).length,
    ]),
  );
}

function shortDay(date: Date) {
  return `${date.getDate()} ${MONTHS_SHORT[date.getMonth()]}`;
}

/** The words of the current range: «23 дек 2026», «21–27 дек», «Декабрь 2026». A week of another year names its year. */
export function projectPeriodLabel(unit: string, offset = 0, now = new Date()) {
  if (!isProjectPeriodUnit(unit) || unit === "all") return "Всё время";
  return formatProjectPeriodStart(unit, projectPeriodAnchor(unit, offset, now), now);
}

/** Shared date label for a selected absolute period start. */
export function formatProjectPeriodStart(unit: ProjectPeriodUnit, start: Date, now = new Date()) {
  if (unit === "all") return "Всё время";
  if (unit === "day") return `${start.getDate()} ${MONTHS_SHORT[start.getMonth()]} ${start.getFullYear()}`;
  if (unit === "week") {
    const end = addDays(start, 6);
    const year = end.getFullYear() === now.getFullYear() ? "" : ` ${end.getFullYear()}`;
    if (start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()) {
      return `${start.getDate()}–${end.getDate()} ${MONTHS_SHORT[start.getMonth()]}${year}`;
    }
    return `${shortDay(start)} – ${shortDay(end)}${year}`;
  }
  if (unit === "month") return `${MONTHS_LONG[start.getMonth()]} ${start.getFullYear()}`;
  return String(start.getFullYear());
}

/** YYYY-MM-DD of the first day of the current range, for the calendar. */
export function projectPeriodAnchorKey(unit: string, offset = 0, now = new Date()) {
  if (!isProjectPeriodUnit(unit) || unit === "all") return periodDayKey(now);
  if (unit === "year") {
    const year = now.getFullYear() + clampPeriodOffset(offset);
    return `${year}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  }
  return periodDayKey(projectPeriodAnchor(unit, offset, now));
}

/** Calendar day / week / month that matches the shared unit. Year and all stay on the month. */
export function calendarModeForUnit(unit: string): "day" | "week" | "month" {
  if (unit === "day") return "day";
  if (unit === "week") return "week";
  return "month";
}

/** Old chip ids still open the matching unit and step. */
export function migrateLegacyPeriod(saved: string | null): { unit: ProjectPeriodUnit; offset: number } | null {
  if (!saved) return null;
  if (isProjectPeriodUnit(saved)) return { unit: saved, offset: 0 };
  if (saved === "today") return { unit: "day", offset: 0 };
  if (saved === "yesterday") return { unit: "day", offset: -1 };
  if (saved === "week") return { unit: "week", offset: 0 };
  if (saved === "lastweek") return { unit: "week", offset: -1 };
  if (saved === "month") return { unit: "month", offset: 0 };
  if (saved === "lastmonth") return { unit: "month", offset: -1 };
  return null;
}

/** What a browser keeps for one screen: «month:-1». The chips saved before 2026-12-26 («lastmonth») still open. */
export function parsePeriodChoice(saved: string | null): PeriodChoice | null {
  const match = /^([a-z]+):(-?\d+)$/.exec(saved || "");
  if (match && isProjectPeriodUnit(match[1])) return { unit: match[1], offset: match[1] === "all" ? 0 : clampPeriodOffset(Number(match[2])) };
  return migrateLegacyPeriod(saved);
}

export const periodChoiceKey = (choice: PeriodChoice) => `${choice.unit}:${choice.unit === "all" ? 0 : clampPeriodOffset(choice.offset)}`;
