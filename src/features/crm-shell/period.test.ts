import assert from "node:assert/strict";
import test from "node:test";

// The office works in Los Angeles. The borders below are its midnights, whatever clock runs the tests.
process.env.TZ = "America/Los_Angeles";

import { inProjectPeriodRange, parsePeriodChoice, periodChoiceKey, projectPeriodLabel, projectPeriodRange, rowsInProjectPeriod } from "./project-period";
import { periodDate, periodDayKey } from "./period";

// Wednesday, 16 December 2026, noon in Los Angeles.
const now = new Date("2026-12-16T20:00:00Z");
const la = (text: string, offset = "-08:00") => new Date(`${text}${offset}`).toISOString();
const rows = [
  { id: "today", at: la("2026-12-16T10:00:00") },
  { id: "today-late", at: la("2026-12-16T23:59:59") },
  { id: "tomorrow", at: la("2026-12-17T00:00:00") },
  { id: "yesterday-late", at: la("2026-12-15T23:59:59") },
  { id: "monday-midnight", at: la("2026-12-14T00:00:00") },
  { id: "sunday-late", at: la("2026-12-13T23:59:59") },
  { id: "dec-1", at: la("2026-12-01T00:00:00") },
  { id: "nov-30-late", at: la("2026-11-30T23:59:59") },
  { id: "january", at: la("2026-01-01T00:00:00") },
  { id: "last-year", at: la("2025-12-31T23:59:59") },
  { id: "no-date", at: "" },
];
const ids = (unit: string, offset = 0) => rowsInProjectPeriod(rows, (row) => row.at, unit, offset, now).map((row) => row.id);

test("a day runs from midnight to midnight in Los Angeles", () => {
  assert.deepEqual(ids("day"), ["today", "today-late"]);
  assert.deepEqual(ids("day", -1), ["yesterday-late"]);
  assert.deepEqual(ids("day", 1), ["tomorrow"]);
});

test("a week starts on Monday, the arrow goes to the week before", () => {
  assert.deepEqual(ids("week"), ["today", "today-late", "tomorrow", "yesterday-late", "monday-midnight"]);
  assert.deepEqual(ids("week", -1), ["sunday-late"]);
});

test("a month and a year keep their first and last second", () => {
  assert.deepEqual(ids("month").at(-1), "dec-1");
  assert.deepEqual(ids("month", -1), ["nov-30-late"]);
  assert.equal(ids("year").includes("january"), true);
  assert.equal(ids("year").includes("last-year"), false);
  assert.deepEqual(ids("year", -1), ["last-year"]);
});

test("«Всё» keeps every row, one with no date too", () => {
  assert.equal(ids("all").length, rows.length);
  assert.equal(ids("all", -3).length, rows.length);
});

test("the clock change does not move a border", () => {
  // 1 November 2026: the clocks go back, the day is 25 hours long. 8 March 2026: forward, 23 hours.
  const [autumnFrom, autumnTo] = projectPeriodRange("day", 0, new Date("2026-11-01T20:00:00Z"))!;
  assert.equal((autumnTo.getTime() - autumnFrom.getTime()) / 3_600_000, 25);
  const [springFrom, springTo] = projectPeriodRange("day", 0, new Date("2026-03-08T20:00:00Z"))!;
  assert.equal((springTo.getTime() - springFrom.getTime()) / 3_600_000, 23);
  const [weekFrom, weekTo] = projectPeriodRange("week", 0, new Date("2026-11-01T20:00:00Z"))!;
  assert.deepEqual([periodDayKey(weekFrom), periodDayKey(weekTo)], ["2026-10-26", "2026-11-02"]);
  const november = projectPeriodRange("month", -1, now)!;
  assert.equal(inProjectPeriodRange(la("2026-11-01T00:00:00", "-07:00"), november), true);
  assert.equal(inProjectPeriodRange(la("2026-10-31T23:59:59", "-07:00"), november), false);
});

test("the year turns over under the arrows", () => {
  const january = new Date("2027-01-02T17:00:00Z");
  const [from, to] = projectPeriodRange("month", -1, january)!;
  assert.deepEqual([periodDayKey(from), periodDayKey(to)], ["2026-12-01", "2027-01-01"]);
  assert.equal(periodDayKey(projectPeriodRange("week", 0, january)![0]), "2026-12-28");
  assert.equal(projectPeriodLabel("week", 0, january), "28 дек – 3 янв");
  assert.equal(projectPeriodLabel("week", -1, january), "21–27 дек 2026", "a week of another year names its year");
});

test("the 31st steps through short months", () => {
  const january31 = new Date("2027-01-31T20:00:00Z");
  assert.equal(projectPeriodLabel("month", 1, january31), "Февраль 2027");
  assert.equal(projectPeriodLabel("month", -2, january31), "Ноябрь 2026");
});

test("a bare day is that day here, not the day before", () => {
  assert.equal(periodDayKey("2026-12-16"), "2026-12-16");
  assert.equal(periodDate("2026-12-16")?.getDate(), 16);
  assert.equal(inProjectPeriodRange("2026-12-16", projectPeriodRange("day", 0, now)), true);
  assert.equal(inProjectPeriodRange("2026-12-17", projectPeriodRange("day", 0, now)), false);
  assert.equal(periodDate("not a date"), null);
});

test("the choice kept in the browser opens again, the old buttons too", () => {
  assert.deepEqual(parsePeriodChoice("month:-1"), { unit: "month", offset: -1 });
  assert.deepEqual(parsePeriodChoice("all:0"), { unit: "all", offset: 0 });
  assert.deepEqual(parsePeriodChoice("yesterday"), { unit: "day", offset: -1 });
  assert.deepEqual(parsePeriodChoice("lastweek"), { unit: "week", offset: -1 });
  assert.deepEqual(parsePeriodChoice("lastmonth"), { unit: "month", offset: -1 });
  assert.equal(parsePeriodChoice("century:2"), null);
  assert.equal(parsePeriodChoice(null), null);
  assert.equal(periodChoiceKey({ unit: "week", offset: -2 }), "week:-2");
  assert.equal(periodChoiceKey({ unit: "all", offset: -2 }), "all:0");
});

// Owner, 2026-12-18 (call): «зашёл в проекты, замеры, сегодня — и не вижу замеров сегодняшних. А в календаре они есть».
test("a project counts on the day it was made, measured or installed, once", () => {
  const projects = [
    { id: "made-earlier-measured-today", dates: [la("2026-12-10T10:00:00"), la("2026-12-16T09:00:00"), ""] },
    { id: "made-today-measured-today", dates: [la("2026-12-16T06:00:00"), la("2026-12-16T10:00:00"), ""] },
    { id: "installed-tomorrow", dates: [la("2026-12-01T10:00:00"), la("2026-12-05T10:00:00"), la("2026-12-17T10:00:00")] },
  ];
  assert.deepEqual(rowsInProjectPeriod(projects, (row) => row.dates, "day", 0, now).map((row) => row.id), ["made-earlier-measured-today", "made-today-measured-today"]);
});
