import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { orderClientOwes, proposalBalanceDue } from "./receivable";

test("the server's rule names the same agreed statuses as the CRM's own", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const list = html.match(/^const PROJECT_PROPOSAL_ACCEPTED_STATUSES = \[([\s\S]*?)\];/m)![1].match(/'([a-z_]+)'/g)!.map((item) => item.slice(1, -1));
  for (const status of list) assert.equal(orderClientOwes({ status }, 0), true, status);
  for (const status of ["new", "consultation_scheduled", "measurement_scheduled", "measurement_done", "proposal_sent"]) assert.equal(orderClientOwes({ status }, 0), false, status);
});

test("money, a deposit or an online signature is the client's yes; a cancelled project owes nothing", () => {
  assert.equal(orderClientOwes({ status: "measurement_done" }, 3700), true);
  assert.equal(orderClientOwes({ status: "proposal_sent", depositReceived: true }, 0), true);
  assert.equal(orderClientOwes({ status: "proposal_sent", kpOnline: { signedAt: "2026-12-20" } }, 0), true);
  assert.equal(orderClientOwes({ status: "proposal_sent", kpOnline: { signedAt: null }, projectEstimateApprovedAt: "2026-12-20" }, 0), false);
  assert.equal(orderClientOwes({ status: "cancelled" }, 500), false);
});

test("a published КП is owed only after the client approves it or pays its deposit", () => {
  const due = (status: string, paidDeposit = 0) => proposalBalanceDue({ status, total: 1000, paidDeposit });
  for (const status of ["draft", "sent", "client_updated", "expired", "superseded", "cancelled"]) assert.equal(due(status), 0, status);
  assert.equal(due("approved"), 1000);
  assert.equal(due("agreement_signed", 100), 900);
  assert.equal(due("sent", 100), 900);
  assert.equal(due("approved", 1000), 0);
});
