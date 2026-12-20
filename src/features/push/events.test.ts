import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { deliveryOutcome, readAllPages } from "./dispatcher";
import { INSTALLER_JOB_TITLE, legacyPushEvents, MAX_EVENTS_PER_SAVE, newLeadEvents, pgNotificationEvents, PURCHASE_DECISION_REMINDER_MS, purchaseDecisionReminderEvents, stripMoney, textForRecipient, type LegacyPeople } from "./events";

const NOW = Date.UTC(2026, 10, 25, 18);
const TOMORROW = new Date(NOW + 24 * 3600 * 1000).toISOString();
const LAST_WEEK = new Date(NOW - 7 * 24 * 3600 * 1000).toISOString();

const people: LegacyPeople = {
  userIdForLegacy: (id) => ({ mgr: "U-MGR", meas: "U-MEAS", inst1: "U-INST1", inst2: "U-INST2", owner: "U-OWNER" } as Record<string, string>)[id] ?? null,
  ownerUserIds: ["U-OWNER"],
  actorUserId: "U-OWNER",
};

const client = { id: "c1", name: "Иванов", address: "123 Main St" };
const order = (patch: Record<string, unknown> = {}) => ({ id: "o1", number: "R-261125-1", clientId: "c1", managerId: "mgr", status: "new", installerIds: [], ...patch });
const workspace = (...orders: Record<string, unknown>[]) => ({ clients: [client], orders });

test("money never reaches a field employee's lock screen", () => {
  assert.equal(stripMoney("R-1 · $1,500.00 · Иванов"), "R-1 · Иванов");
  assert.equal(stripMoney("Итог 2 079 USD, аванс $500"), "Итог, аванс");
  assert.equal(stripMoney("Монтаж на 1500 долларов завтра"), "Монтаж на завтра");
  const event = { title: "Принят КП на $7,500", body: "R-1 · $7,500 · Иванов" };
  assert.deepEqual(textForRecipient(["INSTALLER"], event), { title: "Принят КП на", body: "R-1 · Иванов" });
  assert.deepEqual(textForRecipient(["CONSULTANT"], event).body, "R-1 · Иванов");
  assert.deepEqual(textForRecipient(["MANAGER"], event), event);
  assert.deepEqual(textForRecipient(["OWNER", "INSTALLER"], event), event);
});

test("a measurer newly put on a project gets one push with the visit, no amounts", () => {
  const before = workspace(order({ total: 7500 }));
  const after = workspace(order({ total: 7500, measurerId: "meas", measurementAt: TOMORROW }));
  const events = legacyPushEvents(before, after, people, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "assigned_measure");
  assert.equal(events[0].title, "Вам назначен замер");
  assert.deepEqual(events[0].recipients, ["U-MEAS"]);
  assert.match(events[0].body, /^R-261125-1 · Иванов · .+ · 123 Main St$/);
  assert.doesNotMatch(events[0].body, /7500|\$/);
  assert.equal(events[0].url, "/legacy-crm#/order/o1");
  assert.equal(events[0].key, `legacy:measure:o1:meas:${TOMORROW}`);
  // Saving again changes nothing.
  assert.deepEqual(legacyPushEvents(after, after, people, NOW), []);
});

test("only installers added in this save are pushed", () => {
  const before = workspace(order({ installerIds: ["inst1"], installationAt: TOMORROW }));
  const after = workspace(order({ installerIds: ["inst1", "inst2"], installationAt: TOMORROW }));
  const events = legacyPushEvents(before, after, people, NOW);
  assert.deepEqual(events.map((event) => [event.kind, event.recipients]), [["assigned_install", ["U-INST2"]]]);
  assert.equal(events[0].title, "Вам назначен монтаж");
});

test("a new project with a crew pushes each of them", () => {
  const after = workspace(order({ measurerId: "meas", installerIds: ["inst1"] }));
  const kinds = legacyPushEvents(workspace(), after, people, NOW).map((event) => event.kind);
  assert.deepEqual(kinds, ["assigned_measure", "assigned_install"]);
});

