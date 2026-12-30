import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

import { LIGHT_BOXES, LIVING_GLASS_CSS } from "./living-glass";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const sheet = (/<style[^>]*>([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
const LIGHT = /background(?:-color)?:\s*(#fff(?:fff)?\b|white\b|#f[0-9a-f]f[0-9a-f]f[0-9a-f]\b|#e[0-9a-f]f[0-9a-f]f[0-9a-f]\b|#f[0-9a-f]{5}\b|#e[c-f][e-f][0-9a-f]f[0-9a-f]\b)/i;

/** Classes the working CRM paints light without giving them a text colour of their own. */
function lightBoxesInSheet() {
  const found = new Set<string>();
  for (const [, selectors, body] of sheet.matchAll(/([^{}@]+)\{([^{}]*)\}/g)) {
    if (!LIGHT.test(body) || /(?<![-a-z])color:/.test(body)) continue;
    for (const selector of selectors.split(",")) {
      const single = /^\.([a-zA-Z][a-zA-Z0-9_-]*)$/.exec(selector.trim());
      if (single) found.add(single[1]);
    }
  }
  return found;
}

// Owner, 2026-12-13: «на светлом фоне в некоторых окнах белые буквы, они не видны».
// Owner, 2026-12-20 (measurer's phone, light theme): «текст на белом фоне — это не допустимо».
test("in every theme a box that stays light keeps dark ink", () => {
  const rule = /\/\* Every theme: a box that stays light keeps dark ink[^*]*\*\/\s*([^{]+)\{([^}]+)\}/.exec(LIVING_GLASS_CSS);
  assert.ok(rule, "the rule is in the layer");
  assert.match(rule![1], /:is\(\[data-rp-crm-theme\], :not\(\[data-rp-crm-theme\]\)\)/, "every theme, light included");
  for (const name of ["project-feed-doc", "project-service-ledger", "project-expenses", "project-recommendations", "order-workspace-tile"]) {
    assert.ok(rule![1].includes(`.${name},`) || rule![1].includes(`.${name})`), `${name}: named in the owner's screenshot of the project card`);
  }
  assert.match(rule![1], /\.bg-blue-50, \.bg-blue-100/, "light utility fills too");
  // Dark theme cards are dark glass with light letters. Light boxes that stay light still get dark ink.
  assert.doesNotMatch(rule![1], /\[data-rp-crm-theme="emerald"\]\[data-rp-embed="1"\] body[\s\S]*?:is\(\.card, \.bg-white, \.erp-intake-card\)/,
    "emerald embed cards are dark, so they do not take the light-box ink");
  assert.match(rule![2], /--text: #153339;/);
  assert.match(rule![2], /--lg-text: #153339;/);
  assert.match(rule![2], /(?<![-a-z])color: #153339;/);
  assert.match(rule![2], /-webkit-text-fill-color: currentColor;/, "an inherited light text fill cannot win over the ink");
});

// The phone screens of the measurer and the installer give the whole work area light ink and paint their
// cards light with !important below 768px (private/legacy/rolanpro-crm-cloud.html), in every theme.
test("on the phone the field cards keep dark ink and ghost buttons stand on a solid field surface", () => {
  assert.match(html, /\.app-shell\.role-installer \.app-main \{ background: transparent !important; color: #EAF7F1; \}/);
  const phone = LIVING_GLASS_CSS.split("@media (max-width: 767px) {").slice(1).join("\n");
  assert.match(phone, /\.app-shell:is\(\.role-measurer, \.role-installer\) :is\(\.card, \.field-task-card, \.field-metric-strip, \.field-task-compose\)[^{]*\{[^}]*color: #153339;/);
  assert.match(phone, /:is\(\.btn-ghost, \.btn-ghost:hover\)[^{]*\{\s*background: var\(--lg-input\);/, "no see-through ghost button on the dark photo");
});

// Owner, 2026-12-20: in the dark theme the action gradient is mint, so a white label on it did not read.
test("text on the brand gradient takes the theme's action ink", () => {
  assert.match(LIVING_GLASS_CSS, /--rp-gradient: var\(--lg-action\);\s*(?:\/\*[\s\S]*?\*\/\s*)?--rp-gradient-text: var\(--lg-action-text\);/);
});

test("every light box of the working CRM is either in the list or repainted by a layer of the new look", () => {
  const layers = readdirSync("src/features/legacy-crm")
    .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
    .map((file) => readFileSync(`src/features/legacy-crm/${file}`, "utf8").replace(/export const LIGHT_BOXES = \[[\s\S]*?\] as const;/, ""))
    .join("\n");
  const listed = new Set<string>(LIGHT_BOXES);
  const missing = [...lightBoxesInSheet()].filter((name) => !listed.has(name) && !new RegExp(`\\.${name}(?![a-zA-Z0-9_-])`).test(layers));
  assert.deepEqual(missing, [], "a light box with no text colour and no rule in any layer reads white-on-white in the dark theme");
  assert.equal(new Set(LIGHT_BOXES).size, LIGHT_BOXES.length, "no name twice");
});

// Owner, 2026-12-20: the title of «Расчёт проекта перед КП» read dark on the dark head of the dark theme.
test("a workspace window's title and kicker follow the theme's ink on its head", () => {
  const head = /\.order-workspace-modal-head:not\([^)]*\)[^{]*:is\(h3, \.order-workspace-modal-kicker\) \{\s*color: var\(--text\);/.exec(LIVING_GLASS_CSS);
  assert.ok(head, "title and kicker take the theme's text colour");
  assert.match(LIVING_GLASS_CSS, /\.order-workspace-modal-head:not\([^{]*\.order-workspace-modal-kicker \{\s*color: var\(--lg-accent\);/,
    "the kicker takes the theme's accent");
  assert.match(LIVING_GLASS_CSS, /\.order-workspace-modal-head, \.rp-cashier-foot[\s\S]*?background: var\(--lg-input\);/,
    "the head itself still takes the theme's field colour");
});

test("the project's document buttons stand on a solid surface, not see-through over the project photo", () => {
  const rule = /:is\(\.btn-ghost\.project-feed-btn, \.btn-ghost\.project-feed-btn:hover\)\s*\{([^}]*)\}/.exec(LIVING_GLASS_CSS)?.[1] ?? "";
  assert.match(rule, /background:\s*var\(--lg-input\)/);
  assert.match(rule, /color:\s*var\(--text\)/);
});
