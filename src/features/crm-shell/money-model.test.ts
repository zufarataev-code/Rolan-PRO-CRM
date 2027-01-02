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
  spentInCrm: { code: string; total: number }[];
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

test("the debt is the sum of «Ожидают оплаты»: the one rule, for every screen", () => {
  const data = workspace();
  const page = runCrmEngine<{ ids: string[]; total: number }>(data, owner, { model: "money" }, new vm.Script(`${source}
crmShellRun = function (input) {
  save = function () {}; db = JSON.parse(input).payload; migrateSchema(); state.currentUserId = 'u_o1';
  const rows = financialOrders().map(o => ({ id: o.id, due: orderDebt(o) })).filter(row => row.due > 0.01);
  return JSON.stringify({ ids: rows.map(row => row.id).sort(), total: rows.reduce((sum, row) => sum + row.due, 0) });
};`));
  const money = run<CrmMoney>(data, { model: "money" });
  const overview = run<CrmOverview>(data, { model: "overview" });
  assert.ok(page.ids.length >= 2, "a finished install and a closed project both owe");
  assert.deepEqual(money.debt.rows.map((row) => row.id).sort(), page.ids);
  assert.ok(Math.abs(money.debt.total - page.total) < 0.05);
  assert.equal(money.debt.count, page.ids.length);
  assert.equal(overview.owedTotal, money.debt.total);
  assert.equal(overview.owedCount, money.debt.count);
  assert.equal(overview.urgent?.rows[0]?.kind, "debt", "money for finished work comes first");
});

test("an old TintWiz order is paid before the CRM: no screen counts it as a debt until the owner says so", () => {
  const data = workspace();
  const before = run<CrmMoney>(data, { model: "money" }).debt;
  const old: Order = { ...structuredClone(data.orders[0]), id: "wiz-old", number: "WIZ-OLD", _importSource: "wiz", installationDoneAt: "2026-11-06T17:00:00.000Z", paid: 0, paidAt: null, payments: [] };
  data.orders.push(old);
  const seen = () => {
    const money = run<CrmMoney>(data, { model: "money" });
    const overview = run<CrmOverview>(data, { model: "overview" });
    assert.deepEqual([overview.owedTotal, overview.owedCount], [money.debt.total, money.debt.count]);
    return money.debt;
  };
  assert.deepEqual([seen().total, seen().count], [before.total, before.count]);
  old.oldOrderStillOwed = { at: "2026-12-26T10:00:00Z", by: "u_o1" };
  const back = seen();
  assert.equal(back.count, before.count + 1);
  const row = back.rows.find((item) => item.id === "wiz-old");
  assert.ok(row && row.debt > 0 && Math.abs(back.total - before.total - row.debt) < 0.01);
});

test("the main screen does not ask to remind the client of a closed or an imported project", () => {
  const data = workspace();
  const brought: Order = { ...structuredClone(data.orders[0]), id: "wiz-1", number: "WIZ-1", _importSource: "wiz", paid: 0, paidAt: null, payments: [] };
  data.orders.push(brought);
  const urgent = () => (run<CrmOverview>(data, { model: "overview" }).urgent?.rows ?? []).flatMap((row) => (row.kind === "debt" ? [row.id] : []));
  assert.deepEqual(urgent(), [data.orders[0].id]);
  // Once a payment is written in the CRM the project is watched like any other.
  Object.assign(brought, { paid: 100, payments: [{ id: "w1", amount: 100, date: dayAgo(0), method: "zelle" }] });
  assert.ok(urgent().includes("wiz-1"));
});

test("a day and «Всё» work in «Деньги» and «Аналитика», and a salary is not counted for days that have not come", () => {
  const data = workspace();
  const day = run<CrmMoney>(data, { model: "money", period: "day", shift: 0 });
  assert.equal(day.income.total, 500);
  assert.equal(day.period.start, day.period.last);
  const all = run<CrmMoney>(data, { model: "money", period: "all", shift: 3 });
  assert.equal(all.period.period, "all");
  assert.equal(all.period.shift, 0);
  assert.ok(all.income.total >= 1500, "both parts of the payment");
  const now = run<Analytics>(data, { model: "analytics", period: "all" }).costs.salaries;
  data.orders[1].installationAt = new Date(Date.now() + 400 * 86_400_000).toISOString();
  assert.ok(Math.abs(run<Analytics>(data, { model: "analytics", period: "all" }).costs.salaries - now) < 0.05);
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
  assert.equal(overview.periodPulse, null);
});

test("the owner's own spending is what the owner took, not a cost of the company", () => {
  const spent = (rows: Record<string, unknown>[]) => {
    const data = workspace() as Workspace & { finance: { transactions: Record<string, unknown>[] } };
    data.finance = { ...data.finance, transactions: rows };
    return Object.fromEntries(run<Analytics>(data, { model: "analytics", period: "week", shift: 0 }).spentInCrm.map((row) => [row.code, row.total]));
  };
  const row = { type: "expense", category: "vehicle", amount: 40, date: dayAgo(0), accountId: "fin_unallocated" };
  const before = spent([]);
  const after = spent([{ ...row, id: "t1", scope: "business" }, { ...row, id: "t2", scope: "personal", amount: 700 }]);
  assert.equal((after.vehicle ?? 0) - (before.vehicle ?? 0), 40);
  assert.equal((after.owner_draw ?? 0) - (before.owner_draw ?? 0), 700);
});