test("past visits, closed projects and unknown people are not pushed", () => {
  const before = workspace(order());
  assert.deepEqual(legacyPushEvents(before, workspace(order({ measurerId: "meas", measurementAt: LAST_WEEK })), people, NOW), []);
  assert.deepEqual(legacyPushEvents(before, workspace(order({ status: "completed", installerIds: ["inst1"] })), people, NOW), []);
  assert.deepEqual(legacyPushEvents(before, workspace(order({ status: "cancelled", measurerId: "meas" })), people, NOW), []);
  assert.deepEqual(legacyPushEvents(before, workspace(order({ measurerId: "nobody" })), people, NOW), []);
});

test("nobody is pushed about their own action", () => {
  const self = { ...people, actorUserId: "U-MEAS" };
  assert.deepEqual(legacyPushEvents(workspace(order()), workspace(order({ measurerId: "meas" })), self, NOW), []);
});

test("measurement done goes to the project manager", () => {
  const before = workspace(order({ status: "measurement_scheduled" }));
  const after = workspace(order({ status: "measurement_done", measurementDoneAt: "2026-11-25T17:00:00Z" }));
  const events = legacyPushEvents(before, after, { ...people, actorUserId: "U-MEAS" }, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "measurement_done");
  assert.deepEqual(events[0].recipients, ["U-MGR"]);
  assert.equal(events[0].body, "R-261125-1 · Иванов · можно готовить КП");
});

test("an accepted proposal goes to the manager and the owners, once", () => {
  const before = workspace(order({ status: "proposal_sent" }));
  const after = workspace(order({ status: "proposal_accepted", proposalAcceptedAt: "2026-11-25T17:00:00Z" }));
  const events = legacyPushEvents(before, after, { ...people, actorUserId: null }, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "proposal_accepted");
  assert.deepEqual(events[0].recipients.sort(), ["U-MGR", "U-OWNER"]);
  assert.equal(events[0].key, "legacy:accepted:o1");
});

test("an import or mass edit pushes nothing", () => {
  const many = Array.from({ length: MAX_EVENTS_PER_SAVE + 1 }, (_, index) => order({ id: `o${index}`, measurerId: "meas" }));
  assert.deepEqual(legacyPushEvents(workspace(), workspace(...many), people, NOW), []);
  const few = many.slice(0, 3);
  assert.equal(legacyPushEvents(workspace(), workspace(...few), people, NOW).length, 3);
});

test("broken payloads never throw", () => {
  assert.deepEqual(legacyPushEvents(null, undefined, people, NOW), []);
  assert.deepEqual(legacyPushEvents({ orders: "x" }, { orders: [null, 1, { id: "" }] }, people, NOW), []);
});

test("new CRM notifications of the pushed kinds become pushes", () => {
  const rows = [
    { notification_id: "n1", recipient_user_id: "U-INST1", actor_user_id: "U-MGR", type_key: "installation.assigned", title: INSTALLER_JOB_TITLE, message: "Проект R-1", entity_type: "project" },
    { notification_id: "n5", recipient_user_id: "U-MGR", actor_user_id: "U-OWNER", type_key: "installation.assigned", title: "Installation assigned", message: "Schedule, crew и installers назначены.", entity_type: "project" },
    { notification_id: "n2", recipient_user_id: "U-MGR", actor_user_id: null, type_key: "agreement.signed", title: "Договор подписан", message: "R-2", entity_type: "proposal" },
    { notification_id: "n3", recipient_user_id: "U-MGR", actor_user_id: "U-MGR", type_key: "survey.completed", title: "x", message: "y", entity_type: null },
    { notification_id: "n4", recipient_user_id: "U-MGR", actor_user_id: null, type_key: "task.overdue", title: "x", message: "y", entity_type: null },
    { notification_id: "n6", recipient_user_id: "U-MGR", actor_user_id: null, type_key: "deposit.paid", title: "Аванс получен", message: "Аванс по проекту получен. Назначьте день монтажа.", entity_type: "deposit" },
  ];
  const events = pgNotificationEvents(rows, ["U-OWNER"]);
  assert.deepEqual(events.map((event) => [event.key, event.kind, event.recipients]), [
    ["pg:notification:n1", "assigned_install", ["U-INST1"]],
    ["pg:notification:n2", "proposal_accepted", ["U-MGR", "U-OWNER"]],
    ["pg:notification:n6", "deposit_paid", ["U-MGR", "U-OWNER"]],
  ]);
  assert.equal(events[2].url, "/crm/projects");
  assert.equal(events[2].title, "Аванс получен — назначьте день монтажа");
});

