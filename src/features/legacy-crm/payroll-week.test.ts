import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function load(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = stages.indexOf("\nfunction ", start + 1);
  return stages.slice(start, next < 0 ? stages.length : next);
}

test("payroll week is Monday to Sunday in Los Angeles", () => {
  const context = vm.createContext({});
  vm.runInContext(["payrollLaYmd", "payrollLaWeekday", "payrollAddDays", "payrollLaWall", "payrollPeriodBounds"].map(load).join("\n"), context);
  // Tuesday 22 Dec 2026, 07:00 UTC is still Monday evening in Los Angeles.
  const bounds = context.payrollPeriodBounds("week", 0, "", "", new Date("2026-12-22T07:00:00Z"));
  assert.equal(bounds.startYmd, "2026-12-21");
  assert.equal(bounds.endYmd, "2026-12-27");
  assert.equal(bounds.week, true);
  const previous = context.payrollPeriodBounds("week", -1, "", "", new Date("2026-12-22T20:00:00Z"));
  assert.equal(previous.startYmd, "2026-12-14");
  assert.equal(previous.endYmd, "2026-12-20");
  const month = context.payrollPeriodBounds("month", 0, "", "", new Date("2026-12-22T20:00:00Z"));
  assert.equal(month.startYmd, "2026-12-01");
  assert.equal(month.endYmd, "2026-12-31");
});

test("payroll page defaults to the week and marks a week without moving money", () => {
  assert.match(html, /state\.payrollPeriod\) \? state\.payrollPeriod : 'week'/);
  assert.match(html, />Неделя</);
  assert.match(html, />Месяц</);
  assert.match(html, />Свой период</);
  assert.match(html, /Отметить выплачено за неделю/);
  assert.match(html, /openEmployeeCard\('\$\{p\.user\.id\}','payroll',0\)/);
  assert.match(stages, /action: 'week_paid'/);
  assert.match(stages, /function payrollUndoWeekPaid/);
  assert.match(stages, /function payrollCarryStart/);
  assert.doesNotMatch(load("payrollCarryBefore"), /new Date\(0\)/);
  assert.doesNotMatch(load("payrollMarkWeekPaid"), /payrollPayments/);
});

test("a bonus is entered by hand for the week and stays its own line", () => {
  assert.match(stages, /Бонус вносится вручную за неделю/);
  assert.match(stages, /Напишите комментарий к бонусу/);
  assert.match(stages, /label: `Бонус\$\{b\.note/);
  assert.doesNotMatch(stages, /autoBonus|bonusFromProfit|weeklyProfitBonus/);
});
