import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  SOLAR_BENEFIT_TEXT,
  SOLAR_CLOSE_TEXT,
  SOLAR_DEMO,
  SOLAR_DEMO_TEXT,
  SOLAR_HIDDEN_BENEFITS,
  SOLAR_PAINS,
  SOLAR_PAIN_TEXT,
  SOLAR_SERVICES_TEXT,
  solarStoryPhotos,
  solarText,
} from "./solar-story";

const root = process.cwd();
const publicFile = (src: string) => path.join(root, "public", src.replace(/^\//, ""));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("every photo of the solar proposal is a real photo in public/", () => {
  const photos = solarStoryPhotos();
  assert.ok(photos.length >= 12);
  for (const photo of photos) {
    assert.ok(photo.endsWith(".jpg"), `${photo} is a photo, not a drawing`);
    assert.ok(existsSync(publicFile(photo)), `${photo} is missing`);
  }
  assert.notEqual(SOLAR_DEMO.before, SOLAR_DEMO.after);
});

test("page 2 is the pain: heat, glare, fading and AC bills, each with before and after", () => {
  assert.deepEqual(SOLAR_PAINS.map((pain) => pain.key), ["heat", "glare", "fading", "bills"]);
  for (const pain of SOLAR_PAINS) {
    assert.match(pain.problemPhoto, /-before\.jpg$/);
    assert.match(pain.solutionPhoto, /-after\.jpg$/);
  }
});

test("page 3 tells what clients rarely know: UV, privacy, glass check, savings", () => {
  const keys = SOLAR_HIDDEN_BENEFITS.map((benefit) => benefit.key);
  for (const key of ["uv", "privacy", "glass", "savings"]) assert.ok(keys.includes(key), key);
  // Daytime privacy is honest about the night.
  const privacy = SOLAR_HIDDEN_BENEFITS.find((benefit) => benefit.key === "privacy")!;
  assert.match(privacy.text.ru, /Вечером/);
});

test("texts exist in both languages and promise nothing unconfirmed", () => {
  const texts = [
    SOLAR_DEMO_TEXT,
    SOLAR_PAIN_TEXT,
    SOLAR_BENEFIT_TEXT,
    SOLAR_SERVICES_TEXT,
    SOLAR_CLOSE_TEXT,
    ...SOLAR_PAINS,
    ...SOLAR_HIDDEN_BENEFITS,
  ];
  const all = JSON.stringify(texts);
  for (const match of all.matchAll(/\{"en":"([^"]*)","ru":"([^"]*)"\}/g)) {
    assert.ok(match[1].trim() && match[2].trim(), `empty text near ${match[0]}`);
  }
  // Percentages, savings figures, prices and a warranty term depend on the film and are not confirmed.
  assert.doesNotMatch(all, /\d+\s?%/);
  assert.doesNotMatch(all, /\$\s?\d/);
  assert.doesNotMatch(all, /\d+\s?(years?|лет|года?)\b/i);
  assert.equal(solarText(SOLAR_SERVICES_TEXT.techButton, "ru"), "Ознакомиться с технической частью");
  assert.equal(solarText(SOLAR_DEMO_TEXT.title.lead, "ru"), "Прохладно в доме.");
});

test("solar proposals open with the before/after visual; smart stays as it was", () => {
  const view = read("src/components/client-proposal-view.tsx");
  assert.match(view, /proposalDirections\(proposal\.items\)\[0\] === "solar"/);
  assert.match(view, /<SolarPrintDeck/);
  assert.match(view, /<SolarProposalStory/);
  assert.match(view, /<SmartProposalStory/);
  const story = read("src/components/solar-proposal-story.tsx");
  const demo = story.slice(story.indexOf("function SolarDemo"), story.indexOf("function SolarPain"));
  assert.match(demo, /type="range"/);
  assert.match(demo, /clipPath/);
  assert.doesNotMatch(demo, /approve/i);
  assert.match(story, /RP_LOGO_SRC/);
  assert.match(story, /window\.print\(\)/);
  assert.match(story, /proposal-print-document spd/);
  assert.match(story, /data-item-specs/);
  assert.match(story, /role="switch"/);
});

test("solar styles are loaded and scoped to the solar proposal", () => {
  const layout = read("app/layout.tsx");
  assert.match(layout, /import "\.\/proposal-solar-story\.css";/);
  const css = read("app/proposal-solar-story.css");
  for (const rule of css.match(/^[^\s@/*}][^{]*\{/gm) ?? []) {
    assert.match(rule, /^\.spl\b/, `${rule.trim()} is scoped to .spl`);
  }
});
