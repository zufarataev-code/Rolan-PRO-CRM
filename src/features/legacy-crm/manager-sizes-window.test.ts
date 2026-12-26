import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { EMBED_FRAME_SCRIPT } from "./embed-frame";

// Owner, 2026-12-26: the window where the manager types the client's sizes opens on the whole screen, the next size is
// typed at once, and ten and more windows are seen together, each with its own small drawing.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is in the page`);
  return html.slice(start, html.indexOf("\n}", start) + 2);
};

test("the manager's form is its own screen; the measurer keeps the measurement module", () => {
  const modal = fn("renderManagerMeasureModal");
  assert.match(modal, /\$\{wide && clientSizes \? managerClientSizesHtml\(oid, o\) : `<div class="manager-measure-header">/);
  const screen = fn("managerClientSizesHtml");
  for (const part of ["managerMeasureDirectionsHtml(oid, o,", "projectFilmBarHtml(o, scopeKey", "returnToProjectDirectionWindow()", "closeModal()",
    "managerRoomPresetChipsHtml(oid, o)", "managerNewWindowHtml(oid, o, room", "managerWindowServicesBarHtml(oid, o)", "managerMeasureFooterActionHtml(o)", "Всё сохраняется само"]) {
    assert.ok(screen.includes(part), `the screen keeps ${part}`);
  }
  // One window opens with the same card the measurer has, so nothing a window can do was lost.
  assert.match(fn("managerClientPanelHtml"), /managerWindowCardHtml\(oid, o, r, list\[index\], index, managerRoomScopeKey\(o, r\.id\), true\)/);
  assert.match(fn("managerClientPanelHtml"), /managerRoomHeadHtml\(oid, o, r, scopeKey\)/);
});

// Owner, 2026-12-26: «когда я открываю внести замер, оно должно открываться на весь экран… это касается компьютерной
// версии. Телефон пока не трогай».
test("every way into the measurement draws one window: the whole screen on a computer, the old window on a phone", () => {
  const modal = fn("renderManagerMeasureModal");
  assert.match(modal, /const wide = typeof managerSizesDesktop === 'function' && managerSizesDesktop\(\);/);
  assert.match(modal, /manager-measure-backdrop \$\{wide \? 'mm-full-backdrop' : ''\}/, "the role does not decide it");
  assert.match(modal, /manager-measure-modal \$\{wide \? 'mm-full' : ''\} \$\{wide && clientSizes \? 'mm-client-sizes' : ''\}/);
  assert.match(fn("openMeasurerV25ForOrder"), /openManagerMeasureModal\(oid\);/, "the measurer's button opens the same window");
  const pages = [html, ...["production-stages.js", "project-cabinet.js"].map((name) => readFileSync(`private/legacy/${name}`, "utf8"))].join("\n");
  assert.equal(pages.match(/class="[^"]*manager-measure-backdrop/g)?.length, 1, "one renderer draws the window for every button and every redraw");

  const desktop = (width: number) => {
    const ctx = vm.createContext({ window: { matchMedia: (query: string) => ({ matches: width >= Number(/min-width: (\d+)px/.exec(query)![1]) }) } });
    vm.runInContext(`${/const MANAGER_SIZES_DESKTOP = .*;/.exec(html)![0]}\n${fn("managerSizesDesktop")}`, ctx);
    return vm.runInContext("managerSizesDesktop()", ctx) as boolean;
  };
  assert.deepEqual([390, 932, 1280, 1366, 1920].map(desktop), [false, false, true, true, true], "a phone turned on its side is still a phone");
});

type Win = { id: string; width: number; height: number; qty?: number; sizePlaceholder?: unknown };
function setup(rooms: { id: string; name: string; windows: Win[] }[], fields: Record<string, string>) {
  const focused: string[] = [];
  const marked: string[] = [];
  const nodes = Object.fromEntries(Object.entries(fields).map(([key, value]) => [`mm-new-${key}`, {
    value, focus: () => { focused.push(key); }, classList: { add: () => { marked.push(key); }, remove: () => undefined },
  }]));
  const order = { id: "o1", measurements: { rooms } };
  const calls: string[] = [];
  let next = 0;
  const ctx = vm.createContext({
    state: {} as Record<string, unknown>,
    db: { settings: { inputUnits: "inches" } },
    document: { getElementById: (id: string) => nodes[id] ?? null },
    window: { matchMedia: () => ({ matches: false }) },
    getOrder: () => order,
    getCatalogItem: () => null,
    uid: () => `n${++next}`,
    measureInputToMm: (value: string) => Math.round((Number.parseFloat(value) || 0) * 25.4),
    managerActiveMeasureScope: () => "solar_film",
    managerActiveRoom: () => rooms[0] ?? null,
    managerRoomCatalogId: () => "",
    managerRoomScopeKey: () => "solar_film",
    managerRoomAddKindValue: () => "window",
    managerRoomAddTypeValue: () => "single_hung",
    managerObjectKindInfo: () => ({ key: "window" }),
    managerWindowDefaults: () => ({ id: `w${++next}`, width: 1000, height: 1000, qty: 1, sizePlaceholder: { width: true, height: true } }),
    defaultCatalogIdForOrder: () => null,
    roomTermsForOrder: () => ({ defaultName: "Комната" }),
    orderMeasureScope: () => "solar_film",
    invalidateProjectEstimate: () => undefined,
    syncWindowPanelsForType: () => undefined,
    syncSmartWindowPlan: () => undefined,
    save: () => { calls.push("save"); },
    refreshManagerMeasureModal: () => { calls.push(`draw after focus on ${focused.at(-1)}`); },
    managerClientShow: () => undefined,
  });
  vm.runInContext([fn("managerCreateRoom"), fn("managerPushNewWindow"), fn("managerQuickAddWindow")].join("\n"), ctx);
  return { ctx, order, focused, marked, calls };
}

test("width and height add a window at once, and the cursor is back in the width before the redraw", () => {
  const { ctx, order, calls } = setup([{ id: "r1", name: "Кухня", windows: [] }], { width: "36", height: "60", qty: "2" });
  ctx.managerQuickAddWindow("o1");
  const [added] = order.measurements.rooms[0].windows;
  assert.deepEqual([added.width, added.height, added.qty], [914, 1524, 2]);
  assert.equal(added.sizePlaceholder, undefined, "a typed size is not a placeholder");
  assert.deepEqual(calls, ["save", "draw after focus on width"]);
});

test("without a room the first one is made; without a size nothing is added and the empty field is shown", () => {
  const first = setup([], { width: "30", height: "40", qty: "" });
  first.ctx.managerQuickAddWindow("o1");
  assert.equal(first.order.measurements.rooms.length, 1);
  assert.equal(first.order.measurements.rooms[0].name, "Комната 1");
  assert.equal(first.order.measurements.rooms[0].windows.length, 1);

  const half = setup([{ id: "r1", name: "Кухня", windows: [] }], { width: "30", height: "", qty: "1" });
  half.ctx.managerQuickAddWindow("o1");
  assert.equal(half.order.measurements.rooms[0].windows.length, 0);
  assert.deepEqual([half.marked, half.focused, half.calls], [["height"], ["height"], []]);
});

test("the drawings fill their cards: the largest whole, a small one smaller but still seen", () => {
  const ctx = vm.createContext({ windowSVG: () => "<svg></svg>" });
  vm.runInContext(fn("managerWindowPictures"), ctx);
  const large = { id: "a", width: 2000, height: 1000 };
  const small = { id: "b", width: 500, height: 1000 };
  const part = (list: unknown[], w: unknown) => {
    const [width, height] = (ctx.managerWindowPictures(list)(w) as string).match(/width:(\d+)%;height:(\d+)%/)!.slice(1).map(Number);
    assert.equal(width, height, "the drawing itself keeps the proportions");
    return width;
  };
  assert.equal(part([large, small], large), 100);
  assert.equal(part([large, small], small), 81);
  assert.ok(part([large, { id: "c", width: 100, height: 100 }], { id: "c", width: 100, height: 100 }) >= 62);
  assert.equal(part([], small), 100, "the window being typed fills its box");
});

test("inside the shell the open window covers the menu and the bars, and gives them back when it closes", () => {
  const marks = new Set<string>();
  const box = { hasAttribute: (name: string) => marks.has(name), toggleAttribute: (name: string, on: boolean) => { if (on) marks.add(name); else marks.delete(name); } };
  let open = false;
  let changed: () => void = () => undefined;
  const window: Record<string, unknown> = { frameElement: { parentElement: box } };
  window.self = window;
  window.top = {};
  window.parent = { location: { pathname: "/crm/projects/1" } };
  const context = vm.createContext({
    window,
    document: { documentElement: { setAttribute: () => undefined }, body: {}, querySelector: (query: string) => (open && query === ".mm-full-backdrop" ? {} : null), addEventListener: () => undefined },
    MutationObserver: class { constructor(callback: () => void) { changed = callback; } observe() { return undefined; } },
  });
  try { vm.runInContext(EMBED_FRAME_SCRIPT.replace(/<\/?script[^>]*>/g, ""), context); } catch { /* the rest of the bridge needs a real page */ }
  open = true; changed();
  assert.ok(marks.has("data-rp-full"));
  open = false; changed();
  assert.ok(!marks.has("data-rp-full"));
  assert.match(readFileSync("app/crm/crm.css", "utf8"), /\.rp-crm-working-section\.is-shown\[data-rp-full\] \{\s+inset: 0 !important;\s+z-index: 45 !important;/);
});
