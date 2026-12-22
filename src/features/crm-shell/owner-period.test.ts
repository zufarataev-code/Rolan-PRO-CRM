import assert from "node:assert/strict";
import test from "node:test";

import { mondayOf, ownerPeriodOf, ownerPeriodRange } from "./owner-period";

test("the payroll week starts on Monday in Los Angeles and a Sunday stays in that week", () => {
  const tuesday = new Date("2026-12-22T20:00:00Z");
  const sunday = new Date("2026-12-28T07:30:00Z");
  assert.equal(mondayOf(tuesday).toISOString().slice(0, 10), "2026-12-21");
  assert.equal(mondayOf(sunday).toISOString().slice(0, 10), "2026-12-21");
  const week = ownerPeriodRange("week", 0, tuesday);
  assert.equal(week.start.toISOString().slice(0, 10), "2026-12-21");
  assert.equal(week.end.toISOString().slice(0, 10), "2026-12-28");
});

test("previous week, month, quarter and year move by whole periods", () => {
  const now = new Date("2026-12-22T20:00:00Z");
  assert.equal(ownerPeriodRange("week", -1, now).start.toISOString().slice(0, 10), "2026-12-14");
  assert.equal(ownerPeriodRange("month", 0, now).start.toISOString().slice(0, 10), "2026-12-01");
  assert.equal(ownerPeriodRange("quarter", 0, now).start.toISOString().slice(0, 10), "2026-10-01");
  assert.equal(ownerPeriodRange("year", -1, now).start.toISOString().slice(0, 10), "2025-01-01");
  assert.equal(ownerPeriodOf("month"), "month");
  assert.equal(ownerPeriodOf("nope"), "week");
});
