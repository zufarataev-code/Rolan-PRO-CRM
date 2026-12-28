import assert from "node:assert/strict";
import test from "node:test";

import { INK_CSS } from "./ink";
import { LIVING_GLASS_CSS } from "./living-glass";

/** Owner, 2026-12-26, light theme: «в светлой теме обзор тёмный, что за бред». */
const LIGHT = ':not([data-rp-crm-theme="emerald"])';
const rule = (css: string, selector: string) => {
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `${selector} is in the stylesheet`);
  return css.slice(at, css.indexOf("}", at));
};

test("the project overview has white cards and dark ink in the light theme", () => {
  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc .rpc-card {`), /background: #ffffff !important;[\s\S]*color: #153339 !important;/);
  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc {`), /--sunk: #eef8f6;[\s\S]*color: #153339 !important;/);
  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc :is(input`), /background: #ffffff !important;[\s\S]*-webkit-text-fill-color: #153339 !important;/, "the total field is white with dark digits");
  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc .order-clean-stage-btn:not(.current) {`), /color-mix\(in srgb, var\(--stage, #64748b\) 10%, #fff\)/, "the stage line keeps the normal card's light tints");
  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc .rpc-photo {`), /background: #eef4f2 !important;/, "the photo frame is light");

  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc > .rpc-note {`), /background: rgb\(255 255 255 \/ \.92\) !important;[\s\S]*color: #153339 !important;/, "the closing line on the photograph has a light plate");

  // «Повторный» at the top of R-261226-516 was dark letters on a dark chip (Dec 26).
  assert.match(rule(LIVING_GLASS_CSS, `${LIGHT} .rpc .project-tag {`), /background: color-mix\(in srgb, var\(--tag, #14675d\) 14%, #ffffff\) !important;[\s\S]*color: color-mix\(in srgb, var\(--tag, #14675d\) 55%, #06120f\) !important;/, "a tag is a pale chip of its colour with dark letters");
});

test("the dark overview rules hold only in the dark theme", () => {
  const dark = LIVING_GLASS_CSS.split("\n").filter((line) => /^\S.*\.rpc\b.*\{$/.test(line) && /#E8F5EF|#0d2821/.test(LIVING_GLASS_CSS.slice(LIVING_GLASS_CSS.indexOf(line), LIVING_GLASS_CSS.indexOf("}", LIVING_GLASS_CSS.indexOf(line)))));
  assert.ok(dark.length >= 6, "the dark rules are still there");
  for (const line of dark) assert.match(line, /\[data-rp-crm-theme="emerald"\]/, `${line} is for the dark theme only`);
});

test("the ink layer gives the overview light letters only in the dark theme", () => {
  assert.match(INK_CSS, /\[data-rp-crm-theme="emerald"\][^{]*:where\(\.rpc\) \{[^}]*--ink: #f7fffb;/);
  const alwaysDark = INK_CSS.split("}").find((block) => block.includes(".hist-num") && block.includes("--ink: #f7fffb;")) ?? "";
  assert.ok(alwaysDark, "the always-dark list is found");
  assert.doesNotMatch(alwaysDark, /\.rpc\b/, "the overview is no longer dark in both themes");
  assert.doesNotMatch(INK_CSS, /:where\(\.rpc, \.installer-adjust-modal\)/, "its fields are not light-on-dark in the light theme");
});

test("the overview's main buttons are readable in the dark theme", () => {
  assert.match(rule(LIVING_GLASS_CSS, `[data-rp-crm-theme="emerald"] .rpc .rpc-btn:not(.ghost) {`), /background: #0f3d30 !important;[\s\S]*-webkit-text-fill-color: #f7fffb !important;/);
});
