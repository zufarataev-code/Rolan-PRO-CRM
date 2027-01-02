import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, ENGINE_INLINE_FILE_LIMIT, resolveTimeZone, runCrmEngine, slimEnginePayload, type EngineViewer } from "./engine";
import { CRM_LEGACY_SECTIONS, crmMoneyFrame, crmMoneyTab, crmNavFor, crmSectionMoved, crmSectionSrc } from "./nav";
import type { CrmCalendar, CrmClients, CrmInventory, CrmTasks, CrmLeadLinks, CrmOverview, CrmProjectPage, CrmProjectsBoard } from "./types";

const source = composeEngineSource();
const script = new vm.Script(source);
// The CRM's own demo workspace, produced by the CRM's own code.
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };

test("owner home period-only query reads the same canonical figures, without other models or employee access", () => {
  for (const period of ["day", "week", "month", "quarter", "year"]) {
    const shift = -1;
    const full = runCrmEngine<CrmOverview>(payload, owner, { model: "overview", period, shift }, script);
    const partial = runCrmEngine<CrmOverview["periodPulse"]>(payload, owner, { model: "ownerPeriod", period, shift }, script);
    assert.deepEqual(partial, full.periodPulse, period);
  }
  assert.equal(runCrmEngine(payload, { legacyUserIds: ["u_m1"], role: "manager" }, { model: "ownerPeriod", period: "month" }, script), null);
});

test("the overview is the CRM's own numbers for the signed-in owner", () => {
  const overview = runCrmEngine<CrmOverview>(payload, owner, { model: "overview" }, script);
  assert.equal(overview.user.id, "u_o1");
  assert.equal(overview.activeCount, 2);
  assert.equal(Math.round(overview.activeRevenue), 3236);
  assert.deepEqual(overview.funnel.map((stage) => stage.id), ["lead", "consult", "measure", "proposal", "install", "payment"]);
  assert.equal(overview.attention[0]?.next, "Монтаж назначен");
  // Owner, 2026-12-07: the main screen names who owes money instead of the green chart of paid weeks.
  assert.ok(Array.isArray(overview.owed));
  assert.equal(Math.round((overview.owed ?? []).reduce((sum, row) => sum + row.debt, 0) * 100), Math.round((overview.owedTotal ?? 0) * 100));
  for (const row of overview.owed ?? []) assert.ok(row.debt > 0 && row.debt <= row.sum, row.number);
  assert.equal(overview.owedCount, overview.owed?.length);
  assert.equal(overview.periodPulse?.period, "week");
  assert.equal(overview.periodPulse?.weekStarts, "monday");
  assert.equal(overview.periodPulse?.timeZone, "America/Los_Angeles");
  assert.equal(overview.periodPulse?.rows.length, 7);
  const month = runCrmEngine<CrmOverview>(payload, owner, { model: "overview", period: "month" }, script);
  assert.equal(month.periodPulse?.period, "month");
  assert.ok((month.periodPulse?.rows.length ?? 0) >= 4);
  const rowPay = (month.periodPulse?.rows ?? []).reduce((sum, row) => sum + row.payroll, 0);
  assert.ok(Math.abs(rowPay - (month.periodPulse?.totals.payrollToPay ?? 0)) < 1);
  // Owner, 2026-12-26: День, Неделя, Месяц, Год, Всё in every section. A day is one row, the whole time a row a year.
  const day = runCrmEngine<CrmOverview>(payload, owner, { model: "overview", period: "day", shift: -1 }, script).periodPulse;
  assert.equal(day?.period, "day");
  assert.equal(day?.rows.length, 1);
  assert.equal(day?.start, day?.end);
  const whole = runCrmEngine<CrmOverview>(payload, owner, { model: "overview", period: "all" }, script).periodPulse;
  const year = runCrmEngine<CrmOverview>(payload, owner, { model: "overview", period: "year" }, script).periodPulse;
  assert.equal(whole?.period, "all");
  assert.ok(whole?.rows.every((row) => /^\d{4}$/.test(row.key)));
  assert.ok((whole?.totals.received ?? 0) >= (year?.totals.received ?? 0));
  assert.ok((whole?.totals.installs ?? 0) >= (year?.totals.installs ?? 0));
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
  changed.archivedOrders = [{ id: "old", number: "R-OLD", canonicalLeadId: "lead-2", status: "payment_received", paid: 800, price: 800 }];
  const result = runCrmEngine<CrmLeadLinks>(changed, owner, { model: "leadLinks" }, script);
  const { stage, ordered, sum, paid, ...link } = result.links["lead-1"];
  assert.deepEqual(link, { projectId: "o1", number: "R-2604-001", archived: false });
  assert.ok(["lead", "consult", "measure", "proposal", "install", "payment", "done"].includes(stage));
  assert.equal(typeof ordered, "boolean");
  assert.ok(sum >= paid && paid >= 0);
  // An archived project is out of money and analytics, even a paid one: the link only stops a second project.
  assert.deepEqual(result.links["lead-2"], { projectId: "", number: "R-OLD", archived: true, stage: "", ordered: false, sum: 0, paid: 0 });
});

test("a lead whose project was accepted or paid counts as ordered, with its money", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, unknown>[] };
  changed.orders[0].canonicalLeadId = "lead-1";
  changed.orders[0].status = "installation_scheduled";
  changed.orders[1].canonicalLeadId = "lead-3";
  changed.orders[1].status = "measurement_scheduled";
  const result = runCrmEngine<CrmLeadLinks>(changed, owner, { model: "leadLinks" }, script);
  assert.equal(result.links["lead-1"].stage, "install");
  assert.equal(result.links["lead-1"].ordered, true);
  assert.equal(result.links["lead-3"].stage, "measure");
  assert.equal(result.links["lead-3"].ordered, result.links["lead-3"].paid > 0);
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
  // Demo names: in the cloud CRM the cards are named by the server directory, not by the page (Owner, 2026-12-11).
  assert.deepEqual([install?.day, install?.time, install?.client, install?.people], ["2026-04-26", "02:00", "Acme Business Tower", "Renat, Nurik"]);
  const booked = result.events.find((event) => event.client === "Lead Nine");
  assert.deepEqual([booked?.kind, booked?.day, booked?.projectId, booked?.lead, booked?.leadId, booked?.address], ["consultation", "2026-04-26", "", true, "l-9", "Glendale, CA, 5 Lead St"]);
  const wide = runCrmEngine<CrmCalendar>(payload, owner, { model: "calendar", from: "2026-01-01", to: "2026-12-31" }, script);
  assert.deepEqual([wide.from, wide.to], ["2026-01-01", "2026-01-07"], "a range longer than two months is cut to a week");
});

