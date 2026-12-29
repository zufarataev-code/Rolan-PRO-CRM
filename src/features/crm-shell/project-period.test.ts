import assert from "node:assert/strict";
import test from "node:test";

import {
  calendarModeForUnit,
  migrateLegacyPeriod,
  projectPeriodAnchorKey,
  projectPeriodCounts,
  projectPeriodLabel,
  projectPeriodRange,
  rowsInProjectPeriod,
} from "./project-period";

// Thursday, 24 December 2026, noon in the viewer's own time.
const now = new Date(2026, 11, 24, 12, 0, 0);
const at = (month: number, day: number, hour = 10) => new Date(2026, month - 1, day, hour).toISOString();
const rows = [
  { id: "today", dates: [at(12, 24)] },
  { id: "yesterday", dates: [at(12, 23)] },
  { id: "monday", dates: [at(12, 21, 0)] },
  { id: "last-sunday", dates: [at(12, 20, 23)] },
  { id: "dec-1", dates: [at(12, 1)] },
  { id: "nov-30", dates: [at(11, 30)] },
  { id: "jan", dates: [new Date(2026, 0, 5, 10).toISOString()] },
  { id: "made-earlier-measured-today", dates: [at(12, 10), at(12, 24, 9), ""] },
];
const ids = (unit: string, offset = 0) => rowsInProjectPeriod(rows, (row) => row.dates, unit, offset, now).map((row) => row.id);

test("day, week, month and year keep their own rows; arrows step by that unit", () => {
  assert.deepEqual(ids("day"), ["today", "made-earlier-measured-today"]);
  assert.deepEqual(ids("day", -1), ["yesterday"]);
  assert.deepEqual(ids("week"), ["today", "yesterday", "monday", "made-earlier-measured-today"]);
  assert.deepEqual(ids("week", -1), ["last-sunday"]);
  assert.ok(ids("month").includes("dec-1"));
  assert.ok(!ids("month").includes("nov-30"));
  assert.deepEqual(ids("month", -1), ["nov-30"]);
  assert.ok(ids("year").includes("jan"));
  assert.equal(ids("all").length, rows.length);
});

test("the range label names the day, the week and the month", () => {
  assert.equal(projectPeriodLabel("day", 0, now), "24 дек 2026");
  assert.equal(projectPeriodLabel("day", -1, now), "23 дек 2026");
  assert.equal(projectPeriodLabel("week", 0, now), "21–27 дек");
  assert.equal(projectPeriodLabel("month", 0, now), "Декабрь 2026");
  assert.equal(projectPeriodLabel("year", 0, now), "2026");
  assert.equal(projectPeriodLabel("all", 0, now), "Всё время");
});

test("weeks start on Monday and the year turns over", () => {
  const [from, to] = projectPeriodRange("week", 0, now)!;
  assert.equal(from.getDay(), 1);
  assert.equal(to.getDate(), 28);
  const january = new Date(2027, 0, 2, 9);
  assert.equal(projectPeriodLabel("week", -1, january), "21–27 дек 2026");
  assert.equal(projectPeriodRange("all", 0, now), null);
});

test("counts follow the chosen step of the selected unit", () => {
  const counts = projectPeriodCounts(rows, (row) => row.dates, "day", -1, now);
  assert.equal(counts.get("day"), 1);
  assert.equal(counts.get("week"), 4);
  assert.equal(counts.get("all"), rows.length);
});

test("old chips still open the matching unit, and the calendar follows day, week and month", () => {
  assert.deepEqual(migrateLegacyPeriod("yesterday"), { unit: "day", offset: -1 });
  assert.deepEqual(migrateLegacyPeriod("lastweek"), { unit: "week", offset: -1 });
  assert.equal(calendarModeForUnit("day"), "day");
  assert.equal(calendarModeForUnit("week"), "week");
  assert.equal(calendarModeForUnit("month"), "month");
  assert.equal(calendarModeForUnit("year"), "month");
  assert.equal(projectPeriodAnchorKey("day", -1, now), "2026-12-23");
});