test("the manager's schedule confirmation is not pushed as a job; the installer's row still is", () => {
  // Guards against the titles drifting apart from core/events.ts.
  const source = readFileSync("src/features/core/events.ts", "utf8");
  const block = source.slice(source.indexOf("export async function onInstallationAssigned"), source.indexOf("export async function onJobStarted"));
  assert.ok(block.includes(`title: "${INSTALLER_JOB_TITLE}"`));
  assert.ok(block.includes('title: "Installation assigned"'));
});

test("the scan reads every page, not just the first", async () => {
  const all = Array.from({ length: 450 }, (_, index) => ({ id: String(index).padStart(4, "0") }));
  const cursors: Array<string | null> = [];
  const rows = await readAllPages(async (cursor) => {
    cursors.push(cursor);
    const start = cursor ? all.findIndex((row) => row.id === cursor) + 1 : 0;
    return all.slice(start, start + 200);
  }, (row) => row.id, 200);
  assert.equal(rows.length, 450);
  assert.deepEqual(cursors, [null, "0199", "0399"]);
  const capped = await readAllPages(async () => all.slice(0, 200), (row) => row.id, 200, 3);
  assert.equal(capped.length, 600);
});

test("a new lead goes to the owners and its manager, or every manager when unassigned", () => {
  const events = newLeadEvents([
    { lead_id: "l1", name: "Smith", source: "Google Ads", assigned_manager_id: "U-MGR" },
    { lead_id: "l2", name: "Lee", source: null, assigned_manager_id: null },
  ], ["U-OWNER"], ["U-MGR", "U-MGR2"]);
  assert.deepEqual(events.map((event) => [event.key, event.body, event.recipients]), [
    ["pg:lead:l1", "Smith · Google Ads", ["U-OWNER", "U-MGR"]],
    ["pg:lead:l2", "Lee", ["U-OWNER", "U-MGR", "U-MGR2"]],
  ]);
});

test("a delivery is retried three times, and dropped when every device is gone", () => {
  const ok = { ok: true, status: 201, gone: false };
  const fail = { ok: false, status: 500, gone: false, error: "http_500" };
  const gone = { ok: false, status: 410, gone: true };
  assert.equal(deliveryOutcome([fail, ok], 1).status, "sent");
  assert.deepEqual(deliveryOutcome([fail], 1), { status: "queued", error: "http_500" });
  assert.deepEqual(deliveryOutcome([fail], 3), { status: "failed", error: "http_500" });
  assert.equal(deliveryOutcome([gone], 1).status, "no_device");
  assert.equal(deliveryOutcome([], 1).status, "no_device");
});

// Owner, 2026-12-17: film ordering for a project — the procurement person, the invoice, the payment mark.
const purchase = (patch: Record<string, unknown> = {}) => ({ id: "pr1", number: "PUR-0001", itemNameSnapshot: "SP-35", qty: 30, unit: "м", orderId: "o1", status: "requested", neededBy: "2026-12-01", ...patch });
const withPurchases = (...purchaseRequests: Record<string, unknown>[]) => ({ ...workspace(order()), purchaseRequests });
const byManager: LegacyPeople = { ...people, actorUserId: "U-MGR" };

test("the procurement person gets a push when a film order is put on them", () => {
  const events = legacyPushEvents(withPurchases(), withPurchases(purchase({ responsibleId: "mgr" })), people, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "film_order");
  assert.deepEqual(events[0].recipients, ["U-MGR"]);
  assert.equal(events[0].body, "PUR-0001 · SP-35 · 30 м · нужно к 2026-12-01");
  assert.equal(events[0].url, "/legacy-crm#/order/o1");
  // Saving again changes nothing, and nobody is told about their own action.
  assert.deepEqual(legacyPushEvents(withPurchases(purchase({ responsibleId: "mgr" })), withPurchases(purchase({ responsibleId: "mgr" })), people, NOW), []);
  assert.deepEqual(legacyPushEvents(withPurchases(), withPurchases(purchase({ responsibleId: "mgr" })), byManager, NOW), []);
});

