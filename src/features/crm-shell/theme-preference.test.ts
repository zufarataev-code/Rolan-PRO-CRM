import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { LIVING_GLASS_CSS } from "../legacy-crm/living-glass";
import { CRM_THEME_ATTRIBUTE, CRM_THEME_CHANGE, CRM_THEME_KEY, CRM_THEME_SCRIPT, CRM_THEME_TOGGLE } from "./theme-preference";

function openDocument(values: Map<string, string>, storageBlocked = false) {
  const attrs = new Map<string, string>();
  const window = new EventTarget() as EventTarget & { localStorage: Storage };
  Object.defineProperty(window, "localStorage", {
    get() {
      if (storageBlocked) throw new Error("Storage disabled");
      return {
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
      };
    },
  });
  let notifications = 0;
  window.addEventListener(CRM_THEME_CHANGE, () => { notifications += 1; });
  let redraw = () => {};
  vm.runInNewContext(CRM_THEME_SCRIPT, {
    window,
    Event,
    MutationObserver: class {
      constructor(callback: () => void) { redraw = callback; }
      observe() {}
    },
    document: { documentElement: { setAttribute: attrs.set.bind(attrs), getAttribute: attrs.get.bind(attrs) } },
  });
  return {
    theme: () => attrs.get(CRM_THEME_ATTRIBUTE),
    notifications: () => notifications,
    click: () => window.dispatchEvent(new Event(CRM_THEME_TOGGLE)),
    storage: (key: string | null) => window.dispatchEvent(Object.assign(new Event("storage"), { key })),
    restore: () => window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })),
    dropAttribute: () => { attrs.delete(CRM_THEME_ATTRIBUTE); redraw(); },
  };
}

test("the approved daylight palette is the fallback for a new or invalid saved preference", () => {
  assert.equal(openDocument(new Map()).theme(), "light");
  assert.equal(openDocument(new Map([[CRM_THEME_KEY, "anything else"]])).theme(), "light");
});

test("one preference applies before paint, persists on reload and synchronizes open frames without loops", () => {
  const store = new Map<string, string>();
  const main = openDocument(store);
  const frame = openDocument(store);
  main.click();
  assert.equal(main.theme(), "emerald");
  assert.equal(store.get(CRM_THEME_KEY), "emerald");
  assert.equal(openDocument(store).theme(), "emerald");
  frame.storage("unrelated");
  assert.equal(frame.theme(), "light");
  frame.storage(CRM_THEME_KEY);
  frame.storage(CRM_THEME_KEY);
  assert.equal(frame.theme(), "emerald");
  assert.equal(main.notifications(), 1);
  assert.equal(frame.notifications(), 1);
  frame.click();
  main.storage(CRM_THEME_KEY);
  assert.equal(main.theme(), "light");
  assert.equal(store.get(CRM_THEME_KEY), "light");
  store.delete(CRM_THEME_KEY);
  main.storage(null);
  assert.equal(main.theme(), "light");
});

test("a redraw that drops the theme attribute puts the saved choice back", () => {
  const open = openDocument(new Map([[CRM_THEME_KEY, "emerald"]]));
  assert.equal(open.theme(), "emerald");
  open.dropAttribute();
  assert.equal(open.theme(), "emerald");
  assert.equal(open.notifications(), 1);
});

test("bfcache and a browser with blocked storage retain a working switch", () => {
  const store = new Map([[CRM_THEME_KEY, "light"]]);
  const open = openDocument(store);
  store.set(CRM_THEME_KEY, "emerald");
  open.restore();
  assert.equal(open.theme(), "emerald");

  const privateView = openDocument(store, true);
  assert.equal(privateView.theme(), "light");
  privateView.click();
  privateView.restore();
  assert.equal(privateView.theme(), "emerald");
  assert.equal(privateView.notifications(), 1);
});

test("React and legacy use the same pre-paint runner and preserve the explicit legacy escape hatch", () => {
  assert.match(readFileSync("app/layout.tsx", "utf8"), /<head><script id="rolanpro-crm-theme"[^>]+CRM_THEME_SCRIPT/);
  assert.match(readFileSync("app/legacy-crm/route.ts", "utf8"), /const headUi = `\$\{singleEntry\}\$\{installerEntry\}\$\{EMBED_FRAME_HEAD_HTML\}\$\{directProjectExit\}\$\{directProjectMenu\}\$\{CRM_THEME_HTML\}/);
  assert.match(LIVING_GLASS_CSS, /html:not\(\[data-rp-classic-entry\]\):is\(\[data-rp-embed="1"\], :not\(\[data-rp-style="classic"\]\)\)/);
});

test("both palettes use the same coastal asset, cover signed-in roles, and leave print and public documents separate", () => {
  const styles = readFileSync("styles/living-glass.css", "utf8");
  assert.equal((styles.match(/crm-panoramic-reference\.webp/g) ?? []).length, 2);
  assert.match(styles, /html\[data-rp-crm-theme="emerald"\] :is\(\.rp-crm, \.rp-field, \.rp-glass-route\)/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(LIVING_GLASS_CSS, /\.role-owner, \.role-manager, \.role-measurer, \.role-installer/);
  assert.match(LIVING_GLASS_CSS, /\[data-rp-crm-theme="emerald"\]\[data-rp-embed="1"\][^{}]+\{ color-scheme: dark; \}/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content \.pdf-document \{\s*color-scheme: light;/);
});
