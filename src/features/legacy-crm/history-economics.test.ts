import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const adjustments = stages.slice(stages.indexOf("function installerAdjustmentRows("), stages.indexOf("function installerAdjustmentWhen("));
const block = adjustments + stages.slice(stages.indexOf("function projectIsHistory(o) {"), stages.indexOf("// ---------- ИМПОРТ TINTWIZ"));
const managerPay = stages.slice(stages.indexOf("// ---------- ЗАРПЛАТА МЕНЕДЖЕРА"), stages.indexOf("function calcUserPayoutForPeriod("));

/** Owner, 2026-12-18: each service can have its own performer (staff, freelance or the owner, rate × unit),
 *  a typed project sum becomes a price per sq ft, and the card ends with the project's profit. */
function sandbox(order: any, opts: { staff?: number; managerPct?: number; gross?: boolean } = {}) {
  const calls: string[] = [];
  const users = [
    { id: "u_o1", role: "owner", name: "Zufar" },
    { id: "i1", role: "installer", name: "Ренат" },
    { id: "m1", role: "manager", name: "Данил", payConfig: { type: "commission", commissionPct: opts.managerPct ?? 5, ...(opts.gross ? { commissionBase: "gross", baseSalary: 2000, salesPlan: 50000 } : {}) } },
  ];
  const quick = (o: any) => (o.extraServices || []).filter((l: any) => l.quickProjectLine);
  let counter = 0;
  const ctx: any = vm.createContext({
    CLOSED_PROJECT_STATUSES: ["completed"],
    db: { users, orders: [order], settings: {} }, state: { currentUserId: "u_o1" },
    document: { querySelector: () => null },
    currentUser: () => users[0], getUser: (id: string) => users.find(u => u.id === id), getOrder: () => order,
    uid: () => `x${++counter}`, orderUserCanSeeMoney: () => true,
    orderRevenue: (o: any) => quick(o).reduce((s: number, l: any) => s + (Number(l.price) || 0), 0),
    fmtMoney: (n: number) => `$${Math.round(n)}`, fmtMoneyCents: (n: number) => `$${n.toFixed(2)}`,
    academyEsc: (v: any) => String(v ?? ""), jsQuote: (v: any) => String(v),
    projectHistoricalEntryLines: quick, projectLines: () => [],
    projectServiceGroups: (o: any) => quick(o).map((l: any) => ({ id: `line:${l.id}`, lines: [l], windows: [] })),
    projectServiceAssignment: () => ({ installerIds: [], installationAt: "" }),
    serviceOffering: () => null, serviceOfferingUnitShort: (l: any) => l.unit || "sq ft", projectLineUsesFilm: () => false,
    orderFilmCost: () => 0, historicalMeasuredFilmBasis: () => "",
    calcFilmPlan: () => ({}), filmPlanUsageByCatalog: () => ({}), quickFilmAllowanceFactor: () => 1.25,
    projectEstimateExpenseLabel: (t: string) => t, projectEstimateMarkChanged: () => {}, save: () => calls.push("save"),
    render: () => {}, preservePositionForNextRender: () => {}, refreshQuickProjectEntry: () => {},
    projectEstimateUpdateQuickLine: (_o: string, id: string, field: string, value: number) => {
      calls.push(`${id}:${field}=${value}`);
      const line = quick(order).find((l: any) => l.id === id);
      if (line) line[field] = value;
    },
    projectSetLinePrice: () => true,
    projectSetTotal: () => { calls.push("total"); return true; },
    projectTotalAdjustableLines: (o: any) => quick(o),
    orderInstallerPayoutBreakdown: () => ({ total: opts.staff ?? 0, byInstaller: opts.staff ? [{ name: "Ренат + Нурик", amount: opts.staff }] : [] }),
  });
  vm.runInContext(block, ctx);
  if (opts.gross) vm.runInContext(managerPay, ctx);
  return { ctx, calls };
}
const line = (id: string, qty: number, price = 0, unit = "sq ft") => ({ id, quickProjectLine: true, label: id, qty, unit, price });
const order = (extra: any = {}): any => ({ id: "o1", status: "completed", quickEntry: true, managerId: "m1", installerIds: [], extraServices: [], extraExpenses: [], ...extra });

