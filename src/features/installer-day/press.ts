import { Prisma } from "@prisma/client";

import { milesBetween } from "@/features/installer-operations/geofence";
import { addressPoint, sitePoint, type SitePoint } from "@/features/installer-operations/site-point";
import { prisma } from "@/lib/db";
import { DAY_ACTIVITIES, addDays, dateInZone, pressProblem, summarizeDay, zonedInstant, type DayActivity, type DayReviewKind } from "./ledger";
import { autoCloseStaleDays } from "./auto-close";
import { DAY_ZONE, dateColumn, forgottenDays, loadDays, workDate, type StoredDay } from "./store";

type Row = Record<string, unknown>;

/** What he is allowed to name in a press: his own projects and the warehouse, taken from his own workspace. */
export type PressPlaces = { orders: Row[]; clients: Row[]; warehouse: string };

export type PressResult = { ok: true } | { ok: false; status: number; code: string; message: string };

export const text = (value: unknown, limit: number) => (typeof value === "string" && value.trim() ? value.trim().slice(0, limit) : null);
export const number = (value: unknown, min: number, max: number) => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= min && parsed <= max ? parsed : null;
};
export const refuse = (status: number, code: string, message: string): PressResult => ({ ok: false, status, code, message });

export function orderLabel(order: Row | undefined, clients: Row[]) {
  if (!order) return null;
  const client = clients.find((item) => String(item.id ?? "") === String(order.clientId ?? ""));
  const name = String(client?.name || "").trim().split(/\s+/)[0] || "Объект";
  return `${name}${order.number ? `, ${order.number}` : ""}`.slice(0, 200);
}

/** The press is never held up by a map: the distance is written only when both places are known quickly. */
async function milesFrom(here: SitePoint, order: Row | undefined, places: PressPlaces) {
  const limit = <T>(work: Promise<T>) => Promise.race([work.catch(() => null), new Promise<null>((done) => setTimeout(() => done(null), 1500))]);
  const points = await Promise.all([
    places.warehouse ? limit(addressPoint(places.warehouse)) : null,
    order ? limit(sitePoint(order, places.clients)) : null,
  ]);
  // Without the warehouse on the map the distance would be a guess, so nothing is written.
  const known = points.filter((item): item is SitePoint => Boolean(item));
  if (!points[0] || !known.length) return null;
  return Math.min(...known.map((item) => milesBetween(here, item)));
}

