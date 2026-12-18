import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { buildQuickProject, searchClients } from "@/features/crm-shell/quick-project";
import { purgeProjectRows } from "./project-purge-db";
import { enforcePurgeTombstones, planProjectPurge, purgeTombstones } from "./project-purge";

type Json = Record<string, any>;

function workspace(): Json {
  return {
    users: [{ id: "u1", role: "owner", name: "Зуфар" }],
    settings: {},
    clients: [
      { id: "c1", name: "Тест Зуфар", phone: "(818) 555-0101", email: "test@example.com" },
      { id: "c2", name: "Настоящий клиент", phone: "(310) 555-0199", email: "real@example.com" },
    ],
    orders: [
      { id: "o1", number: "R-1", clientId: "c1" },
      { id: "o3", number: "R-3", clientId: "c2" },
    ],
    archivedOrders: [{ id: "o2", number: "R-2", clientId: "c1" }],
    tasks: [{ id: "t1", orderId: "o1" }, { id: "t2", clientId: "c1" }, { id: "t3", orderId: "o3" }],
    proposals: [{ id: "p1", orderId: "o1" }, { id: "p3", orderId: "o3" }],
    calls: [{ id: "k1", clientId: "c1", orderId: null }, { id: "k3", clientId: "c2" }],
    smsLog: [{ id: "s1", orderId: "o2", clientId: "c1" }],
    reviews: [{ id: "r1", orderId: "o1", clientId: "c1" }],
    messages: [{ id: "m1", orderId: "o1" }, { id: "m3", orderId: "o3" }],
    notifications: [{ id: "n1", link: "#/order/o1" }, { id: "n3", link: "#/order/o3" }, { id: "n4", link: null }],
    purchaseRequests: [
      { id: "pr1", orderId: "o1", status: "draft" },
      { id: "pr2", orderId: "o1", status: "ordered" },
      { id: "pr3", orderId: "o3", status: "draft" },
    ],
    coldProspects: [{ id: "cp1", clientId: "c1" }],
    finance: { transactions: [{ id: "f1", orderId: "o1" }] },
    payrollPayments: [{ id: "pp1", allocations: [{ orderId: "o1" }] }],
  };
}

test("a project of a contact with other projects goes alone unless the owner asks for the contact", () => {
  const result = planProjectPurge(workspace(), "o1", false);
  assert.ok(result.ok);
  const next = result.payload as Json;
  assert.deepEqual(next.orders.map((o: Json) => o.id), ["o3"]);
  assert.deepEqual(next.archivedOrders.map((o: Json) => o.id), ["o2"], "the contact's archived project stays");
  assert.deepEqual(next.clients.map((c: Json) => c.id), ["c1", "c2"], "the contact stays");
  assert.equal(result.plan.contactRemoved, false);
  assert.equal(result.plan.otherProjectCount, 1);
  assert.deepEqual(next.tasks.map((t: Json) => t.id), ["t2", "t3"], "a task of the contact itself stays");
  assert.deepEqual(next.proposals.map((p: Json) => p.id), ["p3"]);
  assert.deepEqual(next.messages.map((m: Json) => m.id), ["m3"]);
  assert.deepEqual(next.notifications.map((n: Json) => n.id), ["n3", "n4"]);
  assert.deepEqual(next.purchaseRequests.map((p: Json) => [p.id, p.orderId ?? null]), [["pr2", null], ["pr3", "o3"]],
    "a draft purchase goes, an order placed with a vendor stays without the project");
  assert.deepEqual(purgeTombstones(next), { orders: ["o1"], clients: [], topNumber: 1 });
});

