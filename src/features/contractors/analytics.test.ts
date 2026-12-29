import assert from "node:assert/strict";
import test from "node:test";

import { contractorAnalytics, contractorPeriod } from "./analytics";

test("a Los Angeles week starts on Monday", () => {
  const week = contractorPeriod("week", 0, new Date("2026-12-22T20:00:00.000Z"));
  assert.deepEqual(week, { start: "2026-12-21", end: "2026-12-27" });
});

test("the contractor's day, month, year and whole time are Los Angeles days", () => {
  const night = new Date("2027-01-01T06:30:00.000Z"); // Dec 31, 22:30 in Los Angeles
  assert.deepEqual(contractorPeriod("day", 0, night), { start: "2026-12-31", end: "2026-12-31" });
  assert.deepEqual(contractorPeriod("day", 1, night), { start: "2027-01-01", end: "2027-01-01" });
  assert.deepEqual(contractorPeriod("week", 0, night), { start: "2026-12-28", end: "2027-01-03" });
  assert.deepEqual(contractorPeriod("month", -10, night), { start: "2026-02-01", end: "2026-02-28" });
  assert.deepEqual(contractorPeriod("year", 0, night), { start: "2026-01-01", end: "2026-12-31" });
  assert.deepEqual(contractorPeriod("year", -1, night), { start: "2025-01-01", end: "2025-12-31" });
  const orders = [{ id: "o1", number: "R-1", status: "completed", extraExpenses: [{ type: "labor", performerName: "Test Painter", amount: 50, date: "2019-05-05" }] }];
  assert.equal(contractorAnalytics(orders, { name: "Test Painter", company: "" }, contractorPeriod("all")).total, 50);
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
