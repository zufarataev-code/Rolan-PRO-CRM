import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  DARK_INFO_CARD_LEGACY_CSS,
  DARK_INFO_CARD_SHELL_CSS,
  DARK_INFO_INK,
  DARK_INFO_TONES,
  darkInfoSurface,
} from "./dark-info-card-style";

test("dark info card tokens match the installerOps «Всё в порядке» tile", () => {
  const ok = darkInfoSurface("ok");
  assert.equal(DARK_INFO_TONES.ok, "#22c55e");
  assert.equal(ok.edge, "#1eac55");
  assert.equal(ok.from, "#115838");
  assert.equal(ok.to, "#0b312a");
  assert.equal(DARK_INFO_INK.title, "#f4fff9");
  assert.match(DARK_INFO_CARD_SHELL_CSS, /html\[data-rp-crm-theme="emerald"\]/);
  assert.match(DARK_INFO_CARD_SHELL_CSS, /linear-gradient\(145deg,#115838,#0b312a 85%\)/);
  assert.match(DARK_INFO_CARD_SHELL_CSS, /border:1px solid #1eac55/);
  assert.doesNotMatch(DARK_INFO_CARD_SHELL_CSS, /html:not\(\[data-rp-crm-theme="emerald"\]\)/);
});

test("warnings and errors keep the same card structure in amber and red", () => {
  const warn = darkInfoSurface("warn");
  const bad = darkInfoSurface("bad");
  assert.equal(DARK_INFO_TONES.warn, "#fb923c");
  assert.equal(DARK_INFO_TONES.bad, "#ef4444");
  assert.match(DARK_INFO_CARD_SHELL_CSS, new RegExp(`border:1px solid ${warn.edge}`));
  assert.match(DARK_INFO_CARD_SHELL_CSS, new RegExp(`border:1px solid ${bad.edge}`));
  assert.match(DARK_INFO_CARD_SHELL_CSS, /\.is-warn/);
  assert.match(DARK_INFO_CARD_SHELL_CSS, /border-destructive/);
  assert.match(DARK_INFO_CARD_SHELL_CSS, /\[data-today\]/);
  assert.match(DARK_INFO_CARD_SHELL_CSS, /\[data-project-tags-editor\]\)\.ring-2/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, /border-red-500/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, /border-amber-500/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, new RegExp(`border:1px solid ${warn.edge}`));
  assert.match(DARK_INFO_CARD_LEGACY_CSS, new RegExp(`border:1px solid ${bad.edge}`));
});

test("the KP window, installer cabinet and installerOps reference stay out of the restyle", () => {
  assert.match(DARK_INFO_CARD_SHELL_CSS, /data-rp-crm-look="installer"/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, /\.rp-kpwin/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, /#iday/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, /\.role-owner, \.role-manager/);
  assert.match(DARK_INFO_CARD_LEGACY_CSS, /:not\(#_#_\)/);
  const layerHtml = readFileSync("src/features/legacy-crm/interface-layer.ts", "utf8");
  assert.match(layerHtml, /\$\{INK_HTML\}\$\{DARK_INFO_CARD_LEGACY_HTML\}/);
  assert.doesNotMatch(DARK_INFO_CARD_LEGACY_CSS, /\.role-installer/);
  const card = readFileSync("src/components/ui/card.tsx", "utf8");
  assert.match(card, /rp-info-card/);
  const layer = readFileSync("src/features/legacy-crm/interface-layer.ts", "utf8");
  assert.match(layer, /DARK_INFO_CARD_LEGACY_HTML/);
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /dark-info-card\.css/);
  const style = readFileSync("src/features/crm-shell/dark-info-card-style.ts", "utf8");
  assert.match(style, /DARK_INFO_CARD_LEGACY_HTML/);
  const design = readFileSync("DESIGN.md", "utf8");
  assert.match(design, /Всё в порядке/);
  assert.match(design, /installerOps/);
});
