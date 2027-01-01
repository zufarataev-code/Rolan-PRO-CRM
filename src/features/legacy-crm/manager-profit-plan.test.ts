import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-22: «Оклад 1500 $ И далее от валовой прибыли», «процент с закрытых
// заказов», closed = done «и оплачен», others' mistakes not at the manager's cost («Он ведь не виноват»),
// «условия оплаты меняем с НГ». The formula he fixed on the same day («Вот эту формулу и
// фиксируем»): $1500, 5% of the profit, 7% of all of it once the month's sales reach $50,000.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}
const managerBlock = stages.slice(stages.indexOf("// ---------- ЗАРПЛАТА МЕНЕДЖЕРА"), stages.indexOf("function calcUserPayoutForPeriod("));
const plain = (v: unknown) => JSON.parse(JSON.stringify(v));

const oldTerms = { type: "commission", commissionPct: 5, commissionBase: "gross", baseSalary: 2000, salesPlan: 50000 };
const january = { since: "2027-01", baseSalary: 1500, pct: 5, metPct: 7, plan: 50000 };
const terms = { ...oldTerms, profitTerms: [january] };
const month = (year: number, index: number) => [new Date(year, index, 1), new Date(year, index + 1, 0, 23, 59, 59, 999)] as const;

/** A fictional closed project: paid and installed on the 15th of January 2027 unless said otherwise. */
const project = (id: string, revenue: number, more: any = {}) => ({
  id, number: `R-${id}`, managerId: "m1", revenue, status: "completed",
  paidAt: "2027-01-15T12:00:00", installationDoneAt: "2027-01-10T12:00:00", ...more,
});

function world(payConfig: any, orders: any[], costs: Record<string, number>, settings: any = {}) {
  const manager = { id: "m1", name: "Менеджер", role: "manager", payConfig };
  // Another manager, on his own terms (fictional); only the tests about two managers give him any.
  const other = { id: "m2", name: "Второй", role: "manager", payConfig: settings.other || { type: "commission", commissionPct: 0 } };
  const db: any = { orders, users: [manager, other], payrollPayments: [], payrollBonuses: [], settings };
  const alerts: string[] = [];
  const extra = (o: any) => (o.extraExpenses || []).reduce((sum: number, item: any) => sum + item.amount, 0);
  let counter = 0;
  const ctx: any = {
    db, state: { currentUserId: "owner" }, alerts, confirm: () => true, alert: (text: string) => alerts.push(text),
    save: () => {}, render: () => {}, uid: () => `x${++counter}`,
    getUser: (id: string) => db.users.find((user: any) => user.id === id) || null,
    currentUser: () => (ctx.state.currentUserId === "m1" ? manager : { id: "owner", role: "owner" }),
    getOrder: (id: string) => orders.find((o) => o.id === id),
    projectStages: () => [], projectStageUnstagedOrder: (o: any) => o,
    orderRevenue: (o: any) => o.revenue || 0,
    // Half of the cost is film, half is the installer's work.
    orderFilmCost: (o: any) => (costs[o.id] || 0) / 2, orderInstallerPayout: (o: any) => (costs[o.id] || 0) / 2,
    orderGasExpense: () => 0, orderConsumablesExpense: () => 0, orderExtraServicesCost: () => 0, orderManualExpensesTotal: extra,
    financeDate: (x: string) => new Date(x),
    fmtMoney: (n: number) => `$${Number(n).toFixed(2)}`, academyEsc: (v: any) => String(v ?? ""),
  };
  vm.createContext(ctx);
  vm.runInContext([fn(html, "payrollPeriodAllocatedAmount"), fn(html, "payrollSalaryAccruals"), fn(html, "payrollPaidForPeriod"),
    ...["payrollIsExtraAccrual", "payrollPaidForAccrual", "payrollDayKey", "payrollWeekMonday", "payrollGuaranteedWeekly", "payrollBonusItems", "payrollWeeklyMinimumItems", "installerAdjustmentRows", "installerAdjustmentTotal", "installerAdjustmentWhen", "payrollAdjustmentItems", "payrollAddExtras"].map((name) => fn(stages, name)),
    managerBlock, fn(stages, "calcUserPayoutForPeriod"), fn(stages, "markPayoutPaid")].join("\n"), ctx);
  return { ctx, manager, db, alerts };
}
const total = (ctx: any, period: readonly [Date, Date], id = "m1") => Math.round(ctx.calcUserPayoutForPeriod(id, ...period).total * 100) / 100;

