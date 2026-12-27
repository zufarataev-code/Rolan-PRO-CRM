import assert from "node:assert/strict";
import test from "node:test";

import { hideOtherPeoplesPay, managerPaySettingsForViewer, protectManagerPay, protectStaffRecords } from "./manager-pay-protection";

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

/** Two managers with their own terms, an installer, and what each of them was already paid (fictional). */
const team = (): any => ({
  ...stored(),
  users: [
    { id: "m1", name: "Первый", payConfig: { type: "commission", commissionPct: 5, baseSalary: 100, profitTerms: [{ ...january, teamOf: "m2", teamPct: 1 }] } },
    { id: "m2", name: "Второй", commissionPct: 10, payConfig: { type: "commission", commissionPct: 10, commissionBase: "gross", salesPlan: 9, profitTerms: [{ ...january, baseSalary: 1000, plan: 30000 }] } },
    { id: "s1", name: "Замерщик", payConfig: { type: "salary", monthlySalary: 4000, weeklySalary: 900 } },
  ],
  opex: [{ id: "opx_salary_m2", autoFrom: "team", userId: "m2", amount: 1000 }, { id: "opx_salary_m1", autoFrom: "team", userId: "m1", amount: 1500 }, { id: "opx_rent", amount: 600 }],
  payrollPayments: [{ id: "p1", userId: "m1", amount: 10 }, { id: "p2", userId: "m2", amount: 777 }],
  payrollBonuses: [{ id: "b1", userId: "m2", amount: 55 }],
  payrollWeekMarks: [{ id: "w1", userId: "m1", weekStart: "2027-01-04", amount: 10 }, { id: "w2", userId: "m2", weekStart: "2027-01-04", amount: 777 }],
  payrollAudit: [{ userId: "m2", action: "week_paid", weekStart: "2027-01-04", amount: 777 }],
  orders: [{
    id: "a", managerId: "m1",
    installerAdjustments: [{ id: "d1", userId: "i1", amount: 654, date: "2027-01-05", reason: "первый день" }, { id: "d2", userId: "m1", amount: 15, date: "2027-01-05", reason: "помощь" }],
    payouts: [{ id: "x1", userId: "m2", amount: 777, label: "7% от $11100" }, { id: "x2", userId: "m1", amount: 10, label: "5%" }],
    timeline: [
      { at: "2027-01-01", key: "created" },
      { at: "2027-01-31", key: "payout_paid", note: "Выплачено Второй: $777 (7% от $11100)" },
      { at: "2027-01-31", key: "payout_paid", note: "Выплачено Первый: $10 (5%)" },
      { at: "2027-01-05", key: "installer_adjustment_added", note: "Доплата монтажнику: Монтажник $654, первый день" },
    ],
  }],
});

test("a manager receives his own pay only, and the server's record is unchanged", () => {
  const current = team();
  const view = copy(current);
  hideOtherPeoplesPay(view, ["m1"]);
  assert.deepEqual(view.users[0], current.users[0]);
  assert.deepEqual(view.users.slice(1), [{ id: "m2", name: "Второй", payConfig: { type: "commission" } }, { id: "s1", name: "Замерщик", payConfig: { type: "salary" } }]);
  assert.deepEqual(view.opex.map((plan: any) => plan.amount), [undefined, 1500, 600]);
  assert.deepEqual([view.payrollPayments.map((item: any) => item.id), view.payrollBonuses], [["p1"], []]);
  assert.deepEqual([view.payrollWeekMarks.map((item: any) => item.id), view.payrollAudit], [["w1"], []]);
  assert.deepEqual(view.orders[0].payouts, [{ id: "x1", userId: "m2" }, current.orders[0].payouts[1]]);
  assert.deepEqual(view.orders[0].timeline.map((event: any) => event.note), [undefined, "Выплачено Второй", "Выплачено Первый: $10 (5%)", ""]);
  assert.deepEqual(view.orders[0].installerAdjustments, [current.orders[0].installerAdjustments[1]]);
  for (const secret of ["654", "777", "30000", "4000", "11100"]) assert.ok(!JSON.stringify(view).includes(secret), secret);
});

