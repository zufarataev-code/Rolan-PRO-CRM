import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { contractHash, contractPage, signatureName, unfilledPlaces } from "./contract";
import { COURSE_LESSON_IDS, EXAM_PASS_PERCENT, EXAM_QUESTIONS_PER_LESSON, INSTALLER_COURSE } from "./course";
import { allLessonsRead, gradeAttempt, newAttempt, publicAttempt, readAttempt } from "./exam";
import { onboardingStep } from "./step";

const QUESTIONS = INSTALLER_COURSE.flatMap((lesson) => lesson.questions);
const rightAnswers = (attempt: ReturnType<typeof newAttempt>) =>
  Object.fromEntries(attempt.map((item) => [item.id, item.order.indexOf(QUESTIONS.find((question) => question.id === item.id)!.correct)]));

test("the course is whole: every lesson has steps, a checklist, questions with one right answer, and its picture", () => {
  assert.equal(new Set(COURSE_LESSON_IDS).size, INSTALLER_COURSE.length);
  assert.equal(new Set(QUESTIONS.map((question) => question.id)).size, QUESTIONS.length);
  for (const lesson of INSTALLER_COURSE) {
    assert.ok(lesson.steps.length >= 3 && lesson.checklist.length >= 2, lesson.id);
    assert.ok(lesson.questions.length >= EXAM_QUESTIONS_PER_LESSON, lesson.id);
    if (lesson.image) assert.ok(existsSync(`public${lesson.image.src}`), lesson.image.src);
    for (const question of lesson.questions) {
      assert.ok(question.options[question.correct], question.id);
      assert.equal(new Set(question.options).size, question.options.length, question.id);
    }
  }
});

test("the exam asks about every lesson and never tells the browser the right answer", () => {
  assert.equal(allLessonsRead(COURSE_LESSON_IDS), true);
  assert.equal(allLessonsRead(COURSE_LESSON_IDS.slice(1)), false);
  const attempt = newAttempt();
  assert.equal(attempt.length, INSTALLER_COURSE.length * EXAM_QUESTIONS_PER_LESSON);
  for (const item of publicAttempt(attempt)) assert.deepEqual(Object.keys(item).sort(), ["id", "lesson", "options", "q"]);
  assert.deepEqual(readAttempt(JSON.parse(JSON.stringify(attempt))), attempt);
  assert.equal(readAttempt([{ id: "gone", order: [0, 1] }]), null);
  assert.equal(readAttempt(null), null);
});

test("the pass mark is counted before rounding, and an unanswered question stops the check", () => {
  const attempt = newAttempt();
  const right = rightAnswers(attempt);
  assert.equal(gradeAttempt(attempt, right)?.score, 100);
  assert.equal(gradeAttempt(attempt, { ...right, [attempt[0].id]: undefined }), null);
  assert.equal(gradeAttempt(attempt, { ...right, [attempt[0].id]: 99 }), null);
  const withMistakes = (count: number) =>
    gradeAttempt(attempt, Object.fromEntries(attempt.map((item, index) => [item.id, index < count ? (right[item.id] + 1) % item.order.length : right[item.id]])))!;
  const allowed = Math.floor((attempt.length * (100 - EXAM_PASS_PERCENT)) / 100);
  assert.equal(withMistakes(allowed).passed, true);
  assert.equal(withMistakes(allowed + 1).passed, false);
  assert.equal(withMistakes(allowed + 1).mistakes.length, allowed + 1);
});

test("the steps go course, exam, contract, done; a new contract waits for its own signature", () => {
  const total = COURSE_LESSON_IDS.length;
  const course = (read: number, passedAt: string | null = null) => ({ read: COURSE_LESSON_IDS.slice(0, read), total, passedAt });
  assert.equal(onboardingStep(course(3), []), "course");
  assert.equal(onboardingStep(course(total), [{ signedAt: null }]), "exam");
  assert.equal(onboardingStep(course(0, "x"), []), "contract_wait");
  assert.equal(onboardingStep(course(total, "x"), [{ signedAt: null }, { signedAt: "x" }]), "contract_sign");
  assert.equal(onboardingStep(course(total, "x"), [{ signedAt: "x" }]), "done");
});

