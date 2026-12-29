import assert from "node:assert/strict";
import test from "node:test";

import { buildCallAnalysisPrompt, parseCallAnalysis, reviewUsage, scrubLessonText } from "@/features/zadarma/call-analysis-core";
import { buildCallLessonPack, lessonExtensions, lessonWindow } from "@/features/zadarma/call-lessons-core";

const now = new Date("2026-12-28T20:00:00Z");
const window = { since: new Date("2026-12-27T20:00:00Z"), until: now };
const row = (id: string, ext: string | null, analysis: unknown) => ({
  pbx_call_id: id, internal_number: ext, phone_number: "+13105550101", started_at: new Date("2026-12-28T18:00:00Z"), analyzed_at: now, analysis,
});

test("the review asks for lessons for the Facebook bot, without client details or prices", () => {
  const prompt = buildCallAnalysisPrompt({ transcript: "Hello", durationSeconds: 60 });
  assert.match(prompt, /"lessons"/);
  assert.match(prompt, /Facebook/);
  assert.match(prompt, /имена, телефоны, адреса/);
  assert.match(prompt, /цены или суммы/);
});

test("lessons are parsed, unknown kinds dropped, client details and amounts cut out", () => {
  const analysis = parseCallAnalysis(JSON.stringify({
    summary: "Говорил с владельцем офиса.",
    lessons: [
      { kind: "objection", question: "Дорого, John at john@acme.com", answer: "Объяснил, что плёнка снижает счёт за кондиционер; это $1,200 в год, звоните (805) 555-0134" },
      { kind: "product", question: "", answer: "Смарт-плёнка за секунду становится матовой от выключателя." },
      { kind: "gossip", question: "", answer: "Что-то не про продажи." },
      { kind: "answer", question: "Где вы?", answer: "ок" },
    ],
  }));
  assert.equal(analysis.lessons?.length, 2);
  const [objection] = analysis.lessons!;
  assert.equal(objection.kind, "objection");
  assert.doesNotMatch(objection.question, /@/);
  assert.doesNotMatch(objection.answer, /\$|1,200|555/);
  assert.match(objection.answer, /кондиционер/);
});

test("scrubbing removes phones, e-mails, links, street addresses and money", () => {
  const text = scrubLessonText("Call 818-555-0199 or mail a@b.co, see www.x.com, at 123 Main St. It is 900 dollars or $15/sqft, 20k$.");
  assert.doesNotMatch(text, /555|@|www|Main St|900|\$|15|20k/);
  assert.equal(scrubLessonText("Плёнка 3M держит 10 лет."), "Плёнка 3M держит 10 лет.");
});

test("the cost of a review comes from the billed tokens and the model's price", () => {
  assert.deepEqual(reviewUsage("claude-sonnet-4-6", { input_tokens: 4000, output_tokens: 700 }), {
    model: "claude-sonnet-4-6", inputTokens: 4000, outputTokens: 700, costCents: 2.25,
  });
  assert.equal(reviewUsage("claude-haiku-4-5-20251001", { input_tokens: 4000, output_tokens: 700 })?.costCents, 0.75);
  assert.equal(reviewUsage("claude-sonnet-4-6", null), undefined);
});

test("the pack takes Danil's calls only, best first, without repeats, and adds up the cost", () => {
  const pack = buildCallLessonPack([
    row("a", "100", { score: 5, usage: { costCents: 2.1 }, lessons: [{ kind: "phrase", question: "", answer: "Можно я задам пару вопросов о ваших окнах?" }] }),
    row("b", "100", { score: 9, usage: { costCents: 2.4 }, lessons: [
      { kind: "phrase", question: "", answer: "Можно я задам пару вопросов о ваших окнах?" },
      { kind: "answer", question: "Сколько длится монтаж?", answer: "Обычный офис клеим за один день, без пыли." },
    ] }),
    row("c", "101", { score: 10, usage: { costCents: 3 }, lessons: [{ kind: "product", question: "", answer: "Это звонок другого менеджера." }] }),
    row("d", null, { score: 10, lessons: [{ kind: "product", question: "", answer: "Звонок без добавочного." }] }),
  ], window, ["100"]);
  assert.equal(pack.callsReviewed, 2);
  assert.equal(pack.costCents, 4.5);
  assert.deepEqual(pack.lessons.map((lesson) => [lesson.callId, lesson.kind]), [["b", "phrase"], ["b", "answer"]]);
  assert.equal(pack.lessons[0].score, 9);
  assert.equal(JSON.stringify(pack).includes("transcript"), false);
});

test("Danil's talks with the owner or a colleague teach the bot nothing", () => {
  const team = { ...row("t", "100", { score: 10, lessons: [{ kind: "phrase", question: "", answer: "Зуфар, перезвони клиенту из Энсино." }] }), phone_number: "+18055551212" };
  const inside = { ...row("i", "100", { score: 10, lessons: [{ kind: "phrase", question: "", answer: "Миша, возьми замер на завтра." }] }), phone_number: "101" };
  const client = row("k", "100", { score: 5, lessons: [{ kind: "answer", question: "Сколько длится монтаж?", answer: "Обычный офис клеим за один день." }] });
  const pack = buildCallLessonPack([team, inside, client], window, ["100"], new Set(["8055551212"]));
  assert.equal(pack.callsReviewed, 1);
  assert.deepEqual(pack.lessons.map((lesson) => lesson.callId), ["k"]);
});

test("Danil is the default teacher; the window is the last day, never more than a week", () => {
  assert.deepEqual(lessonExtensions({}), ["100"]);
  assert.deepEqual(lessonExtensions({ ZADARMA_LESSON_EXTENSIONS: "100, 102 ; x" }), ["100", "102"]);
  assert.equal(lessonWindow({}, now).since.toISOString(), "2026-12-27T20:00:00.000Z");
  assert.equal(lessonWindow({ since: "2026-11-01T00:00:00Z" }, now).since.toISOString(), "2026-12-21T20:00:00.000Z");
  assert.equal(lessonWindow({ since: "nonsense" }, now).since.toISOString(), "2026-12-27T20:00:00.000Z");
});
