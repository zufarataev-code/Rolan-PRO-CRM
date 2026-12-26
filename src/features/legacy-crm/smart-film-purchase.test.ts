import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { serviceSolutionsForViewer } from "./service-solutions";
import { isSmartFilmCategory, protectSmartFilmPurchase, redactSmartFilmPurchase } from "./smart-film-purchase";

/** Owner, 2026-12-22: «по смарту сделай закупку материала… закупку будет не менеджер делать, а я».
 *  Smart film is bought from the factory for each project; the owner's purchase is its cost,
 *  it never leaves the warehouse, and solar and safety film stay on receipt and write-off. */
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const smartBlock = html.slice(html.indexOf("// ---------- СМАРТ-ПЛЁНКА: ЗАКУПКА ПОД ПРОЕКТ"), html.indexOf("function windowFilmCost(w) {"));
const fn = (source: string, name: string) => {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = source.indexOf("\nfunction ", start + 10);
  return source.slice(start, next);
};
const canonical = fn(html, "canonicalCatalogCategory");

function sandbox(role: "owner" | "manager", order: any, extra: Record<string, unknown> = {}) {
  const users = [{ id: "u_o1", role: "owner" }, { id: "m1", role: "manager" }];
  const catalog = [
    { id: "smart95", category: "smart", name: "Smart Prime Imperial 95", wastePct: 0 },
    { id: "solar70", category: "solar", name: "Solar 70", wastePct: 0 },
  ];
  const calls: string[] = [];
  const ctx: any = vm.createContext({
    db: { users, orders: [order], settings: { catalog } },
    currentUser: () => users.find(u => u.role === role),
    getOrder: () => order, getCatalogItem: (id: string) => catalog.find(c => c.id === id),
    windowCatalog: (w: any) => catalog.find(c => c.id === w.catalogId),
    warehouseCatalogCostPerSqft: (id: string) => (id === "smart95" ? 10.19 : 2),
    fmtMoney: (n: number) => `$${Math.round(n)}`, academyEsc: (v: unknown) => String(v ?? ""),
    save: () => calls.push("save"), render: () => calls.push("render"),
    ...extra,
  });
  vm.runInContext(canonical, ctx);
  vm.runInContext(smartBlock, ctx);
  return { ctx, calls };
}

const smartOrder = (extra: any = {}) => ({
  id: "o1", status: "completed",
  extraServices: [{ id: "l1", quickProjectLine: true, unit: "sqft", qty: 150, catalogId: "smart95" }],
  ...extra,
});

test("smart film is recognised by its catalog category, as the CRM reads it", () => {
  assert.equal(isSmartFilmCategory("Smart film"), true);
  assert.equal(isSmartFilmCategory("PDLC"), true);
  assert.equal(isSmartFilmCategory("смарт-плёнка"), true);
  assert.equal(isSmartFilmCategory("solar"), false);
  assert.equal(isSmartFilmCategory("safety"), false);
});

test("only the owner enters the purchase; its sum becomes the project's smart film cost", () => {
  const order = smartOrder();
  const manager = sandbox("manager", order);
  manager.ctx.setSmartFilmPurchase("o1", "amount", "750");
  assert.equal(order.smartFilmPurchase, undefined, "a manager cannot enter the purchase");
  assert.equal(manager.ctx.orderSmartFilmPurchaseMissing(order), true);

  const owner = sandbox("owner", order);
  owner.ctx.setSmartFilmPurchase("o1", "amount", "750");
  owner.ctx.setSmartFilmPurchase("o1", "invoice", "Factory invoice 1219");
  assert.equal(order.smartFilmPurchase.amount, 750);
  assert.equal(owner.ctx.orderSmartFilmCost(order), 750);
  assert.equal(owner.ctx.orderSmartFilmPurchaseMissing(order), false);
  assert.ok(owner.calls.includes("save"));
});

test("an older project keeps its smart write-off until the owner's purchase replaces it", () => {
  const order = smartOrder({ _inventoryDeducted: true, _inventoryMaterialCost: 1631 + 40,
    _inventoryLog: [{ catId: "smart95", materialCost: 1631 }, { catId: "solar70", materialCost: 40 }] });
  const { ctx } = sandbox("owner", order);
  assert.equal(ctx.orderSmartFilmWriteOffCost(order), 1631);
  assert.equal(ctx.orderSmartFilmCost(order), 1631, "no purchase yet: nothing changes for an old project");
  order.smartFilmPurchase = { amount: 750 };
  assert.equal(ctx.orderSmartFilmCost(order), 750);
});

