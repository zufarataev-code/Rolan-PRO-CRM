import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("emerald owner tiles and ring stats use dark glass and light values", () => {
  const css = readFileSync("app/crm/overview-glass.css", "utf8");
  assert.match(css, /html\[data-rp-crm-theme="emerald"\] \.crm-owner-tile \{[\s\S]*rgb\(4 28 32/);
  assert.match(css, /html\[data-rp-crm-theme="emerald"\] \.crm-owner-tile b \{[\s\S]*#8fd0b4/);
  assert.match(css, /\.crm-neon-ring text/);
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
