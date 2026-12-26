import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-11-23: arrows move the payroll period back and forward by its own length. 2026-12-26: the period is
// chosen by the same filter as everywhere: День, Неделя, Месяц, Год, Всё. Pay is counted by the days of Los Angeles.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
function fn(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
const ctx: Record<string, any> = {
  Intl, Date, Math, Number, String,
  payrollCarryStart: () => new Date("2026-09-07T07:00:00.000Z"),
  payrollUserStart: (id: string) => id === "own" ? new Date("2026-12-14T08:00:00.000Z") : null,
};
vm.createContext(ctx);
vm.runInContext(["payrollLaYmd", "payrollLaWeekday", "payrollAddDays", "payrollLaWall", "payrollLaToday", "payrollPersonStart", "payrollPeriodBounds"].map((n) => fn(stages, n)).join("\n"), ctx);
// 22:30 on Tuesday, December 22 in Los Angeles; already Wednesday in London.
const now = new Date("2026-12-23T06:30:00.000Z");
const span = (unit: string, shift: number, at = now) => {
  const b = ctx.payrollPeriodBounds(unit, shift, "", "", at);
  return [b.startYmd, b.endYmd, b.week];
};

test("a day, a week and a month move by their own length, by the days of Los Angeles", () => {
  assert.deepEqual(span("day", 0), ["2026-12-22", "2026-12-22", false]);
  assert.deepEqual(span("day", -22), ["2026-11-30", "2026-11-30", false]);
  assert.deepEqual(span("week", 0), ["2026-12-21", "2026-12-27", true]);
  assert.deepEqual(span("week", -1), ["2026-12-14", "2026-12-20", true]);
  assert.deepEqual(span("month", -10), ["2026-02-01", "2026-02-28", false]);
  const day = ctx.payrollPeriodBounds("day", 0, "", "", now);
  assert.equal(day.start.toISOString(), "2026-12-22T08:00:00.000Z", "midnight in Los Angeles");
  assert.equal(day.end.toISOString(), "2026-12-23T07:59:59.999Z");
  assert.equal(ctx.payrollLaToday(now).getDate(), 22, "the label shows the day of Los Angeles too");
});

test("a day keeps its 23 or 25 hours when the clocks change", () => {
  const hours = (at: string) => { const b = ctx.payrollPeriodBounds("day", 0, "", "", new Date(at)); return Math.round((+b.end - +b.start) / 3600000); };
  assert.equal(hours("2026-03-08T20:00:00Z"), 23);
  assert.equal(hours("2026-11-01T20:00:00Z"), 25);
});

test("this year and «Всё» count to today, so the salary of the months ahead is not owed yet", () => {
  assert.deepEqual(span("year", 0), ["2026-01-01", "2026-12-22", false]);
  assert.deepEqual(span("year", -1), ["2025-01-01", "2025-12-31", false]);
  assert.deepEqual(span("all", 0), ["2026-09-07", "2026-12-22", false], "from the first payroll week the CRM knows");
});

test("a longer period does not bring back what was closed before a person's own first day", () => {
  const { start, end } = ctx.payrollPeriodBounds("month", 0, "", "", now);
  assert.equal(ctx.payrollPersonStart("own", start, end).toISOString(), "2026-12-14T08:00:00.000Z");
  assert.equal(ctx.payrollPersonStart("other", start, end), start);
  const november = ctx.payrollPeriodBounds("month", -1, "", "", now);
  assert.equal(ctx.payrollPersonStart("own", november.start, november.end), november.start, "a period before that day stays as it was");
});

test("the payroll screen has the one filter and no other", () => {
  const screen = fn(html, "renderPayroll");
  assert.match(screen, /crmPeriodBar\('payroll'/);
  assert.match(screen, /payrollPeriodBounds\(period\.unit, period\.offset\)/);
  assert.doesNotMatch(screen, /<select onchange="state\.payrollPeriod|type="date"|◀|▶/);
});
