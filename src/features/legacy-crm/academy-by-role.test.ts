import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { ACADEMY_READABLE_CSS } from "./academy-readable";

// Owner, 2026-12-25: «академия у монтажников только про монтаж», каждой роли свой раздел.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const from = html.indexOf("const ACADEMY_TABS = [");
const start = Math.min(...["const ACADEMY_TABS = [", "const ACADEMY_DIRECTIONS = [", "const ACADEMY_ROLES = ["].map((mark) => html.indexOf(mark)));
const openProcess = html.indexOf("function academyOpenProcess(");
const code = html.slice(start, html.indexOf("\n}", openProcess) + 2).replace(/^const /gm, "var ");

function academy(role: string, state: Record<string, unknown> = {}) {
  const user: any = { id: "u1", role };
  const db: any = { users: [user], settings: {} };
  const ctx: any = vm.createContext({
    db, console, URL, Date,
    state: { academyTab: "map", academyDirection: "all", academyRole: "all", academyStage: "all", academySearch: "", modal: null, ...state },
    currentUser: () => user, T: (key: string) => `[${key}]`, render: () => {}, save: () => {}, toast: () => {}, rpDirPhoto: () => "", rpDir: (id: string) => ({ id, name: id, color: "#0b6b4e", icon: "" }),
    document: { querySelector: () => null, getElementById: () => ({ value: "https://youtu.be/abc" }) },
  });
  vm.runInContext(code, ctx);
  return { ctx, user, db };
}
const text = (value: string) => value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
const ALL_TABS = ["map", "directions", "funnel", "measure", "install", "warehouse", "training", "knowledge"];

test("the block of the Academy is found whole", () => {
  assert.ok(from > 0 && start > 0 && openProcess > start);
});

test("the installer opens on the work itself and finds only installation, whatever tab is asked for", () => {
  for (const tab of ALL_TABS) {
    const { ctx } = academy("installer", { academyTab: tab, academyRole: "manager" });
    const page = ctx.renderAcademy();
    const words = text(page);
    assert.doesNotMatch(words, /продаж|лид[аыу]?\b|маржа|налог|P&L|воронк|бонус|зарплат|CAC|Маркетинг|Владелец/i, tab);
    // The project manager is named where the installer has to write to them; the manager's role is not.
    assert.doesNotMatch(words, /Менеджер(?![а-яё])/, tab);
    assert.doesNotMatch(page, /academySetRole|\+ Видео/, tab);
  }
  const { ctx } = academy("installer");
  const page = ctx.renderAcademy();
  assert.match(page, /data-academy="installer"/);
  assert.match(page, /data-academy-install/);
  const words = text(page);
  assert.ok(words.indexOf("На объекте") > 0 && words.indexOf("На объекте") < words.indexOf("Перед выездом"));
  assert.match(words, /термошок/);
  assert.deepEqual([...ctx.academyTabs()].map((tab: string[]) => tab[0]), ["install", "training"]);
});

test("a direct call for another role's tab, step, lesson or exam does nothing", () => {
  const { ctx, user } = academy("installer");
  ctx.academySetTab("map");
  assert.equal(ctx.state.academyTab, "install");
  ctx.academySetRole("owner");
  assert.equal(ctx.state.academyRole, "all");
  assert.equal(text(ctx.academyRenderContent("funnel", "all", "all", "")).includes("термошок"), true);
  ctx.academyOpenProcess(ctx.ACADEMY_PROCESSES[0].id);
  ctx.academyOpenVideoLesson(ctx.ACADEMY_LESSONS.find((l: any) => l.role === "manager").id);
  ctx.academyOpenStageExam("stage1");
  ctx.academySubmitStageExam("stage1");
  assert.equal(ctx.state.modal, null);
  ctx.academyToggleLesson(ctx.ACADEMY_LESSONS.find((l: any) => l.role === "manager").id);
  assert.equal(user.academyRecord, undefined);
  ctx.academySaveVideoLink(ctx.ACADEMY_LESSONS.find((l: any) => l.role === "installer").id);
  assert.deepEqual({ ...(ctx.db.settings.academyVideoLinks || {}) }, {});
});

test("search stays inside the role's own section", () => {
  for (const [role, query] of [["installer", "Рекламация"], ["installer", "CAC"], ["measurer", "CAC"], ["installer", "лид"]] as const) {
    for (const tab of ALL_TABS) {
      const { ctx } = academy(role, { academyTab: tab, academySearch: query });
      assert.doesNotMatch(text(ctx.academyRenderContent(tab, "all", "all", query)), /CAC|квалификац|стоимость лида/i, `${role} ${tab} ${query}`);
    }
  }
  const { ctx } = academy("installer", { academySearch: "нет такого слова" });
  assert.match(ctx.renderAcademy(), /\[empty\]/);
  const found = text(academy("installer", { academySearch: "термошок" }).ctx.renderAcademy());
  assert.match(found, /термошок/);
  assert.doesNotMatch(found, /Перед выездом/);
});

test("lessons, progress and exam are the person's own and are kept on the card", () => {
  const { ctx, user, db } = academy("installer", { academyTab: "training" });
  const lessons = ctx.academyLessons();
  assert.equal(lessons.length, 5);
  assert.ok(lessons.every((l: any) => l.role === "installer"));
  assert.match(text(ctx.renderAcademy()), /0\/5/);
  ctx.academyToggleLesson(lessons[0].id);
  assert.equal(user.academyRecord.lessons[lessons[0].id], true);
  assert.equal(db.settings.academyProgress, undefined);
  assert.match(text(ctx.renderAcademy()), /1\/5/);
  const exam = ctx.academyExam("stage2");
  assert.equal(exam.questions.length, 3);
  assert.doesNotMatch(JSON.stringify(exam), /зарплат|лид/i);
  ctx.academySubmitStageExam("stage2");
  assert.equal(user.academyRecord.exams.stage2.passed, false);
  assert.equal(user.academyRecord.exams.stage2.total, 3);
  assert.equal(user.academyRecord.exams.stage2.details, undefined);
  assert.equal(user.academyRecord.lessons[lessons[0].id], true);
  assert.equal(db.settings.academyExamResults, undefined);
});

