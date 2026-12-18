import assert from "node:assert/strict";
import test from "node:test";

import { normalizeScopeOptions, scopeSettingsOf, scopeSummary, scopeTotalForRooms, scopeTotals, type ScopeItem } from "./scope-pricing";

// Owner, 2026-12-18 (call): «Если они берут все, они получают скидку. Если они берут что-то меньше, то скидка
// уходит и цена возрастает»; «разница, должна быть отдельная строка с разницей».
const items = (facade = true): ScopeItem[] => [
  { room_name: "Living room", line_price: 1000, is_optional: false, client_selected: true },
  { room_name: "Facade", line_price: 500, is_optional: false, client_selected: facade },
  { room_name: null, line_price: 100, is_optional: false, client_selected: true },
  { room_name: null, line_price: 40, is_optional: true, client_selected: false },
];
const tenPercent = scopeSettingsOf({ scope_discount_percent: 10, scope_options: [{ label: "Without the facade", rooms: ["Living room"] }] });

test("the whole scope gets the discount; taking a room out drops it", () => {
  assert.deepEqual(scopeTotals(items(), tenPercent), { base: 1600, full: true, discount: 160, total: 1440 });
  assert.deepEqual(scopeTotals(items(false), tenPercent), { base: 1100, full: false, discount: 0, total: 1100 });
});

test("an amount discount never goes below zero; percent wins over amount and stops at 90%", () => {
  const amount = scopeSettingsOf({ scope_discount_amount: 5000 });
  assert.equal(scopeTotals(items(), amount).total, 0);
  const both = scopeSettingsOf({ scope_discount_percent: 150, scope_discount_amount: 100 });
  assert.equal(both?.discountPercent, 90);
  assert.equal(both?.discountAmount, null);
  assert.equal(scopeSettingsOf({}), null, "no discount and no variants: the КП stays as before");
});

test("the client's page: the whole scope, each variant with its difference, and the current pick", () => {
  const summary = scopeSummary(items(), tenPercent)!;
  assert.deepEqual(summary.whole, { price_before: 1600, discount: 160, total: 1440 });
  assert.deepEqual(summary.rooms.map((room) => [room.key, room.room_name, room.amount]), [["r0", "Living room", 1000], ["r1", "Facade", 500]]);
  assert.equal(summary.options[0].total, 1100);
  assert.equal(summary.options[0].difference, -340, "the variant is $340 less, but the facade and the $160 discount are gone");
  assert.equal(summary.options[0].discount_lost, 160);
  assert.equal(summary.current.total, 1440);
  assert.equal(summary.current.difference, 0);
  assert.equal(scopeTotalForRooms(items(), tenPercent, ["Facade"]).total, 600);
});

test("named variants are cleaned: a label, rooms without repeats, six at most", () => {
  const options = normalizeScopeOptions([
    { label: " A ", rooms: ["X", "X", ""] },
    { label: "", rooms: ["Y"] },
    { label: "No rooms", rooms: [] },
    ...Array.from({ length: 8 }, (_, i) => ({ label: `V${i}`, rooms: ["Z"] })),
  ]);
  assert.deepEqual(options[0], { label: "A", rooms: ["X"] });
  assert.ok(options.length <= 6);
});

test("a КП without rooms takes no whole-scope discount (the client page shows none)", () => {
  const roomless: ScopeItem[] = [{ room_name: null, line_price: 1000, is_optional: false, client_selected: true }];
  assert.deepEqual(scopeTotals(roomless, tenPercent), { base: 1000, full: false, discount: 0, total: 1000 });
  assert.equal(scopeSummary(roomless, tenPercent), null);
});
