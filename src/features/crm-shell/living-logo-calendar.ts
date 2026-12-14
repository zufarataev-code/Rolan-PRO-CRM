/**
 * The logo follows the nearest company holiday on the Los Angeles calendar.
 *
 * Inside a holiday's window, that theme is shown. Otherwise the next holiday
 * wins, so the mark is never bare. Windows (inclusive): New Year 15 Dec–7 Jan,
 * Valentine 7–14 Feb, St Patrick 10–17 Mar, Easter −7…+1, Memorial Day −6…0
 * (last Monday of May), Independence 27 Jun–4 Jul, Labor Day −6…0 (first Monday
 * of September), Halloween 20–31 Oct, Thanksgiving −6…+1 (fourth Thursday of
 * November).
 */
export type LivingLogoSeason =
  | "regular"
  | "newyear"
  | "valentine"
  | "patrick"
  | "easter"
  | "memorial"
  | "independence"
  | "labor"
  | "halloween"
  | "thanksgiving";

export type HolidaySeason = Exclude<LivingLogoSeason, "regular">;

type Day = { y: number; m: number; d: number };
type Span = { season: HolidaySeason; start: number; end: number };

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

function spansForYear(year: number): Span[] {
  const easter = easterSunday(year);
  const memorial = lastWeekday(year, 5, 1);
  const labor = nthWeekday(year, 9, 1, 1);
  const thanks = nthWeekday(year, 11, 4, 4);
  return [
    span("newyear", { y: year, m: 12, d: 15 }, { y: year + 1, m: 1, d: 7 }),
    span("valentine", { y: year, m: 2, d: 7 }, { y: year, m: 2, d: 14 }),
    span("patrick", { y: year, m: 3, d: 10 }, { y: year, m: 3, d: 17 }),
    span("easter", shift(easter, -7), shift(easter, 1)),
    span("memorial", shift(memorial, -6), memorial),
    span("independence", { y: year, m: 6, d: 27 }, { y: year, m: 7, d: 4 }),
    span("labor", shift(labor, -6), labor),
    span("halloween", { y: year, m: 10, d: 20 }, { y: year, m: 10, d: 31 }),
    span("thanksgiving", shift(thanks, -6), shift(thanks, 1)),
  ];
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

/** The holiday on this Los Angeles day: the open window, or the next one. */
export function livingLogoSeason(now = new Date()): HolidaySeason {
  const today = keyOf(losAngelesDay(now));
  const year = Math.floor(today / 10000);
  const spans = [year - 1, year, year + 1].flatMap(spansForYear);
  const open = spans.filter((item) => item.start <= today && today <= item.end).sort((a, b) => b.start - a.start)[0];
  if (open) return open.season;
  const upcoming = spans.filter((item) => item.start > today).sort((a, b) => a.start - b.start)[0];
  return upcoming?.season ?? "newyear";
}
