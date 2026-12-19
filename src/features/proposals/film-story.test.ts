import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { DECORATIVE_STORY } from "./decorative-story";
import { filmStoryPhotos, filmStoryTexts, type FilmStory } from "./film-story";
import { SAFETY_STORY } from "./safety-story";
import { SOLAR_STORY } from "./solar-story";

const root = process.cwd();
const publicFile = (src: string) => path.join(root, "public", src.replace(/^\//, ""));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

const STORIES: FilmStory[] = [SOLAR_STORY, DECORATIVE_STORY, SAFETY_STORY];

test("solar, decorative and safety proposals follow one scheme with real photos", () => {
  assert.deepEqual(STORIES.map((story) => story.direction), ["solar", "decorative", "safety"]);
  for (const story of STORIES) {
    assert.notEqual(story.demo.before, story.demo.after, story.direction);
    assert.ok(story.pains.length >= 2, `${story.direction}: page 2 has the pain`);
    assert.ok(story.benefits.length >= 4, `${story.direction}: page 3 has what clients rarely know`);
    for (const photo of filmStoryPhotos(story)) {
      assert.ok(photo.endsWith(".jpg"), `${photo} is a photo, not a drawing`);
      assert.ok(existsSync(publicFile(photo)), `${photo} is missing`);
    }
    for (const pain of story.pains) assert.notEqual(pain.problemPhoto, pain.solutionPhoto, pain.key);
  }
});

test("client texts exist in English and Russian and promise nothing unconfirmed", () => {
  for (const story of STORIES) {
    const all = JSON.stringify(filmStoryTexts(story));
    let count = 0;
    for (const match of all.matchAll(/\{"en":"([^"]*)","ru":"([^"]*)"\}/g)) {
      count += 1;
      assert.ok(match[1].trim() && match[2].trim(), `empty text near ${match[0]}`);
      // Owner, 2026-12-17: everything the client sees is in English only.
      assert.doesNotMatch(match[1], /[А-Яа-яЁё]/, `Russian in English text: ${match[1]}`);
    }
    assert.ok(count > 30, story.direction);
    // Percentages, prices and a warranty term depend on the film and are not confirmed.
    assert.doesNotMatch(all, /\d+\s?%/);
    assert.doesNotMatch(all, /\$\s?\d/);
    assert.doesNotMatch(all, /\d+\s?(years?|лет|года?)\b/i);
  }
});

test("safety film is honest: it holds broken glass, it is not bulletproof", () => {
  const honest = SAFETY_STORY.benefits.find((benefit) => benefit.key === "honest")!;
  assert.match(honest.text.en, /does not make glass bulletproof/);
  const mirror = DECORATIVE_STORY.benefits.find((benefit) => benefit.key === "mirror")!;
  assert.match(mirror.text.en, /At night/);
});

test("the proposal page routes solar, decorative and safety to the story; smart stays as it was", () => {
  const view = read("src/components/client-proposal-view.tsx");
  assert.match(view, /decorative: DECORATIVE_STORY/);
  assert.match(view, /safety: SAFETY_STORY/);
  assert.match(view, /<SolarPrintDeck \{\.\.\.storyProps\} story=\{filmStory\}/);
  assert.match(view, /<SmartProposalStory/);
  const story = read("src/components/solar-proposal-story.tsx");
  assert.doesNotMatch(story, /SOLAR_(DEMO|PAINS|PAIN_TEXT|HIDDEN_BENEFITS|BENEFIT_TEXT|SERVICES_TEXT|CLOSE_TEXT)\b/);
  assert.match(story, /DIRECTION_SHOWCASES\[story\.direction\]\.steps/);
});

test("decorative and safety proposals render as the story in English, with the real logo", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  (globalThis as any).React = React;
  const { ClientProposalView } = await import("../../components/client-proposal-view");
  const cases = [
    { direction: "decorative", title: "Decorative Frosted Film — Band at Eye Level", code: "DECORATIVE_FILM", photo: "/proposal/services/decorative-before.jpg" },
    { direction: "safety", title: "Security Film — 8 mil Clear", code: "SAFETY_FILM", photo: "/proposal/services/safety-before.jpg" },
  ];
  for (const item of cases) {
    const items = [
      {
        proposal_item_id: "a", client_selected: true, item_kind: "film", title_en: item.title, line_price: 900, quantity: 60, unit_label: "sq ft",
        service_type: { service_code: item.code },
      },
    ];
    const markup = renderToStaticMarkup(React.createElement(ClientProposalView as any, { initialProposal: { status: "sent", items }, language: "en" }));
    assert.match(markup, new RegExp(`class="sps spl is-${item.direction}"`), item.direction);
    assert.match(markup, new RegExp(item.photo.replace(/[/.]/g, "\\$&")), item.direction);
    assert.match(markup, /rolan-pro-logo-dark\.svg/);
    assert.match(markup, /Approve proposal/);
  }
});
