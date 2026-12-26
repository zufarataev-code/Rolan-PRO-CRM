/** Owner pulse periods. The payroll week is Monday through Sunday in America/Los_Angeles. */

export type OwnerPeriod = "week" | "month" | "quarter" | "year";

export const OWNER_PULSE_ZONE = "America/Los_Angeles";

export function ownerPeriodOf(value: string | null | undefined): OwnerPeriod {
  return value === "month" || value === "quarter" || value === "year" ? value : "week";
}

function zonedParts(date: Date, timeZone = OWNER_PULSE_ZONE) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    year: Number(read("year")),
    month: Number(read("month")),
    day: Number(read("day")),
    weekday: read("weekday"),
  };
}

/** Calendar day in Los Angeles as a UTC noon Date, so weekday math stays stable. */
export function laDay(date: Date, timeZone = OWNER_PULSE_ZONE) {
  const parts = zonedParts(date, timeZone);
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 12));
}

export function mondayOf(date: Date, timeZone = OWNER_PULSE_ZONE) {
  const day = laDay(date, timeZone);
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(zonedParts(date, timeZone).weekday);
  const back = weekday === 0 ? 6 : weekday - 1;
  day.setUTCDate(day.getUTCDate() - back);
  return day;
}

export function ownerPeriodRange(period: OwnerPeriod, shift: number, now = new Date(), timeZone = OWNER_PULSE_ZONE) {
  const offset = Number.isFinite(shift) ? Math.trunc(shift) : 0;
  const today = laDay(now, timeZone);
  if (period === "week") {
    const start = mondayOf(now, timeZone);
    start.setUTCDate(start.getUTCDate() + offset * 7);
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 7);
    return { start, end };
  }
  if (period === "month") {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + offset, 1, 12));
    return { start, end: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1, 12)) };
  }
  if (period === "quarter") {
    const quarter = Math.floor(today.getUTCMonth() / 3) + offset;
    const start = new Date(Date.UTC(today.getUTCFullYear(), quarter * 3, 1, 12));
    return { start, end: new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 1, 12)) };
  }
  const start = new Date(Date.UTC(today.getUTCFullYear() + offset, 0, 1, 12));
  return { start, end: new Date(Date.UTC(start.getUTCFullYear() + 1, 0, 1, 12)) };
}

export function ownerPeriodTitle(period: OwnerPeriod) {
  return period === "month" ? "Месяц" : period === "quarter" ? "Квартал" : period === "year" ? "Год" : "Неделя";
}
