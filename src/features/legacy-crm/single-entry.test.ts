import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { legacyPageForSession } from "./page-cache";
import { singleEntryHtml, singleEntryTarget } from "./single-entry";

const route = readFileSync("app/legacy-crm/route.ts", "utf8");
const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
const SECTIONS = ["quickEntry", "inventory", "payroll", "servicePricing", "installerOps"];

/** Runs the page script as a browser would; returns where it sent the person (null = stayed). */
function open({ hash = "", search = "", framed = false, stored = {} as Record<string, string>, fixtureClassic = false }) {
  const script = /<script id="rolanpro-single-entry">([\s\S]*)<\/script>/.exec(singleEntryHtml(SECTIONS, fixtureClassic))?.[1] ?? "";
  let moved: string | null = null;
  const store = { ...stored };
  const attributes: Record<string, string> = {};
  const self = {} as Record<string, unknown>;
  const window = {
    self,
    top: framed ? {} : self,
    location: { hash, search, replace: (to: string) => { moved = to; } },
  };
  Object.assign(self, window);
  window.self = window as never;
  if (!framed) window.top = window as never;
  vm.runInNewContext(script, {
    window,
    URLSearchParams,
    document: { documentElement: { setAttribute: (name: string, value: string) => { attributes[name] = value; } } },
    sessionStorage: { getItem: (key: string) => store[key] ?? null, removeItem: (key: string) => { delete store[key]; } },
  });
  return { moved, store, attributes };
}

// Owner, 2026-12-02: «куда делось всё … у нас две сущности или что».
test("the office opening /legacy-crm as a page lands on the same screen of /crm", () => {
  const cases: Array<[string, string | null]> = [
    ["", "/crm"],
    ["#", "/crm"],
    ["#/", "/crm"],
    ["#/order/o123abc", "/crm/projects/o123abc"],
    ["#/section/orders", "/crm/projects"],
    ["#/section/leads", "/crm/leads"],
    ["#/section/calendar", "/crm/calendar"],
    ["#/section/clients", "/crm/clients"],
    ["#/section/tasks", "/crm/tasks"],
    ["#/section/quickEntry", "/crm/section/quickEntry"],
    ["#/section/inventory", "/crm/inventory"],
    ["#/service-pricing", "/crm/section/servicePricing"],
    ["#/installer-operations", "/crm/section/installerOps"],
    // The new frame has no such screen: the person stays in the working CRM.
    ["#/section/unknownThing", null],
    ["#/ai", "/crm/agent"],
    ["#/new-project", "/crm/section/newProject"],
    ["#/inbox", "/crm/section/inbox"],
    ["#/notifications", "/crm/section/notifications"],
    ["#/order/a/b", null],
  ];
  for (const [hash, target] of cases) {
    assert.equal(singleEntryTarget(hash, SECTIONS), target, hash);
    assert.equal(open({ hash }).moved, target, `page script: ${hash}`);
  }
});

test("the working CRM inside the new frame is never moved", () => {
  assert.equal(open({ hash: "", framed: true }).moved, null);
  assert.equal(open({ hash: "#/order/o1", framed: true }).moved, null);
});

test("old-style bookmarks stay in unified CRM; only disposable fixtures can open classic", () => {
  const office = open({ search: "?classic=1", hash: "#/order/o1" });
  assert.equal(office.moved, "/crm/projects/o1");
  assert.equal(office.attributes["data-rp-classic-entry"], undefined);
  const first = open({ search: "?classic=1", fixtureClassic: true });
  assert.equal(first.moved, null);
  assert.equal(first.store["rolanpro-classic"], undefined);
  assert.equal(first.attributes["data-rp-classic-entry"], "1");
  const next = open({ hash: "#/order/o1", stored: {"rolanpro-classic":"1"} });
  assert.equal(next.moved, "/crm/projects/o1");
  assert.equal(next.store["rolanpro-classic"], undefined);
  const directBookmark = open({ search: "?workspace=project", hash: "#/order/o1" });
  assert.equal(directBookmark.moved, "/crm/projects/o1");
  assert.equal(open({ search: "?classic=1", framed: true }).attributes["data-rp-classic-entry"], undefined);
  // Owner, 2026-12-07: the menu of /crm no longer carries «Прежний интерфейс» or the push button.
  assert.doesNotMatch(shell, />Прежний интерфейс<|<PushToggle/);
});

test("only the owner and managers are moved, first thing in <head>, never while viewing as an employee", () => {
  assert.doesNotMatch(readFileSync("app/crm/projects/[projectId]/page.tsx", "utf8"), /redirect\(|workingUiAddress/);
  assert.match(route, /const singleEntry = privilegedWorkspace && !session\.preview\s*\? singleEntryHtml\(/);
  assert.match(route, /const headUi = `\$\{singleEntry\}\$\{CRM_THEME_HTML\}\$\{EMBED_FRAME_HEAD\}\$\{deviceViewUi\}`;\n\s*const \{ html: htmlWithCloudUi, etag \} = legacyPageForSession\(page, injectedUi, headUi\);/);
  const page = { html: "<html><head><!--tokens--></head><body></body></html>", headStart: 12, bodyEnd: 38, hash: "h" };
  assert.equal(legacyPageForSession(page, "", "<!--entry-->").html.indexOf("<head><!--entry--><!--tokens-->"), 6);
});
