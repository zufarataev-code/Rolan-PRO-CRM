import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18 (про Данила): «оклад у него $2000, и 5% от валовой прибыли… И план у него
// счётчик… просто нужно математику, чтобы он видел свою зарплату». План — $50,000 в месяц.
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

function world(payConfig: any, orders: any[], costs: Record<string, number>) {
  const danil = { id: "danil", name: "Данил", role: "manager", payConfig };
  const db: any = { orders, users: [danil], payrollPayments: [], payrollBonuses: [] };
  const ctx: any = {
    db,
    getUser: (id: string) => (id === "danil" ? danil : null),
    getOrder: (id: string) => orders.find((o) => o.id === id),
    projectStages: () => [],
    projectStageUnstagedOrder: (o: any) => o,
    orderRevenue: (o: any) => o.revenue || 0,
    orderFilmCost: (o: any) => costs[o.id] || 0,
    orderInstallerPayout: () => 0, orderGasExpense: () => 0, orderConsumablesExpense: () => 0,
    orderExtraServicesCost: () => 0, orderManualExpensesTotal: () => 0,
    financeDate: (x: string) => new Date(x),
    fmtMoney: (n: number) => `$${Number(n).toFixed(2)}`,
    academyEsc: (v: any) => String(v ?? ""),
  };
  vm.createContext(ctx);
  vm.runInContext([fn(html, "payrollPeriodAllocatedAmount"), fn(html, "payrollSalaryAccruals"), managerBlock, fn(stages, "calcUserPayoutForPeriod")].join("\n"), ctx);
  return { ctx, danil };
}
const danilTerms = { type: "commission", commissionPct: 5, commissionBase: "gross", baseSalary: 2000, salesPlan: 50000, monthlySalary: 3000 };
const november = [new Date(2026, 10, 1), new Date(2026, 10, 30, 23, 59, 59, 999)] as const;

test("Danil's month: base salary + 5% of each paid project's gross profit, a loss pays nothing", () => {
  const orders = [
    { id: "a", number: "R-1", managerId: "danil", revenue: 5000, paidAt: "2026-11-10T12:00:00" },
    { id: "b", number: "R-2", managerId: "danil", revenue: 1000, paidAt: "2026-11-20T12:00:00" },
    { id: "c", number: "R-3", managerId: "danil", revenue: 9000, paidAt: "2026-12-02T12:00:00" },
  ];
  const { ctx, danil } = world(danilTerms, orders, { a: 2962, b: 1400, c: 5000 });
  const pay = ctx.calcUserPayoutForPeriod("danil", ...november);
  const items = plain(pay.breakdown);
  // The old salary field (monthlySalary 3000) is not his base: the base is the $2000 set with the percent.
  assert.equal(items[0].kind, "salary");
  assert.equal(items[0].amount, 2000);
  assert.equal(items[1].orderNumber, "R-1");
  assert.equal(items[1].amount, 101.9);
  assert.match(items[1].label, /5% от валовой прибыли \$2038\.00 · проект \$5000\.00/);
  assert.equal(items.length, 2, "R-2 is at a loss and R-3 is paid in December");
  assert.equal(pay.total, 2101.9);
  assert.equal(ctx.managerCommissionAmount(orders[1], danil), 0);
  // Half a month of base salary for half a month.
  const half = ctx.calcUserPayoutForPeriod("danil", new Date(2026, 10, 1), new Date(2026, 10, 15, 23, 59, 59, 999));
  assert.equal(plain(half.breakdown)[0].amount, 1000);
});

test("a manager on a percent of the project price keeps exactly what he had", () => {
  const orders = [{ id: "a", number: "R-1", managerId: "danil", revenue: 5000, paidAt: "2026-11-10T12:00:00" }];
  const { ctx } = world({ type: "commission", commissionPct: 5, monthlySalary: 3000 }, orders, { a: 2962 });
  const pay = ctx.calcUserPayoutForPeriod("danil", ...november);
  assert.deepEqual(plain(pay.breakdown).map((b: any) => [b.kind, b.amount, b.label]), [["commission", 250, "5% от $5000.00"]]);
  assert.equal(ctx.payrollSalaryAccruals(ctx.getUser("danil"), ...november).reduce((s: number, x: any) => s + x.amount, 0), 0);
});