export const lock = (tx: Prisma.TransactionClient, userId: string) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`installer-day:${userId}`}, 0))`;

export async function pressDay(userId: string, body: Row, places: PressPlaces, now = new Date()): Promise<PressResult> {
  const action = String(body.action ?? "");
  if (!["start", "undo_start", "switch", "mark", "end"].includes(action)) return refuse(400, "invalid_action", "Не понял, что нажато.");
  const activity = DAY_ACTIVITIES.includes(body.activity as DayActivity) ? (body.activity as DayActivity) : null;
  const orderId = text(body.order_id, 120);
  const order = orderId ? places.orders.find((item) => String(item.id ?? "") === orderId) : undefined;
  if (orderId && !order) return refuse(404, "order_not_found", "Этого объекта у тебя нет.");
  const latitude = number(body.latitude, -90, 90), longitude = number(body.longitude, -180, 180);
  const here = latitude != null && longitude != null ? { lat: latitude, lon: longitude } : null;
  const away = here && (action === "start" || action === "end") ? await milesFrom(here, order, places) : null;
  const today = dateInZone(now, DAY_ZONE);
  if (action === "start") {
    await autoCloseStaleDays([userId], now);
    const openBefore = (await loadDays([userId], addDays(today, -14), addDays(today, -1), now)).get(userId)!;
    if (forgottenDays(openBefore, today).length) return refuse(409, "day_still_open", "Вчерашний день ещё не закрыт. Новую смену ночью из старого дня не начинают.");
  }

  return prisma.$transaction(async (tx) => {
    // Two quick taps on one phone, or two phones, are taken one after another.
    await lock(tx, userId);
    const days = (await loadDays([userId], addDays(today, -1), today, now, tx)).get(userId)!;
    const date = workDate(days, now);
    const day: StoredDay | undefined = days.get(date);
    const events = day?.events ?? [];
    const summary = day?.summary ?? summarizeDay(date, [], { now, timeZone: DAY_ZONE });
    const problem = pressProblem(summary, events, { action: action as "start", activity }, now);
    if (problem) return refuse(409, "press_refused", problem);
    if (action === "undo_start") {
      await tx.installerDayEvent.update({ where: { day_event_id: events[0].id }, data: { voided_at: now } });
      return { ok: true } as const;
    }
    await tx.installerDayEvent.create({
      data: {
        user_id: userId,
        work_date: dateColumn(date),
        kind: action,
        activity: action === "start" ? "other" : action === "switch" ? activity : null,
        occurred_at: now,
        legacy_order_id: orderId,
        order_label: orderLabel(order, places.clients),
        latitude, longitude,
        accuracy_meters: number(body.accuracy, 0, 1_000_000),
        away_miles: away == null ? null : Math.min(9999, Math.round(away * 100) / 100),
        trip_miles: number(body.miles, 0, 1000),
        trip_purpose: text(body.purpose, 60),
        note: text(body.note, 300),
        windows_done: number(body.windows, 0, 1000) == null ? null : Math.round(Number(body.windows)),
        meal_free: action === "end" && typeof body.meal_free === "boolean" ? body.meal_free : null,
      },
    });
    return { ok: true } as const;
  });
}

const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** «Исправить время» from the installer, or the owner's own fix. The old time stays in the row, nothing is erased. */
export async function reviewDay(input: {
  userId: string; actorId: string; byOwner: boolean; date: unknown; kind: unknown; at?: unknown; until?: unknown; reason?: unknown;
}, now = new Date()): Promise<PressResult> {
  const date = String(input.date ?? ""), kind = String(input.kind ?? "") as DayReviewKind;
  if (!DATE.test(date) || date > dateInZone(now, DAY_ZONE)) return refuse(400, "invalid_date", "Выбери день.");
  if (!["start", "end", "meal", "confirm", "pay_question"].includes(kind)) return refuse(400, "invalid_kind", "Не понял, что исправить.");
  if (kind === "confirm" && !input.byOwner) return refuse(403, "forbidden", "День подтверждает Зуфар.");
  const reason = text(input.reason, 300);
  const needsTime = kind === "start" || kind === "end" || kind === "meal";
  if (needsTime && !CLOCK.test(String(input.at ?? ""))) return refuse(400, "invalid_time", "Укажи время.");
  if (kind === "meal" && !CLOCK.test(String(input.until ?? ""))) return refuse(400, "invalid_time", "Укажи, когда закончился обед.");
  if (kind !== "confirm" && !reason) return refuse(400, "reason_required", kind === "pay_question" ? "Напиши, что не так." : "Напиши причину.");

  return prisma.$transaction(async (tx) => {
    await lock(tx, input.userId);
    const day = (await loadDays([input.userId], date, date, now, tx)).get(input.userId)!.get(date);
    let at = needsTime ? zonedInstant(date, String(input.at), DAY_ZONE) : null;
    const until = kind === "meal" ? zonedInstant(date, String(input.until), DAY_ZONE) : null;
    const asked = day?.reviews.filter((item) => item.kind === "start" && item.status === "pending").at(-1)?.at;
    const started = kind === "start" ? null : day?.summary.startedAt ?? asked;
    if (needsTime && kind !== "start" && !started) return refuse(409, "day_not_started", "В этот день смена не начиналась.");
    // «Закончил в 00:30» belongs to the next calendar day.
    if (kind === "end" && at && started && at <= started) at = zonedInstant(addDays(date, 1), String(input.at), DAY_ZONE);
    if (kind === "end" && at && started && Date.parse(at) - Date.parse(started) > 18 * 3_600_000) return refuse(400, "invalid_time", "Конец не может быть раньше начала.");
    if (kind === "start" && at && day?.summary.endedAt && at >= day.summary.endedAt) return refuse(400, "invalid_time", "Начало не может быть позже конца.");
    if (kind === "meal" && at && until && until <= at) return refuse(400, "invalid_time", "Обед закончился раньше, чем начался.");
    if (at && Date.parse(at) > now.getTime()) return refuse(400, "invalid_time", "Это время ещё не наступило.");
    if (kind === "confirm" && !day?.summary.startedAt) return refuse(409, "day_not_started", "В этот день смена не начиналась.");
    // A newer request replaces the one that is still waiting; both stay in the history.
    await tx.installerDayReview.updateMany({
      where: { user_id: input.userId, work_date: dateColumn(date), kind, status: "pending" },
      data: { status: "declined", decided_at: now, decided_by: input.actorId },
    });
    await tx.installerDayReview.create({
      data: {
        user_id: input.userId, work_date: dateColumn(date), kind, reason,
        status: input.byOwner ? "approved" : "pending",
        old_at: kind === "start" ? day?.summary.startedAt ?? null : kind === "end" ? day?.summary.endedAt ?? null : null,
        new_at: at, new_until: until,
        created_by: input.actorId,
        decided_by: input.byOwner ? input.actorId : null,
        decided_at: input.byOwner ? now : null,
      },
    });
    return { ok: true } as const;
  });
}
