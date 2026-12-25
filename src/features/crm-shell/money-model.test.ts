import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine, type EngineRequest } from "./engine";
import type { CrmMoney, CrmOverview } from "./types";

const source = composeEngineSource();
const script = new vm.Script(source);
type Order = Record<string, unknown> & { id: string };
type Workspace = { orders: Order[]; finance?: unknown } & Record<string, unknown>;
const demo = runCrmEngine<Workspace>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };
const manager = { legacyUserIds: ["u_m1"], role: "manager" as const, timeZone: "America/Los_Angeles" };

function run<T>(data: unknown, request: EngineRequest, viewer: typeof owner | typeof manager = owner) {
  return runCrmEngine<T>(data, viewer, request, script);
}
type Analytics = {
  error?: string; projects: number; noRoad: number; revenue: number; costs: Record<string, number>; managers: { name: string; count: number; sum: number }[];
  directions: { title: string; count: number; sum: number }[]; totals: { received: number; revenue: number }; films: { label: string; area: number }[];
};
const dayAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

/** Two projects, each paid in two parts: one part this moment, one part long ago. */
function workspace() {
  const data = structuredClone(demo);
  const [first, second] = data.orders;
  Object.assign(first, { status: "installation_done", installationDoneAt: dayAgo(0), price: 2000, paid: 1500, paidAt: dayAgo(0),
    payments: [{ id: "p1", amount: 1000, date: dayAgo(200), method: "zelle" }, { id: "p2", amount: 500, date: dayAgo(0), method: "cash" }] });
  Object.assign(second, { status: "completed", price: 900, paid: 300, paidAt: "", payments: [], stripe: null, depositReceivedAt: "" });
  return data;
}

test("money in is counted by the day of each payment, and every screen shows the same sum", () => {
  const data = workspace();
  const money = run<CrmMoney>(data, { model: "money", period: "week", shift: 0 });
  assert.equal(money.income.total, 500, "only the part that came this week");
  assert.equal(money.income.count, 1);
  assert.deepEqual(money.income.methods.map((row) => row.total), [500]);
  // Before: the main screen put the whole 1500 on the day of the last payment.
  const overview = run<CrmOverview>(data, { model: "overview", period: "week", shift: 0 });
  assert.equal(overview.periodPulse?.totals.received, money.income.total);
  assert.equal(run<Analytics>(data, { model: "analytics", period: "week", shift: 0 }).totals.received, money.income.total);
  // A payment without a day is named, not put into this week by guess.
  assert.deepEqual(money.income.undated, { count: 1, total: 300 });
});

test("an install brought over from TintWiz with no payment mark is not called a debt", () => {
  const data = workspace();
  const before = run<CrmMoney>(data, { model: "money" }).debt;
  const brought = { ...structuredClone(data.orders[0]), id: "wiz-1", number: "WIZ-1", _importSource: "wiz", paid: 0, paidAt: null, payments: [] };
  data.orders.push(brought);
  const after = run<CrmMoney>(data, { model: "money" }).debt;
  assert.equal(after.total, before.total);
  assert.equal(after.count, before.count);
  assert.equal(after.old.count, before.old.count + 1);
  assert.ok(!run<CrmOverview>(data, { model: "overview" }).urgent?.rows.some((row) => row.kind === "debt" && row.id === "wiz-1"));
  // Once a payment is written in the CRM the project is watched like any other.
  Object.assign(brought, { paid: 100, payments: [{ id: "w1", amount: 100, date: dayAgo(0), method: "zelle" }] });
  assert.equal(run<CrmMoney>(data, { model: "money" }).debt.count, before.count + 1);
});

test("a debt is an active project; a closed one with a remainder stands apart", () => {
  const data = workspace();
  const money = run<CrmMoney>(data, { model: "money" });
  const overview = run<CrmOverview>(data, { model: "overview" });
  assert.equal(money.debt.count, 1);
  assert.equal(money.debt.rows[0].done, true);
  assert.ok(money.debt.total > 0);
  assert.equal(money.debt.old.count, 1);
  assert.ok(money.debt.old.total > 0);
  assert.equal(overview.owedTotal, money.debt.total);
  assert.equal(overview.owedCount, money.debt.count);
  assert.deepEqual(overview.owedOld, money.debt.old);
  assert.equal(overview.urgent?.rows[0]?.kind, "debt", "money for finished work comes first");
});

test("payroll is the sum the «Зарплата» page shows for this week, carry-over included", () => {
  const data = workspace();
  const page = runCrmEngine<{ total: number }>(data, owner, { model: "money" }, new vm.Script(`${source}
crmShellRun = function (input) {
  save = function () {}; db = JSON.parse(input).payload; migrateSchema(); state.currentUserId = 'u_o1';
  const range = payrollPeriodBounds('week', 0);
  const people = db.users.filter(u => u.role !== 'owner' && u.active !== false);
  return JSON.stringify({ total: people.reduce((sum, u) => sum + payrollPeriodDue(u.id, range.start, range.end, calcUserPayoutForPeriod(u.id, range.start, range.end).total).total, 0) });
};`));
  const money = run<CrmMoney>(data, { model: "money" });
  assert.ok(page.total > 0, "the workspace has pay to compare");
  assert.ok(Math.abs(money.payroll.total - page.total) < 0.05);
  assert.equal(run<CrmOverview>(data, { model: "overview" }).payrollDue, money.payroll.total);
});

test("a project without a counted road is named, and its petrol changes only that line", () => {
  const road = (km: number) => {
    const data = workspace() as Workspace & { settings: { pricingDefaults?: Record<string, number> } };
    data.settings.pricingDefaults = { ...data.settings.pricingDefaults, gasPerKm: 0.5 };
    data.orders.forEach((order) => Object.assign(order, { distanceKm: km, distanceSource: km ? "auto" : "", extraExpenses: [] }));
    return run<Analytics>(data, { model: "analytics", period: "week", shift: 0 });
  };
  const before = road(0); const after = road(100);
  assert.equal(before.noRoad, before.projects);
  assert.equal(after.noRoad, 0);
  assert.ok(Math.abs(after.costs.other - before.costs.other - 50 * after.projects) < 0.05);
  assert.deepEqual({ ...after.costs, other: 0 }, { ...before.costs, other: 0 });
});

test("analytics counts finished work once: managers and directions add up to the same revenue", () => {
  const analytics = run<Analytics>(workspace(), { model: "analytics", period: "week", shift: 0 });
  assert.ok(analytics.projects >= 1);
  const total = (rows: { sum: number }[]) => rows.reduce((sum, row) => sum + row.sum, 0);
  assert.ok(Math.abs(total(analytics.managers) - analytics.revenue) < 0.05);
  assert.ok(Math.abs(total(analytics.directions) - analytics.revenue) < 0.05);
  for (const value of Object.values(analytics.costs)) assert.ok(Number.isFinite(value) && value >= 0);
});

test("a manager gets no company money from any of these models", () => {
  const data = workspace();
  for (const model of ["money", "analytics"] as const) assert.equal(run<{ error?: string }>(data, { model }, manager).error, "owner_only");
  const overview = run<CrmOverview>(data, { model: "overview" }, manager);
  assert.equal(overview.payrollDue, null);
  assert.equal(overview.owedOld, null);
  assert.equal(overview.periodPulse, null);
});
