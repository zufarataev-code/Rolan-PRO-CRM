import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { INK_CSS } from "./ink";
import { LIVING_GLASS_CSS } from "./living-glass";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("the KP window uses brand green tokens, not the old blue chrome", () => {
  assert.match(stages, /rp-kpwin[\s\S]*--workspace-color:#004d4f;--dir-color:#004d4f;--dir-tint:#d2e3da;--dir-deep:#002e32/);
  assert.doesNotMatch(stages, /aria-label="Коммерческое предложение"[\s\S]{0,80}#2563eb/);
  assert.doesNotMatch(
    stages.slice(stages.indexOf("function proposalWizardHtml"), stages.indexOf("function invoiceTerms")),
    /style="background:var\(--dir-color\) !important/,
  );
});

test("living-glass paints the KP window for both themes", () => {
  assert.match(LIVING_GLASS_CSS, /\.modal-content\.rp-kpwin/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content\.rp-kpwin \.rp-dirwin-step\.current/);
  assert.match(LIVING_GLASS_CSS, /background: #004d4f !important/);
  assert.match(LIVING_GLASS_CSS, /\[data-rp-crm-theme="emerald"\][\s\S]*\.modal-content\.rp-kpwin/);
  assert.match(LIVING_GLASS_CSS, /background: #0b6b4e !important/);
  assert.match(INK_CSS, /\.modal-content\.rp-kpwin[\s\S]*--ink: #f7fffb;/);
  assert.match(INK_CSS, /\.modal-content\.rp-kpwin :where\(\.btn-primary, \.rp-dirwin-next\)/);
});

test("KP totals and quiet links left the leftover blue", () => {
  assert.match(html, /\.rp-kpwin-total > div \{[^}]*background: #d2e3da; color: #004d4f;/);
  assert.doesNotMatch(html, /\.rp-kpwin-total > div \{[^}]*#e9efff/);
  assert.match(html, /\.rp-kpwin-more button \{[^}]*color: #004d4f !important/);
});
