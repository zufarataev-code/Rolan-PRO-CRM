import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { uniqueAccountIds, type ConnectedAccount } from "./unique-accounts";

const first: ConnectedAccount = { accountId: "bmo-1", institutionId: "ins_1", institution: "BMO", mask: "1111", type: "depository", subtype: "checking", name: "Business Checking", status: "active", updatedAt: "2026-12-24T13:00:00Z", connectedAt: "2026-12-02T00:00:00Z" };
const second: ConnectedAccount = { ...first, accountId: "bmo-2", updatedAt: "2026-12-24T13:05:00Z", connectedAt: "2026-12-10T00:00:00Z" };
const savings: ConnectedAccount = { ...first, accountId: "bmo-3", mask: "2222", subtype: "savings", name: "Savings" };

test("a bank connected twice is counted once, and the first connection stays", () => {
  assert.deepEqual([...uniqueAccountIds([first, savings, second])], ["bmo-1", "bmo-3"]);
  assert.deepEqual([...uniqueAccountIds([second, first])], ["bmo-1"], "the order of the list changes nothing");
});

test("a copy that lost its sign-in or is days behind gives way to the working one", () => {
  assert.deepEqual([...uniqueAccountIds([{ ...first, status: "login_required" }, second])], ["bmo-2"]);
  assert.deepEqual([...uniqueAccountIds([{ ...first, updatedAt: "2026-12-20T13:00:00Z" }, second])], ["bmo-2"]);
});

test("different accounts are never merged", () => {
  const chase = { ...first, accountId: "chase", institutionId: "ins_2", institution: "Chase" };
  const card = { ...first, accountId: "card", type: "credit", subtype: "credit card" };
  const noDigits = [{ ...first, accountId: "a", mask: null }, { ...first, accountId: "b", mask: null }];
  assert.equal(uniqueAccountIds([first, chase, card, ...noDigits]).size, 5);
});

test("the bank page and the money summary both take only the accounts that count", () => {
  const service = readFileSync("src/features/bank/service.ts", "utf8");
  assert.match(service, /async function countedConnections\(/);
  for (const name of ["bankOverview", "bankMoney"]) {
    const start = service.indexOf(`export async function ${name}(`);
    assert.ok(start > 0, name);
    assert.match(service.slice(start, start + 700), /countedConnections\(/, name);
  }
});
