import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-22: «для меня проекты с маржинальностью меньше 20% должны отображаться», «не нужно
// ставить блок на скидку». Fictional projects only.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const between = (from: string, to: string) => {
  const start = stages.indexOf(from), end = stages.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return stages.slice(start, end);
};
const code = [
  between("// ---------- ЗАРПЛАТА МЕНЕДЖЕРА", "function calcUserPayoutForPeriod("),
  between("// ---------- ВЛАДЕЛЬЦУ: МАРЖА НИЖЕ ПОРОГА", "/**\n * Owner, 2026-12-17: projects already running"),
].join("\n");
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

function world(orders: any[], costs: Record<string, number>, prices: Record<string, [number, number]> = {}) {
  const manager = { id: "m1", name: "Менеджер", role: "manager", payConfig: { type: "commission", commissionPct: 5, commissionBase: "gross", profitTerms: [{ since: "2027-01", baseSalary: 1500, pct: 5, metPct: 7, plan: 50000 }] } };
  const owner = { id: "owner", name: "Владелец", role: "owner" };
  let saves = 0;
  const ctx: any = {
    db: { orders, users: [owner, manager], settings: {} }, state: { currentUserId: "owner" },
    currentUser: () => (ctx.state.currentUserId === "m1" ? manager : owner),
    getUser: (id: string) => (id === "m1" ? manager : null), getClient: () => ({ name: "Тестовый клиент" }),
    getOrder: (id: string) => orders.find((o) => o.id === id),
    save: () => { saves += 1; }, render: () => {}, saves: () => saves,
    orderRevenue: (o: any) => o.revenue || 0, orderFilmCost: (o: any) => (costs[o.id] || 0) / 2, orderInstallerPayout: (o: any) => (costs[o.id] || 0) / 2,
    orderGasExpense: () => 0, orderConsumablesExpense: () => 0, orderExtraServicesCost: () => 0,
    orderManualExpensesTotal: (o: any) => (o.extraExpenses || []).reduce((sum: number, item: any) => sum + item.amount, 0),
    projectTotalAdjustableLines: (o: any) => (prices[o.id] ? [{ qty: 100, price: prices[o.id] }] : []),
    projectLineListPrice: (line: any) => line.price[0], projectLineUnitPrice: (_: any, line: any) => line.price[1],
    getPremiumProposalByOrder: (id: string) => orders.find((o) => o.id === id)?.proposal || null,
    // Like the real one: an option's coefficient moves the film, the services keep their price.
    premiumProposalCalc: (proposal: any) => {
      const services = proposal.services || 0;
      return { subtotal: (1000 - services) * (proposal.variantOf ? proposal.priceCoef || 1 : 1) + services, discount: proposal.discount || 0 };
    },
    projectBelowMinimumLines: () => [], financeDate: (x: string) => new Date(x),
    fmtMoney: (n: number) => `$${Number(n).toFixed(0)}`, academyEsc: (v: any) => String(v ?? ""),
  };
  vm.createContext(ctx);
  vm.runInContext(html.slice(html.indexOf("const CRM_PERIOD_UNITS"), html.indexOf("function renderPaymentsDue()")) + code, ctx);
  return ctx;
}
const project = (id: string, revenue: number, more: any = {}) => ({
  id, number: `R-${id}`, managerId: "m1", revenue, status: "completed", createdAt: "2026-12-10T12:00:00",
  paidAt: "2027-01-15T12:00:00", installationDoneAt: "2027-01-10T12:00:00", ...more,
});

test("the owner sees sold projects under 20% with their real costs, whoever made the mistake", () => {
  const orders = [
    project("good", 1000), project("edge", 1000),
    // 25% without the rework, 15% with it: the installer's mistake is still the company's money.
    project("rework", 1000, { extraExpenses: [{ id: "e", type: "other", amount: 100, fault: "installer" }] }),
    project("loss", 1000, { status: "installation_scheduled", paidAt: "", installationDoneAt: "" }),
    project("lead", 1000, { status: "proposal_sent", paidAt: "", installationDoneAt: "" }),
    project("gone", 1000, { status: "cancelled" }),
  ];
  const ctx = world(orders, { good: 600, edge: 800, rework: 750, loss: 1200, lead: 990, gone: 990 });
  const { low, noCosts } = ctx.projectLowMarginRows(orders);
  assert.deepEqual(plain(low.map((row: any) => [row.o.id, row.marginPct, row.rework])), [["rework", 15, 100], ["loss", -20, 0]]);
  assert.equal(noCosts.length, 0);
  const out = ctx.projectLowMarginReportHtml(orders);
  assert.match(out, /Маржа ниже 20% · 2/);
  assert.match(out, /переделки \$100/);
  // His percent is still counted as if the installer's rework had not happened.
  assert.equal(ctx.managerCommissionAmount(orders[2], ctx.getUser("m1")), 12.5);
  ctx.state.currentUserId = "m1";
  assert.equal(ctx.projectLowMarginReportHtml(orders), "");
  assert.equal(ctx.projectDiscountReportHtml(orders), "");
});

