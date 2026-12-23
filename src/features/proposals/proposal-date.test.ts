import assert from "node:assert/strict";
import test from "node:test";

import { formatProposalDate } from "./proposal-date";

test("a proposal date stays on the Los Angeles day after UTC midnight", () => {
  // 00:10 UTC on Dec 23 is still Dec 22 in Los Angeles.
  assert.equal(formatProposalDate("2026-12-23T00:10:00.000Z", "en"), "December 22, 2026");
  assert.equal(formatProposalDate("2026-12-23T00:10:00.000Z", "ru"), "22 декабря 2026 г.");
});

test("a missing proposal date stays unspecified", () => {
  assert.equal(formatProposalDate(null, "en"), "Not specified");
  assert.equal(formatProposalDate("not-a-date", "ru"), "не указано");
});
