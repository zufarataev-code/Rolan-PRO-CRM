import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmMaterialsWait, CrmProjectsBoard } from "./types";

const source = readFileSync("private/legacy/crm-shell-models.js", "utf8");
const helper = source.slice(source.indexOf("function crmShellSmartReadinessCoverage("), source.indexOf("/** Projects funnel:"));
const date = "2026-12-29T12:00:00Z";
const payment = { id: "p1", amount: 2500, date, confirmed: true };
const order = { id: "o1", status: "proposal_accepted", clientId: "c", paid: 2500, payments: [payment], productionReadyAt: date, productionReadyBy: "owner", productionFingerprint: "cut" };
function evaluate(patch = {}, data = {}, signedPatch = {}) {
  const o = { ...order, ...patch };
  const db = { inventory: [{ id: "r1", catalogId: "smart" }, { id: "other", catalogId: "solar" }], warehouseReceipts: [{ id: "rec", inventoryId: "r1", kind: "film", total: 500 }], inventoryMovements: [{ id: "mov", itemId: "r1", orderId: "o1", kind: "film", direction: "receipt", qty: 2, unit: "м" }], ...data };
  const context = vm.createContext({
    o, db, orderUsesSmartFilm: () => true, orderMeasureScopes: () => [], projectMainDirectionKeys: () => [],
    getPremiumProposalByOrder: () => ({ signedAt: date, lockedSnapshot: { signedAt: date, order: { id: "o1" }, calc: { total: 5000, paymentDue: 2500 }, ...signedPatch } }),
    orderRevenue: () => 5000, projectProposalAccepted: () => true, projectEstimateIsApproved: () => true,
    projectScopePendingLines: () => [], projectProductionFingerprint: () => "cut",
    orderPaidTotal: (x: typeof order) => x.payments.reduce((sum, p) => sum + p.amount, 0),
    catalogIsSmartFilm: (id: string) => id === "smart",
    orderSmartFilmPurchase: () => null, getClient: () => ({ name: "Test" }),
    crmShellOrders: () => [o],
  });
  const before = JSON.stringify({ o, db });
  const result = vm.runInContext(helper + "\nJSON.stringify(crmShellSmartReadinessCoverage(o))", context);
  assert.equal(JSON.stringify({ o, db }), before);
  return JSON.parse(result);
}
test("signed scope, paid deposit, actual linked receipt and current preparation still do not certify a complete reserve", () => {
  const row = evaluate({ materialReadiness: { stage: "ready", stockReserved: true } });
  assert.equal(row.deposit, true); assert.equal(row.paid, 2500); assert.equal(row.balance, 2500);
  assert.equal(row.received, 1); assert.equal(row.production, true);
  assert.deepEqual(row.missing, ["Резерв полного комплекта на проект"]);
});
test("legacy paid flag, duplicate or unrecorded payments, stale preparation, other-project movement do not count", () => {
  const row = evaluate({ payments: [], productionFingerprint: "old", depositReceived: true }, { inventoryMovements: [{ id: "m", itemId: "r1", orderId: "other", kind: "film", direction: "receipt", qty: 3, unit: "м" }] });
  assert.equal(row.paid, null); assert.equal(row.deposit, false); assert.equal(row.production, false); assert.equal(row.received, 0);
  assert.equal(evaluate({ payments: [payment, payment], paid: 5000 }).paid, null);
  assert.equal(evaluate({ payments: [{ id: "claim", amount: 2500, date }] }).paid, null);
});
test("receipt without positive warehouse record, unsigned scope, or changed total never become confirmed readiness", () => {
  assert.equal(evaluate({}, { warehouseReceipts: [] }).received, 0);
  assert.equal(evaluate({}, {}, { order: { id: "other" } }).scope, false);
  assert.equal(evaluate({}, {}, { calc: { total: 6000, paymentDue: 3000 } }).deposit, false);
  assert.equal(evaluate({ status: "installation_done" }), null);
  assert.equal(evaluate({ status: "installation_en_route" }), null);
});
test("owner only: real engine projection, no owner readiness rows or badges for managers", () => {
  const engineSource = composeEngineSource();
  const script = new vm.Script(engineSource);
  const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
    new vm.Script(`${engineSource}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
  const owner = { legacyUserIds: ["u_o1"], role: "owner" as const };
  const manager = { legacyUserIds: ["u_m1"], role: "manager" as const };
  assert.equal(runCrmEngine<CrmMaterialsWait>(payload, owner, { model: "materials" }, script).smartReadiness?.reservationVerified, false);
  assert.equal(runCrmEngine<CrmMaterialsWait>(payload, manager, { model: "materials" }, script).smartReadiness, undefined);
  const board = runCrmEngine<CrmProjectsBoard>(payload, manager, { model: "projects" }, script);
  assert.ok(board.columns.every(col => col.cards.every(card => card.smartReadiness === undefined)));
});