test("the month below the plan: $1500 + 5% of all the profit", () => {
  const { ctx } = world(terms, [project("a", 30000), project("b", 10000)], { a: 18000, b: 6000 });
  assert.equal(total(ctx, month(2027, 0)), 2300);
});

test("the plan is met: 7% of the whole month's profit, not only of what is above the plan", () => {
  // His own check: $50,000 of sales with $20,000 of profit pay $2900.
  const { ctx, manager } = world(terms, [project("a", 30000), project("b", 20000)], { a: 18000, b: 12000 });
  assert.equal(total(ctx, month(2027, 0)), 2900);
  const plan = plain(ctx.managerPlanProgress(manager, new Date(2027, 0, 20)));
  assert.deepEqual([plan.sold, plan.profit, plan.met, plan.rate, plan.left, plan.projects], [50000, 20000, true, 7, 0, 2]);
  // The plan is in sales: a 20% margin meets it too and pays $2200.
  const thin = world(terms, [project("a", 30000), project("b", 20000)], { a: 24000, b: 16000 });
  assert.equal(total(thin.ctx, month(2027, 0)), 2200);
  // One dollar of sales short of the plan keeps 5%, however good the profit is.
  const short = world(terms, [project("a", 30000), project("b", 19999)], { a: 10000, b: 9999 });
  assert.equal(total(short.ctx, month(2027, 0)), 3000);
  // Sales that are not closed yet do not count towards the plan.
  const open = world(terms, [project("a", 30000), project("b", 20000, { paidAt: "" })], { a: 18000, b: 12000 });
  assert.equal(total(open.ctx, month(2027, 0)), 2100);
});

test("one project: $5000 paid, $2750 of costs, $112.50 for the manager", () => {
  const { ctx, manager } = world(terms, [project("a", 5000)], { a: 2750 });
  assert.equal(ctx.managerCommissionAmount(ctx.getOrder("a"), manager), 112.5);
});

test("a rework by the installer or a film defect costs the company, not the manager's percent", () => {
  for (const fault of ["installer", "film"]) {
    const { ctx, manager } = world(terms, [project("a", 5000, { extraExpenses: [{ id: "e", type: "other", amount: 600, fault }] })], { a: 2750 });
    const order = ctx.getOrder("a");
    assert.equal(ctx.orderGrossProfitForCommission(order), 1650, "the project's real profit carries every cost");
    assert.equal(ctx.managerCommissionAmount(order, manager), 112.5);
    assert.match(ctx.managerCommissionLabel(order, manager), /переделка не по вине менеджера \$600\.00 не вычтена/);
  }
  for (const fault of ["manager", "", undefined]) {
    const { ctx, manager } = world(terms, [project("a", 5000, { extraExpenses: [{ id: "e", type: "other", amount: 600, fault }] })], { a: 2750 });
    assert.equal(ctx.managerCommissionAmount(ctx.getOrder("a"), manager), 82.5);
  }
});

test("the base salary never goes down: a project at a loss counts as zero", () => {
  const { ctx } = world(terms, [project("a", 1000), project("b", 5000)], { a: 4000, b: 2750 });
  assert.equal(total(ctx, month(2027, 0)), 1612.5);
});

test("the percent waits until the work is done and the client has paid in full", () => {
  const orders = [
    project("paid-only", 5000, { status: "installation_scheduled", installationDoneAt: "" }),
    project("done-only", 5000, { status: "installation_done", paidAt: "" }),
  ];
  const { ctx, manager } = world(terms, orders, { "paid-only": 2750, "done-only": 2750 });
  assert.equal(total(ctx, month(2027, 0)), 1500);
  assert.equal(plain(ctx.managerPlanProgress(manager, new Date(2027, 0, 20))).sold, 0);
  // It counts in the month the later of the two happened.
  const later = world(terms, [
    project("pay-later", 5000, { installationDoneAt: "2027-01-20T12:00:00", paidAt: "2027-02-03T12:00:00" }),
    project("done-later", 5000, { paidAt: "2027-01-20T12:00:00", installationDoneAt: "2027-02-03T12:00:00" }),
  ], { "pay-later": 2750, "done-later": 2750 });
  assert.equal(total(later.ctx, month(2027, 0)), 1500);
  assert.equal(total(later.ctx, month(2027, 1)), 1725);
});

