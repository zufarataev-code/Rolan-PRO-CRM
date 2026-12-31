import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import vm from "node:vm";

import { dropRepeatedConnections, isClientIncome, isIncomingZelle, isOwnMoney } from "@/features/bank/income-rows";
import { composeEngineSource, runCrmEngine } from "@/features/crm-shell/engine";
import { applyWorkspaceChanges, type WorkspaceChange } from "@/features/payments/zelle-changes";
import { hasLostHint, recordedOnProjects } from "@/features/payments/zelle-match";
import { addZellePickedToWorkspace } from "@/features/payments/zelle-picked";

// Owner, 2026-12-26: «когда клиент оплачивает Zelle, нужно как-то это переплетать и менять статус».
type Row = Record<string, any>;

test("a client's Zelle is income whatever the bank calls it; own transfers, Stripe payouts and returns are not", () => {
  for (const text of ["Zelle payment from MARIA LOPEZ BACabc123", "ZELLE FROM MARIA LOPEZ", "Zelle payment from MARIA LOPEZ for Rolan Pro film"]) {
    assert.equal(isIncomingZelle(text), true, text);
    assert.equal(isClientIncome({ name: text, category: "TRANSFER" }), true, text);
  }
  for (const text of ["Zelle payment from ROLAN PRO INC 123", "Zelle RETURN MARIA LOPEZ", "ZELLE REFUND FROM MARIA LOPEZ"]) assert.equal(isIncomingZelle(text), false, text);
  assert.equal(isOwnMoney("STRIPE TRANSFER ROLAN-PRO"), true);
  assert.equal(isClientIncome({ name: "Online transfer from CHK", category: "TRANSFER" }), false);
  assert.equal(isClientIncome({ name: "REMOTE DEPOSIT", category: "OTHER_INCOME" }), true);
});

test("one bank connected twice shows a payment once; two equal payments of one connection stay two", () => {
  const row = (transactionId: string, connectionId: string, over: Row = {}) => ({ transactionId, connectionId, date: "2026-12-03", amount: 1000, name: "ZELLE FROM MARIA LOPEZ", pending: false, category: "TRANSFER", institution: "BMO", mask: "0001", ...over });
  assert.deepEqual(dropRepeatedConnections([row("a", "c1"), row("b", "c2")]).map((x) => x.transactionId), ["a"]);
  assert.deepEqual(dropRepeatedConnections([row("a", "c1"), row("b", "c2")], new Set(["b"])).map((x) => x.transactionId), ["b"], "the recorded copy wins");
  assert.deepEqual(dropRepeatedConnections([row("a", "c1"), row("a2", "c1"), row("b", "c2")]).map((x) => x.transactionId), ["a", "a2"]);
  const uneven = [row("a", "c1"), row("a2", "c1"), row("b", "c2")];
  assert.deepEqual(dropRepeatedConnections(uneven, new Set(["b"])).map((x) => x.transactionId), ["a", "b"], "the recorded one stays even from the shorter connection, one is new");
  assert.deepEqual(dropRepeatedConnections(uneven, new Set(["a2"])).map((x) => x.transactionId), ["a", "a2"]);
  assert.equal(dropRepeatedConnections([row("a", "c1"), row("b", "c2", { institution: "Chase" })]).length, 2);
});

test("changes go onto the stored workspace field by field, keep its pictures and refuse what does not fit", () => {
  const picture = "data:image/png;base64,AAAA";
  const stored = (): Row => ({ orders: [{ id: "o1", note: "written meanwhile", photos: [{ id: "f1", src: picture }] }] });
  const payload = stored();
  assert.equal(applyWorkspaceChanges(payload, [
    { key: "orders", id: "o1", set: { paid: 5, photos: [{ id: "f1", src: "data:image/png;base64," }] } },
    { key: "notifications", id: "n1", add: { id: "n1" } },
  ]), true);
  assert.deepEqual(payload, { orders: [{ id: "o1", note: "written meanwhile", paid: 5, photos: [{ id: "f1", src: picture }] }], notifications: [{ id: "n1" }] });
  assert.equal(applyWorkspaceChanges(stored(), [{ key: "orders", id: "gone", set: { paid: 5 } }]), false);
  assert.equal(applyWorkspaceChanges(stored(), [{ key: "orders", id: "o1", set: { photos: [{ id: "f2", src: "data:image/png;base64," }] } }]), false, "a picture is never lost");
});

