/**
 * The header logo follows the Los Angeles calendar.
 *
 * A holiday shows only inside its own window. Outside every window the logo
 * stays plain. Add a holiday by appending one row to LIVING_LOGO_HOLIDAYS
 * and a matching mark in living-logo.tsx.
 *
 * New Year keeps the existing snow window: 15 Dec–23 Dec and 27 Dec–7 Jan.
 * Christmas is 24–26 Dec, so the two winter marks do not overlap.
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

export type LogoDay = { y: number; m: number; d: number };
type Span = { season: HolidaySeason; start: number; end: number };

export type LivingLogoHoliday = {
  id: HolidaySeason;
  labelRu: string;
  /** Inclusive Los Angeles windows for the given year. */
  windows: (year: number) => Array<{ from: LogoDay; to: LogoDay }>;
};

const keyOf = (day: LogoDay) => day.y * 10000 + day.m * 100 + day.d;

function shift(day: LogoDay, delta: number): LogoDay {
  const date = new Date(Date.UTC(day.y, day.m - 1, day.d));
  date.setUTCDate(date.getUTCDate() + delta);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
}

function weekday(day: LogoDay) {
  return new Date(Date.UTC(day.y, day.m - 1, day.d)).getUTCDay();
}

/** The nth weekday (0 = Sunday) of a month. */
function nthWeekday(year: number, month: number, weekDay: number, n: number): LogoDay {
  const first = weekday({ y: year, m: month, d: 1 });
  return { y: year, m: month, d: 1 + ((weekDay - first + 7) % 7) + (n - 1) * 7 };
}

function lastWeekday(year: number, month: number, weekDay: number): LogoDay {
  const last = new Date(Date.UTC(year, month, 0));
  const day = last.getUTCDate();
  const found = last.getUTCDay();
  return { y: year, m: month, d: day - ((found - weekDay + 7) % 7) };
}

/** Anonymous Gregorian computus. Easter 2026 is 5 April. */
export function easterSunday(year: number): LogoDay {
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

const day = (y: number, m: number, d: number): LogoDay => ({ y, m, d });

/** Date ranges for the header logo. A new holiday is one more row here. */
export const LIVING_LOGO_HOLIDAYS: LivingLogoHoliday[] = [
  {
    id: "newyear",
    labelRu: "Новый год",
    windows: (year) => [
      { from: day(year, 12, 15), to: day(year, 12, 23) },
      { from: day(year, 12, 27), to: day(year + 1, 1, 7) },
    ],
  },
  {
    id: "christmas",
    labelRu: "Рождество",
    windows: (year) => [{ from: day(year, 12, 24), to: day(year, 12, 26) }],
  },
  {
    id: "valentine",
    labelRu: "День святого Валентина",
    windows: (year) => [{ from: day(year, 2, 7), to: day(year, 2, 14) }],
  },
  {
    id: "navruz",
    labelRu: "Навруз",
    windows: (year) => [{ from: day(year, 3, 19), to: day(year, 3, 22) }],
  },
  {
    id: "easter",
    labelRu: "Пасха",
    windows: (year) => {
      const easter = easterSunday(year);
      return [{ from: shift(easter, -7), to: shift(easter, 1) }];
    },
  },
  {
    id: "memorial",
    labelRu: "День памяти",
    windows: (year) => {
      const memorial = lastWeekday(year, 5, 1);
      return [{ from: shift(memorial, -6), to: memorial }];
    },
  },
  {
    id: "independence",
    labelRu: "4 июля",
    windows: (year) => [{ from: day(year, 6, 27), to: day(year, 7, 4) }],
  },
  {
    id: "halloween",
    labelRu: "Хэллоуин",
    windows: (year) => [{ from: day(year, 10, 20), to: day(year, 10, 31) }],
  },
  {
    id: "thanksgiving",
    labelRu: "День благодарения",
    windows: (year) => {
      const thanks = nthWeekday(year, 11, 4, 4);
      return [{ from: shift(thanks, -6), to: shift(thanks, 1) }];
    },
  },
];

function spansForYear(year: number): Span[] {
  return LIVING_LOGO_HOLIDAYS.flatMap((holiday) =>
    holiday.windows(year).map((range) => ({
      season: holiday.id,
      start: keyOf(range.from),
      end: keyOf(range.to),
    })),
  );
}

export function losAngelesDay(now = new Date()): LogoDay {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).formatToParts(now);
  const num = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return { y: num("year"), m: num("month"), d: num("day") };
}

/** The holiday whose window is open on this Los Angeles day, otherwise plain. */
export function livingLogoSeason(now = new Date()): LivingLogoSeason {
  const today = keyOf(losAngelesDay(now));
  const year = Math.floor(today / 10000);
  const spans = [year - 1, year, year + 1].flatMap(spansForYear);
  const open = spans.filter((item) => item.start <= today && today <= item.end).sort((a, b) => b.start - a.start)[0];
  return open?.season ?? "regular";
}