test("months before the start keep the old terms to the cent, and the new ones begin in January", () => {
  const december = [
    project("a", 5000, { paidAt: "2026-12-10T12:00:00", installationDoneAt: "2026-12-09T12:00:00" }),
    // Paid in December, installed in January: it was accrued by the old rule and is not paid twice.
    project("b", 5000, { paidAt: "2026-12-28T12:00:00", installationDoneAt: "2027-01-08T12:00:00" }),
    // Installed in December, paid in January: the new terms, in January.
    project("c", 5000, { paidAt: "2027-01-05T12:00:00", installationDoneAt: "2026-12-29T12:00:00" }),
  ];
  const costs = { a: 2962, b: 2750, c: 2750 };
  const before = world(oldTerms, december, costs), after = world(terms, december, costs);
  const [old, now] = [before, after].map(({ ctx }) => plain(ctx.calcUserPayoutForPeriod("m1", ...month(2026, 11))));
  assert.deepEqual(now, old);
  assert.equal(total(after.ctx, month(2026, 11)), 2214.4);
  assert.equal(total(after.ctx, month(2027, 0)), 1612.5);
  // The old plan counter stays in December too.
  assert.equal(plain(after.ctx.managerPlanProgress(after.manager, new Date(2026, 11, 20))).plan, 50000);
  assert.equal(after.ctx.managerPayTermsText(after.manager, new Date(2026, 11, 20)), "Оклад $2000.00 / мес + 5% от валовой прибыли проекта · план $50000.00 / мес");
  assert.equal(after.ctx.managerNextTermsText(after.manager, new Date(2026, 11, 20)), "С 1 января 2027: Оклад $1500.00 / мес + 5% от валовой прибыли закрытых проектов · план продаж $50000.00 / мес, при плане 7% за весь месяц");
  // A period across New Year takes each day's own salary.
  const across = after.ctx.payrollSalaryAccruals(after.manager, new Date(2026, 11, 1), new Date(2027, 0, 31, 23, 59, 59, 999));
  assert.equal(Math.round(across.reduce((sum: number, item: any) => sum + item.amount, 0)), 3500);
});

test("a closed project without its costs waits for the owner, and the switch turns the wait off", () => {
  const orders = [project("a", 5000), project("b", 5000)];
  const { ctx, manager, db } = world(terms, orders, { b: 2750 });
  assert.equal(total(ctx, month(2027, 0)), 1612.5);
  assert.deepEqual(plain(ctx.managerMonthResult(manager, new Date(2027, 0, 20)).held.map((o: any) => o.id)), ["a"]);
  assert.match(ctx.managerPayStatementHtml(manager, ...month(2027, 0)), /Ждут проверки расходов у владельца/);
  orders[0].costsReviewed = { at: "2027-01-16T12:00:00", by: "owner" };
  ctx.managerMonthResult.cache = null;
  assert.equal(total(ctx, month(2027, 0)), 1862.5);
  delete orders[0].costsReviewed;
  db.settings.managerPay = { holdWithoutCosts: false };
  ctx.managerMonthResult.cache = null;
  assert.equal(total(ctx, month(2027, 0)), 1862.5);
});

test("a payout never exceeds the sum on the screen when the month's percent changes afterwards", () => {
  const orders = [project("a", 30000), project("b", 20000)];
  const costs: Record<string, number> = { a: 18000, b: 12000 };
  const { ctx, db, alerts } = world(terms, orders, costs);
  const period = month(2027, 0);
  ctx.markPayoutPaid("m1", period[0].toISOString(), period[1].toISOString());
  assert.equal(db.payrollPayments[0].amount, 2900);
  // A price corrected later drops the month below the plan: nothing more is due, nothing is taken back.
  orders[0].revenue = 29000;
  ctx.managerMonthResult.cache = null;
  ctx.markPayoutPaid("m1", period[0].toISOString(), period[1].toISOString());
  assert.equal(db.payrollPayments.length, 1);
  // A third project then pays the difference between the new total and what was paid.
  orders.push(project("c", 20000));
  costs.c = 10000;
  ctx.managerMonthResult.cache = null;
  const due = total(ctx, period) - 2900;
  ctx.markPayoutPaid("m1", period[0].toISOString(), period[1].toISOString());
  assert.equal(Math.round(db.payrollPayments[1].amount * 100), Math.round(due * 100));
  const paidOut = db.payrollPayments[1].allocations.reduce((sum: number, item: any) => sum + item.amount, 0);
  assert.equal(Math.round(paidOut * 100), Math.round(due * 100));
  assert.ok(!alerts.some((text) => text.includes("не записана")), alerts.join("; "));
});

