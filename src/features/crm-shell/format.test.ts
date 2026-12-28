import assert from "node:assert/strict";
import test from "node:test";

import { money, moneyExact } from "./format";

test("a negative dollar amount puts the minus before the dollar", () => {
  assert.equal(money(-2146), "−$2\u00a0146");
  assert.equal(money(2146), "$2\u00a0146");
  assert.equal(moneyExact(-2146.5), "−$2\u00a0146,50");
});