// Owner, 2026-12-28: «одела бахилы… пройтись по всему объекту… накрыть плёнкой… просим разрешения… просить отзыв».
test("the lesson about the client's home is passed by its short test only", () => {
  const id = "installer-client-home";
  const { ctx, user } = academy("installer", { academyTab: "training" });
  const lesson = ctx.academyLessons().find((l: any) => l.id === id);
  const words = lesson.checklist.join(" ");
  for (const rule of [/бахилы/, /Пройти с хозяином/, /Хозяина нет: снять все сколы/, /менеджеру проекта, чтобы он сообщил хозяину/, /Накрыть плёнкой пол и мебель/, /только с разрешения хозяина/, /подписывает акт/, /ссылка на акт/, /Поблагодарить клиента и попросить отзыв/]) assert.match(words, rule);
  // Finished work is paid with or without the client's signature: the lesson promises and threatens nothing.
  assert.doesNotMatch(JSON.stringify(lesson), /зарплат|оплат|заплат|бонус|\d\s*%/i);
  for (const question of lesson.test) {
    assert.equal(question.options.length, 3);
    assert.ok(question.options[question.correct] && question.explain);
  }
  assert.ok(new Set(lesson.test.map((q: any) => q.correct)).size === 3);

  const answer = (right: boolean) => { ctx.document.querySelector = (selector: string) => { const at = Number((selector.match(/academy-exam-(\d+)/) || [])[1]); const { correct } = lesson.test[at]; return { value: String(right ? correct : (correct + 1) % 3) }; }; };
  ctx.academyToggleLesson(id);
  assert.match(text(ctx.state.modal), /Короткий тест/);
  assert.equal(user.academyRecord, undefined);
  answer(false);
  ctx.academySubmitStageExam(id);
  assert.equal(user.academyRecord.exams[id].passed, false);
  assert.equal(user.academyRecord.lessons[id], undefined);
  assert.match(text(ctx.state.modal), /Нужно повторить урок.*Открыть урок/);
  answer(true);
  ctx.academySubmitStageExam(id);
  assert.deepEqual([user.academyRecord.exams[id].correct, user.academyRecord.exams[id].total, user.academyRecord.exams[id].passed], [6, 6, true]);
  assert.equal(user.academyRecord.lessons[id], true);
  assert.equal(user.academyRecord.exams.stage2, undefined);
  assert.match(text(ctx.state.modal), /Урок пройден/);
  assert.match(text(ctx.renderAcademy()), /1\/5/);

  const other = academy("measurer");
  other.ctx.academyOpenStageExam(id);
  other.ctx.academySubmitStageExam(id);
  assert.equal(other.ctx.state.modal, null);
  assert.equal(other.user.academyRecord, undefined);
});

test("measurer and manager open their own section, an unknown role gets the installer's", () => {
  const measurer = academy("measurer").ctx;
  assert.equal(measurer.academyTab(), "measure");
  assert.ok(measurer.academyLessons().every((l: any) => l.role === "measurer"));
  assert.doesNotMatch(text(measurer.renderAcademy()), /P&L|налог|маржа/i);
  const manager = academy("manager").ctx;
  assert.equal(manager.academyTab(), "funnel");
  assert.deepEqual([...manager.academyTabs()].map((tab: string[]) => tab[0]), ["funnel", "directions", "training", "knowledge"]);
  assert.ok(manager.academyLessons().every((l: any) => l.role === "manager"));
  assert.equal(manager.academyExam("stage1").questions.length, 5);
  assert.equal(academy("helper").ctx.academyTab(), "install");
});

test("the owner sees everything as before", () => {
  const { ctx, db, user } = academy("owner");
  assert.equal(ctx.academyTab(), "map");
  assert.equal(ctx.academyTabs().length, ALL_TABS.length);
  const page = ctx.renderAcademy();
  assert.match(text(page), /Академия, процессы и база знаний/);
  assert.match(page, /academySetRole\('owner'\)/);
  assert.equal(ctx.academyLessons().length, ctx.ACADEMY_LESSONS.length);
  ctx.academyToggleLesson(ctx.ACADEMY_LESSONS[0].id);
  assert.equal(db.settings.academyProgress[ctx.ACADEMY_LESSONS[0].id], true);
  assert.equal(user.academyRecord, undefined);
  for (const tab of ALL_TABS) assert.ok(ctx.academyRenderContent(tab, "all", "all", "").length > 200, tab);
});

// Owner, 2026-12-26: «на светлой теме не должно быть тёмных экранов».
test("dark ground of the Academy belongs to the dark theme only", () => {
  for (const [, selector, body] of ACADEMY_READABLE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!/#(?:0f3d30|145a4c|06231d)/.test(body)) continue;
    assert.match(selector, /\[data-rp-crm-theme="emerald"\]/);
    assert.doesNotMatch(selector, /, :has\(\.app-shell\.role-installer\)/);
  }
  assert.match(ACADEMY_READABLE_CSS, /:not\(\[data-rp-crm-theme="emerald"\]\) \.academy-ui \.ops-hero \{ background: #ffffff/);
});
