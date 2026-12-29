import assert from "node:assert/strict";
import test from "node:test";

import { monthlyFixedFromOpex, ownerCashflow, ownerFunnel, ownerPeriodRange, ownerProfitBlock, ownerSources, pendingMaterials } from "./owner-home";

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
  assert.equal(ownerCashflow({ owed: 500, payroll: 80, materials: 20 })?.net, 400);
});
