import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { ROLE_CODES } from "@/lib/auth/constants";
import { createFieldWorkspace, fieldActSignatureResults, mergeFieldWorkspace } from "./field-workspace";

const workspace = {
  users: [
    { id: "owner", role: "owner", name: "Owner", hourlyRate: 100 },
    { id: "measure", role: "measurer", name: "Timur", commissionPct: 10 },
    { id: "install", role: "installer", name: "Installer", payConfig: { ratePerSqft: 5 } },
  ],
  clients: [
    { id: "client-a", name: "Assigned", phone: "+1", lifetimeValue: 10000 },
    { id: "client-b", name: "Other", phone: "+2" },
  ],
  orders: [
    {
      id: "order-a",
      clientId: "client-a",
      managerId: "owner",
      measurerId: "measure",
      installerIds: ["install"],
      status: "measurement_scheduled",
      pricePerM2: 125,
      paid: 500,
      measurements: {
        rooms: [{ id: "room", windows: [{ id: "window", width: 100, pricePerSqft: 25 }] }],
      },
      timeline: [
        { key: "measurement_scheduled" },
        { key: "payment_received", amount: 500 },
      ],
    },
    {
      id: "order-b",
      clientId: "client-b",
      measurerId: "someone-else",
      installerIds: [],
      status: "new",
      pricePerM2: 200,
    },
  ],
  notifications: [{ id: "n1", orderId: "order-a" }, { id: "n2", orderId: "order-b" }],
  tasks: [
    { id: "task-a", teamIds: ["measure"], responsibleId: "measure", status: "open", createdBy: "owner" },
    { id: "task-b", teamIds: ["someone-else"], responsibleId: "someone-else", status: "open" },
  ],
  settings: {
    companyName: "Rolan PRO",
    currency: "$",
    catalog: [{ id: "film", brand: "Rolan", model: "SP-5", retailPerSqft: 20, materialCost: 3 }],
    companyOverhead: 10000,
    stripe: { secretKey: "secret" },
  },
  vendors: [{ id: "vendor", name: "Supplier", dealerPrice: 4 }],
  inventory: [{ id: "roll", catalogId: "film", costTotal: 500 }],
  purchaseRequests: [{ id: "request", itemId: "film", quotedPrice: 300 }],
};

test("surveyor receives only assigned work and no customer or company money", () => {
  const field = createFieldWorkspace(workspace, [ROLE_CODES.CONSULTANT], ["measure"]);
  const orders = field.orders as Array<Record<string, unknown>>;
  const clients = field.clients as Array<Record<string, unknown>>;
  const settings = field.settings as Record<string, unknown>;

  assert.deepEqual(field._allowedLegacyUserIds, ["measure"]);
  assert.deepEqual(orders.map((order) => order.id), ["order-a"]);
  assert.deepEqual(clients.map((client) => client.id), ["client-a"]);
  assert.equal("pricePerM2" in orders[0], false);
  assert.equal("paid" in orders[0], false);
  assert.equal("lifetimeValue" in clients[0], false);
  assert.equal("companyOverhead" in settings, false);
  assert.equal("stripe" in settings, false);
  assert.equal("vendors" in field, false);
  assert.equal("inventory" in field, false);
  assert.equal("purchaseRequests" in field, false);
  assert.equal(
    (orders[0].timeline as Array<{ key: string }>).some((event) => event.key === "payment_received"),
    false,
  );
  const film = settings.catalog as Array<Record<string, unknown>>;
  assert.equal("retailPerSqft" in film[0], false);
  assert.equal("materialCost" in film[0], false);
  assert.deepEqual((field.tasks as Array<Record<string, unknown>>).map((task) => task.id), ["task-a"]);
});

test("the assigned surveyor reads the owner's HID permission without gaining settings write access", () => {
  const configured = { ...workspace, settings: { ...workspace.settings, inputUnits: "inches", measureLaserHidEnabled: true } };
  const surveyor = createFieldWorkspace(configured, [ROLE_CODES.CONSULTANT], ["measure"]);
  const settings = surveyor.settings as Record<string, unknown>;
  assert.equal(settings.measureLaserHidEnabled, true);
  assert.equal(settings.inputUnits, "inches");
  assert.equal("stripe" in settings, false);
  const installerSettings = createFieldWorkspace(configured, [ROLE_CODES.INSTALLER], ["install"]).settings as Record<string, unknown>;
  assert.equal("measureLaserHidEnabled" in installerSettings, false);
  const merged = mergeFieldWorkspace(configured, { ...surveyor, settings: { ...settings, measureLaserHidEnabled: false, inputUnits: "mm" } }, [ROLE_CODES.CONSULTANT], ["measure"]) as Record<string, unknown>;
  assert.equal((merged.settings as Record<string, unknown>).measureLaserHidEnabled, true);
  assert.equal((merged.settings as Record<string, unknown>).inputUnits, "inches");
  const offSettings = createFieldWorkspace({ ...configured, settings: { ...configured.settings, measureLaserHidEnabled: false } }, [ROLE_CODES.CONSULTANT], ["measure"]).settings as Record<string, unknown>;
  assert.equal(offSettings.measureLaserHidEnabled, false);
  const malformed = createFieldWorkspace({ ...configured, settings: { ...configured.settings, measureLaserHidEnabled: { secret: "not a flag" } } }, [ROLE_CODES.CONSULTANT], ["measure"]).settings as Record<string, unknown>;
  assert.equal(malformed.measureLaserHidEnabled, false);
});