test("Danil sees his terms, the plan counter and the math of his salary", () => {
  const orders = [
    { id: "a", number: "R-1", managerId: "danil", revenue: 5000, paidAt: "2026-11-10T12:00:00" },
    { id: "b", number: "R-2", managerId: "danil", revenue: 15000, paidAt: "2026-11-18T12:00:00" },
    { id: "x", number: "R-9", managerId: "misha", revenue: 40000, paidAt: "2026-11-18T12:00:00" },
  ];
  const { ctx, danil } = world(danilTerms, orders, { a: 2962, b: 9000 });
  assert.equal(ctx.managerPayTermsText(danil), "Оклад $2000.00 / мес + 5% от валовой прибыли проекта · план $50000.00 / мес");
  const plan = plain(ctx.managerPlanProgress(danil, new Date(2026, 10, 25)));
  assert.equal(plan.sold, 20000);
  assert.equal(plan.projects, 2);
  assert.equal(plan.left, 30000);
  assert.equal(plan.pct, 0.4);
  assert.equal(plan.gross, 8038);
  const statement = ctx.managerPayStatementHtml(danil, ...november);
  for (const part of ["data-manager-plan", "$20000.00 из $50000.00 · 40%", "Осталось продать $30000.00", "width:40%",
    "оклад $2000.00 + 5% от валовой прибыли $401.90 = <b>$2401.90</b>"]) assert.ok(statement.includes(part), part);
  // Nobody else is on a percent: no statement for them.
  assert.equal(ctx.managerPayStatementHtml({ id: "r", payConfig: { type: "per_sqft" } }, ...november), "");
});

test("the terms are set per manager and shown where he works", () => {
  for (const id of ["pc-commissionBase", "pc-baseSalary", "pc-salesPlan"]) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /pc\.commissionBase = document\.getElementById\('pc-commissionBase'\)\?\.value === 'gross' \? 'gross' : 'revenue';/);
  assert.match(html, /managerPayStatementHtml\(p\.user, start, end, p\.breakdown\)/);
  assert.match(html, /Моя зарплата и план · этот месяц/);
  // The project cost counts the same manager pay the payroll pays.
  assert.match(fn(html, "orderPSS"), /managerCommissionAmount\(o, assignedManager\)/);
  // His base salary is a fixed cost of the month, like any salary.
  assert.match(fn(stages, "syncTeamSalaryPlans"), /'commission' && typeof managerBaseSalary === 'function' \? managerBaseSalary\(user\)/);
});

// Owner, 2026-12-18: the installer's cabinet shows every line of a project he did, with what it pays.
test("an installer sees each project line he was paid for this month, without the client's price", () => {
  const ctx: any = {
    calcUserPayoutForPeriod: () => ({ breakdown: [
      { kind: "per_sqft", orderNumber: "R-261218-1", label: "Smart-плёнка · 86 sq ft", amount: 430, date: "2026-12-10T12:00:00", paid: false },
      { kind: "per_sqft", orderNumber: "R-261218-1", label: "Подключение зоны · 2 зоны", amount: 120, date: "2026-12-10T12:00:00", paid: true },
      { kind: "weekly_minimum", label: "Доплата до минимума", amount: 0, preliminary: true, pendingAmount: 90 },
    ] }),
    fmtMoney: (n: number) => `$${Number(n).toFixed(2)}`, fmtDate: (x: string) => String(x).slice(0, 10), academyEsc: (v: any) => String(v ?? ""),
  };
  vm.createContext(ctx);
  vm.runInContext(fn(stages, "installerAccrualStatementHtml"), ctx);
  const out = ctx.installerAccrualStatementHtml({ id: "renat" }, new Date(2026, 11, 18));
  for (const part of ["$550.00", "Smart-плёнка · 86 sq ft", "Подключение зоны · 2 зоны", "R-261218-1 · 2026-12-10", "К выплате", "Выплачено"]) assert.ok(out.includes(part), part);
  assert.ok(!out.includes("Доплата до минимума"), "a preliminary top-up is not shown as accrued");
  assert.match(html, /installerAccrualStatementHtml\(currentUser\(\)\)/);
});
