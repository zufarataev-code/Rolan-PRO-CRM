import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark boxes in the light theme. The chosen menu item's name had its own dark plate inside the light button.
// Owner, 2026-12-28: change colours in the core rule itself, nothing laid over it. The dark plate rule is narrowed to the
// dark theme where it is written, and the light theme gets no extra rule to cover it.
test("the chosen menu item has a dark plate only in the dark theme, fixed in its own rule", () => {
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.doesNotMatch(tokens, /^\.rp-crm \.rp-nav-active span\.truncate/m);
  assert.match(tokens, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.rp-nav-active span\.truncate/);
  // Its name's letters come from the same theme token as the button: dark in the light theme, light in the dark one.
  assert.match(tokens, /\.rp-crm :is\(\.rp-nav-active, \.rp-crm-nav-link\[aria-current="page"\]\) \{\n {2}--rp-nav-on-bg: #d2e3da;\n {2}--rp-nav-on-ink: #002e32;/);
  assert.match(tokens, /\.rp-crm-nav-link\[aria-current="page"\] \* \{\n {2}color: var\(--rp-nav-on-ink\) !important;/);
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.doesNotMatch(light, /aria-current="page"\]\) span \{/);
});

// The new project sheet's colours come from theme tokens on the sheet itself; the green controls keep light letters.
test("the new project sheet takes its colours from the theme in its own rules", () => {
  const css = readFileSync("app/crm/release-ocean.css", "utf8");
  assert.match(css, /\.rp-intake \{\n {2}--ik-veil: var\(--rp-overlay-dim, rgb\(2 12 14 \/ \.72\)\);\n {2}--ik-veil-phone: #f7fbf9;\n {2}--ik-sheet: #f7fbf9;\n {2}--ik-ink: #153339;/);
  assert.match(css, /html\[data-rp-crm-theme="emerald"\] \.rp-intake \{\n {2}--ik-veil: rgb\(2 12 14 \/ \.72\);[\s\S]*?--ik-sheet: linear-gradient\(180deg, #06352f 0%, #021816 100%\);/);
  assert.match(css, /background: var\(--ik-sheet\) !important;\n {2}color: var\(--ik-ink\) !important;/);
  assert.match(css, /\.rp-pos-card\.is-on, \.rp-pos-card\.is-on \* \{ color: var\(--ik-on-ink\); -webkit-text-fill-color: var\(--ik-on-ink\); \}/);
  assert.doesNotMatch(readFileSync("app/crm/light-theme.css", "utf8"), /rp-intake/);
});

// The account menu is one rule whose colours come from the theme: light in the light theme, emerald in the dark one.
test("the account menu takes its colours from the theme in one rule", () => {
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.match(tokens, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.rp-user-menu \{\n {2}--rp-user-menu-bg: #0f3d30;/);
  assert.match(tokens, /background: var\(--rp-user-menu-bg\) !important;/);
  assert.doesNotMatch(tokens, /\.rp-user-menu button \{\n {2}background: transparent !important;\n {2}color: #f7fffb/);
});

// The note on «Подрядчики» and the coastal page headers: theme tokens in their own rules, no light-theme cover.
test("the contractors note and the coastal header take their colours from the theme in their own rules", () => {
  const crm = readFileSync("app/crm/crm.css", "utf8");
  assert.match(crm, /\.rp-crm :is\(\.crm-contractors-lead, \.crm-contractors-hired\) \{\n {2}--crm-contractors-plate: rgb\(255 255 255 \/ \.92\);/);
  assert.match(crm, /background: var\(--crm-contractors-plate\);/);
  const glass = readFileSync("styles/living-glass.css", "utf8");
  assert.match(glass, /background-color: var\(--rp-coastal-plate\);/);
  assert.match(glass, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm \.rp-coastal-page-header-copy \{\n {2}--rp-coastal-plate: rgb\(255 255 255 \/ \.92\);/);
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.doesNotMatch(light, /crm-contractors-lead|rp-coastal-page-header-copy/);
});