test("installer sees masked payout details and a save keeps the full value only on the server card", () => {
  const field = createFieldWorkspace({
    ...workspace,
    users: workspace.users.map((user) => user.id === "install" ? { ...user, payoutDetails: { method: "Zelle", zelle: "pay@example.com", account: "123456789" } } : user),
  }, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  const installer = field.users.find((user: { id: string }) => user.id === "install");
  assert.equal(installer.payoutPublic.zelle, "••••@example.com");
  assert.equal("payoutDetails" in installer, false);
  const merged = mergeFieldWorkspace(workspace, {
    ...field,
    users: field.users.map((user: { id: string }) => user.id === "install" ? { ...user, payoutDetails: { method: "Банк", account: "99887766", routing: "111000025" } } : user),
  }, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  const saved = merged.users.find((user: { id: string }) => user.id === "install");
  assert.equal(saved.payoutDetails.account, "99887766");
  assert.equal(saved.payoutHistory.at(-1).masked, "••••7766");
});

test("installer receives only their own compensation configuration", () => {
  const field = createFieldWorkspace(workspace, [ROLE_CODES.INSTALLER], ["install"]);
  const users = field.users as Array<Record<string, unknown>>;
  const installer = users.find((user) => user.id === "install");
  const owner = users.find((user) => user.id === "owner");

  assert.deepEqual(installer?.payConfig, { ratePerSqft: 5 });
  assert.equal("hourlyRate" in (owner || {}), false);
});

test("server role change immediately switches a linked legacy card from surveyor to installer", () => {
  const transitionedWorkspace = {
    ...workspace,
    orders: [
      ...workspace.orders,
      {
        id: "order-install-after-role-change",
        clientId: "client-b",
        measurerId: "someone-else",
        installerIds: ["measure"],
        status: "installation_scheduled",
      },
    ],
  };

  const field = createFieldWorkspace(
    transitionedWorkspace,
    [ROLE_CODES.INSTALLER],
    ["measure"],
  );
  const users = field.users as Array<Record<string, unknown>>;
  const orders = field.orders as Array<Record<string, unknown>>;

  assert.equal(users.find((user) => user.id === "measure")?.role, "installer");
  assert.deepEqual(orders.map((order) => order.id), ["order-install-after-role-change"]);
});

test("field save updates operational facts but cannot change money or assignments", () => {
  const submitted = createFieldWorkspace(workspace, [ROLE_CODES.CONSULTANT], ["measure"]);
  const submittedOrders = submitted.orders as Array<Record<string, unknown>>;
  submittedOrders[0].status = "measurement_done";
  submittedOrders[0].measurements = {
    rooms: [{ id: "room", windows: [{ id: "window", width: 200 }] }],
  };
  submittedOrders[0].pricePerM2 = 1;
  submittedOrders[0].measurerId = "attacker";
  const submittedTasks = submitted.tasks as Array<Record<string, unknown>>;
  submittedTasks[0].status = "done";
  submittedTasks[0].doneAt = "2026-09-02T12:00:00Z";

  const merged = mergeFieldWorkspace(workspace, submitted, [ROLE_CODES.CONSULTANT], ["measure"]);
  const order = (merged.orders as Array<Record<string, unknown>>)[0];

  assert.equal(order.status, "measurement_done");
  assert.deepEqual(order.measurements, {
    rooms: [{ id: "room", windows: [{ id: "window", width: 200, pricePerSqft: 25 }] }],
  });
  assert.equal(order.pricePerM2, 125);
  assert.equal(order.measurerId, "measure");
  assert.equal((merged.tasks as Array<Record<string, unknown>>)[0].status, "done");
  assert.equal(
    (order.timeline as Array<{ key: string }>).some((event) => event.key === "payment_received"),
    true,
  );

  submittedOrders[0].status = "completed";
  const forbiddenStatus = mergeFieldWorkspace(workspace, submitted, [ROLE_CODES.CONSULTANT], ["measure"]);
  assert.equal((forbiddenStatus.orders as Array<Record<string, unknown>>)[0].status, "measurement_scheduled");
});

// UI stage 1, Codex review r1 (b1): «расчёт изменён» lines carried a price («Изменена цена «X»:
// $900», «Итог проекта задан вручную: $A → $B»). Field roles do not get them; a field save keeps them.
test("field roles never read the commercial «estimate reopened» history; a field save keeps it", () => {
  const reopened = { at: "2026-12-06T10:00:00.000Z", key: "project_estimate_reopened", by: "owner", note: "Изменена цена «Smart PDLC»: $900" };
  const priced = {
    ...workspace,
    orders: [{ ...workspace.orders[0], timeline: [{ at: "2026-12-05T10:00:00.000Z", key: "measurement_scheduled" }, reopened] }, workspace.orders[1]],
  };
  const installing = { ...priced, orders: [{ ...priced.orders[0], status: "installation_scheduled" }, workspace.orders[1]] };
  const views = [
    createFieldWorkspace(priced, [ROLE_CODES.CONSULTANT], ["measure"]),
    createFieldWorkspace(installing, [ROLE_CODES.INSTALLER], ["install"]),
  ];
  for (const field of views) {
    const order = (field.orders as Array<Record<string, any>>).find((item) => item.id === "order-a");
    assert.ok(order, "the assigned project is in the field workspace");
    assert.deepEqual(order.timeline.map((event: { key: string }) => event.key), ["measurement_scheduled"]);
    assert.doesNotMatch(JSON.stringify(field), /\$900/);
  }
  const submitted = createFieldWorkspace(priced, [ROLE_CODES.CONSULTANT], ["measure"]);
  const merged = mergeFieldWorkspace(priced, submitted, [ROLE_CODES.CONSULTANT], ["measure"]);
  const order = (merged.orders as Array<Record<string, any>>)[0];
  assert.deepEqual(order.timeline.find((event: { key: string }) => event.key === "project_estimate_reopened"), reopened, "the owner's line stays as saved");
  // The browser hides the same lines from anyone who does not own the project.
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = html.indexOf("const ORDER_FINANCIAL_TIMELINE_KEYS");
  assert.match(html.slice(start, html.indexOf("]);", start)), /'project_estimate_reopened'/);
});

// UI stage 1, Codex review r2 (a4/b1): «расчёт подтверждён» (total, margin) and «принят оплатой»
// (paid sum) are commercial too.
test("field roles never read «estimate approved» or «accepted by payment»; a field save keeps them", () => {
  const approved = { at: "2026-12-06T10:00:00.000Z", key: "project_estimate_approved", by: "owner", note: "Расчёт подтверждён: $4 200, маржа 41.0%" };
  const paidAccept = { at: "2026-12-06T11:00:00.000Z", key: "accepted_by_payment", by: "owner", note: "Клиент оплатил $1 000 без КП — проект принят" };
  const priced = {
    ...workspace,
    orders: [{ ...workspace.orders[0], timeline: [{ at: "2026-12-05T10:00:00.000Z", key: "measurement_scheduled" }, approved, paidAccept] }, workspace.orders[1]],
  };
  const installing = { ...priced, orders: [{ ...priced.orders[0], status: "installation_scheduled" }, workspace.orders[1]] };
  const views = [
    createFieldWorkspace(priced, [ROLE_CODES.CONSULTANT], ["measure"]),
    createFieldWorkspace(installing, [ROLE_CODES.INSTALLER], ["install"]),
  ];
  for (const field of views) {
    const order = (field.orders as Array<Record<string, any>>).find((item) => item.id === "order-a");
    assert.ok(order, "the assigned project is in the field workspace");
    assert.deepEqual(order.timeline.map((event: { key: string }) => event.key), ["measurement_scheduled"]);
    assert.doesNotMatch(JSON.stringify(field), /\$4 200|маржа|\$1 000/);
  }
  for (const [source, roles, perms] of [[priced, [ROLE_CODES.CONSULTANT], ["measure"]], [installing, [ROLE_CODES.INSTALLER], ["install"]]] as const) {
    const submitted = createFieldWorkspace(source, [...roles], [...perms]);
    const merged = mergeFieldWorkspace(source, submitted, [...roles], [...perms]);
    const timeline = (merged.orders as Array<Record<string, any>>)[0].timeline;
    assert.deepEqual(timeline.find((event: { key: string }) => event.key === "project_estimate_approved"), approved, "the owner's line stays as saved");
    assert.deepEqual(timeline.find((event: { key: string }) => event.key === "accepted_by_payment"), paidAccept, "the owner's line stays as saved");
  }
  // The browser hides the same lines from anyone who does not own the project.
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = html.indexOf("const ORDER_FINANCIAL_TIMELINE_KEYS");
  const keys = html.slice(start, html.indexOf("]);", start) + 3);
  const ctx: any = { orderUserOwns: () => false, currentUser: () => ({ role: "measurer" }) };
  vm.createContext(ctx);
  vm.runInContext(keys.replace("const ORDER_FINANCIAL_TIMELINE_KEYS", "var ORDER_FINANCIAL_TIMELINE_KEYS") + html.slice(html.indexOf("function orderTimelineForUser("), html.indexOf("\n}\n", html.indexOf("function orderTimelineForUser(")) + 3), ctx);
  assert.deepEqual(ctx.orderTimelineForUser(priced.orders[0], { role: "measurer" }).map((event: { key: string }) => event.key), ["measurement_scheduled"]);
});

test("installer workday stays inside the actual legacy CRM after duplicate shell removal", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /key === 'workday' && user\?\.role === 'installer'/);
  assert.match(html, /function renderCanonicalInstallerWorkday\(\)/);
  assert.match(html, /\/api\/v1\/installer-work-sessions/);
  assert.match(html, /Рабочая геолокация/);
});

