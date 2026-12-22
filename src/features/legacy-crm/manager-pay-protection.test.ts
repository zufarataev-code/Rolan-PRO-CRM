import assert from "node:assert/strict";
import test from "node:test";

import { managerPaySettingsForViewer, protectManagerPay } from "./manager-pay-protection";

const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const january = { since: "2027-01", baseSalary: 1500, pct: 5, metPct: 7, plan: 50000 };
const stored = (managerPay?: object): any => ({
  settings: { company: "Test", ...(managerPay ? { managerPay } : {}) },
  users: [{ id: "m1", payConfig: { type: "commission", commissionPct: 5, profitTerms: [january] } }, { id: "m2", payConfig: { type: "commission" } }],
  orders: [
    { id: "a", managerId: "m1", extraExpenses: [{ id: "e1", amount: 300, fault: "manager" }, { id: "e2", amount: 50 }] },
    { id: "b", managerId: "m2", costsReviewed: { at: "2027-01-05T12:00:00Z" }, extraExpenses: [{ id: "e3", amount: 70 }] },
  ],
});

/** What a manager could try to change in his own favour, with an ordinary edit beside it. */
function edited(current: any) {
  const next = copy(current);
  next.settings.managerPay = { holdWithoutCosts: false, faultOwnerOnly: false };
  next.users[0].payConfig.profitTerms = [{ ...january, baseSalary: 9000 }];
  next.users[1].payConfig.profitTerms = [january];
  next.orders[0].costsReviewed = { at: "2027-01-20T12:00:00Z" };
  next.orders[0].extraExpenses[0].fault = "installer";
  next.orders[0].extraExpenses[1].amount = 80;
  next.orders[0].extraExpenses.push({ id: "new", amount: 40, fault: "film" });
  delete next.orders[1].costsReviewed;
  return next;
}

test("a manager's save keeps the owner's pay terms, marks and switches, and the rest of it passes", () => {
  const current = stored();
  const next = edited(current);
  protectManagerPay(current, next, false, ["m1"]);
  assert.equal(next.settings.managerPay, undefined);
  assert.deepEqual(next.users, current.users);
  assert.equal(next.orders[0].costsReviewed, undefined);
  assert.deepEqual(next.orders[1].costsReviewed, current.orders[1].costsReviewed);
  assert.deepEqual(next.orders[0].extraExpenses, [{ id: "e1", amount: 300, fault: "manager" }, { id: "e2", amount: 80 }, { id: "new", amount: 40 }]);
});

test("terms survive a save that drops the whole pay card", () => {
  const current = stored();
  const next = copy(current);
  delete next.users[0].payConfig;
  protectManagerPay(current, next, false, ["m1"]);
  assert.deepEqual(next.users[0].payConfig, current.users[0].payConfig);
});

test("the owner's save goes through, only an unknown mark is dropped", () => {
  const current = stored();
  const next = edited(current);
  next.orders[1].extraExpenses[0].fault = "client";
  const expected = copy(next);
  delete expected.orders[1].extraExpenses[0].fault;
  protectManagerPay(current, next, true);
  assert.deepEqual(next, expected);
});

test("with the owner's switch off a manager marks his own projects, never another manager's", () => {
  const current = stored({ faultOwnerOnly: false });
  const next = copy(current);
  next.orders[0].extraExpenses[0].fault = "installer";
  next.orders[1].extraExpenses[0].fault = "film";
  protectManagerPay(current, next, false, ["m1"]);
  assert.equal(next.orders[0].extraExpenses[0].fault, "installer");
  assert.equal(next.orders[1].extraExpenses[0].fault, undefined);
  // Taking over the project in the same save does not help.
  const taken = copy(current);
  taken.orders[1].managerId = "m1";
  taken.orders[1].extraExpenses[0].fault = "film";
  protectManagerPay(current, taken, false, ["m1"]);
  assert.equal(taken.orders[1].extraExpenses[0].fault, undefined);
});

test("a manager's browser does not get the owner's thresholds", () => {
  const settings: any = { managerPay: { discountPct: 5, marginPct: 20, faultOwnerOnly: true, holdWithoutCosts: false } };
  managerPaySettingsForViewer(settings);
  assert.deepEqual(settings.managerPay, { faultOwnerOnly: true, holdWithoutCosts: false });
  managerPaySettingsForViewer({});
});
