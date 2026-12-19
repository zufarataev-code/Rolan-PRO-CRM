import assert from "node:assert/strict";
import test from "node:test";

import { buildCallAnalysisPrompt, normalizeAnalysisTags, parseCallAnalysis } from "./call-analysis-core";

const tags = [
  { id: "hot", label: "Горячий" },
  { id: "warm", label: "Тёплый" },
  { id: "cold", label: "Холодный" },
];

test("prompt lists the CRM tags and asks for a Russian JSON review", () => {
  const prompt = buildCallAnalysisPrompt({ transcript: "Hi, this is Danil from Rolan PRO", direction: "outgoing", durationSeconds: 95, tags });
  assert.match(prompt, /hot = «Горячий»/);
  assert.match(prompt, /исходящий/);
  assert.match(prompt, /95 сек/);
  assert.match(prompt, /Hi, this is Danil/);
});

test("parses a fenced JSON answer and keeps only known tags", () => {
  const result = parseCallAnalysis(
    '```json\n{"summary":"Говорил с офис-менеджером.","mistakes":["Не спросил имя","Не назначил дату"],"strengths":["Вежлив"],"tag":"warm","next_step":"Отправить КП","score":"6"}\n```',
    tags,
  );
  assert.equal(result.summary, "Говорил с офис-менеджером.");
  assert.deepEqual(result.mistakes, ["Не спросил имя", "Не назначил дату"]);
  assert.equal(result.tagId, "warm");
  assert.equal(result.tagLabel, "Тёплый");
  assert.equal(result.nextStep, "Отправить КП");
  assert.equal(result.score, 6);
  assert.deepEqual(result.promises, []);
  assert.equal(result.nextStepAgreed, null);
});

test("the review says what was promised, how the client sounded and whether a next step was set", () => {
  const prompt = buildCallAnalysisPrompt({ transcript: "We will send the quote tomorrow", tags });
  assert.match(prompt, /"promises"/);
  assert.match(prompt, /"client_mood"/);
  assert.match(prompt, /"next_step_agreed"/);
  const result = parseCallAnalysis('{"summary":"Обсудили смарт-плёнку.","promises":["Прислать КП завтра"],"client_mood":"заинтересован","next_step_agreed":false}', tags);
  assert.deepEqual(result.promises, ["Прислать КП завтра"]);
  assert.equal(result.clientMood, "заинтересован");
  assert.equal(result.nextStepAgreed, false);
});

test("unknown tag becomes null, score is clamped and broken JSON fails", () => {
  const result = parseCallAnalysis('{"summary":"Автоответчик.","tag":"lava","score":42}', tags);
  assert.equal(result.tagId, null);
  assert.equal(result.score, 10);
  assert.deepEqual(result.mistakes, []);
  assert.throws(() => parseCallAnalysis("no json here", tags));
  assert.throws(() => parseCallAnalysis('{"summary":""}', tags));
});

test("tag list from the browser is cleaned and falls back to defaults", () => {
  assert.equal(normalizeAnalysisTags(null).length, 3);
  assert.deepEqual(normalizeAnalysisTags([{ id: "hot", label: "Горячий" }, { id: "", label: "x" }, "bad"]), [{ id: "hot", label: "Горячий" }]);
});