test("his screen: the plan, the percent it brings, and projects in progress as expected money", () => {
  const orders = [
    project("a", 5000),
    project("work", 5000, { status: "installation_scheduled", paidAt: "", installationDoneAt: "" }),
    project("offer", 9000, { status: "proposal_sent", paidAt: "", installationDoneAt: "" }),
    project("gone", 9000, { status: "cancelled", paidAt: "", installationDoneAt: "" }),
  ];
  const { ctx, manager } = world(terms, orders, { a: 2750, work: 2750, offer: 4000 });
  const out = ctx.managerPayStatementHtml(manager, ...month(2027, 0));
  for (const part of ["План продаж на январь", "$5000.00 из $50000.00 · 10%", "До плана осталось $45000.00 продаж, тогда 7% за весь месяц", "прибыль для процента $2250.00",
    "оклад $1500.00 + 5% от валовой прибыли $112.50 = <b>$1612.50</b>", "В работе: 2", "Ожидается $112.50", "+$250.00"]) assert.ok(out.includes(part), part);
  assert.ok(!out.includes("R-gone"));
});

test("the card saves dated terms and keeps the ones that already worked", () => {
  const { ctx } = world(oldTerms, [], {});
  const user = (list: any[]) => ({ payConfig: { ...oldTerms, profitTerms: list } });
  const form = { on: true, since: "2027-01", baseSalary: "1500", pct: "5", plan: "50000", metPct: "7" };
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user([]), form, new Date(2026, 11, 22))), [january]);
  // A correction before the start replaces them; a raise in spring leaves January to March as they were.
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user([january]), { ...form, since: "2027-02" }, new Date(2026, 11, 22))).map((x: any) => x.since), ["2027-02"]);
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user([january]), { ...form, since: "2027-04", pct: "6" }, new Date(2027, 2, 5))).map((x: any) => [x.since, x.pct]), [["2027-01", 5], ["2027-04", 6]]);
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user([january]), { ...form, on: false }, new Date(2026, 11, 22))), []);
  // Terms that already pay cannot be switched off with the box: a worked month is never recounted.
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user([january]), { ...form, on: false }, new Date(2027, 1, 5))), [january]);
  assert.match(fn(html, "openUserPayConfig"), /managerProfitTermsFormHtml\(u\)/);
  assert.match(fn(html, "saveUserPayConfig"), /managerProfitTermsSaved\(/);
});

test("«Мои условия»: $1500, 5% and 7% on a met sales plan, counted from the terms", () => {
  const { ctx, manager } = world(terms, [], {});
  ctx.state.currentUserId = "m1";
  const conditions = plain(ctx.managerPayConditions(manager, new Date(2027, 0, 10)));
  assert.deepEqual(conditions.examples.map((row: any) => [row.sales, row.profit, row.pct, row.total]), [[40000, 16000, 5, 2300], [50000, 10000, 7, 2200], [50000, 20000, 7, 2900]]);
  // The examples are the same rule his pay is counted by.
  for (const row of conditions.examples) {
    const real = world(terms, [project("a", row.sales)], { a: row.sales - row.profit });
    assert.equal(total(real.ctx, month(2027, 0)), row.total);
  }
  const out = ctx.managerPayStatementHtml(manager, ...month(2027, 0));
  for (const part of ["Мои условия · действуют с 1 января 2027", "$1500.00 в месяц", "$50000.00 продаж в месяц", "5% от валовой прибыли закрытых заказов", "7% со всей прибыли месяца",
    "монтаж сделан и клиент оплатил всё", "$2300.00", "$2200.00", "$2900.00", "маржа 20%"]) assert.ok(out.includes(part), part);
  assert.match(out, /data-manager-conditions open/);
  // In December he already sees what starts in January; other terms change the table; the old terms have none.
  assert.match(ctx.managerPayConditionsHtml(ctx.managerPayConditions(manager, new Date(2026, 11, 20))), /Мои условия · с 1 января 2027/);
  manager.payConfig = { ...oldTerms, profitTerms: [{ ...january, baseSalary: 1000, plan: 100000 }] };
  assert.deepEqual(plain(ctx.managerPayConditions(manager, new Date(2027, 0, 10))).examples.map((row: any) => row.total), [2600, 2400, 3800]);
  manager.payConfig = oldTerms;
  assert.equal(ctx.managerPayConditionsHtml(ctx.managerPayConditions(manager, new Date(2027, 0, 10))), "");
});

