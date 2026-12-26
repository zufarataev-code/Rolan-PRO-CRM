import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark boxes in the light theme, the dimming behind an open window included.
const HAZE = /background: rgb\(226 241 235 \/ \.62\) !important;/;

test("the working CRM dims the page behind a window with a pale haze in the light theme", () => {
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  const rule = glass.slice(glass.indexOf(':not([data-rp-crm-theme="emerald"]) ${WORKSPACE} :is(.modal-backdrop'));
  assert.ok(rule.length > 0, "light-theme dimming rule is missing");
  assert.match(rule.slice(0, 400), /\.address-overlay, \.crm-notice-layer/);
  assert.match(rule.slice(0, 400), HAZE);
});

test("the shell's own windows dim the page with the same pale haze in the light theme", () => {
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.match(light, /html:not\(\[data-rp-crm-theme="emerald"\]\) :is\(\.rp-intake, \.rp-new-lead-overlay, \.crm-contractor-dialog, \[data-slot="sheet-overlay"\]\) \{\s*background: rgb\(226 241 235 \/ \.62\) !important;/);
  assert.doesNotMatch(light, /\.rp-intake \{ background: rgb\(2 12 14/);
  assert.match(readFileSync("src/features/crm-shell/new-lead-button.tsx", "utf8"), /className="rp-new-lead-overlay /);
});

test("the invoice and install windows use the CRM green main button, not navy", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  const invoice = stages.split("\n").find((line) => line.includes("Открыть счёт (PDF)")) ?? "";
  assert.match(invoice, /background:#004d4f!important/);
  assert.doesNotMatch(stages, /rp-dirwin-next" style="background:#0F2440/);
});
