import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, resolveTimeZone, runCrmEngine } from "./engine";
import { CRM_LEGACY_SECTIONS, crmNavFor, crmSectionSrc } from "./nav";
import type { CrmCalendar, CrmClients, CrmTasks, CrmLeadLinks, CrmOverview, CrmProjectPage, CrmProjectsBoard } from "./types";

const source = composeEngineSource();
const script = new vm.Script(source);
// The CRM's own demo workspace, produced by the CRM's own code.
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };

test("the overview is the CRM's own numbers for the signed-in owner", () => {
  const overview = runCrmEngine<CrmOverview>(payload, owner, { model: "overview" }, script);
  assert.equal(overview.user.id, "u_o1");
  assert.equal(overview.activeCount, 2);
  assert.equal(Math.round(overview.activeRevenue), 3236);
  assert.deepEqual(overview.funnel.map((stage) => stage.id), ["lead", "consult", "measure", "proposal", "install", "payment"]);
  assert.equal(overview.attention[0]?.next, "Монтаж назначен");
});

test("the funnel has the CRM kanban's columns and each card carries its next step", () => {
  const board = runCrmEngine<CrmProjectsBoard>(payload, { legacyUserIds: ["u_m1"], role: "manager" }, { model: "projects" }, script);
  assert.equal(board.user.role, "manager");
  assert.deepEqual(board.columns.map((column) => column.id), ["lead", "consult", "measure", "proposal", "install", "payment", "done"]);
  const install = board.columns.find((column) => column.id === "install");
  assert.equal(install?.cards[0]?.number, "R-2604-001");
  assert.equal(install?.cards[0]?.status, "Монтаж назначен");
  assert.equal(install?.cards[0]?.address, "Los Angeles, CA, 633 W 5th St");
});

test("a project shows the working card's nine stages, services and windows", () => {
  const page = runCrmEngine<CrmProjectPage>(payload, owner, { model: "project", projectId: "o1" }, script);
  const project = page.project;
  assert.ok(project);
  assert.deepEqual(project.stages.map((stage) => stage.label), ["Новый", "Консультация", "Замер", "КП", "Производство", "Монтаж", "Акт", "Оплата", "Готово"]);
  assert.equal(project.stages.find((stage) => stage.state === "current")?.label, "Монтаж");
  assert.equal(project.stageDone, 5);
  assert.equal(project.lines.length, 1);
  assert.equal(project.windows.length, 3);
  assert.equal(project.canSeeMoney, true);
  assert.equal(runCrmEngine<CrmProjectPage>(payload, owner, { model: "project", projectId: "missing" }, script).project, null);
});

test("a project with its own address shows it, and an unknown status is not work in progress", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[] };
  changed.orders[0].address = "Pasadena, CA, 1 Job Site Rd";
  changed.orders[1].status = "cancelled";
  const overview = runCrmEngine<CrmOverview>(changed, owner, { model: "overview" }, script);
  assert.deepEqual(overview.attention.map((card) => card.id), ["o1"]);
  assert.equal(overview.attention[0].address, "Pasadena, CA, 1 Job Site Rd");
});

test("a lead that already has a project is linked to it, an archived one is marked", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[]; archivedOrders?: Record<string, unknown>[] };
  changed.orders[0].canonicalLeadId = "lead-1";
  changed.archivedOrders = [{ id: "old", number: "R-OLD", canonicalLeadId: "lead-2" }];
  const result = runCrmEngine<CrmLeadLinks>(changed, owner, { model: "leadLinks" }, script);
  assert.deepEqual(result.links, { "lead-1": { projectId: "o1", number: "R-2604-001", archived: false }, "lead-2": { projectId: "", number: "R-OLD", archived: true } });
});

