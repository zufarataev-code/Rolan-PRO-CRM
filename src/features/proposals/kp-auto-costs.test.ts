import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return source.slice(start + 1, source.indexOf("\n}", start) + 2);
}

function legacy(flag: boolean) {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], installationDoneAt: new Date().toISOString() };
  const context: any = vm.createContext({
    db: {
      settings: { automations: { kpCostAllocation: flag }, pricingDefaults: { consumablesPerSqft: 2, gasPerKm: 0 } },
      orders: [order],
      supplies: [
        { id: "s1", name: "Салфетки", category: "cleaning", costPerUnit: 4 },
        { id: "s2", name: "Силикон", category: "installation", costPerUnit: 9 },
      ],
      warehouseReceipts: [
        { kind: "supply", supplyId: "s1", total: 900, date: new Date().toISOString() },
        { kind: "supply", supplyId: "s2", total: 400, date: new Date().toISOString() },
      ],
      smallConsumablePurchases: [],
    },
    state: {},
    uid: () => "id1",
    save: () => undefined,
    render: () => undefined,
    getOrder: (id: string) => (id === order.id ? order : null),
    currentUser: () => ({ id: "u1", role: "owner" }),
    orderUserCanSeeMoney: () => true,
    orderUserCanSeeInternalEconomics: () => true,
    orderRevenue: () => 2000,
    orderFilmCost: () => 400,
    orderInstallerPayout: () => 300,
    orderPSS: () => ({ total: 900, manager: 100 }),
    orderActualAreaSqft: () => 500,
    orderGasExpense: () => 0,
    orderExplicitExpense: (o: any, type: string) => (o.extraExpenses || []).find((row: any) => row.type === type) || null,
    projectHistoricalEntryLines: () => [],
    ensureSupplies: () => context.db.supplies,
    fmtMoney: (value: number) => `$${value}`,
    academyEsc: (value: unknown) => String(value),
    jsQuote: (value: unknown) => String(value),
    cloudStatus: () => undefined,
    openProposalWizard: () => undefined,
  });
  for (const name of [
    "proposalCostLineDefs", "proposalCostLine", "proposalCostLineAuto", "proposalCostExtraLines", "proposalCostExtraPresets",
    "kpCostAllocationOn", "smallConsumableWindowStart", "supplyCountsInSmallPool", "smallConsumablePurchasesTotal",
    "smallConsumableInstalledSqft", "smallConsumablesRateNow", "proposalKpConsumablesAmount", "proposalKpSiliconeCost",
    "proposalKpExtraRows", "proposalKpMargin", "proposalKpFilmRowHtml", "proposalKpAutoCostsHtml", "proposalCostLinesTotal", "proposalCostLinesHtml",
    "proposalTeamProfitKey", "proposalTeamProfitFromServer", "proposalTeamProfitHtml",
  ]) vm.runInContext(fn(stages, name), context);
  vm.runInContext(fn(cloud, "orderConsumablesExpense"), context);
  return { context, order };
}

test("with the switch off the KP still asks for the old cost boxes", () => {
  const { context, order } = legacy(false);
  const html = context.proposalCostLinesHtml(order);
  assert.match(html, /Расход КП: Расходники/);
  assert.doesNotMatch(html, /data-kp-auto-costs/);
  assert.equal(context.orderConsumablesExpense(order), 1000);
});

test("with the switch on film, payroll and the three-month consumables rate are read-only", () => {
  const { context, order } = legacy(true);
  // 900 of napkins over 500 installed sq ft. Silicone receipt stays out of the pool.
  assert.equal(context.smallConsumablePurchasesTotal(), 900);
  assert.equal(context.smallConsumablesRateNow().source, "rolling");
  assert.equal(context.proposalKpConsumablesAmount(order), 900);
  assert.equal(context.orderConsumablesExpense(order), 900);
  const html = context.proposalCostLinesHtml(order);
  assert.match(html, /data-kp-auto-costs/);
  assert.match(html, /Плёнка/);
  assert.match(html, /Зарплата монтажа/);
  assert.match(html, /Мелкие расходники/);
  assert.match(html, /\+ Расход/);
  assert.doesNotMatch(html, /Расход КП: Расходники/);
  assert.match(html, /Чистая маржа/);
  assert.match(html, /Налог 25%/);
});

test("with the switch on the manager sees no film cost or crew pay", () => {
  const { context, order } = legacy(true);
  context.orderUserCanSeeInternalEconomics = () => false;
  order.extraExpenses.push({ id: "e1", type: "other", label: "Электрик", amount: 250, kpCostLine: "extra" });
  const html = context.proposalCostLinesHtml(order);
  assert.match(html, /data-kp-auto-costs/);
  assert.match(html, /Мелкие расходники/);
  assert.match(html, /Электрик/);
  assert.doesNotMatch(html, /Плёнка/);
  assert.doesNotMatch(html, /Зарплата монтажа/);
  assert.doesNotMatch(html, /Чистая маржа/);
});

test("the manager sees the project's cost and gross profit that the server counts, and never the crew pay", async () => {
  const { context, order } = legacy(true);
  context.orderUserCanSeeInternalEconomics = () => false;
  const asked: string[] = [];
  context.setTimeout = (run: () => void) => run();
  context.fetch = async (url: string) => {
    asked.push(url);
    return { ok: true, json: async () => ({ data: { projectId: "o1", price: 2000, cost: 1700, profit: 300, pct: 15, smart: true, smartFilm: "estimate", smartParts: [], crew: "reference" } }) };
  };
  assert.match(context.proposalCostLinesHtml(order), /data-kp-team-profit="o1" data-state="loading"[\s\S]*считается/);
  await new Promise(resolve => setImmediate(resolve));
  const html = context.proposalCostLinesHtml(order);
  assert.deepEqual(asked, ["/api/v1/crm-ui/team-profit?projectId=o1"]);
  assert.match(html, /data-state="ready"[\s\S]*Себестоимость[\s\S]*\$1700[\s\S]*Валовая прибыль[\s\S]*\$300 · 15\.0%/);
  assert.match(html, /Прибыль ниже 20%/);
  assert.match(html, /по цене закупки из каталога/);
  assert.match(html, /нет блока питания/);
  assert.match(html, /почасовых монтажников посчитан по ставкам услуг/);
  assert.doesNotMatch(html, /Зарплата монтажа|Чистая маржа|\$400/);
  assert.equal(asked.length, 1, "the same project is not asked twice while nothing changed");
});

test("smart film shows the owner's purchase, and the manager sees neither its sum nor the installers' pay", () => {
  const { context, order } = legacy(true);
  context.orderUsesSmartFilm = () => true;
  context.orderSmartFilmPurchaseMissing = () => false;
  assert.match(context.proposalCostLinesHtml(order), /data-kp-film-smart="entered"[^\n]*закупка внесена[^\n]*\$400/);
  context.orderUserCanSeeInternalEconomics = () => false;
  const manager = context.proposalCostLinesHtml(order);
  assert.match(manager, /закупка внесена/);
  assert.doesNotMatch(manager, /\$400|\$300|Зарплата монтажа|Чистая маржа/);
  context.orderSmartFilmPurchaseMissing = () => true;
  assert.match(context.proposalCostLinesHtml(order), /data-kp-film-smart="missing"[^\n]*закупка не внесена/);
});
