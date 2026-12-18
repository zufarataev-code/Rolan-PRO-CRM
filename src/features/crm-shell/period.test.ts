import assert from "node:assert/strict";
import test from "node:test";

import { crmPeriodRange, inCrmPeriod, periodCounts, periodDate, periodDayKey, periodDays, periodTitle, rowsInPeriod } from "./period";

// Owner, 2026-12-17 (call): «у нас везде должны быть фильтра. День, неделя, месяц. Везде, везде».
// Wednesday, 16 December 2026, noon in the viewer's own time.
const now = new Date(2026, 11, 16, 12, 0, 0);
const at = (month: number, day: number, hour = 10) => new Date(2026, month - 1, day, hour).toISOString();
const rows = [
  { id: "today", at: at(12, 16) },
  { id: "yesterday", at: at(12, 15) },
  { id: "monday", at: at(12, 14, 0) },
  { id: "last-sunday", at: at(12, 13, 23) },
  { id: "last-monday", at: at(12, 7) },
  { id: "dec-1", at: at(12, 1) },
  { id: "nov-30", at: at(11, 30) },
  { id: "nov-1", at: at(11, 1) },
  { id: "oct", at: at(10, 31) },
  { id: "no-date", at: "" },
];
const ids = (period: string, day = "") => rowsInPeriod(rows, (row) => row.at, period, day, now).map((row) => row.id);

test("each period keeps its own rows, weeks start on Monday", () => {
  assert.deepEqual(ids("today"), ["today"]);
  assert.deepEqual(ids("yesterday"), ["yesterday"]);
  assert.deepEqual(ids("week"), ["today", "yesterday", "monday"]);
  assert.deepEqual(ids("lastweek"), ["last-sunday", "last-monday"]);
  assert.deepEqual(ids("month"), ["today", "yesterday", "monday", "last-sunday", "last-monday", "dec-1"]);
  assert.deepEqual(ids("lastmonth"), ["nov-30", "nov-1"]);
  // «Всё время» shows everything, a row with no date too.
  assert.equal(ids("all").length, rows.length);
});

test("a picked day narrows the period to that day", () => {
  assert.deepEqual(ids("week", "2026-12-15"), ["yesterday"]);
});

test("a bare day is that day in the viewer's time, not the day before", () => {
  assert.equal(periodDayKey("2026-12-16"), "2026-12-16");
  assert.equal(periodDate("2026-12-16")?.getDate(), 16);
  assert.equal(inCrmPeriod("2026-12-16", "today", now), true);
  assert.equal(inCrmPeriod("2026-12-17", "today", now), false);
  assert.equal(periodDate("not a date"), null);
});

test("the year turns over in «Прошлый месяц» and «Прошлая неделя»", () => {
  const january = new Date(2027, 0, 2, 9);
  const [from, to] = crmPeriodRange("lastmonth", january)!;
  assert.equal(periodDayKey(from), "2026-12-01");
  assert.equal(periodDayKey(to), "2027-01-01");
  const [weekFrom] = crmPeriodRange("lastweek", january)!;
  assert.equal(periodDayKey(weekFrom), "2026-12-21");
  assert.equal(crmPeriodRange("all", january), null);
});

test("buttons carry their counts", () => {
  const counts = periodCounts(rows, (row) => row.at, now);
  assert.equal(counts.get("today"), 1);
  assert.equal(counts.get("week"), 3);
  assert.equal(counts.get("month"), 6);
  assert.equal(counts.get("all"), rows.length);
});

test("the day strip: seven days of a week, every day of a month", () => {
  const week = periodDays(rows, (row) => row.at, "week", now);
  assert.deepEqual(week.map((day) => day.title), ["Пн 14", "Вт 15", "Ср 16", "Чт 17", "Пт 18", "Сб 19", "Вс 20"]);
  assert.deepEqual(week.map((day) => day.count), [1, 1, 1, 0, 0, 0, 0]);
  assert.deepEqual(week.map((day) => day.future), [false, false, false, true, true, true, true]);
  assert.equal(periodDays(rows, (row) => row.at, "month", now).length, 31);
  assert.equal(periodDays(rows, (row) => row.at, "lastmonth", now).length, 30);
  assert.deepEqual(periodDays(rows, (row) => row.at, "today", now), []);
});

test("titles for the empty lines", () => {
  assert.equal(periodTitle("week"), "Эта неделя");
  assert.equal(periodTitle("unknown"), "Всё время");
});

// Owner, 2026-12-18 (call): «зашёл в проекты, замеры, сегодня — и не вижу замеров сегодняшних. А в календаре они есть».
test("a project counts on the day it was made, measured or installed, once", () => {
  const projects = [
    { id: "made-earlier-measured-today", dates: [at(12, 10), at(12, 16, 9), ""] },
    { id: "made-today-measured-today", dates: [at(12, 16, 6), at(12, 16, 10), ""] },
    { id: "installed-tomorrow", dates: [at(12, 1), at(12, 5), at(12, 17)] },
  ];
  const shown = (period: string, day = "") => rowsInPeriod(projects, (row) => row.dates, period, day, now).map((row) => row.id);
  assert.deepEqual(shown("today"), ["made-earlier-measured-today", "made-today-measured-today"]);
  assert.deepEqual(shown("", "2026-12-16"), ["made-earlier-measured-today", "made-today-measured-today"]);
  assert.equal(periodCounts(projects, (row) => row.dates, now).get("today"), 2);
  const week = periodDays(projects, (row) => row.dates, "week", now);
  assert.equal(week.find((day) => day.key === "2026-12-16")?.count, 2);
});
