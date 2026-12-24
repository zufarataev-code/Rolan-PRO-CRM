import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { breakEvenMeter, fixedCostsForPeriod, monthlyFixedTotal, periodOwnerProfit, projectContribution, projectFixedShare } from "./fixed-profit";

const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
const example = [
  { name: "Бухгалтерия", amount: 400, frequency: "monthly" },
  { name: "Аренда склада", amount: 1800, frequency: "monthly" },
  { name: "Подписки", amount: 1200, frequency: "yearly" },
  { name: "Старый сервис", amount: 90, frequency: "monthly", active: false },
];

test("monthly fixed costs convert annual plans and skip inactive ones", () => {
  assert.equal(monthlyFixedTotal(example), 2300);
});

test("a week of fixed costs is monthly × 12 / 52", () => {
  assert.equal(fixedCostsForPeriod(2300, "week"), Math.round((2300 * 12) / 52 * 100) / 100);
  assert.equal(fixedCostsForPeriod(2300, "month"), 2300);
  assert.equal(fixedCostsForPeriod(2300, "quarter"), 6900);
  assert.equal(fixedCostsForPeriod(2300, "year"), 27600);
});

test("period profit subtracts fixed costs before the 25% tax reserve", () => {
  const contribution = projectContribution(10000, 7000);
  assert.equal(contribution, 3000);
  const weekFixed = fixedCostsForPeriod(2300, "week");
  const profit = periodOwnerProfit(contribution, weekFixed, 25);
  assert.equal(profit.beforeTax, Math.round((3000 - weekFixed) * 100) / 100);
  assert.equal(profit.tax, Math.round(profit.beforeTax * 0.25 * 100) / 100);
  assert.equal(profit.net, Math.round((profit.beforeTax - profit.tax) * 100) / 100);
});

test("tax reserve is zero when fixed costs wipe out the contribution", () => {
  const profit = periodOwnerProfit(500, 800, 25);
  assert.equal(profit.beforeTax, -300);
  assert.equal(profit.tax, 0);
  assert.equal(profit.net, -300);
});

test("break-even meter reports covered amount and profit above the monthly fixed costs", () => {
  const open = breakEvenMeter(920, 2300);
  assert.equal(open.reached, false);
  assert.equal(open.pct, 40);
  const done = breakEvenMeter(2800, 2300);
  assert.equal(done.reached, true);
  assert.equal(done.above, 500);
});

test("a project's fixed share is informational", () => {
  assert.equal(projectFixedShare(2300, 1000, 10000), 230);
});

test("the owner pulse shows fixed costs only after the flag is on", () => {
  assert.match(models, /automations\?\.fixedCosts !== true/);
});
