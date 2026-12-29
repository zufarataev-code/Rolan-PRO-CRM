import assert from "node:assert/strict";
import test from "node:test";

import { mcpToolListing, MCP_TOOLS } from "@/lib/mcp/tools";
import { isHighRiskOperationsAction, isOperationsAgentWriteAction } from "@/lib/operations-agent/policy";

import { planCrmProjectEdit } from "./crm-project-edit";

type Row = Record<string, any>;

const workspace = (order: Row = {}): Row => ({
  users: [
    { id: "u_o1", name: "Zufar", role: "owner" },
    { id: "u_m1", name: "Danil", role: "manager" },
    { id: "u_m2", name: "Misha Platonov", role: "manager" },
    { id: "u_z1", name: "Zufar Ataev", role: "measurer" },
    { id: "u_i1", name: "Zufar Ataev", role: "installer" },
    { id: "u_i2", name: "Ринат", role: "installer" },
    { id: "u_i3", name: "Нурик", role: "installer" },
  ],
  clients: [
    { id: "c1", firstName: "Chang", lastName: "No", name: "Chang No", phone: "(626) 555-0101", email: "chang@example.com" },
    { id: "c2", firstName: "Jenny", lastName: "No", name: "Jenny No", phone: "(626) 555-0102", email: "jenny@example.com" },
  ],
  orders: [
    {
      id: "o1",
      number: "R-261218-477",
      clientId: "c1",
      status: "consultation_scheduled",
      managerId: "u_m1",
      measurerId: "u_z1",
      address: "130 West Camino Real Avenue, Arcadia, CA 91007",
      consultationAt: "2026-12-18T17:00:00.000Z",
      timeline: [{ at: "2026-12-18T15:00:00.000Z", key: "new", by: "u_o1" }],
      ...order,
    },
  ],
  archivedOrders: [{ id: "o9", number: "R-261001-001", clientId: "c2", status: "completed" }],
});

const owner = { scope: null, source: "claude" };
const now = new Date("2026-12-18T19:00:00Z");
const plan = (payload: Row, args: Row, input: Row = owner) => planCrmProjectEdit(payload, args, input as any, now) as any;

// Owner, 2026-12-18: «дашь ключ GPT, чтобы он тоже мог вносить правки».
test("changing a project is a write tool the owner switches on", () => {
  const tool = MCP_TOOLS.find((item) => item.name === "update_crm_project");
  assert.ok(tool?.write);
  assert.equal(isOperationsAgentWriteAction("update_crm_project"), true);
  assert.equal(isHighRiskOperationsAction("update_crm_project"), false);
  assert.equal(mcpToolListing(false).some((item) => item.name === "update_crm_project"), false);
  assert.equal(mcpToolListing(true).some((item) => item.name === "update_crm_project"), true);
});

// Owner, 2026-12-18: a project made by hand goes to the measurement, not the consultation.
test("booking a measurement moves a consultation project to «measurement_scheduled», as the card does", () => {
  const result = plan(workspace(), { project: "R-261218-477", measurement_at: "2026-12-18 09:00", measurer: "Zufar Ataev" });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  const order = result.payload.orders[0];
  assert.equal(order.status, "measurement_scheduled");
  assert.equal(order.measurementAt, "2026-12-18T17:00:00.000Z");
  assert.equal(order.measurerId, "u_z1");
  const keys = order.timeline.map((item: Row) => item.key);
  assert.ok(keys.includes("measurement_scheduled"));
  const booked = order.timeline.find((item: Row) => item.key === "measurement_booked");
  assert.match(booked.note, /Zufar Ataev, 2026-12-18 09:00/);
  assert.match(booked.note, /Claude/);
  assert.match(booked.note, /клиенту ничего не отправлено/);
  // The rest of the workspace is untouched.
  assert.deepEqual(result.payload.clients, workspace().clients);
});

// Owner, 2026-12-28: «по умолчанию, если назначаешь замер, он должен приходить ко мне. Пока других людей у меня нет».
test("a measurement needs the address; without a name it goes to the only measurer", () => {
  assert.equal(plan(workspace({ address: "" }), { project: "o1", measurement_at: "2026-12-19 10:00" }).code, "invalid_payload");
  const only = plan(workspace({ measurerId: "" }), { project: "o1", measurement_at: "2026-12-19 10:00" });
  assert.equal(only.ok, true);
  assert.equal(only.payload.orders[0].measurerId, "u_z1");
  const two = workspace({ measurerId: "" });
  two.users.push({ id: "u_z2", name: "Second", role: "measurer" });
  const noMeasurer = plan(two, { project: "o1", measurement_at: "2026-12-19 10:00" });
  assert.equal(noMeasurer.ok, false);
  assert.match(noMeasurer.message, /measurer/);
  const installer = plan(workspace({ measurerId: "" }), { project: "o1", measurement_at: "2026-12-19 10:00", measurer: "u_i2" });
  assert.equal(installer.ok, false);
});

