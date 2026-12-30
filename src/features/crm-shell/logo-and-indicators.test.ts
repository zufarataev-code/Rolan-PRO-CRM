import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("logo snow stays animated unless the person asked for reduced motion", () => {
  const logo = readFileSync("app/crm/living-logo.css", "utf8");
  const ocean = readFileSync("app/crm/release-ocean.css", "utf8");
  assert.match(logo, /@keyframes rp-living-logo-snow/);
  assert.match(logo, /animation: rp-living-logo-snow 4\.8s linear infinite/);
  assert.match(logo, /@media \(prefers-reduced-motion: reduce\)/);
  assert.doesNotMatch(ocean, /rp-living-logo__snow \{\s*display: none !important;/);
  const moving = ocean.replace(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\n  \}/g, "");
  assert.doesNotMatch(moving, /rp-living-logo__flake[^{]*\{[^}]*animation:\s*none/);
  assert.match(ocean, /rp-living-logo-snow 4\.8s linear infinite/);
});

test("home tiles and source filters keep a coloured indicator bar", () => {
  const tile = readFileSync("src/features/crm-shell/money-ui.tsx", "utf8");
  const css = readFileSync("app/crm/dark-theme-ref.css", "utf8") + readFileSync("app/crm/three-sections.css", "utf8") + readFileSync("app/crm/crm.css", "utf8");
  assert.match(tile, /crm-m-tile-bar/);
  assert.match(tile, /#3b82f6/);
  assert.match(tile, /#f5b82e/);
  assert.match(tile, /#22c55e/);
  assert.match(tile, /#ef4444/);
  assert.match(tile, /#7c3aed/);
  assert.match(css, /\.crm-m-tile-bar/);
  assert.match(css, /\.crm-source-stage::after/);
  assert.match(css, /background: var\(--crm-source\)/);
  const inventory = readFileSync("app/crm/inventory/page.tsx", "utf8");
  assert.match(inventory, /crm-stat-tile/);
  assert.match(inventory, /crm-m-tile-bar/);
  assert.match(css, /border: 1px solid #8fd0b4/);
  assert.match(css, /\.crm-section-panel/);
});
