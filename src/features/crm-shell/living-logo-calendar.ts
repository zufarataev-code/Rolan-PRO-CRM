/**
 * The header logo follows the Los Angeles calendar.
 *
 * A holiday is shown only inside its own window. Outside every window the logo
 * stays plain (`regular`). Add a holiday by appending one row to
 * `HOLIDAY_RANGES` and drawing its mark in `living-logo.tsx`.
 *
 * Windows are inclusive. New Year keeps the winter falling-snow season
 * (15 Dec–7 Jan). Christmas (24–26 Dec) sits inside that season and wins on
 * those three days because its window starts later.
 */

export type LivingLogoSeason =
  | "regular"
  | "newyear"
  | "christmas"
  | "valentine"
  | "navruz"
  | "easter"
  | "memorial"
  | "independence"
  | "halloween"
  | "thanksgiving";

export type HolidaySeason = Exclude<LivingLogoSeason, "regular">;

type Day = { y: number; m: number; d: number };
type MonthDay = { m: number; d: number };
type Span = { season: HolidaySeason; start: number; end: number };

type FixedRange = {
  id: HolidaySeason;
  kind: "fixed";
  start: MonthDay;
  end: MonthDay;
};

type EasterRange = {
  id: HolidaySeason;
  kind: "easter";
  /** Days from Easter Sunday. Negative is before. */
  startOffset: number;
  endOffset: number;
};

type NthWeekdayRange = {
  id: HolidaySeason;
  kind: "nthWeekday";
  month: number;
  /** 0 = Sunday … 6 = Saturday. */
  weekday: number;
  n: number;
  startOffset: number;
  endOffset: number;
};

type LastWeekdayRange = {
  id: HolidaySeason;
  kind: "lastWeekday";
  month: number;
  weekday: number;
  startOffset: number;
  endOffset: number;
};

export type HolidayRange = FixedRange | EasterRange | NthWeekdayRange | LastWeekdayRange;

/**
 * Date windows for the logo. Fixed ranges whose end month is before the start
 * month wrap into the next year (New Year).
 */
export const HOLIDAY_RANGES: HolidayRange[] = [
  { id: "newyear", kind: "fixed", start: { m: 12, d: 15 }, end: { m: 1, d: 7 } },
  { id: "christmas", kind: "fixed", start: { m: 12, d: 24 }, end: { m: 12, d: 26 } },
  { id: "valentine", kind: "fixed", start: { m: 2, d: 7 }, end: { m: 2, d: 14 } },
  { id: "navruz", kind: "fixed", start: { m: 3, d: 20 }, end: { m: 3, d: 21 } },
  { id: "easter", kind: "easter", startOffset: -7, endOffset: 1 },
  { id: "memorial", kind: "lastWeekday", month: 5, weekday: 1, startOffset: -6, endOffset: 0 },
  { id: "independence", kind: "fixed", start: { m: 6, d: 27 }, end: { m: 7, d: 4 } },
  { id: "halloween", kind: "fixed", start: { m: 10, d: 20 }, end: { m: 10, d: 31 } },
  { id: "thanksgiving", kind: "nthWeekday", month: 11, weekday: 4, n: 4, startOffset: -6, endOffset: 1 },
];

const PREVIEW_ALIASES: Record<string, LivingLogoSeason> = {
  regular: "regular",
  default: "regular",
  none: "regular",
  off: "regular",
  newyear: "newyear",
  "new-year": "newyear",
  winter: "newyear",
  christmas: "christmas",
  valentine: "valentine",
  valentines: "valentine",
  "valentines-day": "valentine",
  navruz: "navruz",
  nowruz: "navruz",
  easter: "easter",
  memorial: "memorial",
  "memorial-day": "memorial",
  independence: "independence",
  july4: "independence",
  "july-4": "independence",
  "4july": "independence",
  halloween: "halloween",
  thanksgiving: "thanksgiving",
};

const keyOf = (day: Day) => day.y * 10000 + day.m * 100 + day.d;

function shift(day: Day, delta: number): Day {
  const date = new Date(Date.UTC(day.y, day.m - 1, day.d));
  date.setUTCDate(date.getUTCDate() + delta);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function weekday(day: Day) {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
}

/** The nth weekday (0 = Sunday) of a month. */
function nthWeekday(year: number, month: number, weekDay: number, n: number): Day {
  const first = weekday({ y: year, m: month, d: 1 });
  return { y: year, m: month, d: 1 + ((weekDay - first + 7) % 7) + (n - 1) * 7 };
}

function lastWeekday(year: number, month: number, weekDay: number): Day {
  const last = new Date(Date.UTC(year, month, 0));
  const day = last.getUTCDate();
  const found = last.getUTCDay();
  return { y: year, m: month, d: day - ((found - weekDay + 7) % 7) };
}

/** Anonymous Gregorian computus. Easter 2026 is 5 April. */
export function easterSunday(year: number): Day {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return { y: year, m: month, d: day };
}

function span(season: HolidaySeason, start: Day, end: Day): Span {
  return { season, start: keyOf(start), end: keyOf(end) };
}

function wrapsYear(range: FixedRange) {
  return range.end.m < range.start.m || (range.end.m === range.start.m && range.end.d < range.start.d);
}

function spansForYear(year: number, ranges: HolidayRange[] = HOLIDAY_RANGES): Span[] {
  return ranges.map((range) => {
    if (range.kind === "fixed") {
      const start = { y: year, m: range.start.m, d: range.start.d };
      const endYear = wrapsYear(range) ? year + 1 : year;
      const end = { y: endYear, m: range.end.m, d: range.end.d };
      return span(range.id, start, end);
    }
    if (range.kind === "easter") {
      const easter = easterSunday(year);
      return span(range.id, shift(easter, range.startOffset), shift(easter, range.endOffset));
    }
    const day =
      range.kind === "nthWeekday"
        ? nthWeekday(year, range.month, range.weekday, range.n)
        : lastWeekday(year, range.month, range.weekday);
    return span(range.id, shift(day, range.startOffset), shift(day, range.endOffset));
  });
}

export function losAngelesDay(now = new Date()): Day {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const num = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { y: num("year"), m: num("month"), d: num("day") };
}

/** Preview override from `?holiday=halloween`. Unknown values are ignored. */
export function holidayPreviewSeason(value: string | null | undefined): LivingLogoSeason | null {
  if (!value) return null;
  return PREVIEW_ALIASES[value.trim().toLowerCase()] ?? null;
}

/** The holiday whose window is open on this Los Angeles day, otherwise `regular`. */
export function livingLogoSeason(
  now = new Date(),
  preview?: string | null,
  ranges: HolidayRange[] = HOLIDAY_RANGES,
): LivingLogoSeason {
  const forced = holidayPreviewSeason(preview);
  if (forced) return forced;
  const today = keyOf(losAngelesDay(now));
  const year = Math.floor(today / 10000);
  const spans = [year - 1, year, year + 1].flatMap((item) => spansForYear(item, ranges));
  const open = spans.filter((item) => item.start <= today && today <= item.end).sort((a, b) => b.start - a.start)[0];
  return open?.season ?? "regular";
}