test("a performer's pay is rate × unit; «за работу» ignores the count", () => {
  const o = order({ extraServices: [line("smart", 86, 5000)] });
  const { ctx } = sandbox(o);
  ctx.historyAddLabor("o1", "line:smart");
  const labor = o.extraExpenses[0];
  assert.equal(labor.type, "labor");
  assert.equal(labor.serviceId, "line:smart");
  ctx.historyUpdateLabor("o1", labor.id, "performerKind", "owner");
  ctx.historyUpdateLabor("o1", labor.id, "label", "монтаж коробок");
  ctx.historyUpdateLabor("o1", labor.id, "laborRate", 300);
  ctx.historyUpdateLabor("o1", labor.id, "laborUnit", "each");
  ctx.historyUpdateLabor("o1", labor.id, "laborQty", 2);
  assert.equal(labor.amount, 600);
  assert.match(labor.label, /Вы \(владелец\).*монтаж коробок/);
  ctx.historyUpdateLabor("o1", labor.id, "laborUnit", "fixed");
  assert.equal(labor.amount, 300);
  ctx.historyUpdateLabor("o1", labor.id, "laborUnit", "zone");
  ctx.historyUpdateLabor("o1", labor.id, "laborRate", 50);
  ctx.historyUpdateLabor("o1", labor.id, "laborQty", 5);
  assert.equal(labor.amount, 250);
  ctx.historyAddLabor("o1", "line:gone");
  assert.equal(o.extraExpenses.length, 1, "a cost goes only on a service of this project");
});

test("a payment to a performer is a row of the costs at the bottom, with who, for what and the rate", () => {
  const o = order({ extraServices: [line("smart", 86, 5000)] });
  const { ctx } = sandbox(o);
  ctx.historyAddLabor("o1", "line:smart");
  const html = ctx.historyExpensesSectionHtml(o, ctx.historyRows(o), {}, 5);
  assert.match(html, /<option value="labor" selected>Оплата исполнителю<\/option>/);
  assert.match(html, /historyUpdateLabor/);
  assert.match(html, /data-hist-add-expense/);
});

test("a typed sum with no prices is shared by sq ft, cents kept, and each service shows its $/sq ft", () => {
  const o = order({ extraServices: [line("a", 60), line("b", 26)] });
  const { ctx, calls } = sandbox(o);
  ctx.historySetTotal("o1", 5000);
  assert.ok(!calls.includes("total"), "nothing priced yet, so the sum is distributed, not scaled");
  assert.equal(o.extraServices[0].price, 3488.37);
  assert.equal(o.extraServices[1].price, 1511.63);
  assert.equal(Math.round((o.extraServices[0].price + o.extraServices[1].price) * 100), 500000);
  assert.match(ctx.historyRateNoteHtml(ctx.historyRows(o)[0]), /\$58\.14/);
});

test("services without sq ft split the sum equally; priced services are scaled as before", () => {
  const o = order({ extraServices: [line("a", 2, 0, "шт."), line("b", 3, 0, "шт."), line("c", 1, 0, "шт.")] });
  const { ctx } = sandbox(o);
  ctx.historyDistributeTotal(o, 100);
  assert.deepEqual(o.extraServices.map((l: any) => l.price), [33.33, 33.33, 33.34]);
  const priced = order({ extraServices: [line("a", 10, 400)] });
  const second = sandbox(priced);
  second.ctx.historySetTotal("o1", 500);
  assert.ok(second.calls.includes("total"));
});

