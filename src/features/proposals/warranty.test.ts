import assert from "node:assert/strict";
import test from "node:test";

import { proposalWarranty, warrantyBig, warrantyLine } from "./warranty";

// Owner, 2026-12-21: «второе коммерческое предложение с выбором другой плёнки, другое наполнение».
test("a second КП with a 2-year warranty shows 2 years; without one the page keeps its usual text", () => {
  const own = proposalWarranty({ warranty_years: 2, warranty_note: "Covers the film and the installation." });
  assert.deepEqual(own, { years: 2, note: "Covers the film and the installation." });
  assert.deepEqual(warrantyBig(own), { en: "2 years", ru: "2 года" });
  assert.equal(warrantyLine(own)?.en, "2-year warranty. Covers the film and the installation.");
  assert.equal(proposalWarranty({ warranty_years: null, warranty_note: null }), null);
  assert.equal(proposalWarranty(null), null);
  assert.equal(warrantyBig(null), null);
  assert.equal(warrantyLine(null), null);
});

test("the warranty takes whole years 1–25 only; a bad value falls back to the usual text", () => {
  assert.equal(proposalWarranty({ warranty_years: 0 }), null);
  assert.equal(proposalWarranty({ warranty_years: 30 }), null);
  assert.equal(proposalWarranty({ warranty_years: 2.5 }), null);
  assert.deepEqual(warrantyBig(proposalWarranty({ warranty_years: 1 })), { en: "1 year", ru: "1 год" });
  assert.deepEqual(warrantyBig(proposalWarranty({ warranty_years: 5 })), { en: "5 years", ru: "5 лет" });
});
