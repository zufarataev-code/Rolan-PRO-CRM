import assert from "node:assert/strict";
import test from "node:test";

import { clientPromoOffer, clientScenarioTotal, normalizePromoOffer, offerForSelection, promoSelectedTotal } from "./promo-offer";

// Test numbers after the owner's call, 2026-12-28 (Roger's kind of house, not his live project):
// rooms with solar film 357.58 sq ft at $15, promo $12; the kitchen 42.43 sq ft either smart at $65 (promo $45)
// with the zone $100, the electrical $1,000 and the smart block with voice and switch $500, or plain film at $15.
const rooms = { line_price: 5363.7, client_selected: true, dynamic_fields: { promo_sqft: 357.58, promo_per_sqft: 12 } };
const kitchenSmart = { line_price: 2757.95, client_selected: true, dynamic_fields: { promo_sqft: 42.43, promo_per_sqft: 45, choice_option: "kitchen:a" } };
const smartExtras = [
  { line_price: 100, client_selected: true, dynamic_fields: { smart_role: "zone" } },
  { line_price: 1000, client_selected: true, dynamic_fields: { smart_role: "electrical" } },
  { line_price: 500, client_selected: true, dynamic_fields: { smart_role: "block" } },
];
const kitchenPlain = { line_price: 636.45, client_selected: false, dynamic_fields: { promo_sqft: 42.43, promo_per_sqft: 12, choice_option: "kitchen:b" } };
const offer = normalizePromoOffer({ film: "Solar film", base_per_sqft: 15, promo_per_sqft: 12, by_line: true, discount: 3002.88, days: 3 });

test("each direction keeps its own promo price: solar $15 → $12, smart $65 → $45", () => {
  assert.ok(offer?.by_line);
  const withSmart = offerForSelection(offer, [rooms, kitchenSmart, ...smartExtras, kitchenPlain]);
  assert.equal(withSmart?.discount, 1921.34, "solar rooms $1,072.74 off and smart kitchen $848.60 off, never smart at $12");
  assert.equal(promoSelectedTotal(9721.65, withSmart, true), 7800.31);
});

test("the client picks plain film for the kitchen: the promo follows the pick", () => {
  const picked = [rooms, { ...kitchenSmart, client_selected: false }, ...smartExtras.map((item) => ({ ...item, client_selected: false })), { ...kitchenPlain, client_selected: true }];
  const withoutSmart = offerForSelection(offer, picked);
  assert.equal(withoutSmart?.discount, 1200.03);
  assert.equal(promoSelectedTotal(6000.15, withoutSmart, true), 4800.12);
});

test("two totals for the client page: Total Project with smart and without smart", () => {
  const client = clientPromoOffer(offerForSelection(offer, [rooms, kitchenSmart, ...smartExtras, kitchenPlain]), { sent_at: new Date() }, 9721.65);
  assert.equal(client?.active, true);
  assert.equal(client?.total, 7800.31);
  assert.ok(client?.by_line);
  assert.deepEqual(clientScenarioTotal([rooms, kitchenSmart, ...smartExtras], client), { before: 9721.65, discount: 1921.34, after: 7800.31 });
  assert.deepEqual(clientScenarioTotal([rooms, kitchenPlain], client), { before: 6000.15, discount: 1200.03, after: 4800.12 });
});

test("an old single-rate offer still works as before", () => {
  const old = normalizePromoOffer({ base_per_sqft: 35, promo_per_sqft: 19, discount: 500, days: 3 });
  assert.equal(old?.by_line, false);
  assert.equal(offerForSelection(old, [rooms])?.discount, 500);
});
