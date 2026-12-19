import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { validateProjectDirectExpenses } from "../legacy-crm/project-direct-expenses";

// Owner, 2026-12-18: four internal cost lines (Доставка, Расходники, Парковка, Выезд; «Прочее»
// optional) are required before a КП goes out. Zero is an answer, an empty box is not. They feed
// the project's cost price and profitability and never reach the client. No KPI.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${name} not found`);
  return source.slice(start + 1, source.indexOf("\n}", start) + 2);
}

function legacy(order: Record<string, any>, role = "manager", areaSqft = 10, required = true) {
  const saved: number[] = [];
  const context: any = vm.createContext({
    db: { settings: { pricingDefaults: { gasPerKm: 1, consumablesPerSqft: 2 }, ...(required ? { kpCostLinesRequired: { on: true } } : {}) } },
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
  for (const name of ["proposalCostLinesRequired", "proposalCostLineDefs", "proposalCostLine", "proposalCostLineAuto", "proposalCostLinesMissing", "proposalCostLineIssues",
    "proposalCostLinesTotal", "proposalCostLinesHtml", "proposalWizardSetCostLine"]) vm.runInContext(fn(stages, name), context);
  for (const name of ["orderExplicitExpense", "orderGasExpense", "orderConsumablesExpense", "orderManualExpensesTotal"]) {
    vm.runInContext(fn(cloud, name), context);
  }
  return context;
}

test("a КП cannot go out until the four required cost lines are filled; zero counts, «Прочее» is optional", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const crm = legacy(order, "manager", 0);
  assert.deepEqual([...crm.proposalCostLinesMissing(order)], ["Доставка", "Расходники", "Парковка", "Выезд"]);
  assert.match(crm.proposalCostLineIssues(order)[0], /не заполнены расходы КП: Доставка, Расходники, Парковка, Выезд/);

  crm.proposalWizardSetCostLine("o1", "delivery", "0");
  crm.proposalWizardSetCostLine("o1", "consumables", "35");
  crm.proposalWizardSetCostLine("o1", "parking", "12,5");
  assert.deepEqual([...crm.proposalCostLinesMissing(order)], ["Выезд"]);
  crm.proposalWizardSetCostLine("o1", "trip", "60");
  assert.equal(crm.proposalCostLineIssues(order).length, 0);
  assert.equal(crm.proposalCostLinesTotal(order), 107.5);

  // Clearing a box makes it unfilled again; a negative value is refused.
  crm.proposalWizardSetCostLine("o1", "delivery", "");
  assert.deepEqual([...crm.proposalCostLinesMissing(order)], ["Доставка"]);
  crm.proposalWizardSetCostLine("o1", "delivery", "-5");
  assert.deepEqual([...crm.proposalCostLinesMissing(order)], ["Доставка"]);
  crm.proposalWizardSetCostLine("o1", "delivery", "20");
  crm.proposalWizardSetCostLine("o1", "other", "");
  assert.equal(crm.proposalCostLineIssues(order).length, 0);
  assert.ok(order.extraExpenses.every((row: any) => typeof row.amount === "number" && row.projectDirect === true && row.kpCostLine));
});

// Owner, 2026-12-19 (call): «ограничение расходы пока убрать». The four lines are optional until
// the owner turns the requirement back on in Settings; the boxes still work and still count.
test("by default the cost lines do not block a КП; the owner's switch turns the requirement back on", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const crm = legacy(order, "manager", 0, false);
  assert.equal(crm.proposalCostLinesRequired(), false);
  assert.equal(crm.proposalCostLinesMissing(order).length, 0);
  assert.equal(crm.proposalCostLineIssues(order).length, 0);
  crm.proposalWizardSetCostLine("o1", "trip", "60");
  assert.equal(crm.proposalCostLinesTotal(order), 60);
  crm.db.settings.kpCostLinesRequired = { on: true };
  assert.deepEqual([...crm.proposalCostLinesMissing(order)], ["Доставка", "Расходники", "Парковка"]);
  assert.match(stages, /function setProposalCostLinesRequired\(on\) \{\s+if \(currentUser\(\)\?\.role !== 'owner'\) return;/);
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
  assert.equal(crm.orderGasExpense(order), 60, "«Выезд» replaces the per-km estimate");
  assert.equal(crm.orderConsumablesExpense(order), 25, "the КП line wins over an older consumables row");
  assert.equal(crm.orderManualExpensesTotal(order), 65, "delivery + parking + other, nothing counted twice");
  assert.equal(crm.orderPSS(order).total, 150);
});

// Owner's full test run, 2026-12-18: Расходники was asked twice, once in the calculation
// ($/sq ft from the settings) and again as a КП cost line. The calculation's figure fills
// the line until the manager types their own; it is counted once.
test("Расходники comes from the calculation when the project has an area; a typed value wins", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const crm = legacy(order, "manager", 10);
  assert.deepEqual([...crm.proposalCostLinesMissing(order)], ["Доставка", "Парковка", "Выезд"]);
  assert.equal(crm.proposalCostLinesTotal(order), 20, "10 sq ft × $2 from the calculation");
  assert.match(crm.proposalCostLinesHtml(order), /Расходники <small>\(из расчёта \$20\)<\/small>/);
  crm.proposalWizardSetCostLine("o1", "consumables", "35");
  assert.equal(crm.proposalCostLinesTotal(order), 35);
});

test("only the owner sees cost price and profitability next to the lines; managers see the lines", () => {
  const order: Record<string, any> = { id: "o1", extraExpenses: [], distanceKm: 0 };
  const manager = legacy(order, "manager").proposalCostLinesHtml(order);
  assert.match(manager, /Доставка[\s\S]*Расходники[\s\S]*Парковка[\s\S]*Выезд[\s\S]*Прочее/);
  assert.match(manager, /клиенту не показываются/);
  assert.doesNotMatch(manager, /Рентабельность/);
  const owner = legacy(order, "owner").proposalCostLinesHtml(order);
  assert.match(owner, /Себестоимость проекта[\s\S]*Рентабельность/);
});

test("the КП window, its send and copy-link and the e-mail send all stop while lines are missing", () => {
  const compose = stages.slice(stages.indexOf("\nfunction proposalWizardHtml("), stages.indexOf("\nfunction proposalWizardHtml(") + 20000);
  assert.match(compose, /const issues = \[\.\.\.estimateIssues, \.\.\.proposalCostLineIssues\(o\)\]/);
  assert.match(compose, /\$\{proposalCostLinesHtml\(o\)\}\s*\$\{proposalWizardDepositPercentHtml\(o, prop\)\}/);
  assert.match(compose, /Заполните расходы КП/);
  assert.match(fn(stages, "proposalWizardBuild"), /proposalCostLineIssues\(o\)\.length\) \{ proposalWizardFocusCostLine/);
  assert.match(stages, /async function proposalWizardSendNow\(oid\) \{[\s\S]{0,400}proposalCostLineIssues\(getOrder\(oid\)\)/);
  assert.match(stages, /async function proposalWizardCopyLink\(oid\) \{[\s\S]{0,300}proposalCostLineIssues\(getOrder\(oid\)\)/);
  assert.match(cloud, /async function premiumSendCanonicalProposal\(token, opts = \{\}\) \{[\s\S]{0,1400}proposalCostLineIssues\(order\)/);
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