test("the calendar shows dated open tasks once, and a manager sees his own plus the shared ones", () => {
  const withTasks = {
    ...payload,
    tasks: [
      { id: "t-own", title: "Задача менеджера", dueAt: "2026-04-22T11:30", teamIds: ["u_m1"], responsibleId: "u_m1", status: "open", source: "calendar" },
      { id: "t-shared", title: "Общая задача", dueAt: "2026-04-22T14:00", teamIds: [], responsibleId: "", status: "open", source: "calendar" },
      { id: "t-other", title: "Чужая задача", dueAt: "2026-04-22T15:00", teamIds: ["u_m2"], responsibleId: "u_m2", status: "open", source: "calendar" },
      { id: "t-nodate", title: "Без даты", dueAt: "", teamIds: [], responsibleId: "u_o1", status: "open", source: "calendar" },
      { id: "t-done", title: "Сделано", dueAt: "2026-04-22T09:00", status: "done", doneAt: "2026-04-22T18:00:00.000Z", source: "calendar" },
      { id: "t-own", title: "Задача менеджера", dueAt: "2026-04-22T11:30", teamIds: ["u_m1"], responsibleId: "u_m1", status: "open", source: "calendar" },
      { id: "t-utc", title: "Полночь UTC", dueAt: "2026-04-23T00:00:00.000Z", teamIds: [], responsibleId: "u_o1", status: "open", source: "calendar" },
      { id: "t-missed", title: "Пропущенный звонок: 555", dueAt: "2026-04-22T15:40:00.000Z", teamIds: [], responsibleId: "u_o1", status: "open", zadarmaCallId: "call-1" },
      { id: "t-lead", title: "Связаться с новым лидом", dueAt: "2026-04-22T16:00", teamIds: [], responsibleId: "u_o1", status: "open", source: "lead_auto_task" },
      { id: "t-plain", title: "Задача со страницы Задачи", dueAt: "2026-04-22T12:00", teamIds: [], responsibleId: "u_o1", status: "open" },
    ],
  };
  const ownerCal = runCrmEngine<CrmCalendar>(withTasks, owner, { model: "calendar", from: "2026-04-20", to: "2026-04-26" }, script);
  const ownerTasks = ownerCal.events.filter((event) => event.kind === "task").map((event) => event.title);
  assert.deepEqual(ownerTasks, ["Задача менеджера", "Общая задача", "Чужая задача", "Полночь UTC"]);
  const midnight = ownerCal.events.find((event) => event.id === "task:t-utc");
  assert.deepEqual([midnight?.day, midnight?.time, midnight?.at], ["2026-04-22", "17:00", "2026-04-23T00:00:00.000Z"], "UTC midnight keeps its Los Angeles hour");
  assert.equal(ownerCal.events.filter((event) => event.id === "task:t-own").length, 1, "the same task is not copied twice");
  assert.equal(ownerCal.events.some((event) => event.id === "task:t-missed" || event.id === "task:t-lead" || event.id === "task:t-plain"), false, "auto tasks and a task that was not saved from the calendar stay off");
  const kept = runCrmEngine<CrmTasks>(withTasks, owner, { model: "tasks" }, script);
  assert.ok(kept.open.some((task) => task.id === "t-missed"), "the missed-call task stays in Задачи");
  assert.ok(ownerCal.events.some((event) => event.kind === "install" && event.projectId === "o1"), "project visits stay on the calendar");
  const managerCal = runCrmEngine<CrmCalendar>(withTasks, { legacyUserIds: ["u_m1"], role: "manager", timeZone: "America/Los_Angeles" }, { model: "calendar", from: "2026-04-20", to: "2026-04-26" }, script);
  assert.deepEqual(managerCal.events.filter((event) => event.kind === "task").map((event) => event.title), ["Задача менеджера", "Общая задача"]);
  assert.ok(managerCal.events.some((event) => event.kind === "install"), "the manager still sees the install on the shared calendar");
  const colored = runCrmEngine<CrmCalendar>({
    ...payload,
    orders: [...((payload.orders as Array<Record<string, unknown>>) || []), { id: "o-film-task", number: "R-FILM", clientId: "c1", managerId: "u_m1", serviceType: "solar_film", status: "new", createdAt: "2026-04-20T12:00:00.000Z" }],
    tasks: [
      { id: "t-color", title: "Цвет проекта", dueAt: "2026-04-22T10:00", orderId: "o-film-task", responsibleId: "u_o1", status: "open", source: "calendar" },
      { id: "t-picked", title: "Свой цвет", dueAt: "2026-04-22T12:00", orderId: "o-film-task", color: "#ef4444", responsibleId: "u_o1", status: "open", source: "calendar" },
      { id: "t-plain", title: "Вне проекта", dueAt: "2026-04-22T13:00", responsibleId: "u_o1", status: "open", source: "calendar" },
    ],
  }, owner, { model: "calendar", from: "2026-04-20", to: "2026-04-26" }, script);
  assert.equal(colored.events.find((event) => event.id === "task:t-color")?.color, "#22c55e");
  assert.deepEqual(colored.events.find((event) => event.id === "task:t-color")?.markerDirections, ["solar"]);
  assert.equal(colored.events.find((event) => event.id === "task:t-picked")?.color, "#ef4444");
  assert.equal(colored.events.find((event) => event.id === "task:t-plain")?.color, "#7c3aed");
});

test("color markers are additive: the mixed-service schedule keeps old counts, order, custom colors, and links", () => {
  const fixture = {
    ...payload,
    settings: { ...(payload.settings as Record<string, unknown>), calendarColors: { film:"#112233", electric:"#445566", finish:"#778899" } },
    orders: [{
      id:"mixed-marker", number:"R-DEMO", clientId:"c1", managerId:"u_m1", installerIds:["u_i1"],
      serviceType:"smart_film", status:"installation_scheduled", createdAt:"2026-04-20T10:00:00Z",
      installationAt:"2026-04-22T10:00:00Z", measurementAt:"2026-04-21T10:00:00Z", measurerId:"u_z1",
      extraServices:[{id:"film",offeringName:"Smart Film",serviceType:"smart_film",price:100},{id:"electric",offeringName:"Электрика",price:50},{id:"finish",offeringName:"Стройка и отделка",price:70}],
      serviceSchedules:["film","electric","finish"].map((id,i)=>({id:"line:"+id,installationAt:"2026-04-22T"+[10,11,12][i]+":00:00Z",installerIds:["u_i1"]})),
      measurements:{rooms:[]}, payments:[], timeline:[],
    }],
  };
  const model=runCrmEngine<CrmCalendar>(fixture,owner,{model:"calendar",from:"2026-04-20",to:"2026-04-26"},script);
  // Baseline captured from main before the color-only change. These legacy fields feed the existing group/filter/count logic.
  assert.deepEqual(model.events.map(e=>[e.id,e.kind,e.workKind,e.workKinds,e.color,e.projectId]),[
    ["mixed-marker_measure_measurementAt","measure","",[],"#f5b82e","mixed-marker"],
    ["mixed-marker_service_line:film","install","film",["film","electric"],"#112233","mixed-marker"],
    ["mixed-marker_service_line:electric","install","electric",["electric","film"],"#445566","mixed-marker"],
    ["mixed-marker_service_line:finish","install","film",["film","electric"],"#112233","mixed-marker"],
  ]);
  assert.deepEqual(model.events.map(e=>e.markerWorkKinds),[[],["film"],["electric"],["finish"]]);
  assert.deepEqual(model.events.map(e=>e.markerWorkColor),["","#112233","#445566","#778899"]);
  assert.deepEqual(model.events.map(e=>e.markerDirections),[["smart"],["smart"],["smart"],["smart"]]);
  const board=runCrmEngine<CrmProjectsBoard>(fixture,owner,{model:"projects"},script);
  const card=board.columns.find(c=>c.id==="install")?.cards[0];
  assert.equal(card?.id,"mixed-marker");
  assert.deepEqual(card?.markerDirections,["smart"]);
  assert.deepEqual(card?.markerWorkKinds,["film","electric","finish"]);
  // The project detail and the owner overview still have their original schema.
  const overview=runCrmEngine<CrmOverview>(fixture,owner,{model:"overview"},script);
  assert.ok(overview.attention.every(c=>!("markerDirections" in c)&&!("markerWorkKinds" in c)));
});

test("a date-only install stays on that Los Angeles day, and a manager sees the team's visits", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Array<Record<string, unknown>> };
  changed.orders = [{
    id: "today-install", number: "R-261229-201", clientId: "c1", status: "installation_scheduled",
    managerId: "u_m2", installerIds: ["u_i1"], installationAt: "2026-12-29", measurementAt: "2026-12-29T19:00:00.000Z",
    measurerId: "u_z1", serviceType: "solar_film", extraServices: [], payments: [], timeline: [], measurements: { rooms: [] },
  }];
  const ownerCal = runCrmEngine<CrmCalendar>(changed, owner, { model: "calendar", from: "2026-12-29", to: "2026-12-29" }, script);
  const install = ownerCal.events.find((event) => event.kind === "install");
  assert.equal(install?.day, "2026-12-29", "a date with no time stays on that day");
  const managerCal = runCrmEngine<CrmCalendar>(changed, { legacyUserIds: ["u_m1"], role: "manager", timeZone: "America/Los_Angeles" }, { model: "calendar", from: "2026-12-29", to: "2026-12-29" }, script);
  assert.ok(managerCal.events.some((event) => event.kind === "install"), "the manager sees the other manager's install");
  assert.ok(managerCal.events.some((event) => event.kind === "measure"), "the manager sees the measurement");
});

test("a manager card named Менеджер still sees the team's visits, including another manager's install", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { users: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>> };
  const card = changed.users.find((user) => user.id === "u_m1");
  if (card) card.role = "Менеджер";
  changed.users.push({ id: "u_m1_old", role: "installer", name: "Старая карточка", active: true });
  changed.orders = [{
    id: "today-install", number: "R-261229-202", clientId: "c1", status: "installation_scheduled",
    managerId: "u_m2", installerIds: ["u_i1"], installationAt: "2026-12-29T18:00:00.000Z", measurementAt: "2026-12-29T19:00:00.000Z",
    measurerId: "u_z1", serviceType: "solar_film", extraServices: [], payments: [], timeline: [], measurements: { rooms: [] },
  }];
  const managerCal = runCrmEngine<CrmCalendar>(changed, { legacyUserIds: ["u_m1", "u_m1_old"], role: "manager", timeZone: "America/Los_Angeles" }, { model: "calendar", from: "2026-12-29", to: "2026-12-29" }, script);
  assert.equal(managerCal.user.role, "manager");
  assert.ok(managerCal.events.some((event) => event.kind === "install"), "the manager sees the other manager's install");
  assert.ok(managerCal.events.some((event) => event.kind === "measure"), "the manager sees the measurement");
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
  const failed = runCrmEngine<CrmCalendar>({ ...withGeo, geocache: { "glendale, ca, 5 lead st": { lat: 0, lon: 0 } } }, owner, { model: "calendar", from: "2026-04-20", to: "2026-04-26" }, script, { consultations: [consultation] });
  const failedLead = failed.events.find((event) => event.client === "Lead Ten");
  assert.deepEqual([failedLead?.lat, failedLead?.lon], [null, null], "a failed lookup stored as 0,0 is looked up again");
  assert.deepEqual(result.map, { lat: 34.15, lon: -118.8, zoom: 12, office: "Westlake Village, CA", mapId: "", styles: null });
});