test("the client chose Zelle: one bell row for the manager and the owner, and nothing is paid", () => {
  const payload: Row = { users: [{ id: "u_o", role: "owner" }, { id: "u_m", role: "manager" }, { id: "u_x", role: "manager" }], clients: [{ id: "c1", name: "Maria Lopez" }], orders: [{ id: "o1", number: "R-1", clientId: "c1", managerId: "u_m" }] };
  const before = JSON.stringify(payload.orders);
  const input = { proposalId: "p1", legacyOrderId: "o1", now: new Date("2026-12-03T18:00:00Z") };
  assert.equal(addZellePickedToWorkspace(payload, input), 2);
  assert.equal(addZellePickedToWorkspace(payload, input), 0, "pressed again: no second row");
  assert.deepEqual(payload.notifications.map((n: Row) => n.userId).sort(), ["u_m", "u_o"]);
  assert.match(payload.notifications[0].body, /аванс ещё не получен/);
  assert.equal(JSON.stringify(payload.orders), before, "his choice changes nothing in the project");
  const route = readFileSync(join(process.cwd(), "app/api/public/proposals/[accessToken]/payments/route.ts"), "utf8");
  assert.match(route, /body\.method === "zelle"\) \{\s*void noteZellePicked\(accessToken\)\.catch/);
});

const source = composeEngineSource();
const script = new vm.Script(source);
const demo = runCrmEngine<Row>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());

/** The demo project whose КП the client has just signed, and the server's КП with the deposit still unpaid. */
function waiting() {
  const payload = JSON.parse(JSON.stringify(demo)) as Row;
  const order = payload.orders.find((o: Row) => o.id === "o1");
  Object.assign(order, { status: "proposal_sent", payments: [], paid: 0, depositReceived: false, depositReceivedAt: null, installDate: null });
  payload.clients.find((c: Row) => c.id === order.clientId).name = "Maria Lopez";
  payload.proposals = [{ id: "kp1", orderId: "o1", canonicalProposalId: "p1", status: "Sent", version: 1, createdAt: `${today}T08:00:00.000Z` }];
  const signedAt = `${today}T10:00:00.000Z`;
  const server = { proposal_id: "p1", status: "agreement_signed", client_viewed_at: signedAt, items: [], agreement: { status: "signed", signed_at: signedAt, signer_name: "Maria Lopez" }, deposit: { deposit_id: "d1", status: "pending", amount: 500, payment_method: "zelle" } };
  return { payload, proposal: { orderId: "o1", proposalId: "p1", depositId: "d1", amount: 500, signedOn: today, signer: "Maria Lopez", server } as Row };
}
const zelle = (over: Row = {}) => ({ transactionId: "z1", date: today, amount: 500, name: "Zelle payment from MARIA LOPEZ BACabc123", institution: "Chase", mask: "0002", category: "OTHER_INCOME", pending: false, ...over });
type Answer = { error?: string; recorded: Row[]; settle: Row[]; asked: string[]; changes: WorkspaceChange[]; blocked: string[] };
const match = (payload: Row, transactions: Row[], proposals: Row[], viewer: Parameters<typeof runCrmEngine>[1] = owner) => runCrmEngine<Answer>(payload, viewer, { model: "bankMatch", transactions, proposals }, script);