test("finished projects without costs are listed apart until the owner checks them", () => {
  const orders = [project("empty", 1000), project("old", 1000, { paidAt: "2026-11-02T12:00:00", installationDoneAt: "2026-11-01T12:00:00" }), project("going", 1000, { status: "installation_scheduled", paidAt: "", installationDoneAt: "" })];
  const ctx = world(orders, {});
  const rows = ctx.projectLowMarginRows(orders);
  assert.deepEqual(plain(rows.noCosts.map((row: any) => [row.o.id, row.waits])), [["empty", true], ["old", false]]);
  assert.equal(ctx.managerOrderHold(orders[0]), true);
  ctx.state.currentUserId = "m1";
  ctx.projectCostsReviewed("empty");
  assert.equal(orders[0].costsReviewed, undefined);
  ctx.state.currentUserId = "owner";
  ctx.projectCostsReviewed("empty");
  assert.equal(orders[0].costsReviewed.by, "owner");
  assert.equal(ctx.managerOrderHold(orders[0]), false);
  assert.deepEqual(plain(ctx.projectLowMarginRows(orders).noCosts.map((row: any) => row.o.id)), ["old"]);
});

test("a discount above 5% is marked: lowered prices and the discount of the КП together", () => {
  const orders = [project("list", 1000), project("small", 950), project("low", 900), project("both", 810, { proposal: { discount: 100 } }), project("kp", 900, { proposal: { discount: 100 } }), project("dear", 1200)];
  const ctx = world(orders, {}, { list: [10, 10], small: [10, 9.5], low: [10, 9], both: [10, 9], dear: [10, 12] });
  assert.deepEqual(plain(orders.map((o) => ctx.projectDiscountMark(o)?.pct ?? null)), [null, null, 10, 19, 10, null]);
  assert.match(ctx.projectDiscountReportHtml(orders), /Скидка больше 5% · 3/);
  // The threshold is the owner's.
  ctx.managerPaySetSetting("discountPct", "10");
  assert.deepEqual(plain(orders.map((o) => ctx.projectDiscountMark(o)?.pct ?? null)), [null, null, null, 19, null, null]);
  ctx.state.currentUserId = "m1";
  ctx.managerPaySetSetting("discountPct", "90");
  assert.equal(ctx.db.settings.managerPay.discountPct, 10);
  // A marker only: nothing on the way to a sale asks for it.
  assert.equal([...`${stages}\n${html}`.matchAll(/projectDiscountMark\(/g)].length, 3);
});

test("«Результаты менеджеров» puts a project in the month of «Зарплата» and shows the sales plan", () => {
  // Paid in January, installed in February: February in both.
  const orders = [project("a", 50000), project("late", 5000, { installationDoneAt: "2027-02-03T12:00:00" })];
  const ctx = world(orders, { a: 30000, late: 2500 });
  assert.equal(ctx.managerResultsMonthKey(orders[1]), "2027-02");
  assert.deepEqual(plain(ctx.managerMonthResult(ctx.getUser("m1"), new Date(2027, 1, 10)).projects.map((item: any) => item.order.id)), ["late"]);
  // The report opens on the month it was left on, counted from today.
  const january = (2027 - new Date().getFullYear()) * 12 - new Date().getMonth();
  ctx.crmPeriodKeep("manager-results", "month", january);
  const out = ctx.managerResultsReportHtml(orders);
  assert.match(out, /План продаж/);
  assert.match(out, /\$50000 из \$50000 · выполнен/);
  assert.match(out, /7% от прибыли \$20000/);
  ctx.crmPeriodKeep("manager-results", "month", january + 1);
  assert.match(ctx.managerResultsReportHtml(orders), /\$5000 из \$50000 · 10%/);
  ctx.crmPeriodKeep("manager-results", "all", 0);
  const all = ctx.managerResultsReportHtml(orders);
  assert.match(all, /\$55000/);
  assert.doesNotMatch(all, /План продаж/, "the plan is a plan for a month");
});

test("the coefficient of a КП option lowers the film only, so services do not add to the discount", () => {
  const orders = [
    project("film", 900, { proposal: { variantOf: "main", priceCoef: 0.9 } }),
    project("mixed", 950, { proposal: { variantOf: "main", priceCoef: 0.9, services: 500 } }),
    project("more", 850, { proposal: { variantOf: "main", priceCoef: 0.9, services: 500, discount: 100 } }),
  ];
  const ctx = world(orders, {}, { film: [10, 10], mixed: [10, 10], more: [10, 10] });
  assert.deepEqual(plain(orders.map((o) => ctx.projectDiscountInfo(o).pct)), [10, 5, 15]);
  assert.deepEqual(plain(orders.map((o) => ctx.projectDiscountMark(o)?.pct ?? null)), [10, null, 15]);
});

test("the margin threshold is the one from the settings screen, not a second number", () => {
  const orders = [project("a", 1000), project("b", 1000)];
  const ctx = world(orders, { a: 750, b: 650 });
  assert.deepEqual(plain(ctx.projectLowMarginRows(orders).low.map((row: any) => row.o.id)), []);
  ctx.db.settings.businessRules = { marginThresholdPercent: 30, taxPercent: 25 };
  assert.deepEqual(plain(ctx.projectLowMarginRows(orders).low.map((row: any) => row.o.id)), ["a"]);
  ctx.managerPaySetSetting("marginPct", "40");
  assert.deepEqual(plain(ctx.db.settings.businessRules), { marginThresholdPercent: 40, taxPercent: 25 });
  assert.equal(ctx.db.settings.managerPay, undefined);
  // With the settings screen loaded the change goes through it, so it lands in its log.
  const calls: any[] = [];
  ctx.setBusinessRuleValue = (key: string, value: number) => calls.push([key, value]);
  ctx.managerPaySetSetting("marginPct", "15");
  assert.deepEqual(plain(calls), [["marginThresholdPercent", 15]]);
});
