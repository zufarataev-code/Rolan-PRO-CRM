import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { proposalScenarioTotals } from "./scenario-totals";

// TEST DATA after the owner's call, 2026-12-28 (Roger's kind of house, not his live project).
const solar = { service_type: { service_code: "SOLAR_FILM" } };
const smart = { service_type: { service_code: "SMART_FILM" } };
const kitchen = (option: string, extra: Record<string, unknown> = {}) => ({ choice_group: "line:kitchen", choice_option: `line:kitchen:${option}`, choice_label: "Kitchen", ...extra });
const items = [
  { proposal_item_id: "rooms", ...solar, item_kind: "film", line_price: 5363.7, client_selected: true, dynamic_fields: { promo_sqft: 357.58, promo_per_sqft: 12 } },
  { proposal_item_id: "k-smart", ...smart, item_kind: "film", line_price: 2757.95, client_selected: true, dynamic_fields: kitchen("a", { choice_title: "Smart Prime Imperial 85, ready to switch", promo_sqft: 42.43, promo_per_sqft: 45 }) },
  { proposal_item_id: "k-zone", ...smart, item_kind: "service", line_price: 100, client_selected: true, dynamic_fields: kitchen("a", { smart_role: "zone" }) },
  { proposal_item_id: "k-elec", ...smart, item_kind: "service", line_price: 1000, client_selected: true, dynamic_fields: kitchen("a", { smart_role: "electrical" }) },
  { proposal_item_id: "k-block", ...smart, item_kind: "service", line_price: 500, client_selected: true, dynamic_fields: kitchen("a", { smart_role: "block" }) },
  { proposal_item_id: "k-switch", ...smart, item_kind: "service", line_price: 0, client_selected: true, dynamic_fields: kitchen("a", { smart_role: "switch" }) },
  { proposal_item_id: "k-plain", ...solar, item_kind: "film", line_price: 636.45, client_selected: false, dynamic_fields: kitchen("b", { choice_title: "Prime Silver 15", promo_sqft: 42.43, promo_per_sqft: 12 }) },
];
const offer = { active: true, promo_discount: 1921.34, discount_percent: null, discount_amount: null, by_line: true, line_promo_per_sqft: 12 };

test("Roger's layout: rooms with solar film, the kitchen both ways, two project totals with the promo", () => {
  const totals = proposalScenarioTotals(items, offer);
  assert.ok(totals);
  assert.deepEqual(totals.base, { label: "Rooms with solar film", total: 5363.7 });
  assert.equal(totals.choice.label, "Kitchen");
  assert.deepEqual(totals.choice.smart, { title: "Smart Prime Imperial 85, ready to switch", total: 4357.95 });
  assert.deepEqual(totals.choice.plain, { title: "Prime Silver 15", total: 636.45 });
  assert.deepEqual(totals.withSmart, { before: 9721.65, discount: 1921.34, after: 7800.31 });
  assert.deepEqual(totals.withoutSmart, { before: 6000.15, discount: 1200.03, after: 4800.12 });
});

test("the totals do not depend on which option the client picked", () => {
  const flipped = items.map((item) => (item.dynamic_fields as any).choice_group ? { ...item, client_selected: !item.client_selected } : item);
  const totals = proposalScenarioTotals(flipped, offer);
  assert.deepEqual(totals?.withSmart.after, 7800.31);
  assert.deepEqual(totals?.withoutSmart.after, 4800.12);
});

test("after the promo ends both totals show the regular price", () => {
  const totals = proposalScenarioTotals(items, { ...offer, active: false });
  assert.deepEqual(totals?.withSmart, { before: 9721.65, discount: 0, after: 9721.65 });
});

test("a КП without a smart-or-plain room keeps its usual layout", () => {
  assert.equal(proposalScenarioTotals(items.filter((item) => !String(item.proposal_item_id).startsWith("k-")), offer), null);
});

test("the client page shows the two totals and folds $0 smart lines into «Included»", () => {
  const view = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.match(view, /<ProposalScenarioTotals totals=\{scenarioTotals\}/);
  assert.match(view, /promoLineDollars\(item, clientOffer\.line_promo_per_sqft\)/);
  const groups = readFileSync("src/components/proposal-choice-groups.tsx", "utf8");
  assert.match(groups, /Included: /);
  const block = readFileSync("src/components/proposal-scenario-totals.tsx", "utf8");
  assert.match(block, /Total Project with smart film/);
  assert.match(block, /Total Project without smart film/);
});
