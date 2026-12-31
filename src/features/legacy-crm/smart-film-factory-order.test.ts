import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-26: smart film goes past the warehouse and the cut, it is ordered from the factory by
// size. Purchasing asks for sq ft and panes, never for metres of a roll, and never says «на складе».
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string) {
  const start = html.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const SQFT = 92903.04;

/** Stock is «enough» for everything: smart film must be ordered anyway. */
function sandbox({ enough = true } = {}) {
  const catalog = [
    { id: "smart", category: "smart", brand: "Smart", model: "Test 95", vendorId: "v" },
    { id: "sp35", category: "solar", brand: "SP", model: "35", vendorId: "v" },
  ];
  const ctx: Record<string, any> = {
    db: { users: [{ id: "own", name: "Зуфар", role: "owner", active: true }, { id: "misha", name: "Миша", role: "manager", active: true }], settings: { catalog }, purchaseRequests: [], tasks: [], notifications: [], orders: [], vendors: [] },
    state: { currentUserId: "own" },
    currentUser: () => ctx.db.users[0],
    activeUsers: (roles?: string[]) => ctx.db.users.filter((u: any) => !roles || roles.includes(u.role)),
    getUser: (id: string) => ctx.db.users.find((u: any) => u.id === id),
    getOrder: (id: string) => ctx.db.orders.find((o: any) => o.id === id),
    getCatalogItem: (id: string) => catalog.find((c) => c.id === id),
    windowCatalog: (win: any) => catalog.find((c) => c.id === win.catalogId) || null,
    catalogLabel: (c: any) => `${c.brand} ${c.model}`,
    canonicalCatalogCategory: (v: string) => v,
    orderMeasureScope: (o: any) => o?.measureScope || "solar_film",
    orderUserCanManage: () => true,
    academyEsc: (v: unknown) => String(v ?? ""),
    localDateKey: (d: Date) => d.toISOString().slice(0, 10),
    uid: (() => { let n = 0; return () => `u${++n}`; })(),
    purchaseRequestNumber: () => `PUR-${ctx.db.purchaseRequests.length + 1}`,
    save: () => { ctx.saved = (ctx.saved || 0) + 1; },
    render: () => {},
    confirm: () => true,
    alert: () => {},
    openAddRollModal: (...args: unknown[]) => { ctx.roll = args; },
    PURCHASE_STATUS: { draft: ["Черновик", ""], ordered: ["Заказано", ""] },
    // One window is one sheet; every sheet needs 1 m of roll, and nothing wider than 72" fits.
    calcFilmPlan: (o: any) => {
      const pieces = o.measurements.rooms.flatMap((r: any) => r.windows);
      return { pieces, combinations: pieces, unfit: pieces.filter((w: any) => w.width > 1829), consumedSqft: pieces.length };
    },
    filmPlanUsageByCatalog: (_o: any, plan: any) => Object.fromEntries(plan.pieces.map((w: any) => [w.catalogId || "__no_catalog", { consumedSqft: 10 }])),
    filmPlanInventoryStatus: () => ({ enough, shortages: enough ? [] : [{ width: 1524, need: 4, available: 0, shortage: 4 }] }),
    windowActualAreaSqft: (w: any) => (w.width * w.height * (w.qty || 1)) / SQFT,
    measurementPanelSourcesForWindow: (w: any) => ({ manual: Array.isArray(w.actualPanels), panels: w.actualPanels || [{}] }),
    measurementCutPiecesForWindow: (w: any) => Array.from({ length: w.qty || 1 }).flatMap(() => w.actualPanels || [{ width: w.width / 2, height: w.height }, { width: w.width / 2, height: w.height }]),
    mm2_to_sqft: (v: number) => v / SQFT,
    projectProposalAccepted: () => true,
    projectEstimateIsApproved: () => true,
    orderMeasurementBlockingIssues: () => [],
    projectProductionPrepared: () => true,
    warehouseCatalogStockStats: () => ({ availableSqft: enough ? 500 : 0 }),
    inventorySummary: () => ({ smart: { lengthM: 1 }, sp35: { lengthM: 1 } }),
  };
  vm.createContext(ctx);
  vm.runInContext(stages, ctx);
  vm.runInContext([
    "windowIsSmartFilm", "rollFilmOrder", "rollFilmCutPlan", "orderSmartFactoryFilms", "purchaseIsSmartFactoryOrder", "smartFactorySizeText",
    "smartFactoryFilmState", "catalogIsSmartFilm", "orderSmartFilmPurchase", "activeProjectFilmPurchaseRequest", "projectProductionReadiness",
    "receiveSmartFactoryOrder", "receivePurchaseRequest", "lowStockItems", "manualFilmIsSmart", "manualFilmMetres", "manualFilmRequestNote", "createManualFilmDraft",
    "productionCheckNoteHtml", "productionReadyNote",
  ].map(fn).join("\n"), ctx);
  Object.assign(ctx, {
    installWindowRows: () => [], manualFilmNeededBy: () => null, projectQuickLines: (o: any) => o.extraServices || [],
    measureAllWindows: (o: any) => o.measurements.rooms.flatMap((room: any) => room.windows.map((win: any) => ({ room, win }))),
    projectDirectionExcluded: (o: any, key: string) => (o.excluded || []).includes(key),
    projectDirectionKeyFromScope: (scope: string) => scope,
  });
  return ctx;
}
const smartWin = (extra = {}) => ({ id: "w1", catalogId: "smart", measureScope: "smart_film", width: 2540, height: 2540, qty: 1, ...extra });
const solarWin = (extra = {}) => ({ id: "w2", catalogId: "sp35", measureScope: "solar_film", width: 1000, height: 1000, qty: 1, ...extra });
const project = (ctx: any, windows: any[], extra = {}) => {
  const o = { id: "o1", number: "R-1", clientId: "c1", status: "proposal_accepted", measurements: { rooms: [{ id: "r1", name: "Hall", windows }] }, ...extra };
  ctx.db.orders.push(o);
  return o as any;
};

test("a smart project is ordered by size although the warehouse holds a roll of the same film", () => {
  const ctx = sandbox({ enough: true });
  const o = project(ctx, [smartWin(), smartWin({ id: "w3", qty: 2 })]);
  assert.deepEqual(plain(ctx.projectShortFilmCatalogIds(o)), ["smart"]);
  assert.equal(ctx.projectFilmOrderSync(o, { createMissing: true }), true);
  const [p] = ctx.db.purchaseRequests;
  assert.equal(p.unit, "sq ft");
  assert.equal(p.qty, 208.33);
  assert.equal(p.panes, 3);
  assert.deepEqual(plain(p.sheets), [{ width: 2540, height: 2540, qty: 3 }], "the supplier's letter lists the sheets");
  assert.deepEqual(plain(p.requirements), []);
  assert.match(p.note, /На завод по размерам: 3 стекла, 208\.33 sq ft\. Не рулон/);
  assert.match(ctx.db.tasks[0].title, /^Заказать смарт-плёнку на завод: Smart Test 95 · 208\.33 sq ft — R-1$/);
  assert.match(ctx.db.tasks[0].notes, /«Все размеры»/);
  assert.doesNotMatch(ctx.db.tasks[0].notes, /метры/);
  assert.deepEqual(plain(ctx.projectShortFilmCatalogIds(o)), [], "one request per film");
});

test("a smart sheet wider than any roll does not block production; an unchosen film does", () => {
  const ctx = sandbox({ enough: false });
  assert.deepEqual(plain(ctx.projectProductionReadiness(project(ctx, [smartWin()]))), []);
  assert.deepEqual(plain(ctx.projectProductionReadiness(project(ctx, [smartWin({ catalogId: "" })]))), ["не для всех окон выбрана плёнка"]);
  const solar = plain(ctx.projectProductionReadiness(project(ctx, [solarWin({ width: 2540 })])));
  assert.ok(solar.includes("есть детали, которые не помещаются на доступный рулон"), "roll films are checked as before");
  assert.ok(solar.includes("недостаточно материала: SP 35"));
});

test("a mixed project keeps metres for the roll film and sq ft for the smart one", () => {
  const ctx = sandbox({ enough: false });
  const o = project(ctx, [smartWin(), solarWin()]);
  ctx.projectFilmOrderSync(o, { createMissing: true });
  assert.deepEqual(ctx.db.purchaseRequests.map((p: any) => [p.itemId, p.unit, p.qty]), [["sp35", "м", 4.5], ["smart", "sq ft", 69.44]]);
  assert.match(ctx.db.tasks[0].title, /^Заказать плёнку: SP 35 · 4\.5 м — R-1$/);
});

test("measured panes are counted; the owner's purchase and a declined direction need no request", () => {
  const ctx = sandbox();
  const o = project(ctx, [smartWin({ actualPanels: [{ width: 800, height: 800 }, { width: 800, height: 800 }, { width: 500, height: 800 }], qty: 2 })]);
  const [film] = plain(ctx.orderSmartFactoryFilms(o).films);
  assert.equal(film.panes, 6);
  assert.equal(film.sqft, 36.17, "the panes' own area, not the window around them");
  assert.deepEqual(film.sheets, [{ width: 800, height: 800, qty: 4 }, { width: 500, height: 800, qty: 2 }]);
  o.smartFilmPurchase = { amount: 900 };
  assert.deepEqual(plain(ctx.projectShortFilmCatalogIds(o)), []);
  delete o.smartFilmPurchase;
  o.excluded = ["smart_film"];
  assert.deepEqual(plain(ctx.projectShortFilmCatalogIds(o)), []);
});

test("changed sizes reach an unpriced factory order and its task, a priced one is left alone", () => {
  const ctx = sandbox();
  const o = project(ctx, [smartWin()]);
  ctx.projectFilmOrderSync(o, { createMissing: true });
  o.measurements.rooms[0].windows.push(smartWin({ id: "w4" }));
  ctx.projectFilmOrderSync(o);
  assert.equal(ctx.db.purchaseRequests[0].qty, 138.89);
  assert.match(ctx.db.tasks[0].title, /138\.89 sq ft/);
  Object.assign(o.measurements.rooms[0].windows[1], { width: 5080, height: 1270 });
  ctx.projectFilmOrderSync(o);
  assert.equal(ctx.db.purchaseRequests[0].sheets.length, 2, "the same area in other sizes is still a change");
  ctx.db.purchaseRequests[0].offer = { qty: 138.89, amount: 900 };
  o.measurements.rooms[0].windows.pop();
  ctx.projectFilmOrderSync(o);
  assert.equal(ctx.db.purchaseRequests[0].qty, 138.89);
});

test("smart film that came from the factory closes the order and makes no roll", () => {
  const ctx = sandbox();
  const o = project(ctx, [smartWin()]);
  ctx.projectFilmOrderSync(o, { createMissing: true });
  const [p] = ctx.db.purchaseRequests;
  p.status = "ordered";
  ctx.receivePurchaseRequest(p.id);
  assert.equal(p.status, "received");
  assert.equal(ctx.roll, undefined);
  assert.equal(ctx.db.tasks[0].status, "done");
  assert.match(ctx.projectFilmMaterialBadgeHtml(o), /Плёнка пришла<\/div>$/);
  assert.deepEqual(plain(ctx.projectShortFilmCatalogIds(o)), [], "it is not ordered again");
  ctx.db.purchaseRequests.push({ id: "r2", number: "PUR-9", kind: "film", itemId: "sp35", orderId: "o1", status: "ordered" });
  ctx.receivePurchaseRequest("r2");
  assert.deepEqual(plain(ctx.roll), ["sp35", "r2"], "a roll film is still received as a roll");
});

test("low stock never asks to top up smart rolls; the hand-written smart film is ordered in sq ft", () => {
  const ctx = sandbox();
  assert.deepEqual(plain(ctx.lowStockItems().map((x: any) => x.catalogId)), ["sp35"]);
  const o = project(ctx, []);
  const smart = ctx.createManualFilmDraft(o, ctx.getCatalogItem("smart"), 80, { widthMm: 1524 });
  assert.deepEqual([smart.qty, smart.unit, smart.widthMm, smart.requirements.length], [80, "sq ft", null, 0]);
  const solar = ctx.createManualFilmDraft(o, ctx.getCatalogItem("sp35"), 80, { widthMm: 1524 });
  assert.equal(solar.unit, "м");
  assert.equal(solar.requirements.length, 1);
});

test("material readiness never reserves smart film in the warehouse", () => {
  const ctx = sandbox({ enough: true });
  const o = project(ctx, [smartWin()]);
  assert.deepEqual(plain(ctx.materialReadinessProjectFilms(o).map((f: any) => [f.catalogId, f.enough])), [["smart", false]]);
  assert.equal(ctx.materialReadinessStageLabel("received", false, o), "Плёнка пришла");
  assert.equal(ctx.materialReadinessStageLabel("received", false, project(ctx, [solarWin()])), "Прибыло на склад");
});

test("production warns until the factory order exists, then goes green, and is never blocked by it", () => {
  const ctx = sandbox();
  const o = project(ctx, [smartWin()]);
  const note = (rollOnOrder = false) => ctx.productionCheckNoteHtml(o, ctx.orderSmartFactoryFilms(o).films, rollOnOrder);
  assert.deepEqual(plain(ctx.projectProductionReadiness(o, { requireReady: false })), [], "a warning, not a block");
  assert.match(note(), /data-production-check="film-not-ordered".*Плёнка ещё не заказана на завод/);
  assert.doesNotMatch(note(), /Проверка пройдена/);
  assert.match(ctx.productionReadyNote(o), /ещё не заказана/);
  ctx.projectFilmOrderSync(o, { createMissing: true });
  assert.match(note(), /data-production-check="ok".*Проверка пройдена.*Плёнка под заказ/);
  assert.equal(ctx.productionReadyNote(o), "Размеры и заказ материала проверены");
  ctx.db.purchaseRequests = [];
  o.smartFilmPurchase = { amount: 4321 };
  assert.match(note(), /Проверка пройдена/);
  assert.doesNotMatch(note(), /4321|\$|под заказ/, "the owner's purchase sum is not in the window");
  const roll = project(ctx, [solarWin()]);
  assert.match(ctx.productionCheckNoteHtml(roll, [], false), /Проверка пройдена/);
  assert.equal(ctx.productionReadyNote(roll), "Раскрой, материал и склад проверены");
});
