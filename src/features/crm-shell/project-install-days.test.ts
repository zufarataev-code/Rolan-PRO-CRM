import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmProjectsBoard } from "./types";

// Owner, 2026-12-26: the projects board gets the period filter of the calendar, so an install must fall on the same
// days in both. The board card carries the days the calendar itself draws.
const source = composeEngineSource();
const script = new vm.Script(source);
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };

type Order = Record<string, unknown> & { id: string; status: string };
/** The install days of o1 on the board, and those the calendar makes of the same order. */
function days(change: (order: Order) => void) {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Order[] };
  const order = changed.orders.find((item) => item.id === "o1")!;
  for (const key of ["installationAt", "installationDoneAt", "serviceSchedules", "projectStages"]) delete order[key];
  change(order);
  const board = runCrmEngine<CrmProjectsBoard>(changed, owner, { model: "projects" }, script);
  const calendar = runCrmEngine<string[]>(changed, owner, { model: "projects" },
    new vm.Script(`${source}\ncrmShellProjects = function () { return calendarEventsForOrder(db.orders.find(o => o.id === 'o1'), 'install').map(ev => ev.dt.toISOString()); };`));
  const card = board.columns.flatMap((column) => column.cards).find((item) => item.id === "o1");
  assert.ok(card, "the project stands on the board");
  return { card: card.installDays, calendar };
}

test("the project's own install date is the day, as in the calendar", () => {
  const { card, calendar } = days((order) => { order.installationAt = "2026-12-11T17:00:00.000Z"; });
  assert.deepEqual(card, ["2026-12-11T17:00:00.000Z"]);
  assert.deepEqual(card, calendar);
});

test("a project with no install has no install day", () => {
  assert.deepEqual(days(() => {}).card, []);
});

test("each service brings its own day, and a long one every day of it", () => {
  const groups = runCrmEngine<string[]>(payload, owner, { model: "projects" },
    new vm.Script(`${source}\ncrmShellProjects = function () { return projectServiceGroups(db.orders.find(o => o.id === 'o1')).map(group => String(group.id)); };`));
  assert.ok(groups.length > 0);
  const { card, calendar } = days((order) => {
    order.installationAt = "2026-12-01T17:00:00.000Z";
    order.serviceSchedules = groups.map((id, at) => ({ id, installationAt: `2026-12-${14 + at}T17:00:00.000Z`, endsAt: `2026-12-${15 + at}T23:00:00.000Z` }));
  });
  assert.deepEqual(card, [...new Set(calendar)]);
  assert.equal(card!.length, groups.length + 1, JSON.stringify(card));
  assert.ok(card!.includes("2026-12-14T17:00:00.000Z") && card!.includes("2026-12-15T17:00:00.000Z"));
});

test("a plan at «КП принято» is a draft: it is no install in the calendar and none here", () => {
  const { card, calendar } = days((order) => {
    order.status = "proposal_accepted";
    order.installationAt = "2026-12-20T17:00:00.000Z";
    order.serviceSchedules = [{ id: "any", installationAt: "2026-12-20T17:00:00.000Z" }];
  });
  assert.deepEqual(calendar, []);
  assert.deepEqual(card, []);
});

test("a finished project with no booked day counts on the day it was finished", () => {
  const { card } = days((order) => { order.status = "closed"; order.installationDoneAt = "2026-11-19T20:00:00.000Z"; });
  assert.deepEqual(card, ["2026-11-19T20:00:00.000Z"]);
});

test("a bare day stays that day in Los Angeles and does not add the day before", () => {
  assert.deepEqual(days((order) => { order.installationAt = "2026-12-11"; }).card, ["2026-12-11T20:00:00.000Z"]);
  const done = days((order) => { order.status = "closed"; order.installationDoneAt = "2026-11-19"; });
  assert.deepEqual(done.card, ["2026-11-19T20:00:00.000Z"]);
});
