import assert from "node:assert/strict";
import test from "node:test";
import { categorizationText, categorizeTransaction, rulePatternFor } from "./categories";

test("explicit outgoing overdraft fees are bank fees even when merchant is advertising or fuel", () => {
  const fixtures = [
    { name: "OVERDRAFT FEE FOR A $25 CARD PURCHASE - DETAILS: FACEBK SAMPLE", merchant_name: "Facebook", amount: 34 },
    { name: "Overdraft fee for a recurring card purchase - details Spectrum Mobile", merchant_name: "Spectrum Mobile", amount: 34 },
    { name: "OVERDRAFT FEE FOR A PURCHASE - DETAILS: SHELL SAMPLE", merchant_name: "Shell", amount: 34 },
  ];
  const learned = [
    { rule_id: "merchant-ad", direction: "out", pattern: "facebook", category_code: "ADVERTISING" },
    { rule_id: "merchant-fuel", direction: "out", pattern: "shell", category_code: "FUEL" },
  ];
  for (const input of fixtures) {
    assert.deepEqual(categorizeTransaction(input, learned), { category_code: "BANK_FEES", review_status: "auto", rule_id: null });
    assert.equal(categorizationText(input), "overdraft fee for");
    assert.equal(rulePatternFor(input), "overdraft fee for");
  }
});

test("the original merchant purchase and a fee are independent; a remembered fee rule cannot catch the purchase", () => {
  const rule = { rule_id: "fee", pattern: "overdraft fee for", category_code: "BANK_FEES", direction: "out" };
  assert.equal(categorizeTransaction({ name: "FACEBK SAMPLE", merchant_name: "Facebook", amount: 25 }, [rule]).category_code, "ADVERTISING");
  assert.equal(categorizeTransaction({ name: "SHELL SAMPLE", amount: 25 }, [rule]).category_code, "FUEL");
  assert.notEqual(categorizeTransaction({ name: "OVERDRAFT FEE FOR A PURCHASE - REFUND", amount: -34 }, [rule]).category_code, "BANK_FEES");
});
