import assert from "node:assert/strict";
import test from "node:test";

import { monthlyFixedFromOpex, ownerCashflow, ownerFunnel, ownerPeriodRange, ownerPeriodCosts, ownerFixedByDay, ownerProfitBlock, ownerSources, pendingMaterials } from "./owner-home";

test("owner week is Monday to Sunday in Los Angeles", () => {
  const range = ownerPeriodRange("week", 0, new Date("2026-12-28T20:00:00Z"));
  assert.equal(range.start, "2026-12-28");
  assert.equal(range.end, "2027-01-04");
});

test("funnel counts only the selected period and leaves conversion empty when the step above is zero", () => {
  const funnel = ownerFunnel({
    range: { start: "2026-12-28", end: "2027-01-04" },
    leads: [{ createdAt: "2026-12-29T18:00:00Z" }, { createdAt: "2026-12-01T18:00:00Z" }],
    orders: [
      { id: "a", measurementAt: "2026-12-29T18:00:00Z", measurementDoneAt: "2026-12-30T18:00:00Z", proposalSentAt: "2026-12-30T20:00:00Z", payments: [{ amount: 1200, date: "2026-12-28" }] },
      { id: "b", measurementAt: "2026-12-30T18:00:00Z", measurementDoneAt: "2026-11-01T18:00:00Z", payments: [{ amount: 400, date: "2026-11-02" }] },
      { id: "c", measurementAt: "2027-01-02T18:00:00Z", payments: [{ amount: 900, date: "2027-01-04" }] },
    ],
  });
  assert.equal(funnel.leads, 1);
  assert.equal(funnel.measured, 1);
  assert.equal(funnel.proposed, 1);
  assert.equal(funnel.paid, 1);
  assert.equal(funnel.averageCheck, 1200);
  assert.equal(ownerFunnel({ range: { start: "2026-12-28", end: "2027-01-04" }, leads: [], orders: [] }).leadToMeasure, null);
});

test("sources show CPL only when ad spend was recorded", () => {
  const leads = [{ id: "1", code: "google", detail: null }, { id: "2", code: "google", detail: null }];
  assert.equal(ownerSources(leads, null).cpl, null);
  assert.equal(ownerSources(leads, 100).cpl, 50);
});

test("fixed costs stay empty when the expense list has no company rows", () => {
  assert.equal(monthlyFixedFromOpex([]), null);
  assert.equal(monthlyFixedFromOpex([{ amount: 1000, frequency: "monthly", active: true, category: "rent" }]), 1000);
  const block = ownerProfitBlock({ contribution: 800, monthlyFixed: 1000, period: "month", taxPercent: 25 });
  assert.equal(block?.beforeTax, -200);
  assert.equal(block?.tax, 0);
  assert.equal(ownerProfitBlock({ contribution: 800, monthlyFixed: null, period: "week", taxPercent: 25 }), null);
});

test("cashflow and materials stay unknown when the CRM has no such rows", () => {
  assert.equal(pendingMaterials([{ id: "a" }]), null);
  assert.equal(ownerCashflow({ owed: 500, payroll: 200, materials: null })?.net, 300);
});

test("fixed monthly cost uses actual LA calendar days and sums to the monthly charge", () => {
  const opex = [
    { amount: 3100, category: "rent" },
    { amount: 9000, category: "marketing" },
    { amount: 600, scope: "personal" },
    { amount: 100, active: false },
    { amount: 100, costBehavior: "variable" },
    { amount: 100, category: "tax" },
  ];
  const days = ownerFixedByDay(opex, { start: "2026-12-28", end: "2027-01-04" })!;
  assert.equal(Object.keys(days).length, 7);
  assert.equal(Object.values(days).reduce((sum, amount) => sum + amount, 0), 700);
  const feb = ownerFixedByDay([{ amount: 1000 }], { start: "2028-02-01", end: "2028-03-01" })!;
  assert.equal(Object.keys(feb).length, 29);
  assert.equal(Math.round(Object.values(feb).reduce((sum, amount) => sum + amount, 0) * 100), 100000);
  const dst = ownerFixedByDay(opex, { start: "2027-03-13", end: "2027-03-15" })!;
  assert.deepEqual(dst, { "2027-03-13": 100, "2027-03-14": 100 });
  assert.deepEqual(ownerPeriodRange("day", 0, new Date("2027-01-01T01:00:00Z")), { start: "2026-12-31", end: "2027-01-01" });
  assert.deepEqual(ownerPeriodRange("month", 0, new Date("2027-01-01T01:00:00Z")), { start: "2026-12-01", end: "2027-01-01" });
});

test("period expenses replace allocated marketing, never stack advertising sources or payroll", () => {
  const range = { start: "2026-12-01", end: "2027-01-01" };
  const rows = ["2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28"].map(key => ({
    key, label: key, revenue: 1000, received: 500, installs: 1, works: 1, payroll: 200, costs: 400, net: 600, marginPct: 60, advertisingAllocated: 50, advertisingCash: 80,
  }));
  const pulse = { period: "month" as const, shift: 0, start: range.start, end: "2026-12-31", weekStarts: "monday" as const, timeZone: "America/Los_Angeles", rows, totals: { revenue: 5000, received: 2500, installs: 5, works: 5, payroll: 1000, payrollToPay: 1000, costs: 2000, net: 3000, marginPct: 60 } };
  const result = ownerPeriodCosts({ pulse, range, opex: [{ amount: 3100 }], googleByDay: { "2026-12-01": 40 }, bankByDay: { "2026-12-01": 100 } });
  assert.equal(result.adSource, "bank");
  assert.equal(result.advertising, 100);
  assert.equal(result.fixedCosts, 3100);
  assert.equal(result.rows[0].fixedCosts, 600);
  assert.equal(result.rows[4].fixedCosts, 400);
  assert.equal(result.rows[0].contribution, 550);
  assert.equal(result.rows[1].advertising, null);
  assert.equal(result.rows[1].contribution, 600);
  assert.equal(result.incompleteAdvertising, true);
  const google = ownerPeriodCosts({ pulse, range, opex: [], googleByDay: { "2026-12-01": 40 }, bankByDay: null });
  assert.equal(google.adSource, "google");
  assert.equal(google.rows[0].contribution, 610);
  assert.equal(google.rows[0].fixedCosts, null);
  const crm = ownerPeriodCosts({ pulse, range, opex: [], googleByDay: null, bankByDay: null });
  assert.equal(crm.adSource, "crm");
  assert.equal(crm.rows[0].contribution, 570);
});
