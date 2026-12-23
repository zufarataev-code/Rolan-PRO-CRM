import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmCalendar, CrmProjectsBoard } from "./types";

const source = composeEngineSource();
const script = new vm.Script(source);
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "UTC" };

test("a typed office hour stays that hour in Los Angeles when the device clock is UTC", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  const from = stages.indexOf("function officeWallParts(");
  const to = stages.indexOf("function scheduleTimeChips(");
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  vm.runInContext(stages.slice(from, to), ctx);
  const iso = (ctx.officeWallIso as (date: string, time: string) => string)("2026-12-21", "11:00");
  assert.equal(iso, "2026-12-21T19:00:00.000Z");
  assert.equal(new Date(iso).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit", timeZone: "America/Los_Angeles" }), "11:00");
});

test("a scheduled project with a status outside the funnel still appears on the kanban", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[] };
  changed.orders[0].status = "legacy_open";
  changed.orders[0].measurementAt = "2026-12-21T19:00:00.000Z";
  const board = runCrmEngine<CrmProjectsBoard>(changed, owner, { model: "projects" }, script);
  const ids = board.columns.flatMap((column) => column.cards.map((card) => card.id));
  assert.ok(ids.includes(String(changed.orders[0].id)));
});

test("calendar times stay on the Los Angeles clock even when the viewer asks in UTC", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[] };
  changed.orders[0].measurementAt = "2026-12-21T19:00:00.000Z";
  changed.orders[0].status = "measurement_scheduled";
  const calendar = runCrmEngine<CrmCalendar>(changed, owner, { model: "calendar", from: "2026-12-21", to: "2026-12-21" }, script);
  const event = calendar.events.find((item) => item.projectId === String(changed.orders[0].id) && item.kind === "measure");
  assert.equal(event?.time, "11:00");
  assert.equal(event?.day, "2026-12-21");
});

test("two services of one project stay two calendar events so each visit can still be opened", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[] };
  const order = changed.orders[0];
  order.status = "installation_scheduled";
  order.installationAt = "2026-12-28T17:00:00.000Z";
  order.extraServices = [{ id: "el1", label: "Электрик", type: "electrical", price: 300, qty: 1 }];
  order.serviceSchedules = [
    { id: "direction:solar_film", installerIds: ["u_i1"], installationAt: "2026-12-28T09:00:00", endsAt: "2026-12-28T13:00:00" },
    { id: "line:el1", installerIds: [], hiredNames: ["Электрик Про"], installationAt: "2026-12-28T11:00:00", endsAt: "2026-12-28T17:00:00" },
  ];
  const calendar = runCrmEngine<CrmCalendar>(changed, owner, { model: "calendar", from: "2026-12-28", to: "2026-12-28" }, script);
  const installs = calendar.events.filter((item) => item.projectId === String(order.id) && item.kind === "install");
  assert.equal(installs.length, 2);
  assert.deepEqual(installs.map((item) => item.service).sort(), ["Солнцезащитная плёнка", "Электрик"].sort());
  assert.ok(installs.every((item) => item.endTime));
});
