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
    orderRevenue: () => 5000, orderInstallerPayout: (o: any) => (o.crewPay ?? 1000) + (o.installerAdjustments || []).reduce((sum: number, item: any) => sum + item.amount, 0), orderGasExpense: () => 0, orderConsumablesExpense: () => 0,
    projectLatestScopeApproval: (o: any, key: string) => o.scopes?.[key] ? { scope: o.scopes[key] } : null,
    orderExtraServicesCost: () => 0, orderManualExpensesTotal: (o: any) => (o.extraExpenses || []).reduce((sum: number, item: any) => sum + item.amount, 0),
  });
  const legacy = ["historicalMeasuredFilmBasis", "orderMeasuredFilmCost", "canonicalOrderFilmCost", "canonicalCatalogCategory", "windowFilmCost", "orderFilmCutMaterialCost", "filmInventoryMaterialCost", "orderQuickLineMaterialCost", "orderFilmPriceGaps"];
  const pay = ["installerAdjustmentRows", "installerAdjustmentTotal", "projectIncludedDirectionOrder", "orderFilmCost", "orderGrossProfitForCommission", "managerPaySettings", "projectFrozenApprovedAmount", "projectSignedFrozenAmount", "projectLineLeftOutBySignedKp", "projectSmartPurchaseMissing", "projectMissingCosts", "managerOrderHold"];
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

test("both workspace entry points delegate to the one canonical film cost" , () => {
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
  assert.match(fn(stages, "historyEconomics"), /const filmGaps = [\s\S]*?orderFilmPriceGaps\(filmOrder, true\)/);
  assert.match(fn(html, "orderFilmPriceGaps"), /if \(!catalog \|\| catalogIsSmartFilm\(catalog\)\) return;/);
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
    state: { openOrderId: "o1" }, historyRefresh: () => { redraws += 1; },
  });
  vm.runInContext(["projectOpenWorkspaceId", "projectFieldBeingTyped", "projectRefreshWhenTyped", "projectDistanceRefresh", "projectDistanceRefreshNow"].map((name) => fn(stages, name)).join("\n"), ctx);
  ctx.projectDistanceRefresh("o1");
  assert.equal(redraws, 0, "the typed 750 is not saved yet");
  bill.defaultValue = "750";
  timers.shift()!();
  assert.equal(redraws, 1, "the redraw comes once the bill is taken");

  // The chosen address stays in its field: the distance for it must show at once.
  ctx.document.activeElement = { ...bill, defaultValue: "", classList: { contains: (name: string) => name === "addr-search-input" } };
  ctx.projectDistanceRefresh("o1");
  assert.equal(redraws, 2);

  // Another project's distance neither waits for the field nor redraws the open project afterwards.
  ctx.document.activeElement = null;
  ctx.projectDistanceRefresh("o2");
  assert.equal(redraws, 2);
  assert.match(fn(stages, "historyLoadContractors"), /projectRefreshWhenTyped\(/);
});