test("the calendar is the working calendar's events, with consultations booked from leads", () => {
  const consultation = {
    consultation_id: "c-77", status: "scheduled", scheduled_start_at: "2026-04-26T20:00:00Z", scheduled_end_at: "2026-04-26T21:00:00Z",
    location_address: "Glendale, CA, 5 Lead St", lead: { lead_id: "l-9", name: "Lead Nine", lead_code: "L-9" }, client: null,
    assigned_manager: null, assigned_consultant: null, manager_notes: "",
  };
  const result = runCrmEngine<CrmCalendar>(payload, owner, { model: "calendar", from: "2026-04-20", to: "2026-04-26" }, script, { consultations: [consultation] });
  assert.deepEqual([result.from, result.to], ["2026-04-20", "2026-04-26"]);
  const install = result.events.find((event) => event.kind === "install" && event.projectId === "o1");
  // 09:00 UTC is 02:00 in Los Angeles on the same day.
  assert.deepEqual([install?.day, install?.time, install?.client, install?.people], ["2026-04-26", "02:00", "Acme Business Tower", "Ринат, Нурик"]);
  const booked = result.events.find((event) => event.client === "Lead Nine");
  assert.deepEqual([booked?.kind, booked?.day, booked?.projectId, booked?.address], ["consultation", "2026-04-26", "", "Glendale, CA, 5 Lead St"]);
  const wide = runCrmEngine<CrmCalendar>(payload, owner, { model: "calendar", from: "2026-01-01", to: "2026-12-31" }, script);
  assert.deepEqual([wide.from, wide.to], ["2026-01-01", "2026-01-07"], "a range longer than two months is cut to a week");
});

test("calendar events carry the coordinates the working map already found, and the map starts at the CRM's own center", () => {
  const consultation = {
    consultation_id: "c-78", status: "scheduled", scheduled_start_at: "2026-04-26T20:00:00Z", scheduled_end_at: "2026-04-26T21:00:00Z",
    location_address: "Glendale, CA, 5 Lead St", lead: { lead_id: "l-10", name: "Lead Ten", lead_code: "L-10" }, client: null,
    assigned_manager: null, assigned_consultant: null, manager_notes: "",
  };
  const settings = (payload.settings ?? {}) as Record<string, unknown>;
  const withGeo = {
    ...payload,
    geocache: { "glendale, ca, 5 lead st": { lat: 34.1425, lon: -118.255 }, "nowhere": { notFound: true } },
    settings: { ...settings, defaultMapCenter: { lat: 34.15, lon: -118.8, zoom: 12 }, officeAddress: "Westlake Village, CA" },
  };
  const result = runCrmEngine<CrmCalendar>(withGeo, owner, { model: "calendar", from: "2026-04-20", to: "2026-04-26" }, script, { consultations: [consultation] });
  const booked = result.events.find((event) => event.client === "Lead Ten");
  assert.deepEqual([booked?.lat, booked?.lon], [34.1425, -118.255]);
  const other = result.events.find((event) => event.client !== "Lead Ten" && event.address !== "Glendale, CA, 5 Lead St");
  if (other) assert.deepEqual([other.lat, other.lon], [null, null], "an address the map never found has no point yet");
  assert.deepEqual(result.map, { lat: 34.15, lon: -118.8, zoom: 12, office: "Westlake Village, CA" });
});

test("clients are the working «Клиенты» list: own projects, money and addresses; a manager sees only clients of their projects", () => {
  const all = runCrmEngine<CrmClients>(payload, owner, { model: "clients" }, script);
  assert.deepEqual(all.counts, { all: 4, b2c: 2, b2b: 2, regular: 0 });
  assert.deepEqual(all.clients.map((client) => client.id), ["c2", "c1", "c3", "c4"], "the latest project first, a client without projects last");
  const acme = all.clients.find((client) => client.id === "c1");
  assert.deepEqual([acme?.b2b, acme?.projects, acme?.addresses, Math.round(acme?.debt ?? 0)], [true, 1, 1, 3236]);
  assert.deepEqual(acme?.recent, [{ id: "o1", number: "R-2604-001", status: "Монтаж назначен" }]);
  assert.equal(all.clients.find((client) => client.id === "c3")?.referredBy, "Acme Business Tower");
  assert.ok(all.clients.find((client) => client.id === "c2")?.search.includes("santa monica"), "the search box finds a client by address");
  const mine = runCrmEngine<CrmClients>(payload, { legacyUserIds: ["u_m1"], role: "manager" }, { model: "clients" }, script);
  assert.deepEqual(mine.clients.map((client) => client.id).sort(), ["c1", "c3"]);
});

