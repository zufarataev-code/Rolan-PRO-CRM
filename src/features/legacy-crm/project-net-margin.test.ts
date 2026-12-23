import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { marginGuardBlocksSale, projectNetMargin } from "./project-net-margin";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");

test("price $1,000 and direct costs $700 leave 22.5% after 25% tax", () => {
  const result = projectNetMargin({ price: 1000, film: 700 });
  assert.equal(result.preTax, 300);
  assert.equal(result.tax, 75);
  assert.equal(result.net, 225);
  assert.equal(result.marginPct, 22.5);
  assert.equal(result.redFlag, false);
});

test("price $1,000 and direct costs $760 leave 18% and raise the red flag", () => {
  const result = projectNetMargin({ price: 1000, film: 400, consumables: 60, labor: 250, commission: 50 });
  assert.equal(result.directCosts, 760);
  assert.equal(result.preTax, 240);
  assert.equal(result.tax, 60);
  assert.equal(result.net, 180);
  assert.equal(result.marginPct, 18);
  assert.equal(result.redFlag, true);
});

test("tax is not charged when direct costs meet or exceed the price", () => {
  const result = projectNetMargin({ price: 1000, labor: 1000 });
  assert.equal(result.preTax, 0);
  assert.equal(result.tax, 0);
  assert.equal(result.net, 0);
  assert.equal(result.redFlag, true);
});

test("the sale stays open while the guard is off, and while the owner has approved", () => {
  const red = projectNetMargin({ price: 1000, film: 760 });
  assert.equal(marginGuardBlocksSale(false, red, null), false);
  assert.equal(marginGuardBlocksSale(true, red, null), true);
  assert.equal(marginGuardBlocksSale(true, red, "approved"), false);
  const ok = projectNetMargin({ price: 1000, film: 700 });
  assert.equal(marginGuardBlocksSale(true, ok, null), false);
});

test("tax and floor come from settings when they are passed in", () => {
  const result = projectNetMargin({ price: 1000, film: 700, taxPct: 10, floorPct: 30 });
  assert.equal(result.tax, 30);
  assert.equal(result.net, 270);
  assert.equal(result.marginPct, 27);
  assert.equal(result.redFlag, true);
});

test("the live guard stays off until the owner turns it on", () => {
  assert.match(stages, /function marginGuardEnabled\(\)/);
  assert.match(stages, /db\.settings\?\.automations\?\.marginFlag === true/);
});
