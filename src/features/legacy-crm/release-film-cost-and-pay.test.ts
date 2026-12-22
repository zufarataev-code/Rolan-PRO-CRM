import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** One release brings three rules for the film cost together: windows and quick lines both count (PR 809),
 *  smart film costs the owner's purchase (PR 880), and the manager's percent is taken from the resulting
 *  profit and waits while a cost is missing (PR 879). These checks run them on the same project. */
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fn = (source: string, name: string) => {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
};
const smartBlock = html.slice(html.indexOf("// ---------- СМАРТ-ПЛЁНКА: ЗАКУПКА ПОД ПРОЕКТ"), html.indexOf("function windowFilmCost(w) {"));

function world(order: any, settings: any = {}) {
  const catalog = [
    { id: "smart", category: "smart", brand: "Smart", model: "Test", wastePct: 0 },
    { id: "solar", category: "solar", brand: "Solar", model: "Test", wastePct: 0, costPerSqft: 2 },
    { id: "unpriced", category: "solar", brand: "Solar", model: "No price", wastePct: 0 },
  ];
  const find = (value: any) => catalog.find((item) => item.id === value);
  const ctx: any = vm.createContext({
    db: { users: [], orders: [order], settings: { catalog, ...settings } },
    currentUser: () => ({ id: "o1", role: "owner" }), getOrder: () => order, getCatalogItem: find,
    windowCatalog: (win: any) => find(win.catalogId), windowActualAreaSqft: (win: any) => win.sqft,
    orderActualAreaSqft: (o: any) => (o.measurements?.rooms || []).flatMap((room: any) => room.windows).reduce((sum: number, win: any) => sum + win.sqft, 0),
    // The warehouse has its own smart price: it must never be used.
    warehouseCatalogCostPerSqft: (id: string) => ({ smart: 10, solar: 2 } as any)[id] || 0,
    filmPlanUsageByCatalog: (o: any) => (o.measurements?.rooms || []).flatMap((room: any) => room.windows).reduce((sum: any, win: any) => {
      sum[win.catalogId] = { consumedSqft: (sum[win.catalogId]?.consumedSqft || 0) + win.sqft };
      return sum;
    }, {}),
    inventoryByCatalogId: () => [], mm2_to_sqft: (value: number) => value / 92903.04,
    projectActiveQuickLines: (o: any) => (o.extraServices || []).filter((line: any) => line.quickProjectLine), quickLineFilmFactor: () => 1,
    catalogLabel: (item: any) => `${item.brand} ${item.model}`, projectDirectionExcluded: (o: any, key: string) => (o.excludedProjectDirections || []).includes(key),
    projectDirectionKeyFromScope: (scope: string) => scope, serviceOffering: () => null, offeringServiceType: () => "",
    orderRevenue: () => 5000, orderInstallerPayout: () => 1000, orderGasExpense: () => 0, orderConsumablesExpense: () => 0,
    orderExtraServicesCost: () => 0, orderManualExpensesTotal: (o: any) => (o.extraExpenses || []).reduce((sum: number, item: any) => sum + item.amount, 0),
  });
  const legacy = ["canonicalCatalogCategory", "windowFilmCost", "orderFilmCutMaterialCost", "filmInventoryMaterialCost", "orderQuickLineMaterialCost", "orderFilmPriceGaps"];
  const pay = ["projectIncludedDirectionOrder", "orderFilmCost", "orderGrossProfitForCommission", "managerPaySettings", "projectSmartPurchaseMissing", "projectMissingCosts", "managerOrderHold"];
  vm.runInContext([smartBlock, ...legacy.map((name) => fn(html, name)), ...pay.map((name) => fn(stages, name))].join("\n"), ctx);
  return ctx;
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));
const smartWindow = { id: "w1", catalogId: "smart", measureScope: "smart_film", sqft: 100 };
const solarWindow = { id: "w2", catalogId: "solar", measureScope: "solar_film", sqft: 50 };
const solarLine = { id: "l1", quickProjectLine: true, unit: "sqft", qty: 30, catalogId: "solar", serviceType: "solar_film" };
const project = (windows: any[], extra: any = {}) => ({ id: "p1", status: "completed", measurements: { rooms: [{ windows }] }, extraServices: [], extraExpenses: [], ...extra });

test("the owner's smart purchase lowers the profit once, beside the windows and the quick lines", () => {
  const order = project([smartWindow, solarWindow], { extraServices: [solarLine], smartFilmPurchase: { amount: 750 } });
  const ctx = world(order);
  assert.equal(ctx.orderFilmCost(order), 750 + 50 * 2 + 30 * 2);
  assert.equal(ctx.orderGrossProfitForCommission(order), 5000 - 1000 - 910);
  assert.deepEqual(plain(ctx.projectMissingCosts(order)), []);
  assert.equal(ctx.managerOrderHold(order), false);
});

