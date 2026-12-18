import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { backdrop, CONTRAST_CSS, contrastFix, FIELD_SELECTOR, parseColor } from "./field-contrast";

const white = parseColor("#ffffff");
const nearWhite = parseColor("rgb(244, 255, 249)");
const dark = parseColor("rgb(12, 46, 40)");
const darkBar = parseColor("rgba(0, 32, 36, 0.9)");

test("colours from computed styles parse", () => {
  assert.deepEqual(parseColor("rgba(0, 32, 36, 0.9)"), { r: 0, g: 32, b: 36, a: 0.9 });
  assert.deepEqual(parseColor("rgb(0 32 36 / 50%)"), { r: 0, g: 32, b: 36, a: 0.5 });
  assert.deepEqual(parseColor("#fff"), { r: 255, g: 255, b: 255, a: 1 });
  assert.equal(parseColor("transparent")?.a, 0);
  assert.equal(parseColor("currentcolor"), null);
});

test("white text on a white field gets dark text; dark text on a dark field gets light text", () => {
  assert.equal(contrastFix(nearWhite, white), "dark");
  assert.equal(contrastFix(dark, darkBar && backdrop([{ color: darkBar, image: false }])), "light");
});

test("fields that already read well are left alone", () => {
  assert.equal(contrastFix(dark, white), null);
  assert.equal(contrastFix(nearWhite, backdrop([{ color: darkBar, image: false }])), null);
});

test("a transparent field takes the colour of what is under it", () => {
  const behind = backdrop([
    { color: parseColor("transparent"), image: false },
    { color: parseColor("rgba(255,255,255,0.97)"), image: false },
    { color: darkBar, image: false },
  ]);
  assert.equal(contrastFix(nearWhite, behind), "dark");
  // A photo or gradient with no solid colour on top: unknown, so nothing is changed.
  assert.equal(backdrop([{ color: parseColor("transparent"), image: true }]), null);
  assert.equal(contrastFix(nearWhite, null), null);
});

test("every kind of text field is covered, buttons and ticks are not", () => {
  for (const part of ["textarea", "select", "[role=combobox]", "[role=searchbox]", "[contenteditable='true']"]) assert.ok(FIELD_SELECTOR.includes(part), part);
  for (const skip of ["checkbox", "radio", "button", "submit"]) assert.ok(FIELD_SELECTOR.includes(`:not([type=${skip}])`), skip);
  assert.match(CONTRAST_CSS, /\[data-rp-contrast="dark"\] \{ color: #0c2e28 !important; -webkit-text-fill-color: #0c2e28 !important/);
  assert.match(CONTRAST_CSS, /\[data-rp-contrast="dark"\]::placeholder/);
});

test("the guard runs on every CRM screen, inside the working CRM frame and on the measurer portal", () => {
  const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
  assert.match(shell, /useEffect\(\(\) => guardFieldContrast\(document\), \[\]\)/);
  const field = readFileSync("app/field/layout.tsx", "utf8");
  assert.match(field, /<FieldContrastGuard \/>/);
  const guard = readFileSync("src/features/crm-shell/field-contrast.ts", "utf8");
  assert.match(guard, /frame\.contentDocument/);
  assert.match(guard, /guardFieldContrast\(inner\)/);
});

test("a frame between pages (no document element yet) or a broken document never throws", async () => {
  const { guardFieldContrast } = await import("./field-contrast");
  const view = { MutationObserver: class {}, setTimeout, clearTimeout, getComputedStyle: () => ({}) };
  const empty = { defaultView: view, documentElement: null, head: null } as unknown as Document;
  assert.equal(typeof guardFieldContrast(empty), "function");
  const broken = {
    defaultView: view,
    documentElement: {},
    head: null,
    getElementById: () => {
      throw new Error("detached");
    },
  } as unknown as Document;
  assert.doesNotThrow(() => guardFieldContrast(broken)());
});
