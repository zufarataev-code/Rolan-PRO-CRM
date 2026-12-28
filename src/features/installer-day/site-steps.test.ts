import assert from "node:assert/strict";
import test from "node:test";

import { SITE_STEPS, latestSteps, readSiteStep, type SiteStep } from "./site-steps";

test("the order is the owner's: the client is warned first, the glass before the tools, the thanks last", () => {
  assert.deepEqual(SITE_STEPS.map((item) => item.code), ["call", "shoes", "walk", "glass", "move", "floor", "show", "thanks"]);
});

test("a plain step needs no words", () => {
  assert.deepEqual(readSiteStep({ step: "shoes" }), { step: "shoes", answer: null, note: null, done: true });
});

test("marks on the glass are not taken without the place", () => {
  assert.equal(readSiteStep({ step: "glass" }), "Выбери ответ.");
  assert.equal(readSiteStep({ step: "glass", answer: "marked", note: "  " }), "Напиши, где и что на стекле.");
  assert.deepEqual(readSiteStep({ step: "glass", answer: "marked", note: " Гостиная, окно 2: царапина " }), { step: "glass", answer: "marked", note: "Гостиная, окно 2: царапина", done: true });
  assert.deepEqual(readSiteStep({ step: "glass", answer: "clean" }), { step: "glass", answer: "clean", note: null, done: true });
});

test("nobody at home is an answer too, so no step locks him", () => {
  assert.equal(typeof readSiteStep({ step: "walk", answer: "nobody" }), "object");
  assert.equal(typeof readSiteStep({ step: "show", answer: "absent" }), "object");
});

test("an unknown step or answer is refused, a mistaken press is taken back", () => {
  assert.equal(typeof readSiteStep({ step: "price" }), "string");
  assert.equal(readSiteStep({ step: "walk", answer: "the cat" }), "Выбери ответ.");
  assert.deepEqual(readSiteStep({ step: "walk", done: false }), { step: "walk", answer: null, note: null, done: false });
});

test("the newest press of a step counts and the steps stand in order", () => {
  const row = (step: SiteStep["step"], at: string, answer: string | null = null): SiteStep => ({ step, at, answer, note: null });
  const list = latestSteps([row("glass", "2027-01-07T17:20:00.000Z", "clean"), row("call", "2027-01-07T16:00:00.000Z", "company"), row("glass", "2027-01-07T17:25:00.000Z", "marked")]);
  assert.deepEqual(list.map((item) => [item.step, item.answer]), [["call", "company"], ["glass", "marked"]]);
});
