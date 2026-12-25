import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-20: «Раздел зарплаты нет и в аналитики нет … месяц год день» — Payroll and Reports
// pick a day, week, month or year, move it with ◀ ▶, and show what the company and each employee earned.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}
const day = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

const accrued: Record<string, number> = { u_r: 900, u_n: 600, u_m: 0 };
const paidOut: Record<string, number> = { u_r: 400, u_n: 0, u_m: 0 };
const ctx: Record<string, any> = {
  db: { orders: [], users: [] },
  financialOrders: (orders: Array<{ draft?: boolean }>) => orders.filter((o) => !o.draft),
  orderRevenue: (o: { revenue: number }) => o.revenue,
  orderMargin: (o: { margin: number }) => o.margin,
  calcUserPayoutForPeriod: (id: string) => ({ total: accrued[id] || 0, breakdown: accrued[id] ? [{ orderId: "o1", amount: 1 }, { orderId: "o2", amount: 1 }] : [] }),
  payrollPaidForPeriod: (id: string) => paidOut[id] || 0,
};
vm.createContext(ctx);
vm.runInContext(["employeeCardRange", "earningsPeriodRange", "earningsOrderDoneAt", "companyPeriodEarnings"].map((n) => fn(stages, n)).join("\n"), ctx);

test("the period is a day, a week, a month or a year and moves by its own length", () => {
  const today = new Date(2026, 11, 20, 15, 0); // Sunday
  const d = ctx.earningsPeriodRange("day", -1, today);
  assert.deepEqual([day(d.start), day(d.end)], ["2026-12-19", "2026-12-19"]);
  const w = ctx.earningsPeriodRange("week", 0, today);
  assert.deepEqual([day(w.start), day(w.end)], ["2026-12-14", "2026-12-20"], "Monday to Sunday");
  const m = ctx.earningsPeriodRange("month", -1, today);
  assert.deepEqual([day(m.start), day(m.end)], ["2026-11-1", "2026-11-30"]);
  const y = ctx.earningsPeriodRange("year", -1, today);
  assert.deepEqual([day(y.start), day(y.end)], ["2025-1-1", "2025-12-31"]);
});

test("the company sums the projects done in the period, the money in and out, and each employee's pay", () => {
  const orders = [
    { id: "o1", status: "completed", installationDoneAt: "2026-12-16T20:00:00.000Z", revenue: 3000, margin: 1200 },
    { id: "o2", status: "completed", actSignedAt: "2026-12-18T20:00:00.000Z", revenue: 1000, margin: 300 },
    { id: "o3", status: "completed", installationDoneAt: "T12:00:00.000Z", revenue: 9999, margin: 9999 },
    { id: "o4", status: "completed", installationDoneAt: "2026-11-19T20:00:00.000Z", revenue: 7000, margin: 2000 },
    { id: "o5", status: "cancelled", installationDoneAt: "2026-12-16T20:00:00.000Z", revenue: 500, margin: 100 },
    { id: "o6", status: "completed", installationDoneAt: "2026-12-16T20:00:00.000Z", revenue: 800, margin: 100, draft: true },
  ];
  const users = [
    { id: "u_o", role: "owner", payConfig: { type: "salary" } },
    { id: "u_r", name: "Ринат", role: "installer", payConfig: { type: "per_sqft" } },
    { id: "u_n", name: "Нурик", role: "installer", payConfig: { type: "per_sqft" } },
    { id: "u_m", name: "Misha", role: "manager", payConfig: { type: "commission" } },
    { id: "u_x", name: "Old", role: "installer", active: false, payConfig: { type: "per_sqft" } },
  ];
  const rows = [
    { type: "income", amount: 2500, date: "2026-12-15T18:00:00.000Z" },
    { type: "expense", amount: 300, date: "2026-12-17T18:00:00.000Z" },
    { type: "expense", amount: 50, date: "2026-12-01T18:00:00.000Z" },
  ];
  const s = ctx.companyPeriodEarnings(new Date(2026, 11, 14), new Date(2026, 11, 20, 23, 59, 59), { orders, users, rows });
  assert.equal(s.projects, 2, "a broken date, last month, a cancelled job and an unclosed draft are not this week");
  assert.equal(s.revenue, 4000);
  assert.equal(s.profit, 1500);
  assert.equal(s.collected, 2500);
  assert.equal(s.spent, 300);
  assert.equal(s.payroll, 1500);
  assert.equal(s.payrollPaid, 400);
  assert.deepEqual(s.people.map((p: { user: { name: string }; earned: number; left: number; jobs: number }) => [p.user.name, p.earned, p.left, p.jobs]), [["Ринат", 900, 500, 2], ["Нурик", 600, 600, 2]]);
  const mine = ctx.companyPeriodEarnings(new Date(2026, 11, 14), new Date(2026, 11, 20, 23, 59, 59), { orders, users, rows, onlyUserId: "u_n" });
  assert.deepEqual(mine.people.map((p: { user: { name: string } }) => p.user.name), ["Нурик"], "an employee sees only their own line");
});

test("payroll has a year that moves by a year, and both screens show the period block", () => {
  const pctx: Record<string, any> = { state: {}, render: () => {} };
  vm.createContext(pctx);
  vm.runInContext(fn(html, "payrollShiftedRange"), pctx);
  const r = pctx.payrollShiftedRange("this_year", new Date(2026, 0, 1), new Date(2026, 11, 31, 23, 59), -1);
  assert.deepEqual([day(r.start), day(r.end)], ["2025-1-1", "2025-12-31"]);
  const payroll = fn(html, "renderPayroll");
  assert.match(payroll, /<option value="week"/);
  assert.match(payroll, /<option value="month"/);
  assert.match(payroll, /<option value="custom"/);
  assert.match(payroll, /earningsPeriodHtml\(start, end\)/);
  assert.match(fn(html, "renderReports"), /renderReportsEarningsPeriod\(\)/);
  const controls = fn(stages, "earningsPeriodControls");
  assert.match(controls, /onclick="\$\{setter\}\(null,-1\)">◀<\/button>/);
  assert.match(controls, /onclick="\$\{setter\}\(null,1\)">▶<\/button>/);
  assert.match(stages, /\['day', 'День'\], \['week', 'Неделя'\], \['month', 'Месяц'\], \['year', 'Год'\]/);
});

test("a deposit, a scheduled visit and a cancelled installation never close an open estimate", () => {
  const at = "2026-12-21T20:00:00.000Z";
  for (const status of ["new", "measurement_done", "proposal_accepted", "installation_scheduled"]) {
    assert.equal(ctx.earningsOrderDoneAt({ status, paidAt: at, installationAt: at }), "");
  }
  assert.equal(ctx.earningsOrderDoneAt({ status: "cancelled", installationDoneAt: at }), "");
  assert.equal(ctx.earningsOrderDoneAt({ status: "completed", paidAt: at, quickEntryDraft: true }), "");
  assert.equal(ctx.earningsOrderDoneAt({ status: "completed", paidAt: at }), at);
  assert.equal(ctx.earningsOrderDoneAt({ status: "measurement_done", installationDoneAt: at }), at);
  assert.equal(ctx.earningsOrderDoneAt({ status: "act_signed", installationDoneAt: "broken", actSignedAt: at }), at);
});