test("the form offers the agreed terms ready to save, whatever the old fields hold", () => {
  const { ctx, manager } = world(oldTerms, [], {});
  const form = ctx.managerProfitTermsFormHtml(manager);
  for (const [id, value] of [["pc-profitBase", "1500"], ["pc-profitPct", "5"], ["pc-profitPlan", "50000"], ["pc-profitMetPct", "7"]]) assert.match(form, new RegExp(`id="${id}"[^>]*value="${value}"`), id);
  // Terms already saved are shown as they are.
  manager.payConfig = { ...oldTerms, profitTerms: [{ ...january, baseSalary: 1800, plan: 0 }] };
  assert.match(ctx.managerProfitTermsFormHtml(manager), /id="pc-profitBase"[^>]*value="1800"[\s\S]*id="pc-profitPlan"[^>]*value="0"/);
});

test("«Чья ошибка» is set by the owner; a manager sees only a mark that is there", () => {
  const order: any = { ...project("a", 5000), extraExpenses: [{ id: "e1", type: "other", label: "Переделка", amount: 300 }, { id: "e2", type: "other", amount: 1, stageDerived: true }] };
  const { ctx, db } = world(terms, [order], { a: 2000 });
  Object.assign(ctx, { projectEstimateMarkChanged: () => {}, preservePositionForNextRender: () => {} });
  const [cost, derived] = order.extraExpenses;
  assert.match(ctx.expenseFaultSelectHtml(order, cost), /Ошибка монтажника/);
  assert.equal(ctx.expenseFaultSelectHtml(order, derived), "");
  ctx.expenseSetFault("a", "e1", "nobody");
  assert.equal(cost.fault, undefined);
  ctx.expenseSetFault("a", "e1", "installer");
  assert.equal(cost.fault, "installer");
  assert.equal(ctx.orderOthersFaultCost(order), 300);
  ctx.state.currentUserId = "m1";
  assert.match(ctx.expenseFaultSelectHtml(order, cost), /<select disabled/);
  ctx.expenseSetFault("a", "e1", "");
  assert.equal(cost.fault, "installer");
  delete cost.fault;
  assert.equal(ctx.expenseFaultSelectHtml(order, cost), "");
  // The owner's switch lets a manager mark his own projects only.
  db.settings.managerPay = { faultOwnerOnly: false };
  ctx.expenseSetFault("a", "e1", "film");
  assert.equal(cost.fault, "film");
  order.managerId = "m2";
  ctx.expenseSetFault("a", "e1", "");
  assert.equal(cost.fault, "film");
});

