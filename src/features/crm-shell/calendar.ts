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

/**
 * One colour per kind of calendar event (Owner, 2026-12-17: «у каждого своё — консультации, замеры,
 * монтажи, рекламации»). The working CRM's calendarEventPalette uses the same colours, so a measure is
 * the same amber on the map, in the old calendar and here; монтаж and рекламация match the funnel.
 */
export const CALENDAR_KIND_COLORS = {
  consultation: "#3b82f6",
  measure: "#f5b82e",
  install: "#22c55e",
  complaint: "#ef4444",
} as const;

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
export const CALENDAR_WORK_COLORS = {
  film: "#22c55e",
  electric: "#38bdf8",
  finish: "#c084fc",
  silicone: "#94a3b8",
  other: "#f59e0b",
} as const;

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

/** A service card uses its work colour. Other events keep the kind colour. */
export function calendarEventColor(event: { kind: string; color?: string; workKind?: string }) {
  if (event.kind === "install" && event.color) return event.color;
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

/** Minutes from midnight of an event's «HH:MM», or null when the event has no time. */
export function eventMinutes(time: string | null | undefined) {
  const match = /^(\d{1,2}):(\d{2})/.exec(time ?? "");
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return minutes >= 0 && minutes < 24 * 60 ? minutes : null;
}

/** How long a block stands on the phone week grid: visits have no end time, so each takes an hour. */
export const WEEK_GRID_BLOCK_MINUTES = 60;

/**
 * The hours the phone week grid shows (Owner, 2026-12-26: the week must look like a week, as the week view
 * of a phone's calendar). Always 8 to 18; an earlier or later visit widens it, so no visit falls off.
 */
export function weekGridHours(starts: Array<number | null>) {
  const times = starts.filter((value): value is number => value !== null);
  const first = times.length ? Math.floor(Math.min(...times) / 60) : 8;
  const last = times.length ? Math.ceil((Math.max(...times) + WEEK_GRID_BLOCK_MINUTES) / 60) : 18;
  return { start: Math.max(0, Math.min(8, first)), end: Math.min(24, Math.max(18, last)) };
}

/**
 * Visits of one day that overlap in time stand side by side, as on a phone's calendar: each gets a lane,
 * and every visit of the same overlapping run knows how many lanes the run has.
 */
export function weekGridLanes<T>(items: Array<{ item: T; start: number }>, length = WEEK_GRID_BLOCK_MINUTES) {
  const sorted = [...items].sort((a, b) => a.start - b.start);
  const placed: Array<{ item: T; start: number; lane: number; lanes: number }> = [];
  let run: typeof placed = [];
  let runEnd = -1;
  const close = () => {
    const lanes = run.reduce((max, block) => Math.max(max, block.lane + 1), 1);
    for (const block of run) block.lanes = lanes;
    run = [];
  };
  for (const { item, start } of sorted) {
    if (run.length && start >= runEnd) close();
    const busy = new Set(run.filter((block) => block.start + length > start).map((block) => block.lane));
    let lane = 0;
    while (busy.has(lane)) lane += 1;
    const block = { item, start, lane, lanes: 1 };
    run.push(block);
    placed.push(block);
    runEnd = Math.max(runEnd, start + length);
  }
  if (run.length) close();
  return placed;
}

/** What fits on a narrow block: the whole name alone in its lane, the initials beside another visit. */
export function weekBlockLabel(name: string, lanes: number) {
  const clean = name.trim();
  if (lanes <= 1) return clean;
  const words = clean.split(/\s+/).filter(Boolean);
  return words.length > 1 ? `${words[0][0] ?? ""}${words[1][0] ?? ""}`.toUpperCase() : clean.slice(0, 2);
}
