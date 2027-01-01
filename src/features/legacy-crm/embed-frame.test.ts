import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readFileSync } from "node:fs";

import { EMBED_FRAME_CSS, EMBED_FRAME_HEAD_HTML, EMBED_FRAME_SCRIPT, EMBED_LOOK_CSS } from "./embed-frame";

function run(top: boolean, parentPath: string) {
  const attrs: Record<string, string> = {};
  const win: Record<string, unknown> = { parent: { location: { pathname: parentPath } } };
  win.self = win;
  win.top = top ? win : {};
  vm.runInNewContext(EMBED_FRAME_SCRIPT.replace(/<\/?script>/g, ""), {
    window: win,
    document: { documentElement: { setAttribute: (key: string, value: string) => { attrs[key] = value; } } },
  });
  return attrs["data-rp-embed"];
}

test("the working CRM steps aside only inside the new interface", () => {
  assert.equal(run(false, "/crm/section/leads"), "1");
  assert.equal(run(false, "/crm"), "1");
  assert.equal(run(true, "/crm"), undefined, "opened directly it stays as it was");
  assert.equal(run(false, "/crmx"), undefined);
  assert.equal(run(false, "/somewhere"), undefined);
});

test("every rule of the embedded mode is scoped to it", () => {
  for (const selector of EMBED_FRAME_CSS.split("}").map((rule) => rule.split("{")[0]).join(",").split(",").map((part) => part.trim()).filter(Boolean)) {
    assert.ok(selector.startsWith('html[data-rp-embed="1"]'), selector);
  }
  assert.ok(EMBED_FRAME_CSS.includes(".app-sidebar"));
  assert.ok(EMBED_FRAME_CSS.includes(".mobile-primary-nav"));
  assert.match(EMBED_FRAME_CSS, /html\[data-rp-embed="1"\] body \.app-shell \.app-topbar \{ display: none !important; \}/);
});

function runHead(top: boolean, parentPath: string, hash = "") {
  const attrs: Record<string, string> = {};
  const listeners: Record<string, () => void> = {};
  const timers: Array<() => void> = [];
  const win: Record<string, unknown> = { parent: { location: { pathname: parentPath } }, location: { hash } };
  win.self = win;
  win.top = top ? win : {};
  const script = /<script id="rolanpro-embed-frame-early-script">([\s\S]*?)<\/script>/.exec(EMBED_FRAME_HEAD_HTML)?.[1] ?? "";
  vm.runInNewContext(script, {
    window: win,
    setTimeout: (fn: () => void) => { timers.push(fn); return 0; },
    document: {
      addEventListener: (name: string, fn: () => void) => { listeners[name] = fn; },
      documentElement: {
        setAttribute: (key: string, value: string) => { attrs[key] = value; },
        removeAttribute: (key: string) => { delete attrs[key]; },
      },
    },
  });
  return { attrs, listeners, timers };
}

test("the old look never paints: the page is hidden from the first line of <head> until it is read in full", () => {
  const inside = runHead(false, "/crm/projects/abc");
  assert.equal(inside.attrs["data-rp-embed"], "1");
  assert.equal(inside.attrs["data-rp-boot"], "1", "nothing shows until the whole page, new look included, is read");
  inside.listeners.DOMContentLoaded?.();
  assert.equal(inside.attrs["data-rp-boot"], undefined, "shown once the page is read");
  assert.equal(inside.attrs["data-rp-embed"], "1");

  const stuck = runHead(false, "/crm");
  for (const fn of stuck.timers) fn();
  assert.equal(stuck.attrs["data-rp-boot"], undefined, "never hidden for good");

  assert.equal(runHead(false, "/crm/agent", "#/ai").attrs["data-rp-embed-ai"], "1");

  // Owner, 2026-12-11: a project card opens the working CRM directly (/legacy-crm?workspace=project), where
  // the previous look showed first and the new one arrived with the end of the page.
  const direct = runHead(true, "/legacy-crm");
  assert.deepEqual(direct.attrs, { "data-rp-boot": "1" }, "opened directly: hidden while loading, and no embed mode");
  direct.listeners.DOMContentLoaded?.();
  assert.deepEqual(direct.attrs, {}, "opened directly: shown once read, nothing else changed");
  const directStuck = runHead(true, "/legacy-crm");
  for (const fn of directStuck.timers) fn();
  assert.deepEqual(directStuck.attrs, {});
  assert.deepEqual(runHead(false, "/somewhere").attrs, { "data-rp-boot": "1" });

  assert.ok(EMBED_FRAME_HEAD_HTML.includes(EMBED_FRAME_CSS), "the menu is hidden by the same rules from the start");
  assert.match(EMBED_FRAME_HEAD_HTML, /html\[data-rp-boot="1"\] body \{ visibility: hidden !important; \}/);
});

test("the new look is added before the page is shown: every style layer sits in the page, the reveal waits for its end", () => {
  const route = readFileSync("app/legacy-crm/route.ts", "utf8");
  const body = /const injectedUi = `([^`]*)`/.exec(route)?.[1] ?? "";
  for (const layer of ["${DESIGN_THEME_HTML}", "${PULSE_THEME_HTML}", "${INTERFACE_LAYER_HTML}"]) assert.ok(body.includes(layer), layer);
  // DOMContentLoaded fires after everything before </body> is parsed, so the layers above are applied by then.
  assert.match(EMBED_FRAME_HEAD_HTML, /addEventListener\('DOMContentLoaded', show, \{ once: true \}\)/);
});

test("the early embed part goes into <head>, ahead of the working CRM's own script", () => {
  const route = readFileSync("app/legacy-crm/route.ts", "utf8");
  const head = /const headUi = `([^`]*)`/.exec(route)?.[1] ?? "";
  assert.ok(head.includes("${EMBED_FRAME_HEAD_HTML}"), head);
  assert.ok(head.indexOf("${EMBED_FRAME_HEAD_HTML}") < head.indexOf("${deviceViewUi}"));
});

test("shared field iframe keeps the document and dark measurer headings legible without the installer navigation palette", () => {
  assert.match(EMBED_LOOK_CSS, /data-rp-crm-theme="emerald".*role-measurer :is\(\.field-section-head h3, h3\[data-measurer-pay-head\], \.field-task-card h3\) \{[\s\S]*?color: #eaf7f1/);
  assert.match(EMBED_LOOK_CSS, /@media \(max-width: 767px\) \{[\s\S]*?role-measurer \.field-task-card h3 \{[\s\S]*?color: #14362f/);
  assert.match(EMBED_LOOK_CSS, /@media \(max-width: 767px\) \{[\s\S]*?:not\(\[data-rp-crm-theme="emerald"\]\).*role-measurer \.order-clean-topbar \.order-clean-heading \{[\s\S]*?color: #14362f/);
  assert.match(EMBED_LOOK_CSS, /role-installer \.order-clean-shell \.order-clean-stage-sub \{[\s\S]*?color: #475569/);
  assert.match(EMBED_LOOK_CSS, /role-installer \.tech-sheet \.tech-window > div:first-child \{[\s\S]*?background: #fff/);
  assert.match(EMBED_LOOK_CSS, /role-installer \.tech-sheet \.tech-window \.tag\[style\*="#d97706" i\] \{[\s\S]*?color: #92400e/);
  assert.match(EMBED_LOOK_CSS, /role-installer \.tech-sheet \.tech-window \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\)/);
});
