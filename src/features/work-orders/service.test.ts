import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { workOrderFixture } from "./fixture";

process.env.DATABASE_URL ||= "postgresql://test:test@localhost:5432/test";
process.env.AUTH_SECRET ||= "test-secret-for-work-orders-only-0123456789";
type Row = Record<string, any>;
type Sent = { chat: string; html: string; extra: Row };
const NOW = Date.parse("2030-01-27T18:00:00.000Z");
const load = () => import("./service");
const bench = (payload: Row = workOrderFixture(), ready = true) => {
  const sent: Sent[] = [];
  return { payload, sent, deps: { payload: async () => payload, ready: async () => ready, send: async (chat: string, html: string, extra: Row) => { sent.push({ chat, html, extra }); return { ok: true }; } } };
};
const tokenOf = (url: string) => url.split("/work-order/")[1];

test("the bot message has the person's work and two buttons: the sheet and the PDF, no client page and no sums", async () => {
  const { deliverWorkOrderNotice } = await load();
  const { deps, sent } = bench();
  assert.equal(await deliverWorkOrderNotice({ orderId: "order1", performerKey: "u_anna", was: null }, deps, NOW), true);
  assert.equal(sent.length, 1); assert.equal(sent[0].chat, "1001");
  assert.match(sent[0].html, /Вам назначен монтаж/); assert.match(sent[0].html, /100 Example Avenue/); assert.match(sent[0].html, /Demo Smart 95/);
  assert.doesNotMatch(JSON.stringify(sent[0]), /\/proposal\/|\$|777|98765|Электромонтаж/);
  const buttons = sent[0].extra.reply_markup.inline_keyboard.flat();
  assert.deepEqual(buttons.map((button: Row) => button.text), ["Открыть заказ-наряд", "Скачать PDF"]);
  assert.match(buttons[1].url, /\/api\/public\/work-orders\/order1\.u_anna\.[\w-]{22}\/pdf$/);
});

test("nothing leaves when the plan went back, the person has no bot, or the bot is off", async () => {
  const { deliverWorkOrderNotice, sendWorkOrder } = await load();
  const { performerPlan } = await import("./model");
  const { deps, sent, payload } = bench();
  const same = performerPlan(payload, payload.orders[0], "u_anna", NOW);
  assert.equal(await deliverWorkOrderNotice({ orderId: "order1", performerKey: "u_anna", was: same }, deps, NOW), false);
  assert.equal(await deliverWorkOrderNotice({ orderId: "order1", performerKey: "u_boris", was: null }, deps, NOW), false);
  assert.equal(await deliverWorkOrderNotice({ orderId: "order1", performerKey: "u_anna", was: null }, bench(payload, false).deps, NOW), false);
  const refused = await sendWorkOrder("order1", "u_boris", deps, NOW);
  assert.equal(refused.ok, false); assert.match((refused as { message: string }).message, /бот ещё не подключён/);
  assert.equal(sent.length, 0);
  assert.equal((await sendWorkOrder("order1", "u_anna", deps, NOW)).ok, true);
  assert.equal(sent.length, 1);
});

test("the link is read from the project at every opening, and a changed or foreign link opens nothing", async () => {
  const { getPublicWorkOrder, listWorkOrderPerformers } = await load();
  const { deps, payload } = bench();
  const list = (await listWorkOrderPerformers("order1", deps, NOW))!;
  assert.deepEqual(list.performers.map((person) => [person.name, person.kind, person.linked, person.services.length]), [["Анна Тестова", "employee", true, 2], ["Борис Примеров", "employee", false, 1], ["Электрик Пробный", "hired", false, 1]]);
  const token = tokenOf(list.performers[0].url!);
  assert.equal((await getPublicWorkOrder(token, deps, NOW))!.sheet!.services.length, 2);
  payload.orders[0].serviceSchedules[0].installationAt = "2030-01-31T16:00:00.000Z";
  assert.equal((await getPublicWorkOrder(token, deps, NOW))!.sheet!.services.at(-1)!.visits[0].at, "2030-01-31T16:00:00.000Z");
  assert.equal(await getPublicWorkOrder(token.replace("u_anna", "u_boris"), deps, NOW), null, "the signature is for one person");
  assert.equal(await getPublicWorkOrder(`${token}x`, deps, NOW), null);
  payload.orders[0].status = "completed";
  assert.deepEqual(await getPublicWorkOrder(token, deps, NOW), { state: "closed", sheet: null }, "a closed link carries nothing out");
  assert.equal(await listWorkOrderPerformers("nobody", deps, NOW), null);
});

test("both ways of saving a project tell the crew", () => {
  assert.match(readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8"), /workOrdersAfterSave\(currentWorkspace\.payload, nextPayload\)/);
  assert.match(readFileSync("src/lib/operations-agent/crm-project-edit.ts", "utf8"), /workOrdersAfterSave\(workspace\.payload, plan\.payload\)/);
  const route = readFileSync("app/api/v1/work-orders/route.ts", "utf8");
  assert.equal(route.match(/requireRequestSession\(request, LEGACY_WORKSPACE_ROLES\)/g)?.length, 2);
  assert.match(route, /auth\.session\.preview/);
});