test("deleting with the contact frees the phone and email for a new order", () => {
  const result = planProjectPurge(workspace(), "o1", true);
  assert.ok(result.ok);
  const next = result.payload as Json;
  assert.equal(result.plan.contactRemoved, true);
  assert.deepEqual(result.plan.orderIds.sort(), ["o1", "o2"], "the contact's other projects go with them");
  assert.deepEqual(next.orders.map((o: Json) => o.id), ["o3"]);
  assert.deepEqual(next.archivedOrders, []);
  assert.deepEqual(next.clients.map((c: Json) => c.id), ["c2"]);
  assert.deepEqual(next.tasks.map((t: Json) => t.id), ["t3"]);
  assert.deepEqual(next.calls.map((k: Json) => k.id), ["k3"]);
  assert.deepEqual(next.smsLog, []);
  assert.deepEqual(next.reviews, []);
  assert.equal(next.coldProspects[0].clientId, null, "a cold-call company only loses the link");
  assert.deepEqual(next.finance, workspace().finance, "bank transactions stay");
  assert.deepEqual(next.payrollPayments, workspace().payrollPayments, "payroll stays");
  assert.deepEqual(purgeTombstones(next), { orders: ["o1", "o2"], clients: ["c1"], topNumber: 2 });

  // The same phone is a new client again: no hit, no reuse.
  assert.equal(searchClients(workspace().clients, "8185550101").length, 1, "before: the old card is found");
  assert.deepEqual(searchClients(next.clients, "8185550101"), []);
  const draft = buildQuickProject(next as any, {
    clientId: "", firstName: "Тест", lastName: "Снова", phone: "818-555-0101", address: "1 Main St, Agoura Hills, CA 91301",
  } as any, { legacyUserId: "u1" });
  assert.ok(draft.client, "a new card is made");
  assert.equal(draft.updatedClient, null, "no old card is reused");
});

test("a contact whose only project is deleted goes with it", () => {
  const base = workspace();
  base.archivedOrders = [];
  const result = planProjectPurge(base, "o1", false);
  assert.ok(result.ok);
  assert.equal(result.plan.contactRemoved, true);
  assert.deepEqual((result.payload as Json).clients.map((c: Json) => c.id), ["c2"]);
});

test("a project in the archive can be deleted for good", () => {
  const result = planProjectPurge(workspace(), "o2", false);
  assert.ok(result.ok);
  assert.deepEqual((result.payload as Json).archivedOrders, []);
  assert.deepEqual(result.plan.orderNumbers, ["R-2"]);
});

test("an unknown project is refused", () => {
  const result = planProjectPurge(workspace(), "nope", true);
  assert.equal(result.ok, false);
});

test("a stale browser cannot save a deleted project or contact back, nor change the list", () => {
  const purged = planProjectPurge(workspace(), "o1", true);
  assert.ok(purged.ok);
  const current = purged.payload as Json;
  const stale = { ...workspace(), purgedRecords: { orders: [], clients: [] } };
  const saved = enforcePurgeTombstones(current, stale) as Json;
  assert.deepEqual(saved.orders.map((o: Json) => o.id), ["o3"]);
  assert.deepEqual(saved.archivedOrders, []);
  assert.deepEqual(saved.clients.map((c: Json) => c.id), ["c2"]);
  assert.deepEqual(saved.purgedRecords, current.purgedRecords, "only the server's list counts");

  const untouched = enforcePurgeTombstones(workspace(), { ...workspace(), purgedRecords: { orders: ["o3"], clients: ["c2"] } }) as Json;
  assert.equal(untouched.purgedRecords, undefined, "a browser cannot add ids to the list");
  assert.equal(untouched.orders.length, 2);
});

test("the rows outside the workspace go, the mailbox and ad clicks only lose the link", async () => {
  const calls: Array<[string, string, unknown]> = [];
  const model = (name: string, extra: Json = {}) => new Proxy(extra, {
    get: (target, method: string) => target[method] ?? (async (args: unknown) => { calls.push([name, method, args]); return { count: 1 }; }),
  });
  const deleted: string[] = [];
  const tx = {
    twilioMessage: model("twilioMessage"),
    clientMessageQueue: model("clientMessageQueue"),
    gmailMessage: model("gmailMessage"),
    acquisitionTouchpoint: model("acquisitionTouchpoint"),
    deal: model("deal", { count: async ({ where }: Json) => (where.client_id === "busy" ? 1 : 0) }),
    project: { count: async () => 0 },
    proposal: { count: async () => 0 },
    client: {
      findMany: async () => [
        { client_id: "same", phone: "+18185550101", email: null },
        { client_id: "busy", phone: null, email: "TEST@example.com" },
        { client_id: "other", phone: "+13105550199", email: "real@example.com" },
      ],
      delete: async ({ where }: Json) => { deleted.push(where.client_id); },
    },
  };
  const plan = { orderIds: ["o1", "o2"], orderNumbers: ["R-1"], clientId: "c1", clientName: "", contactRemoved: true, otherProjectCount: 0, removed: {} };
  const rows = await purgeProjectRows(tx as any, plan, { phone: "(818) 555-0101", email: "test@example.com" }, [{ id: "c2", phone: "(310) 555-0199" }]);
  assert.deepEqual(deleted, ["same"], "the card with a deal elsewhere stays");
  assert.equal(rows.canonicalClients, 1);
  const methods = calls.map(([name, method]) => `${name}.${method}`);
  assert.ok(methods.includes("twilioMessage.deleteMany"));
  assert.ok(methods.includes("clientMessageQueue.deleteMany"), "a queued message never goes out to the deleted contact");
  assert.ok(methods.includes("deal.deleteMany"));
  assert.ok(!methods.includes("gmailMessage.deleteMany"));
  assert.ok(!methods.includes("acquisitionTouchpoint.deleteMany"));

  deleted.length = 0;
  await purgeProjectRows(tx as any, plan, { phone: "(818) 555-0101" }, [{ id: "c9", phone: "818.555.0101" }]);
  assert.deepEqual(deleted, [], "another contact with the same phone keeps the card");
});

