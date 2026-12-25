import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

import { ROLE_CODES } from "@/lib/auth/constants";

import {
  buildMeasurerMessageScope,
  isMeasurerMessageScoped,
  measurerMaySendTo,
  messageVisibleToMeasurer,
} from "./measurer-message-scope";

const workspace = {
  users: [
    { id: "measure-a", role: "measurer" },
    { id: "measure-b", role: "measurer" },
  ],
  clients: [
    { id: "client-a", name: "Assigned Client", phone: "(213) 555-0101", whatsappPhone: "2135550101" },
    { id: "client-b", name: "Other Client", phone: "213-555-0199" },
    { id: "client-done", name: "Past Client", phone: "213-555-0102" },
  ],
  orders: [
    { id: "order-open", clientId: "client-a", measurerId: "measure-a", status: "measurement_scheduled" },
    { id: "order-done", clientId: "client-done", measurerId: "measure-a", status: "completed", measurementDoneAt: "2026-11-01T18:00:00.000Z" },
    { id: "order-other", clientId: "client-b", measurerId: "measure-b", status: "measurement_scheduled" },
  ],
};

test("only a measurer without office roles is message-scoped", () => {
  assert.equal(isMeasurerMessageScoped([ROLE_CODES.CONSULTANT]), true);
  assert.equal(isMeasurerMessageScoped([ROLE_CODES.CONSULTANT, ROLE_CODES.INSTALLER]), true);
  assert.equal(isMeasurerMessageScoped([ROLE_CODES.OWNER]), false);
  assert.equal(isMeasurerMessageScoped([ROLE_CODES.MANAGER]), false);
  assert.equal(isMeasurerMessageScoped([ROLE_CODES.MANAGER, ROLE_CODES.CONSULTANT]), false);
  assert.equal(isMeasurerMessageScoped([ROLE_CODES.INSTALLER]), false);
});

test("assigned means order.measurerId, including a completed measurement", () => {
  const scope = buildMeasurerMessageScope(workspace, ["measure-a"]);
  assert.deepEqual([...scope.orderIds].sort(), ["order-done", "order-open"]);
  assert.deepEqual([...scope.clientIds].sort(), ["client-a", "client-done"]);
  assert.equal(scope.phones.has("2135550101"), true);
  assert.equal(scope.phones.has("2135550102"), true);
  assert.equal(scope.phones.has("2135550199"), false);
});

test("a measurer cannot read another client's messages by order, client, phone, or id payload", () => {
  const scope = buildMeasurerMessageScope(workspace, ["measure-a"]);
  assert.equal(messageVisibleToMeasurer({ legacy_order_id: "order-open", from_number: "+12135550101", to_number: "+15555550100" }, scope), true);
  assert.equal(messageVisibleToMeasurer({ legacy_order_id: "order-done", legacy_client_id: "client-done" }, scope), true);
  assert.equal(messageVisibleToMeasurer({ legacy_client_id: "client-a", from_number: "+12135550101" }, scope), true);
  assert.equal(messageVisibleToMeasurer({ from_number: "+12135550101", to_number: "+15555550100" }, scope), true);
  assert.equal(messageVisibleToMeasurer({ legacy_order_id: "order-other", legacy_client_id: "client-b", from_number: "+12135550199" }, scope), false);
  assert.equal(messageVisibleToMeasurer({ legacy_client_id: "client-b", from_number: "+12135550199" }, scope), false);
  assert.equal(messageVisibleToMeasurer({ from_number: "+12135550199", to_number: "+15555550100" }, scope), false);
});

test("a measurer cannot send to a client or project that is not assigned", () => {
  const scope = buildMeasurerMessageScope(workspace, ["measure-a"]);
  assert.equal(measurerMaySendTo({ orderId: "order-open", to: "+12135550101" }, scope), true);
  assert.equal(measurerMaySendTo({ orderId: "order-done", to: "+12135550102" }, scope), true);
  assert.equal(measurerMaySendTo({ clientId: "client-a", to: "+12135550101" }, scope), true);
  assert.equal(measurerMaySendTo({ to: "+12135550101" }, scope), true);
  assert.equal(measurerMaySendTo({ orderId: "order-other", to: "+12135550199" }, scope), false);
  assert.equal(measurerMaySendTo({ clientId: "client-b", to: "+12135550199" }, scope), false);
  assert.equal(measurerMaySendTo({ to: "+12135550199" }, scope), false);
});

test("the messages and media routes refuse a measurer who asks for someone else's thread", () => {
  const messages = readFileSync("app/api/v1/integrations/twilio/messages/route.ts", "utf8");
  const media = readFileSync("app/api/v1/integrations/twilio/media/route.ts", "utf8");
  assert.match(messages, /isMeasurerMessageScoped\(auth\.session\.roles\)/);
  assert.match(messages, /This conversation is not assigned to you/);
  assert.match(messages, /measurerMaySendTo/);
  assert.match(messages, /listSmsMessages\(query\)/);
  assert.match(media, /isMeasurerMessageScoped\(auth\.session\.roles\)/);
  assert.match(media, /messageVisibleToMeasurer/);
  assert.match(media, /apiError\(403, "forbidden"/);
});

test("the measurer inbox, picker, and visit card stay inside assigned clients", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /function measurerAssignedClients\(/);
  assert.match(html, /if \(user\.role === 'measurer'\) return measurerCanAccessMessage\(message, user\);/);
  assert.match(html, /function openNewClientMessagePicker\(/);
  assert.match(html, /if \(user\?\.role === 'measurer'\) return measurerAssignedClients\(user\);/);
  assert.match(html, /onclick="openClientConversation\('\$\{o\.id\}'/);
  assert.match(html, /aria-label="Чат"/);
  assert.match(html, /currentUser\(\)\?\.role === 'measurer'/);

  const start = html.indexOf("function measurerAssignedOrders(");
  const end = html.indexOf("function whatsappThreadPhone(", start);
  assert.ok(start > 0 && end > start);
  const context: Record<string, unknown> = {
    db: {
      orders: workspace.orders,
      clients: workspace.clients,
    },
    currentUser: () => ({ id: "measure-a", role: "measurer" }),
    getOrder: (id: string) => workspace.orders.find((order) => order.id === id),
    orderUserCanMeasure: (order: { measurerId?: string }, user: { id: string; role: string }) =>
      !!order && user.role === "measurer" && order.measurerId === user.id,
    zadarmaPhoneKey: (phone: unknown) => String(phone ?? "").replace(/\D/g, "").slice(-10),
  };
  runInNewContext(`${html.slice(start, end)}\nthis.visible = inboundMessageVisibleToUser; this.clients = measurerAssignedClients;`, context);
  const visible = context.visible as (message: unknown) => boolean;
  const clients = context.clients as () => Array<{ id: string }>;
  assert.deepEqual(clients().map((client) => client.id).sort(), ["client-a", "client-done"]);
  assert.equal(visible({ direction: "in", orderId: "order-open", meta: { from: "+12135550101" } }), true);
  assert.equal(visible({ direction: "in", orderId: "order-done", meta: { from: "+12135550102" } }), true);
  assert.equal(visible({ direction: "in", orderId: "order-other", meta: { from: "+12135550199" } }), false);
  assert.equal(visible({ direction: "in", clientId: "client-b", meta: { from: "+12135550199" } }), false);
  assert.equal(visible({ direction: "in", meta: { from: "+12135550101" } }), true);
});