test("both copies of the film cost give the same sum", () => {
  const order = project([smartWindow, solarWindow], { extraServices: [solarLine], smartFilmPurchase: { amount: 750 } });
  const ctx = world(order);
  const fromStages = ctx.orderFilmCost(order);
  vm.runInContext(fn(html, "orderFilmCost"), ctx);
  assert.equal(ctx.orderFilmCost(order), fromStages);
});

test("the percent waits for the smart purchase even when the project's solar film is priced", () => {
  const order: any = project([smartWindow, solarWindow]);
  const ctx = world(order);
  assert.ok(ctx.orderFilmCost(order) > 0, "the solar film alone would make the project look complete");
  assert.deepEqual(plain(ctx.projectMissingCosts(order)), ["закупка смарт-плёнки"]);
  assert.equal(ctx.managerOrderHold(order), true);
  order.smartFilmPurchase = { amount: 750 };
  assert.equal(ctx.managerOrderHold(order), false);
});

test("a smart quick line without windows waits as well; a typed bill, an old write-off or an excluded direction does not", () => {
  const line = { id: "l2", quickProjectLine: true, unit: "sqft", qty: 100, catalogId: "smart", serviceType: "smart_film" };
  const quick = project([], { extraServices: [line] });
  assert.deepEqual(plain(world(quick).projectMissingCosts(quick)), ["закупка смарт-плёнки"]);
  const typed = project([smartWindow], { extraExpenses: [{ id: "e", type: "material_purchase", amount: 700 }] });
  assert.deepEqual(plain(world(typed).projectMissingCosts(typed)), []);
  const old = project([smartWindow], { _inventoryLog: [{ catId: "smart", materialCost: 400 }] });
  assert.deepEqual(plain(world(old).projectMissingCosts(old)), []);
  const excluded = project([smartWindow, solarWindow], { excludedProjectDirections: ["smart_film"] });
  assert.deepEqual(plain(world(excluded).projectMissingCosts(excluded)), []);
});

test("the note about a film without a warehouse price never sends smart film to the warehouse", () => {
  const order = project([smartWindow, { ...solarWindow, catalogId: "unpriced" }],
    { extraServices: [{ id: "l3", quickProjectLine: true, unit: "sqft", qty: 40, catalogId: "smart" }] });
  assert.deepEqual(plain(world(order).orderFilmPriceGaps(order)).map((gap: any) => gap.catalogId), ["unpriced"]);
  assert.match(fn(stages, "historyEconomics"), /const filmGaps = [\s\S]*?!\(typeof historyRowIsSmartFilm === 'function' && historyRowIsSmartFilm\(row\)\)/);
});

test("a hired person put on the project with no sum yet is named beside staff pay, so the percent waits", () => {
  const hired = { id: "h", type: "labor", performerKind: "freelance", performerName: "Test Hired", amount: 0 };
  const own = { id: "own", type: "labor", performerKind: "owner", amount: 0 };
  const order: any = project([solarWindow], { extraExpenses: [hired, own] });
  const ctx = world(order);
  assert.deepEqual(plain(ctx.projectMissingCosts(order)), ["оплата наёмного"]);
  assert.equal(ctx.managerOrderHold(order), true);
  hired.amount = 300;
  assert.equal(ctx.managerOrderHold(order), false, "the owner's own unpaid work does not hold it");
});

test("a late distance or list of hired people does not wipe the bill the owner is typing", () => {
  const timers: Array<() => void> = [];
  const bill = { tagName: "INPUT", type: "number", value: "750", defaultValue: "", classList: { contains: () => false } };
  let redraws = 0;
  const ctx: any = vm.createContext({
    document: { activeElement: bill, querySelector: () => null }, setTimeout: (callback: () => void) => timers.push(callback),
    historyRefresh: () => { redraws += 1; },
  });
  vm.runInContext(["projectFieldBeingTyped", "projectRefreshWhenTyped", "projectDistanceRefresh", "projectDistanceRefreshNow"].map((name) => fn(stages, name)).join("\n"), ctx);
  ctx.projectDistanceRefresh("o1");
  assert.equal(redraws, 0, "the typed 750 is not saved yet");
  bill.defaultValue = "750";
  timers.shift()!();
  assert.equal(redraws, 1, "the redraw comes once the bill is taken");

  // The chosen address stays in its field: the distance for it must show at once.
  ctx.document.activeElement = { ...bill, defaultValue: "", classList: { contains: (name: string) => name === "addr-search-input" } };
  ctx.projectDistanceRefresh("o1");
  assert.equal(redraws, 2);
  assert.match(fn(stages, "historyLoadContractors"), /projectRefreshWhenTyped\(/);
});
