import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const block = legacy.slice(
  legacy.indexOf("const navItems ="),
  legacy.indexOf("const compactViewport ="),
);

function navFor(role: string) {
  const labels: Record<string, string> = {
    orders: "Проекты", calendar: "Календарь", clients: "Клиенты", reports: "Отчёты",
    team: "Команда", referralProgram: "Реферальная программа", reviews: "Отзывы",
    settings: "Настройки", dashboard: "Главная", myTasks: "Мои задачи",
  };
  const context = { role, T: (key: string) => labels[key] ?? key, out: {} as Record<string, unknown> };
  vm.runInNewContext(`${block}\nout.navItems = navItems; out.mobileNavItems = mobileNavItems;`, context);
  // Copy out of the vm realm so deepEqual compares plain arrays.
  return JSON.parse(JSON.stringify(context.out)) as { navItems: string[][]; mobileNavItems: string[][] };
}

for (const role of ["owner", "manager", "measurer", "installer"]) {
  test(`${role}: every phone dock section has the same name as in the sidebar`, () => {
    const { navItems, mobileNavItems } = navFor(role);
    assert.ok(mobileNavItems.length >= 3);
    for (const [key, label] of mobileNavItems) {
      const side = navItems.find(([navKey]) => navKey === key);
      assert.ok(side, `${key} is in the ${role} sidebar`);
      assert.equal(label, side[1]);
    }
  });
}

test("owner and manager see Пульс бизнеса and Проекты, not Обзор and Продажи", () => {
  for (const role of ["owner", "manager"]) {
    const labels = navFor(role).mobileNavItems.map(([, label]) => label);
    assert.deepEqual(labels, ["Пульс бизнеса", "Проекты", "Задачи"]);
  }
});

test("field roles keep their short dock names in the sidebar too", () => {
  assert.deepEqual(navFor("measurer").mobileNavItems.map(([, label]) => label), ["Сегодня", "Календарь", "Статистика", "Зарплата", "Мои задачи"]);
  assert.deepEqual(navFor("installer").mobileNavItems.map(([, label]) => label), ["Сегодня", "Работы", "Рабочий день", "Календарь"]);
  assert.match(legacy, /case 'installations': return 'Работы';/);
});

test("the back button inside a project names the same section as the menu", () => {
  assert.ok(legacy.includes("← ${isInstaller ? 'Работы' : u?.role === 'measurer' ? 'Замеры' : T('orders')}</button>"));
  assert.ok(!legacy.includes("← ${isInstaller ? 'Мои задачи'"));
});

test("buttons that open Работы or Замеры use those names, not Мои задачи", () => {
  const installer = legacy.slice(
    legacy.indexOf("function renderInstallerTechnicalWorkspace("),
    legacy.indexOf("function", legacy.indexOf("function renderInstallerTechnicalWorkspace(") + 10),
  );
  assert.match(installer, /state\.view='installations'; location\.hash=''; render\(\);">← Работы<\/button>/);
  assert.doesNotMatch(legacy, /state\.view='installations'[^>]*>← Мои задачи/);
  assert.doesNotMatch(legacy, /state\.view='measurements'[^"]*"[^>]*>📐 Мои задачи/);
});
