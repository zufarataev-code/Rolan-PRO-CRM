import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { EMBED_FRAME_SCRIPT } from "./embed-frame";

// Owner, 2026-12-26: the window where the manager types the client's sizes opens on the whole screen, the next size is
// typed at once, and ten and more windows are seen together. The same day: «окно, дверь, скайлайт, снизу тип… добавить
// окно, и в один ряд идёт окно, ширина, высота, плёнка, эскиз»; the drawing itself belongs to the work order.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} is in the page`);
  return html.slice(start, html.indexOf("\n}", start) + 2);
};

test("one screen on a computer for the manager, the owner and the measurer; the phone keeps its window", () => {
  const modal = fn("renderManagerMeasureModal");
  assert.match(modal, /\$\{wide \? managerClientSizesHtml\(oid, o, clientSizes\) : `<div class="measure-visit-returnbar"/);
  const screen = fn("managerClientSizesHtml");
  for (const part of ["managerMeasureDirectionsHtml(oid, o,", "projectFilmBarHtml(o, scopeKey", "data-measure-back-project", "managerMeasureBackToProject(", "returnToProjectDirectionWindow()", "closeModal()",
    "managerNewWindowHtml(oid, o, managerActiveRoom(o), scopeKey)", "managerWindowRowHtml(oid, o, r, w, ++number, clientSizes)", "managerWindowServicesBarHtml(oid, o)", "managerMeasureFooterActionHtml(o)", "Всё сохраняется само"]) {
    assert.ok(screen.includes(part), `the screen keeps ${part}`);
  }
  // One window opens with the same card the measurer has, so nothing a window can do was lost.
  assert.match(fn("managerClientPanelHtml"), /managerWindowCardHtml\(oid, o, r, list\[index\], index, managerRoomScopeKey\(o, r\.id\), clientSizes\)/);
  assert.match(fn("managerClientPanelHtml"), /managerRoomHeadHtml\(oid, o, r, scopeKey\)/);
});

test("the measurer's screen differs by the title, the exact sizes, the on-site fields on «Ещё» and the last button", () => {
  const screen = fn("managerClientSizesHtml");
  assert.match(screen, /\$\{clientSizes \? 'Размеры от клиента' : 'Замер объекта'\}/);
  assert.match(screen, /\$\{clientSizes \? '' : plaudMeasureBlockHtml\(o\) \+ measureCaptureHtml\(o\) \+ projectFilmOnSiteVariantsHtml\(o\)\}/);
  assert.match(screen, /!clientSizes && managerConfirmableWindows\(o\)\.length \?[^\n]*openManagerConfirmAllWindowMeasurements[^\n]*Подтвердить точные размеры/);
  // Nothing on site is hidden by the phone's «Поля»: on a computer every field stands on «Ещё».
  assert.match(fn("renderManagerMeasureModal"), /measureHiddenClasses === 'function' && \(!wide \|\| clientSizes\) \?/);
  assert.match(fn("managerWindowCardHtml"), /manager-window-technical" \$\{inPanel && !clientSizes \? 'open' : ''\}/);
  assert.match(fn("managerClientPanelHtml"), /if \(scopeKey === 'smart_film'\) body \+= managerSmartRoomFieldsHtml\(oid, r\);/);

  const ctx = vm.createContext({ orderMeasureScope: () => "solar_film", managerSolarAccessOption: (key: string) => key === "ladder" ? {} : null });
  vm.runInContext(fn("managerSolarWindowGaps"), ctx);
  const gaps = (win: object) => { ctx.win = win; return [...vm.runInContext("managerSolarWindowGaps({}, win)", ctx) as string[]]; };
  assert.equal(gaps({}).length, 4, "«Ещё · 4» on a window nobody has looked at");
  assert.deepEqual(gaps({ glassType: "Single", orientation: "S", side: "in" }), ["выберите доступ и высоту"]);
  assert.deepEqual(gaps({ glassType: "Single", orientation: "S", side: "in", access: "ladder" }), []);
  assert.deepEqual(gaps({ measureScope: "smart_film" }), [], "another film does not ask for them");
});

// Owner, 2026-12-26: «когда я открываю внести замер, оно должно открываться на весь экран… это касается компьютерной
// версии. Телефон пока не трогай».
test("every way into the measurement draws one window: the whole screen on a computer, the old window on a phone", () => {
  const modal = fn("renderManagerMeasureModal");
  assert.match(modal, /const wide = typeof managerSizesDesktop === 'function' && managerSizesDesktop\(\);/);
  assert.match(modal, /manager-measure-backdrop \$\{wide \? 'mm-full-backdrop' : ''\}/, "the role does not decide it");
  assert.match(modal, /manager-measure-modal \$\{wide \? 'mm-full mm-client-sizes' : 'mm-v2-on'\}/);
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

type Win = { id: string; width: number; height: number; qty?: number; sizePlaceholder?: unknown; cutWidth?: number; measureScope?: string; offeringId?: string };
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
    inches_to_mm: (inch: number) => inch * 25.4,
    parseWindowQty: (raw: unknown, opts?: { blank?: string }) => {
      const text = String(raw ?? "").trim();
      if (text === "") return opts?.blank === "zero" ? 0 : "";
      const n = parseInt(text, 10);
      return Number.isFinite(n) ? n : 0;
    },
    measureRememberWindowCut: (w: Win) => { w.cutWidth = w.width + 25.4; },
    managerRememberedFilmId: () => "",
    managerMobileWindowKey: (...ids: string[]) => ids.join(":"),
    managerActiveMeasureScope: () => "solar_film",
    managerActiveOffering: () => null as { id: string } | null,
    managerActiveRoom: () => rooms[0] ?? null,
    managerRoomCatalogId: () => "",
    managerRoomScopeKey: () => "solar_film",
    managerRoomAddKindValue: () => "window",
    managerRoomAddTypeValue: () => "single_hung",
    managerObjectKindInfo: () => ({ key: "window" }),
    managerObjectKindForWindow: () => "window",
    managerWindowDefaults: () => ({ id: `w${++next}`, width: 1000, height: 1000, qty: 1, sizePlaceholder: { width: true, height: true } }),
    defaultCatalogIdForOrder: () => null,
    roomTermsForOrder: () => ({ defaultName: "Комната" }),
    orderMeasureScope: () => "solar_film",
    invalidateProjectEstimate: () => undefined,
    syncWindowPanelsForType: () => undefined,
    syncSmartWindowPlan: () => undefined,
    save: () => { calls.push("save"); },
    refreshManagerMeasureModal: () => { calls.push(`draw after focus on ${focused.at(-1)}`); },
    renderNow: () => { calls.push("drawn at once"); },
    managerClientShow: () => undefined,
  });
  vm.runInContext([fn("measureParseSize"), fn("measureInputToMm"), fn("managerCreateRoom"), fn("managerPushNewWindow"), fn("managerQuickAddWindow")].join("\n"), ctx);
  return { ctx, order, focused, marked, calls };
}

test("width and height add a window at once, and the cursor is back in the width before the redraw", () => {
  const { ctx, order, calls } = setup([{ id: "r1", name: "Кухня", windows: [] }], { width: "36", height: "60", qty: "2" });
  ctx.managerQuickAddWindow("o1");
  const [added] = order.measurements.rooms[0].windows;
  assert.deepEqual([added.width, added.height, added.qty], [914.4, 1524, 2]);
  assert.equal(added.sizePlaceholder, undefined, "a typed size is not a placeholder");
  assert.equal(added.cutWidth, 939.8, "the cut follows the size, as it does on the phone");
  assert.deepEqual(calls, ["save", "draw after focus on width", "drawn at once"], "a redraw a frame later would lose the next digits");
});

test("the empty line left from an earlier visit takes the first size; one just added stays beside it", () => {
  const empty = () => [{ id: "r1", name: "Кухня", windows: [{ id: "old", width: 1016, height: 1778, qty: 1, sizePlaceholder: { width: true, height: true } }] }];
  const later = setup(empty(), { width: "36", height: "60", qty: "1" });
  later.ctx.managerQuickAddWindow("o1");
  later.ctx.managerQuickAddWindow("o1");
  assert.deepEqual(later.order.measurements.rooms[0].windows.map((w) => [w.id === "old", w.width, w.sizePlaceholder]), [[true, 914.4, undefined], [false, 914.4, undefined]]);
  const now = setup(empty(), { width: "36", height: "60", qty: "1" });
  now.ctx.state._mmLastAdded = "old";
  now.ctx.managerQuickAddWindow("o1");
  assert.equal(now.order.measurements.rooms[0].windows.length, 2);
});

test("an empty line of another direction or service is left alone: the size goes to what is on the screen", () => {
  const add = (line: Partial<Win>, service: { id: string } | null) => {
    const { ctx, order } = setup([{ id: "r1", name: "Кухня", windows: [{ id: "old", width: 1016, height: 1778, qty: 1, sizePlaceholder: { width: true, height: true }, ...line }] }], { width: "36", height: "60", qty: "1" });
    ctx.managerActiveOffering = () => service;
    ctx.managerQuickAddWindow("o1");
    return order.measurements.rooms[0].windows.map((w) => w.width);
  };
  assert.deepEqual(add({ measureScope: "safety_film" }, null), [1016, 914.4], "another direction");
  assert.deepEqual(add({ measureScope: "solar_film", offeringId: "ceramic" }, { id: "magnetron" }), [1016, 914.4], "another service");
  assert.deepEqual(add({ measureScope: "solar_film", offeringId: "magnetron" }, { id: "magnetron" }), [914.4], "its own service");
  assert.deepEqual(add({ measureScope: "solar_film" }, { id: "magnetron" }), [914.4], "a line with no service yet");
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

test("a tape fraction or feet is a size on the computer too; what can't be read is not, however it begins", () => {
  const add = (width: string) => {
    const made = setup([{ id: "r1", name: "Кухня", windows: [] }], { width, height: "60", qty: "1" });
    made.ctx.managerQuickAddWindow("o1");
    return [made.order.measurements.rooms[0].windows.map((w) => w.width), made.marked];
  };
  assert.deepEqual(add("36 1/2"), [[927.1], []]);
  assert.deepEqual(add("3' 6\""), [[1066.8], []]);
  assert.deepEqual(add("36,5"), [[927.1], []]);
  assert.deepEqual(add("36 на 40"), [[], ["width"]]);
  assert.match(fn("managerNewWindowHtml"), /id="mm-new-\$\{key\}" type="text" inputmode="decimal"/);
});

test("a size corrected in the line: a fraction is saved, and what can't be read leaves the window's own size in sight", () => {
  const saved: string[] = [];
  const said: string[] = [];
  const ctx = vm.createContext({
    db: { settings: { inputUnits: "inches" } },
    inches_to_mm: (inch: number) => inch * 25.4,
    measureMmToInput: (mm: number) => mm / 25.4,
    getOrder: () => ({ measurements: { rooms: [{ id: "r1", windows: [{ id: "w1", width: 914.4 }] }] } }),
    managerUpdateWinDim: (...args: string[]) => { saved.push(args.at(-1)!); },
    crmNotice: (text: string) => { said.push(text); },
  });
  vm.runInContext(`${fn("measureParseSize")}\n${fn("managerRowSetSize")}`, ctx);
  ctx.managerRowSetSize("o1", "r1", "w1", "width", { value: "36 1/2" });
  const field = { value: "36 на 40" };
  ctx.managerRowSetSize("o1", "r1", "w1", "width", field);
  assert.deepEqual(saved, ["36 1/2"]);
  assert.equal(field.value, 36);
  assert.match(said.join(), /«36 на 40» не похоже на размер/);
});

test("the next window takes the last film of its own direction only", () => {
  const films: Record<string, string> = { solar: "solar_film", safety: "safety_film" };
  const ctx = vm.createContext({
    measureAllWindows: () => [{ win: { catalogId: "solar" } }, { win: { catalogId: "safety" } }],
    getCatalogItem: (id: string) => films[id] ? { id } : null,
    measureScopeByCatalog: (film: { id: string }) => films[film.id],
  });
  vm.runInContext(fn("managerRememberedFilmId"), ctx);
  assert.equal(ctx.managerRememberedFilmId({}, "solar_film"), "solar");
  assert.equal(ctx.managerRememberedFilmId({}, "smart_film"), "");
});

test("the cursor returns once: a digit typed before the second pass of a redraw stays in front of nothing", () => {
  let frame = () => {};
  const page = { activeElement: null as unknown, body: {}, getElementById: (): unknown => field, querySelector: () => null };
  const field = {
    id: "mm-new-width", type: "text", value: "", cursor: 9,
    focus() { page.activeElement = field; },
    setSelectionRange(start: number) { field.cursor = Math.min(start, field.value.length); },
  };
  const ctx = vm.createContext({
    window: { scrollTo: () => undefined }, requestAnimationFrame: (run: () => void) => { frame = run; },
    document: page,
    __keepTypedNumber: "", __typingFieldId: "",
  });
  vm.runInContext(`${fn("restoreRenderPosition")}\n${fn("restoreRenderPositionStable")}`, ctx);
  ctx.restoreRenderPositionStable({ windowTop: 0, scrollers: [], focusId: field.id, focusPlaceholder: null, selectionStart: 0, selectionEnd: 0, typed: null });
  assert.equal(field.cursor, 0, "the new field gets its cursor");
  field.value = "3";
  field.cursor = 1;
  frame();
  assert.equal(field.cursor, 1, "«36» does not become «63»");
});

test("the phone keeps its own one-hand screen; the computer has none of it", () => {
  const modal = fn("renderManagerMeasureModal");
  assert.ok(modal.indexOf("managerMeasureV2Html(") > modal.indexOf("${wide ? managerClientSizesHtml("), "inside the phone's part");
  assert.doesNotMatch(fn("managerClientSizesHtml"), /mm-v2/);
});

test("above the sizes: what is added, its type and frame; each window is one line with a button for its drawing", () => {
  const entry = fn("managerNewWindowHtml");
  const order = ["mm-cs-kinds", 'id="mm-new-room"', 'id="mm-new-type"', 'id="mm-new-frame"', "size('width'", "size('height'", 'id="mm-new-qty"', 'id="mm-new-add"'].map((part) => entry.indexOf(part));
  assert.ok(order.every((at, index) => at >= 0 && (!index || at > order[index - 1])), `the order of the entry: ${order}`);
  const row = fn("managerWindowRowHtml");
  for (const part of ["mm-window-name-", "mm-type-", "mm-frame-", "size('width'", "size('height'", "managerRowFilmHtml(oid, o, r, w)", ">Эскиз</button>", "managerDeleteWin("]) assert.ok(row.includes(part), `the line has ${part}`);
  assert.match(row, /\$\{sketch \? `<div class="mm-cs-sketch"/, "no drawing until «Эскиз» is pressed");
  assert.equal(row.match(/windowSVG\(/g)?.length, 1);
  assert.match(fn("renderWorkOrderWindows"), /windowSVG\(/, "the work order shows the drawing");
});

test("the frame picked above the sizes goes to every window added after it", () => {
  const { ctx, order } = setup([{ id: "r1", name: "Кухня", windows: [] }], { width: "36", height: "60", qty: "1" });
  ctx.managerQuickAddWindow("o1");
  ctx.state._mmFrameType = "Vinyl";
  ctx.managerQuickAddWindow("o1");
  assert.deepEqual(order.measurements.rooms[0].windows.map((w) => (w as { frameType?: string }).frameType), [undefined, "Vinyl"]);
});

// «Решение принято Magnetron: почему не подтягиваются те плёнки, которые отнесены к данной категории».
test("the service decides which films are offered, by one rule for the cashier and the sizes", () => {
  const films = [
    { id: "sp35", brand: "Rolan PRO", series: "Solar Prime Magnitronic", model: "SP 35", kind: "magnetron" },
    { id: "gs50", brand: "Rolan PRO", series: "Grand Span", model: "GS 50", kind: "ceramic" },
    { id: "ps20", brand: "Rolan PRO", series: "Prime Silver", model: "20", kind: "mirror" },
  ];
  const ctx = vm.createContext({ canonicalServiceDirection: (key: string) => key, filmSolarKind: (film: { kind: string }) => film.kind });
  vm.runInContext([fn("serviceCashierFilmFamilyKey"), fn("serviceFilmFamilyFilter")].join("\n"), ctx);
  const ids = (name: string) => (ctx.serviceFilmFamilyFilter({ name, direction: "solar" }, films) as { id: string }[]).map((film) => film.id);
  assert.deepEqual(ids("Magnetron"), ["sp35"]);
  assert.deepEqual(ids("Ceramic"), ["gs50"]);
  assert.deepEqual(ids("Mirror"), ["ps20"]);
  assert.deepEqual(ids("Солнцезащитная пленка"), ["sp35", "gs50", "ps20"], "a service without a kind keeps every film");
  for (const name of ["serviceCashierFilms", "projectWindowSolutionHtml", "managerRowFilms"]) assert.match(fn(name), /serviceFilmFamilyFilter\(|serviceCashierFilms\(/, name);
});

// «Если менеджер выбирает тип плёнки „определить на замере“, то „внести замеры“ не нужна кнопка».
test("while the film waits for the measurement the office books the visit; the measurer still opens the sizes", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  const start = stages.indexOf("function projectFilmDecidedOnMeasure(");
  const decided = (change: Record<string, unknown> = {}, windows: Record<string, unknown>[] = [{ sizePlaceholder: true, catalogId: "" }], user = { role: "manager" }) => {
    const ctx = vm.createContext({
      orderUserCanMeasure: (_: unknown, who: { role: string }) => who.role === "installer-measurer",
      PROJECT_PRE_PROPOSAL_STATUSES: ["new", "measurement_scheduled"],
      projectEnteredRetroactively: (o: { retro?: boolean }) => !!o.retro,
      measureAllWindows: () => windows.map((win) => ({ win })),
      windowSizeEntered: (win: { sizePlaceholder?: boolean }) => !win.sizePlaceholder,
      projectFilmVariants: () => [],
      projectSelectedSizedOfferings: (o: { services?: unknown[] }) => o.services ?? [{ id: "magnetron" }],
      serviceOfferingNoFilm: (offering: { noFilm?: boolean }) => !!offering.noFilm,
      projectOfferingCatalogId: (o: { film?: string }) => o.film ?? "",
      getCatalogItem: (id: string) => id || null,
    });
    vm.runInContext(stages.slice(start, stages.indexOf("\n}", start) + 2), ctx);
    return ctx.projectFilmDecidedOnMeasure({ id: "o1", status: "new", filmChoicePending: true, ...change }, user) as boolean;
  };
  assert.equal(decided(), true);
  assert.equal(decided({}, []), true, "no windows yet");
  assert.equal(decided({ film: "sp35" }), false, "a film came later: the button is back");
  assert.equal(decided({}, [{ width: 900 }]), false, "sizes already typed are never hidden");
  assert.equal(decided({ filmPickedOnSite: true }), false, "«Клиент выберет на месте»: the sizes are typed now");
  assert.equal(decided({ services: [{ id: "silicone", noFilm: true }], filmChoicePending: false }), false);
  assert.equal(decided({ services: [], filmChoicePending: false }), false, "a project without services");
  assert.equal(decided({ measurementDoneAt: "2026-12-26" }), false);
  assert.equal(decided({ status: "measurement_scheduled" }), true, "the visit is booked and still ahead");
  assert.equal(decided({ status: "measurement_scheduled", measureVisit: { startedAt: "2026-12-28" } }, [], { role: "owner" }), false, "«Я на объекте», then «Внести замер» opens the sizes for the owner too");
  assert.equal(decided({}, [], { role: "measurer" }), false);
  assert.equal(decided({}, [], { role: "installer-measurer" }), false);
  assert.match(fn("openManagerMeasureModal"), /projectFilmDecidedOnMeasure\(/);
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

test("on a computer «Выехал» and «Я на объекте» stand on top, on a phone above the last button as before", () => {
  const footer = (wide: boolean) => {
    const ctx = vm.createContext({ orderIsHistoricalDraft: () => false, measureClientSizesForm: () => false, managerSizesDesktop: () => wide, measureVisitBarHtml: () => "<visit-bar>" });
    vm.runInContext([fn("measurementHandedInAt"), fn("managerMeasureIsOpen"), fn("managerMeasureFooterActionHtml")].join("\n"), ctx);
    return ctx.managerMeasureFooterActionHtml({ id: "o1", status: "measurement_scheduled" }) as string;
  };
  assert.match(footer(false), /^<visit-bar><button class="btn-primary manager-measure-finish"/);
  assert.match(footer(true), /^<button class="btn-primary manager-measure-finish"/);
  assert.match(fn("managerClientSizesHtml"), /\$\{!clientSizes && managerMeasureIsOpen\(o\) && !orderIsHistoricalDraft\(o\) \? `<div class="mm-cs-visit">\$\{measureVisitBarHtml\(o\)\}<\/div>` : ''\}/, "only the measurer's open visit has them");
});

test("a redraw that comes from elsewhere gives the size being typed back to the entry fields", () => {
  const fields: Record<string, { value: string }> = { "mm-new-width": { value: "" }, "mm-new-height": { value: "" }, "mm-new-qty": { value: "1" } };
  const ctx = vm.createContext({
    state: { _mmNewWindow: { oid: "o1", width: "9", height: "", qty: "1" } },
    document: { getElementById: (id: string) => fields[id], querySelector: () => ({ dataset: { measureOrderId: "o1" } }) },
  });
  vm.runInContext(`${fn("restoreNewWindowDraft")}; restoreNewWindowDraft();`, ctx);
  assert.deepEqual(Object.values(fields).map((field) => field.value), ["9", "", "1"]);
  fields["mm-new-width"].value = "";
  ctx.state._mmNewWindow.oid = "another";
  vm.runInContext("restoreNewWindowDraft()", ctx);
  assert.equal(fields["mm-new-width"].value, "", "the draft of another project stays out");
  assert.match(fn("renderNow"), /restoreNewWindowDraft\(\);\s*restoreRenderPositionStable\(snapshot\);/);
});
