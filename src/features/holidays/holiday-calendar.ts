/**
 * Holiday decor for what the client sees (the proposal page, its PDF, the proposal email and the
 * new-lead auto-reply). Owner, 2026-12-08: «в зависимости от праздника должны менять иконки» — the
 * icon changes by itself with the calendar; right now (the run-up to New Year) it is a red Santa hat.
 *
 * Pure: no database, no clock. The owner's switch lives in the working CRM settings
 * (`settings.holidayDecor`, Настройки → «Праздничное оформление»).
 */

export type HolidayKey = "new_year" | "valentines" | "independence_day" | "halloween" | "thanksgiving";
export type HolidayIcon = "santa_hat" | "heart" | "firework" | "pumpkin" | "autumn_leaf";

export type HolidayDecor = {
  key: HolidayKey;
  icon: HolidayIcon;
  emoji: string;
  greetingEn: string;
  greetingRu: string;
};

export type HolidayDecorSettings = {
  enabled: boolean;
  /** Holidays the owner switched off one by one. */
  disabled: HolidayKey[];
};

export const HOLIDAY_TIME_ZONE = "America/Los_Angeles";

type Day = { year: number; month: number; day: number };

type HolidayRule = {
  key: HolidayKey;
  labelRu: string;
  icon: HolidayIcon;
  emoji: string;
  /** First and last day (inclusive) the decor shows, for the given year. */
  window: (year: number) => { from: Day; to: Day } | Array<{ from: Day; to: Day }>;
  greeting: (today: Day) => { en: string; ru: string };
};

function fourthThursdayOfNovember(year: number) {
  const firstWeekday = new Date(Date.UTC(year, 10, 1)).getUTCDay(); // 0 = Sunday
  const firstThursday = 1 + ((4 - firstWeekday + 7) % 7);
  return firstThursday + 21;
}

export const HOLIDAYS: HolidayRule[] = [
  {
    key: "new_year",
    labelRu: "Новый год и Рождество",
    icon: "santa_hat",
    emoji: "🎄",
    // From December 1 through Orthodox Christmas (January 7): two pieces of one season.
    window: (year) => [
      { from: { year, month: 12, day: 1 }, to: { year, month: 12, day: 31 } },
      { from: { year, month: 1, day: 1 }, to: { year, month: 1, day: 7 } },
    ],
    greeting: (today) =>
      today.month === 12
        ? { en: "Happy Holidays!", ru: "С наступающим Новым годом!" }
        : { en: "Happy New Year!", ru: "С Новым годом!" },
  },
  {
    key: "valentines",
    labelRu: "День святого Валентина",
    icon: "heart",
    emoji: "💝",
    window: (year) => ({ from: { year, month: 2, day: 7 }, to: { year, month: 2, day: 14 } }),
    greeting: () => ({ en: "Happy Valentine's Day!", ru: "С Днём святого Валентина!" }),
  },
  {
    key: "independence_day",
    labelRu: "4 июля",
    icon: "firework",
    emoji: "🎆",
    window: (year) => ({ from: { year, month: 6, day: 28 }, to: { year, month: 7, day: 4 } }),
    greeting: () => ({ en: "Happy 4th of July!", ru: "С Днём независимости!" }),
  },
  {
    key: "halloween",
    labelRu: "Хэллоуин",
    icon: "pumpkin",
    emoji: "🎃",
    window: (year) => ({ from: { year, month: 10, day: 24 }, to: { year, month: 10, day: 31 } }),
    greeting: () => ({ en: "Happy Halloween!", ru: "Счастливого Хэллоуина!" }),
  },
  {
    key: "thanksgiving",
    labelRu: "День благодарения",
    icon: "autumn_leaf",
    emoji: "🍂",
    // The week before the fourth Thursday of November, through that Friday.
    window: (year) => {
      const thursday = fourthThursdayOfNovember(year);
      return { from: { year, month: 11, day: thursday - 6 }, to: { year, month: 11, day: thursday + 1 } };
    },
    greeting: () => ({ en: "Happy Thanksgiving!", ru: "С Днём благодарения!" }),
  },
];

export const HOLIDAY_KEYS = HOLIDAYS.map((rule) => rule.key);

/** The calendar day in the company's time zone (a lead at 11 pm in LA is still that day). */
export function localDay(now: Date, timeZone = HOLIDAY_TIME_ZONE): Day {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(now);
  const pick = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return { year: pick("year"), month: pick("month"), day: pick("day") };
}

const ordinal = (day: Day) => day.year * 10000 + day.month * 100 + day.day;

export function normalizeHolidayDecorSettings(raw: unknown): HolidayDecorSettings {
  const value = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const disabled = Array.isArray(value.disabled)
    ? value.disabled.filter((key): key is HolidayKey => typeof key === "string" && (HOLIDAY_KEYS as string[]).includes(key))
    : [];
  // On unless the owner switched it off.
  return { enabled: value.enabled !== false, disabled };
}

/** The holiday whose decor shows today, or null. */
export function activeHoliday(now: Date, settings: HolidayDecorSettings = { enabled: true, disabled: [] }, timeZone = HOLIDAY_TIME_ZONE): HolidayDecor | null {
  if (!settings.enabled) return null;
  const today = localDay(now, timeZone);
  const todayOrdinal = ordinal(today);
  for (const rule of HOLIDAYS) {
    if (settings.disabled.includes(rule.key)) continue;
    const windows = [rule.window(today.year)].flat();
    if (windows.some((range) => ordinal(range.from) <= todayOrdinal && todayOrdinal <= ordinal(range.to))) {
      const greeting = rule.greeting(today);
      return { key: rule.key, icon: rule.icon, emoji: rule.emoji, greetingEn: greeting.en, greetingRu: greeting.ru };
    }
  }
  return null;
}

/** One closing line for a message to the client, e.g. «🎄 Happy Holidays from Rolan PRO!». */
export function holidayGreetingLine(holiday: HolidayDecor | null, language: "en" | "ru" = "en") {
  if (!holiday) return "";
  const greeting = language === "ru" ? holiday.greetingRu : holiday.greetingEn;
  const signed = language === "ru" ? `${greeting} Ваша команда Rolan PRO` : `${greeting.replace(/!$/, "")} from Rolan PRO!`;
  return `${holiday.emoji} ${signed}`;
}
