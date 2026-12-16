import assert from "node:assert/strict";
import test from "node:test";

import { filmsForOffering, offeringsForDirection, readServiceMenu } from "./service-menu";
import { fastOrderQty, fastOrderRows } from "./quick-project";

test("the menu is the price list, without a cost, and a direction opens its services", () => {
  const menu = readServiceMenu({
    serviceOfferings: [
      { id: "sp", name: "Solar Prime", direction: "solar", unit: "sqft", pricePerSqft: 12, filmIds: ["f1"], active: true, installerRatePerSqft: 4 },
      { id: "off", name: "Old", direction: "solar", active: false },
    ],
    catalog: [
      { id: "f1", brand: "Rolan", model: "SP-15", category: "solar", archived: false, costPerSqft: 3 },
      { id: "gone", brand: "X", model: "Y", category: "solar", archived: true },
    ],
  });
  assert.equal(menu.offerings.length, 1);
  assert.equal("installerRatePerSqft" in (menu.offerings[0] as object), false);
  assert.deepEqual(offeringsForDirection(menu.offerings, "solar_film").map((item) => item.id), ["sp"]);
  assert.deepEqual(filmsForOffering(menu.films, menu.offerings[0]).map((item) => item.name), ["Rolan SP-15"]);
  const wash = readServiceMenu({
    serviceOfferings: [{ id: "wash", name: "Мойка", direction: "general", unit: "sqft", pricePerSqft: 2, noFilm: true, filmIds: ["f1"], active: true }],
  }).offerings[0];
  assert.equal(wash.noFilm, true);
  assert.deepEqual(wash.filmIds, []);
  assert.deepEqual(filmsForOffering(menu.films, wash), []);
});

test("a size the manager types becomes square feet on a quick line", () => {
  assert.equal(fastOrderQty({ unit: "sqft", qty: 0, widthIn: 36, heightIn: 48, count: 2 }), 24);
  const rows = fastOrderRows([{
    offeringId: "sp", offeringName: "Solar Prime", serviceId: "solar_film", label: "Rolan SP-15",
    unit: "sqft", qty: 0, unitPrice: 12, catalogId: "f1", widthIn: 36, heightIn: 48, count: 2,
  }]);
  const first = rows[0];
  assert.equal(first?.qty, 24);
  assert.equal(first?.price, 288);
  assert.equal(first && "quickProjectLine" in first && first.quickProjectLine, true);
  assert.equal(fastOrderRows([{ offeringId: "sil", offeringName: "Силикон", serviceId: "general_works", label: "Силикон", unit: "each", qty: 3, unitPrice: 40 }])[0]?.unit, "each");
});