test("his ordinary save keeps everything he was not shown, and changes nobody's pay", () => {
  const current = team();
  const next = copy(current);
  hideOtherPeoplesPay(next, ["m1"]);
  // His browser fills an empty card with its own defaults, and he tries his own percent and a payout.
  next.users[2].payConfig.weeklySalary = 0;
  next.users[0].payConfig.commissionPct = 50;
  next.users[0].payConfig.type = "salary";
  next.payrollPayments = [];
  next.payrollWeekMarks = [];
  next.orders[0].installerAdjustments = [{ id: "own", userId: "m1", amount: 999 }];
  next.orders[0].address = "1 Test St";
  next.orders[0].timeline.push({ at: "2027-02-01", key: "comment", note: "позвонил" });
  protectManagerPay(current, next, false, ["m1"]);
  const { payrollBonuses: _next, orders, ...rest } = next;
  const { payrollBonuses: _stored, orders: before, ...unchanged } = current;
  assert.deepEqual(rest, unchanged);
  assert.deepEqual(orders, [{ ...before[0], address: "1 Test St", timeline: [...before[0].timeline, { at: "2027-02-01", key: "comment", note: "позвонил" }] }]);
});

test("where an installer is paid and his papers stay with the owner, and a manager's save keeps them", () => {
  const records = { payoutDetails: { method: "Zelle", zelle: "fictional-payee@example.com" }, payoutHistory: [{ method: "Zelle" }], staffDocuments: [{ id: "d1" }], staffContracts: [{ id: "k1" }] };
  const current: any = { users: [{ id: "m1", ...copy(records) }, { id: "i1", name: "Монтажник", ...copy(records) }, { id: "i2" }], orders: [] };
  const next = copy(current);
  hideOtherPeoplesPay(next, ["m1"]);
  assert.deepEqual(next.users, [current.users[0], { id: "i1", name: "Монтажник" }, { id: "i2" }]);
  next.users[1].phone = "555-0100";
  next.users[1].payoutDetails = { method: "Zelle", zelle: "other-payee@example.com" };
  next.users[2].staffContracts = [{ id: "forged" }];
  next.users[0].payoutDetails.zelle = "own-change@example.com";
  delete next.users[0].staffDocuments;
  protectStaffRecords(current, next, ["m1"]);
  assert.deepEqual(next.users[1], { ...current.users[1], phone: "555-0100" });
  assert.deepEqual(next.users[2], { id: "i2" });
  assert.equal(next.users[0].payoutDetails.zelle, "own-change@example.com");
  assert.deepEqual(next.users[0].staffDocuments, records.staffDocuments);
});

test("the question about an unsure Zelle stays with the owner and survives a manager's save", () => {
  const current = stored();
  current.orders[0].bankHint = { transactionId: "tx-1", amount: 500, date: "2027-01-10", name: "Zelle from TEST PAYER", institution: "Test Bank", mask: "0000" };
  current.orders[1].bankHintDismissed = ["tx-2"];
  const seen = copy(current);
  hideOtherPeoplesPay(seen, ["m1"]);
  assert.doesNotMatch(JSON.stringify(seen), /bankHint|TEST PAYER|Test Bank/);
  seen.orders[0].note = "edited";
  protectManagerPay(current, seen, false, ["m1"]);
  assert.deepEqual(seen.orders[0].bankHint, current.orders[0].bankHint);
  assert.deepEqual(seen.orders[1].bankHintDismissed, ["tx-2"]);
  assert.equal(seen.orders[0].note, "edited");
  // The owner's own answer goes through.
  const answered = copy(current);
  answered.orders[0].bankHint = null;
  protectManagerPay(current, answered, true);
  assert.equal(answered.orders[0].bankHint, null);
});
