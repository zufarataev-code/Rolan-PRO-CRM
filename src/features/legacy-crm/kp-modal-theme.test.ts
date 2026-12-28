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

test("KP Состав is one card layout, with a tinted direction header", () => {
  assert.doesNotMatch(stages, /function proposalKpVariant\(/);
  assert.doesNotMatch(stages, /get\('kpVariant'\)/);
  assert.doesNotMatch(stages, /rp-kpwin\$\{[^}]*data-kp-variant/);
  assert.doesNotMatch(stages, /modal-content[^"]*data-kp-variant=/);
  assert.match(stages, /rp-kp-card/);
  assert.match(stages, /rp-kpwin-dir-head"><b>/);
  assert.match(stages, /Направление \/ Услуга/);
  assert.match(stages, /rp-kp-invoice/);
  assert.match(stages, /foot = `\$\{totalBar\}\$\{next\}`/);
  assert.doesNotMatch(stages, /rp-kp-sticky-total/);
  assert.doesNotMatch(stages, /rp-kp-split/);
  assert.match(LIVING_GLASS_CSS, /--dir-tint/);
  assert.match(LIVING_GLASS_CSS, /--dir-deep/);
  assert.match(LIVING_GLASS_CSS, /#1f6b56/);
  assert.match(INK_CSS, /rp-kp-card \.rp-kpwin-dir-head/);
  assert.match(stages, /proposalWizardSetPrice/);
  assert.doesNotMatch(stages, /wizardIssues\.length \? '!'/);
  assert.match(readFileSync("DESIGN.md", "utf8"), /не ниже \*\*7:1\*\*/);
  assert.match(readFileSync("DESIGN.md", "utf8"), /залита оттенком этого направления/);
  assert.match(readFileSync("DESIGN.md", "utf8"), /стандарт для всей CRM/);
  assert.match(LIVING_GLASS_CSS, /border: 1px solid #3f4f4b !important/);
  assert.match(LIVING_GLASS_CSS, /min-height: 46px !important/);
  assert.match(LIVING_GLASS_CSS, /border-radius: 8px !important/);
});

test("KP totals and quiet links left the leftover blue", () => {
  assert.match(html, /\.rp-kpwin-total > div \{[^}]*background: #d2e3da; color: #004d4f;/);
  assert.doesNotMatch(html, /\.rp-kpwin-total > div \{[^}]*#e9efff/);
  assert.match(html, /\.rp-kpwin-more button \{[^}]*color: #004d4f !important/);
});