test("tasks are the working «Задачи» list: open by due day in the viewer's zone, mine marked, the latest done kept", () => {
  const withTasks = {
    ...payload,
    tasks: [
      { id: "t1", title: "Купить плёнку", dueAt: "2026-11-24T09:00", teamIds: [], responsibleId: "u_m1", clientId: null, notes: "", status: "open" },
      { id: "t2", title: "Перезвонить: Acme", dueAt: "2026-11-23T02:30:00.000Z", teamIds: ["u_o1"], responsibleId: "u_o1", clientId: "c1", notes: "КП", status: "open", source: "rolan_agent" },
      { id: "t3", title: "Без срока", dueAt: "", teamIds: [], responsibleId: "", status: "open" },
      { id: "t4", title: "Сделано", dueAt: "2026-11-20T10:00", status: "done", doneAt: "2026-11-20T18:00:00.000Z" },
      { id: "t5", title: "📞 Перезвонить: старый звонок", dueAt: "2026-11-23T03:15:00.000", teamIds: [], responsibleId: "", status: "open" },
    ],
  };
  const tasks = runCrmEngine<CrmTasks>(withTasks, owner, { model: "tasks" }, script);
  assert.deepEqual(tasks.open.map((task) => task.id), ["t2", "t5", "t1", "t3"], "a UTC time falls on the viewer's day; no date last");
  const legacy = tasks.open.find((task) => task.id === "t5");
  assert.deepEqual([legacy?.dueKey, legacy?.time], ["2026-11-22", "19:15"], "an old callback without its Z is UTC for both day and time");
  const call = tasks.open[0];
  assert.deepEqual([call?.dueKey, call?.time, call?.mine, call?.client, call?.agent], ["2026-11-22", "18:30", true, "Acme Business Tower", true]);
  assert.deepEqual([tasks.open[2]?.dueKey, tasks.open[2]?.time, tasks.open[2]?.mine, tasks.open[2]?.responsible.length > 0], ["2026-11-24", "09:00", false, true]);
  assert.equal(tasks.open[3]?.dueKey, "");
  assert.deepEqual([tasks.done.map((task) => task.id), tasks.doneTotal], [["t4"], 1]);
});

test("no CRM card of an office role — no data", () => {
  assert.deepEqual(runCrmEngine(payload, { legacyUserIds: [], role: "owner" }, { model: "overview" }, script), { error: "no_card" });
  assert.deepEqual(runCrmEngine(payload, { legacyUserIds: ["u_i1", "u_z1"], role: "manager" }, { model: "projects" }, script), { error: "no_card" });
});

test("the calculation changes neither the workspace it was given nor the server's time zone", () => {
  const before = JSON.stringify(payload);
  const zone = process.env.TZ;
  runCrmEngine(payload, { ...owner, timeZone: "Asia/Tashkent" }, { model: "overview" }, script);
  assert.equal(JSON.stringify(payload), before);
  assert.equal(process.env.TZ, zone);
  assert.equal(resolveTimeZone("Not/AZone"), "America/Los_Angeles");
  assert.equal(resolveTimeZone("Asia/Tashkent"), "Asia/Tashkent");
});

test("every old section in the new menu is one the working CRM agrees to open by address", () => {
  const allowed = source.match(/function crmSectionOpenAllowed\(key\) \{[\s\S]*?\n\}/)?.[0] ?? "";
  assert.ok(allowed);
  for (const item of CRM_LEGACY_SECTIONS) assert.ok(allowed.includes(`'${item.key}'`), item.key);
  const ownerOnly = allowed.match(/if \(\[(.*?)\]\.includes\(key\)\) return role === 'owner'/)?.[1] ?? "";
  for (const item of CRM_LEGACY_SECTIONS.filter((entry) => entry.ownerOnly)) assert.ok(ownerOnly.includes(`'${item.key}'`), item.key);
  const managerTitles = crmNavFor("manager").flatMap((group) => group.items).map((item) => item.title);
  assert.ok(!managerTitles.includes("Деньги") && !managerTitles.includes("Настройки"));
  assert.ok(CRM_LEGACY_SECTIONS.some((item) => item.key === "orders"));
  assert.equal(crmSectionSrc("leads", "manager")?.src, "/legacy-crm#/section/leads");
  assert.equal(crmSectionSrc("calendar", "manager")?.src, "/legacy-crm#/section/calendar");
  assert.equal(crmSectionSrc("servicePricing", "manager")?.src, "/legacy-crm#/service-pricing");
  assert.equal(crmSectionSrc("installerOps", "owner")?.src, "/legacy-crm#/installer-operations");
  assert.equal(crmSectionSrc("accounting", "manager"), null);
  assert.equal(crmSectionSrc("anything", "owner"), null);
});
