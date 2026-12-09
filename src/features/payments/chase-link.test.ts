import assert from "node:assert/strict";
import test from "node:test";

import { normalizeChasePaymentLink } from "./chase-link";
import { calculatePaymentAmount, isCardMethod, PAYMENT_METHODS } from "./policy";
import { chaseLinkReady, depositBaseAmount } from "./public-options";

// Owner, 2026-12-08: «Давай подключим чейз для приема платежей».
test("a Chase link carries the same 3% card fee as Stripe; Zelle and wire have none", () => {
  assert.equal(isCardMethod(PAYMENT_METHODS.CHASE_LINK), true);
  assert.equal(calculatePaymentAmount(500, PAYMENT_METHODS.CHASE_LINK).processing_fee, calculatePaymentAmount(500, PAYMENT_METHODS.PAYMENT_SYSTEM).processing_fee);
  assert.equal(calculatePaymentAmount(500, PAYMENT_METHODS.CHASE_LINK).payable_amount, 515);
  assert.equal(calculatePaymentAmount(500, PAYMENT_METHODS.ZELLE).payable_amount, 500);
});

test("only https links on Chase's own domain are accepted", () => {
  assert.deepEqual(normalizeChasePaymentLink(" https://pay.chase.com/abc?id=1 "), { ok: true, url: "https://pay.chase.com/abc?id=1" });
  assert.equal(normalizeChasePaymentLink("https://chase.com/x").ok, true);
  for (const bad of [
    "", "pay.chase.com/abc", "http://pay.chase.com/abc", "https://chase.com.evil.example/x", "https://evilchase.com/x",
    "https://user:pw@pay.chase.com/x", "https://pay.chase.com:8443/x", "javascript:alert(1)", `https://pay.chase.com/${"a".repeat(2001)}`, 42,
  ]) {
    assert.equal(normalizeChasePaymentLink(bad).ok, false, String(bad).slice(0, 60));
  }
});

test("the client sees the Chase link only while it was made for today's exact sum", () => {
  assert.equal(chaseLinkReady("https://pay.chase.com/x", "515.00", 515), true);
  assert.equal(chaseLinkReady("https://pay.chase.com/x", "515.00", 618), false, "the deposit changed: the old link is hidden");
  assert.equal(chaseLinkReady(null, "515.00", 515), false);
  assert.equal(chaseLinkReady("https://pay.chase.com/x", null, 515), false);
});

test("one deposit rule for every method: a custom deposit stays within the legal cap", () => {
  assert.equal(depositBaseAmount({ selected_total_amount: "8000", property_type: "residential", deposit: null }), 800);
  assert.equal(depositBaseAmount({ selected_total_amount: "8000", property_type: "residential", deposit: { amount: "600", payment_reference: null, status: "pending" } }), 600);
  assert.ok(depositBaseAmount({ selected_total_amount: "8000", property_type: "residential", deposit: { amount: "5000", payment_reference: "custom", status: "pending" } }) <= 1000);
});
