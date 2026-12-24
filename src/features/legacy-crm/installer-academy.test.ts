import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync("private/legacy/installer-academy.js", "utf8");

test("the installer academy is an installation course, not the office sales academy", () => {
  assert.match(source, /Приезд на объект/);
  assert.match(source, /Что взять/);
  assert.match(source, /Старший монтажник связывается с клиентом/);
  assert.match(source, /Мойка и подготовка стекла/);
  assert.match(source, /Замер и раскрой/);
  assert.match(source, /Защитная плёнка/);
  assert.match(source, /Солнцезащитная плёнка/);
  assert.match(source, /Smart-плёнка/);
  assert.match(source, /Финиш/);
  assert.match(source, /Сдача объекта/);
  assert.match(source, /Уберите за собой мусор/);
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
    assert.ok(academyModule.steps.length >= 3 || academyModule.id === 'prep');
    if (academyModule.id === 'prep') assert.equal(academyModule.steps[0].id, 'prep-0');
    assert.ok(academyModule.checklist.length >= 3);
    assert.equal(academyModule.quiz.length, 3);
    assert.ok(academyModule.steps.every((step: { illustration?: string }) => step.illustration));
  }
  const prep = modules.find((item: { id: string }) => item.id === 'prep').steps;
  assert.equal(prep[1].image, '/academy/installer/meet-client-door.webp');
  assert.equal(prep[2].image, '/academy/installer/walk-inspect-with-client.webp');
  assert.equal(prep[3].image, '/academy/installer/cover-floor-and-furniture.webp');
  const handover = modules.find((item: { id: string }) => item.id === 'handover').steps;
  assert.equal(handover[0].image, '/academy/installer/final-cleanup-and-handover.webp');
  assert.equal(handover[1].image, undefined);
  const manifest = JSON.parse(readFileSync('public/academy/installer/manifest.json', 'utf8'));
  assert.equal(manifest.slugs['meet-client-door'], '/academy/installer/meet-client-door.webp');
  assert.match(source, /installerAcademyManifestImage/);
  assert.match(source, /manifest\.slugs/);
  assert.match(source, /Ответьте на все вопросы/);
  assert.match(source, /done: score === quiz\.length/);
  assert.match(source, /Верный ответ/);
  assert.match(source, /\+ Фото/);
  assert.match(source, /\+ Видео/);
  assert.match(source, /Заменить/);
  assert.match(source, /Для продвинутых/);
  assert.match(source, /installer-course-thumb/);
  assert.match(source, /installer-course-head/);
  assert.match(source, /\.installer-course-editor \.installer-course-head \{[^}]*background: #0d3a32 !important/);
  assert.match(readFileSync("src/features/legacy-crm/ink.ts", "utf8"), /\.installer-course-head/);
});