test("the film cost takes the purchase in place of the warehouse price, and solar stays on the warehouse", () => {
  const cost = fn(stages, "orderFilmCost");
  const order: any = smartOrder({ _inventoryDeducted: true, _inventoryMaterialCost: 1671,
    _inventoryLog: [{ catId: "smart95", materialCost: 1631 }, { catId: "solar70", materialCost: 40 }] });
  const { ctx } = sandbox("owner", order, { projectIncludedDirectionOrder: (o: any) => o });
  vm.runInContext(cost, ctx);
  assert.equal(ctx.orderFilmCost(order), 1671, "until the purchase, the old write-off stays");
  order.smartFilmPurchase = { amount: 750 };
  assert.equal(ctx.orderFilmCost(order), 40 + 750);
});

test("a completed import: the server's new snapshot leaves smart out, an older one is corrected on the spot", () => {
  const cost = fn(stages, "orderFilmCost");
  const older: any = smartOrder({ quickProjectImportedCompleted: true, _historicalMaterialCost: 540 + 60,
    _inventoryLog: [{ catId: "smart95", materialCost: 540 }] });
  const { ctx } = sandbox("owner", older, { projectIncludedDirectionOrder: (o: any) => o });
  vm.runInContext(cost, ctx);
  assert.equal(ctx.orderFilmCost(older), 600, "no purchase: the snapshot as it is");
  older.smartFilmPurchase = { amount: 265 };
  assert.equal(ctx.orderFilmCost(older), 60 + 265);
  const fresh: any = { ...older, _historicalMaterialCost: 60, _historicalSmartFilmExcluded: true };
  assert.equal(ctx.orderFilmCost(fresh), 60 + 265);
});

test("the purchase is one row in the project's costs: film, sum and its price per sq ft; the manager sees no sum", () => {
  // Owner, 2026-12-22 (voice): «строка расходы по проекту… выбираю плёнку и сумму, система делит на квадратный фут».
  const order: any = smartOrder();
  const lines = () => [{ key: "l1", kind: "quick", qty: 150, smartFilm: true, excluded: false }];
  const extra = { projectLines: lines, fmtMoneyCents: (n: number) => `$${n.toFixed(2)}`, catalogLabel: (c: any) => c.name };
  const owner = sandbox("owner", order, extra);
  const estimate = owner.ctx.smartFilmPurchaseRowHtml(order);
  assert.match(estimate, /^<tr class="smart-film-purchase" data-smart-film-purchase="missing"[\s\S]*Не внесена/);
  assert.match(estimate, /<option value="smart95" selected>Smart Prime Imperial 95/, "the project's own smart film is picked");
  assert.doesNotMatch(estimate, /solar70/, "only smart films are offered");
  const history = owner.ctx.smartFilmPurchaseRowHtml(order, "history");
  assert.match(history, /hist-exp-item smart-film-purchase[\s\S]*hist-exp[\s\S]*Сумма, \$/);
  owner.ctx.setSmartFilmPurchase("o1", "amount", "750");
  assert.equal(owner.ctx.orderSmartFilmSqft(order), 150);
  assert.match(owner.ctx.smartFilmPurchaseRowHtml(order), /150 sq ft · <b data-smart-film-per-sqft>\$5\.00 за sq ft<\/b>/);
  assert.match(owner.ctx.smartFilmPurchaseRowHtml(order, "history"), /\$5\.00 за sq ft/);
  owner.ctx.setSmartFilmPurchase("o1", "catalogId", "solar70");
  assert.equal(order.smartFilmPurchase.catalogId, undefined, "a non-smart film is refused");

  (order as any).smartFilmPurchase = { entered: true };
  const manager = sandbox("manager", order, extra);
  assert.equal(manager.ctx.smartFilmPurchaseRowHtml(order), "", "the estimate's costs are the owner's");
  const shown = manager.ctx.smartFilmPurchaseRowHtml(order, "history");
  assert.match(shown, /закупка внесена/);
  assert.doesNotMatch(shown, /\$\d|<input|<select/);
  assert.match(manager.ctx.smartFilmPurchaseStatusHtml(order), /закупка внесена/);
  const solar = { id: "o2", extraServices: [{ id: "l2", quickProjectLine: true, unit: "sqft", qty: 10, catalogId: "solar70" }] };
  assert.equal(owner.ctx.smartFilmPurchaseRowHtml(solar), "", "solar and safety projects have no purchase row");
});

