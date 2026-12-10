import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { readFileSync } from "node:fs";

import { EMBED_FRAME_CSS, EMBED_FRAME_HEAD_HTML, EMBED_FRAME_SCRIPT } from "./embed-frame";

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

test("inside /crm the old menu and the old look never paint: embed mode is set from the first line of <head>", () => {
  const inside = runHead(false, "/crm/projects/abc");
  assert.equal(inside.attrs["data-rp-embed"], "1");
  assert.equal(inside.attrs["data-rp-embed-boot"], "1", "nothing shows until the whole page, new look included, is read");
  inside.listeners.DOMContentLoaded?.();
  assert.equal(inside.attrs["data-rp-embed-boot"], undefined, "shown once the page is read");
  assert.equal(inside.attrs["data-rp-embed"], "1");

  const stuck = runHead(false, "/crm");
  for (const fn of stuck.timers) fn();
  assert.equal(stuck.attrs["data-rp-embed-boot"], undefined, "never hidden for good");

  assert.equal(runHead(false, "/crm/agent", "#/ai").attrs["data-rp-embed-ai"], "1");
  assert.deepEqual(runHead(true, "/crm").attrs, {}, "opened directly it stays as it was");
  assert.deepEqual(runHead(false, "/somewhere").attrs, {});
  assert.ok(EMBED_FRAME_HEAD_HTML.includes(EMBED_FRAME_CSS), "the menu is hidden by the same rules from the start");
  assert.match(EMBED_FRAME_HEAD_HTML, /html\[data-rp-embed-boot="1"\] body \{ visibility: hidden !important; \}/);
});

test("the early embed part goes into <head>, ahead of the working CRM's own script", () => {
  const route = readFileSync("app/legacy-crm/route.ts", "utf8");
  const head = /const headUi = `([^`]*)`/.exec(route)?.[1] ?? "";
  assert.ok(head.includes("${EMBED_FRAME_HEAD_HTML}"), head);
  assert.ok(head.indexOf("${EMBED_FRAME_HEAD_HTML}") < head.indexOf("${deviceViewUi}"));
});
