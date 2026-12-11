import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { INTERFACE_LAYER_CSS, INTERFACE_LAYER_HTML, INTERFACE_LAYER_SCRIPT } from "./interface-layer";
import { LIVING_GLASS_HTML } from "./living-glass";
import { PULSE_THEME_CSS, PULSE_THEME_HTML } from "./pulse-theme";

const route = readFileSync("app/legacy-crm/route.ts", "utf8");

// Owner, 2026-11-17: the «Кабинет проекта» example is how the whole CRM must
// look — one layer for every tab, our logic untouched, nothing removed.
test("the interface layer is injected last, after the canvas and «Пульс» themes", () => {
  assert.match(route, /import \{ INTERFACE_LAYER_HTML \} from "@\/features\/legacy-crm\/interface-layer";/);
  assert.match(route, /const injectedUi = `\$\{DESIGN_THEME_HTML\}\$\{googleMapsBootstrapPatch\}[^`]*\$\{PULSE_THEME_HTML\}[^`]*\$\{INTERFACE_LAYER_HTML\}`;/);
  assert.match(INTERFACE_LAYER_HTML, /<style id="rolanpro-interface-layer">/);
  assert.ok(INTERFACE_LAYER_HTML.includes(`</style>${LIVING_GLASS_HTML}`));
  assert.equal(PULSE_THEME_HTML, `<style id="rolanpro-pulse-theme">${PULSE_THEME_CSS}</style>`);
});

test("it is presentation only: nothing is hidden and layout grids are not touched", () => {
  const hidden = [...INTERFACE_LAYER_CSS.matchAll(/([^{}]+)\{[^{}]*display:\s*none[^{}]*\}/g)].map((match) => match[1].trim());
  // Only decorative stripes of the old menu and the switch in a collapsed menu.
  assert.deepEqual(hidden.map((selector) => selector.replace(/\s+/g, " ")), [
    'html:not([data-rp-style="classic"]) body .app-shell .app-sidebar::before, html:not([data-rp-style="classic"]) body .app-shell .app-sidebar::after',
    ".sidebar-collapsed .rolanpro-style-toggle",
  ]);
  assert.doesNotMatch(INTERFACE_LAYER_CSS, /grid-template-columns|position:\s*(fixed|absolute)|visibility:\s*hidden/);
});

test("every look rule switches off with «Прежний стиль»; meaning colours are left alone", () => {
  const rules = INTERFACE_LAYER_CSS.split("}").map((rule) => rule.split("{")[0].replace(/\/\*[\s\S]*?\*\//g, "").trim()).filter(Boolean);
  for (const selectors of rules) {
    for (const selector of selectors.split(/,\n/).map((item) => item.trim())) {
      assert.ok(selector.startsWith('html:not([data-rp-style="classic"])') || /^\.(rolanpro-style-toggle|sidebar-collapsed)/.test(selector), selector);
    }
  }
  // Status chips keep their tints: only the solid brand blue is re-coloured.
  assert.doesNotMatch(INTERFACE_LAYER_CSS, /\.(bg|text)-(blue|green|amber|purple|red|sky)-(50|100|200)\b/);
});

test("the old-interface choice is cleared, and the sidebar no longer gets a version switch", () => {
  const code = INTERFACE_LAYER_SCRIPT.replace(/<\/?script>/g, "");
  const attrs: Record<string, string> = { "data-rp-style": "classic", "data-rp-crm-theme": "emerald" };
  const store: Record<string, string> = { rp_style_panorama_v1: "classic", "rolan-pro.crm-theme": "emerald" };
  vm.runInNewContext(code, {
    localStorage: { removeItem: (key: string) => { delete store[key]; } },
    document: { documentElement: { removeAttribute: (key: string) => { delete attrs[key]; } } },
  });
  assert.equal(attrs["data-rp-style"], undefined);
  assert.equal(store.rp_style_panorama_v1, undefined);
  assert.equal(attrs["data-rp-crm-theme"], "emerald");
  assert.equal(store["rolan-pro.crm-theme"], "emerald");
  assert.doesNotMatch(INTERFACE_LAYER_SCRIPT, /Новый интерфейс|Прежний стиль|createElement|appendChild/);
});
