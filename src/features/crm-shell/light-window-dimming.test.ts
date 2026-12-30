import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark boxes in the light theme, the dimming behind an open window included.
// Owner, 2026-12-28: no rules laid over the old ones. Each window's own dimming reads one theme token; the light theme
// sets it, the dark theme leaves it unset and every window keeps its own dark dimming.
test("every window's own dimming reads the theme token", () => {
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.match(light, /html:not\(\[data-rp-crm-theme="emerald"\]\) \{\n {2}--rp-overlay-dim: rgb\(226 241 235 \/ \.62\);\n {2}--rp-overlay-blur: blur\(6px\);/);
  assert.doesNotMatch(light, /sheet-overlay|rp-new-lead-overlay|crm-contractor-dialog/);
  for (const [file, dark] of [
    ["src/components/ui/sheet.tsx", "0.4"],
    ["src/features/contractors/directory.tsx", "0.5"],
    ["src/features/crm-shell/new-lead-button.tsx", "0.5"],
  ]) {
    const source = readFileSync(file, "utf8");
    assert.ok(source.includes(`[background:var(--rp-overlay-dim,rgb(0_0_0/${dark}))]`), file);
    assert.doesNotMatch(source, /bg-black\/[45]0/, file);
  }
  assert.match(readFileSync("components/team-directory.module.css", "utf8"), /background: var\(--rp-overlay-dim, rgba\(0, 15, 13, 0\.72\)\);/);
});
