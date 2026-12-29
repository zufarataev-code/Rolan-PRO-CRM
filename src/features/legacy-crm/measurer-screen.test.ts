import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { fieldDock } from "../crm-shell/field-sections";

// Owner, 2026-12-19/20: the measurer's phone screen — «Календарь, Статистика, Зарплата, Задачи»,
// his own numbers only, an overdue measurement handed in backdated without a client message.
const legacyCrm = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const legacyFn = (name: string) => {
  const a = legacyCrm.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return legacyCrm.slice(a, legacyCrm.indexOf("\n}\n", a) + 3);
};
const localDateKey = `function localDateKey(value = new Date()) { const date = value instanceof Date ? value : new Date(value); return \`\${date.getFullYear()}-\${String(date.getMonth() + 1).padStart(2,'0')}-\${String(date.getDate()).padStart(2,'0')}\`; }`;

test("the measurer's dock holds Сегодня, Календарь, Статистика, Зарплата, Задачи", () => {
  assert.deepEqual(fieldDock("measurer").map((section) => section.dock), ["Сегодня", "Календарь", "Статистика", "Зарплата", "Задачи"]);
  // Owner, 2026-12-28: «иконки были цветными… они стали не цветными».
  for (const section of fieldDock("measurer")) assert.ok(existsSync(`public/brand/menu/${section.image}.webp`), section.key);
  assert.match(legacyCrm, /case 'analytics': return renderMeasurerStats\(\);\n      case 'payroll': return renderMeasurerPay\(\);/);
});

test("measurer statistics count his handed-in measurements, windows, sq ft and the planned day", () => {
  const ctx: Record<string, unknown> = {
    measureAllWindows: (o: { w: number }) => Array.from({ length: o.w }, () => ({ win: { measureScope: "solar" } })),
    orderMeasuredSqft: (o: { sq: number }) => o.sq,
    orderMeasureScopes: () => [],
  };
  vm.createContext(ctx);
  vm.runInContext(localDateKey + legacyFn("measurementHandedInAt") + legacyFn("measurerStatsRows") + legacyFn("measurerStatsSummary"), ctx);
  const orders = [
    { id: "a", w: 3, sq: 30, measurementAt: "2026-12-05T10:00:00", measurementDoneAt: "2026-12-05T11:00:00" },
    { id: "b", w: 2, sq: 20, measurementAt: "2026-12-04T10:00:00", measurementDoneAt: "2026-12-06T11:00:00" },
    { id: "c", w: 1, sq: 10, measurementAt: "2026-11-04T10:00:00", measurementDoneAt: "2026-11-04T11:00:00" },
    { id: "d", w: 1, sq: 10, measurementAt: "2026-12-07T10:00:00" },
  ];
  const run = (code: string) => vm.runInContext(code, Object.assign(ctx, { orders }));
  const rows = run("measurerStatsRows(orders, new Date(2026, 11, 1), new Date(2027, 0, 1))");
  assert.deepEqual(rows.map((r: { order: { id: string } }) => r.order.id), ["b", "a"]);
  const sum = vm.runInContext("measurerStatsSummary(rows)", Object.assign(ctx, { rows }));
  assert.equal(sum.done, 2);
  assert.equal(sum.windows, 5);
  assert.equal(sum.sqft, 50);
  assert.equal(sum.onTime, 1);
  assert.equal(sum.byScope.solar.count, 2);
});

test("measurer pay shows accrued, paid and left, without preliminary lines", () => {
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  vm.runInContext(legacyFn("measurerPaySummary"), ctx);
  const pay = vm.runInContext(`measurerPaySummary([
    { amount: 50, paid: true }, { amount: 50, paid: false }, { amount: 50, preliminary: true }, { amount: 0 },
  ])`, ctx);
  assert.equal(pay.total, 100);
  assert.equal(pay.paid, 50);
  assert.equal(pay.due, 50);
  assert.equal(pay.list.length, 2);
});

test("an overdue measurement is handed in on its real day and the client gets no message", () => {
  const ctx: Record<string, unknown> = { state: { currentUserId: "u_z1" }, fmtDate: (v: string) => v.slice(0, 10) };
  vm.createContext(ctx);
  vm.runInContext(localDateKey + legacyFn("measurementHandedInAt") + legacyFn("measurementOverdueDayKey") + legacyFn("measurementApplyBackdate"), ctx);
  const overdue = { measurementAt: "2026-12-10T09:30:00", measurementBy: "survey", measurementSurveyAt: "x" };
  ctx.o = overdue;
  assert.equal(vm.runInContext("measurementOverdueDayKey(o, new Date(2026, 11, 20))", ctx), "2026-12-10");
  ctx.future = { measurementAt: "2099-01-01T09:00:00" };
  assert.equal(vm.runInContext("measurementOverdueDayKey(future)", ctx), "");
  assert.equal(vm.runInContext("measurementApplyBackdate(o, '2026-12-11')", ctx), true);
  const done = new Date((overdue as Record<string, string>).measurementDoneAt);
  assert.equal(done.getDate(), 11);
  assert.equal(done.getHours(), 9);
  assert.equal((overdue as Record<string, unknown>).measurementSurveyAt, (overdue as Record<string, unknown>).measurementDoneAt);
  assert.equal((overdue as Record<string, unknown>).measurementBackdated, true);
  // Today or a future day is not «задним числом».
  ctx.today = { measurementAt: "2026-12-10T09:30:00" };
  assert.equal(vm.runInContext("measurementApplyBackdate(today, '2099-01-01')", ctx), false);
  // Both ways a measurer hands a measurement in skip the client's automatic message when backdated.
  const finishCalls = legacyCrm.match(/changeStatus\((?:orderId|oid), 'measurement_done', undefined, backdated \? \{ skipClientAuto: true \} : \{\}\)/g) || [];
  assert.equal(finishCalls.length, 2);
});
