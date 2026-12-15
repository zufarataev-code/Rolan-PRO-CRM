import assert from "node:assert/strict";
import test from "node:test";

import { costBreakdown, filmShortage, preTaxMargin, priceNeedsOwnerApproval, shortagePurchaseDraft, windowFilmSqft } from "./completed-economics";

test("window sizes become film square feet", () => {
  assert.equal(windowFilmSqft([{ widthIn: 36, heightIn: 48, qty: 2 }]), 24);
});

test("a shortage is the missing film, and the purchase stays a draft until the flag is on", () => {
  assert.equal(filmShortage(24, 10), 14);
  assert.equal(filmShortage(10, 24), 0);
  const held = shortagePurchaseDraft(14, 2.5, false);
  assert.equal(held.create, false);
  assert.equal(held.total, 35);
  assert.equal(shortagePurchaseDraft(14, 2.5, true).create, true);
});

test("margin is pre-tax and a price under 20 percent needs the owner", () => {
  assert.equal(Math.round(preTaxMargin(1000, 700) * 100), 30);
  assert.equal(priceNeedsOwnerApproval(1000, 850), true);
  assert.equal(priceNeedsOwnerApproval(1000, 800), false);
  assert.deepEqual(costBreakdown([{ label: "Плёнка", amount: 100 }, { label: "Монтаж", amount: 50.126 }]).total, 150.13);
});