test("Zufar's smart project: $5000, 86 sq ft — cost, gross, manager, tax reserve and net", () => {
  const o = order({
    extraServices: [line("smart", 86, 5000)],
    extraExpenses: [
      { id: "m", type: "material_purchase", amount: 1310, serviceId: "line:smart" },
      { id: "f", type: "labor", performerKind: "freelance", performerName: "Штукатур", laborUnit: "fixed", laborRate: 200, laborQty: 1, amount: 200, serviceId: "line:smart" },
      { id: "w", type: "labor", performerKind: "owner", laborUnit: "each", laborRate: 300, laborQty: 2, amount: 600, serviceId: "line:smart" },
      { id: "s", type: "gas", amount: 99, stageDerived: true },
    ],
    installerIds: ["i1"],
  });
  const { ctx } = sandbox(o, { staff: 852 });
  const e = ctx.historyEconomics(o);
  assert.equal(e.revenue, 5000);
  assert.equal(e.materials, 1310);
  assert.equal(e.labor, 800);
  assert.equal(e.staff, 852);
  assert.equal(e.cost, 2962);
  assert.equal(e.gross, 2038);
  assert.equal(Math.round(e.perSqft * 100) / 100, 58.14);
  // Payroll pays Danil 5% of the project sum; the card shows the same, so the two never disagree.
  assert.equal(e.managerPay, 250);
  assert.equal(e.taxPct, 20);
  assert.equal(Math.round(e.tax * 100) / 100, 357.6);
  assert.equal(Math.round(e.net * 100) / 100, 1430.4);
  const html = ctx.historyEconomicsHtml(o, true);
  for (const part of ["Прибыль проекта", "Себестоимость", "Валовая прибыль", "Менеджеру Данил: 5%", "Резерв на налоги", "historySetTaxReservePct", "маржа 29%", "Ренат + Нурик"]) assert.ok(html.includes(part), part);
  ctx.historySetTaxReservePct("o1", 25);
  assert.equal(ctx.db.settings.projectTaxReservePct, 25);
  assert.equal(ctx.historyEconomics(o).taxPct, 25);
});

// Owner, 2026-12-18 (Данил): «оклад у него $2000, и 5% от валовой прибыли».
test("a manager paid from the gross profit: 5% of $2,038, and the card says so", () => {
  const o = order({
    extraServices: [line("smart", 86, 5000)],
    extraExpenses: [
      { id: "m", type: "material_purchase", amount: 1310, serviceId: "line:smart" },
      { id: "f", type: "labor", performerKind: "freelance", laborUnit: "fixed", laborRate: 200, laborQty: 1, amount: 200, serviceId: "line:smart" },
      { id: "w", type: "labor", performerKind: "owner", laborUnit: "each", laborRate: 300, laborQty: 2, amount: 600, serviceId: "line:smart" },
    ],
    installerIds: ["i1"],
  });
  const { ctx } = sandbox(o, { staff: 852, gross: true });
  const e = ctx.historyEconomics(o);
  assert.equal(e.gross, 2038);
  assert.equal(e.managerBase, "gross");
  assert.equal(e.managerPay, 101.9);
  assert.equal(Math.round(e.tax * 100) / 100, 387.22);
  assert.equal(Math.round(e.net * 100) / 100, 1548.88);
  // Payroll takes the same gross from the card, so the card and «Зарплата» never disagree.
  assert.equal(ctx.orderGrossProfitForCommission(o), 2038);
  assert.equal(ctx.managerCommissionAmount(o, ctx.getUser("m1")), 101.9);
  assert.ok(ctx.historyEconomicsHtml(o, true).includes("Менеджеру Данил: 5% от валовой прибыли"));
});

/** Owner, 2026-12-20: «предусмотреть возможность добавления наёмных сотрудников» — a hired person is added
 *  next to the staff in «Исполнители проекта»; the pay is a project cost, never payroll. */
test("«+ Наёмный» adds a hired performer's pay row to the project's costs", () => {
  const o = order({ extraServices: [line("protect", 423, 2700)] });
  const { ctx, calls } = sandbox(o);
  ctx.historyAddHired("o1");
  const hired = o.extraExpenses[0];
  assert.equal(hired.type, "labor");
  assert.equal(hired.performerKind, "freelance");
  assert.equal(hired.serviceId, "line:protect", "one service: the hired person goes on it");
  assert.ok(calls.includes("save"));
  ctx.historyUpdateLabor("o1", hired.id, "performerName", "Сергей");
  ctx.historyUpdateLabor("o1", hired.id, "label", "доделка силикона");
  ctx.historyUpdateLabor("o1", hired.id, "laborRate", 580);
  assert.equal(hired.amount, 580);
  const chips = ctx.historyHiredChipsHtml(o);
  assert.match(chips, /Сергей · наёмный · \$580/);
  assert.match(chips, /hist-chip on hist-chip-hired/);
});

