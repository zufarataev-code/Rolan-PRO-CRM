import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync("private/legacy/installer-academy.js", "utf8");

test("the installer academy is an installation course, not the office sales academy", () => {
  assert.match(source, /Подготовка к выезду/);
  assert.match(source, /Мойка и подготовка стекла/);
  assert.match(source, /Замер и раскрой/);
  assert.match(source, /Защитная плёнка/);
  assert.match(source, /Солнцезащитная плёнка/);
  assert.match(source, /Smart-плёнка/);
  assert.match(source, /Финиш/);
  assert.match(source, /Фото «после» и сдача/);
  assert.match(source, /Частые ошибки и безопасность/);
  assert.match(source, /TODO для владельца/);
  assert.doesNotMatch(source, /Главное правило управления/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /currentUser\(\)\?\.role === 'installer'/);
  assert.match(html, /installer-academy/);
  assert.match(readFileSync("src/features/legacy-crm/installer-cabinet.ts", "utf8"), /\.ops-card/);
});

test("installer academy defaults include a checklist and three quiz questions in every module", () => {
  const context = vm.createContext({});
  vm.runInContext(source + "\nthis.defaults = installerAcademyDefaults();", context);
  const modules = context.defaults.modules;
  assert.equal(modules.length, 9);
  for (const academyModule of modules) {
    assert.ok(academyModule.steps.length >= 3);
    assert.ok(academyModule.checklist.length >= 3);
    assert.equal(academyModule.quiz.length, 3);
    assert.ok(academyModule.steps.every((step: { illustration?: string }) => step.illustration));
  }
});
