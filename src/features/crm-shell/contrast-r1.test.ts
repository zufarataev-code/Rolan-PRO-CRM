import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("the money screens take their colours from one list, set for the light and the dark theme", () => {
  const css = readFileSync("app/crm/three-sections.css", "utf8");
  const [light, dark] = css.split('html[data-rp-crm-theme="emerald"] .rp-crm {');
  const names = [...new Set([...css.matchAll(/var\((--m-[a-z-]+)\)/g)].map((match) => match[1]))];
  assert.ok(names.length > 5);
  for (const name of names) {
    assert.ok(light.includes(`${name}:`), `${name} light`);
    assert.ok(dark.includes(`${name}:`), `${name} dark`);
  }
});

test("kanban cards take the column stage colour, and content clears the sticky bar", () => {
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  const card = readFileSync("src/features/crm-shell/project-card.tsx", "utf8");
  const shell = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /\.rp-crm \.rp-kanban-card/);
  assert.match(css, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.rp-kanban-card/);
  assert.match(card, /rp-kanban-card/);
  assert.match(card, /--stage/);
  assert.match(shell, /scroll-padding-top: calc\(var\(--crm-header-offset/);
});

test("passport and contact modal headers keep a dark scrim and light title", () => {
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.match(glass, /Ocean photo headers/);
  assert.match(glass, /#client-contact-phone/);
  assert.match(glass, /color: #f4fff9 !important/);
  assert.match(glass, /#8fd0b4/);
});
