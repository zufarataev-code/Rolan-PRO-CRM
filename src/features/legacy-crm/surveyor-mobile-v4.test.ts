import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

// Owner, 2026-12-28: «у меня должны быть мои замеры, и просто я, открывая этот замер, проваливаюсь в проект,
// и там уже у меня вот эти функции появляются».
const fnOf = (name: string) => {
  const from = legacy.indexOf(`function ${name}(`);
  assert.ok(from >= 0, name);
  return legacy.slice(from, legacy.indexOf("\n}\n", from) + 2);
};

test("«Сегодня» of the measurer is the list of his measures: a tap opens the project, and the card keeps a clean action row", () => {
  const dashboard = fnOf("renderMeasurerDashboard");
  assert.match(dashboard, /const mine = measurerVisibleOrders\(currentUser\(\)\.id\);/);
  assert.match(dashboard, /const todayKey = fieldDayKey\(\);/, "the day of Los Angeles");
  assert.match(dashboard, /Ближайшие замеры/);
  assert.match(dashboard, /Сдано за месяц/);
  assert.match(dashboard, /buildMeasurerRouteBar/);
  const list = fnOf("renderMeasurerList");
  assert.match(list, /data-measure-open/);
  assert.match(list, /openOrder\('\$\{o\.id\}'\)/);
  assert.match(list, /sq ft/);
  assert.match(list, /field-task-status/);
  assert.match(list, /field-task-time/);
  assert.match(list, /fieldVisitTitle/);
  assert.match(list, /field-task-actions/);
  assert.match(fnOf("fieldVisitTitle"), /companyName/);
  assert.match(fnOf("buildMeasurerRouteBar"), /fieldVisitTitle/);
  assert.doesNotMatch(fnOf("buildMeasurerRouteBar"), /\|\| o\.number/);
  assert.ok(!legacy.includes("function renderMeasurerTasks("), "one list, not two");
});

test("inside the project the measurer takes the job, goes on site and measures", () => {
  // Owner, 2026-12-17: «Принять замер» only takes the job; the measure window opens on site.
  assert.match(legacy, /acceptMeasurementTask\('\$\{o\.id\}'\)/);
  assert.doesNotMatch(legacy, /acceptMeasurementTask\('\$\{o\.id\}', true\)/);
  assert.match(legacy, /title: measureAllWindows\(o\)\.length \? 'Продолжить замер' : 'Начать замер'/);
  assert.match(legacy, /function measureStudioFinish\(orderId, backdateDay\)/);
});

test("field calendar offers a phone schedule and map without a second data source", () => {
  const calendar = legacy.slice(
    legacy.indexOf("function renderCalendar()"),
    legacy.indexOf("// ============================================================================\n// PAYROLL"),
  );

  assert.match(calendar, /fieldMobileCalendar/);
  assert.match(calendar, /field-calendar-toggle/);
  assert.match(calendar, /Расписание/);
  assert.match(calendar, /Карта и маршрут/);
  assert.match(calendar, /renderDispatchDay\(anchor\)/);
  assert.match(calendar, /renderDispatchWeek\(anchor\)/);
  assert.doesNotMatch(calendar, /fetch\(/);
});

test("personal tasks remain the canonical shared task module", () => {
  const taskView = legacy.slice(
    legacy.indexOf("function renderTasksView()"),
    legacy.indexOf("function addTask()"),
  );

  assert.match(taskView, /field-task-center/);
  assert.match(taskView, /Мои задачи/);
  assert.match(taskView, /toggleTaskDone/);
  assert.match(taskView, /field-task-compose/);
});
