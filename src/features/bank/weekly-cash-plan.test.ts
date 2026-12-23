import test from "node:test";
import assert from "node:assert/strict";
import { weeklyCashPlan } from "./weekly-cash-plan";
const values = { availableCash: 10000, pendingDebitNotInAvailable: 500, obligations14Days: 3000, taxTarget: 2000, taxesPaid: 500, taxCashReserved: 400, buffer: 1000 };
test("weekly plan protects all tax cash exactly once and doesn't double subtract paid taxes", () => {
  assert.deepEqual(weeklyCashPlan(values, true), { headroom: 4000, shortfall: 0, additionalTax: 1100, protectedTax: 1500, taxRemaining: 1500 });
});
test("missing or unverified inputs do not produce a safe payout", () => {
  assert.equal(weeklyCashPlan(values, false), null);
  assert.equal(weeklyCashPlan({...values, taxTarget: null}, true), null);
  assert.equal(weeklyCashPlan({...values, buffer: -10}, true), null);
  assert.equal(weeklyCashPlan({...values, availableCash: NaN}, true), null);
});
test("shortfall blocks payout and existing excess reserves are not released", () => {
  assert.deepEqual(weeklyCashPlan({...values, availableCash: 1000, taxesPaid: 3000}, true), { headroom: 0, shortfall: 3900, additionalTax: 0, protectedTax: 400, taxRemaining: 0 });
});
