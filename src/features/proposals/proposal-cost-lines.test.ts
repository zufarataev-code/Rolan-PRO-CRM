import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { validateProjectDirectExpenses } from "../legacy-crm/project-direct-expenses";

// Owner, 2026-12-18: the КП window keeps the project's internal cost lines; they feed the cost price
// and profitability and never reach the client. No KPI.
// Owner, 2026-12-20: «убавь расходы как обязательные поля… парковка редкость, доставка тоже… он должен
// добавлять доп расходы… делаем мягко». No line is required, nothing waits on them, and the manager adds
// extra lines (электрик, подъёмник / допуск, аренда…) with «+ Расход».
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return source.slice(start + 1, source.indexOf("\n}", start) + 2);
}

function legacy(order: Record<string, any>, role = "manager", areaSqft = 10) {
  const saved: number[] = [];
  const context: any = vm.createContext({
    db: { settings: { pricingDefaults: { gasPerKm: 1, consumablesPerSqft: 2 } } },
    state: {},
    saved,
    uid: (() => { let n = 0; return () => `id${++n}`; })(),
    save: () => saved.push(1),
    getOrder: (id: string) => (id === order.id ? order : null),
    currentUser: () => ({ id: "u1", role }),
    orderUserCanSeeMoney: () => true,
    orderUserCanSeeInternalEconomics: () => role === "owner",
    orderRevenue: () => 1000,
    orderPSS: (o: any) => ({ total: context.orderGasExpense(o) + context.orderConsumablesExpense(o) + context.orderManualExpensesTotal(o) }),
    orderActualAreaSqft: () => areaSqft,
    projectHistoricalEntryLines: () => [],
    fmtMoney: (value: number) => `$${value}`,
    academyEsc: (value: unknown) => String(value),
    jsQuote: (value: unknown) => String(value),
    cloudStatus: () => undefined,
    openProposalWizard: () => undefined,
  });
  for (const name of ["proposalCostLineDefs", "proposalCostExtraPresets", "proposalCostLine", "proposalCostExtraLines", "proposalCostLineAuto",
    "proposalCostLinesTotal", "proposalCostLinesHtml", "proposalWizardCostRedraw", "proposalCostAmount", "proposalWizardSetCostLine",
    "proposalWizardAddCostLine", "proposalWizardSetCostExtra", "proposalWizardRemoveCostExtra", "proposalEstimateWorkspaceRedraw",
    "proposalKpExtraRows", "proposalTeamProfitKey", "proposalTeamProfitFromServer", "proposalTeamProfitHtml"]) vm.runInContext(fn(stages, name), context);
  for (const name of ["orderExplicitExpense", "orderGasExpense", "orderConsumablesExpense", "orderManualExpensesTotal"]) {
    vm.runInContext(fn(cloud, name), context);
  }
  return context;
}

test("no cost line is required: an empty block shows only Расходники and Выезд and asks for nothing", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const crm = legacy(order, "manager", 0);
  const html = crm.proposalCostLinesHtml(order);
  assert.doesNotMatch(html, /обязательно|Не заполнено|поставьте 0|missing/);
  assert.match(html, /data-kp-cost="consumables"[\s\S]*data-kp-cost="trip"/);
  assert.doesNotMatch(html, /data-kp-cost="(delivery|parking|other)"/, "rare lines wait behind «+ Расход»");
  assert.match(html, /\+ Расход:[\s\S]*Электрик[\s\S]*Подъёмник \/ допуск[\s\S]*Аренда[\s\S]*Доставка[\s\S]*Парковка[\s\S]*Другой расход/);
  assert.equal(crm.proposalCostLinesTotal(order), 0);
  assert.equal(typeof crm.proposalCostLineIssues, "undefined");

  crm.proposalWizardSetCostLine("o1", "consumables", "35");
  crm.proposalWizardSetCostLine("o1", "trip", "12,5");
  assert.equal(crm.proposalCostLinesTotal(order), 47.5);
  // Clearing a box removes the line; a negative value is refused.
  crm.proposalWizardSetCostLine("o1", "trip", "");
  assert.equal(crm.proposalCostLine(order, "trip"), null);
  crm.proposalWizardSetCostLine("o1", "trip", "-5");
  assert.equal(crm.proposalCostLine(order, "trip"), null);
  assert.ok(order.extraExpenses.every((row: any) => typeof row.amount === "number" && row.projectDirect === true && row.kpCostLine));
});

test("«+ Расход» adds the manager's own lines: a named extra, a renamed one, Доставка; each can be removed", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const crm = legacy(order, "manager", 0);
  crm.proposalWizardAddCostLine("o1", "Электрик");
  const electrician = crm.proposalCostExtraLines(order)[0];
  assert.equal(electrician.label, "Электрик");
  assert.equal(electrician.type, "other");
  assert.equal(electrician.amount, 0);
  crm.proposalWizardSetCostExtra("o1", electrician.id, "amount", "250");
  crm.proposalWizardAddCostLine("o1", "Другой расход");
  const own = crm.proposalCostExtraLines(order)[1];
  assert.equal(own.label, "");
  crm.proposalWizardSetCostExtra("o1", own.id, "label", "Пропуск в здание");
  crm.proposalWizardSetCostExtra("o1", own.id, "amount", "40");
  crm.proposalWizardSetCostExtra("o1", own.id, "amount", "-1");
  assert.equal(own.amount, 40, "a negative sum is refused");
  crm.proposalWizardAddCostLine("o1", "Доставка");
  assert.equal(crm.proposalCostLine(order, "delivery").amount, 0);
  crm.proposalWizardSetCostLine("o1", "delivery", "30");
  assert.equal(crm.proposalCostLinesTotal(order), 320);

  const html = crm.proposalCostLinesHtml(order);
  assert.match(html, /data-kp-cost="delivery"/);
  assert.match(html, /value="Пропуск в здание"/);
  assert.doesNotMatch(html.slice(html.indexOf("data-kp-cost-add")), /Доставка/, "an open line leaves the menu");

  crm.proposalWizardRemoveCostExtra("o1", electrician.id);
  assert.equal(crm.proposalCostExtraLines(order).length, 1);
  assert.equal(crm.proposalCostLinesTotal(order), 70);
  assert.ok(order.extraExpenses.every((row: any) => row.projectDirect === true && row.kpCostLine));
});

