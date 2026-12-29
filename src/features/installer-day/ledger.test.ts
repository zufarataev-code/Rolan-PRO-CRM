import assert from "node:assert/strict";
import test from "node:test";

import { clockInZone, disputedDay, pressProblem, summarizeDay, termsOn, weekEarned, weekHours, weekPay, weekStartOf, zonedInstant, type DayEvent, type DaySummary, rangeDates } from "./ledger";

const D = "2027-01-07";
const at = (clock: string, date = D) => zonedInstant(date, clock)!;
let id = 0;
const press = (clock: string, event: Partial<DayEvent>): DayEvent => ({ id: String(++id), kind: "switch", at: at(clock), ...event } as DayEvent);
const usual = () => [
  press("8:00", { kind: "start", awayMiles: 0.1 }),
  press("8:30", { activity: "drive" }),
  press("9:00", { activity: "film", orderId: "o1", orderLabel: "Эрик" }),
  press("10:30", { activity: "rest" }),
  press("10:40", { activity: "film", orderId: "o1" }),
  press("12:00", { activity: "meal" }),
  press("13:00", { activity: "film", orderId: "o1" }),
  press("16:40", { activity: "other" }),
  press("17:00", { kind: "end", mealFree: true, awayMiles: 0.2 }),
];
const evening = new Date(at("20:00"));

test("a usual day: hours start at the warehouse, the meal is not paid, nothing to check", () => {
  const day = summarizeDay(D, usual(), { now: evening });
  assert.equal(day.paidMinutes, 8 * 60);
  assert.deepEqual(day.minutes, { film: 390, other: 50, drive: 30, trip: 0, rest: 10, meal: 60 });
  assert.deepEqual(day.warnings, []);
  assert.equal(day.open, false);
  assert.equal(disputedDay(day), false);
});

test("a running day counts up to now and says what he is doing and when to eat", () => {
  const day = summarizeDay(D, usual().slice(0, 3), { now: new Date(at("11:12")) });
  assert.equal(day.open, true);
  assert.equal(day.activity, "film");
  assert.equal(day.orderId, "o1");
  assert.equal(day.paidMinutes, 192);
  assert.equal(clockInZone(day.mealBy), "13:00");
});

test("an early press far from the warehouse is counted as is and only shown to the owner", () => {
  const events = usual();
  events[0] = press("7:38", { kind: "start", awayMiles: 4 });
  const day = summarizeDay(D, events, { now: evening });
  assert.equal(day.paidMinutes, 8 * 60 + 22);
  assert.deepEqual(day.warnings.map((item) => item.code), ["early_start", "away_start"]);
  assert.equal(disputedDay(day), true);
  const confirmed = summarizeDay(D, events, { now: evening, reviews: [{ id: "r", kind: "confirm", status: "approved" }] });
  assert.equal(confirmed.paidMinutes, day.paidMinutes);
  assert.equal(disputedDay(confirmed), false);
});

test("an automatic close at the last press keeps the hours the forgotten day already counted", () => {
  const events = usual().slice(0, -1);
  const nextDay = new Date(at("9:00", "2027-01-08"));
  const open = summarizeDay(D, events, { now: nextDay });
  const closed = summarizeDay(D, [...events, press("16:40", { kind: "end", note: "auto-close" })], { now: nextDay });
  assert.equal(closed.paidMinutes, open.paidMinutes);
  assert.equal(closed.endedAt, at("16:40"));
  assert.ok(closed.warnings.some((item) => item.code === "auto_closed"));
  assert.equal(disputedDay(closed), true);
});

