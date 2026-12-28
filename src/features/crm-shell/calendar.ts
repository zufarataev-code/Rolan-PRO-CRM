/**
 * Day arithmetic of the calendar screen. Days are plain "YYYY-MM-DD" keys of
 * the viewer's own calendar, so nothing here depends on a time zone.
 */

export type CalendarMode = "day" | "week" | "month";

const pad = (value: number) => String(value).padStart(2, "0");
const parse = (key: string) => {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(Date.UTC(year, (month || 1) - 1, day || 1));
};
const format = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

export function todayKey(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(key: string, days: number) {
  const date = parse(key);
  date.setUTCDate(date.getUTCDate() + days);
  return format(date);
}

/** Monday of the week the day is in — the working calendar's week also starts on Monday. */
export function weekStart(key: string) {
  return addDays(key, -((parse(key).getUTCDay() + 6) % 7));
}

/** The days on the screen: one day, one week, or the whole weeks that cover the month. */
export function calendarDays(anchor: string, mode: CalendarMode) {
  if (mode === "day") return [anchor];
  if (mode === "week") {
    const start = weekStart(anchor);
    return Array.from({ length: 7 }, (_, index) => addDays(start, index));
  }
  const first = `${anchor.slice(0, 8)}01`;
  const date = parse(first);
  const last = format(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)));
  const start = weekStart(first);
  const days: string[] = [];
  for (let day = start; day <= last || days.length % 7 !== 0; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The anchor after «назад» / «вперёд». */
export function shiftAnchor(anchor: string, mode: CalendarMode, direction: 1 | -1) {
  if (mode === "day") return addDays(anchor, direction);
  if (mode === "week") return addDays(anchor, 7 * direction);
  const date = parse(`${anchor.slice(0, 8)}01`);
  return format(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + direction, 1)));
}

