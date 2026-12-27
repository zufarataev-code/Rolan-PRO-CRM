/**
 * Period of «Менеджеры сейчас»: week, month, quarter, year, or a custom range,
 * with arrows that step by the chosen unit. Borders are Los Angeles calendar days.
 */

export const MANAGER_OPS_ZONE = "America/Los_Angeles";
export const MANAGER_OPS_UNITS = [
  { id: "week", title: "Неделя" },
  { id: "month", title: "Месяц" },
  { id: "quarter", title: "Квартал" },
  { id: "year", title: "Год" },
  { id: "custom", title: "Свой" },
] as const;

export type ManagerOpsUnit = (typeof MANAGER_OPS_UNITS)[number]["id"];

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTHS = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];

export function isManagerOpsUnit(value: string | null | undefined): value is ManagerOpsUnit {
  return MANAGER_OPS_UNITS.some((item) => item.id === value);
}

export function clampManagerOpsOffset(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(-240, Math.min(240, Math.trunc(value)));
}

/** YYYY-MM-DD of `value` in Los Angeles. */
export function managerOpsDay(value: Date, timeZone = MANAGER_OPS_ZONE) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

function parts(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  return { year, month, date };
}

function addDays(day: string, days: number) {
  const utc = Date.parse(`${day}T12:00:00Z`) + days * 86400000;
  return new Date(utc).toISOString().slice(0, 10);
}

function weekdayMonday0(day: string) {
  return (new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7;
}

function startOfWeek(day: string) {
  return addDays(day, -weekdayMonday0(day));
}

function startOfMonth(day: string) {
  return `${day.slice(0, 7)}-01`;
}

function startOfQuarter(day: string) {
  const { year, month } = parts(day);
  const startMonth = Math.floor((month - 1) / 3) * 3 + 1;
  return `${year}-${String(startMonth).padStart(2, "0")}-01`;
}

function startOfYear(day: string) {
  return `${day.slice(0, 4)}-01-01`;
}

function addMonths(day: string, months: number) {
  const { year, month } = parts(day);
  const index = year * 12 + (month - 1) + months;
  const nextYear = Math.floor(index / 12);
  const nextMonth = (index % 12) + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, "0")}-01`;
}

/** Instant of local midnight at the start of `day` in Los Angeles. */
export function managerOpsMidnight(day: string, timeZone = MANAGER_OPS_ZONE) {
  const guess = new Date(`${day}T08:00:00Z`);
  for (let shift = -16; shift <= 16; shift += 1) {
    const candidate = new Date(guess.getTime() + shift * 3600000);
    if (managerOpsDay(candidate, timeZone) === day) {
      const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone, hour: "2-digit", hourCycle: "h23" }).format(candidate));
      if (hour === 0) return candidate;
    }
  }
  return new Date(`${day}T08:00:00Z`);
}

export type ManagerOpsRange = {
  unit: ManagerOpsUnit;
  offset: number;
  fromDay: string;
  toDay: string;
  from: Date;
  to: Date;
  label: string;
};

function labelOf(unit: ManagerOpsUnit, fromDay: string, toDay: string) {
  const from = parts(fromDay);
  const to = parts(addDays(toDay, -1));
  if (unit === "week") return `${from.date}–${to.date} ${MONTHS[to.month - 1]}`;
  if (unit === "month") return `${MONTHS[from.month - 1]} ${from.year}`;
  if (unit === "quarter") return `${Math.floor((from.month - 1) / 3) + 1} кв. ${from.year}`;
  if (unit === "year") return String(from.year);
  return `${from.date} ${MONTHS[from.month - 1]} – ${to.date} ${MONTHS[to.month - 1]}`;
}

/**
 * [from, to) of the chosen unit. `toDay` is the exclusive end day.
 * Custom uses `from`/`to` inclusive calendar days; a bad pair falls back to this week.
 */
export function managerOpsRange(
  unit: string,
  offset = 0,
  now = new Date(),
  custom?: { from?: string | null; to?: string | null },
): ManagerOpsRange {
  const today = managerOpsDay(now);
  const step = clampManagerOpsOffset(offset);
  const chosen: ManagerOpsUnit = isManagerOpsUnit(unit) ? unit : "week";
  let fromDay = today;
  let toDay = addDays(today, 1);

  if (chosen === "custom") {
    const from = custom?.from && DATE.test(custom.from) ? custom.from : startOfWeek(today);
    const last = custom?.to && DATE.test(custom.to) ? custom.to : today;
    fromDay = from <= last ? from : last;
    toDay = addDays(from <= last ? last : from, 1);
  } else if (chosen === "week") {
    fromDay = addDays(startOfWeek(today), step * 7);
    toDay = addDays(fromDay, 7);
  } else if (chosen === "month") {
    fromDay = addMonths(startOfMonth(today), step);
    toDay = addMonths(fromDay, 1);
  } else if (chosen === "quarter") {
    fromDay = addMonths(startOfQuarter(today), step * 3);
    toDay = addMonths(fromDay, 3);
  } else {
    fromDay = `${parts(today).year + step}-01-01`;
    toDay = `${parts(today).year + step + 1}-01-01`;
  }

  return {
    unit: chosen,
    offset: chosen === "custom" ? 0 : step,
    fromDay,
    toDay,
    from: managerOpsMidnight(fromDay),
    to: managerOpsMidnight(toDay),
    label: labelOf(chosen, fromDay, toDay),
  };
}

export function inManagerOpsRange(value: Date | string | null | undefined, range: ManagerOpsRange) {
  if (!value) return false;
  const at = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(at.getTime())) return false;
  return at >= range.from && at < range.to;
}
