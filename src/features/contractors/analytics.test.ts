import assert from "node:assert/strict";
import test from "node:test";

import { contractorAnalytics, contractorPeriod } from "./analytics";

test("a Los Angeles week starts on Monday", () => {
  const week = contractorPeriod("week", 0, new Date("2026-12-22T20:00:00.000Z"));
  assert.deepEqual(week, { start: "2026-12-21", end: "2026-12-27" });
});

test("hired works stay a project cost and split paid from owed", () => {
  const orders = [
    {
      id: "o1",
      number: "R-1",
      status: "completed",
      distanceKm: 16.09344,
      extraServices: [{ id: "z", offeringName: "Электрика" }],
      extraExpenses: [
        { type: "labor", performerKind: "freelance", performerName: "Иван", lineId: "z", amount: 200, date: "2026-12-22", paid: true },
        { type: "subcontractor", label: "Иван · щит", amount: 80, date: "2026-12-23" },
        { type: "labor", performerKind: "owner", performerName: "Иван", amount: 50, date: "2026-12-22" },
        { type: "gas", label: "Иван", amount: 10, date: "2026-12-22" },
      ],
    },
    {
      id: "o2",
      number: "R-2",
      status: "completed",
      extraExpenses: [{ type: "labor", performerKind: "freelance", performerName: "Иван", amount: 40, date: "2026-12-10", paidAt: "2026-12-10" }],
    },
  ];
  const report = contractorAnalytics(orders, { name: "Иван", company: "" }, { start: "2026-12-21", end: "2026-12-27" });
  assert.equal(report.works.length, 2);
  assert.equal(report.works[0]?.service, "Услуга");
  assert.equal(report.works[1]?.service, "Электрика");
  assert.equal(report.works[1]?.miles, 10);
  assert.equal(report.paid, 200);
  assert.equal(report.owed, 80);
  assert.equal(report.total, 280);
});
