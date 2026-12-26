/**
 * Dates as the CRM's lists read them. The periods themselves (День / Неделя / Месяц / Год / Всё and the arrows) are
 * in project-period.ts, the bar in period-bar.tsx.
 */

/**
 * A moment from a CRM record as a Date. A bare day (`2026-12-16`) is that day in the viewer's time:
 * read as UTC it would fall on the day before in Los Angeles.
 */
export function periodDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  const date = bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3])) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** YYYY-MM-DD of a moment in the viewer's time: the key of one day in the day strip. */
export function periodDayKey(value: string | Date | null | undefined) {
  const date = periodDate(value);
  if (!date) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** One date of a row, or several (a project counts on the day it was made, measured and installed). */
export type PeriodDateValue = string | Date | null | undefined;
export type PeriodDateOf<T> = (row: T) => PeriodDateValue | PeriodDateValue[];