test("clients are the working «Клиенты» list: own projects, money and addresses; a manager sees only clients of their projects", () => {
  const all = runCrmEngine<CrmClients>(payload, owner, { model: "clients" }, script);
  assert.deepEqual(all.counts, { all: 4, b2c: 2, b2b: 2, regular: 0 });
  assert.deepEqual(all.clients.map((client) => client.id), ["c4", "c3", "c2", "c1"], "Owner, 2026-12-18: the client added last first");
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

test("a task opens what it is about: the client, the lead, the project, and «Позвонить» has a number (Owner, 2026-12-19)", () => {
  const withTasks = {
    ...payload,
    coldProspects: [
      { id: "cp1", companyName: "Glass Co", phone: "+18185550199", status: "new" },
      { id: "cp2", companyName: "Не звонить", phone: "+18185550198", status: "do_not_call" },
    ],
    tasks: [
      { id: "a1", title: "Позвонить клиенту", dueAt: "2026-11-24T09:00", status: "open", clientId: "c2", orderId: "o2" },
      { id: "a2", title: "AI follow-up", dueAt: "2026-11-24T10:00", status: "open", clientId: null, notes: "Заказ R-2604-001. Подготовить касание." },
      { id: "a3", title: "Связаться с новым лидом: Ann", dueAt: "2026-11-24T11:00", status: "open", clientId: null, leadId: "lead-1", phone: "+13105550111", source: "lead_auto_task" },
      { id: "a4", title: "Перезвонить холодному", dueAt: "2026-11-24T12:00", status: "open", prospectId: "cp1" },
      { id: "a5", title: "Перезвонить отказнику", dueAt: "2026-11-24T13:00", status: "open", prospectId: "cp2", clientId: "c4", phone: "+13235550104" },
      { id: "a6", title: "Купить ракель", dueAt: "2026-11-24T14:00", status: "open" },
    ],
  };
  const byId = (rows: CrmTasks["open"]) => Object.fromEntries(rows.map((row) => [row.id, row]));
  const tasks = byId(runCrmEngine<CrmTasks>(withTasks, owner, { model: "tasks" }, script).open);
  assert.deepEqual([tasks.a1?.client, tasks.a1?.clientId, tasks.a1?.project, tasks.a1?.phone, tasks.a1?.call], ["John Miller", "c2", { id: "o2", label: "R-2604-002", open: true }, "+13105550102", true]);
  assert.deepEqual([tasks.a2?.project?.id, tasks.a2?.client, tasks.a2?.phone, tasks.a2?.call], ["o1", "Acme Business Tower", "+12135550101", false], "the project number in the notes finds the project and its client");
  assert.deepEqual([tasks.a3?.leadId, tasks.a3?.phone, tasks.a3?.call, tasks.a3?.client], ["lead-1", "+13105550111", true, ""], "a lead's task keeps the lead and its number");
  assert.deepEqual([tasks.a4?.prospect, tasks.a4?.phone], [{ id: "cp1", name: "Glass Co" }, "+18185550199"]);
  assert.equal(tasks.a5?.phone, "", "a cold contact that asked not to be called gets no call button");
  assert.deepEqual([tasks.a6?.project, tasks.a6?.leadId, tasks.a6?.phone, tasks.a6?.call], [null, "", "", false]);
  // A manager sees only their own projects, so another manager's project is named but not linked.
  const manager = byId(runCrmEngine<CrmTasks>(withTasks, { legacyUserIds: ["u_m1"], role: "manager" }, { model: "tasks" }, script).open);
  if (manager.a1) assert.equal(manager.a1.project?.id, "o2");
});

test("the warehouse is the working «Склад» overview: stock value, what to buy, purchases in work, film by model", () => {
  const [low, full] = (payload.settings as { catalog: Array<{ id: string }> }).catalog;
  const stocked = {
    ...payload,
    inventory: [
      { id: "r1", catalogId: low.id, widthMm: 1524, originalLengthM: 30, remainingLengthM: 3, costTotal: 600 },
      { id: "r2", catalogId: full.id, widthMm: 1524, originalLengthM: 30, remainingLengthM: 30, costTotal: 900 },
    ],
    supplies: [
      { id: "s1", name: "Ракель", unit: "pcs", qty: 0, minQty: 2, maxQty: 6, costPerUnit: 8, vendorId: "v_3m", location: "Warehouse" },
      { id: "s2", name: "Нож", unit: "pcs", qty: 10, minQty: 2, costPerUnit: 3 },
    ],
    purchaseRequests: [
      { id: "p1", number: "PUR-2026-0001", kind: "film", itemId: low.id, itemNameSnapshot: "Madico Sunscape Select 5", qty: 5, unit: "м", orderId: "o1", responsibleId: "u_m1", status: "requested", createdAt: "2026-11-20T10:00:00.000Z" },
      { id: "p2", number: "PUR-2026-0002", kind: "supply", itemId: "s2", qty: 4, unit: "шт", status: "received", createdAt: "2026-11-21T10:00:00.000Z" },
    ],
    tools: [{ id: "t1", name: "Термофен", invNumber: "7", condition: "repair", holderId: "u_m1" }, { id: "t2", name: "Ракель", invNumber: "8", condition: "worn", holderId: "u_m1" }, { id: "t3", name: "Нож", invNumber: "9", condition: "good", holderId: "u_m1" }],
    inventoryMovements: [{ id: "m1", at: "2026-11-22T18:00:00.000Z", kind: "film", itemName: "Madico Sunscape Select 5", direction: "issue", qty: 2.5, unit: "м", orderId: "o1", createdBy: "u_m1" }],
  };
  const stock = runCrmEngine<CrmInventory>(stocked, { legacyUserIds: ["u_m1"], role: "manager" }, { model: "inventory" }, script);
  // The working CRM drafts a reorder for the short supply with a vendor on its own, so two purchases are in work.
  assert.deepEqual(stock.kpi, { stockValue: 990, needs: 2, out: 1, active: 2 }, "film left at its lot price plus supplies at unit cost");
  assert.deepEqual(stock.needs.map((need) => [need.id, need.qty, need.critical]), [[`film:${low.id}`, 3, false], ["supply:s1", 0, true]]);
  assert.deepEqual([stock.needs[1]?.vendor, stock.needs[1]?.draft], ["3M", stock.active[0]?.number], "the supply names its vendor and its auto draft");
  assert.deepEqual(stock.active.map((row) => [row.status, row.project?.id ?? null]), [["draft", null], ["requested", "o1"]], "newest first");
  assert.ok(stock.active[1]?.responsible);
  assert.equal(stock.purchasesTotal, 3);
  assert.deepEqual(stock.film.map((film) => [film.id, film.rolls, film.lengthM, film.sqft, film.status]), [[low.id, 1, 3, 49, "reorder"], [full.id, 1, 30, 492, "ok"]]);
  assert.deepEqual(stock.supplies.map((supply) => [supply.id, supply.status]), [["s1", "critical"], ["s2", "ok"]], "short supplies first");
  assert.deepEqual(stock.tools.map((tool) => [tool.id, tool.condition, tool.problem, tool.tone]), [["t1", "В ремонте", true, "danger"], ["t2", "Изношен", true, "warn"], ["t3", "Рабочий", false, "ok"]], "a worn tool is not shown as healthy");
  assert.equal(stock.movements[0]?.project?.open, true, "the manager sees their own project, so its card is linked");
  assert.deepEqual([stock.movements[0]?.receipt, stock.movements[0]?.qty, stock.movements[0]?.project?.id], [false, 2.5, "o1"]);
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
  assert.ok(!managerTitles.includes("Деньги") && !managerTitles.includes("Аналитика") && !managerTitles.includes("Настройки"));
  assert.ok(CRM_LEGACY_SECTIONS.some((item) => item.key === "orders"));
  for (const role of ["owner", "manager"] as const) {
    for (const section of ["leads", "calendar", "clients", "mail", "tasks", "orders"]) {
      assert.equal(crmSectionSrc(section, role), null);
      assert.equal(crmSectionMoved(section, role)?.href, "/crm/" + (section === "orders" ? "projects" : section));
    }
  }
  assert.equal(crmSectionSrc("servicePricing", "manager")?.src, "/legacy-crm#/service-pricing");
  assert.equal(crmSectionSrc("installerOps", "owner")?.src, "/legacy-crm#/installer-operations");
  assert.equal(crmSectionSrc("accounting", "manager"), null);
  assert.equal(crmSectionSrc("anything", "owner"), null);
});

// Owner, 2026-12-25: five sections about the same money became three.
test("the owner's menu has one «Главная», one «Деньги» and one «Аналитика»; a manager sees no company money", () => {
  const items = (role: "owner" | "manager") => crmNavFor(role).flatMap((group) => group.items);
  const href = (title: string) => items("owner").filter((item) => item.title === title).map((item) => item.href);
  assert.deepEqual(href("Главная"), ["/crm"]);
  assert.deepEqual(href("Деньги"), ["/crm/money"]);
  assert.deepEqual(href("Аналитика"), ["/crm/analytics"]);
  // Owner, 2026-12-28: «Центр управления» is back, with the outside services only.
  assert.deepEqual(href("Центр управления"), ["/crm/control-center"]);
  assert.ok(!items("manager").some((item) => item.href === "/crm/control-center"), "the keys are the owner's");
  for (const gone of ["Счета и карты", "Отчёты"]) assert.deepEqual(href(gone), [], gone);
  assert.ok(!items("manager").some((item) => ["/crm/money", "/crm/analytics"].includes(item.href)));
  assert.ok(items("manager").some((item) => item.title === "Отчёты"), "a manager keeps the reports");
});

test("the old addresses open the new screens", () => {
  assert.equal(crmSectionMoved("accounting", "owner")?.href, "/crm/money?tab=operations");
  assert.equal(crmSectionMoved("reports", "owner")?.href, "/crm/analytics");
  assert.equal(crmSectionMoved("reports", "manager"), null);
  // The owner's lists of low margin and discounts stay one tap away from «Аналитика».
  assert.equal(crmSectionSrc("reportsFull", "owner")?.src, "/legacy-crm#/section/reports");
  assert.equal(crmSectionSrc("reportsFull", "manager"), null);
  assert.match(readFileSync("app/crm/bank/page.tsx", "utf8"), /redirect\("\/crm\/money\?tab=accounts"\)/);
  assert.equal(crmMoneyTab("нет такой"), "overview");
  assert.equal(crmMoneyFrame("/crm/money", "owner", "operations")?.src, "/legacy-crm#/section/accounting");
  assert.equal(crmMoneyFrame("/crm/money", "owner", "overview"), null);
  assert.equal(crmMoneyFrame("/crm/money", "manager", "operations"), null);
});

test("the owner opens «Звонки команды» from the new menu; a manager does not see it", () => {
  const items = (role: "owner" | "manager") => crmNavFor(role).flatMap((group) => group.items);
  assert.equal(items("owner").find((item) => item.title === "Звонки команды")?.href, "/crm/calls");
  assert.ok(!items("manager").some((item) => item.href === "/crm/calls"));
});

// Server speed (Owner, 2026-12-09): the same question about the same data is calculated once for a few seconds.
test("the same question about the same data is answered from memory, briefly, and only for the same viewer", (t) => {
  const counter = new vm.Script("var crmShellRun = function (input) { return JSON.stringify({ input: JSON.parse(input), run: Math.random() }); };");
  type Answer = { input: { viewer: { role: string } }; run: number; extra?: string };
  const ask = (data: unknown, viewer: EngineViewer = owner, request: Parameters<typeof runCrmEngine>[2] = { model: "overview" }) =>
    runCrmEngine<Answer>(data, viewer, request, counter);
  const first = ask({ orders: [1] });
  first.extra = "changed by a caller";
  const again = ask({ orders: [1] });
  assert.equal(again.run, first.run, "not calculated again");
  assert.equal(again.extra, undefined, "every caller gets its own copy");
  assert.notEqual(ask({ orders: [2] }).run, first.run, "other data is calculated");
  assert.notEqual(ask({ orders: [1] }, { legacyUserIds: ["u_m1"], role: "manager" }).run, first.run, "another employee is calculated for");
  assert.notEqual(ask({ orders: [1] }, { ...owner, timeZone: "America/New_York" }).run, first.run, "another time zone is calculated");
  assert.notEqual(ask({ orders: [1] }, owner, { model: "projects" }).run, first.run, "another question is calculated");
  assert.equal(runCrmEngine<Answer>({ orders: [1] }, owner, { model: "overview" }, new vm.Script("var crmShellRun = function () { return JSON.stringify({ run: -1 }); };")).run, -1, "a rebuilt script starts empty");
  const now = Date.now();
  t.mock.method(Date, "now", () => now + 16_000);
  assert.notEqual(ask({ orders: [1] }).run, first.run, "after a few seconds it is calculated again");
});

// CRM speed (Owner, 2026-12-16: «срм долго грузится»): stored pictures do not travel through every calculation.
test("stored pictures stay out of the calculations, except the photos of the project page that shows them", () => {
  const picture = `data:image/jpeg;base64,${"A".repeat(ENGINE_INLINE_FILE_LIMIT * 20)}`;
  const withPhotos = JSON.parse(JSON.stringify(payload)) as { orders: { id: string; photos?: unknown[] }[] };
  withPhotos.orders[0].photos = [{ id: "p1", dataUrl: picture, roomId: "" }];
  withPhotos.orders[1].photos = [{ id: "p2", dataUrl: picture, roomId: "" }];
  const before = JSON.stringify(withPhotos);

  const slim = slimEnginePayload(withPhotos, { model: "overview" }) as typeof withPhotos;
  assert.equal(JSON.stringify(withPhotos), before, "the workspace itself is not changed");
  assert.equal((slim.orders[1].photos?.[0] as { dataUrl: string }).dataUrl, "data:image/jpeg;base64,");
  assert.ok(JSON.stringify(slim).length < before.length - picture.length * 1.9, "both pictures are left out");
  assert.equal(JSON.stringify(slimEnginePayload(payload, { model: "overview" })), JSON.stringify(payload), "a workspace without pictures is the same");

  const viewer = { ...owner, timeZone: "America/Chicago" };
  assert.deepEqual(runCrmEngine(withPhotos, viewer, { model: "overview" }, script), runCrmEngine(payload, viewer, { model: "overview" }, script));
  const page = runCrmEngine<CrmProjectPage>(withPhotos, viewer, { model: "project", projectId: withPhotos.orders[0].id }, script);
  assert.equal(page.project?.photos[0]?.url, picture, "the open project shows its own photo in full");
  const other = slimEnginePayload(withPhotos, { model: "project", projectId: withPhotos.orders[0].id }) as typeof withPhotos;
  assert.equal((other.orders[1].photos?.[0] as { dataUrl: string }).dataUrl, "data:image/jpeg;base64,", "other projects' photos are not carried along");
});

test("a manager gets his own pay counted from the real costs, and nobody else's", () => {
  const changed = JSON.parse(JSON.stringify(payload)) as { orders: Record<string, any>[]; users: Record<string, any>[] };
  const manager = changed.users.find((user) => user.id === "u_m1")!;
  manager.payConfig = { type: "commission", commissionPct: 5, commissionBase: "gross", profitTerms: [{ since: "2027-01", baseSalary: 1500, pct: 5, metPct: 7, plan: 50000 }] };
  const order = changed.orders.find((item) => item.id === "o1")!;
  Object.assign(order, { managerId: "u_m1", status: "completed", paidAt: "2027-01-15T20:00:00Z", installationDoneAt: "2027-01-14T20:00:00Z" });
  const viewer: EngineViewer = { legacyUserIds: ["u_m1"], role: "manager", timeZone: "America/Los_Angeles" };
  const request = { model: "myPay" as const, from: "2027-01-01T08:00:00.000Z", to: "2027-02-01T07:59:59.999Z" };
  // A closed project without all of its costs first waits for the owner.
  const held = runCrmEngine<any>(changed, viewer, request, script);
  assert.deepEqual([held.accrued, held.statement.held], [1500, [{ id: "o1", number: "R-2604-001" }]]);
  order.costsReviewed = { at: "2027-01-16T20:00:00Z", by: "u_o1" };
  const pay = runCrmEngine<any>(changed, viewer, request, script);
  assert.equal(pay.statement.conditions.examples[2].total, 2900);
  const { profit, gross } = pay.statement.plan;
  assert.ok(profit > 0 && gross < 3236, "the profit is the price without the real costs");
  assert.equal(Math.round((pay.accrued - 1500) * 100), Math.round(profit * 5));
  // The same sum as on the owner's payroll page: accrued, plus what earlier weeks left, minus what is marked paid.
  assert.ok(pay.carry > 0, "an earlier project is not paid yet");
  assert.deepEqual([pay.paid, pay.total], [0, Math.round((pay.accrued + pay.carry) * 100) / 100]);
  const week = { ...request, from: "2027-01-11T08:00:00.000Z", to: "2027-01-18T07:59:59.999Z" };
  const due = runCrmEngine<any>(changed, viewer, week, script);
  const marked = { ...changed, payrollWeekMarks: [{ id: "w1", userId: "u_m1", weekStart: "2027-01-11", amount: due.total }, { id: "w2", userId: "u_m2", weekStart: "2027-01-11", amount: 4321 }] };
  const after = runCrmEngine<any>(marked, viewer, week, script);
  assert.deepEqual([after.accrued, after.paid, after.total], [due.accrued, due.total, 0]);
  assert.equal(runCrmEngine<any>(marked, viewer, { ...request, from: "2027-01-18T08:00:00.000Z", to: "2027-01-25T07:59:59.999Z" }, script).carry, 0);
  const page = runCrmEngine<any>(changed, owner, request, script);
  assert.equal(page.error, "no_pay_statement");
  const text = JSON.stringify(pay);
  for (const other of changed.users.filter((user) => user.id !== "u_m1")) assert.ok(!text.includes(`"${other.id}"`), other.id);
  assert.ok(!/installerPay|laborRate|payConfig|payouts/i.test(text));
});

test("owner overview and Reports agree on work, deposits, split receipts and fixed-cost coverage", () => {
  const compare = new vm.Script(`${source}
    crmShellRun = function () {
      const start = new Date(2026, 11, 1), end = new Date(2027, 0, 1);
      const now = new Date(), shift = (2026 - now.getFullYear()) * 12 + 11 - now.getMonth();
      const at = '2026-12-02T12:00:00Z';
      db = { users: [], settings: { automations: { fixedCosts: true } }, orders: [
        {id:'a', status:'measurement_done', paidAt:at, installationAt:at, revenue:6000},
        {id:'b', status:'completed', actSignedAt:at, revenue:2000},
        {id:'c', status:'cancelled', installationDoneAt:at, revenue:700},
        {id:'d', status:'installation_done', installationDoneAt:at, revenue:1500},
        {id:'e', status:'completed', quickEntryDraft:true, paidAt:at, revenue:400}
      ] };
      visibleOrdersForUser = () => db.orders;
      orderRevenue = o => o.revenue;
      orderPSS = () => ({total:300});
      financeAllRows = () => [
        {type:'income', date:'2026-12-01', amount:1000},
        {type:'income', date:'2026-12-22', amount:600},
        {type:'income', date:'2027-01-01', amount:500},
        {type:'expense', date:at, amount:100},
        {type:'transfer', date:at, amount:50}
      ];
      const owner = {role:'owner'};
      const pulse = crmShellPeriodPulse(owner, 'month', shift);
      const report = companyPeriodEarnings(start, new Date(end.getTime()-1));
      const fixed = crmShellFixedPulse(owner);
      return JSON.stringify({pulse, report, fixed, shift});
    };`);
  const result = runCrmEngine<{
    pulse: NonNullable<CrmOverview["periodPulse"]>;
    report: { revenue: number; collected: number; profit: number };
    fixed: { revenue: number; contribution: number }; shift: number;
  }>(payload, owner, { model: "overview" }, compare);
  assert.equal(result.pulse.totals.revenue, 3500);
  assert.equal(result.pulse.totals.received, 1600);
  assert.equal(result.pulse.totals.installs, 1);
  assert.equal(result.pulse.totals.revenue, result.report.revenue);
  assert.equal(result.pulse.totals.received, result.report.collected);
  assert.equal(result.pulse.totals.net, result.report.profit);
  assert.equal(result.fixed.revenue, result.shift ? 0 : 3500);
  assert.equal(result.fixed.contribution, result.shift ? 0 : 2900);
});

test("owner timeline records actual event dates, separates journal and installation value, denies a manager",()=>{
  const result=runCrmEngine<{rows:{month:string;created:number;installed:number;journalIn:number;journalOut:number;projectValue:number}[]}>(payload,owner,{model:"ownerDynamics",from:"2026-01-01",to:"2026-12-31"},script);
  assert.ok(result.rows.length>0);
  assert.ok(result.rows.every(r=>/^2026-\d{2}$/.test(r.month)));
  assert.ok(result.rows.some(r=>r.created>0));
  const denied=runCrmEngine<{error:string}>(payload,{legacyUserIds:["u_m1"],role:"manager"},{model:"ownerDynamics",from:"2026-01-01",to:"2026-12-31"},script);
  assert.equal(denied.error,"forbidden");
});

test("the owner opens the monthly dynamics from «Аналитика»; a manager is not shown it and gets no data", () => {
  const link = "/crm/analytics/dynamics";
  assert.ok(crmNavFor("owner").flatMap((group) => group.items).some((item) => item.href === "/crm/analytics"));
  assert.ok(readFileSync("app/crm/analytics/page.tsx", "utf8").includes(`href="${link}"`));
  assert.ok(!crmNavFor("manager").flatMap((group) => group.items).some((item) => item.href.startsWith("/crm/analytics")));
});

test("direction gross uses the same completed projects and costs; mixed does not duplicate", () => {
  const p = runCrmEngine<NonNullable<CrmOverview["periodPulse"]>>(payload, owner, {model:"ownerPeriod",period:"year"},script);
  const close = (a:number,b:number)=>assert.ok(Math.abs(a-b)<0.1,`${a} != ${b}`);
  const rows=p.directionMargins || [];
  assert.equal(rows.reduce((sum,r)=>sum+r.count,0),p.totals.works);
  close(rows.reduce((sum,r)=>sum+r.revenue,0),p.totals.revenue);
  close(rows.reduce((sum,r)=>sum+r.direct,0),p.totals.costs-p.rows.reduce((sum,r)=>sum+(r.advertisingAllocated||0),0));
  for (const row of rows) close(row.gross,row.revenue-row.direct);
  const a = runCrmEngine<{directionMargins: unknown}>(payload,owner,{model:"analytics",period:"year"},script);
  assert.deepEqual(a.directionMargins,p.directionMargins);
  const mixed=runCrmEngine<{key:string;title:string}>(payload,owner,{model:"ownerPeriod",period:"year"},new vm.Script(source+`
    crmShellRun=function(){projectLines=()=>[{price:200,_dir:'solar'},{price:500,_dir:'smart'}];projectLineDirectionInfo=l=>({key:l._dir,title:l._dir});return JSON.stringify(crmShellProfitDirection({}));};`));
  assert.equal(mixed.key,"mixed");
});

test("legacy and owner reports exclude old salary plans already retired by employee mirror", () => {
  const result=runCrmEngine<{monthly:number;retiredActive:boolean}>(payload,owner,{model:"overview"},new vm.Script(source+`
  crmShellRun=function(){
    db={users:[{id:'x',role:'owner',name:'Owner',active:true,payConfig:{type:'salary',monthlySalary:3000}},{id:'y',role:'measurer',name:'Measurer',active:true,payConfig:{type:'salary',monthlySalary:4000}}],
    opex:[{id:'opx_owner_salary',amount:3000,active:true,retiredBy:'team'},{id:'opx_measurer_salary',amount:4000,active:true,retiredBy:'team'},{id:'opx_salary_x',amount:3000,active:true},{id:'opx_salary_y',amount:4000,active:true},{id:'other',amount:5320,active:true}]};
    state.currentUserId='x'; const monthly=companyFixedMonthlyBurn();
    syncTeamSalaryPlans(); return JSON.stringify({monthly,retiredActive:db.opex.some(p=>p.retiredBy&&p.active)});
  };`));
  assert.equal(result.monthly,12320);
  assert.equal(result.retiredActive,false);
});

test("reviewed TintWiz appointments render in the one calendar, not as new payments or payroll", async () => {
  const { planTintWizAppointmentHistory, applyTintWizAppointmentHistory } = await import("../legacy-crm/tintwiz-appointment-history");
  const data = structuredClone(payload) as { orders: Record<string, unknown>[] };
  const o = data.orders[0];
  Object.assign(o, { _importSource: "wiz", _wizCode: "123456789", status: "completed", paid: 900, paidAt: "2026-10-30T11:29:00Z", installationAt: "2026-10-15T08:00:00Z", installationDoneAt: null, actSignedAt: null, consultationAt: null, measurementAt: null, installerIds: [], serviceSchedules: [], productionStages: [], payments: [] });
  const input = [{orderId:o.id, sourceCode:o._wizCode, existingPaid:900, replacesInstallationAt:o.installationAt, events:[
    { eventId:"syntheticappointment00000000001", kind:"install", scheduledAt:"2026-10-15T08:00:00-07:00", scheduledEnd:null, type:"scheduled",sourceAssignee:"Source Technician" },
    { eventId:"syntheticappointment00000000002", kind:"consultation", scheduledAt:"2026-10-18T08:00:00-07:00", scheduledEnd:null,type:"scheduled",sourceAssignee:"Source Technician" },
    { eventId:"syntheticappointment00000000003", kind:"install", scheduledAt:"2026-11-04T13:00:00-08:00",scheduledEnd:"2026-11-04T16:00:00-08:00",type:"scheduled",sourceLabel:"Electrical" }
  ]}];
  const plan=planTintWizAppointmentHistory(data,input,new Date("2026-12-31T20:00:00Z"));
  assert.ok(plan.changes);
  const next=applyTintWizAppointmentHistory(data,plan.changes,"2026-12-31T20:00:00Z","owner");
  const cal={model:"calendar" as const,from:"2026-10-01",to:"2026-11-15"};
  const before=runCrmEngine<CrmCalendar>(data,owner,cal,script).events.filter(e=>e.projectId===o.id);
  assert.equal(before.length,1);
  const after=runCrmEngine<CrmCalendar>(next,owner,cal,script).events.filter(e=>e.projectId===o.id);
  assert.deepEqual(after.map(e=>[e.day,e.time,e.kind]), [["2026-10-15","08:00","install"],["2026-10-18","08:00","consultation"],["2026-11-04","13:00","install"]]);
  assert.ok(after.every(e=>e.note.includes("TintWiz")));
  assert.ok(after[0].people.includes("Source Technician"));
  const manager=runCrmEngine<CrmCalendar>(next,{legacyUserIds:["u_m1"],role:"manager",timeZone:"America/Los_Angeles"},cal,script);
  assert.equal(manager.events.filter(e=>e.projectId===o.id).length,3);
  const field=runCrmEngine<CrmCalendar>(next,{legacyUserIds:["u_i1"],role:"installer",timeZone:"America/Los_Angeles"},cal,script);
  assert.ok(!field.events.some(e=>e.id.includes("_tintwiz_")));
  for (const shift of [-2,-1,0]) {
    const request = {model:"overview" as const,period:"month" as const,shift};
    const beforeOverview=runCrmEngine<CrmOverview>(data,owner,request,script).periodPulse;
    const afterOverview=runCrmEngine<CrmOverview>(next,owner,request,script).periodPulse;
    assert.deepEqual(afterOverview,beforeOverview);
  }
});

test("a November imported appointment with no actual work date never moves an October payment fallback", async () => {
  const { planTintWizAppointmentHistory, applyTintWizAppointmentHistory } = await import("../legacy-crm/tintwiz-appointment-history");
  const data = structuredClone(payload) as { orders: Record<string, unknown>[] };
  const o=data.orders[0];
  Object.assign(o,{_importSource:"wiz",_wizCode:"234567890",status:"completed",paid:900,paidAt:"2026-10-30T11:29:00Z",installationAt:null,installationDoneAt:null,actSignedAt:null,consultationAt:null,measurementAt:null,installerIds:[],serviceSchedules:[],productionStages:[],payments:[]});
  const input=[{orderId:o.id,sourceCode:o._wizCode,existingPaid:900,events:[{eventId:"syntheticappointment00000000004",kind:"install",scheduledAt:"2026-11-04T13:00:00-08:00",scheduledEnd:null,type:"scheduled"}]}];
  const plan=planTintWizAppointmentHistory(data,input,new Date("2026-12-31T20:00:00Z"));
  assert.ok(plan.changes);
  const next=applyTintWizAppointmentHistory(data,plan.changes,"2026-12-31T20:00:00Z","owner");
  const cal={model:"calendar" as const,from:"2026-11-01",to:"2026-11-07"};
  assert.equal(runCrmEngine<CrmCalendar>(data,owner,cal,script).events.filter(e=>e.projectId===o.id).length,0);
  const source=runCrmEngine<CrmCalendar>(next,owner,cal,script).events.filter(e=>e.projectId===o.id);
  assert.deepEqual(source.map(e=>[e.day,e.time]),[["2026-11-04","13:00"]]);
  assert.match(source[0].note,/факт работ отдельно/);
  const custom=new vm.Script(sourceScriptForHistoricalComparison());
  function sourceScriptForHistoricalComparison() {
    return composeEngineSource()+`\ncrmShellRun = function(input) { const {payload,viewer}=JSON.parse(input); save=function(){};db=payload;migrateSchema();normalizeClientAccountData();const user=crmShellViewer(viewer);state.currentUserId=user.id;return JSON.stringify({work:crmShellWorkDay(db.orders[0]),paid:db.orders[0].paid,paidAt:db.orders[0].paidAt}); }`;
  }
  const req={model:"overview" as const};
  assert.deepEqual(runCrmEngine(next,owner,req,custom),runCrmEngine(data,owner,req,custom));
});

test("sale indicators use first actual advance, not booking/import date; split completion and debt", () => {
  const model=runCrmEngine<NonNullable<NonNullable<CrmOverview["periodPulse"]>["salesLifecycle"]>>(payload,owner,{model:"overview"},new vm.Script(source+`
    crmShellRun=function(){
      const owner={role:'owner'};
      orderRevenue=o=>o.price; orderDebt=o=>Math.max(0,o.price-(o.paid||0)); getClient=()=>null;
      const p=(id,amount,date,note='Аванс',extra={})=>({id,amount,date,note,...extra});
      const o=(id,props={})=>({id,number:id,price:6000,status:'installation_scheduled',paid:3000,depositReceived:true,payments:[p('p'+id,3000,'2026-12-20')],...props});
      const rows=[o('jan'),o('part',{serviceProgress:{electric:{status:'done'}}}),o('done',{status:'completed',installationDoneAt:'2026-12-28',paid:6000,payments:[p('d1',3000,'2026-12-03'),p('d2',3000,'2026-12-29','Остаток')]}),o('debt',{status:'installation_done',installationDoneAt:'2026-12-28'}),o('earlier',{payments:[p('e1',3000,'2026-10-15'),p('e2',3000,'2026-12-10','Остаток')],paid:6000,status:'completed',installationDoneAt:'2026-12-10'}),o('later',{status:'completed',installationDoneAt:'2027-01-06'}),o('waived',{paymentTerms:'after_completion',status:'completed',paid:6000,payments:[p('f',6000,'2026-12-20','Аванс')]}),o('undated',{payments:[p('u',3000,'','Аванс',{recordedAt:'2026-12-20'})]}),o('invalid',{payments:[p('i',3000,'bad date')]}),o('mismatch',{installationDoneAt:'2026-12-18',status:'measurement_done'}),o('pending',{payments:[p('pn',3000,'2026-12-20','Аванс',{confirmed:false})],paid:0}),o('full',{paid:6000,payments:[p('all',6000,'2026-12-20','Полная оплата')]}),o('cancelled',{status:'cancelled'}),o('draft',{quickEntryDraft:true}),o('old-import',{payments:[p('old',3000,'2026-12-20','Аванс',{legacyPaid:true})]})];
      return JSON.stringify(crmShellSalesLifecycle(owner,rows.concat(rows[0]),new Date(2026,11,1),new Date(2027,0,1)));
    };`));
  const ids=(group:keyof typeof model)=>model[group].rows.map(row=>row.id).sort();
  assert.deepEqual(ids('sold'),['debt','done','jan','later','mismatch','part']);
  assert.equal(model.sold.value,36000);assert.equal(model.sold.deposits,18000);
  assert.deepEqual(ids('completed'),['debt','done']);
  assert.deepEqual(ids('notStarted'),['jan']);assert.deepEqual(ids('inProgress'),['part']);
  assert.deepEqual(ids('completedUnpaid'),['debt','later']);assert.deepEqual(ids('completedOutsidePeriod'),['later']);
  assert.deepEqual(ids('review'),['mismatch']);assert.deepEqual(ids('depositReview'),['invalid','old-import','undated']);
  assert.deepEqual(ids('fullOnly'),['full','waived']);
  assert.equal(model.inProgress.remaining,3000);
});


test("January carryover remains visible without counting December advances as January sales", () => {
  const model=runCrmEngine<NonNullable<NonNullable<CrmOverview["periodPulse"]>["salesLifecycle"]>>(payload,owner,{model:"overview"},new vm.Script(source+`
    crmShellRun=function(){
      orderRevenue=o=>o.price; orderDebt=o=>Math.max(0,o.price-(o.paid||0));getClient=()=>null;
      const p=(id,date='2026-12-20',amount=3000)=>({id,amount,date,note:'Аванс',confirmed:true});
      const o=(id,props={})=>({id,number:id,price:6000,status:'installation_scheduled',paid:3000,depositReceived:true,payments:[p('p'+id)],...props});
      const rows=[o('prior-open'),o('prior-part',{serviceProgress:{electric:{status:'done'}}}),o('prior-debt',{status:'completed',installationDoneAt:'2026-12-29'}),o('prior-paid',{status:'completed',installationDoneAt:'2026-12-29',paid:6000,payments:[p('a'),{id:'b',amount:3000,date:'2026-12-29',note:'Остаток',confirmed:true}]}),o('new',{payments:[p('jan','2027-01-02')]}),o('future',{payments:[p('feb','2027-02-01')]}),o('cancelled',{status:'cancelled'}),o('invalid',{payments:[p('bad','')]}),o('conflict',{installationDoneAt:'2026-12-29',status:'measurement_done'})];
      return JSON.stringify(crmShellSalesLifecycle({role:'owner'},rows.concat(rows[0]),new Date(2027,0,1),new Date(2027,1,1)));
    };`));
  const ids=(group:keyof typeof model)=>model[group].rows.map(row=>row.id);
  assert.deepEqual(ids('sold'),['new']);
  assert.equal(model.sold.value,6000);
  assert.deepEqual(ids('carryoverNotStarted'),['prior-open']);
  assert.deepEqual(ids('carryoverInProgress'),['prior-part']);
  assert.deepEqual(ids('carryoverCompletedUnpaid'),['prior-debt']);
  assert.equal(model.carryoverNotStarted.remaining+model.carryoverInProgress.remaining+model.carryoverCompletedUnpaid.remaining,9000);
  assert.deepEqual(ids('notStarted'),['new']);
});

test("active paid projects with missing receipt evidence stay in a separate current queue across months", () => {
  type Lifecycle=NonNullable<NonNullable<CrmOverview["periodPulse"]>["salesLifecycle"]>;
  const both=runCrmEngine<{dec:Lifecycle;jan:Lifecycle;manager:null}>(payload,owner,{model:"overview"},new vm.Script(source+`
    crmShellRun=function(){
      orderRevenue=o=>o.price; orderDebt=o=>Math.max(0,o.price-o.paid); getClient=()=>null;
      const o=(id,props={})=>({id,number:id,price:6000,status:'installation_scheduled',paid:3000,paidAt:'2026-12-16',payments:[],...props});
      const rows=[o('active'),o('partial',{serviceProgress:{electric:{status:'done'}}}),o('closed-debt',{status:'completed',installationDoneAt:'2026-12-22'}),o('closed-paid',{status:'completed',paid:6000,installationDoneAt:'2026-10-20'}),o('cancelled',{status:'cancelled'}),o('confirmed',{depositReceived:true,payments:[{id:'receipt',amount:3000,date:'2026-12-18',note:'Аванс',confirmed:true}]}),o('no-money',{paid:0}),o('future',{paidAt:'2099-12-01'})];
      const a=new Date(2026,11,1),b=new Date(2027,0,1),c=new Date(2027,1,1);
      return JSON.stringify({dec:crmShellSalesLifecycle({role:'owner'},rows.concat(rows[0]),a,b),jan:crmShellSalesLifecycle({role:'owner'},rows,b,c),manager:crmShellSalesLifecycle({role:'manager'},rows,b,c)});
    };`));
  const ids=(g:Lifecycle[keyof Lifecycle])=>g.rows.map(r=>r.id).sort();
  for(const model of [both.dec,both.jan]){
    assert.deepEqual(ids(model.activePaidReview),['active','closed-debt','partial']);
    assert.equal(model.activePaidReview.received,9000);
    for(const g of [model.sold,model.notStarted,model.inProgress,model.completedUnpaid,model.carryoverNotStarted,model.carryoverInProgress,model.carryoverCompletedUnpaid]) assert.ok(!g.rows.some(r=>['active','closed-debt','partial'].includes(r.id)));
  }
  assert.deepEqual(ids(both.dec.sold),['confirmed']);
  assert.equal(both.jan.sold.count,0);
  assert.deepEqual(ids(both.jan.carryoverNotStarted),['confirmed']);
  assert.equal(both.manager,null);
});

test("historical full-payment timeline conflicts with a stale deposit flag after a contract correction", () => {
  type Lifecycle=NonNullable<NonNullable<CrmOverview["periodPulse"]>["salesLifecycle"]>;
  const both=runCrmEngine<{dec:Lifecycle;jan:Lifecycle}>(payload,owner,{model:"overview"},new vm.Script(source+`
    crmShellRun=function(){
      orderRevenue=o=>o.price; orderDebt=o=>Math.max(0,o.price-o.paid);getClient=()=>null;
      const o={id:'historic',number:'historic',price:6000,status:'completed',installationDoneAt:'2026-12-09',paid:4500,depositReceived:true,paidAt:'2026-12-15',payments:[{id:'receipt',amount:4500,date:'2026-12-15',note:'Оплата из старой CRM',confirmed:true}],timeline:[{key:'payment_received',at:'2026-12-15T12:00:00Z',note:'Полная оплата · перенос из старой CRM'}]};
      const valid={...o,id:'verified',number:'verified',payments:[{id:'deposit',amount:2000,date:'2026-11-12',note:'Аванс',confirmed:true},{id:'final',amount:2500,date:'2026-12-15',note:'Остаток',confirmed:true}]};
      const rows=[o,valid];const a=new Date(2026,11,1),b=new Date(2027,0,1),c=new Date(2027,1,1);
      return JSON.stringify({dec:crmShellSalesLifecycle({role:'owner'},rows,a,b),jan:crmShellSalesLifecycle({role:'owner'},rows,b,c)});
    };`));
  for(const model of [both.dec,both.jan]){
    assert.deepEqual(model.activePaidReview.rows.map(r=>r.id),['historic']);
    assert.equal(model.activePaidReview.rows[0].paid,4500);
    assert.match(model.activePaidReview.rows[0].reason,/полная оплата противоречит/);
    assert.deepEqual(model.carryoverCompletedUnpaid.rows.map(r=>r.id),['verified']);
    assert.equal(model.sold.count,0);
  }
  assert.deepEqual(both.dec.depositReview.rows.map(r=>r.id),['historic']);
});

test("single current work roster ignores sale-period selection, counts actual historical electrical work and exact external agreement once", () => {
  const model=runCrmEngine<{nov:NonNullable<NonNullable<CrmOverview["periodPulse"]>["salesLifecycle"]>;dec:NonNullable<NonNullable<CrmOverview["periodPulse"]>["salesLifecycle"]>}>(payload,owner,{model:"overview"},new vm.Script(source+`
    crmShellRun=function(){
      orderRevenue=o=>o.price; orderDebt=o=>Math.max(0,o.price-(o.paid||0)); getClient=()=>null;
      const p=(id,date,amount=3000,extra={})=>({id,amount,date,note:'Аванс',confirmed:true,...extra});
      const o=(id,props={})=>({id,number:id,price:6000,status:'installation_scheduled',paid:3000,payments:[p('pay-'+id,'2026-11-20')],...props});
      const external=o('external',{status:'measurement_scheduled',price:4775.50,paid:2387.88,payments:[p('ex','2026-12-30',2387.88,{kind:'deposit',providerChargeId:'ch_verified',tintwizProposalId:'123456'})],historicalExternalDepositEvidence:{source:'tintwiz',kind:'approved_external_proposal',status:'approved',operationalHold:true,approvedTotal:4775.76,depositAmount:2387.88,providerChargeId:'ch_verified',tintwizProposalId:'123456'}});
      const rows=[o('nov'),o('dec',{payments:[p('dec','2026-12-10')]}),o('actual-electric',{historicalWorkVisits:[{kind:'electric',date:'2026-11-27'}]}),o('measure-only',{historicalWorkVisits:[{kind:'measure',date:'2026-11-27'}]}),o('paid-debt',{status:'completed',installationDoneAt:'2026-12-01'}),o('unverified',{payments:[]}),o('future',{payments:[p('future','2099-01-01')]}),external];
      return JSON.stringify({nov:crmShellSalesLifecycle({role:'owner'},rows.concat(rows[0]),new Date(2026,10,1),new Date(2026,11,1)),dec:crmShellSalesLifecycle({role:'owner'},rows,new Date(2026,11,1),new Date(2027,0,1))});
    };`));
  const ids=(g:typeof model.nov.currentNotStarted)=>g.rows.map(r=>r.id).sort();
  assert.deepEqual(ids(model.nov.currentNotStarted),['dec','external','measure-only','nov']);
  assert.deepEqual(ids(model.nov.currentInProgress),['actual-electric']);
  assert.deepEqual(ids(model.nov.currentCompletedUnpaid),['paid-debt']);
  for(const key of ['currentNotStarted','currentInProgress','currentCompletedUnpaid'] as const) assert.deepEqual(model.nov[key],model.dec[key]);
  assert.equal(model.nov.currentNotStarted.remaining,11387.88);
  const ext=model.nov.currentNotStarted.rows.find(r=>r.id==='external')!;
  assert.equal(ext.price,4775.76); assert.equal(ext.remaining,2387.88); assert.match(ext.reason,/внешний договор/);
  assert.equal(model.dec.sold.rows.find(r=>r.id==='external')?.price,4775.50);
  assert.deepEqual(ids(model.nov.activePaidReview),['unverified']);
  assert.notDeepEqual(ids(model.nov.sold),ids(model.dec.sold));
});

test("owner funnel uses dated payments once per project and actual visits, never a plan alone", () => {
  const data: any = structuredClone(payload);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: owner.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  data.orders = [
    { id: "a", measurementAt: day, historicalWorkVisits: [{id: "hv_" + "a".repeat(30), kind:"measure", date:day}], proposalSentAt:day, payments: [{ amount: 200, date:day }, {amount: 100, date:day}] },
    { id: "b", measurementAt: day, payments: [{amount: 30, date:"2001-01-01"}] },
    { id: "c", measurementAt: day, measurementDoneAt:day, historicalMeasurementDate:day, paid:900, paidAt:day },
    { id: "d", quickEntryDraft:true, measurementDoneAt:day, paid:800, paidAt:day },
  ].map(order => ({status:"new", createdAt:day, ...order}));
  const result = runCrmEngine<CrmOverview["periodPulse"]>(data, owner, {model:"ownerPeriod",period:"day",shift:0}, script);
  assert.deepEqual(result?.conversion, {measured:2, proposed:1, paid:2, paidSum:1200});
});

test("project editor, calendar, sketches and estimate agree on a live visit and typed quantities", () => {
  const sample = new vm.Script(`${source}
    crmShellRun = function () {
      seedDemo(); migrateSchema();
      state.currentUserId = 'u_o1';
      db.settings.inputUnits = 'inches';
      const order = db.orders[0];
      state.plainEditOrderId = order.id;
      Object.assign(order, { status:'measurement_scheduled', quickEntry:false, measurerId:'u_o1',
        measurementAt:'2026-12-29T19:30:00.000Z', historicalWorkVisits:[{id:'hv_' + 'a'.repeat(30), kind:'measure', date:'2026-12-29'}] });
      const window = { id:'w', width:1016, height:1524, qty:10, pricePerSqft:15, measureScope:'solar_film' };
      const door = { id:'d', width:762, height:2540, qty:2, pricePerSqft:15, measureScope:'solar_film', winType:'single_door' };
      order.measurements = {rooms:[{id:'room',name:'Office',windows:[window, door]}]};
      const events = calendarEventsForOrder(order,'measure');
      const panelCount = type => measureDefaultPanels({...window,winType:type}).length;
      projectEnsureDistance = function () {};
      const edit = renderHistoryEntryCard(order);
      const estimate = renderProjectEstimateWorkspace(order);
      const scoped = { ...order, kpDeferredWindowIds: ['d'] };
      const cut = filmCutCreatePiecesForOrder(scoped);
      return JSON.stringify({ acceptedSize:orderActualAreaSqft(scoped), raw:measureAllWindows(scoped).length,
        cut:cut.map(piece => piece.window.id), groups:projectServiceGroups(scoped).flatMap(g => g.windows.map(win => win.id)),
        actual:events.some(e => e.historicalActual), edit, estimate, svg:windowSVG(window),
        panels:['picture','casement_double','double_hung'].map(panelCount), double:windowSVG({...window,winType:'double_hung'}),
        size:orderActualAreaSqft(order), defaultType:measureDefaultWinTypeForScope('solar_film') });
    };`);
  const result = runCrmEngine<any>(null, owner, {model:"overview"}, sample);
  assert.equal(result.actual,true);
  assert.ok(result.edit.includes('29.12.2026 11:30') && result.edit.includes('Замер · факт'));
  assert.ok(result.edit.includes('Все размеры'));
  assert.equal(result.defaultType, 'picture');
  assert.deepEqual(result.panels,[1,2,2]);
  assert.match(result.svg,/40\.0×60\.0/);
  assert.doesNotMatch(result.svg,/sash/);
  assert.match(result.double,/40\.0×30\.0/);
  assert.ok(result.estimate.includes('12 шт.'));
  assert.equal(Math.round(result.size * 100),20833);
  assert.equal(Math.round(result.acceptedSize * 100),16667);
  assert.equal(result.raw, 2);
  assert.deepEqual(result.groups, ['w']);
  assert.deepEqual(result.cut, Array(10).fill('w'));
  assert.equal((result.estimate.match(/data-estimate-pane=/g) || []).length, 6);
});

test("panoramic 33 × 44 has one glass after changing a two-pane type, including the cut and proposal", () => {
  const sample = new vm.Script(`${source}
    crmShellRun = function () {
      seedDemo(); migrateSchema(); state.currentUserId = 'u_o1';
      db.settings.inputUnits = 'inches';
      const order = db.orders[0], room = {id:'r', name:'Facade', windows:[]};
      const w = {id:'w', objectKind:'window', winType:'double_hung', panelCount:2, width:838.2, height:1117.6, qty:1, measureScope:'solar_film'};
      syncWindowPanelsForType(w);
      room.windows.push(w);
      order.measurements = {rooms:[room]};
      save = refreshManagerMeasureModal = invalidateProjectEstimate = function () {};
      const picture = () => ({ count:w.panelCount, sketch:windowSVG(w), quote:premiumWindowDrawingData(w),
        cuts:measurementCutPiecesForWindow(w).map(p => [p.width,p.height]) });
      const set = (type,n) => managerSetExistingWindowType(order.id,room.id,w.id,'window',type,n);
      set('panoramic');
      const one = picture();
      set('panoramic',2);
      const pair = picture();
      const selector = managerSketchSectionsHtml(w);
      render = function () {};
      openManagerWindowTypeModal(order.id,room.id,w.id);
      const layout = state.modal;
      managerLayoutPick('window','picture');
      const untouched = picture();
      managerLayoutClose();
      openManagerWindowTypeModal(order.id,room.id,w.id);
      managerLayoutPick('window','panoramic',2);
      const draft = state._mmLayout;
      const invalid = ['0','34','33','x',''].map(size => managerLayoutSplit(draft.win,[size]));
      draft.win.panels = managerLayoutSplit(draft.win,['12']);
      draft.manual = true;
      managerLayoutClose(true);
      const resized = picture();
      w.panelsAuto = true;
      set('panoramic',1);
      const corrected = picture();
      w.panelsAuto = false;
      w.panels = [{width:310,height:1117.6},{width:528.2,height:1117.6}];
      syncWindowPanelsForType(w);
      set('panoramic',1); // confirm returns false
      return JSON.stringify({one,pair,selector,corrected,layout,untouched,invalid,resized,manual:w.panels});
    };`);
  const {one,pair,selector,corrected,layout,untouched,invalid,resized,manual} = runCrmEngine<any>(null,owner,{model:"overview"},sample);
  for (const row of [one,corrected]) {
    assert.equal(row.count,1);
    assert.match(row.sketch,/33\.0×44\.0/);
    assert.deepEqual(row.cuts,[[838.2,1117.6]]);
    assert.deepEqual(row.quote.panels,[{width_in:33,height_in:44}]);
  }
  assert.match(layout,/Две створки рядом/);
  assert.match(layout,/Применить/);
  assert.deepEqual(untouched.cuts,pair.cuts);
  assert.deepEqual(invalid,[null,null,null,null,null]);
  assert.deepEqual(resized.cuts,[[304.8,1117.6],[533.4,1117.6]]);
  assert.deepEqual(resized.quote.panels,[{width_in:12,height_in:44},{width_in:21,height_in:44}]);
  assert.match(selector,/Цельное стекло/);
  assert.equal(pair.count,2);
  assert.deepEqual(pair.cuts,[[419.1,1117.6],[419.1,1117.6]]);
  assert.deepEqual(manual.map((p:any) => p.width),[310,528.2]);
});

test("crew documents never print the project log and count repeated windows once per unit", () => {
  const sample = new vm.Script(`${source}
    crmShellRun = function () {
      seedDemo(); migrateSchema(); state.currentUserId = 'u_o1';
      const order = db.orders[0];
      order.notes = 'Private lead log $1,432.67 advance $716.34';
      order.siteInfo = {parkingInstructions:'Parking B'};
      order.photos = [
        ...Array.from({length:13},(_,i)=>({category:'measurement',url:'/api/v1/files/view?key=crm%2F'+i+'.jpg', dataUrl:'/api/v1/legacy-crm/thumb/'+'a'.repeat(43)})),
        {category:'after',url:'/api/v1/files/view?key=crm%2Fafter.jpg'},
        {category:'measurement',kind:'document',url:'/api/v1/files/view?key=crm%2Fcontract.pdf'},
        {category:'measurement',kind:'video',url:'/api/v1/files/view?key=crm%2Fclip.mp4'},
        {category:'measurement',url:'javascript:alert(123)'}
      ];
      order.measurements = {rooms:[{id:'r',name:'Facade',windows:[1,1,1,2].map((qty,i) =>
        ({id:'w'+i,name:'Window '+i,qty,width:838.2,height:1117.6,winType:'panoramic',measureScope:'solar_film'}))}]};
      const note = projectLineNote({kind:'windows',windows:order.measurements.rooms[0].windows,direction:'solar_film'});
      return JSON.stringify({note, docs:[renderWorkOrderHtml(order),workOrderDocumentHtml(order),renderTechnicalSheetHtml(order),renderTechnicalSheetHtml(order,true)]});
    };`);
  const {note,docs} = runCrmEngine<any>(null,owner,{model:"overview"},sample);
  assert.match(note,/5 окон/);
  for (const doc of docs) {
    assert.doesNotMatch(doc,/Private lead log|1,432\.67|716\.34|Особенности объекта/);
    assert.match(doc,/Window 3/);
  }
  for (const doc of docs.slice(0,2)) {
    assert.match(doc,/Parking B/);
    assert.match(doc,/Фото с замера · 13/);
    assert.equal(doc.match(/data-backup=/g)?.length,13);
    assert.match(doc,/thumb\/a{43}/);
    assert.doesNotMatch(doc,/after\.jpg|contract\.pdf|clip\.mp4|javascript:alert\(123\)/);
    assert.match(doc,/Итого: 5 окон/);
  }
});