test("an attached invoice asks the owners to pay it; the CRM itself pays nothing", () => {
  const before = withPurchases(purchase({ responsibleId: "mgr" }));
  const invoice = { url: "https://vendor.example/inv.pdf", amount: 1234.5, attachedAt: "2026-11-25T10:00:00.000Z" };
  const after = withPurchases(purchase({ responsibleId: "mgr", status: "invoice_received", invoice }));
  const events = legacyPushEvents(before, after, byManager, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "purchase_invoice");
  assert.equal(events[0].title, "Оплатить счёт: PUR-0001");
  assert.equal(events[0].body, "SP-35 · 30 м · $1,234.5");
  assert.deepEqual(events[0].recipients, ["U-OWNER"]);
  assert.equal(events[0].key, "legacy:purchase:invoice:pr1:2026-11-25T10:00:00.000Z");
  assert.deepEqual(legacyPushEvents(after, after, byManager, NOW), []);
  // A replaced invoice is a new request to pay.
  const replaced = withPurchases(purchase({ responsibleId: "mgr", status: "invoice_received", invoice: { ...invoice, attachedAt: "2026-11-25T11:00:00.000Z" } }));
  assert.equal(legacyPushEvents(after, replaced, byManager, NOW)[0]?.kind, "purchase_invoice");
});

test("the owner's paid mark tells the procurement person to place the order", () => {
  const before = withPurchases(purchase({ responsibleId: "mgr", status: "invoice_received" }));
  const after = withPurchases(purchase({ responsibleId: "mgr", status: "paid" }));
  const events = legacyPushEvents(before, after, people, NOW);
  assert.deepEqual(events.map((event) => [event.kind, event.recipients]), [["purchase_paid", ["U-MGR"]]]);
  assert.equal(events[0].title, "Счёт оплачен — можно заказывать");
});

// Owner, 2026-12-20: the owner does not drive for film; the person who picks it up gets the date and address.
test("the person picking paid film up at the supplier gets one push with the date and the address", () => {
  const delivery = { mode: "pickup", byUserId: "inst1", address: "Stockton warehouse" };
  const offer = { at: "2026-11-25T09:00:00.000Z", qty: 30, amount: 900, eta: "2026-11-28" };
  const before = withPurchases(purchase({ responsibleId: "mgr", status: "approved", offer, delivery }));
  const after = withPurchases(purchase({ responsibleId: "mgr", status: "paid", offer, delivery }));
  const events = legacyPushEvents(before, after, people, NOW).filter((event) => event.kind === "film_pickup");
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].recipients, ["U-INST1"]);
  assert.equal(events[0].title, "Забрать плёнку у поставщика");
  assert.equal(events[0].body, "PUR-0001 · SP-35 · 30 м · готова 2026-11-28 · Stockton warehouse");
  assert.doesNotMatch(events[0].body, /\$|900/);
  // Ordering it changes nothing; a new date or another person is a new push.
  const ordered = withPurchases(purchase({ responsibleId: "mgr", status: "ordered", offer, delivery }));
  assert.deepEqual(legacyPushEvents(after, ordered, people, NOW).filter((event) => event.kind === "film_pickup"), []);
  const moved = withPurchases(purchase({ responsibleId: "mgr", status: "ordered", offer: { ...offer, eta: "2026-11-30" }, delivery }));
  assert.equal(legacyPushEvents(ordered, moved, people, NOW).filter((event) => event.kind === "film_pickup").length, 1);
  // A corrected address is a new push with its own key (the dispatcher drops a repeated key).
  const corrected = withPurchases(purchase({ responsibleId: "mgr", status: "ordered", offer: { ...offer, eta: "2026-11-30" }, delivery: { ...delivery, address: "Stockton, 2nd gate" } }));
  const fix = legacyPushEvents(moved, corrected, people, NOW).filter((event) => event.kind === "film_pickup");
  assert.equal(fix.length, 1);
  assert.notEqual(fix[0].key, legacyPushEvents(ordered, moved, people, NOW).find((event) => event.kind === "film_pickup")?.key);
  // The supplier bringing it to the office needs no pickup push.
  const office = withPurchases(purchase({ responsibleId: "mgr", status: "paid", offer, delivery: { mode: "office" } }));
  assert.deepEqual(legacyPushEvents(before, office, people, NOW).filter((event) => event.kind === "film_pickup"), []);
});

