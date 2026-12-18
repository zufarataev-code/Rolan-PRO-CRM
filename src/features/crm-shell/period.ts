/**
 * One period filter for every list of the CRM (Owner, 2026-12-17, call): «у нас везде должны быть фильтра.
 * День, неделя, месяц. Везде, везде. Будь это проекты, будь это счета».
 *
 * Each screen names the date that counts for it (a project's creation day, a lead's arrival, a task's due day,
 * a purchase's request day…); the periods, their borders and the day strip are the same everywhere.
 * Borders are in the viewer's own time (the browser), like the calendar.
 */

export const CRM_PERIODS = [
  { id: "today", title: "Сегодня" },
  { id: "yesterday", title: "Вчера" },
  { id: "week", title: "Эта неделя" },
  { id: "lastweek", title: "Прошлая неделя" },
  { id: "month", title: "Этот месяц" },
  { id: "lastmonth", title: "Прошлый месяц" },
  { id: "all", title: "Всё время" },
] as const;

export type CrmPeriod = (typeof CRM_PERIODS)[number]["id"];

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
/** Monday of the week that holds `date`. */
const startOfWeek = (date: Date) => addDays(startOfDay(date), -((date.getDay() + 6) % 7));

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

/** [from, to) of a period in the viewer's time; null for «Всё время» (and anything unknown). */
export function crmPeriodRange(period: string, now = new Date()): [Date, Date] | null {
  const today = startOfDay(now);
  switch (period) {
    case "today": return [today, addDays(today, 1)];
    case "yesterday": return [addDays(today, -1), today];
    case "week": return [startOfWeek(now), addDays(startOfWeek(now), 7)];
    case "lastweek": return [addDays(startOfWeek(now), -7), startOfWeek(now)];
    case "month": return [new Date(now.getFullYear(), now.getMonth(), 1), new Date(now.getFullYear(), now.getMonth() + 1, 1)];
    case "lastmonth": return [new Date(now.getFullYear(), now.getMonth() - 1, 1), new Date(now.getFullYear(), now.getMonth(), 1)];
    // The leads screen had «30 дней» before months were added; an old link still opens it.
    case "30d": return [addDays(today, -29), addDays(today, 1)];
    default: return null;
  }
}

/** The moment falls in the period. With «Всё время» every row counts, even one without a date. */
export function inCrmPeriod(value: string | Date | null | undefined, period: string, now = new Date()) {
  const range = crmPeriodRange(period, now);
  if (!range) return true;
  const date = periodDate(value);
  if (!date) return false;
  const at = date.getTime();
  return at >= range[0].getTime() && at < range[1].getTime();
}

/** One date of a row, or several (a project counts on the day it was made, measured and installed). */
export type PeriodDateValue = string | Date | null | undefined;
export type PeriodDateOf<T> = (row: T) => PeriodDateValue | PeriodDateValue[];
const datesOf = <T,>(dateOf: PeriodDateOf<T>, row: T): PeriodDateValue[] => {
  const value = dateOf(row);
  return Array.isArray(value) ? value : [value];
};

/** Rows of the period; a picked day of the strip narrows it to that one day. A row with several dates counts once. */
export function rowsInPeriod<T>(rows: T[], dateOf: PeriodDateOf<T>, period: string, day = "", now = new Date()) {
  if (day) return rows.filter((row) => datesOf(dateOf, row).some((value) => periodDayKey(value) === day));
  if (!crmPeriodRange(period, now)) return rows;
  return rows.filter((row) => datesOf(dateOf, row).some((value) => inCrmPeriod(value, period, now)));
}

/** How many rows each period holds, for the numbers on the buttons. */
export function periodCounts<T>(rows: T[], dateOf: PeriodDateOf<T>, now = new Date()) {
  return new Map<string, number>(CRM_PERIODS.map((item) => [item.id, rowsInPeriod(rows, dateOf, item.id, "", now).length]));
}

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];

/**
 * The days under the period buttons: the seven days of «Эта неделя» / «Прошлая неделя», or every day of the
 * month for the months, each with its count; empty for the other periods. `future` days have nothing yet.
 */
export function periodDays<T>(rows: T[], dateOf: PeriodDateOf<T>, period: string, now = new Date()) {
  let first: Date;
  let count: number;
  if (period === "week" || period === "lastweek") {
    first = addDays(startOfWeek(now), period === "lastweek" ? -7 : 0);
    count = 7;
  } else if (period === "month" || period === "lastmonth") {
    first = new Date(now.getFullYear(), now.getMonth() - (period === "lastmonth" ? 1 : 0), 1);
    count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  } else {
    return [];
  }
  const counts = new Map<string, number>();
  for (const row of rows) {
    for (const key of new Set(datesOf(dateOf, row).map((value) => periodDayKey(value)))) {
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  const todayKey = periodDayKey(now);
  return Array.from({ length: count }, (_, index) => {
    const date = addDays(first, index);
    const key = periodDayKey(date);
    return { key, title: `${WEEKDAYS[(date.getDay() + 6) % 7]} ${date.getDate()}`, count: counts.get(key) ?? 0, future: key > todayKey };
  });
}

/** The words for the chosen period or day, for lines like «За период „Эта неделя“ ничего нет». */
export function periodTitle(period: string, day = "") {
  if (day) {
    const date = periodDate(day);
    return date ? date.toLocaleDateString("ru-RU", { weekday: "short", day: "numeric", month: "long" }) : "этот день";
  }
  return CRM_PERIODS.find((item) => item.id === period)?.title ?? "Всё время";
}
