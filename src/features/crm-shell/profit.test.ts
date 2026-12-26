import assert from "node:assert/strict";
import test from "node:test";

import { wholeRows } from "./format";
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

test("the whole dollars on the screen add up to the total under them", () => {
  const costs = [3762.4, 2375, 570, 0, 262.8, 330, 0];
  const left = 11400 - costs.reduce((sum, value) => sum + value, 0);
  const shown = wholeRows(costs, 11400 - Math.round(left));
  assert.equal(11400 - shown.reduce((sum, value) => sum + value, 0), Math.round(left));
  shown.forEach((value, index) => assert.ok(Math.abs(value - costs[index]) < 1));
  assert.deepEqual([shown[3], shown[6]], [0, 0]);
  for (let seed = 1; seed < 400; seed += 1) {
    const rows = [seed * 7.37, seed * 1.113, 0, seed % 5, (seed * 91.7) % 300].map((value) => Math.round(value * 100) / 100);
    const total = rows.reduce((sum, value) => sum + value, 0);
    assert.equal(wholeRows(rows, total).reduce((sum, value) => sum + value, 0), Math.round(total));
  }
  // A total that is not made of these rows leaves them as they are.
  assert.deepEqual(wholeRows([10.4, 5.6], 100), [10, 6]);
});