export function rangeLabel(days: string[], anchor: string, mode: CalendarMode) {
  if (mode === "day") return parse(anchor).toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (mode === "month") return parse(anchor).toLocaleDateString("ru-RU", { month: "long", year: "numeric", timeZone: "UTC" });
  const first = parse(days[0]);
  const last = parse(days[days.length - 1]);
  const sameMonth = first.getUTCMonth() === last.getUTCMonth();
  const from = first.toLocaleDateString("ru-RU", sameMonth ? { day: "numeric", timeZone: "UTC" } : { day: "numeric", month: "short", timeZone: "UTC" });
  return `${from} – ${last.toLocaleDateString("ru-RU", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;
}

export function dayParts(key: string) {
  const date = parse(key);
  return {
    weekday: date.toLocaleDateString("ru-RU", { weekday: "short", timeZone: "UTC" }),
    day: date.getUTCDate(),
    long: date.toLocaleDateString("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }),
  };
}

import { EVENT_KIND_COLORS, WORK_CHIP_COLORS, serviceColor } from "@/features/legacy-crm/service-colors";

/**
 * One colour per kind of calendar event (Owner, 2026-12-17: «у каждого своё — консультации, замеры,
 * монтажи, рекламации»). The working CRM's calendarEventPalette uses the same colours, so a measure is
 * the same amber on the map, in the old calendar and here; монтаж and рекламация match the funnel.
 * Service and direction colours live in `service-colors.ts`.
 */
export const CALENDAR_KIND_COLORS = EVENT_KIND_COLORS;

export type CalendarKind = keyof typeof CALENDAR_KIND_COLORS;

export const CALENDAR_KINDS = [
  { id: "all", title: "Все", color: "#8FD0B4" },
  { id: "consultation", title: "Консультации", color: CALENDAR_KIND_COLORS.consultation },
  { id: "measure", title: "Замеры", color: CALENDAR_KIND_COLORS.measure },
  { id: "install", title: "Монтажи", color: CALENDAR_KIND_COLORS.install },
  { id: "complaint", title: "Рекламации", color: CALENDAR_KIND_COLORS.complaint },
] as const;

/** The colour of an event: its kind's colour, whatever an older record carried. */
export function calendarKindColor(kind: string, fallback = "#64748b") {
  return (CALENDAR_KIND_COLORS as Record<string, string>)[kind] ?? fallback;
}

/** Default colours for one service card. Settings may replace any of them. */
export const CALENDAR_WORK_COLORS = WORK_CHIP_COLORS;

export const CALENDAR_WORK_LEGEND = [
  { id: "electric", title: "Электрика", color: CALENDAR_WORK_COLORS.electric },
  { id: "finish", title: "Стройка", color: CALENDAR_WORK_COLORS.finish },
  { id: "film", title: "Плёнка", color: CALENDAR_WORK_COLORS.film },
] as const;

/** Installer calendar filters. A job with several work types counts in each chip. */
export const INSTALLER_WORK_CHIPS = [
  { id: "all", title: "Все", color: "#8FD0B4" },
  { id: "silicone", title: "Силикон", color: CALENDAR_WORK_COLORS.silicone },
  { id: "electric", title: "Электромонтаж", color: CALENDAR_WORK_COLORS.electric },
  { id: "film", title: "Плёнка", color: CALENDAR_WORK_COLORS.film },
] as const;

export function installerCalendarEvents<T extends { kind: string; mine?: boolean }>(events: T[]) {
  return events.filter((event) => event.kind === "install" && event.mine !== false);
}

export const INSTALLER_WORK_LABELS: Record<string, string> = {
  silicone: "Силикон",
  electric: "Электромонтаж",
  film: "Плёнка",
};

export function installerEventWorkKinds(event: { workKind?: string; workKinds?: string[] }) {
  const kinds = [...(event.workKinds || []), event.workKind || ""].filter((kind) => kind === "film" || kind === "silicone" || kind === "electric");
  return [...new Set(kinds)];
}

export function installerJobWorkCounts(events: Array<{ id: string; kind: string; projectId?: string; workKind?: string; workKinds?: string[] }>) {
  const jobs = new Map<string, Set<string>>();
  for (const event of events) {
    if (event.kind !== "install") continue;
    const key = event.projectId || event.id;
    const kinds = jobs.get(key) ?? new Set<string>();
    for (const kind of installerEventWorkKinds(event)) kinds.add(kind);
    jobs.set(key, kinds);
  }
  const count = (id: string) => (id === "all" ? jobs.size : [...jobs.values()].filter((kinds) => kinds.has(id)).length);
  return { all: count("all"), silicone: count("silicone"), electric: count("electric"), film: count("film") };
}

/** A service card uses its service colour. Other events keep the kind colour. */
export function calendarEventColor(event: {
  kind: string;
  color?: string;
  workKind?: string;
  service?: string;
  offeringId?: string;
  direction?: string;
  marks?: Array<{ color: string }>;
}) {
  if (event.marks?.[0]?.color) return event.marks[0].color;
  if (event.kind === "install") {
    if (event.service || event.offeringId || event.direction) {
      return serviceColor({
        offeringId: event.offeringId,
        name: event.service,
        direction: event.direction,
        workKind: event.workKind,
        kind: "install",
      }).color;
    }
    if (event.color) return event.color;
  }
  return calendarKindColor(event.kind, event.color);
}

/**
 * The cards of one day. Owner, 2026-12-23: a visit is a large card; only when one project has several
 * services on the same day do they stay compact, together inside that project. A group stands where the
 * project's first visit is, and events without a project are never joined.
 */
export function groupCalendarDay<T extends { projectId: string }>(events: T[]): T[][] {
  const groups: T[][] = [];
  const byProject = new Map<string, T[]>();
  for (const event of events) {
    const known = event.projectId ? byProject.get(event.projectId) : undefined;
    if (known) {
      known.push(event);
      continue;
    }
    const group = [event];
    groups.push(group);
    if (event.projectId) byProject.set(event.projectId, group);
  }
  return groups;
}

/** «2 услуги», «5 услуг» — the count on a project's group. */
export function serviceCountLabel(count: number) {
  const rule = new Intl.PluralRules("ru").select(count);
  return `${count} ${rule === "one" ? "услуга" : rule === "few" ? "услуги" : "услуг"}`;
}

const RU_VOWELS = "аеёиоуыэюяАЕЁИОУЫЭЮЯ";
const RU_LETTER = /[а-яёА-ЯЁ]/;
const RU_STICKY = "ьъйЬЪЙ";

/**
 * Soft hyphens at Russian syllable breaks (V-CV, VC-CV, after ь/ъ/й), so a long word such as «Консультация»
 * wraps in a narrow phone week card as «Консуль-тация» instead of being cut. Each side keeps two letters and
 * a vowel; other words (names in Latin letters) are left as they are.
 */
export function softHyphens(text: string) {
  return text.replace(/[а-яёА-ЯЁ]{7,}/g, (word) => {
    const isVowel = (ch: string | undefined) => !!ch && RU_VOWELS.includes(ch);
    const isConsonant = (ch: string | undefined) => !!ch && RU_LETTER.test(ch) && !RU_VOWELS.includes(ch) && !RU_STICKY.includes(ch);
    let out = "";
    for (let i = 0; i < word.length; i += 1) {
      const left = word.slice(0, i);
      const right = word.slice(i);
      const allowed =
        i >= 2 && right.length >= 2 && [...left].some(isVowel) && [...right].some(isVowel) && isConsonant(word[i]) && (
          (isVowel(word[i - 1]) && isVowel(word[i + 1])) ||
          (isConsonant(word[i - 1]) && isVowel(word[i - 2]) && isVowel(word[i + 1])) ||
          (RU_STICKY.includes(word[i - 1]) && isVowel(word[i + 1]))
        );
      out += (allowed ? "\u00ad" : "") + word[i];
    }
    return out;
  });
}

const DARK_INK = "#0b1f1c";
const LIGHT_INK = "#ffffff";
const CARD_MIN_CONTRAST = 5;

function hexRgb(color: string): [number, number, number] | null {
  const hex = color.trim().replace(/^#/, "");
  const full = /^[0-9a-f]{3}$/i.test(hex) ? hex.replace(/./g, "$&$&") : hex;
  if (!/^[0-9a-f]{6}$/i.test(full)) return null;
  return [0, 2, 4].map((at) => parseInt(full.slice(at, at + 2), 16)) as [number, number, number];
}

function luminance([r, g, b]: [number, number, number]) {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG contrast between two #rrggbb colours (1 to 21). */
export function contrastRatio(a: string, b: string) {
  const la = luminance(hexRgb(a) ?? [0, 0, 0]);
  const lb = luminance(hexRgb(b) ?? [0, 0, 0]);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const toHex = (rgb: number[]) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/**
 * A card filled with its kind's colour (Owner, 2026-12-26: «фон должен быть полностью цветным»). The letters
 * take whichever ink reads better on that colour. The letters are small, so the bar is 5:1 (above the usual
 * 4.5:1). When neither ink reaches it (a mid purple, say), the fill
 * moves a little toward white under dark letters until it does, so no card is ever dark on dark.
 */
export function solidCardColors(color: string, fallback = "#64748b") {
  const base = hexRgb(color) ?? hexRgb(fallback)!;
  const bg = toHex(base);
  const dark = contrastRatio(bg, DARK_INK);
  const light = contrastRatio(bg, LIGHT_INK);
  // The phone-week card lightens toward its top edge. White letters must still
  // read on that lighter stop; otherwise the card takes dark letters.
  const top = toHex(base.map((v) => v + (255 - v) * 0.38));
  if (light >= CARD_MIN_CONTRAST && contrastRatio(top, LIGHT_INK) >= CARD_MIN_CONTRAST && light >= dark) {
    return { bg, ink: LIGHT_INK };
  }
  if (dark >= CARD_MIN_CONTRAST) return { bg, ink: DARK_INK };
  for (let step = 1; step <= 20; step += 1) {
    const mixed = toHex(base.map((v) => v + (255 - v) * step * 0.05));
    if (contrastRatio(mixed, DARK_INK) >= CARD_MIN_CONTRAST) return { bg: mixed, ink: DARK_INK };
  }
  return { bg: "#ffffff", ink: DARK_INK };
}
