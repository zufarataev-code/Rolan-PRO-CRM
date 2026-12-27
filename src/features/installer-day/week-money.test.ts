import assert from "node:assert/strict";
import test from "node:test";

import { runCrmEngine } from "@/features/crm-shell/engine";
import type { CabinetMoney } from "./cabinet";
import { weekEarned } from "./ledger";

const ZONE = "America/Los_Angeles", FROM = "2026-12-21T08:00:00.000Z", TO = "2026-12-28T07:59:59.999Z";
const extra = (id: string, amount: number) => ({ id, userId: "i1", amount, reason: "Поднимали плёнку", date: "2026-12-23", createdAt: "2026-12-23T18:00:00.000Z" });
const order = (id: string, amount: number, rest: object) => ({
  id, number: id, clientId: "c1", status: "completed", installerIds: ["i1"], createdAt: "2026-12-18T18:00:00.000Z", installationAt: "2026-12-23T17:30:00.000Z",
  installationDoneAt: "2026-12-23T23:00:00.000Z", serviceTypes: ["solar_film"], measurements: { rooms: [] }, timeline: [], installerAdjustments: [extra(`adj-${id}`, amount)], ...rest,
});
const count = (payload: object) => runCrmEngine<CabinetMoney>(payload as never, { legacyUserIds: ["i1"], role: "installer", timeZone: ZONE } as never, {
  model: "installerCabinet", week: "2026-12-21", from: FROM, to: TO, historyFrom: FROM, historyTo: TO, historyAll: false,
} as never);

test("the week holds every extra payment, also on an object that still waits, and a payout does not raise it", () => {
  const payload = {
    users: [{ id: "i1", name: "Тимур Тестов", role: "installer", roles: ["installer"], active: true, payConfig: { type: "per_sqft", ratePerSqft: 3 } }],
    clients: [{ id: "c1", name: "Марк Тестовый" }], settings: {},
    orders: [order("open", 37.5, {}), order("closed", 60, { actSignedAt: "2026-12-23T23:10:00.000Z" })],
    payrollPayments: [{ id: "p1", userId: "i1", amount: 20, paidAt: "2026-12-24T18:00:00.000Z", periodStart: FROM, periodEnd: TO, allocations: [{ kind: "adjustment", amount: 20, date: "2026-12-23" }] }],
  };
  const money = count(payload), earned = weekEarned(money.objects, money.pay.extras);
  assert.equal(earned.extras, 97.5);
  assert.equal(earned.waits, 37.5);
  assert.ok(earned.objects > 0, "the two jobs themselves are paid too");
  assert.equal(earned.total, earned.objects + 97.5);
  assert.equal(earned.total, money.pay.due + money.pay.pending, "the same sum as «Зарплата»: ready to pay and waiting");
  assert.deepEqual(money.pay.extras.map((item) => [item.amount, item.waits]).sort(), [[37.5, true], [60, false]]);
  assert.equal(money.pay.paid, 20);
});
