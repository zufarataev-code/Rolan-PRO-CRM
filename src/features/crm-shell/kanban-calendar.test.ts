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

test("a consultation linked to a project keeps that project's stage and tags on the calendar", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[] };
  const order = changed.orders[0];
  order.status = "proposal_sent";
  order.statusTags = ["hot"];
  const consultation = {
    consultation_id: "c-linked",
    status: "scheduled",
    scheduled_start_at: "2026-12-21T19:00:00.000Z",
    scheduled_end_at: "2026-12-21T20:00:00.000Z",
    location_address: "Los Angeles, CA, 633 W 5th St",
    project_id: String(order.id),
    lead: { lead_id: "l-linked", name: "Acme Business Tower", lead_code: "L-LINK" },
    client: { name: "Acme Business Tower" },
    assigned_manager: null,
    assigned_consultant: null,
    manager_notes: "",
  };
  const calendar = runCrmEngine<CrmCalendar>(changed, owner, { model: "calendar", from: "2026-12-21", to: "2026-12-21" }, script, { consultations: [consultation] });
  const event = calendar.events.find((item) => item.kind === "consultation" && item.projectId === String(order.id));
  assert.equal(event?.stage, "proposal");
  assert.deepEqual(event?.tagIds, ["hot"]);
});
