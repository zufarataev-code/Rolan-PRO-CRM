import type { InstallerDayEvent, InstallerDayReview, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import {
  addDays, dateInZone, disputedDay, summarizeDay, termsOn, weekHours, weekPay,
  type DayActivity, type DayEvent, type DayEventKind, type DayReview, type DayReviewKind, type DaySummary,
} from "./ledger";

type Client = Prisma.TransactionClient | typeof prisma;

export const DAY_ZONE = "America/Los_Angeles";
/** An open day keeps its own date past midnight, up to this many hours. After that it is a forgotten one. */
const OPEN_DAY_HOURS = 16;

export const PAPERS = [
  { code: "w4", yearly: false }, { code: "de4", yearly: false }, { code: "contract", yearly: false },
  { code: "i9", yearly: false }, { code: "w2", yearly: true },
] as const;
export type PaperCode = (typeof PAPERS)[number]["code"];

/** A calendar date for a DATE column, without any time zone in it. */
export const dateColumn = (date: string) => new Date(`${date}T00:00:00.000Z`);
export const dateText = (value: Date) => value.toISOString().slice(0, 10);

export function eventFromRow(row: InstallerDayEvent): DayEvent {
  return {
    id: row.day_event_id,
    kind: row.kind as DayEventKind,
    at: row.occurred_at.toISOString(),
    activity: (row.activity as DayActivity | null) ?? null,
    orderId: row.legacy_order_id,
    orderLabel: row.order_label,
    note: row.note,
    miles: row.trip_miles == null ? null : Number(row.trip_miles),
    purpose: row.trip_purpose,
    awayMiles: row.away_miles == null ? null : Number(row.away_miles),
    latitude: row.latitude == null ? null : Number(row.latitude),
    longitude: row.longitude == null ? null : Number(row.longitude),
    mealFree: row.meal_free,
    windows: row.windows_done,
  };
}

export function reviewFromRow(row: InstallerDayReview): DayReview {
  return {
    id: row.day_review_id,
    kind: row.kind as DayReviewKind,
    status: row.status as DayReview["status"],
    at: row.new_at?.toISOString() ?? null,
    until: row.new_until?.toISOString() ?? null,
    oldAt: row.old_at?.toISOString() ?? null,
    reason: row.reason,
    byOwner: row.created_by !== row.user_id,
    createdAt: row.created_at.toISOString(),
  };
}

export type StoredDay = { events: DayEvent[]; reviews: DayReview[]; summary: DaySummary; disputed: boolean };

/** Every day of one or several installers between two dates (both included), already counted. */
export async function loadDays(userIds: string[], from: string, to: string, now = new Date(), db: Client = prisma) {
  const where = { user_id: { in: userIds }, work_date: { gte: dateColumn(from), lte: dateColumn(to) } };
  const [events, reviews] = await Promise.all([
    db.installerDayEvent.findMany({ where: { ...where, voided_at: null }, orderBy: [{ occurred_at: "asc" }, { created_at: "asc" }] }),
    db.installerDayReview.findMany({ where, orderBy: { created_at: "asc" } }),
  ]);
  const result = new Map<string, Map<string, StoredDay>>(userIds.map((id) => [id, new Map()]));
  const slot = (userId: string, date: string) => {
    const days = result.get(userId)!;
    if (!days.has(date)) days.set(date, { events: [], reviews: [], summary: null as unknown as DaySummary, disputed: false });
    return days.get(date)!;
  };
  for (const row of events) slot(row.user_id, dateText(row.work_date)).events.push(eventFromRow(row));
  for (const row of reviews) slot(row.user_id, dateText(row.work_date)).reviews.push(reviewFromRow(row));
  for (const days of result.values()) {
    for (const [date, day] of days) {
      day.summary = summarizeDay(date, day.events, { now, reviews: day.reviews, timeZone: DAY_ZONE });
      day.disputed = disputedDay(day.summary);
    }
  }
  return result;
}

/** The date a press belongs to: the open day, when it is still going past midnight, otherwise today. */
export function workDate(days: Map<string, StoredDay>, now: Date) {
  const today = dateInZone(now, DAY_ZONE);
  const before = days.get(addDays(today, -1))?.summary;
  if (!days.get(today)?.events.length && before?.open && before.startedAt
    && now.getTime() - Date.parse(before.startedAt) < OPEN_DAY_HOURS * 3_600_000) return before.date;
  return today;
}

/** Days before `date` that were started and never closed, with nothing sent to the owner about them yet. */
export function forgottenDays(days: Map<string, StoredDay>, date: string) {
  return [...days.entries()]
    .filter(([day, item]) => day < date && item.summary.startedAt && !item.summary.endedAt && !item.reviews.some((review) => review.kind === "end" && review.status === "pending"))
    .map(([day]) => day)
    .sort();
}

export async function loadTerms(userIds: string[], db: Client = prisma) {
  const rows = await db.installerPayTerm.findMany({ where: { user_id: { in: userIds } }, orderBy: { starts_on: "asc" } });
  const result = new Map<string, { hourlyRate: number; weeklyHours: number; startsOn: string }[]>(userIds.map((id) => [id, []]));
  for (const row of rows) {
    result.get(row.user_id)!.push({ hourlyRate: Number(row.hourly_rate), weeklyHours: Number(row.weekly_hours), startsOn: dateText(row.starts_on) });
  }
  return result;
}

export type PaperState = { code: PaperCode; year: number; status: "done" | "missing"; markedOn: string | null };

export async function loadPapers(userIds: string[], now = new Date(), db: Client = prisma) {
  const [rows, contracts] = await Promise.all([
    db.installerPaperMark.findMany({ where: { user_id: { in: userIds } } }),
    db.installerContract.findMany({ where: { user_id: { in: userIds }, signed_at: { not: null }, withdrawn_at: null }, orderBy: { signed_at: "desc" }, select: { user_id: true, signed_at: true } }),
  ]);
  // The W-2 of a year is given out in January of the next one.
  const taxYear = Number(dateInZone(now, DAY_ZONE).slice(0, 4)) - 1;
  return new Map<string, PaperState[]>(userIds.map((id) => [id, PAPERS.map((paper) => {
    const year = paper.yearly ? taxYear : 0;
    const row = rows.find((item) => item.user_id === id && item.paper === paper.code && item.tax_year === year && item.status === "done");
    // A contract signed in the CRM needs no mark by hand.
    const signedAt = paper.code === "contract" ? contracts.find((item) => item.user_id === id)?.signed_at : null;
    const markedAt = row?.marked_at ?? signedAt;
    return { code: paper.code, year, status: markedAt ? "done" : "missing", markedOn: markedAt ? dateInZone(markedAt, DAY_ZONE) : null };
  })]));
}

/** Hours and money of one week. `share` is his part of the piece work, counted by the same code as «Зарплата». */
export function weekMoney(days: DaySummary[], share: number, terms: { hourlyRate: number; weeklyHours: number; startsOn: string }[], week: string, today: string) {
  const hours = weekHours(days);
  const pay = weekPay(hours, share, termsOn(terms, week));
  // While the week is still going the promised hours are not earned yet: he sees what he has worked.
  const running = today <= addDays(week, 6);
  if (pay.hourly && running) {
    const plain = Math.round(hours.regular * pay.hourly.rate * 100) / 100;
    pay.hourly = { ...pay.hourly, paidHours: hours.regular, plain, total: Math.round((plain + pay.hourly.overtime) * 100) / 100 };
  }
  return { hours, pay, running, hourlyPaidOn: addDays(week, 11), piecePaidOn: addDays(week, 18) };
}
