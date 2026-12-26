import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-26: no dark boxes in the light theme. The chosen menu item's name had its own dark plate inside the light button.
test("the chosen menu item has a dark plate only in the dark theme", () => {
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.doesNotMatch(tokens, /^\.rp-crm \.rp-nav-active span\.truncate/m);
  assert.match(tokens, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.rp-nav-active span\.truncate/);
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.match(light, /\.rp-crm-nav-link\[aria-current="page"\]\) span \{\s*background: transparent !important;\s*color: #002e32 !important;/);
});

// The light new-project sheet sets a dark text fill; its green controls must set their own light fill again.
test("the green controls in the light new-project sheet keep light letters", () => {
  const light = readFileSync("app/crm/light-theme.css", "utf8");
  assert.match(light, /\.rp-intake :is\(\.rp-pos-card\.is-on, [^)]*\.rp-pos-add[^{]*\{\s*color: #f7fffb !important;\s*-webkit-text-fill-color: #f7fffb !important;/);
});
