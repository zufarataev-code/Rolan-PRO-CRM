import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
const start = models.indexOf("function crmShellWholeRange(");
const body = models.slice(start, models.indexOf("\n}\n", start) + 3);
const now = new Date(2026, 11, 26, 15);
const range = (orders: unknown[], paySince?: Date) => {
  const ctx = vm.createContext({ Date, Number, orders, now, ...(paySince ? { payrollCarryStart: () => paySince } : {}) });
  vm.runInContext(body, ctx);
  return vm.runInContext("crmShellWholeRange(orders, now)", ctx) as { start: Date; end: Date };
};
const day = (d: Date) => [d.getFullYear(), d.getMonth() + 1, d.getDate()];

test("«Всё» on the owner's home starts with the first payroll day when it is before the first payment", () => {
  const orders = [{ paidAt: new Date(2026, 9, 5, 12).toISOString() }, { installationAt: new Date(2027, 0, 6, 9).toISOString() }];
  assert.deepEqual(day(range(orders, new Date(2026, 0, 12, 9)).start), [2026, 1, 12]);
  assert.deepEqual(day(range(orders, new Date(2026, 10, 1)).start), [2026, 10, 5], "an earlier payment still opens the period");
  assert.deepEqual(day(range(orders).end), [2027, 1, 7], "a planned installation is inside");
});

test("a salary counts from its first day even when no project is paid yet", () => {
  assert.deepEqual(day(range([], new Date(2026, 0, 1)).start), [2026, 1, 1]);
  assert.deepEqual(day(range([]).start), [2026, 12, 26]);
});
