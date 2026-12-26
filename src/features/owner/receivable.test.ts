import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { orderClientOwes, orderPaidBeforeCrm, proposalBalanceDue } from "./receivable";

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

test("an old TintWiz order is paid before the CRM, the same in the CRM and on the server", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = html.indexOf("const OLD_ORDERS_PAID_BEFORE");
  const crm: any = vm.createContext({});
  vm.runInContext(html.slice(start, html.indexOf("\n}", start) + 2), crm);
  const old = { _importSource: "wiz", status: "installation_done", installationDoneAt: "2026-11-06T17:00:00.000Z" };
  const cases: [Record<string, any>, boolean][] = [
    [old, true],
    [{ ...old, status: "completed", installationDoneAt: null, installationAt: "2026-01-15" }, true],
    [{ ...old, installationDoneAt: null, createdAt: "2026-10-28T18:00:00Z" }, true],
    [{ ...old, installationDoneAt: "2026-12-01T07:30:00.000Z" }, true],
    [{ ...old, installationDoneAt: "2026-12-01T08:00:00.000Z" }, false],
    [{ ...old, installationDoneAt: null, installationAt: "2026-12-01" }, false],
    [{ ...old, installationDoneAt: null }, false],
    [{ ...old, oldOrderStillOwed: { at: "2026-12-26", by: "owner" } }, false],
    [{ ...old, status: "installation_scheduled" }, false],
    [{ ...old, _importSource: undefined, importedFrom: "tintwiz" }, false],
  ];
  for (const [order, paid] of cases) {
    assert.equal(orderPaidBeforeCrm(order), paid, JSON.stringify(order));
    assert.equal(crm.orderPaidBeforeCrm(order), paid, `CRM ${JSON.stringify(order)}`);
  }
});

test("a published КП is owed only after the client approves it or pays its deposit", () => {
  const due = (status: string, paidDeposit = 0) => proposalBalanceDue({ status, total: 1000, paidDeposit });
  for (const status of ["draft", "sent", "client_updated", "expired", "superseded", "cancelled"]) assert.equal(due(status), 0, status);
  assert.equal(due("approved"), 1000);
  assert.equal(due("agreement_signed", 100), 900);
  assert.equal(due("sent", 100), 900);
  assert.equal(due("approved", 1000), 0);
});
