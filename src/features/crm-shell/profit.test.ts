import assert from "node:assert/strict";
import test from "node:test";

import { periodProfit } from "./profit";

const costs = { film: 1000, installers: 800, managers: 300, other: 100, salaries: 500 };
const group = (code: string, total: number) => ({ code, label: code, total, count: 1 });

test("advertising and the office come from the bank, and nothing a project already carries is taken away twice", () => {
  const profit = periodProfit({
    revenue: 5000,
    costs,
    bank: { connected: true, spent: [group("ADVERTISING", 700), group("RENT", 200), group("SOFTWARE", 50), group("FILM_PURCHASE", 900), group("PAYROLL", 400), group("OWNER_DRAW", 60), group("UNSORTED", 70)] },
    spentInCrm: [group("marketing", 9999), group("rent", 9999)],
  });
  assert.equal(profit.source, "bank");
  assert.equal(profit.lines.find((line) => line.key === "ads")?.amount, 700);
  assert.equal(profit.lines.find((line) => line.key === "office")?.amount, 250);
  assert.equal(profit.left, 5000 - 2700 - 950);
  assert.equal(profit.leftPct, 27);
  assert.deepEqual(profit.outside, { inProjects: 1300, owner: 60, unsorted: 70 });
  assert.equal(profit.revenue - profit.lines.reduce((sum, line) => sum + line.amount, 0), profit.left);
});

test("without the bank the expenses written in CRM are used, and a loss stays a loss", () => {
  const profit = periodProfit({ revenue: 1000, costs, bank: null, spentInCrm: [group("marketing", 100), group("rent", 50), group("project_expense", 400), group("payroll", 300)] });
  assert.equal(profit.source, "crm");
  assert.equal(profit.left, 1000 - 2700 - 150);
  assert.deepEqual(profit.outside, { inProjects: 0, owner: 0, unsorted: 0 });
  assert.equal(periodProfit({ revenue: 0, costs, bank: null, spentInCrm: [] }).leftPct, null);
});
