import assert from "node:assert/strict";
import test from "node:test";

import { measureClockEvents, measureWindowText, measureWindowOf } from "./measure-clock";

// Owner, 2026-12-18: the hour-before reminder (measurer + manager) and the red flag
// at the end of the arrival window (owner + manager) come from the clock.
const start = Date.parse("2026-12-18T16:00:00Z"); // 8:00 in Los Angeles
const end = Date.parse("2026-12-18T17:00:00Z"); // 9:00
const ids: Record<string, string> = { m1: "pg_m1", mg1: "pg_mg1" };
const people = { userIdForLegacy: (id: string) => ids[id] ?? null, ownerUserIds: ["pg_owner"] };
const clients = new Map([["c1", { name: "Anna", address: "1 Main St" }]]);
const order = (extra: Record<string, unknown> = {}) => ({ id: "o1", number: "R-1", clientId: "c1", status: "measurement_scheduled", measurerId: "m1", managerId: "mg1", measurementAt: new Date(start).toISOString(), measurementWindowEndAt: new Date(end).toISOString(), ...extra });
const minutes = (n: number) => n * 60000;

test("the window text is in Los Angeles time", () => {
  assert.equal(measureWindowText(measureWindowOf(order())!), "08:00–09:00");
  assert.equal(measureWindowText(measureWindowOf(order({ measurementWindowEndAt: undefined }))!), "08:00");
});

test("an hour before without «Выехал»: one reminder to the measurer and the manager", () => {
  assert.equal(measureClockEvents([order()], clients, people, start - minutes(61)).length, 0);
  const [event, ...rest] = measureClockEvents([order()], clients, people, start - minutes(30));
  assert.equal(rest.length, 0);
  assert.equal(event.kind, "measure_reminder");
  assert.deepEqual(event.recipients.sort(), ["pg_m1", "pg_mg1"]);
  assert.match(event.title, /Замер в 08:00–09:00 — ещё не выехал/);
  assert.match(event.body, /R-1 · Anna · 1 Main St/);
  assert.equal(event.key, `legacy:measure-reminder:o1:${start}`);
  assert.equal(measureClockEvents([order({ measureVisit: { enRouteAt: new Date(start - minutes(40)).toISOString() } })], clients, people, start - minutes(30)).length, 0);
});

test("inside the window nothing is pushed; at its end the red flag goes to the owner and the manager", () => {
  assert.equal(measureClockEvents([order()], clients, people, start + minutes(30)).length, 0);
  const [flag] = measureClockEvents([order()], clients, people, end + minutes(1));
  assert.equal(flag.kind, "measure_missed");
  assert.deepEqual(flag.recipients.sort(), ["pg_mg1", "pg_owner"]);
  assert.match(flag.title, /🚩 Замерщик не прибыл до 09:00/);
  assert.equal(flag.key, `legacy:measure-missed:o1:${start}:${end}`);
  assert.equal(measureClockEvents([order()], clients, people, end + 7 * 60 * minutes(1)).length, 0, "an old window is history");
});

test("an exact time flags at that minute; arrival, a done measurement or a draft stop everything", () => {
  const exact = order({ measurementWindowEndAt: undefined });
  assert.match(measureClockEvents([exact], clients, people, start)[0].title, /не прибыл к 08:00/);
  assert.equal(measureClockEvents([order({ measureVisit: { startedAt: new Date(end + minutes(5)).toISOString() } })], clients, people, end + minutes(10)).length, 0);
  assert.equal(measureClockEvents([order({ status: "measurement_done" })], clients, people, end + minutes(10)).length, 0);
  assert.equal(measureClockEvents([order({ quickEntryDraft: true })], clients, people, end + minutes(10)).length, 0);
});

// Owner, 2026-12-28: sizes marked «со слов клиента» before the booking hid the visit and silenced its reminders.
test("a mark older than the booking does not silence the clock; a real hand-in does", () => {
  const timeline = [{ key: "measurement_scheduled", at: new Date(start - minutes(120)).toISOString() }];
  const before = new Date(start - minutes(180)).toISOString();
  const count = (extra: Record<string, unknown>) => measureClockEvents([order({ timeline, ...extra })], clients, people, end + minutes(1)).length;
  assert.equal(count({ measurementBy: "client", measurementDoneAt: before }), 1);
  assert.equal(count({ measurementDoneAt: before }), 1);
  assert.equal(count({ measurementDoneAt: new Date(start + minutes(20)).toISOString() }), 0);
});

test("a «Начал» left from an earlier date does not hide the flag", () => {
  const stale = order({ measureVisit: { startedAt: new Date(start - 3 * 24 * 60 * minutes(1)).toISOString() } });
  assert.equal(measureClockEvents([stale], clients, people, end + minutes(5)).length, 1);
});


test("the staff reminder uses the same Pacific window despite the next UTC day", () => {
  const slot = order({ measurementAt: "2027-01-09T00:00:00Z", measurementWindowEndAt: "2027-01-09T01:00:00Z" });
  assert.equal(measureWindowText(measureWindowOf(slot)!), "16:00–17:00");
  const [event] = measureClockEvents([slot], clients, people, Date.parse("2027-01-08T23:30:00Z"));
  assert.match(event.title, /16:00–17:00/);
  assert.deepEqual(event.recipients.sort(), ["pg_m1", "pg_mg1"]);
});
