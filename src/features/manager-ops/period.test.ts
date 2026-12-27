import assert from "node:assert/strict";
import test from "node:test";

import { managerOpsRange } from "./period";

const noon = new Date("2026-12-27T20:00:00Z"); // 12:00 in Los Angeles

test("week, month, quarter and year step on Los Angeles calendar borders", () => {
  const week = managerOpsRange("week", 0, noon);
  assert.equal(week.fromDay, "2026-12-21");
  assert.equal(week.toDay, "2026-12-28");
  assert.equal(week.label, "21–27 дек");

  const prev = managerOpsRange("week", -1, noon);
  assert.equal(prev.fromDay, "2026-12-14");

  const month = managerOpsRange("month", 0, noon);
  assert.equal(month.fromDay, "2026-12-01");
  assert.equal(month.toDay, "2027-01-01");

  const quarter = managerOpsRange("quarter", 0, noon);
  assert.equal(quarter.fromDay, "2026-10-01");
  assert.equal(quarter.toDay, "2027-01-01");
  assert.match(quarter.label, /4 кв/);

  const year = managerOpsRange("year", -1, noon);
  assert.equal(year.fromDay, "2025-01-01");
  assert.equal(year.toDay, "2026-01-01");
});

test("a custom range keeps the days the owner typed", () => {
  const custom = managerOpsRange("custom", 0, noon, { from: "2026-12-01", to: "2026-12-10" });
  assert.equal(custom.fromDay, "2026-12-01");
  assert.equal(custom.toDay, "2026-12-11");
  assert.equal(custom.unit, "custom");
});