test("a manager's lines in the weekly statement: percent formula, no crew details, salary spread over the weeks", () => {
  const order = { id: "p1", number: "P-1", clientId: "c1", managerId: "m1", installerIds: ["m1", "i1"], laborHours: {} };
  const ctx: any = vm.createContext({
    Intl, db: { payrollWeekMarks: [{ userId: "m1", weekStart: "2027-02-08", amount: 500 }] }, getOrder: () => order, getClient: () => ({ name: "Test client" }),
    currentUser: () => ({ role: "owner" }), academyEsc: (value: unknown) => String(value), fmtMoney: (value: number) => `$${Number(value).toFixed(2)}`, fmtDate: (value: string) => value.slice(0, 10),
    projectLines: () => [{ name: "Crew work", qty: 10, unit: "sqft", installerPay: 77, installerIds: [] }],
    getUser: (id: string) => ({ id, role: id === "i1" ? "installer" : "manager" }), installerRateForQuickLine: () => 7.7,
    payrollSalaryAccruals: (_user: unknown, from: Date, to: Date) => Array.from({ length: Math.round((to.getTime() - from.getTime()) / 864e5) }, () => ({ amount: 100 / 3 })),
  });
  vm.runInContext(["payrollLaYmd", "payrollLaWeekday", "payrollAddDays", "payrollLaWall", "payrollPeriodBounds", "payrollActiveWeekMark", "payrollWeekPaid", "payrollLineKind", "installerStaffCrew", "installerLineContractorOnly", "installerLineCoefficient", "installerLineRate", "installerServiceShareLines", "payrollStatementServices", "payrollStatementRows", "payrollWeekStatementHtml"].map((name) => fn(stages, name)).join("\n"), ctx);
  const month = ctx.payrollPeriodBounds("month", 0, "", "", new Date("2027-02-10T20:00:00Z"));
  const salary = { kind: "salary", label: "Base salary", amount: 933.33 };
  const percent = { kind: "commission", orderId: "p1", label: "5% of profit", amount: 100, date: "2027-02-10T20:00:00Z" };
  const team = { kind: "team", orderId: null, label: "1% of another", amount: 20, date: "2027-02-03T20:00:00Z" };
  const rows = ctx.payrollStatementRows({ id: "m1" }, [salary], month.start, month.end);
  assert.equal(rows.length, 4);
  assert.equal(Math.round(rows.reduce((sum: number, row: any) => sum + row.amount, 0) * 100), 93333);
  const out = ctx.payrollWeekStatementHtml({ id: "m1" }, [salary, percent, team], month.start, month.end);
  assert.deepEqual([...out.matchAll(/data-payroll-week="([^"]+)"/g)].map((match: any) => match[1]), ["2027-02-01", "2027-02-08", "2027-02-15", "2027-02-22"]);
  assert.match(out, /5% of profit/);
  assert.match(out, /1% of another/);
  assert.doesNotMatch(out, /Crew work|ожидает закрытия|Силикон/);
  assert.match(out, /выплачено \$500\.00/);
  const week = ctx.payrollPeriodBounds("week", 0, "", "", new Date("2027-02-10T20:00:00Z"));
  assert.equal(ctx.payrollStatementRows({ id: "m1" }, [salary], week.start, week.end).length, 1);
  const crew = ctx.payrollWeekStatementHtml({ id: "i1" }, [{ kind: "per_sqft", orderId: "p1", label: "x", amount: 38.5, date: "2027-02-10T20:00:00Z" }], week.start, week.end);
  assert.match(crew, /Crew work/);
  assert.match(crew, /ожидает закрытия/);
  assert.match(crew, /Силикон/);
});

test("a hired person's payout changes only their own pay row, and the manager's percent stops waiting for it", () => {
  // The payout field of the entry card (#922) took the first cost tied to the service, whatever it was.
  const key = "direction:solar_film";
  const order = project([solarWindow], {
    serviceSchedules: [{ id: key, hiredNames: ["Test Helper"], installerIds: [] }],
    extraExpenses: [
      { id: "m", type: "material_purchase", label: "Silicone", amount: 300, serviceId: key },
      { id: "r", type: "labor", label: "Redo", amount: 120, serviceId: key, fault: "installer" },
      { id: "h", type: "labor", label: "Работа: Test Helper", amount: 0, performerKind: "freelance", performerName: "Test Helper", lineId: key },
      { id: "x", type: "labor", label: "Another service", amount: 200, serviceId: "line:other" },
    ],
  });
  const ctx = world(order);
  vm.runInContext([fn(stages, "historySchedule"), fn(stages, "historyLinkContractorPayout"), "let next = 0; function uid() { next += 1; return `new${next}`; }"].join("\n"), ctx);
  assert.equal(ctx.managerOrderHold(order), true, "the hired person's pay is not entered yet");
  ctx.historyLinkContractorPayout(order, key, 200);
  assert.deepEqual(plain(order.extraExpenses.map((item: any) => [item.id, item.amount])), [["m", 300], ["r", 120], ["h", 200], ["x", 200]]);
  assert.equal(ctx.managerOrderHold(order), false);
  // Without a row of their own the payout is added, and a cost of another service with the same sum stays there.
  order.extraExpenses = order.extraExpenses.filter((item: any) => item.id !== "h");
  ctx.historyLinkContractorPayout(order, key, 200);
  assert.deepEqual(plain(order.extraExpenses.map((item: any) => [item.id, item.amount, item.serviceId])), [["m", 300, key], ["r", 120, key], ["x", 200, "line:other"], ["new1", 200, key]]);
});

test("the owner's extra payment to an installer lowers the profit, but does not stand in for the missing crew pay", () => {
  const installerAdjustments = [{ id: "d1", userId: "i1", amount: 40 }];
  const paid = project([solarWindow], { installerAdjustments });
  assert.equal(world(paid).orderGrossProfitForCommission(paid), 5000 - 1040 - 100);
  assert.equal(world(paid).managerOrderHold(paid), false);
  const unpaid = project([solarWindow], { installerAdjustments, crewPay: 0 });
  assert.equal(world(unpaid).managerOrderHold(unpaid), true, "only the extra payment is entered, the crew's work is not");
});

test("a quick line the signed second КП left out adds no film cost and asks for no smart purchase, until its volume is agreed again", () => {
  const smartLine = { id: "l4", quickProjectLine: true, unit: "sqft", qty: 40, catalogId: "smart", serviceType: "smart_film" };
  const zero = (key: string) => ({ [key]: { amount: 0, scope: "v1", source: "signed_proposal" } });
  const signed = project([solarWindow], {
    extraServices: [solarLine, smartLine], kpVariantLinesOff: ["line:l1", "line:l4"], scopes: { "line:l1": "v1", "line:l4": "v1" },
    serviceApprovedAmounts: { ...zero("line:l1"), ...zero("line:l4") },
  });
  const ctx = world(signed);
  assert.equal(ctx.orderFilmCost(signed), 50 * 2, "only the measured windows");
  assert.deepEqual(plain(ctx.projectMissingCosts(signed)), []);
  const again = { ...signed, scopes: { "line:l1": "v2", "line:l4": "v2" } };
  assert.equal(ctx.orderFilmCost(again), 50 * 2 + 30 * 2);
  assert.deepEqual(plain(ctx.projectMissingCosts(again)), ["закупка смарт-плёнки"]);
  const bought = { ...signed, smartFilmPurchase: { amount: 750 } };
  assert.equal(ctx.orderFilmCost(bought), 50 * 2 + 750, "film the owner has already paid for stays a cost");
});