test("a manager's own browser asks the server for his numbers, the owner's counts by itself", async () => {
  const { ctx, manager } = world(terms, [], {});
  const asked: string[] = [];
  const statement = plain(ctx.managerPayStatementData(manager, ...month(2027, 0), []));
  Object.assign(ctx, { ROLANPRO_CLOUD: true, cloudReady: true, cloudRevision: 1, Intl, encodeURIComponent,
    fetch: async (url: string) => { asked.push(url); return { ok: true, json: async () => ({ data: { statement, total: 777, accrued: 700, paid: 23, carry: 100, breakdown: [] } }) }; } });
  assert.equal(ctx.managerPayOwnCalc(manager, ...month(2027, 0)), null);
  ctx.state.currentUserId = "m1";
  assert.deepEqual(plain(ctx.managerPayOwnCalc(manager, ...month(2027, 0))), { total: 0, accrued: 0, paid: 0, carry: 0, breakdown: [], server: true, counted: false });
  await new Promise((done) => setTimeout(done, 5));
  const { total: due, accrued, paid, carry, counted } = ctx.managerPayOwnCalc(manager, ...month(2027, 0));
  assert.deepEqual([due, accrued, paid, carry, counted], [777, 700, 23, 100, true]);
  assert.match(html, /p\.server && !p\.counted \? '' : `<div class="text-xs text-gray-500">К выплате/); // no zeros while the server counts
  assert.equal(asked.length, 1);
  assert.match(asked[0], /^\/api\/v1\/crm-ui\/my-pay\?from=/);
  // A newer workspace is asked again while the last numbers stay on the screen.
  ctx.cloudRevision = 2;
  assert.equal(ctx.managerPayOwnCalc(manager, ...month(2027, 0)).total, 777);
  assert.equal(asked.length, 2);
});

// Owner, 2026-12-22: payroll goes by the week. The percent is counted over the month all the same.
const weekly = [...new Set(stages.match(/function (payrollLa\w+|payrollAddDays|payrollPeriodBounds|payrollActiveWeekMark|payrollWeekPaid|payrollCarry\w+|payrollUserStart\w*|payrollPeriodDue|payrollMarkWeekPaid|payrollUndoWeekPaid)\(/g))]
  .map((head) => fn(stages, head.slice(9, -1))).join("\n");
const withWeeks = (...args: Parameters<typeof world>) => {
  const made = world(...args);
  Object.assign(made.ctx, { Intl });
  vm.runInContext(weekly, made.ctx);
  const due = (weekStart: string) => {
    const { start, end } = made.ctx.payrollPeriodBounds("week", 0, "", "", made.ctx.payrollLaWall(weekStart, 12, 0, 0, 0));
    return plain(made.ctx.payrollPeriodDue("m1", start, end, made.ctx.calcUserPayoutForPeriod("m1", start, end).total));
  };
  return { ...made, due };
};
const at = (day: string) => ({ paidAt: `2027-01-${day}T20:00:00Z`, installationDoneAt: `2027-01-${day}T18:00:00Z`, createdAt: "2027-01-01T20:00:00Z" });

test("a plan met later in the month adds the difference for the weeks already paid", () => {
  const noBase = { ...terms, baseSalary: 0, profitTerms: [{ ...january, baseSalary: 0 }] };
  const { ctx, due } = withWeeks(noBase, [project("a", 30000, at("06"))], { a: 18000, b: 12000 });
  assert.deepEqual(due("2027-01-04"), { accrued: 600, paid: 0, carry: 0, total: 600 }); // 5% of 12,000
  ctx.payrollMarkWeekPaid("m1", "2027-01-04");
  assert.deepEqual(due("2027-01-04"), { accrued: 600, paid: 600, carry: 0, total: 0 });
  ctx.db.orders.push(project("b", 20000, at("13")));
  ctx.managerMonthResult.cache = null;
  // $50,000 sold: 7% of the new 8000, and 2% more of the 12,000 paid at 5%.
  assert.deepEqual(due("2027-01-11"), { accrued: 560, paid: 0, carry: 240, total: 800 });
  ctx.payrollMarkWeekPaid("m1", "2027-01-11");
  assert.deepEqual(due("2027-01-18"), { accrued: 0, paid: 0, carry: 0, total: 0 });
});

test("a project paid with its week is not paid again when it is closed anew later", () => {
  const noBase = { ...terms, baseSalary: 0, profitTerms: [{ ...january, baseSalary: 0 }] };
  const order = project("a", 10000, at("06"));
  const { ctx, db, due } = withWeeks(noBase, [order, project("early", 5000, at("05"))], { a: 6000, early: 3000 });
  ctx.payrollMarkWeekPaid("m1", "2027-01-04");
  assert.deepEqual(plain(db.payrollWeekMarks[0].projects.map((item: any) => item.orderId)), ["a", "early"]);
  // One more service is added and paid two weeks later: only the added profit is due.
  Object.assign(order, { revenue: 11000, paidAt: "2027-01-20T20:00:00Z" });
  ctx.managerMonthResult.cache = null;
  assert.deepEqual(due("2027-01-18"), { accrued: 0, paid: 0, carry: 50, total: 50 });
  // The mark is taken off: the project counts by its real date again.
  ctx.payrollUndoWeekPaid("m1", "2027-01-04");
  ctx.managerMonthResult.cache = null;
  assert.deepEqual(due("2027-01-18"), { accrued: 250, paid: 0, carry: 100, total: 350 });
});

test("the weeks of a month add up to its base salary, also across the change of terms", () => {
  const { ctx } = withWeeks(terms, [], {});
  const weeks = ["2026-12-28", "2027-01-04", "2027-01-11", "2027-01-18", "2027-01-25"].map((day) => {
    const { start, end } = ctx.payrollPeriodBounds("week", 0, "", "", ctx.payrollLaWall(day, 12, 0, 0, 0));
    return ctx.calcUserPayoutForPeriod("m1", start, end).total;
  });
  // Four days of December by the old $2000, January by $1500.
  const sum = weeks.reduce((a: number, b: number) => a + b, 0);
  assert.ok(Math.abs(sum - (2000 * 4 / 31 + 1500)) < 0.2, String(sum));
});

test("a week that ends in the next month shows the plan of today's month while it runs", () => {
  const { ctx, manager } = world({ ...terms, profitTerms: [{ ...january, since: "2020-01" }] }, [], {});
  const now = new Date();
  const shown = plain(ctx.managerPayStatementData(manager, new Date(now.getTime() - 864e5), new Date(now.getTime() + 40 * 864e5), []));
  assert.equal(shown.month, now.toLocaleDateString("ru-RU", { month: "long" }));
});

test("who moves from a salary to a percent keeps the earlier months as they were", () => {
  const save = fn(html, "saveUserPayConfig");
  assert.match(save, /before\.type !== 'commission'\) \{ pc\.baseSalary = before\.type === 'salary' \? before\.monthly : 0; pc\.commissionPct = 0; \}/);
  assert.match(html, /value="\$\{pc\.type === 'commission' \? Number\(pc\.commissionPct \?\? 10\) \|\| 0 : 10\}"/);
  const moved = { type: "commission", commissionPct: 0, commissionBase: "gross", baseSalary: 3100, profitTerms: [january] };
  const { ctx } = world(moved, [project("old", 30000, { paidAt: "2026-12-10T12:00:00", installationDoneAt: "2026-12-09T12:00:00" })], { old: 10000 });
  assert.equal(total(ctx, month(2026, 11)), 3100);
  assert.equal(total(ctx, month(2027, 0)), 1500);
});

// Owner, the same day: each manager has his own terms, and one can get a percent of another's closed projects.
const second = { since: "2027-01", baseSalary: 1000, pct: 5, metPct: 7, plan: 30000 };
const mentor = { ...terms, profitTerms: [{ ...january, teamOf: "m2", teamPct: 1 }] };
const theirs = (id: string, revenue: number, more: any = {}) => project(id, revenue, { managerId: "m2", ...more });

test("each manager is paid by his own terms: another salary and another plan", () => {
  const settings = { other: { type: "commission", commissionPct: 5, profitTerms: [second] } };
  const { ctx, db } = world(terms, [project("a", 30000), theirs("b", 30000)], { a: 18000, b: 18000, c: 18000 }, settings);
  assert.equal(total(ctx, month(2027, 0)), 2100); // below his $50,000: 1500 + 5% of 12,000
  assert.equal(total(ctx, month(2027, 0), "m2"), 1840); // his $30,000 are met: 1000 + 7% of 12,000
  // A bigger plan from March leaves January as it was paid.
  const form = { on: true, since: "2027-03", baseSalary: "1000", pct: "5", plan: "45000", metPct: "7" };
  db.users[1].payConfig.profitTerms = plain(ctx.managerProfitTermsSaved(db.users[1], form, new Date(2027, 1, 20)));
  db.orders.push(theirs("c", 30000, { paidAt: "2027-03-15T12:00:00", installationDoneAt: "2027-03-10T12:00:00" }));
  ctx.managerMonthResult.cache = null;
  assert.equal(total(ctx, month(2027, 0), "m2"), 1840);
  assert.equal(total(ctx, month(2027, 2), "m2"), 1600); // below the bigger plan: 1000 + 5%
});

test("1% of the other manager's profit: $20,000 bring $200, on top and not from his share", () => {
  const settings = { other: { type: "commission", commissionPct: 5, profitTerms: [second] } };
  const orders = [
    project("a", 10000), theirs("b", 50000),
    theirs("not-paid", 50000, { paidAt: "" }), theirs("no-costs", 9000),
    theirs("december", 9000, { paidAt: "2026-12-20T12:00:00", installationDoneAt: "2027-01-05T12:00:00" }),
  ];
  const { ctx, manager } = world(mentor, orders, { a: 6000, b: 30000, "not-paid": 30000, december: 5000 }, settings);
  assert.equal(total(ctx, month(2027, 0)), 1900); // 1500 + 5% of his own 4000 + 1% of 20,000
  assert.equal(total(ctx, month(2027, 0), "m2"), 2400); // 1000 + 7% of 20,000, untouched by the 1%
  assert.equal(total(ctx, month(2026, 11)), total(world(terms, orders, { a: 6000, december: 5000 }, settings).ctx, month(2026, 11)));
  const calc = plain(ctx.calcUserPayoutForPeriod("m1", ...month(2027, 0)));
  assert.deepEqual(calc.breakdown.filter((item: any) => item.kind === "team").map((item: any) => [item.accrualId, item.amount]), [["team:b", 200]]);
  // Their sales are not in his plan.
  assert.equal(plain(ctx.managerPlanProgress(manager, new Date(2027, 0, 20))).sold, 10000);
  const out = ctx.managerPayStatementHtml(manager, ...month(2027, 0), calc.breakdown);
  assert.match(out, /1% от валовой прибыли его закрытых заказов/);
  assert.match(out, /с заказов другого менеджера \$200\.00/);
  assert.match(out, /<b>\$1900\.00<\/b>/);
});

test("the 1% is paid once and leaves no trace in the other manager's project", () => {
  const settings = { other: { type: "commission", commissionPct: 5, profitTerms: [second] } };
  const { ctx, db, alerts } = world(mentor, [theirs("b", 50000)], { b: 30000 }, settings);
  const period = month(2027, 0);
  ctx.markPayoutPaid("m1", period[0].toISOString(), period[1].toISOString());
  assert.equal(db.payrollPayments[0].amount, 1700);
  ctx.markPayoutPaid("m1", period[0].toISOString(), period[1].toISOString());
  assert.equal(db.payrollPayments.length, 1);
  assert.match(alerts.at(-1) || "", /всё уже выплачено/);
  assert.equal(db.orders[0].payouts, undefined);
  assert.equal(ctx.calcUserPayoutForPeriod("m1", ...period).breakdown.find((item: any) => item.kind === "team").paid, true);
});

test("the form saves whose orders bring the extra percent, and drops it when nobody is chosen", () => {
  const { ctx, manager } = world(terms, [], {});
  assert.match(ctx.managerProfitTermsFormHtml(manager), /id="pc-profitTeamOf"[\s\S]*<option value="m2"/);
  const form = { on: true, since: "2027-01", baseSalary: "1500", pct: "5", plan: "50000", metPct: "7", teamOf: "m2", teamPct: "1" };
  const user = { id: "m1", payConfig: { ...oldTerms } };
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user, form, new Date(2026, 11, 22))), mentor.profitTerms);
  assert.deepEqual(plain(ctx.managerProfitTermsSaved(user, { ...form, teamOf: "", teamPct: "" }, new Date(2026, 11, 22))), [january]);
  assert.match(ctx.managerPayTermsText({ id: "m1", payConfig: mentor }, new Date(2027, 0, 10)), /ещё 1% от прибыли закрытых проектов \(Второй\)/);
});


test("2027 Danil tiers: base below $40k, 5% through $50k, 7% strictly above it; 2026 preserved", () => {
  const newTerms = {...oldTerms, profitTerms: [{...january, minRevenue:40000, planStrict:true}]};
  for (const [revenue, expected] of [[30000,1500],[39999,1500],[40000,2300],[45000,2400],[50000,2500],[60000,3180]]) {
    const {ctx} = world(newTerms,[project("a",revenue)],{a:revenue*0.6});
    assert.equal(total(ctx,month(2027,0)),expected);
  }
  const {ctx} = world(newTerms,[project("a",30000,{paidAt:"2026-12-15T12:00:00",installationDoneAt:"2026-12-10T12:00:00"})],{a:18000});
  assert.equal(total(ctx,month(2026,11)),2600);
});

test("2027 Misha at $50k gets $750 + 4%; strict $30k boundary and manager override", () => {
  const misha = {...oldTerms,profitTerms:[{...january,baseSalary:750,pct:0,metPct:4,plan:30000,planStrict:true}]};
  for (const [revenue, expected] of [[30000,750],[50000,1550]]) {
    const danil={...oldTerms,profitTerms:[{...january,minRevenue:40000,planStrict:true,teamOf:"m2",teamPct:1,teamPlanRequired:true}]};
    const {ctx} = world(danil,[project("a",revenue,{managerId:"m2"})],{a:revenue*0.6},{other:misha});
    assert.equal(total(ctx,month(2027,0),"m2"),expected);
    assert.equal(total(ctx,month(2027,0),"m1"),revenue>30000?1700:1500);
  }
});