test("an employee with surveyor and installer cards keeps both roles in their workspace", async () => {
  const { createFieldWorkspace } = await import("./field-workspace");
  const payload = {
    users: [
      { id: "u_z1", role: "measurer", name: "Timur" },
      { id: "u_i1", role: "installer", name: "Timur" },
    ],
    orders: [],
  };
  const workspace = createFieldWorkspace(payload, ["CONSULTANT", "INSTALLER"], ["u_z1", "u_i1"]) as unknown as {
    users: Array<{ id: string; role: string }>;
  };
  const roles = Object.fromEntries(workspace.users.map((user) => [user.id, user.role]));
  assert.equal(roles.u_z1, "measurer");
  assert.equal(roles.u_i1, "installer");
});

test("an installer receives the owner's installer rate directory; a surveyor does not", () => {
  const payload = {
    users: [{ id: "u_i1", role: "installer", name: "Installer" }],
    orders: [],
    settings: {
      companyName: "Rolan PRO",
      installerRates: { serviceTypes: { SMART_FILM: 6, SAFETY_FILM: 3 }, workTypes: { connect: 50 } },
      pricePerM2: 99,
    },
  };
  const installer = createFieldWorkspace(payload, [ROLE_CODES.INSTALLER], ["u_i1"]);
  assert.deepEqual(installer.settings.installerRates, { serviceTypes: { SMART_FILM: 6, SAFETY_FILM: 3 }, workTypes: { connect: 50 } });
  assert.equal("pricePerM2" in installer.settings, false, "client prices stay hidden");
  const surveyor = createFieldWorkspace(payload, [ROLE_CODES.CONSULTANT], ["u_z1"]);
  assert.equal("installerRates" in surveyor.settings, false);
});

