import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("light theme keeps the sea-view photograph behind a light sidebar, and does not select the dark theme", () => {
  const css = readFileSync("app/crm/light-theme.css", "utf8");
  const shell = readFileSync("app/crm/crm.css", "utf8");
  assert.match(shell, /@import "\.\/light-theme\.css";/);
  // Owner, 2026-12-26: «убрал фон со светлой темы, а должен быть мой вид окна, который был».
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm \{[\s\S]*?--lg-canvas: url\("\/brand\/bg-ocean-1280\.webp"\)/);
  assert.match(css, /@media \(min-width: 1024px\) \{\s*html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm \{\s*--lg-canvas: url\("\/brand\/bg-ocean-2560\.webp"\)/);
  assert.doesNotMatch(css, /--lg-canvas: #f7f8f9/, "no plain ground in place of the photograph");
  assert.doesNotMatch(css, /\.rp-crm::before \{[^}]*background-image: none/, "the photograph layer is not switched off");
  assert.doesNotMatch(css.slice(0, css.indexOf("/* Sidebar")), /rgb\(0 /, "no dark veil over the photograph in the light theme");
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-crm \.rp-side-brand/);
  assert.match(css, /background: #ffffff !important;/);
  assert.match(css, /rolan-pro-logo-dark\.svg/);
  assert.doesNotMatch(css, /^\s*html\[data-rp-crm-theme="emerald"\]/m);
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.doesNotMatch(glass, /--lg-canvas: #f7f8f9;/);
  assert.equal((glass.match(/crm-coastal-glass\.webp/g) ?? []).length, 2, "the working CRM shows the coastal photograph in both themes");
  const layer = readFileSync("src/features/legacy-crm/interface-layer.ts", "utf8");
  assert.match(layer, /html\[data-rp-crm-theme="light"\][^{]*body:has\(#app > \.app-shell\) \{\s*--rp-workspace-canvas: linear-gradient\(125deg, rgba\(229, 245, 232, \.44\)[^;]*crm-panoramic-reference\.webp/);
  assert.match(glass, /role-measurer, \.role-installer/);
  const tokens = readFileSync("app/crm/contrast-tokens.css", "utf8");
  assert.match(tokens, /html\[data-rp-crm-theme="emerald"\] \.rp-crm \.rp-main-brand \.crm-owner-period-table/);
});

test("the light theme paints the new-project sheet light, and the dark sheet stays in the shared stylesheet", () => {
  const css = readFileSync("app/crm/light-theme.css", "utf8");
  const ocean = readFileSync("app/crm/release-ocean.css", "utf8");
  // The sheet is portaled to document.body, so the light rules cannot sit under .rp-crm.
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-intake-sheet \{[\s\S]*?background: #ffffff !important;/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-intake-summary \{[\s\S]*?background: #f4f8f6;/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-intake-actions \{[\s\S]*?background: #ffffff;/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) :is\(\.rp-intake input, \.rp-intake select, \.rp-intake textarea\) \{[\s\S]*?color: #002e32 !important;/);
  assert.doesNotMatch(css, /html\[data-rp-crm-theme="emerald"\] \.rp-intake/);
  assert.match(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) \.rp-intake :is\(\.rp-addr-note, \.rp-addr-box button small\)/);
  assert.doesNotMatch(css, /html:not\(\[data-rp-crm-theme="emerald"\]\) :is\([^)]*\.rp-addr-note/);
  assert.match(ocean, /\.rp-intake-sheet \{[\s\S]*?background: linear-gradient\(180deg, #06352f 0%, #021816 100%\) !important;/);
});