test("the arrival window stays the same length when the visit moves", () => {
  const payload = workspace({ status: "measurement_scheduled", measurementAt: "2026-12-19T17:00:00.000Z", measurementWindowEndAt: "2026-12-19T18:00:00.000Z" });
  const result = plan(payload, { project: "o1", measurement_at: "2026-12-20 11:00" });
  assert.equal(result.ok, true);
  assert.equal(result.payload.orders[0].measurementAt, "2026-12-20T19:00:00.000Z");
  assert.equal(result.payload.orders[0].measurementWindowEndAt, "2026-12-20T20:00:00.000Z");
  const bad = plan(payload, { project: "o1", measurement_until: "08:00" });
  assert.equal(bad.ok, false);
});

test("a done measurement is history and is not moved", () => {
  const payload = workspace({ status: "measurement_done", measurementAt: "2026-12-10T17:00:00.000Z" });
  assert.equal(plan(payload, { project: "o1", measurement_at: "2026-12-20 11:00" }).code, "forbidden");
  assert.equal(plan(workspace({ status: "proposal_sent" }), { project: "o1", measurement_at: "2026-12-20 11:00" }).code, "forbidden");
});

test("client details change with the form's checks and leave one history line", () => {
  const result = plan(workspace(), { project: "o1", first_name: "Chan", phone: "626 555 0199", email: "chan@example.com" });
  assert.equal(result.ok, true);
  const client = result.payload.clients[0];
  assert.equal(client.firstName, "Chan");
  assert.equal(client.name, "Chan No");
  assert.equal(client.email, "chan@example.com");
  assert.equal(result.payload.orders[0].timeline.filter((item: Row) => item.key === "ai_gateway_edit").length, 1);
  assert.equal(plan(workspace(), { project: "o1", phone: "(626) 555-0102" }).code, "conflict");
  assert.equal(plan(workspace(), { project: "o1", email: "jenny@example.com" }).code, "conflict");
  assert.equal(plan(workspace(), { project: "o1", phone: "555" }).code, "invalid_payload");
});

test("a manager's key changes only its own projects and keeps them", () => {
  const manager = { scope: ["u_m2"], source: "chatgpt" };
  assert.equal(plan(workspace(), { project: "o1", note_append: "Перезвонить" }, manager).code, "forbidden");
  const own = { scope: ["u_m1"], source: "chatgpt" };
  const result = plan(workspace(), { project: "o1", note_append: "Перезвонить" }, own);
  assert.equal(result.ok, true);
  assert.match(result.payload.orders[0].notes, /Перезвонить/);
  assert.equal(plan(workspace(), { project: "o1", manager: "Misha Platonov" }, own).code, "forbidden");
});

test("archived and closed projects are changed only in the CRM", () => {
  assert.equal(plan(workspace(), { project: "R-261001-001", note_append: "x" }).code, "forbidden");
  assert.equal(plan(workspace({ status: "completed" }), { project: "o1", measurement_at: "2026-12-20 11:00" }).code, "forbidden");
  assert.equal(plan(workspace(), { project: "R-000000-000", note_append: "x" }).code, "not_found");
});

test("installation moves every planned service and its crew together", () => {
  const payload = workspace({
    status: "installation_scheduled",
    installationAt: "2026-12-22T16:00:00.000Z",
    installerIds: ["u_i2"],
    serviceSchedules: [
      { id: "s1", installationAt: "2026-12-22T16:00:00.000Z", endsAt: "2026-12-22T20:00:00.000Z", installerIds: ["u_i2"] },
      { id: "s2", installationAt: "2026-12-23T16:00:00.000Z", installerIds: ["u_i2"] },
    ],
  });
  const result = plan(payload, { project: "o1", installation_at: "2026-12-24 08:00", installers: "Ринат, Нурик" });
  assert.equal(result.ok, true);
  const order = result.payload.orders[0];
  assert.equal(order.installationAt, "2026-12-24T16:00:00.000Z");
  assert.equal(order.serviceSchedules[0].endsAt, "2026-12-24T20:00:00.000Z");
  assert.equal(order.serviceSchedules[1].installationAt, "2026-12-25T16:00:00.000Z");
  assert.deepEqual(order.installerIds, ["u_i2", "u_i3"]);
  assert.equal(plan(workspace(), { project: "o1", installation_at: "2026-12-24 08:00" }).code, "forbidden");
  const done = { ...payload.orders[0], serviceProgress: { s1: { status: "done" } } };
  assert.equal(plan({ ...payload, orders: [done] }, { project: "o1", installation_at: "2026-12-24 08:00" }).code, "forbidden");
});