test("a forgotten close: the day counts to the last press until the correction is approved", () => {
  const events = usual().slice(0, -1);
  const nextDay = new Date(at("9:00", "2027-01-08"));
  const open = summarizeDay(D, events, { now: nextDay });
  assert.equal(open.open, false);
  assert.equal(open.endedAt, null);
  assert.ok(open.warnings.some((item) => item.code === "not_closed"));
  const asked = summarizeDay(D, events, { now: nextDay, reviews: [{ id: "r", kind: "end", status: "pending", at: at("17:00") }] });
  assert.equal(asked.paidMinutes, open.paidMinutes);
  assert.equal(disputedDay(asked), true);
  const fixed = summarizeDay(D, events, { now: nextDay, reviews: [{ id: "r", kind: "end", status: "approved", at: at("17:00") }] });
  assert.equal(fixed.paidMinutes, 8 * 60);
  assert.equal(disputedDay(fixed), false);
});

test("meals: missing, late, short and worked through are marked, worked through is paid", () => {
  const codes = (events: DayEvent[]) => summarizeDay(D, events, { now: evening }).warnings.map((item) => item.code);
  const start = press("8:00", { kind: "start" });
  const end = press("17:00", { kind: "end" });
  assert.deepEqual(codes([start, end]), ["meal_missing"]);
  assert.deepEqual(codes([start, press("14:00", { kind: "end" })]), []);
  assert.deepEqual(codes([start, press("13:20", { activity: "meal" }), press("14:00", { activity: "film" }), end]), ["meal_late"]);
  assert.deepEqual(codes([start, press("12:00", { activity: "meal" }), press("12:20", { activity: "film" }), end]), ["meal_short"]);
  const worked = summarizeDay(D, [start, press("12:00", { activity: "meal" }), press("13:00", { activity: "film" }), press("17:00", { kind: "end", mealFree: false })], { now: evening });
  assert.equal(worked.paidMinutes, 9 * 60);
  assert.deepEqual(worked.warnings.map((item) => item.code), ["meal_on_duty"]);
});

test("an approved meal correction puts the meal where it was", () => {
  const day = summarizeDay(D, [press("8:00", { kind: "start" }), press("9:00", { activity: "film", orderId: "o1" }), press("17:00", { kind: "end" })], {
    now: evening, reviews: [{ id: "r", kind: "meal", status: "approved", at: at("12:00"), until: at("13:00") }],
  });
  assert.equal(day.minutes.meal, 60);
  assert.equal(day.paidMinutes, 8 * 60);
  assert.deepEqual(day.warnings, []);
});

test("what may be pressed", () => {
  const now = new Date(at("8:05"));
  const none = summarizeDay(D, [], { now });
  assert.equal(pressProblem(none, [], { action: "start" }, now), null);
  assert.match(pressProblem(none, [], { action: "end" }, now)!, /начни день/);
  const started = [press("8:00", { kind: "start" })];
  const day = summarizeDay(D, started, { now });
  assert.match(pressProblem(day, started, { action: "start" }, now)!, /уже идёт/);
  assert.equal(pressProblem(day, started, { action: "undo_start" }, now), null);
  assert.ok(pressProblem(day, started, { action: "undo_start" }, new Date(at("8:30"))));
  assert.ok(pressProblem(day, [...started, press("8:03", { activity: "drive" })], { action: "undo_start" }, now));
  assert.ok(pressProblem(day, started, { action: "switch", activity: "sleep" as never }, now));
});

const plain = (date: string, hours: number, film = 0, rest = 0, tripMiles = 0) => ({
  date, paidMinutes: hours * 60, tripMiles, minutes: { film: film * 60, rest: rest * 60, other: (hours - film - rest) * 60, drive: 0, trip: 0, meal: 0 },
}) as unknown as DaySummary;

test("overtime after eight a day, forty a week, twelve a day and on the seventh day", () => {
  assert.deepEqual((({ regular, overtime, double }) => ({ regular, overtime, double }))(weekHours([plain("2027-01-04", 13)])), { regular: 8, overtime: 4, double: 1 });
  const six = Array.from({ length: 6 }, (_, index) => plain(`2027-01-0${index + 4}`, 8));
  assert.equal(weekHours(six).overtime, 8);
  assert.equal(weekHours([...six, plain("2027-01-10", 9)]).double, 1);
});