test("a full match through the CRM's own code: КП accepted by the client's signature, payment recorded, deposit in, people told", () => {
  const { payload, proposal } = waiting();
  const answer = match(payload, [zelle()], [proposal]);
  assert.equal(answer.error, undefined);
  assert.deepEqual(answer.blocked, [], "every change can be written");
  assert.deepEqual(answer.recorded.map((x) => [x.transactionId, x.orderId, x.depositId, x.amount]), [["z1", "o1", "d1", 500]]);
  assert.equal(applyWorkspaceChanges(payload, answer.changes), true);
  const order = payload.orders.find((o: Row) => o.id === "o1");
  assert.equal(order.status, "proposal_accepted");
  assert.equal(order.depositReceived, true);
  assert.equal(order.payments.length, 1);
  assert.deepEqual([order.payments[0].amount, order.payments[0].method, order.payments[0].kpDepositId, order.payments[0].autoMatched], [500, "zelle", "d1", true]);
  assert.ok(!(order.statusTags || []).includes("deposit_wait"));
  const told = payload.notifications.filter((n: Row) => /Пришёл аванс по Zelle/.test(n.title));
  assert.ok(told.some((n: Row) => n.userId === "u_o1"));
  assert.deepEqual([...recordedOnProjects(payload).deposits], ["d1"]);

  // The next run, and the КП page's own answer later, find it there.
  const again = match(payload, [zelle()], [proposal]);
  assert.deepEqual([again.recorded.length, again.asked.length, again.changes.length], [0, 0, 0]);
  assert.deepEqual(again.settle, [{ depositId: "d1", orderId: "o1" }], "the server's КП is still finished if it was not");
});

test("the client has not signed: his money is a question to the owner, the КП stays where it is", () => {
  const { payload, proposal } = waiting();
  Object.assign(proposal, { signedOn: "", server: null });
  const answer = match(payload, [zelle()], [proposal]);
  assert.deepEqual([answer.recorded.length, answer.asked, answer.blocked], [0, ["z1"], []]);
  assert.equal(applyWorkspaceChanges(payload, answer.changes), true);
  const order = payload.orders.find((o: Row) => o.id === "o1");
  assert.equal(order.status, "proposal_sent", "nobody accepted the КП for the client");
  assert.equal(order.depositReceived, false);
  assert.equal(order.payments.length, 0);
  assert.equal(order.bankHint.transactionId, "z1");
  const count = payload.notifications.length;
  const again = match(payload, [zelle()], [proposal]);
  assert.equal(again.changes.length, 0, "the owner is asked once");
  assert.equal(payload.notifications.length, count);
});

test("the bank removed the money: the question leaves the card; the same operation under a new id keeps it without asking twice", () => {
  const { payload, proposal } = waiting();
  Object.assign(proposal, { signedOn: "", server: null });
  assert.equal(applyWorkspaceChanges(payload, match(payload, [zelle()], [proposal]).changes), true);
  const order = payload.orders.find((o: Row) => o.id === "o1");
  const rerun = (rows: Row[], since = "2020-01-01") => runCrmEngine<Answer>(payload, owner, { model: "bankMatch", transactions: rows, proposals: [proposal], since }, script);
  assert.equal(hasLostHint(payload, new Set(["z1"]), "2020-01-01"), false);
  assert.equal(hasLostHint(payload, new Set(), "2020-01-01"), true);
  assert.equal(hasLostHint(payload, new Set(), "2099-01-01"), false, "older than the loaded days: nothing is known about it");
  assert.equal(rerun([], "2099-01-01").changes.length, 0);
  const told = payload.notifications.length;
  assert.equal(applyWorkspaceChanges(payload, rerun([zelle({ transactionId: "z2" })]).changes), true);
  assert.deepEqual([order.bankHint.transactionId, payload.notifications.length], ["z2", told]);
  assert.equal(applyWorkspaceChanges(payload, rerun([]).changes), true);
  assert.deepEqual([order.bankHint, order.payments.length], [null, 0]);
});

test("only the owner's answer of the engine may touch money", () => {
  const { payload, proposal } = waiting();
  assert.equal(match(payload, [zelle()], [proposal], { legacyUserIds: ["u_m1"], role: "manager" }).error, "forbidden");
});