test("an installer's cabinet gets only their own bonuses, and a field save never writes them", () => {
  const workspace = {
    users: [{ id: "install", name: "Ренат", role: "installer", payConfig: { type: "per_sqft", guaranteedMonthly: 5000 } }, { id: "other", name: "Other", role: "installer" }],
    orders: [],
    payrollBonuses: [
      { id: "b1", userId: "install", amount: 250, date: "2026-11-20", note: "Malibu", createdBy: "owner" },
      { id: "b2", userId: "other", amount: 999, date: "2026-11-20" },
    ],
  };
  const field = createFieldWorkspace(workspace, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  assert.deepEqual(field.payrollBonuses, [{ id: "b1", userId: "install", amount: 250, date: "2026-11-20", note: "Malibu" }]);
  assert.equal(field.users.find((u: any) => u.id === "install").payConfig.guaranteedMonthly, 5000);
  const merged = mergeFieldWorkspace(workspace, { ...field, payrollBonuses: [{ id: "x", userId: "install", amount: 1e6, date: "2026-11-21" }] }, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  assert.equal(merged.payrollBonuses.length, 2);
  assert.equal(merged.payrollBonuses[0].id, "b1");
});

// P0, 2026-12-06 (#1): the server dropped the installer's act signature; R-002 was signed twice.
const PNG = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 2, 88, 0, 0, 0, 220]).toString("base64")}`;
function actWorkspace(status = "installation_done") {
  return {
    users: [
      { id: "owner", role: "owner", name: "Owner" },
      { id: "install", role: "installer", name: "Installer" },
      { id: "other", role: "installer", name: "Other" },
      { id: "z1", role: "measurer", name: "Timur" },
      { id: "i1", role: "installer", name: "Timur" },
    ],
    clients: [{ id: "c", name: "Client" }],
    orders: [{
      id: "act", clientId: "c", managerId: "owner", measurerId: "z1", installerIds: ["install"], status,
      price: 1000, paid: 0, payments: [], timeline: [{ at: "2026-12-05T10:00:00.000Z", key: "installation_done" }],
    }],
    settings: { companyName: "Rolan PRO" },
  } as Record<string, any>;
}
function signedSubmission(base: Record<string, any>, roles: string[], ids: string[], overrides: Record<string, unknown> = {}, attemptId = "act_attempt_1") {
  const field = createFieldWorkspace(base, roles, ids) as Record<string, any>;
  const order = field.orders.find((item: Record<string, any>) => item.id === "act") || { id: "act" };
  if (!field.orders.includes(order)) field.orders.push(order);
  // The attempt (review #1) is what the server reads; a forged act, date or status is ignored.
  order.actSignatureAttempt = { attemptId, name: "Galina", image: PNG, work: ["Black Silver — 120 sq ft"], ...overrides };
  order.status = "act_signed";
  order.actSignedAt = "1999-01-01T00:00:00.000Z";
  order.actSignature = { name: "Forged", signedAt: "1999-01-01T00:00:00.000Z", collectedBy: "attacker", image: PNG };
  order.timeline = [...(order.timeline || []), { at: "1999-01-01T00:00:00.000Z", key: "act_signature", by: "attacker", note: "fake" }, { at: "1999-01-01T00:00:00.000Z", key: "act_signed", by: "attacker" }];
  order.price = 1;
  order.paid = 1000;
  order.payments = [{ amount: 1000 }];
  return field;
}
const actOrder = (merged: Record<string, any>) => merged.orders.find((order: Record<string, any>) => order.id === "act");
const actEvents = (order: Record<string, any>) => order.timeline.filter((event: Record<string, any>) => event.key === "act_signature");

test("an assigned installer signs the act once; the server stamps date, collector and history", () => {
  const base = actWorkspace();
  const before = Date.now();
  const merged = mergeFieldWorkspace(base, signedSubmission(base, [ROLE_CODES.INSTALLER], ["install"]), [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  const order = actOrder(merged);
  assert.equal(order.status, "act_signed");
  assert.equal(order.actSignature.name, "Galina");
  assert.equal(order.actSignature.image, PNG);
  assert.deepEqual(order.actSignature.work, ["Black Silver — 120 sq ft"]);
  assert.equal(order.actSignature.collectedBy, "install", "collector is the signed-in installer, not the browser's value");
  assert.notEqual(order.actSignature.signedAt, "1999-01-01T00:00:00.000Z");
  assert.ok(Date.parse(order.actSignature.signedAt) >= before - 1000);
  assert.equal(order.actSignedAt, order.actSignature.signedAt, "one date for both");
  assert.equal(actEvents(order).length, 1);
  assert.equal(actEvents(order)[0].by, "install");
  assert.equal(order.price, 1000, "prices are not taken from the field");
  assert.equal(order.paid, 0, "payments are not taken from the field");
  assert.deepEqual(order.payments, []);

  // A repeated or stale save keeps the first act, its date and one history record.
  const again = signedSubmission(merged, [ROLE_CODES.INSTALLER], ["install"], { name: "Someone else" });
  const repeat = actOrder(mergeFieldWorkspace(merged, again, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>);
  assert.equal(repeat.actSignature.name, "Galina");
  assert.equal(repeat.actSignature.signedAt, order.actSignature.signedAt);
  assert.equal(actEvents(repeat).length, 1);
  const stale = createFieldWorkspace(base, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  const staleOrder = actOrder(mergeFieldWorkspace(merged, stale, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>);
  assert.equal(staleOrder.status, "act_signed", "a browser that has not seen the act does not take it back");
  assert.equal(staleOrder.actSignature.name, "Galina");
  assert.equal(actEvents(staleOrder).length, 1);
  // A later status is kept too.
  const paid = structuredClone(merged); actOrder(paid).status = "payment_received";
  assert.equal(actOrder(mergeFieldWorkspace(paid, stale, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>).status, "payment_received");
});

test("a malformed or oversized act signature is refused", () => {
  const bad: Array<Record<string, unknown>> = [
    { name: "" },
    { name: "x".repeat(121) },
    { image: "data:image/jpeg;base64,/9j/4AAQ" },
    { image: "data:image/png;base64,not base64!" },
    { image: `data:image/png;base64,${Buffer.from("GIF89a-not-a-png-file").toString("base64")}` },
    { image: `data:image/png;base64,${"A".repeat(400_000)}` },
    { work: "one line" },
    { work: Array.from({ length: 41 }, () => "line") },
    { work: ["x".repeat(301)] },
    { work: [42] },
  ];
  for (const overrides of bad) {
    const base = actWorkspace();
    const order = actOrder(mergeFieldWorkspace(base, signedSubmission(base, [ROLE_CODES.INSTALLER], ["install"], overrides), [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>);
    assert.equal(order.status, "installation_done", JSON.stringify(overrides).slice(0, 60));
    assert.equal(order.actSignature, undefined);
    assert.equal(order.actSignedAt, undefined);
    assert.equal(actEvents(order).length, 0, "no history record of a signature the server did not take");
  }
});

test("only an installer on the saved crew signs, and only after the installation is done", () => {
  const cases: Array<[string, Record<string, any>, string[], string[]]> = [
    ["another installer's project", actWorkspace(), [ROLE_CODES.INSTALLER], ["other"]],
    ["the surveyor of the project", actWorkspace(), [ROLE_CODES.CONSULTANT], ["z1"]],
    ["two roles, assigned only to measure", actWorkspace(), [ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER], ["z1", "i1"]],
    ["before the installation is done", actWorkspace("installation_in_progress"), [ROLE_CODES.INSTALLER], ["install"]],
  ];
  for (const [label, base, roles, ids] of cases) {
    const merged = mergeFieldWorkspace(base, signedSubmission(base, roles, ids), roles, ids) as Record<string, any>;
    const order = actOrder(merged);
    assert.equal(order.actSignature, undefined, label);
    assert.notEqual(order.status, "act_signed", label);
    assert.equal(actEvents(order).length, 0, label);
  }
});

// P0 review #2: only the employee's own active installer cards, resolved like GET.
test("a surveyor card on the crew, a switched-off card or a shared legacy id does not sign", () => {
  const surveyorOnCrew = actWorkspace(); surveyorOnCrew.orders[0].installerIds = ["z1"];
  const roles = [ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER];
  let order = actOrder(mergeFieldWorkspace(surveyorOnCrew, signedSubmission(surveyorOnCrew, roles, ["z1", "i1"]), roles, ["z1", "i1"]) as Record<string, any>);
  assert.equal(order.actSignature, undefined, "the employee's surveyor card is not an installer card");
  assert.equal(order.status, "installation_done");

  const switchedOff = actWorkspace(); switchedOff.users[1].active = false;
  order = actOrder(mergeFieldWorkspace(switchedOff, signedSubmission(switchedOff, [ROLE_CODES.INSTALLER], ["install"]), [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>);
  assert.equal(order.actSignature, undefined, "a switched-off installer card");

  // The session still carries a shared legacy id ("install"); the directory resolves this
  // employee to "other" only (as GET does), so the act is not signed through "install".
  const shared = actWorkspace();
  order = actOrder(mergeFieldWorkspace(shared, signedSubmission(shared, [ROLE_CODES.INSTALLER], ["install"]), [ROLE_CODES.INSTALLER], ["install", "other"],
    { actSignerLegacyIds: ["other"] }) as Record<string, any>);
  assert.equal(order.actSignature, undefined, "a shared legacy id is not the employee's own card");
  // The same employee resolved to "install" signs.
  order = actOrder(mergeFieldWorkspace(shared, signedSubmission(shared, [ROLE_CODES.INSTALLER], ["install"]), [ROLE_CODES.INSTALLER], ["install", "other"],
    { actSignerLegacyIds: ["install"] }) as Record<string, any>);
  assert.equal(order.actSignature.collectedBy, "install");
});

// P0 review #2, round 3: project access in the merge and the visibility of the act result use
// the same directory-resolved ids as the signature check (the route passes actSignerLegacyIds).
test("the directory-resolved ids decide project access and act result visibility, not the session's shared id", () => {
  const roles = [ROLE_CODES.INSTALLER];
  const shared = actWorkspace();
  // The session carries the shared id "install"; the directory resolves this employee to "other".
  const submission = signedSubmission(shared, roles, ["install"], { }, "act_shared");
  submission.orders.find((order: Record<string, any>) => order.id === "act").notes = "через чужую карточку";
  const directoryIds = ["other"];
  const merged = mergeFieldWorkspace(shared, submission, roles, directoryIds, { actSignerLegacyIds: directoryIds }) as Record<string, any>;
  assert.equal(actOrder(merged).actSignature, undefined);
  assert.notEqual(actOrder(merged).notes, "через чужую карточку", "no field edit of a project the employee's own card is not on");
  const visible = new Set<string>(((createFieldWorkspace(merged, roles, directoryIds) as Record<string, any>).orders || []).map((order: Record<string, any>) => String(order.id)));
  assert.equal(visible.has("act"), false);
  const [result] = fieldActSignatureResults(submission, merged, visible);
  assert.deepEqual(result, { id: "act", attemptId: "act_shared", accepted: false, reason: "not_assigned" }, "nothing of the project is returned");
  // The route uses the directory ids for the merge and for the returned field view.
  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  assert.match(route, /auth\.session\.roles,\s*actSignerLegacyIds,\s*\{ actSignerLegacyIds \}/);
  assert.match(route, /createFieldWorkspace\(nextPayload as Record<string, unknown>, auth\.session\.roles, actSignerLegacyIds\)/);
  assert.doesNotMatch(route, /createFieldWorkspace\(nextPayload as Record<string, unknown>, auth\.session\.roles, auth\.session\.user\.legacy_user_ids\)/);
});

// P0 review #1: the server answers each attempt explicitly, per project and attempt id.
test("the server answers each signing attempt: accepted, accepted again on retry, or refused with a reason", () => {
  const base = actWorkspace();
  const submission = signedSubmission(base, [ROLE_CODES.INSTALLER], ["install"], {}, "act_first");
  const merged = mergeFieldWorkspace(base, submission, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  assert.equal(actOrder(merged).actSignature.attemptId, "act_first");
  assert.equal("actSignatureAttempt" in actOrder(merged), false, "the attempt is never stored");
  const visible = new Set(["act"]);
  let [result] = fieldActSignatureResults(submission, merged, visible);
  assert.equal(result.accepted, true);
  assert.equal(result.attemptId, "act_first");
  assert.equal((result.actSignature as Record<string, any>).name, "Galina");

  // The answer was lost; the same attempt is sent again: accepted, still one act and one record.
  const retry = signedSubmission(merged, [ROLE_CODES.INSTALLER], ["install"], {}, "act_first");
  const again = mergeFieldWorkspace(merged, retry, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  [result] = fieldActSignatureResults(retry, again, visible);
  assert.equal(result.accepted, true);
  assert.equal(actEvents(actOrder(again)).length, 1);

  // A second attempt (another tab) is refused: the act is already signed, and it is returned.
  const second = signedSubmission(merged, [ROLE_CODES.INSTALLER], ["install"], { name: "Other" }, "act_second");
  [result] = fieldActSignatureResults(second, mergeFieldWorkspace(merged, second, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>, visible);
  assert.equal(result.accepted, false);
  assert.equal(result.reason, "already_signed");
  assert.equal((result.actSignature as Record<string, any>).name, "Galina");

  // Removed from the crew meanwhile: refused, and nothing of the project is returned.
  const removed = actWorkspace(); removed.orders[0].installerIds = ["other"];
  const late = signedSubmission(actWorkspace(), [ROLE_CODES.INSTALLER], ["install"], {}, "act_late");
  [result] = fieldActSignatureResults(late, mergeFieldWorkspace(removed, late, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>, new Set());
  assert.deepEqual(result, { id: "act", attemptId: "act_late", accepted: false, reason: "not_assigned" });

  const early = actWorkspace("installation_in_progress");
  const tooEarly = signedSubmission(early, [ROLE_CODES.INSTALLER], ["install"], {}, "act_early");
  [result] = fieldActSignatureResults(tooEarly, mergeFieldWorkspace(early, tooEarly, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>, visible);
  assert.equal(result.reason, "not_ready");
});

test("the field save returns the explicit act results; the browser applies them to that project and attempt only", () => {
  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  assert.match(route, /fieldActSignatureResults\(body\.payload/);
  assert.match(route, /act_signature_results, service_approval_refusals, edit_request_updates, production_stage_updates/);
  assert.match(route, /delete order\.actSignatureAttempt/);
  assert.match(route, /loadDirectoryMembers\(\(currentWorkspace\.payload as \{ users\?: unknown \}\)\.users \?\? \[\], \{ persist: false \}\)/);
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /for \(const answer of result\.data\.act_signature_results \|\| \[\]\)/);
  assert.match(stages, /if \(target\.actSignatureAttempt\?\.attemptId === answer\.attemptId\) delete target\.actSignatureAttempt;/);
  assert.doesNotMatch(stages, /if \('actSignature' in update\)/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /if \(ROLANPRO_CLOUD && !orderUserCanManage\(currentUser\(\)\)\) return confirmFieldActSignature\(oid, name, canvas\);/);
});

// P0 round 7: the frozen approved amounts are the manager's record; a field save never writes them.
test("an installer's save cannot change a project's frozen approved amounts", () => {
  const frozen = { "offering:film": { amount: 300, scope: "[]", at: "2026-12-06T10:00:00Z", source: "accepted_proposal" } };
  const workspace = {
    users: [{ id: "install", name: "Installer", role: "installer" }],
    orders: [{ id: "o1", status: "installation_scheduled", installerIds: ["install"], serviceApprovedAmounts: frozen }],
  };
  const submitted = structuredClone(workspace) as Record<string, any>;
  submitted.orders[0].serviceApprovedAmounts = { "offering:film": { amount: 1, scope: "[]" } };
  const merged = mergeFieldWorkspace(workspace, submitted, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  assert.deepEqual(merged.orders[0].serviceApprovedAmounts, frozen);
});

test("an installer receives the after-photo and geofence switches, and a window check stays on that installer", () => {
  const payload = {
    users: [{ id: "install", role: "installer", name: "Installer" }, { id: "other", role: "installer", name: "Other" }],
    orders: [{ id: "o1", installerIds: ["install", "other"], installerWindowChecks: { other: { w2: true } } }],
    settings: { installerAfterPhotosRequired: false, installerGeofenceEnabled: false, installerGeofenceRadiusMiles: 1, pricePerM2: 9 },
  };
  const field = createFieldWorkspace(payload, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  assert.equal(field.settings.installerAfterPhotosRequired, false);
  assert.equal(field.settings.installerGeofenceEnabled, false);
  assert.equal("pricePerM2" in field.settings, false);
  const submitted = structuredClone(field);
  submitted.orders[0].installerWindowChecks = { install: { w1: true }, other: { w2: false } };
  const merged = mergeFieldWorkspace(payload, submitted, [ROLE_CODES.INSTALLER], ["install"]) as Record<string, any>;
  assert.deepEqual(merged.orders[0].installerWindowChecks, { other: { w2: true }, install: { w1: true } });
});

test("Academy marks: a field worker keeps his own, sees nobody else's, and only known shapes are saved", () => {
  const team = {
    ...workspace,
    users: workspace.users.map((user) => user.id === "install" ? { ...user, academyRecord: { lessons: { one: true }, exams: {} } } : user),
    settings: { ...workspace.settings, academyVideoLinks: { one: "https://youtu.be/one" } },
  };
  const own = createFieldWorkspace(team, [ROLE_CODES.INSTALLER], ["install"]);
  const card = (list: unknown, id: string) => (list as Array<Record<string, unknown>>).find((user) => user.id === id);
  assert.deepEqual(card(own.users, "install")?.academyRecord, { lessons: { one: true }, exams: {} });
  assert.deepEqual((own.settings as Record<string, unknown>).academyVideoLinks, { one: "https://youtu.be/one" });
  const other = createFieldWorkspace(team, [ROLE_CODES.CONSULTANT], ["measure"]);
  assert.equal(card(other.users, "install")?.academyRecord, undefined);

  const submitted = structuredClone(own);
  Object.assign(card(submitted.users, "install")!, {
    role: "owner",
    academyRecord: {
      lessons: { one: true, two: true, "<b>": true },
      exams: { stage2: { score: 900, correct: 2, total: 3, passed: true, at: "2026-12-25T00:00:00.000Z", note: "x".repeat(5000) } },
      extra: "no",
    },
  });
  const merged = mergeFieldWorkspace(team, submitted, [ROLE_CODES.INSTALLER], ["install"]);
  const saved = card(merged.users, "install");
  assert.equal(saved?.role, "installer");
  assert.deepEqual(saved?.academyRecord, {
    lessons: { one: true, two: true },
    exams: { stage2: { score: 100, correct: 2, total: 3, passed: true, at: "2026-12-25T00:00:00.000Z" } },
  });
  assert.equal(card(merged.users, "measure")?.academyRecord, undefined);
});

test("a surveyor's arrival and departure persist exactly once, independent of submission", () => {
  const arrived = new Date(Date.now() - 30 * 60_000).toISOString();
  const finished = new Date(Date.now() - 10 * 60_000).toISOString();
  const roles = [ROLE_CODES.CONSULTANT];
  const ids = ["measure"];
  const input = createFieldWorkspace(workspace, roles, ids) as Record<string, any>;
  input.orders[0].measureVisit = { startedAt: arrived, startedBy: "measure", finishedAt: null };
  input.orders[0].timeline.push({key: "measure_visit_started", by: "measure", at: arrived});
  const once = mergeFieldWorkspace(workspace, input, roles, ids) as Record<string, any>;
  assert.equal(once.orders[0].measureVisit.startedAt, arrived);
  assert.equal(once.orders[0].status, "measurement_scheduled");
  const finish = createFieldWorkspace(once, roles, ids) as Record<string, any>;
  finish.orders[0].measureVisit = {...finish.orders[0].measureVisit, finishedAt: finished, finishedBy: "measure", minutes: 999};
  const twice = mergeFieldWorkspace(once, finish, roles, ids) as Record<string, any>;
  assert.equal(twice.orders[0].measureVisit.finishedAt, finished);
  assert.equal(twice.orders[0].measureVisit.minutes, 20);
  assert.equal(twice.orders[0].status, "measurement_scheduled");
  assert.equal(twice.orders[0].measurementDoneAt, undefined);
  const repeated = mergeFieldWorkspace(twice, finish, roles, ids) as Record<string, any>;
  const stale = mergeFieldWorkspace(repeated, input, roles, ids) as Record<string, any>;
  assert.equal(stale.orders[0].measureVisit.finishedAt, finished);
  for (const key of ["measure_visit_started", "measure_visit_finished"]) assert.equal(stale.orders[0].timeline.filter((x: any) => x.key === key).length, 1);
  assert.equal(stale.orders[0].paid, 500);
});

test("foreign actors and installation-only users cannot create measurement stamps", () => {
  const at = new Date().toISOString();
  for (const [roles, ids, actor] of [
    [[ROLE_CODES.CONSULTANT], ["measure"], "other"],
    [[ROLE_CODES.INSTALLER], ["install"], "install"],
  ] as const) {
    const input = createFieldWorkspace(workspace, roles, ids) as Record<string, any>;
    input.orders[0].measureVisit = {startedAt: at, startedBy: actor};
    input.orders[0].timeline.push({key: "measure_visit_started", by: actor, at});
    const result = mergeFieldWorkspace(workspace, input, roles, ids) as Record<string, any>;
    assert.equal(result.orders[0].measureVisit, undefined);
    assert.equal(result.orders[0].timeline.some((x: any) => x.key === "measure_visit_started"), false);
  }
});

test("the field workspace never includes the sales history copied into client and project notes", () => {
  const privateNote = "Call log / quote $1,432.67 / advance $716.34";
  for (const [role, id, status] of [
    [ROLE_CODES.CONSULTANT, "measure", "measurement_scheduled"],
    [ROLE_CODES.INSTALLER, "install", "installation_scheduled"],
  ] as const) {
    const order = { ...workspace.orders[0], status, notes: privateNote, manualProjectTotal: 1432.67,
      projectEstimateFingerprint: privateNote, clientFlow: [{ text: privateNote }],
      siteInfo: { notes: "Park at gate B" }, technicalNotes: "Safety glass",
      timeline: [...(workspace.orders[0].timeline || []), { key: "notes", note: privateNote }] };
    const payload = { ...workspace, orders: [order], clients: [{...workspace.clients[0], notes:privateNote}] };
    const field = createFieldWorkspace(payload, [role], [id]);
    assert.doesNotMatch(JSON.stringify(field), /Call log|1432\.67|716\.34/);
    assert.deepEqual(field.orders[0].siteInfo, order.siteInfo);
    assert.equal(field.orders[0].technicalNotes, order.technicalNotes);
    field.orders[0].notes = "stale client";
    const merged = mergeFieldWorkspace(payload, field, [role], [id]);
    const saved = (merged.orders as Record<string, unknown>[])[0];
    assert.equal(saved.notes, privateNote);
    assert.equal(saved.manualProjectTotal, 1432.67);
    assert.equal((saved.timeline as {key:string}[]).filter(row => row.key === "notes").length,1);
  }
});