test("nothing to change is not a write, and later statuses are refused", () => {
  const same = plan(workspace(), { project: "o1", measurer: "u_z1" });
  assert.equal(same.ok, true);
  assert.equal(same.changed, false);
  assert.equal(plan(workspace(), { project: "o1" }).code, "invalid_payload");
  assert.equal(plan(workspace(), { project: "o1", status: "completed" }).code, "invalid_payload");
});

// Codex review of PR 808, finding 1: markup in a phone would run in the legacy CRM's pages.
test("a phone with markup is refused and the card stays as it was", () => {
  const bad = plan(workspace(), { project: "o1", phone: "1234567890<img src=x onerror=alert(1)>" });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, "invalid_payload");
  const good = plan(workspace(), { project: "o1", phone: "+1 (626) 555-0199" });
  assert.equal(good.ok, true);
  assert.equal(good.payload.clients[0].phone, "+1 (626) 555-0199");
});

// Codex review of PR 808, finding 2: a service with no date yet is planned on its own, not by moving the others.
test("moving the installation leaves a service with no date unplanned", () => {
  const payload = workspace({
    status: "installation_scheduled",
    installationAt: "2026-12-22T16:00:00.000Z",
    installerIds: ["u_i2"],
    serviceSchedules: [
      { id: "s1", installationAt: "2026-12-22T16:00:00.000Z", installerIds: ["u_i2"] },
      { id: "s2", installationAt: "", installerIds: [] },
    ],
  });
  const result = plan(payload, { project: "o1", installation_at: "2026-12-24 08:00" });
  assert.equal(result.ok, true);
  const order = result.payload.orders[0];
  assert.equal(order.serviceSchedules[0].installationAt, "2026-12-24T16:00:00.000Z");
  assert.equal(order.serviceSchedules[1].installationAt, "");
  assert.equal(order.installationAt, "2026-12-24T16:00:00.000Z");
  // A project's only service, still undated, takes the date.
  const single = workspace({ status: "proposal_accepted", serviceSchedules: [{ id: "s1", installationAt: "", installerIds: [] }] });
  const one = plan(single, { project: "o1", installation_at: "2026-12-24 08:00" });
  assert.equal(one.ok, true);
  assert.equal(one.payload.orders[0].serviceSchedules[0].installationAt, "2026-12-24T16:00:00.000Z");
});

// Codex review of PR 808, finding 3: a draft plan moves without touching the project's date, and is still a change.
test("moving a draft installation plan of an accepted proposal is recorded as a change", () => {
  const payload = workspace({
    status: "proposal_accepted",
    installationAt: "2026-12-22T16:00:00.000Z",
    serviceSchedules: [
      { id: "s1", installationAt: "2026-12-22T16:00:00.000Z", installerIds: ["u_i2"] },
      { id: "s2", installationAt: "2026-12-23T16:00:00.000Z", installerIds: ["u_i2"] },
    ],
  });
  const result = plan(payload, { project: "o1", installation_at: "2026-12-24 08:00" });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  const order = result.payload.orders[0];
  assert.equal(order.installationAt, "2026-12-22T16:00:00.000Z");
  assert.equal(order.serviceSchedules[0].installationAt, "2026-12-24T16:00:00.000Z");
  assert.ok(result.changes.some((item: Row) => item.field === "installation_at"));
});

test("an empty last name or «none» clears it, and the client's name follows", () => {
  for (const value of ["", "none", "  "]) {
    const plan = planCrmProjectEdit(workspace(), { project: "R-261218-477", last_name: value }, { scope: null, source: "claude" }, new Date("2026-12-18T20:30:00.000Z"));
    assert.ok(plan.ok && plan.changed, `last_name ${JSON.stringify(value)}`);
    if (!plan.ok || !plan.changed) continue;
    assert.equal(plan.client?.lastName, "");
    assert.equal(plan.client?.name, "Chang");
    assert.deepEqual(plan.changes.map((item) => item.field), ["last_name"]);
  }
  // A first name can't be cleared that way.
  const first = planCrmProjectEdit(workspace(), { project: "R-261218-477", first_name: "" }, { scope: null, source: "claude" });
  assert.equal(first.ok ? "" : first.code, "invalid_payload");
});

test("an empty email or notes, or «none», clears them", () => {
  for (const value of ["", "none"]) {
    const plan = planCrmProjectEdit(workspace({ notes: "Позвонить" }), { project: "R-261218-477", email: value, notes: value }, { scope: null, source: "claude" }, new Date("2026-12-18T22:30:00.000Z"));
    assert.ok(plan.ok && plan.changed, `value ${JSON.stringify(value)}`);
    if (!plan.ok || !plan.changed) continue;
    assert.equal(plan.client?.email, "");
    assert.equal((plan.payload as Row).orders[0].notes, "");
    assert.ok(plan.changes.some((item) => item.field === "email"));
  }
});