test("a contract is signed with a full name, has no blanks, and its copy escapes what was typed", () => {
  assert.equal(signatureName("  Иван   Петров "), "Иван Петров");
  for (const bad of ["Иван", "И. П.", "-- --", "", null]) assert.equal(signatureName(bad), null);
  assert.deepEqual(unfilledPlaces("Дата [дата], ставка ____"), ["[дата]", "____"]);
  assert.notEqual(contractHash("a", "bc"), contractHash("ab", "c"));
  const page = contractPage({ title: "<b>T</b>", body: "<script>x</script>", bodyHash: "h", companySigner: "A <i>", offeredAt: new Date(0), signedName: null, signedAt: null });
  assert.doesNotMatch(page, /<script>|<b>T|<i>/);
  assert.match(page, /ещё не подписано/);
});

test("every write asks for the person themself, and contracts of the team are the owner's", () => {
  const route = (file: string) => readFileSync(`app/api/v1/installer-onboarding/${file}`, "utf8");
  for (const file of ["route.ts", "contract/route.ts", "team/route.ts"]) {
    const source = route(file);
    assert.equal(source.match(/export async function (GET|POST)/g)?.length, source.match(/await onboardingSession\(request/g)?.length, file);
  }
  assert.doesNotMatch(route("team/route.ts"), /ROLE_CODES\.(?!OWNER)/);
  assert.match(readFileSync("src/features/installer-onboarding/http.ts", "utf8"), /writes && \(auth\.session\.preview \|\| \("viaApiKey" in auth\.session && auth\.session\.viaApiKey\)\)/);
});

// ---------- The screens ----------

const page = readFileSync("private/legacy/installer-onboarding.js", "utf8");
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function screens(role: string, answer: unknown, view = "dashboard") {
  const calls: { url: string; body: any }[] = [];
  const store = new Map<string, string>();
  const ctx: any = vm.createContext({
    console, setTimeout,
    state: { view, modal: null },
    location: { protocol: "https:" },
    sessionStorage: { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) },
    document: { querySelector: () => null, getElementById: () => null },
    currentUser: () => ({ role }),
    academyEsc: (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`),
    fmtDateTime: (value: string) => value,
    render: () => {}, alert: () => {}, confirm: () => true, closeModal: () => { ctx.state.modal = null; },
    selectAppView: (key: string) => { ctx.state.view = key; },
    fetch: async (url: string, init: any) => {
      calls.push({ url, body: init.body ? JSON.parse(init.body) : null });
      return { ok: true, json: async () => ({ data: typeof answer === "function" ? answer(calls.at(-1)) : answer }) };
    },
  });
  vm.runInContext(page, ctx);
  return { ctx, calls };
}
const lessons = INSTALLER_COURSE.map(({ questions: _questions, ...lesson }) => lesson);
const data = (step: string, extra: object = {}) => ({
  step, preview: false, passPercent: 80, lessons, exam: null, contracts: [], waiting: null,
  course: { read: [], total: lessons.length, attempts: 0, score: null, passedAt: null },
  ...extra,
});

test("the first screen opens the course once, marks what is not done, and leaves another screen alone", async () => {
  const { ctx } = screens("installer", data("course"));
  assert.equal(ctx.installerOnboardingMarksHtml(), "");
  await settle();
  assert.equal(ctx.state.view, "installerCourse");
  assert.match(ctx.installerOnboardingMarksHtml(), /курс не пройден[\s\S]*договор не подписан/);
  assert.match(ctx.renderInstallerCourse(), /Начать курс/);
  assert.match(ctx.renderInstallerCourse(), /К моим объектам/);
  // They went back to the jobs: it does not pull them away again.
  ctx.state.view = "dashboard";
  await ctx.onboardingLoad();
  assert.equal(ctx.state.view, "dashboard");

  const other = screens("installer", data("course"), "academy");
  other.ctx.installerOnboardingAcademyHtml();
  await settle();
  assert.equal(other.ctx.state.view, "academy");

  const looking = screens("installer", { ...data("course"), preview: true });
  looking.ctx.installerOnboardingMarksHtml();
  await settle();
  assert.equal(looking.ctx.state.view, "dashboard");
});

test("nobody but the installer asks for the course, and a finished one shows no marks", async () => {
  for (const role of ["owner", "manager", "measurer"]) {
    const { ctx, calls } = screens(role, null);
    assert.equal(ctx.installerOnboardingMarksHtml() + ctx.installerOnboardingRowHtml() + ctx.installerOnboardingAcademyHtml(), "");
    await settle();
    assert.equal(calls.length, 0, role);
  }
  const { ctx } = screens("installer", data("done", { contracts: [{ id: "c1", title: "Договор", signedAt: "2026-12-25" }] }));
  ctx.installerOnboardingMarksHtml();
  await settle();
  assert.equal(ctx.installerOnboardingMarksHtml(), "");
  assert.match(ctx.installerOnboardingContractsHtml(), /contract\?id=c1/);
});

test("every lesson and the exam draw, and typed answers survive a redraw", async () => {
  const exam = publicAttempt(newAttempt());
  const { ctx } = screens("installer", data("exam", { exam }));
  ctx.onboardingWant();
  await settle();
  for (const lesson of lessons) {
    ctx.onboardingLesson(lesson.id);
    assert.ok(ctx.renderInstallerCourse().includes(ctx.academyEsc(lesson.steps[0].title)), lesson.id);
  }
  ctx.onboardingLesson(null);
  await ctx.onboardingExamStart();
  ctx.onboardingAnswer(exam[0].id, 1);
  const html = ctx.renderInstallerCourse();
  assert.equal((html.match(/<fieldset/g) || []).length, exam.length);
  assert.equal((html.match(/ checked/g) || []).length, 1);
  assert.match(html, new RegExp(`Отвечено 1 из ${exam.length}`));
});

test("signing sends the text's own mark, the typed name and the consent, and nothing without them", async () => {
  const waiting = { id: "c1", title: "Договор", companySigner: "A B", offeredAt: "d", signedAt: null, body: "<b>текст</b>", hash: "h1" };
  const passed = { read: [], total: lessons.length, attempts: 1, score: 92, passedAt: "x" };
  const signed = data("done", { course: passed, contracts: [{ ...waiting, signedAt: "2026-12-25" }] });
  const { ctx, calls } = screens("installer", (call: any) => (call.body ? { state: signed } : data("contract_sign", { waiting, contracts: [waiting], course: passed })));
  ctx.onboardingWant();
  await settle();
  assert.doesNotMatch(ctx.renderInstallerCourse(), /<b>текст/);
  await ctx.onboardingSign();
  assert.equal(calls.length, 1);
  Object.assign(ctx.state.onboarding, { name: "Иван Петров", consent: true });
  assert.match(ctx.renderInstallerCourse(), /value="Иван Петров"/);
  await ctx.onboardingSign();
  assert.deepEqual(calls[1], { url: "/api/v1/installer-onboarding/contract", body: { contractId: "c1", hash: "h1", name: "Иван Петров", consent: true } });
  assert.match(ctx.renderInstallerCourse(), /Ваш договор/);
});

test("the owner sees each installer's step and gives a contract from the same card", async () => {
  const person = { userId: "u1", name: "QA <Монтажник>", step: "contract_wait", course: { read: [], total: 13, attempts: 1, score: 88 }, contracts: [] };
  const { ctx, calls } = screens("owner", [person]);
  ctx.onboardingTeamHtml();
  await settle();
  const card = ctx.onboardingTeamHtml();
  assert.match(card, /Экзамен сдан на 88%, договор ещё не дан/);
  assert.doesNotMatch(card, /<Монтажник>/);
  ctx.onboardingOfferOpen("u1");
  ctx.onboardingOfferSet("body", "Текст");
  assert.match(ctx.state.modal, />Текст<\/textarea>/);
  ctx.onboardingOfferSet("companySigner", "A B");
  await ctx.onboardingOfferSend();
  assert.deepEqual(calls.at(-1)!.body, { action: "offer", userId: "u1", title: "Трудовой договор монтажника", body: "Текст", companySigner: "A B" });
  assert.equal(ctx.state.modal, null);
  for (const role of ["manager", "installer"]) assert.equal(screens(role, []).ctx.onboardingTeamHtml(), "");
});
