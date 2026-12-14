import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { legacyPageForSession } from "./page-cache";
import { directProjectExitHtml, singleEntryHtml, singleEntryTarget } from "./single-entry";

const route = readFileSync("app/legacy-crm/route.ts", "utf8");
const shell = readFileSync("src/features/crm-shell/shell.tsx", "utf8");
const SECTIONS = ["quickEntry", "inventory", "payroll", "servicePricing", "installerOps"];

/** Runs the page script as a browser would; returns where it sent the person (null = stayed). */
function open({ hash = "", search = "", framed = false, stored = {} as Record<string, string> }) {
  const script = /<script id="rolanpro-single-entry">([\s\S]*)<\/script>/.exec(singleEntryHtml(SECTIONS))?.[1] ?? "";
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
    sessionStorage: { getItem: (key: string) => store[key] ?? null, setItem: (key: string, value: string) => { store[key] = value; }, removeItem: (key: string) => { delete store[key]; } },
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
    ["#/section/team", "/crm/team"],
    ["#/section/payroll", "/crm/section/payroll"],
    ["#/service-pricing", "/crm/section/servicePricing"],
    ["#/installer-operations", "/crm/section/installerOps"],
    // The new frame has no such screen: the person stays in the working CRM.
    ["#/section/unknownThing", null],
    ["#/ai", null],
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

// Owner, 2026-12-11: «удали старый дизайн».
test("the previous look has no address: ?classic=1 opens the same screen as any other address", () => {
  const first = open({ search: "?classic=1" });
  assert.equal(first.moved, "/crm");
  assert.equal(first.attributes["data-rp-classic-entry"], undefined);
  const kept = open({ hash: "#/order/o1", stored: { "rolanpro-classic": "1" } });
  assert.equal(kept.moved, "/crm/projects/o1", "a tab that once chose the previous look is moved like any other");
  assert.equal(kept.attributes["data-rp-classic-entry"], undefined);
  assert.doesNotMatch(singleEntryHtml(SECTIONS), /data-rp-classic-entry|classic'\) === '1'/);
  // Owner, 2026-12-07: the menu of /crm no longer carries «Прежний интерфейс» or the push button.
  assert.doesNotMatch(shell, />Прежний интерфейс<|<PushToggle/);
});

test("only the owner and managers are moved, first thing in <head>, never while viewing as an employee", () => {
  assert.match(route, /const directProject = directCrmWorkspaceEnabled\(\) && request\.nextUrl\.searchParams\.get\("workspace"\) === "project";/);
  assert.match(route, /const directCheck = directProject && request\.nextUrl\.searchParams\.get\("check"\) === "1";/);
  assert.match(route, /const singleEntry = privilegedWorkspace && !session\.preview && !directCheck\s*\? singleEntryHtml\(/);
  assert.match(route, /const headUi = `\$\{singleEntry\}\$\{EMBED_FRAME_HEAD_HTML\}\$\{directProjectExit\}\$\{directProjectMenu\}\$\{CRM_THEME_HTML\}\$\{deviceViewUi\}`;\n\s*const \{ html: htmlWithCloudUi, etag \} = legacyPageForSession\(page, injectedUi, headUi\);/);
  assert.match(route, /const directProjectExit = privilegedWorkspace && !session\.preview && directProject && request\.nextUrl\.searchParams\.get\("check"\) !== "1"\s*\? directProjectExitHtml\(/);
  const page = { html: "<html><head><!--tokens--></head><body></body></html>", headStart: 12, bodyEnd: 38, hash: "h" };
  assert.equal(legacyPageForSession(page, "", "<!--entry-->").html.indexOf("<head><!--entry--><!--tokens-->"), 6);
});

// Owner, 2026-12-12: «я вошёл в проект с одного интерфейса, а вернулся в другой … у нас две CRM живут».
function openCard(hash: string, pending: boolean[] = [], view?: string) {
  const code = directProjectExitHtml(SECTIONS).replace(/<\/?script[^>]*>/g, "");
  const attrs: Record<string, string> = {};
  const moved: string[] = [];
  const listeners: Record<string, () => void> = {};
  const timers: Array<() => void> = [];
  const location = { hash, replace: (to: string) => { moved.push(to); } };
  const context = vm.createContext({
    window: { top: null as unknown, self: null as unknown, location, addEventListener: (name: string, fn: () => void) => { listeners[name] = fn; } },
    document: { documentElement: { setAttribute: (key: string, value: string) => { attrs[key] = value; } } },
    setTimeout: (fn: () => void) => { timers.push(fn); },
    Date,
    cloudHasPendingChanges: () => pending.shift() ?? false,
    state: view === undefined ? undefined : { view },
    history: { replaceState() {}, pushState() {} },
  });
  (context as any).window.top = (context as any).window.self = (context as any).window;
  vm.runInContext(code, context);
  const menu = (next: string) => { (context as any).state = { view: next }; location.hash = ""; (context as any).history.replaceState(null, "", "/legacy-crm?workspace=project"); const run = timers.splice(0); run.forEach((fn) => fn()); };
  return { attrs, moved, location, menu, change: (next: string) => { location.hash = next; listeners.hashchange?.(); }, tick: () => { const run = timers.splice(0); run.forEach((fn) => fn()); } };
}

test("the directly opened project card stays; leaving it returns to the same screen of /crm", () => {
  const card = openCard("#/order/o1");
  assert.deepEqual(card.moved, [], "the card itself is not moved");
  assert.equal(card.attrs["data-rp-boot"], undefined);
  card.change("#/order/o2");
  assert.deepEqual(card.moved, [], "another card opens in place");
  card.change("#/section/orders");
  assert.deepEqual(card.moved, ["/crm/projects"], "«← Проекты» returns to the list of /crm");
  assert.equal(card.attrs["data-rp-boot"], "1", "the working CRM's own list is not shown on the way");

  assert.deepEqual(openCard("#/section/clients").moved, ["/crm/clients"]);
  assert.deepEqual(openCard("").moved, ["/crm/projects"]);
  assert.deepEqual(openCard("#/section/" + SECTIONS[0]).moved, ["/crm/section/" + SECTIONS[0]]);
  assert.deepEqual(openCard("#/something-else").moved, [], "an address /crm does not have stays in place");

  // A menu item of the working CRM changes the screen without an address.
  const viaMenu = openCard("#/order/o1", [], "orderDetails");
  viaMenu.menu("clients");
  assert.deepEqual(viaMenu.moved, ["/crm/clients"]);
  const toSection = openCard("#/order/o1", [], "orderDetails");
  toSection.menu(SECTIONS[0]);
  assert.deepEqual(toSection.moved, ["/crm/section/" + SECTIONS[0]]);
  const toHome = openCard("#/order/o1", [], "orderDetails");
  toHome.menu("dashboard");
  assert.deepEqual(toHome.moved, ["/crm"]);
  const stillCard = openCard("#/order/o1", [], "orderDetails");
  stillCard.menu("orderDetails");
  assert.deepEqual(stillCard.moved, [], "the card with its address cleared is still the card");
});

test("leaving the card waits for the save in progress, so the last edit is not lost", () => {
  const card = openCard("#/order/o1", []);
  const saving = [true, true, false];
  const context = openCard("#/order/o1", saving);
  context.change("#/section/orders");
  assert.deepEqual(context.moved, [], "still saving");
  context.tick();
  assert.deepEqual(context.moved, [], "still saving");
  context.tick();
  assert.deepEqual(context.moved, ["/crm/projects"], "saved — now it leaves");
  assert.deepEqual(card.moved, []);
});
