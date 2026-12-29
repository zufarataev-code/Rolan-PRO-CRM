/**
 * The installer's working day, counted from what he pressed (Owner, 2026-12-25: «как Uber такси», «Склад и рабочие
 * часы начались», «Закончил объект — часы закончились»).
 *
 * Presses are kept as an append-only list. Nothing here reads the database or the clock by itself, so the same
 * count serves the installer's screen, the owner's screen, pay and the helper, and is covered by plain tests.
 */

export const DAY_ACTIVITIES = ["film", "other", "drive", "trip", "rest", "meal"] as const;
export type DayActivity = (typeof DAY_ACTIVITIES)[number];
export type DayEventKind = "start" | "switch" | "mark" | "end";

export type DayEvent = {
  id: string;
  kind: DayEventKind;
  at: string;
  activity?: DayActivity | null;
  orderId?: string | null;
  orderLabel?: string | null;
  note?: string | null;
  /** Company errand only. The road from the warehouse to the job is «drive»: its miles are not counted here. */
  miles?: number | null;
  purpose?: string | null;
  awayMiles?: number | null;
  latitude?: number | null;
  longitude?: number | null;
  /** The answer to «В обед ты был свободен?», saved with the end of the day. */
  mealFree?: boolean | null;
  windows?: number | null;
};

export type DayReviewKind = "start" | "end" | "meal" | "confirm" | "pay_question";
export type DayReview = {
  id: string;
  kind: DayReviewKind;
  status: "pending" | "approved" | "declined";
  at?: string | null;
  until?: string | null;
  oldAt?: string | null;
  reason?: string | null;
  byOwner?: boolean;
  createdAt?: string;
};

export type DaySegment = { activity: DayActivity; from: string; to: string; minutes: number; orderId: string | null; orderLabel: string | null };
export type DayWarning = { code: "early_start" | "away_start" | "not_closed" | "auto_closed" | "meal_missing" | "meal_late" | "meal_short" | "meal_on_duty" | "correction_waiting" | "away_end"; text: string };

export type DaySummary = {
  date: string;
  startedAt: string | null;
  endedAt: string | null;
  open: boolean;
  activity: DayActivity | null;
  activitySince: string | null;
  orderId: string | null;
  segments: DaySegment[];
  minutes: Record<DayActivity, number>;
  paidMinutes: number;
  tripMiles: number;
  trips: { at: string; miles: number; purpose: string; note: string }[];
  windows: number;
  mealBy: string | null;
  warnings: DayWarning[];
  confirmed: boolean;
};

export const DAY_RULES = {
  /** California: a 30-minute meal starts before the end of the fifth hour. */
  mealBeforeMinutes: 5 * 60,
  mealMinutes: 30,
  /** A day of six hours or less may go without a meal when both agree, so it is not marked. */
  mealWaiverMinutes: 6 * 60,
  dayStartsAt: "08:00",
  earlyToleranceMinutes: 10,
  awayMiles: 1,
  undoStartMinutes: 10,
  mileRate: 0.75,
} as const;

const MINUTE = 60_000;

/**
 * Owner, 2026-12-28: «он ночью не может нажать… он либо 8 и заканчивается в 6». The day is started inside these hours of
 * Los Angeles; a day that is already going is never cut at the end of them. INSTALLER_DAY_START_HOURS ("0-24") is for the
 * browser check in CI only, which runs at any time of the day.
 */
export function startHours(value = process.env.INSTALLER_DAY_START_HOURS): { from: number; to: number } {
  const [, from, to] = /^(\d{1,2})-(\d{1,2})$/.exec(value ?? "") ?? [];
  const hours = { from: Number(from), to: Number(to) };
  return from && hours.from < hours.to && hours.to <= 24 ? hours : { from: 8, to: 18 };
}
const round2 = (value: number) => Math.round((Number(value) || 0) * 100) / 100;
const time = (value: string | null | undefined) => (value ? Date.parse(value) : Number.NaN);

export function dateInZone(value: Date, timeZone = "America/Los_Angeles") {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(value);
}

export function clockInZone(value: string | Date | null | undefined, timeZone = "America/Los_Angeles") {
  if (!value) return "";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "numeric", minute: "2-digit", hour12: false }).format(new Date(value));
  return parts.replace(/^0(\d)/, "$1");
}

