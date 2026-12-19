import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmOverview, CrmProjectPage, CrmProjectsBoard } from "./types";

// Owner, 2026-12-17: «Не, пометку не надо, просто нужно какой-то маркер по данному заказу, для статистики,
// и чтобы я понимал, что данный заказ закрыт без замера».
const source = composeEngineSource();
const script = new vm.Script(source);
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };

type Order = Record<string, unknown> & { id: string; status: string };
const withClientSizes = () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Order[] };
  const order = changed.orders.find((item) => item.id === "o1")!;
  order.measurementBy = "client";
  order.measureVisit = {};
  // No window was confirmed on site by a measurer.
  for (const room of ((order.measurements as { rooms?: { windows?: Record<string, unknown>[] }[] })?.rooms ?? [])) {
    for (const win of room.windows ?? []) { win.measurementSource = "CUSTOMER"; win.measurement_source = "CUSTOMER"; delete win.measurementVerifiedBy; }
  }
  return changed;
};

test("an order counted from the client's sizes carries «Закрыт без замера» in the list and the card", () => {
  const changed = withClientSizes();
  const board = runCrmEngine<CrmProjectsBoard>(changed, owner, { model: "projects" }, script);
  const cards = board.columns.flatMap((column) => column.cards);
  assert.equal(cards.find((card) => card.id === "o1")?.withoutMeasure, true);
  assert.ok(cards.filter((card) => card.id !== "o1").every((card) => card.withoutMeasure === false));
  const page = runCrmEngine<CrmProjectPage>(changed, owner, { model: "project", projectId: "o1" }, script);
  assert.equal(page.project?.withoutMeasure, true);
});

test("a measured order has no mark", () => {
  const board = runCrmEngine<CrmProjectsBoard>(payload, owner, { model: "projects" }, script);
  assert.ok(board.columns.flatMap((column) => column.cards).every((card) => card.withoutMeasure === false));
  const changed = withClientSizes();
  const order = changed.orders.find((item) => item.id === "o1")!;
  // The measurer came after all and finished the visit: the order is measured.
  order.measureVisit = { startedAt: "2026-04-20T17:00:00Z", finishedAt: "2026-04-20T18:00:00Z" };
  const after = runCrmEngine<CrmProjectsBoard>(changed, owner, { model: "projects" }, script);
  assert.equal(after.columns.flatMap((column) => column.cards).find((card) => card.id === "o1")?.withoutMeasure, false);
});

test("the main screen counts orders closed without a measurement: how many, for how much, conversion", () => {
  const overview = runCrmEngine<CrmOverview>(withClientSizes(), owner, { model: "overview" }, script);
  const stats = overview.withoutMeasure;
  assert.ok(stats);
  assert.equal(stats.count, 1);
  assert.ok(stats.sum > 0);
  // o1 stands at «Монтаж назначен»: the client agreed.
  assert.equal(stats.agreed, 1);
  assert.equal(stats.conversionPct, 100);
  const none = runCrmEngine<CrmOverview>(payload, owner, { model: "overview" }, script).withoutMeasure;
  assert.equal(none?.count, 0);
  assert.equal(none?.conversionPct, null);
});
