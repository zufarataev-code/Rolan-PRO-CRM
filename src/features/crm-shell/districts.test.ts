import assert from "node:assert/strict";
import test from "node:test";

import { aggregateDistricts, districtExcluded, districtName, districtPeriodStart } from "./districts";

const now = new Date("2026-12-26T12:00:00Z");

test("a district is the city, or the neighbourhood with the city", () => {
  assert.equal(districtName({ id: "1", addressCity: "Glendale" }), "Glendale");
  assert.equal(districtName({ id: "2", addressNeighborhood: "Downtown", addressCity: "Los Angeles" }), "Downtown, Los Angeles");
  assert.equal(districtName({ id: "3", address: "100 Main St, Pasadena, CA 91101" }), "Pasadena");
  assert.equal(districtName({ id: "4", address: "9 Oak Ave" }, null, { "9 oak ave": { city: "Burbank" } }), "Burbank");
  assert.equal(districtName({ id: "5", address: "100 Main St, Pasadena, CA 91101" }, { id: "c", addressCity: "Los Angeles" }), "Pasadena");
});

test("QA, META TEST, and the owner's and Galina's client cards stay out of district stats", () => {
  assert.equal(districtExcluded({ id: "qa", number: "QA-1" }, { id: "c", name: "Test" }), true);
  assert.equal(districtExcluded({ id: "meta", number: "R-1" }, { id: "c", name: "META TEST Client" }), true);
  assert.equal(districtExcluded({ id: "own", number: "R-2" }, { id: "c", name: "Zufar Ataev" }), true);
  assert.equal(districtExcluded({ id: "galina", number: "R-3" }, { id: "c", name: "Galina Ataeva" }), true);
  assert.equal(districtExcluded({ id: "ok", number: "R-4" }, { id: "c", name: "Анна" }), false);
});

test("district rows count orders, revenue and the average check, sorted by orders", () => {
  const result = aggregateDistricts({
    period: "12",
    now,
    clients: [
      { id: "a", name: "Анна", addressCity: "Glendale" },
      { id: "b", name: "Борис", addressCity: "Pasadena" },
      { id: "qa", name: "QA Client", addressCity: "Glendale" },
      { id: "owner", name: "Galina Ataeva", addressCity: "Glendale" },
    ],
    orders: [
      { id: "1", clientId: "a", createdAt: "2026-11-01T12:00:00Z", addressCity: "Glendale" },
      { id: "2", clientId: "a", createdAt: "2026-10-01T12:00:00Z", addressCity: "Glendale" },
      { id: "3", clientId: "b", createdAt: "2026-09-01T12:00:00Z", addressCity: "Pasadena" },
      { id: "4", clientId: "qa", createdAt: "2026-11-02T12:00:00Z", addressCity: "Glendale" },
      { id: "5", clientId: "owner", createdAt: "2026-11-03T12:00:00Z", addressCity: "Glendale" },
      { id: "old", clientId: "b", createdAt: "2024-01-01T12:00:00Z", addressCity: "Pasadena" },
    ],
    revenueOf: (order) => (order.id === "1" ? 100 : order.id === "2" ? 300 : 50),
    canSeeMoney: () => true,
  });
  assert.equal(result.showMoney, true);
  assert.deepEqual(result.rows.map((row) => [row.name, row.orders, row.revenue, row.average]), [
    ["Glendale", 2, 400, 200],
    ["Pasadena", 1, 50, 50],
  ]);
});

test("a manager without money permission still sees order counts and no revenue", () => {
  const result = aggregateDistricts({
    period: "all",
    now,
    clients: [{ id: "a", name: "Анна", addressCity: "Glendale" }],
    orders: [{ id: "1", clientId: "a", createdAt: "2026-11-01T12:00:00Z", addressCity: "Glendale" }],
    revenueOf: () => 900,
    canSeeMoney: () => false,
  });
  assert.equal(result.showMoney, false);
  assert.equal(result.rows[0].orders, 1);
  assert.equal(result.rows[0].revenue, null);
  assert.equal(result.rows[0].average, null);
});

test("the default district period is twelve months", () => {
  const start = districtPeriodStart("12", now);
  assert.ok(start);
  assert.equal(start.getMonth(), now.getMonth());
  assert.equal(start.getFullYear(), now.getFullYear() - 1);
});
