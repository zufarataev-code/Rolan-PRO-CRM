import assert from "node:assert/strict";
import test from "node:test";

import { payoutHoldReason } from "./payout-guard";

const signed = { actSignedAt: "2026-12-01T18:00:00.000Z", status: "completed", paidAt: "2026-12-01T19:00:00.000Z" };

test("installer piece pay waits for the signed act", () => {
  assert.equal(payoutHoldReason({ status: "installation_done" }, "per_sqft"), "акт не подписан");
  assert.equal(payoutHoldReason(signed, "fixed_per_job"), null);
  assert.equal(payoutHoldReason(signed, "commission"), null);
});

test("a project bonus waits for the act, a closed project, and payment", () => {
  assert.equal(payoutHoldReason({ status: "installation_done", paidAt: "2026-12-01" }, "bonus"), "акт не подписан");
  assert.equal(payoutHoldReason({ actSignedAt: "2026-12-01", paidAt: "2026-12-01" }, "bonus"), "проект не закрыт");
  assert.equal(payoutHoldReason({ actSignedAt: "2026-12-01", status: "completed" }, "bonus"), "проект не оплачен");
  assert.equal(payoutHoldReason(signed, "bonus"), null);
});

test("a company bonus and the weekly minimum are not held here", () => {
  assert.equal(payoutHoldReason(null, "bonus"), null);
  assert.equal(payoutHoldReason({ status: "new" }, "weekly_minimum"), null);
  assert.equal(payoutHoldReason(null, "salary"), null);
});