// Owner, 2026-12-18: the request goes to the owner with «Купить» / «Нет»; a reminder after two hours.
test("a filled film request asks the owners «Купить или нет» with the model, metres, amount and delivery date", () => {
  const before = withPurchases(purchase({ responsibleId: "mgr", status: "draft" }));
  const offer = { vendorId: "v1", qty: 32, amount: 480, eta: "2026-12-24", at: "2026-12-18T10:00:00.000Z" };
  const after = withPurchases(purchase({ responsibleId: "mgr", status: "owner_decision", qty: 32, offer }));
  const events = legacyPushEvents(before, after, byManager, NOW);
  assert.equal(events.length, 1);
  assert.equal(events[0].kind, "purchase_decision");
  assert.equal(events[0].title, "Купить плёнку? PUR-0001");
  assert.equal(events[0].body, "SP-35 · 32 м · $480 · привезут 2026-12-24");
  assert.deepEqual(events[0].recipients, ["U-OWNER"]);
  assert.deepEqual(legacyPushEvents(after, after, byManager, NOW), []);
});

test("the owner's answer goes to the procurement person", () => {
  const offer = { qty: 32, amount: 480, eta: "2026-12-24", at: "2026-12-18T10:00:00.000Z" };
  const before = withPurchases(purchase({ responsibleId: "mgr", status: "owner_decision", offer }));
  const buy = withPurchases(purchase({ responsibleId: "mgr", status: "approved", offer, decision: { choice: "buy", at: "2026-12-18T11:00:00.000Z" } }));
  const events = legacyPushEvents(before, buy, people, NOW);
  assert.deepEqual(events.map((event) => [event.kind, event.title, event.recipients]), [["purchase_decided", "Владелец: купить PUR-0001", ["U-MGR"]]]);
  const no = withPurchases(purchase({ responsibleId: "mgr", status: "draft", offer, decision: { choice: "no", at: "2026-12-18T11:00:00.000Z", reason: "дорого" } }));
  const declined = legacyPushEvents(before, no, people, NOW);
  assert.equal(declined[0].title, "Владелец ответил «Нет»: PUR-0001");
  assert.match(declined[0].body, /дорого/);
});

test("an unanswered request reminds the owners once, after two hours", () => {
  const sentAt = "2026-12-18T10:00:00.000Z";
  const sent = Date.parse(sentAt);
  const payload = withPurchases(purchase({ status: "owner_decision", offer: { qty: 30, amount: 600, eta: "2026-12-24", at: sentAt } }));
  assert.deepEqual(purchaseDecisionReminderEvents(payload, ["U-OWNER"], sent + 60 * 60 * 1000), []);
  const events = purchaseDecisionReminderEvents(payload, ["U-OWNER"], sent + PURCHASE_DECISION_REMINDER_MS + 1000);
  assert.equal(events.length, 1);
  assert.equal(events[0].title, "Напоминание: купить плёнку? PUR-0001");
  assert.equal(events[0].key, `legacy:purchase:decision-reminder:pr1:${sentAt}`);
  assert.deepEqual(events[0].recipients, ["U-OWNER"]);
  // Answered, or a day old: no reminder.
  const answered = withPurchases(purchase({ status: "approved", offer: { at: sentAt }, decision: { choice: "buy", at: sentAt } }));
  assert.deepEqual(purchaseDecisionReminderEvents(answered, ["U-OWNER"], sent + PURCHASE_DECISION_REMINDER_MS + 1000), []);
  assert.deepEqual(purchaseDecisionReminderEvents(payload, ["U-OWNER"], sent + 25 * 60 * 60 * 1000), []);
});