test("the audit line holds who, when and which project, without client data", () => {
  const route = readFileSync("app/api/v1/legacy-crm/project-purge/route.ts", "utf8");
  assert.match(route, /requireRequestSession\(request, \[ROLE_CODES\.OWNER\]\)/, "owner only");
  const audit = route.slice(route.indexOf("activityLog.create"), route.indexOf("return rows;"));
  assert.match(audit, /actor_user_id: auth\.session\.user\.user_id/);
  assert.match(audit, /action_key: "project\.purged"/);
  assert.doesNotMatch(audit, /clientName|client_name|phone|email|address/);
  const state = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  assert.match(state, /enforcePurgeTombstones\(/, "every save respects the deleted ids");
});

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function loadLegacy(role = "owner", answers: Json[] = []) {
  const start = html.indexOf("// ---------- УДАЛИТЬ НАВСЕГДА");
  const end = html.indexOf("function renderOrders() {", start);
  assert.ok(start > 0 && end > start, "purge block not found");
  const db: Json = {
    orders: [{ id: "o1", number: "R-1", clientId: "c1" }, { id: "o3", number: "R-3", clientId: "c2" }],
    archivedOrders: [{ id: "o2", number: "R-2", clientId: "c1" }],
    clients: [{ id: "c1" }, { id: "c2" }],
  };
  const state: Json = { view: "orderDetails", openOrderId: "o1", modal: null };
  const requests: Json[] = [];
  const alerts: string[] = [];
  const checked = { ack: true, scope: "contact" };
  const context = vm.createContext({
    db, state, location: { hash: "#/order/o1", assign: () => undefined },
    document: {
      getElementById: (id: string) => (id === "purge-ack" ? { checked: checked.ack } : id === "purge-go" ? { disabled: true, textContent: "" } : null),
      querySelector: () => ({ value: checked.scope }),
    },
    fetch: async (_url: string, init: Json) => {
      requests.push(JSON.parse(init.body));
      const data = answers.shift() ?? {};
      return { ok: true, status: 200, json: async () => ({ data }) };
    },
    currentUser: () => ({ id: "u1", role }),
    academyEsc: (v: string) => String(v),
    archivedOrders: () => db.archivedOrders,
    render: () => undefined,
    cacheCrmWorkspace: () => undefined,
    cloudStatus: () => undefined,
    alert: (message: string) => alerts.push(message),
    console,
  });
  vm.runInContext(`function projectArchiveOwnerOnly() { if (currentUser()?.role === 'owner') return true; alert('Удалять и восстанавливать проекты может только владелец.'); return false; }
${html.slice(start, end)}; Object.assign(this, { openPurgeProjectModal, purgeProjectForever });`, context);
  return { crm: context as unknown as { openPurgeProjectModal: (id: string) => Promise<void>; purgeProjectForever: (id: string) => Promise<void> }, db, state, requests, alerts, checked };
}

test("the confirmation says it cannot be undone and offers the contact when it has other projects", async () => {
  const { crm, state, requests } = loadLegacy("owner", [{ project_numbers: ["R-1"], client_name: "Тест", other_project_count: 1 }]);
  await crm.openPurgeProjectModal("o1");
  assert.deepEqual(requests[0], { projectId: "o1", withContact: false, dryRun: true });
  assert.match(state.modal, /Вернуть его будет нельзя/);
  assert.match(state.modal, /Только этот проект/);
  assert.match(state.modal, /Проект и контакт вместе со всеми его проектами/);
  assert.match(state.modal, /id="purge-go"[^>]*disabled/, "the button waits for «понимаю»");
});

test("the owner deletes for good and the tab forgets the project and the contact", async () => {
  const { crm, db, state, requests } = loadLegacy("owner", [
    { legacy_order_ids: ["o1", "o2"], legacy_client_id: "c1", project_numbers: ["R-1", "R-2"], contact_removed: true },
  ]);
  await crm.purgeProjectForever("o1");
  assert.deepEqual(requests[0], { projectId: "o1", withContact: true, dryRun: false });
  assert.deepEqual(db.orders.map((o: Json) => o.id), ["o3"]);
  assert.deepEqual(db.archivedOrders, []);
  assert.deepEqual(db.clients.map((c: Json) => c.id), ["c2"]);
  assert.equal(state.openOrderId, null);
  assert.equal(state.modal, null);
});

test("a manager cannot delete for good, and nothing goes without «понимаю»", async () => {
  const manager = loadLegacy("manager");
  await manager.crm.openPurgeProjectModal("o1");
  await manager.crm.purgeProjectForever("o1");
  assert.equal(manager.requests.length, 0);
  assert.match(manager.alerts[0], /только владелец/);

  const owner = loadLegacy("owner");
  owner.checked.ack = false;
  await owner.crm.purgeProjectForever("o1");
  assert.equal(owner.requests.length, 0);
});

test("the archive window and the delete window both offer «Удалить навсегда»", () => {
  assert.match(html, /onclick="openPurgeProjectModal\('\$\{o\.id\}'\)">Удалить навсегда…<\/button>/);
  assert.match(html, /onclick="restoreProject\('\$\{o\.id\}'\)">Восстановить<\/button>\s*<button[^>]*onclick="openPurgeProjectModal\('\$\{o\.id\}'\)">Удалить навсегда<\/button>/);
});

test("a project number freed by a permanent delete is never given to a new project", () => {
  const start = html.indexOf("function projectNumberSequence() {");
  const end = html.indexOf("\n}\n", start) + 2;
  assert.ok(start > 0 && end > start, "projectNumberSequence not found");
  const db: Json = { orders: [{ id: "o1", number: "R-1" }], archivedOrders: [] };
  const context = vm.createContext({ db });
  vm.runInContext(`${html.slice(start, end)}; this.projectNumberSequence = projectNumberSequence;`, context);
  const next = () => (context as unknown as { projectNumberSequence: () => number }).projectNumberSequence();
  assert.equal(next(), 2);
  const { payload } = planProjectPurge({ orders: [{ id: "o1", number: "R-1" }, { id: "o7", number: "R-7", clientId: "c1" }], clients: [{ id: "c1" }] }, "o7", false) as { payload: Json };
  db.purgedRecords = payload.purgedRecords;
  assert.equal(next(), 8, "R-7 was deleted for good, so the next project is R-8");
});

test("a stale tab cannot bring back a deleted project's task, call, message or notification", () => {
  const current = { ...workspace(), purgedRecords: { orders: ["o1", "o2"], clients: ["c1"], topNumber: 2 } };
  const stale = {
    ...workspace(),
    tasks: [{ id: "t1", orderId: "o1", title: "edited in another tab" }, { id: "t9", orderId: "o3" }],
    calls: [{ id: "k1", clientId: "c1" }],
    messages: [{ id: "m1", orderId: "o2" }],
    notifications: [{ id: "n1", link: "#/order/o1" }, { id: "n3", link: "#/order/o3" }],
    purchaseRequests: [{ id: "p1", orderId: "o1", status: "draft" }, { id: "p2", orderId: "o1", status: "ordered" }],
    coldProspects: [{ id: "cp1", clientId: "c1" }],
  };
  const saved = enforcePurgeTombstones(current, stale) as Json;
  assert.deepEqual(saved.tasks.map((t: Json) => t.id), ["t9"]);
  assert.deepEqual(saved.calls, []);
  assert.deepEqual(saved.messages, []);
  assert.deepEqual(saved.notifications.map((n: Json) => n.id), ["n3"]);
  assert.deepEqual(saved.purchaseRequests, [{ id: "p2", orderId: null, status: "ordered" }]);
  assert.equal(saved.coldProspects[0].clientId, null);
});

test("the short project form never reuses a deleted project's number", () => {
  const input = { firstName: "Тест", lastName: "Клиент", phone: "3105550123", address: "1 Main St", source: "direct", serviceId: "solar_film" };
  const at = new Date("2026-12-18T18:00:00Z");
  const payload = { clients: [], orders: [{ id: "o6", number: "R-261218-006" }], purgedRecords: { orders: ["o7"], clients: [], topNumber: 7 } };
  const made = buildQuickProject(payload as any, input as any, { legacyUserId: "u1" }, at);
  assert.equal(made.order.number, "R-261218-008");
});
