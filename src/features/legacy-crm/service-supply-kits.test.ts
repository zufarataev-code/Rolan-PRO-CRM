import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const kits = html.slice(html.indexOf("// ---------- НАБОР РАСХОДНИКОВ НА ГРУППУ УСЛУГ"), html.indexOf("function serviceOfferingIncludes(offering) {"));
const plain = (v: any) => JSON.parse(JSON.stringify(v));
const history = stages.slice(stages.indexOf("function projectIsHistory(o) {"), stages.indexOf("// ---------- ИМПОРТ TINTWIZ"));

/** Owner, 2026-12-18: consumables go through the warehouse, and each service group has its own kit. */
function kitSandbox(supplies: any[], role = "owner") {
  let counter = 0;
  const ctx: any = vm.createContext({
    db: { supplies, settings: {} },
    currentUser: () => ({ role }), uid: () => `n${++counter}`, save: () => {}, render: () => {}, alert: () => {},
    ensureSupplies: () => supplies, orderFilmCost: () => 0, historicalMeasuredFilmBasis: () => "",
    serviceOfferingDirection: (type: string) => ({ smart_film: "smart", safety_film: "protective", solar_film: "solar" } as any)[type] || "",
    serviceOfferingUnitShort: (offering: any) => offering?.unit || "sq ft",
    academyEsc: (v: any) => String(v ?? ""), fmtMoney: (n: number) => `$${n}`, supplyUnitLabel: (u: string) => u,
  });
  vm.runInContext(kits, ctx);
  return ctx;
}

test("standard consumables join the warehouse at zero, reuse what is there, and fill each group's kit", () => {
  const supplies = [{ id: "s_canal", name: "Кабель-канал 20 мм", unit: "m", qty: 40, costPerUnit: 1 }, { id: "s_gofra", name: "Гофра", unit: "m", qty: 30 }];
  const ctx = kitSandbox(supplies);
  const added = ctx.addStandardConsumables();
  assert.equal(added, 9, "only the missing ones are created");
  assert.equal(supplies.filter((s: any) => /канал/i.test(s.name)).length, 1, "the cable channel already on stock is reused");
  assert.ok(supplies.filter((s: any) => !["s_canal", "s_gofra"].includes(s.id)).every((s: any) => s.qty === 0));
  const names = (direction: string) => plain(ctx.serviceKit(direction).map((item: any) => item.supply.name));
  assert.deepEqual(names("protective"), ["Силикон", "Салфетки", "Шампунь для монтажного раствора", "Лезвия"]);
  assert.ok(names("smart").includes("Кабель-канал 20 мм"));
  assert.ok(names("smart").includes("Гофра"));
  assert.ok(names("smart").includes("Блок питания"));
  assert.ok(names("smart").length > names("protective").length, "smart has the biggest kit");
  assert.equal(ctx.addStandardConsumables(), 0, "a second press adds nothing");
  assert.equal(ctx.serviceKit("protective").length, 4);
  assert.match(ctx.serviceKitsEditorHtml(), /Защитная[\s\S]*Силикон/);
  const manager = kitSandbox([], "installer");
  assert.equal(manager.addStandardConsumables(), 0);
});

test("a service without its own norms takes its group's kit by sq ft; its own norms or a per-piece unit win", () => {
  const supplies = [{ id: "sil", name: "Силикон", unit: "pcs", costPerUnit: 6 }, { id: "nap", name: "Салфетки", unit: "pack", costPerUnit: 4 }];
  const ctx = kitSandbox(supplies);
  ctx.db.settings.serviceSupplyKits = { protective: [{ id: "k1", supplyId: "sil", qtyPerSqft: 0.02 }, { id: "k2", supplyId: "nap", qtyPerSqft: 0 }] };
  ctx.serviceOfferingSupplies = () => [];
  const items = ctx.serviceOfferingSupplyItemsFor({ id: "safety", unit: "sq ft" }, 100, [{ id: "m", supplyId: "nap", qty: 1 }], "safety_film");
  assert.deepEqual(plain(items.map((i: any) => [i.supplyId, i.qty, !!i.auto])), [["sil", 2, true], ["nap", 1, false]], "no norm, no auto line; the hand-typed line stays");
  assert.deepEqual(plain(ctx.serviceOfferingSupplyItemsFor({ id: "work", unit: "шт." }, 5, [], "safety_film")), []);
  ctx.serviceOfferingSupplies = () => [{ supplyId: "nap", qtyPerUnit: 0.1, supply: supplies[1] }];
  assert.deepEqual(plain(ctx.serviceOfferingSupplyItemsFor({ id: "own", unit: "sq ft" }, 100, [], "safety_film").map((i: any) => [i.supplyId, i.qty])), [["nap", 10]]);
  assert.equal(ctx.serviceKitCostPerSqft("protective"), 0.12);
});