test("«Какие плёнки продаём» counts the area of the measured windows", () => {
  const data = workspace() as Workspace & { settings: { catalog: { id: string }[] } };
  const film = data.settings.catalog[0].id;
  data.orders.forEach((order) => { order.measurements = { rooms: [] }; });
  data.orders[0].measurements = { rooms: [{ id: "r1", name: "Room", windows: [
    { id: "w1", width: 1000, height: 1000, qty: 2, catalogId: film }, { id: "w2", width: 1000, height: 1000, qty: 1 },
  ] }] };
  const films = run<Analytics>(data, { model: "analytics", period: "week", shift: 0 }).films;
  assert.equal(films.length, 1, "a window without a film is left out");
  assert.ok(Math.abs(films[0].area - 21.5) < 0.11, `two square metres, got ${films[0].area}`);
});

test("a planned visit or a deposit is not done work: the profit counts it only when the job is finished", () => {
  const data = workspace();
  const count = () => run<Analytics & { totals: { revenue: number; works: number } }>(data, { model: "analytics", period: "week", shift: 0 });
  const before = count();
  data.orders.push({ ...structuredClone(data.orders[0]), id: "planned", number: "PLAN", status: "installation_scheduled", installationDoneAt: "", actSignedAt: "", installationAt: dayAgo(0), paid: 0, paidAt: dayAgo(0), payments: [] });
  assert.deepEqual([count().projects, count().revenue], [before.projects, before.revenue]);
  Object.assign(data.orders.at(-1)!, { status: "act_signed", actSignedAt: dayAgo(0) });
  const after = count();
  assert.equal(after.projects, before.projects + 1);
  assert.ok(after.revenue > before.revenue);
  // «Главная», the table by days and the profit are the same jobs.
  assert.equal(after.totals.works, after.projects);
  assert.ok(Math.abs(after.totals.revenue - after.revenue) < 0.05);
  assert.equal(run<CrmOverview>(data, { model: "overview", period: "week", shift: 0 }).periodPulse?.totals.revenue, after.totals.revenue);
});

test("the monthly dynamics shows the same money in as «Деньги»", () => {
  const data = workspace();
  const money = run<CrmMoney>(data, { model: "money", period: "year", shift: 0 });
  const rows = run<{ rows: { journalIn: number }[] }>(data, { model: "ownerDynamics", from: money.period.start, to: money.period.last }).rows;
  assert.ok(money.income.total > 0);
  assert.ok(Math.abs(rows.reduce((sum, row) => sum + row.journalIn, 0) - money.income.total) < 0.05);
});

test("paid-in-full manual duplicates require review, deposits and completed balances stay separate", () => {
  const data = workspace();
  const [done,scheduled,repeated] = data.orders;
  Object.assign(scheduled,structuredClone(done),{id:"upcoming",number:"QA-UPCOMING",status:"installation_scheduled",paid:300,installationAt:dayAgo(-1),installationDoneAt:"",actSignedAt:"",paidAt:"",payments:[{id:"a",amount:300,method:"card",date:dayAgo(1)}]});
  Object.assign(repeated,{price:5000,paid:5000,status:"installation_done",installationDoneAt:dayAgo(1),
    payments:[1,2].map(i=>({id:"q"+i,recordedBy:owner.legacyUserIds[0],amount:2500,method:"card",date:dayAgo(i)}))});
  data.orders = [done,scheduled,repeated];
  const debt = run<CrmMoney>(data,{model:"money",period:"week",shift:0}).debt;
  assert.equal(debt.balances.finished.count,1);
  assert.equal(debt.balances.future.count,1);
  assert.equal(debt.balances.future.received,300);
  assert.equal(debt.balances.review.some(r=>r.id===repeated.id),true);
  assert.equal(debt.balances.finished.total+debt.balances.future.total,debt.total);
  assert.deepEqual(run<CrmOverview>(data,{model:"overview",period:"week",shift:0}).balances,debt.balances);
});

test("unpriced imported glass does not add the default retail rate to an accepted Wiz offer", () => {
  const data = workspace();
  const ref = {providerChargeId:"ch_example",tintwizProposalId:"tw-example"};
  const order = data.orders[0];
  Object.assign(order,{_importSource:"wiz",_wizPrice:1400,status:"measurement_done",price:1400,paid:700,
    installationDoneAt:"",proposalAcceptedAt:"",kpOnline:null,priceOverridePerSqft:null,
    measurements:{rooms:[{name:"Room 1",windows:[{name:"Window",qty:3,width:584.2,height:1320.8,filmType:"",winType:"picture"}]}]},
    extraServices:[{type:"custom",label:"Услуга по проекту (импорт Wiz)",price:1400}],
    payments:[{id:"deposit",amount:700,kind:"deposit",date:dayAgo(1),confirmed:true,...ref}],
    historicalExternalDepositEvidence:{source:"tintwiz",kind:"approved_external_proposal",status:"approved",operationalHold:true,
      approvedTotal:1400,depositAmount:700,...ref}});
  data.orders=[order];
  const debt=run<CrmMoney>(data,{model:"money",period:"week",shift:0}).debt;
  assert.equal(debt.balances.future.total,700);
  assert.equal(debt.rows[0].source,"Tint Wiz");
  assert.equal(debt.balances.review.length,0);
});
