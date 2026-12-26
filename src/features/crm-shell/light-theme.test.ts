import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("light theme paints a light ground and sidebar, and does not select the dark theme", () => {
  const css = readFileSync("app/crm/light-theme.css", "utf8");
  const shell = readFileSync("app/crm/crm.css", "utf8");
  assert.match(shell, /@import "\.\/light-theme\.css";/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm \{[\s\S]*--lg-canvas: #f7f8f9;/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm \.rp-side-brand/);
  assert.match(css, /background: #ffffff !important;/);
  assert.match(css, /rolan-pro-logo-dark\.svg/);
  assert.doesNotMatch(css, /^\s*html\[data-rp-crm-theme="emerald"\]/m);
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.match(glass, /--lg-canvas: #f7f8f9;/);
  assert.match(glass, /crm-coastal-glass\.webp/);
  assert.match(glass, /role-measurer, \.role-installer/);
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.match(tokens, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.rp-main-brand \.crm-owner-period-table/);
});