function cardSandbox(order: any, supplies: any[], kit: any[]) {
  let counter = 0;
  const users = [{ id: "u_o1", role: "owner", name: "Zufar" }];
  const quick = (o: any) => (o.extraServices || []).filter((l: any) => l.quickProjectLine);
  const ctx: any = vm.createContext({
    CLOSED_PROJECT_STATUSES: ["completed"], db: { users, orders: [order], settings: {} }, state: { currentUserId: "u_o1" },
    document: { querySelector: () => null }, currentUser: () => users[0], getUser: (id: string) => users.find(u => u.id === id), getOrder: () => order,
    uid: () => `x${++counter}`, orderUserCanSeeMoney: () => true,
    orderRevenue: (o: any) => quick(o).reduce((s: number, l: any) => s + (Number(l.price) || 0), 0),
    fmtMoney: (n: number) => `$${Math.round(n)}`, fmtMoneyCents: (n: number) => `$${n.toFixed(2)}`,
    academyEsc: (v: any) => String(v ?? ""), jsQuote: (v: any) => String(v),
    projectHistoricalEntryLines: quick, projectLines: () => [],
    projectServiceGroups: (o: any) => quick(o).map((l: any) => ({ id: `line:${l.id}`, lines: [l], windows: [] })),
    projectServiceAssignment: () => ({ installerIds: [], installationAt: "" }),
    serviceOffering: () => null, serviceOfferingUnitShort: () => "sq ft", projectLineUsesFilm: () => false,
    orderFilmCost: () => 0, historicalMeasuredFilmBasis: () => '',
    calcFilmPlan: () => ({}), filmPlanUsageByCatalog: () => ({}), quickFilmAllowanceFactor: () => 1.25,
    projectEstimateExpenseLabel: (t: string) => t, projectEstimateMarkChanged: () => {}, save: () => {},
    render: () => {}, preservePositionForNextRender: () => {}, refreshQuickProjectEntry: () => {},
    ensureSupplies: () => supplies, supplyUnitLabel: (u: string) => u, serviceKit: () => kit,
    orderInstallerPayoutBreakdown: () => ({ total: 0, byInstaller: [] }),
  });
  vm.runInContext(history, ctx);
  return ctx;
}

test("each service shows what it took from the warehouse, offers the rest of its kit, and the profit counts it", () => {
  const supplies = [{ id: "sil", name: "Силикон", unit: "pcs", costPerUnit: 6 }, { id: "nap", name: "Салфетки", unit: "pack", costPerUnit: 4 }, { id: "alc", name: "Спирт", unit: "l", costPerUnit: 10 }];
  const kit = [{ supplyId: "sil", supply: supplies[0] }, { supplyId: "nap", supply: supplies[1] }];
  const o: any = { id: "o1", status: "completed", quickEntry: true, installerIds: [], extraExpenses: [],
    extraServices: [{ id: "l1", quickProjectLine: true, label: "Защитная", serviceType: "safety_film", qty: 100, unit: "sq ft", price: 1500, supplyItems: [{ id: "a", supplyId: "sil", qty: 2, auto: true }] }] };
  const ctx = cardSandbox(o, supplies, kit);
  const row = ctx.historyRows(o)[0];
  let html = ctx.historySuppliesHtml(o, row, true);
  assert.match(html, /Силикон <small>по норме<\/small>/);
  assert.match(html, /\+ Салфетки/);
  assert.doesNotMatch(html, /\+ Силикон/, "what is already in the service is not offered again");
  assert.match(html, /Другой расходник со склада[\s\S]*Спирт/);
  ctx.historyAddSupply("o1", "l1", "nap");
  ctx.historyUpdateSupply("o1", "l1", "a", 3);
  assert.equal(o.extraServices[0].supplyItems[0].auto, undefined, "a hand-typed count stops following the norm");
  assert.equal(ctx.historyRowSupplyCost(o, row), 3 * 6 + 1 * 4);
  html = ctx.historyExpensesSectionHtml(o, [row], {}, 5);
  assert.match(html, /Расходники со склада/);
  const e = ctx.historyEconomics(o);
  assert.equal(e.supplies, 22);
  assert.equal(e.cost, 22);
  ctx.historyDeleteSupply("o1", "l1", "a");
  assert.equal(o.extraServices[0].supplyItems.length, 1);
});