test("with several services the hired performer is project-wide, and staff pay rows are not hired chips", () => {
  const o = order({
    extraServices: [line("a", 60), line("b", 26)],
    extraExpenses: [
      { id: "own", type: "labor", performerKind: "owner", laborUnit: "each", laborRate: 300, laborQty: 2, amount: 600 },
      { id: "sub", type: "subcontractor", label: "Электрик Олег — розетка", amount: 150 },
    ],
  });
  const { ctx } = sandbox(o);
  ctx.historyAddHired("o1");
  const hired = o.extraExpenses[2];
  assert.equal(hired.performerKind, "freelance");
  assert.equal(hired.serviceId, undefined, "no service picked yet: a project-wide cost");
  const people = ctx.historyHiredOnProject(o).map((item: any) => item.name);
  assert.deepEqual(people, ["Электрик Олег", "Внештатный"], "the owner's own work is not a hired person");
});

test("a contractor from the service-providers list is picked onto the project as hired", () => {
  const o = order({ extraServices: [line("protect", 40, 800)] });
  const { ctx } = sandbox(o);
  ctx.__histContractors = [{ id: "c1", name: "Oleg Electric" }];
  ctx.historyPickContractor("o1", "Oleg Electric");
  assert.equal(o.extraExpenses[0].performerName, "Oleg Electric");
  assert.equal(o.extraExpenses[0].performerKind, "freelance");
  assert.match(ctx.historyHiredChipsHtml(o), /Oleg Electric · наёмный/);
  assert.equal(ctx.historyContractorPickHtml(o), "", "a hired contractor is not offered a second time");
});

test("the name field suggests «Подрядчики» and people hired before", () => {
  const o = order({ extraServices: [line("smart", 86, 5000)], extraExpenses: [
    { id: "f", type: "labor", performerKind: "freelance", performerName: "Сергей", laborUnit: "fixed", laborRate: 580, amount: 580, serviceId: "line:smart" },
  ] });
  const { ctx } = sandbox(o);
  ctx.__histContractors = [{ name: "Oleg Electric" }, { name: "сергей" }];
  const names = ctx.historyHiredNames();
  assert.equal(names.length, 2, "one name once, whatever the case");
  assert.ok(names.includes("Oleg Electric") && names.includes("сергей"));
  const html = ctx.historyExpensesSectionHtml(o, ctx.historyRows(o), {}, 5);
  assert.match(html, /<datalist id="hist-hired-names">.*<option value="Oleg Electric">/);
  assert.match(html, /data-hist-hired-name list="hist-hired-names"/);
});

test("an extra payment to an installer is counted once, with a crew and without one, on its own line", () => {
  const extra = { installerAdjustments: [{ id: "d1", userId: "i1", amount: 40 }, { id: "d2", userId: "i1", amount: 9, archived: true }] };
  const alone = order({ extraServices: [line("smart", 86, 5000)], ...extra });
  const bare = order({ extraServices: [line("smart", 86, 5000)] });
  const a = sandbox(alone).ctx, b = sandbox(bare).ctx;
  assert.equal(a.historyEconomics(alone, a.historyRows(alone), {}).staff, 40);
  assert.match(a.historyEconomicsHtml(alone, a.historyRows(alone), {}), /Доплаты монтажникам/);
  assert.doesNotMatch(b.historyEconomicsHtml(bare, b.historyRows(bare), {}), /Доплаты монтажникам/);
  // The crew's sum already holds the extra payment.
  alone.installerIds = ["i1"];
  const crew = sandbox(alone, { staff: 300 }).ctx;
  const result = crew.historyEconomics(alone, crew.historyRows(alone), {});
  assert.deepEqual([result.staff, result.adjustments], [300, 40]);
});