test("the week from the agreed pay screen: $880.00 by hours, $429.91 on top, $30.00 for the errand", () => {
  const third = 1 / 3;
  const days = [plain("2027-01-04", 8, 6, third), plain("2027-01-05", 8, 6, third), plain("2027-01-06", 8, 0, third, 40), plain("2027-01-07", 8, 6, third), plain("2027-01-08", 8, 6, third)];
  const pay = weekPay(weekHours(days), 940, { hourlyRate: 22, weeklyHours: 40, startsOn: "2027-01-01" });
  assert.equal(pay.hourly!.total, 880);
  assert.equal(pay.piece.alreadyByHours, 528);
  assert.ok(Math.abs(pay.piece.rest - 17.91) < 0.05);
  assert.ok(Math.abs(pay.piece.topUp - 429.91) < 0.05);
  assert.deepEqual(pay.trips, { miles: 40, rate: 0.75, total: 30 });
});

test("a short week still pays the promised forty hours and a small share takes nothing back", () => {
  const pay = weekPay(weekHours([plain("2027-01-04", 8, 8)]), 50, { hourlyRate: 20, weeklyHours: 40, startsOn: "2027-01-01" });
  assert.equal(pay.hourly!.total, 800);
  assert.equal(pay.piece.topUp, 0);
  const before = weekPay(weekHours([]), 300, null);
  assert.equal(before.hourly, null);
  assert.equal(before.piece.topUp, 300);
});

test("the owner's screen adds the extra pay, so the week is the same sum as in «Зарплата»", () => {
  assert.deepEqual(weekEarned([{ amount: 1431.39 }], [{ amount: 300 }, { amount: 116.86, waits: true }]), { objects: 1431.39, extras: 416.86, waits: 116.86, total: 1848.25 });
  assert.deepEqual(weekEarned([], [{ amount: 1150 }]), { objects: 0, extras: 1150, waits: 0, total: 1150 });
  assert.deepEqual(weekEarned([{}], []), { objects: 0, extras: 0, waits: 0, total: 0 });
});

test("terms and weeks", () => {
  const terms = [{ startsOn: "2027-01-01", rate: 1 }, { startsOn: "2027-03-01", rate: 2 }];
  assert.equal(termsOn(terms, "2026-12-31"), null);
  assert.equal(termsOn(terms, "2027-02-10")!.rate, 1);
  assert.equal(termsOn(terms, "2027-03-01")!.rate, 2);
  assert.equal(weekStartOf("2027-01-10"), "2027-01-04");
  assert.equal(zonedInstant("2027-07-01", "8:00"), "2027-07-01T15:00:00.000Z");
});

test("the period filter of the cabinet: day, week, month, year and all, step by step", () => {
  const today = "2026-12-26";
  assert.deepEqual(rangeDates("day", -1, today), { from: "2026-12-25", to: "2026-12-25" });
  assert.deepEqual(rangeDates("week", 0, today), { from: "2026-12-21", to: "2026-12-27" });
  assert.deepEqual(rangeDates("week", -1, today), { from: "2026-12-14", to: "2026-12-20" });
  assert.deepEqual(rangeDates("month", 0, today), { from: "2026-12-01", to: "2026-12-31" });
  assert.deepEqual(rangeDates("month", -10, today), { from: "2026-02-01", to: "2026-02-28" });
  assert.deepEqual(rangeDates("month", 1, today), { from: "2027-01-01", to: "2027-01-31" });
  // The year that is going on ends today: the months ahead are not earned yet.
  assert.deepEqual(rangeDates("year", 0, today), { from: "2026-01-01", to: today });
  assert.deepEqual(rangeDates("year", -1, today), { from: "2025-01-01", to: "2025-12-31" });
  assert.equal(rangeDates("all", 0, today).to, today);
});
