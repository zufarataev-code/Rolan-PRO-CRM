import assert from "node:assert/strict";
import test from "node:test";

import { calculateSuggestedDeposit } from "./policy";

test("the default deposit stays 10 percent and never more than $1000", () => {
  assert.equal(calculateSuggestedDeposit(2_920, "residential"), 292);
  assert.equal(calculateSuggestedDeposit(25_000, "residential"), 1_000);
  assert.equal(calculateSuggestedDeposit(12_000, "commercial"), 1_000);
});

test("a company rule can be lower, and a higher rule cannot pass the California ceiling", () => {
  assert.equal(calculateSuggestedDeposit(10_000, "residential", { percent: 5, capUsd: 400 }), 400);
  assert.equal(calculateSuggestedDeposit(20_000, "residential", { percent: 50, capUsd: 5_000 }), 1_000);
  assert.equal(calculateSuggestedDeposit(8_000, "residential", { percent: 50, capUsd: 5_000 }), 800);
});
