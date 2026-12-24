import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  bundleClientAmount,
  bundleComponentsOf,
  bundleFilmComponent,
  bundleListPrice,
  bundlePayroll,
  bundleShowBreakdown,
  foldBundleKpItems,
  isBundleOffering,
  type BundleOffering,
} from "./service-bundle";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const film: BundleOffering = { id: "film12", name: "Установка плёнки 12 mil", unit: "sqft", pricePerSqft: 15, installerRatePerSqft: 3 };
const siliconeSqft: BundleOffering = { id: "sil-sqft", name: "Силикон", unit: "sqft", pricePerSqft: 5, installerRatePerSqft: 1.5 };
const siliconeLft: BundleOffering = { id: "sil-lft", name: "Силикон", unit: "lft", pricePerSqft: 5, installerRatePerSqft: 1.5 };
const a1: BundleOffering = {
  id: "a1",
  name: "A1 Защитная плёнка Safety Saf-12 mil",
  unit: "sqft",
  pricePerSqft: 20,
  bundle: true,
  bundleComponents: [{ offeringId: "film12", clientPrice: 15 }, { offeringId: "sil-sqft", clientPrice: 5 }],
};

test("an ordinary service is not a bundle until the flag is on", () => {
  assert.equal(isBundleOffering({ id: "plain", pricePerSqft: 14 }), false);
  assert.equal(isBundleOffering({ id: "a1", includes: ["sil"] } as BundleOffering), false);
  assert.equal(isBundleOffering(a1), true);
});

test("A1 list price is the sum of its component prices", () => {
  assert.equal(bundleListPrice(a1, [a1, film, siliconeSqft]), 20);
  assert.deepEqual(bundleComponentsOf(a1, [a1, film, siliconeSqft]).map((row) => [row.offeringId, row.clientPrice, row.unit]), [
    ["film12", 15, "sqft"],
    ["sil-sqft", 5, "sqft"],
  ]);
});

test("A1 on 100 sq ft is $2,000 to the client: $1,500 film + $500 silicone", () => {
  const rows = bundleComponentsOf(a1, [a1, film, siliconeSqft]);
  const filmAmount = bundleClientAmount(rows[0], 100);
  const siliconeAmount = bundleClientAmount(rows[1], 100);
  assert.equal(filmAmount, 1500);
  assert.equal(siliconeAmount, 500);
  assert.equal(filmAmount + siliconeAmount, 2000);
});

test("silicone sold by linear foot keeps its own quantity; the bundle total is not forced onto sq ft", () => {
  const mixed: BundleOffering = { ...a1, bundleComponents: [{ offeringId: "film12", clientPrice: 15 }, { offeringId: "sil-lft", clientPrice: 5 }] };
  assert.equal(bundleFilmComponent(mixed, [mixed, film, siliconeLft])?.clientPrice, 15);
  assert.equal(bundleListPrice(mixed, [mixed, film, siliconeLft]), 15);
  assert.equal(bundleClientAmount(bundleComponentsOf(mixed, [mixed, film, siliconeLft])[1], 80), 400);
});

test("payroll is per component: quantity × piece rate × complexity, split among that component's crew", () => {
  const rows = bundleComponentsOf(a1, [a1, film, siliconeSqft]);
  assert.deepEqual(bundlePayroll(rows[0], 100, 1, 2), { total: 300, each: 150, crew: 2, coefficient: 1 });
  assert.deepEqual(bundlePayroll(rows[1], 100, 1, 1), { total: 150, each: 150, crew: 1, coefficient: 1 });
  assert.equal(bundlePayroll(rows[0], 100, 1.2, 2).each, 180);
});

test("KP shows one combined A1 line unless the breakdown toggle is on", () => {
  const items = [
    { title_en: "A1", line_price: 1500, description_en: "100 sq ft", dynamic_fields: { offering_id: "a1", bundle_film_amount: 1500 } },
    { title_en: "Silicone edge sealing", line_price: 500, dynamic_fields: { offering_id: "sil-sqft", bundle_parent: "a1" } },
  ];
  assert.equal(bundleShowBreakdown({}, {}), false);
  const combined = foldBundleKpItems(items, false);
  assert.equal(combined.length, 1);
  assert.equal(combined[0].line_price, 2000);
  assert.match(String(combined[0].description_en), /Silicone edge sealing/);
  const split = foldBundleKpItems(items, true);
  assert.equal(split.length, 2);
  assert.equal(split[0].line_price, 1500);
  assert.equal(split[1].line_price, 500);
});

test("bundle expansion stays off until the owner turns it on", () => {
  assert.match(stages, /function bundleServicesOn\(\)/);
  assert.match(stages, /db\.settings\?\.automations\?\.bundleServices === true/);
});