test("only one place to enter the sum: no separate block in the estimate or in «Прибыль проекта»", () => {
  assert.doesNotMatch(html + stages, /smartFilmPurchaseHtml|smartFilmFieldHtml/);
  assert.equal((html.match(/smartFilmPurchaseRowHtml\(o\)/g) || []).length, 1, "the estimate's «Прямые расходы проекта»");
  assert.equal((stages.match(/smartFilmPurchaseRowHtml\(o, 'history'\)/g) || []).length, 1, "the input card's «Расходы»");
});

test("the server keeps the stored purchase on a save from anyone but the owner", () => {
  const current = { orders: [{ id: "o1", smartFilmPurchase: { amount: 750, invoice: "F-1" } }, { id: "o2" }] };
  const managerSave: any = { orders: [{ id: "o1", smartFilmPurchase: { entered: true } }, { id: "o2", smartFilmPurchase: { amount: 1 } }] };
  protectSmartFilmPurchase(current, managerSave, false);
  assert.deepEqual(managerSave.orders[0].smartFilmPurchase, { amount: 750, invoice: "F-1" });
  assert.equal(managerSave.orders[1].smartFilmPurchase, undefined);
  const ownerSave: any = { orders: [{ id: "o1", smartFilmPurchase: { amount: 800 } }] };
  protectSmartFilmPurchase(current, ownerSave, true);
  assert.equal(ownerSave.orders[0].smartFilmPurchase.amount, 800);
});

test("everyone but the owner gets only «внесена», never the sum or the invoice", () => {
  const payload: any = { settings: {}, orders: [{ id: "o1", smartFilmPurchase: { amount: 750, invoice: "F-1" } }, { id: "o2", smartFilmPurchase: { invoice: "draft" } }] };
  const view = serviceSolutionsForViewer(payload, false) as any;
  assert.deepEqual(view.orders[0].smartFilmPurchase, { entered: true });
  assert.equal(view.orders[1].smartFilmPurchase, undefined);
  assert.equal(payload.orders[0].smartFilmPurchase.amount, 750, "the stored workspace is untouched");
  assert.equal((serviceSolutionsForViewer(payload, true) as any).orders[0].smartFilmPurchase.amount, 750);
  const copy: any = structuredClone(payload);
  redactSmartFilmPurchase(copy, true);
  assert.equal(copy.orders[0].smartFilmPurchase.amount, 750);
});

test("smart film is not written off the warehouse; the history card skips it", () => {
  const deduct = fn(html, "autoDeductInventoryForOrder");
  assert.match(deduct, /catalogIsSmartFilm\(catId\)\) return;/);
  assert.match(fn(stages, "historyIssueFilm"), /historyRowIsSmartFilm/);
  assert.match(fn(stages, "historyRowFilmCost"), /historyRowIsSmartFilm/);
});

test("a purchase entered in the project estimate rebuilds the open estimate in place", () => {
  const order = smartOrder({ status: "measured" });
  const refreshed: string[] = [];
  const { ctx, calls } = sandbox("owner", order, {
    document: { querySelector: (sel: string) => (sel.includes('data-workspace="project-estimate"') ? {} : null) },
    refreshProjectEstimateWorkspace: (oid: string) => refreshed.push(oid),
    historyRefresh: () => calls.push("historyRefresh"),
  });
  ctx.setSmartFilmPurchase("o1", "amount", "750");
  assert.deepEqual(refreshed, ["o1"]);
  assert.ok(!calls.includes("historyRefresh"));
});

test("excluding the smart direction takes its purchase out of the project's costs", () => {
  const order = smartOrder({
    status: "measured",
    excludedProjectDirections: ["smart_film"],
    extraServices: [
      { id: "l1", serviceType: "smart_film", unit: "sqft", qty: 150, catalogId: "smart95" },
      { id: "l2", serviceType: "solar_film", unit: "sqft", qty: 40, catalogId: "solar70" },
    ],
    smartFilmPurchase: { amount: 750 },
  });
  const { ctx } = sandbox("owner", order, {
    projectDirectionKeyFromScope: (scope: string) => scope || "solar_film",
    offeringServiceType: () => "", serviceOffering: () => null,
  });
  vm.runInContext(fn(stages, "projectDirectionExcluded"), ctx);
  vm.runInContext(fn(stages, "projectIncludedDirectionOrder"), ctx);
  const included = ctx.projectIncludedDirectionOrder(order);
  assert.equal(included.extraServices.length, 1);
  assert.equal(included.smartFilmPurchase, undefined);
  assert.equal(ctx.orderSmartFilmCost(included), 0);
  assert.equal(order.smartFilmPurchase.amount, 750, "the stored purchase stays on the project");
});

