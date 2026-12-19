import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import { smartFilmColor } from "./service-showcase";
import {
  SMART_BENEFIT_TEXT,
  SMART_CLOSE_TEXT,
  SMART_DEMO_ROOMS,
  SMART_DEMO_TEXT,
  SMART_FILM_LOOKS,
  SMART_HIDDEN_BENEFITS,
  SMART_PAINS,
  SMART_PAIN_TEXT,
  SMART_SERVICES_TEXT,
  paginatePriceLines,
  storyText,
} from "./smart-story";

const root = process.cwd();
const publicFile = (src: string) => path.join(root, "public", src.replace(/^\//, ""));
const read = (file: string) => readFileSync(path.join(root, file), "utf8");

test("every photo of the smart proposal exists in public/", () => {
  const photos = [
    ...SMART_DEMO_ROOMS.flatMap((room) => [room.off, room.on]),
    ...SMART_PAINS.flatMap((pain) => [pain.problemPhoto, pain.solutionPhoto]),
    ...SMART_HIDDEN_BENEFITS.flatMap((benefit) => (benefit.photo ? [benefit.photo] : [])),
    ...Object.values(SMART_FILM_LOOKS).flatMap((look) => [look.off, look.on]),
  ];
  assert.ok(photos.length >= 20);
  for (const photo of photos) {
    assert.ok(photo.endsWith(".jpg"), `${photo} is a photo, not a drawing`);
    assert.ok(existsSync(publicFile(photo)), `${photo} is missing`);
  }
});

test("each film colour of the proposal has its own photo pair", () => {
  for (const name of ["Smart film white", "Smart film gray", "Smart film black", "Smart film HD black"]) {
    const look = SMART_FILM_LOOKS[smartFilmColor(name)];
    assert.ok(look, name);
    assert.notEqual(look.off, look.on);
  }
});

test("pain cards show the problem as clear glass and the fix as frosted glass", () => {
  assert.equal(SMART_PAINS.length, 3);
  for (const pain of SMART_PAINS) {
    assert.match(pain.problemPhoto, /-on\.jpg$/);
    assert.match(pain.solutionPhoto, /-off\.jpg$/);
  }
});

test("texts exist in both languages and promise nothing unconfirmed", () => {
  const texts = [
    SMART_DEMO_TEXT,
    SMART_PAIN_TEXT,
    SMART_BENEFIT_TEXT,
    SMART_SERVICES_TEXT,
    SMART_CLOSE_TEXT,
    ...SMART_PAINS,
    ...SMART_HIDDEN_BENEFITS,
  ];
  const all = JSON.stringify(texts);
  // No UV percentage, power use, voltage of the film or deposit split until the manufacturer confirms.
  assert.doesNotMatch(all, /\d+\s?%/);
  assert.doesNotMatch(all, /\b48\s?V\b|ватт|\bwatts?\b/i);
  assert.doesNotMatch(all, /50\s?\/\s?50/);
  assert.equal(storyText(SMART_SERVICES_TEXT.techButton, "ru"), "Ознакомиться с технической частью");
  assert.equal(storyText(SMART_DEMO_TEXT.future, "ru"), "Будущее уже у вас дома.");
});

test("smart proposals open with the demo; other directions keep the current layout", () => {
  const view = read("src/components/client-proposal-view.tsx");
  assert.match(view, /proposalDirections\(proposal\.items\)\[0\] === "smart"/);
  assert.match(view, /<SmartPrintDeck/);
  assert.match(view, /<SmartProposalStory/);
  // The approval form is the same one for every proposal.
  assert.match(view, /approval=\{/);
  assert.match(view, /\{approvalPanel\}/);
});

test("the story has the tech sheet, the real logo and a presentation PDF", () => {
  const story = read("src/components/smart-proposal-story.tsx");
  assert.match(story, /SmartTechnicalPart/);
  assert.match(story, /RP_LOGO_SRC/);
  assert.match(story, /SMART_SERVICES_TEXT\.techButton/);
  assert.match(story, /window\.print\(\)/);
  assert.match(story, /proposal-print-document spd/);
  assert.match(story, /@page\{size:Letter portrait;margin:0\}/);
  assert.match(story, /role="switch"/);
  // Before the client approves there is no approve button on the first screen.
  const demo = story.slice(story.indexOf("function SmartDemo"), story.indexOf("function SmartPain"));
  assert.doesNotMatch(demo, /approve/i);
});

test("smart story styles are loaded and hidden in print", () => {
  const layout = read("app/layout.tsx");
  assert.match(layout, /import "\.\/proposal-smart-story\.css";/);
  const css = read("app/proposal-smart-story.css");
  assert.match(css, /@media print/);
  assert.match(css, /\.sps \{ display: none !important; \}/);
  assert.match(css, /break-after: page/);
});

test("PDF price pages never clip lines or the total", () => {
  const sizes = (count: number) => paginatePriceLines(Array.from({ length: count }, (_, index) => index)).map((page) => page.length);
  assert.deepEqual(sizes(0), [0]);
  assert.deepEqual(sizes(4), [4]);
  assert.deepEqual(sizes(5), [5]);
  assert.deepEqual(sizes(6), [6, 0]);
  assert.deepEqual(sizes(8), [8, 0]);
  assert.deepEqual(sizes(13), [8, 5]);
  assert.deepEqual(sizes(19), [8, 8, 3]);
  const all = paginatePriceLines(Array.from({ length: 500 }, (_, index) => index)).flat();
  assert.equal(all.length, 500);
  assert.equal(all[499], 499);
});

test("smart story keeps each film's specs on the page and in the PDF", () => {
  const story = read("src/components/smart-proposal-story.tsx");
  const view = read("src/components/client-proposal-view.tsx");
  assert.match(view, /specs: itemSpecChips\(item, language\)/);
  assert.match(story, /className="chip chip-spec"/);
  assert.match(story, /data-item-specs/);
});

test("smart choices are saved without signing", () => {
  const view = read("src/components/client-proposal-view.tsx");
  assert.match(view, /setSelectionDirty\(true\)/);
  assert.match(view, /void saveSelection\(\)/);
});
