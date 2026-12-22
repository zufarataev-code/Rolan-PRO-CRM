import assert from "node:assert/strict";
import test from "node:test";

import { kpNetMargin, projectConsumablesAllocation, smallConsumablesRate, supplyCountsInSmallPool } from "./kp-project-costs";

test("small consumables rate is three months of purchases divided by installed sq ft", () => {
  const rolling = smallConsumablesRate({ purchases: 900, installedSqft: 3000, manualRate: 0.15 });
  assert.equal(rolling.source, "rolling");
  assert.equal(rolling.rate, 0.3);
  assert.equal(projectConsumablesAllocation(rolling.rate, 500), 150);
  const thin = smallConsumablesRate({ purchases: 40, installedSqft: 20, manualRate: 0.15 });
  assert.equal(thin.source, "manual");
  assert.equal(thin.rate, 0.15);
});

test("silicone and electrical supplies stay out of the small-consumables pool", () => {
  assert.equal(supplyCountsInSmallPool({ name: "Салфетки", category: "cleaning" }), true);
  assert.equal(supplyCountsInSmallPool({ name: "Лезвия", category: "installation" }), true);
  assert.equal(supplyCountsInSmallPool({ name: "Силикон", category: "installation" }), false);
  assert.equal(supplyCountsInSmallPool({ name: "Блок питания", category: "electrical" }), false);
});

test("internal KP margin flags a project under 20%", () => {
  const ok = kpNetMargin({ price: 2000, film: 400, consumables: 150, labor: 300, commission: 100, extras: 40 });
  assert.equal(ok.direct, 990);
  assert.equal(ok.preTax, 1010);
  assert.equal(ok.tax, 252.5);
  assert.equal(ok.net, 757.5);
  assert.equal(ok.marginPct, 37.88);
  assert.equal(ok.redFlag, false);

  const flag = kpNetMargin({ price: 1000, film: 400, consumables: 150, labor: 250, commission: 50 });
  assert.equal(flag.marginPct, 11.25);
  assert.equal(flag.redFlag, true);
});
