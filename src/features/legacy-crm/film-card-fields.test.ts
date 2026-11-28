import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-11-13 and 2026-11-28: a film card has no purchase price, installer rate or waste —
// purchase comes with the roll, the rate from the direction, waste from the cut plan.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("«Новая модель плёнки» asks only what belongs to the film", () => {
  assert.doesNotMatch(html, /id="ncat-cost"|id="ncat-rate"|id="ncat-waste"/);
  assert.match(html, /retailPerSqft: num\('ncat-retail', 10\), costPerSqft: null, installerRatePerSqft: null, wastePct: 0,/);
});

test("the catalog table has no purchase or waste columns", () => {
  assert.doesNotMatch(html, /updateCatalogItem\('\$\{c\.id\}','costPerSqft'/);
  assert.doesNotMatch(html, /updateCatalogItem\('\$\{c\.id\}','wastePct'/);
});
