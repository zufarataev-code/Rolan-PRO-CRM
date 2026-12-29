import assert from "node:assert/strict";
import test from "node:test";

import { issueWorkOrders, workOrderAutoSendOn, workOrderFingerprint } from "./issue";
import { sendWorkOrderToInstallers, workOrdersAfterSave } from "./send";

const NOW = "2026-12-29T18:00:00.000Z";

function project(extra: Record<string, unknown> = {}) {
  return {
    id: "o1",
    number: "R-2612-014",
    status: "proposal_accepted",
    installationAt: "2026-12-30T17:00:00.000Z",
    installerIds: ["i1", "i2"],
    address: "100 Test Street",
    notes: "Собака, вход через гараж",
    serviceSchedules: [{ id: "film", installationAt: "2026-12-30T17:00:00.000Z", installerIds: ["i1", "i2"] }],
    extraServices: [{ id: "s1", label: "Солнцезащитная плёнка", qty: 79, unitPrice: 14 }],
    measurements: { rooms: [{ id: "r1", name: "Гостиная", windows: [{ id: "w1", name: "Окно 2", width: 900, height: 1800, glassType: "", catalogId: "sp35" }] }] },
    ...extra,
  };
}

test("confirming the installation creates work order version 1, and a later date raises the version", () => {
  const before = { orders: [project()] };
  const confirmed = { orders: [project({ status: "installation_scheduled" })] };
  const first = issueWorkOrders(before, confirmed, NOW);
  assert.deepEqual(first, [{ orderId: "o1", version: 1, created: true, bumped: false }]);
  const sheet = (confirmed.orders[0] as unknown as { workOrder: { version: number; fingerprint: string } }).workOrder;
  assert.equal(sheet.version, 1);
  assert.equal(sheet.fingerprint, workOrderFingerprint(confirmed.orders[0]));
  assert.doesNotMatch(sheet.fingerprint, /unitPrice|14/);

  const moved = { orders: [{ ...confirmed.orders[0], installationAt: "2026-12-31T17:00:00.000Z" }] };
  const second = issueWorkOrders(confirmed, moved, "2026-12-29T19:00:00.000Z");
  assert.deepEqual(second, [{ orderId: "o1", version: 2, created: false, bumped: true }]);
  assert.equal((moved.orders[0] as unknown as { workOrder: { version: number } }).workOrder.version, 2);

  const same = { orders: [structuredClone(moved.orders[0])] };
  assert.deepEqual(issueWorkOrders(moved, same, NOW), []);
  assert.equal((same.orders[0] as unknown as { workOrder: { version: number } }).workOrder.version, 2);

  const resized = { orders: [structuredClone(same.orders[0])] };
  (resized.orders[0] as unknown as { measurements: { rooms: { windows: { actualWidth?: number }[] }[] } }).measurements.rooms[0].windows[0].actualWidth = 940;
  const third = issueWorkOrders(same, resized, NOW);
  assert.deepEqual(third, [{ orderId: "o1", version: 3, created: false, bumped: true }]);
});

test("a draft plan before confirmation does not create a work order", () => {
  const draft = { orders: [project()] };
  assert.deepEqual(issueWorkOrders({ orders: [] }, draft, NOW), []);
  assert.equal((draft.orders[0] as unknown as { workOrder?: unknown }).workOrder, undefined);
});

test("automatic sending stays off until the owner turns the toggle on", async () => {
  assert.equal(workOrderAutoSendOn({ settings: {} }), false);
  assert.equal(workOrderAutoSendOn({ settings: { automations: { workOrderAutoSend: true } } }), true);
  const after = { settings: { automations: {} }, orders: [project({ status: "installation_scheduled", workOrder: { version: 1, createdAt: NOW, updatedAt: NOW, fingerprint: "x" } })] };
  const calls: string[] = [];
  const sent = await workOrdersAfterSave({ orders: [] }, after, {
    payload: async () => after,
    save: async () => { calls.push("save"); },
    ready: async () => true,
    send: async () => { calls.push("telegram"); return { ok: true }; },
  });
  assert.deepEqual(sent, []);
  assert.deepEqual(calls, []);
});

test("manual send writes a cabinet notice and uses the existing bot, without SMS", async () => {
  const payload = {
    users: [{ id: "i1", name: "Renat", role: "installer", phone: "+13105550105", telegramChatId: "111", active: true }],
    notifications: [] as Record<string, unknown>[],
    orders: [project({ status: "installation_scheduled", installerIds: ["i1"], serviceSchedules: [{ id: "film", installationAt: "2026-12-30T17:00:00.000Z", installerIds: ["i1"] }], workOrder: { version: 1, createdAt: NOW, updatedAt: NOW, fingerprint: "x" } })],
  };
  const texts: string[] = [];
  const result = await sendWorkOrderToInstallers("o1", {
    payload: async () => payload,
    save: async () => undefined,
    ready: async () => true,
    send: async (_chat, html) => { texts.push(html); return { ok: true }; },
    now: () => NOW,
  });
  assert.equal(result.ok, true);
  assert.equal(result.cabinet, 1);
  assert.equal(result.telegram, 1);
  assert.equal(payload.notifications.length, 1);
  assert.equal(payload.notifications[0].userId, "i1");
  assert.match(String(payload.notifications[0].body), /R-2612-014/);
  assert.match(texts[0], /Заказ-наряд/);
  assert.doesNotMatch(JSON.stringify(payload), /twilio|sms/i);
});