test("the cost lines count in the project cost price once, replacing the formula for trip and consumables", () => {
  const order: Record<string, any> = { id: "o1", distanceKm: 100, extraExpenses: [
    { id: "old", type: "consumables", label: "Старый расход", amount: 999 },
  ] };
  const crm = legacy(order);
  // Before the КП lines: gas by km, consumables from the older manual row.
  assert.equal(crm.orderGasExpense(order), 100);
  assert.equal(crm.orderConsumablesExpense(order), 999);
  for (const [key, value] of [["delivery", "40"], ["consumables", "25"], ["parking", "15"], ["trip", "60"], ["other", "10"]]) {
    crm.proposalWizardSetCostLine("o1", key, value);
  }
  crm.proposalWizardAddCostLine("o1", "Аренда");
  crm.proposalWizardSetCostExtra("o1", crm.proposalCostExtraLines(order)[0].id, "amount", "100");
  assert.equal(crm.orderGasExpense(order), 60, "«Выезд» replaces the per-km estimate");
  assert.equal(crm.orderConsumablesExpense(order), 25, "the КП line wins over an older consumables row");
  assert.equal(crm.orderManualExpensesTotal(order), 165, "delivery + parking + other + Аренда, nothing counted twice");
  assert.equal(crm.orderPSS(order).total, 250);

  // The live cost price uses the finance version of the manual total: it must not count «Расходники» a second time.
  const finance = vm.createContext({ db: { finance: { transactions: [] } } });
  vm.runInContext(fn(stages, "projectFinanceDirectCost"), finance);
  assert.equal(finance.projectFinanceDirectCost(order), 165);
});

// Owner's full test run, 2026-12-18: Расходники was asked twice, once in the calculation
// ($/sq ft from the settings) and again as a КП cost line. The calculation's figure fills
// the line until the manager types their own; it is counted once.
test("Расходники comes from the calculation when the project has an area; a typed value wins", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const crm = legacy(order, "manager", 10);
  assert.equal(crm.proposalCostLinesTotal(order), 20, "10 sq ft × $2 from the calculation");
  assert.match(crm.proposalCostLinesHtml(order), /Расходники <small>\(из расчёта \$20\)<\/small>/);
  crm.proposalWizardSetCostLine("o1", "consumables", "35");
  assert.equal(crm.proposalCostLinesTotal(order), 35);
});

test("only the owner sees cost price and profitability next to the lines; managers see the lines", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const manager = legacy(order, "manager").proposalCostLinesHtml(order);
  assert.match(manager, /Расходники[\s\S]*Выезд/);
  assert.match(manager, /Клиент их не видит/);
  assert.doesNotMatch(manager, /Рентабельность/);
  const owner = legacy(order, "owner").proposalCostLinesHtml(order);
  assert.match(owner, /Себестоимость проекта[\s\S]*Рентабельность/);
});

test("nothing in the КП waits on the cost lines: the window, build, send, copy-link and e-mail send go on", () => {
  const compose = stages.slice(stages.indexOf("\nfunction proposalWizardHtml("), stages.indexOf("\nfunction proposalWizardHtml(") + 20000);
  assert.match(compose, /const issues = estimateIssues;/);
  assert.match(compose, /\$\{proposalCostLinesHtml\(o\)\}\s*\$\{proposalWizardDepositPercentHtml\(o, prop\)\}/);
  assert.doesNotMatch(compose, /Заполните расходы КП/);
  assert.doesNotMatch(fn(stages, "proposalWizardIssues"), /Cost/);
  assert.doesNotMatch(stages, /proposalCostLineIssues|proposalWizardFocusCostLine/);
  assert.doesNotMatch(cloud, /proposalCostLineIssues/);
});

test("the cost lines never reach the client: the published КП snapshot carries no expenses", () => {
  const snapshot = fn(cloud, "premiumCanonicalSnapshot");
  assert.doesNotMatch(snapshot, /extraExpenses|kpCostLine|orderPSS|proposalCostLine/);
  const publisher = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
  assert.doesNotMatch(publisher, /extraExpenses|kpCostLine/);
  const publicView = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.doesNotMatch(publicView, /kpCostLine|Расходники|Парковка/);
});

test("the server accepts the manager's cost lines on their own project", () => {
  const current = { orders: [{ id: "o1", managerId: "m", extraExpenses: [] }] };
  const next = { orders: [{ id: "o1", managerId: "m", extraExpenses: [
    { id: "a", type: "parking", label: "Парковка", amount: 0, projectDirect: true, kpCostLine: "parking" },
    { id: "b", type: "gas", label: "Выезд", amount: 60, projectDirect: true, kpCostLine: "trip" },
  ] }] };
  assert.equal(validateProjectDirectExpenses(current, next, false, ["m"]), null);
});
