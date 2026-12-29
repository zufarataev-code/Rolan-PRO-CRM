import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark boxes in the light theme, the dimming behind an open window included.
test("the shell's own windows dim the page with a pale haze in the light theme", () => {
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.match(light, /html:not\(\[data-rp-crm-theme="emerald"\]\) :is\(\.rp-intake, \.rp-new-lead-overlay, \.crm-contractor-dialog, \[data-slot="sheet-overlay"\]\) \{\s*background: rgb\(226 241 235 \/ \.62\) !important;/);
  assert.doesNotMatch(light, /\.rp-intake \{ background: rgb\(2 12 14/);
  assert.match(readFileSync("src/features/crm-shell/new-lead-button.tsx", "utf8"), /className="rp-new-lead-overlay /);
});