/** A wall-clock time of a local date as an instant; daylight saving is taken from the zone itself. */
export function zonedInstant(date: string, clock: string, timeZone = "America/Los_Angeles") {
  const guess = Date.parse(`${date}T${clock.padStart(5, "0")}:00Z`);
  if (!Number.isFinite(guess)) return null;
  const shown = new Date(guess).toLocaleString("en-US", { timeZone, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });
  const [, month, day, year, hour, minute] = shown.match(/(\d+)\/(\d+)\/(\d+), (\d+):(\d+)/) ?? [];
  const wall = Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour) % 24, Number(minute));
  return new Date(guess + (guess - wall)).toISOString();
}

export function weekStartOf(date: string) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() - ((day.getUTCDay() + 6) % 7));
  return day.toISOString().slice(0, 10);
}

export function addDays(date: string, days: number) {
  const day = new Date(`${date}T12:00:00Z`);
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

function emptyMinutes(): Record<DayActivity, number> {
  return { film: 0, other: 0, drive: 0, trip: 0, rest: 0, meal: 0 };
}

type Piece = { activity: DayActivity; from: number; to: number; orderId: string | null; orderLabel: string | null };

/** An approved meal correction: that time becomes the meal, and a wrongly pressed meal goes back to the work before it. */
function withMeal(pieces: Piece[], from: number, to: number): Piece[] {
  const result: Piece[] = [];
  let before: Piece | null = null;
  for (const piece of pieces) {
    const base: Piece = piece.activity === "meal"
      ? { ...piece, activity: before?.activity ?? "other", orderId: before?.orderId ?? null, orderLabel: before?.orderLabel ?? null }
      : piece;
    if (piece.activity !== "meal") before = piece;
    if (base.from < from) result.push({ ...base, to: Math.min(base.to, from) });
    if (base.to > to) result.push({ ...base, from: Math.max(base.from, to) });
  }
  const start = Math.max(from, pieces[0]?.from ?? from);
  const end = Math.min(to, pieces[pieces.length - 1]?.to ?? to);
  if (end > start) result.push({ activity: "meal", from: start, to: end, orderId: null, orderLabel: null });
  return result.filter((piece) => piece.to > piece.from).sort((a, b) => a.from - b.from);
}

/**
 * The pressed list stays as it is; an approved correction is laid over it, so the old time is never lost.
 * An open day counts up to `now`; a day left open since yesterday counts nothing after the last press.
 */
export function summarizeDay(date: string, source: DayEvent[], options: { now: Date; reviews?: DayReview[]; timeZone?: string }): DaySummary {
  const timeZone = options.timeZone ?? "America/Los_Angeles";
  const reviews = options.reviews ?? [];
  const approved = (kind: DayReviewKind) => reviews.filter((item) => item.kind === kind && item.status === "approved").at(-1);
  const events = [...source].filter((event) => Number.isFinite(time(event.at))).sort((a, b) => time(a.at) - time(b.at));
  const startEvent = events.find((event) => event.kind === "start") ?? null;
  const endEvent = events.filter((event) => event.kind === "end").at(-1) ?? null;
  const fixedStart = approved("start");
  const fixedEnd = approved("end");
  const startAt = time(fixedStart?.at ?? startEvent?.at);
  const pressedEnd = time(fixedEnd?.at ?? endEvent?.at);
  const today = dateInZone(options.now, timeZone) === date;
  const warnings: DayWarning[] = [];
  const minutes = emptyMinutes();
  const summary: DaySummary = {
    date, startedAt: null, endedAt: null, open: false, activity: null, activitySince: null, orderId: null, segments: [], minutes,
    paidMinutes: 0, tripMiles: 0, trips: [], windows: 0, mealBy: null, warnings, confirmed: Boolean(approved("confirm")),
  };
  if (!Number.isFinite(startAt)) return summary;

  const closed = Number.isFinite(pressedEnd);
  const lastPress = events.length ? time(events[events.length - 1].at) : startAt;
  // A shift that runs over midnight is still his open day for sixteen hours from its start.
  const running = !closed && (today || options.now.getTime() - startAt < 16 * 60 * MINUTE);
  const stop = Math.max(startAt, closed ? pressedEnd : running ? options.now.getTime() : lastPress);

  let pieces: Piece[] = [{ activity: "other", from: startAt, to: stop, orderId: startEvent?.orderId ?? null, orderLabel: startEvent?.orderLabel ?? null }];
  for (const event of events) {
    if (event.kind !== "switch" || !event.activity) continue;
    const at = Math.max(startAt, time(event.at));
    if (at >= stop && closed) continue;
    const last = pieces[pieces.length - 1];
    last.to = Math.max(last.from, at);
    pieces.push({ activity: event.activity, from: at, to: stop, orderId: event.orderId ?? null, orderLabel: event.orderLabel ?? null });
  }
  const current = pieces[pieces.length - 1];
  pieces = pieces.filter((piece) => piece.to > piece.from);
  const meal = approved("meal");
  if (meal && Number.isFinite(time(meal.at)) && Number.isFinite(time(meal.until))) pieces = withMeal(pieces, time(meal.at), time(meal.until));

  for (const piece of pieces) minutes[piece.activity] += (piece.to - piece.from) / MINUTE;
  for (const key of DAY_ACTIVITIES) minutes[key] = Math.round(minutes[key]);
  const mealOnDuty = !meal && endEvent?.mealFree === false && minutes.meal > 0;
  summary.paidMinutes = minutes.film + minutes.other + minutes.drive + minutes.trip + minutes.rest + (mealOnDuty ? minutes.meal : 0);
  summary.segments = pieces.map((piece) => ({
    activity: piece.activity, from: new Date(piece.from).toISOString(), to: new Date(piece.to).toISOString(),
    minutes: Math.round((piece.to - piece.from) / MINUTE), orderId: piece.orderId, orderLabel: piece.orderLabel,
  }));
  summary.startedAt = new Date(startAt).toISOString();
  summary.endedAt = closed ? new Date(pressedEnd).toISOString() : null;
  summary.open = running;
  summary.activity = running ? current.activity : null;
  summary.activitySince = running ? new Date(current.from).toISOString() : null;
  summary.orderId = running ? current.orderId : null;
  summary.windows = events.filter((event) => event.kind === "mark").reduce((sum, event) => sum + (Number(event.windows) || 0), 0);
  summary.trips = events.filter((event) => Number(event.miles) > 0).map((event) => ({ at: event.at, miles: Number(event.miles), purpose: event.purpose ?? "", note: event.note ?? "" }));
  summary.tripMiles = round2(summary.trips.reduce((sum, trip) => sum + trip.miles, 0));

  const firstMeal = pieces.find((piece) => piece.activity === "meal");
  const mealLimit = startAt + DAY_RULES.mealBeforeMinutes * MINUTE;
  if (!firstMeal && running) summary.mealBy = new Date(mealLimit).toISOString();
  const shift = (stop - startAt) / MINUTE;
  const clock = (value: number) => clockInZone(new Date(value), timeZone);
  const planned = time(zonedInstant(date, DAY_RULES.dayStartsAt, timeZone));
  if (!fixedStart && planned - startAt > DAY_RULES.earlyToleranceMinutes * MINUTE) warnings.push({ code: "early_start", text: `Начал в ${clock(startAt)}, раньше ${clock(planned)}` });
  if (!fixedStart && Number(startEvent?.awayMiles) > DAY_RULES.awayMiles) warnings.push({ code: "away_start", text: `Начал в ${round1(startEvent!.awayMiles!)} мили от склада и объекта` });
  if (!closed && !running) warnings.push({ code: "not_closed", text: "Не закрыл день" });
  if (closed && endEvent?.note === "auto-close" && !fixedEnd) warnings.push({ code: "auto_closed", text: "День закрыт автоматически — проверьте" });
  if (closed && !fixedEnd && Number(endEvent?.awayMiles) > DAY_RULES.awayMiles) warnings.push({ code: "away_end", text: `Закончил в ${round1(endEvent!.awayMiles!)} мили от объекта` });
  if (closed || running) {
    if (!firstMeal && shift > (running ? DAY_RULES.mealBeforeMinutes : DAY_RULES.mealWaiverMinutes)) warnings.push({ code: "meal_missing", text: "Обеда не было. Проверь доплату за час" });
    if (firstMeal && firstMeal.from > mealLimit) warnings.push({ code: "meal_late", text: `Обед начал в ${clock(firstMeal.from)}. Проверь доплату за час` });
    const finishedMeal = firstMeal && (summary.activity !== "meal" || firstMeal.to < stop);
    if (finishedMeal && minutes.meal < DAY_RULES.mealMinutes) warnings.push({ code: "meal_short", text: `Обед ${minutes.meal} мин вместо 30. Проверь доплату за час` });
    if (mealOnDuty) warnings.push({ code: "meal_on_duty", text: "Работал в обед: время оплачено. Проверь доплату за час" });
  }
  if (reviews.some((item) => item.status === "pending" && item.kind !== "pay_question")) warnings.push({ code: "correction_waiting", text: "Просит исправить время" });
  return summary;
}

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

/** Days the owner has to look at: anything marked and not yet confirmed. The CRM never takes hours off by itself. */
export function disputedDay(day: DaySummary) {
  if (day.warnings.some((item) => item.code === "correction_waiting" || item.code === "auto_closed")) return true;
  if (day.confirmed || day.open) return false;
  return day.warnings.length > 0;
}

export type PressInput = { action: "start" | "undo_start" | "switch" | "mark" | "end"; activity?: DayActivity | null };

/** What may be pressed now. Returns the reason in his words, or null when the press is fine. */
export function pressProblem(day: DaySummary, events: DayEvent[], input: PressInput, now: Date): string | null {
  if (input.action === "start") {
    if (day.open) return "День уже идёт.";
    if (day.endedAt) return "День уже закончен. Если это ошибка, исправь время.";
    const { from, to } = startHours();
    const hour = Number(clockInZone(now).split(":")[0]);
    return hour >= from && hour < to ? null : `Рабочий день начинают с ${from}:00 до ${to}:00.`;
  }
  if (input.action === "undo_start") {
    const only = events.length === 1 && events[0].kind === "start";
    if (!day.open || !only) return "Начало уже нельзя отменить.";
    return now.getTime() - time(events[0].at) > DAY_RULES.undoStartMinutes * MINUTE ? "Отменить можно в первые 10 минут." : null;
  }
  if (!day.open) return "Сначала начни день.";
  if (input.action === "switch" && !DAY_ACTIVITIES.includes(input.activity as DayActivity)) return "Не понял, чем занят.";
  return null;
}

export type PayTerms = { hourlyRate: number; weeklyHours: number; startsOn: string } | null;

export type WeekHours = {
  paid: number; film: number; rest: number; regular: number; overtime: number; double: number; tripMiles: number; meal: number; other: number; road: number;
};

/** Eight hours a day and forty a week at the plain rate; ×1.5 after them, ×2 after twelve, and the seventh day in a row. */
export function weekHours(days: DaySummary[]): WeekHours {
  let regular = 0, overtime = 0, double = 0;
  const worked = days.filter((day) => day.paidMinutes > 0);
  [...worked].sort((a, b) => a.date.localeCompare(b.date)).forEach((day, index) => {
    const hours = day.paidMinutes / 60;
    if (index === 6) { overtime += Math.min(8, hours); double += Math.max(0, hours - 8); return; }
    const plain = Math.min(8, hours);
    const left = Math.max(0, 40 - regular);
    regular += Math.min(plain, left);
    overtime += Math.max(0, plain - left) + Math.max(0, Math.min(hours, 12) - 8);
    double += Math.max(0, hours - 12);
  });
  const sum = (key: DayActivity) => round2(days.reduce((total, day) => total + day.minutes[key], 0) / 60);
  return {
    paid: round2(days.reduce((total, day) => total + day.paidMinutes, 0) / 60), film: sum("film"), rest: sum("rest"), meal: sum("meal"), other: sum("other"),
    road: round2(sum("drive") + sum("trip")), regular: round2(regular), overtime: round2(overtime), double: round2(double), tripMiles: round2(days.reduce((total, day) => total + day.tripMiles, 0)),
  };
}

export type WeekPay = {
  hourly: { rate: number; guaranteeHours: number; paidHours: number; plain: number; overtime: number; total: number } | null;
  piece: { share: number; alreadyByHours: number; rest: number; topUp: number };
  trips: { miles: number; rate: number; total: number };
};

/**
 * What one week brought him: the objects and, apart from them, the extra pay (a bonus, the road, «+ Доплата монтажнику»).
 * Together they are the sum «Зарплата» shows for the same week. Only the objects are compared with his film hours.
 * `waits` is the part of the extra pay whose object is not closed yet: earned, but with no payday to promise.
 */
export function weekEarned(objects: { amount?: number }[], extras: { amount?: number; waits?: boolean }[]) {
  const sum = (items: { amount?: number }[]) => round2(items.reduce((total, item) => total + (item.amount ?? 0), 0));
  const own = { objects: sum(objects), extras: sum(extras), waits: sum(extras.filter((item) => item.waits)) };
  return { ...own, total: round2(own.objects + own.extras) };
}

/**
 * Hours are paid every week and are never less than the promised ones. The piece work is counted beside them:
 * what the film hours already paid is taken from his share, the rest breaks get the average of what is left,
 * and only the extra goes on top. When the share is smaller than the hours, nothing is taken back.
 */
export function weekPay(hours: WeekHours, share: number, terms: PayTerms): WeekPay {
  const trips = { miles: hours.tripMiles, rate: DAY_RULES.mileRate, total: round2(hours.tripMiles * DAY_RULES.mileRate) };
  if (!terms || !(terms.hourlyRate > 0)) return { hourly: null, piece: { share: round2(share), alreadyByHours: 0, rest: 0, topUp: round2(share) }, trips };
  const paidHours = Math.max(hours.regular, terms.weeklyHours);
  const plain = round2(paidHours * terms.hourlyRate);
  const overtime = round2((hours.overtime * 1.5 + hours.double * 2) * terms.hourlyRate);
  const alreadyByHours = round2(hours.film * terms.hourlyRate);
  const extra = share - alreadyByHours;
  const working = hours.paid - hours.rest;
  const rest = extra > 0 && working > 0 ? round2((extra / working) * hours.rest) : 0;
  return {
    hourly: { rate: terms.hourlyRate, guaranteeHours: terms.weeklyHours, paidHours: round2(paidHours), plain, overtime, total: round2(plain + overtime) },
    piece: { share: round2(share), alreadyByHours, rest, topUp: round2(Math.max(0, extra + rest)) },
    trips,
  };
}

/** Terms in force on a date: the last ones that had already started. */
export function termsOn<T extends { startsOn: string }>(terms: T[], date: string): T | null {
  return [...terms].filter((item) => item.startsOn <= date).sort((a, b) => a.startsOn.localeCompare(b.startsOn)).at(-1) ?? null;
}

export type DayRange = "day" | "week" | "month" | "year" | "all";

/**
 * The dates of the CRM's one period filter, `offset` steps away from the period that has today in it. The year that is
 * going on and «Всё» end today: a guarantee of the months ahead is not earned yet.
 */
export function rangeDates(range: DayRange, offset: number, today: string) {
  if (range === "day") { const day = addDays(today, offset); return { from: day, to: day }; }
  if (range === "week") { const monday = addDays(weekStartOf(today), offset * 7); return { from: monday, to: addDays(monday, 6) }; }
  const [year, month] = today.split("-").map(Number);
  if (range === "month") {
    const first = (step: number) => new Date(Date.UTC(year, month - 1 + step, 1)).toISOString().slice(0, 10);
    return { from: first(offset), to: addDays(first(offset + 1), -1) };
  }
  if (range === "year") return { from: `${year + offset}-01-01`, to: offset === 0 ? today : `${year + offset}-12-31` };
  return { from: "2000-01-01", to: today };
}

/** Hours of a week by object. Work without a chosen object (warehouse, the way) is one row with no name; a meal is not work. */
export function objectHours(days: Pick<DaySummary, "segments">[]) {
  const result = new Map<string, { orderId: string | null; label: string; minutes: number; film: number; drive: number }>();
  for (const piece of days.flatMap((day) => day.segments)) {
    if (piece.activity === "meal" || piece.minutes <= 0) continue;
    const key = piece.orderId || piece.orderLabel || "";
    const row = result.get(key) ?? { orderId: piece.orderId, label: piece.orderLabel ?? "", minutes: 0, film: 0, drive: 0 };
    row.minutes += piece.minutes;
    if (piece.activity === "film") row.film += piece.minutes;
    if (piece.activity === "drive" || piece.activity === "trip") row.drive += piece.minutes;
    result.set(key, row);
  }
  return [...result.values()].sort((a, b) => Number(!a.label) - Number(!b.label) || b.minutes - a.minutes);
}