test("the same value sent twice (the field's blur after the rebuild) saves and redraws once", () => {
  const order = smartOrder({ status: "measured" });
  const { ctx, calls } = sandbox("owner", order);
  ctx.setSmartFilmPurchase("o1", "amount", "750");
  ctx.setSmartFilmPurchase("o1", "amount", "750");
  assert.equal(calls.filter(c => c === "save").length, 1);
  assert.equal(order.timeline.length, 1);
  ctx.setSmartFilmPurchase("o1", "invoice", "");
  assert.equal(calls.filter(c => c === "save").length, 1, "an empty invoice on a purchase without one is no change");
});

/** Owner, 2026-12-22, for the purchase request too: «Сумма» of smart film is his, other films keep it. */
const requestWorkspace = (requests: any[]) => ({
  settings: { catalog: [{ id: "smart95", category: "smart" }, { id: "solar70", category: "solar" }] }, orders: [], purchaseRequests: requests,
}) as any;
const filmRequest = (id: string, itemId: string, extra: any = {}) => ({
  id, kind: "film", itemId, status: "owner_decision", offer: { vendorId: "v1", qty: 40, amount: 900, eta: "2027-01-10" },
  invoice: { url: "https://x.test/i", amount: 900, attachedAt: "t1" }, ...extra,
});

test("the server never sends the sum of a smart film request to anyone but the owner", () => {
  const view = serviceSolutionsForViewer(requestWorkspace([filmRequest("s", "smart95"), filmRequest("r", "solar70")]), false) as any;
  const [smart, roll] = view.purchaseRequests;
  assert.equal("amount" in smart.offer, false);
  assert.equal("amount" in smart.invoice, false);
  assert.deepEqual([smart.offer.vendorId, smart.offer.qty, smart.offer.eta], ["v1", 40, "2027-01-10"]);
  assert.deepEqual([roll.offer.amount, roll.invoice.amount], [900, 900], "a roll film keeps its sum");
  const owner = serviceSolutionsForViewer(requestWorkspace([filmRequest("s", "smart95")]), true) as any;
  assert.equal(owner.purchaseRequests[0].offer.amount, 900);
});

test("the server takes no smart film sum from a manager and keeps the owner's", () => {
  const stored = requestWorkspace([filmRequest("s", "smart95"), filmRequest("r", "solar70")]);
  const next = requestWorkspace([
    filmRequest("s", "smart95", { offer: { vendorId: "v2", qty: 50 }, invoice: { url: "https://x.test/i", attachedAt: "t1" } }),
    filmRequest("r", "solar70", { offer: { amount: 700 } }),
    filmRequest("n", "smart95", { offer: { vendorId: "v1", qty: 10, amount: 5 }, invoice: { amount: 5, attachedAt: "t2" } }),
  ]);
  protectSmartFilmPurchase(stored, next, false);
  const [smart, roll, fresh] = next.purchaseRequests;
  assert.deepEqual([smart.offer.amount, smart.invoice.amount, smart.offer.vendorId], [900, 900, "v2"]);
  assert.equal(roll.offer.amount, 700, "the manager still fills in the sum of a roll film");
  assert.equal("amount" in fresh.offer, false);
  assert.equal("amount" in fresh.invoice, false);

  // Neither another film in the request nor another category in the catalog opens the sum.
  const renamed = requestWorkspace([filmRequest("s", "solar70", { offer: { amount: 1 }, invoice: null })]);
  renamed.settings.catalog[0].category = "solar";
  protectSmartFilmPurchase(stored, renamed, false);
  assert.equal(renamed.purchaseRequests[0].offer.amount, 900);

  const byOwner = requestWorkspace([filmRequest("s", "smart95", { offer: { amount: 1000 } })]);
  protectSmartFilmPurchase(stored, byOwner, true);
  assert.equal(byOwner.purchaseRequests[0].offer.amount, 1000);
});
