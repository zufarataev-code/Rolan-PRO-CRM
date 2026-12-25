import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("surveyor mobile dock exposes today, calendar, statistics, pay and personal tasks", () => {
  const mobileNav = legacy.slice(
    legacy.indexOf("const mobileNavShortcuts ="),
    legacy.indexOf("const compactViewport ="),
  );
  const sidebar = legacy.slice(legacy.indexOf("const navItems ="), legacy.indexOf("const mobileNavShortcuts ="));

  // The dock lists the sections; their names come from the sidebar (nav-names.test.ts).
  // Owner, 2026-12-19/20: «Календарь, Статистика, Зарплата, Задачи»; «Замеры» stay in the sidebar and on «Сегодня».
  assert.match(mobileNav, /role === 'measurer'\) \? \[\s*\['dashboard', '⌂'\], \['calendar', '□'\], \['analytics', '▥'\], \['payroll', '\$'\], \['tasks', '✓'\]/);
  assert.match(
    sidebar,
    /role === 'measurer'[\s\S]*?\['dashboard', 'Сегодня'[\s\S]*?\['measurements', 'Замеры'[\s\S]*?\['tasks', 'Мои задачи'/,
  );
  assert.match(legacy, /onclick="toggleSidebar\(\)" aria-label="Открыть все разделы"/);
  assert.match(legacy, /mobileNavItems\.length < 5 \|\| role === 'measurer'/, "the measurer keeps «Ещё» for every section and logout");
});

test("surveyor today view uses assigned work and resumes the canonical measurement", () => {
  const dashboard = legacy.slice(
    legacy.indexOf("function renderMeasurerDashboard()"),
    legacy.indexOf("function renderMeasurerTasks()"),
  );

  assert.match(dashboard, /field-day-hero/);
  assert.match(dashboard, /const assigned = measurerVisibleOrders\(u\.id\)/);
  // One button: accept, start or continue — the same step as on the card.
  assert.match(dashboard, /const nextAction = nextTask \? measurerOrderPrimaryAction\(nextTask\) : null;/);
  assert.match(dashboard, /onclick="\$\{nextAction\.onclick\}"/);
  assert.match(dashboard, /localDateKey\(o\.measurementAt\) === todayKey/, 'today in local time');
  assert.match(dashboard, /Сдано за месяц/);
  // Owner, 2026-12-17: «Принять замер» only takes the job; the measure window opens on site.
  assert.match(legacy, /acceptMeasurementTask\('\$\{o\.id\}'\)/);
  assert.doesNotMatch(legacy, /acceptMeasurementTask\('\$\{o\.id\}', true\)/);
  assert.match(legacy, /title: measureAllWindows\(o\)\.length \? 'Продолжить замер' : 'Начать замер'/);
  assert.match(dashboard, /selectAppView\('calendar'\)/);
  assert.match(dashboard, /selectAppView\('measurements'\)/);
});

test("surveyor task cards keep the existing operational actions", () => {
  const tasks = legacy.slice(
    legacy.indexOf("function renderMeasurerList(tasks)"),
    legacy.indexOf("// ---------- INSTALLER VIEWS ----------"),
  );

  // Accept / start / continue come from measurerOrderPrimaryAction; «Завершить
  // замер» moved into the measurement, where missing items are shown in place.
  assert.match(tasks, /const action = measurerOrderPrimaryAction\(o\);/);
  assert.match(tasks, /openOrder\('\$\{o\.id\}'\)/);
  assert.match(tasks, /startCall/);
  assert.match(tasks, /openClientConversation/);
  assert.match(tasks, /aria-label="Чат"/);
  assert.match(tasks, /sq ft/);
  assert.doesNotMatch(tasks, /T\('m2'\)/);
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
