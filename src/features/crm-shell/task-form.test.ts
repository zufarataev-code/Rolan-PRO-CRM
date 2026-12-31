import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { defaultTaskColor, planOfficeTask, searchTaskProjects, TASK_KIND_COLOR, taskDueAt, taskFormDue } from "./task-form";

const actor = { id: "u_o1", role: "owner" };
const manager = { id: "u_m1", role: "manager" };
const payload = {
  users: [
    { id: "u_o1", name: "Owner", role: "owner", active: true },
    { id: "u_m1", name: "Manager", role: "manager", active: true },
    { id: "u_m2", name: "Other", role: "manager", active: true },
  ],
  orders: [
    { id: "o-film", number: "R-1", clientId: "c1", address: "1 Film St", serviceType: "solar_film", serviceTypes: ["solar_film"] },
    { id: "o-elec", number: "R-2", clientId: "c1", address: "2 Wire St", extraServices: [{ offeringName: "Электромонтаж блока" }] },
  ],
  settings: { calendarColors: { film: "#119944", electric: "#2288cc" } },
  tasks: [],
};

test("a task outside a project keeps the task colour and no project link", () => {
  assert.equal(defaultTaskColor(null), TASK_KIND_COLOR);
  const planned = planOfficeTask(payload, {
    title: "Купить скотч",
    date: "2026-12-29",
    time: "",
    outsideProject: true,
    responsibleId: "",
  }, actor, { now: new Date("2026-12-29T18:00:00.000Z"), id: "t_out" });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  assert.equal(planned.task.orderId, null);
  assert.equal(planned.task.clientId, null);
  assert.equal(planned.task.color, TASK_KIND_COLOR);
  assert.equal(planned.task.responsibleId, "u_o1");
  assert.equal(planned.task.dueAt, "2026-12-29T00:00:00");
});

test("a task linked to a project takes that project's service colour by default", () => {
  assert.equal(defaultTaskColor(payload.orders[0], payload.settings.calendarColors), "#119944");
  assert.equal(defaultTaskColor(payload.orders[1], payload.settings.calendarColors), "#2288cc");
  const planned = planOfficeTask(payload, {
    title: "Позвонить по замеру",
    date: "2026-12-30",
    time: "11:30",
    projectId: "o-film",
  }, manager, { id: "t_in" });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  assert.equal(planned.task.orderId, "o-film");
  assert.equal(planned.task.clientId, "c1");
  assert.equal(planned.task.color, "#119944");
  assert.equal(planned.task.responsibleId, "u_m1", "the creator is the default responsible person");
  assert.equal(planned.task.dueAt, "2026-12-30T11:30:00");
});

test("the user can pick another colour from the calendar palette", () => {
  const planned = planOfficeTask(payload, {
    title: "Другой цвет",
    date: "2026-12-29",
    projectId: "o-film",
    color: "#ef4444",
    responsibleId: "u_m2",
  }, manager);
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  assert.equal(planned.task.color, "#ef4444");
  assert.equal(planned.task.responsibleId, "u_m2", "a manager can assign the task to anyone on the team");
});

test("project search finds a project by number or client, and an empty query lists open projects", () => {
  const clients = [{ id: "c1", name: "Анна Тестова" }];
  assert.equal(searchTaskProjects(payload.orders, clients, "R-2")[0]?.id, "o-elec");
  assert.equal(searchTaskProjects(payload.orders, clients, "анна")[0]?.client, "Анна Тестова");
  assert.equal(searchTaskProjects(payload.orders, clients, "").length, 2);
});

test("a due day without an hour is stored as midnight, which the calendar reads as a day with no time", () => {
  assert.equal(taskDueAt("2026-12-29", ""), "2026-12-29T00:00:00");
  assert.equal(taskDueAt("2026-12-29", "09:15"), "2026-12-29T09:15:00");
  assert.equal(taskDueAt("bad", "09:15"), null);
});

test("a zoned deadline opens on the Los Angeles day and hour the calendar shows", () => {
  assert.deepEqual(taskFormDue("2026-12-29T01:30:00.000Z"), { date: "2026-12-28", time: "17:30" });
  assert.deepEqual(taskFormDue("2026-12-29T11:30"), { date: "2026-12-29", time: "11:30" });
  assert.deepEqual(taskFormDue("2026-12-29T00:00:00"), { date: "2026-12-29", time: "" });
});

test("editing a task keeps every team member and adds a new responsible person", () => {
  const existing = {
    id: "t_team",
    title: "Старое",
    dueAt: "2026-12-29T11:00:00",
    teamIds: ["u_m1", "u_m2"],
    responsibleId: "u_m1",
    clientId: null,
    orderId: null,
    notes: "",
    color: TASK_KIND_COLOR,
    status: "open",
    createdAt: "2026-12-28T18:00:00.000Z",
    createdBy: "u_o1",
    doneAt: null,
  };
  const renamed = planOfficeTask(payload, {
    title: "Новое название",
    date: "2026-12-29",
    time: "11:00",
    outsideProject: true,
    responsibleId: "u_m1",
  }, actor, { existing });
  assert.equal(renamed.ok, true);
  if (!renamed.ok) return;
  assert.deepEqual(renamed.task.teamIds, ["u_m1", "u_m2"]);
  assert.equal(renamed.task.responsibleId, "u_m1");

  const reassigned = planOfficeTask(payload, {
    title: "Новое название",
    date: "2026-12-29",
    time: "11:00",
    outsideProject: true,
    responsibleId: "u_o1",
  }, actor, { existing });
  assert.equal(reassigned.ok, true);
  if (!reassigned.ok) return;
  assert.deepEqual(reassigned.task.teamIds, ["u_m1", "u_m2", "u_o1"]);
  assert.equal(reassigned.task.responsibleId, "u_o1");
});

test("a task with no date stays undated, which the Tasks page still allows", () => {
  const planned = planOfficeTask(payload, {
    title: "Без срока",
    date: "",
    time: "",
    outsideProject: true,
    responsibleId: "u_o1",
  }, actor, { id: "t_nodate" });
  assert.equal(planned.ok, true);
  if (!planned.ok) return;
  assert.equal(planned.task.dueAt, null);

  const tasksPage = readFileSync("app/crm/tasks/page.tsx", "utf8");
  const dialog = readFileSync("src/features/crm-shell/task-form-dialog.tsx", "utf8");
  const calendar = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(tasksPage, /dateOptional/);
  const server = readFileSync("src/features/crm-shell/task-form-server.ts", "utf8");
  const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  assert.match(calendar, /\n        calendar\n/);
  assert.match(dialog, /from: "calendar"/);
  assert.match(server, /planned\.task\.source = "calendar"/);
  assert.match(models, /String\(task\.source \|\| ''\) !== 'calendar'/);
  assert.match(dialog, /required=\{!dateOptional\}/);
  assert.doesNotMatch(calendar, /dateOptional/);
});

test("an empty time stays empty and is stored as a day with no hour", () => {
  assert.equal(taskDueAt("2026-12-29", ""), "2026-12-29T00:00:00");
  assert.notEqual(taskDueAt("2026-12-29", ""), "2026-12-29T09:00:00");
  assert.deepEqual(taskFormDue("2026-12-29T00:00:00"), { date: "2026-12-29", time: "" });

  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const addTask = legacy.slice(legacy.indexOf("function addTask()"), legacy.indexOf("function filterTaskProjects()"));
  assert.match(addTask, /const time = document\.getElementById\('nt-time'\)\.value;/);
  assert.doesNotMatch(addTask, /09:00/);
  assert.match(addTask, /time \|\| '00:00'/);
});
