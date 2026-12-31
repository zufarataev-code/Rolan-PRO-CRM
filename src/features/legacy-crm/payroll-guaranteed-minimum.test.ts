import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-03 (пункт 10): «Гарантированный минимум + сделка: Ренат $5000/мес (~$1154/нед),
// младший монтажник $4500/мес (~$1038/нед); формула мес×12/52. Если сделка за неделю меньше — доплата
// компании до минимума, больше — платим сделку. Ручной бонус владельца, виден в кабинете сотрудника
// отдельной строкой «бонус сверх сделки»».
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");

function fn(src: string, name: string) {
  const start = src.indexOf(`function ${name}(`);
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 3);
}

const FROM_STAGES = ["payrollGuaranteedWeekly", "payrollWeekMonday", "payrollDayKey", "payrollIsExtraAccrual", "payrollPaidForAccrual",
  "payrollWeeklyMinimumItems", "payrollBonusItems", "installerAdjustmentRows", "installerAdjustmentTotal", "payrollAdjustmentItems", "payrollAddExtras", "payrollOrderAccrualPaid", "calcUserPayoutForPeriod", "markPayoutPaid", "installerPayExtras"];
const FROM_HTML = ["payrollPeriodAllocatedAmount", "payrollPaidForPeriod", "payrollSalaryAccruals"];

function world(users: Record<string, any>, orders: any[], bonuses: any[] = []) {
  const db: any = { orders, users: Object.values(users), payrollPayments: [], payrollBonuses: bonuses };
  const alerts: string[] = [];
  const ctx: any = {
    db, alerts,
    getUser: (id: string) => users[id],
    getOrder: (id: string) => orders.find((o) => o.id === id),
    projectStages: () => [],
    projectStageUnstagedOrder: (o: any) => o,
    orderRevenue: () => 0,
    financeDate: (x: string) => new Date(x),
    fmtMoney: (n: number) => `$${Number(n).toFixed(2)}`,
    fmtDate: (x: string) => String(x).slice(0, 10),
    uid: () => String(db.payrollPayments.length + 1),
    state: { currentUserId: "owner" },
    save: () => {}, render: () => {}, confirm: () => true, alert: (m: string) => alerts.push(m),
    installerVisibleOrders: (id: string) => orders.filter((o) => (o.installerIds || []).includes(id)),
    orderInstallerPayoutPerPerson: () => 400,
  };
  vm.createContext(ctx);
  vm.runInContext([...FROM_HTML.map((n) => fn(html, n)), ...FROM_STAGES.map((n) => fn(stages, n))].join("\n"), ctx);
  return ctx;
}

const renat = { id: "renat", name: "Ренат", role: "installer", payConfig: { type: "fixed_per_job", fixedPerJob: 400, guaranteedMonthly: 5000, guaranteedSince: "2025-11-03" } };
const job = (id: string, day: string) => ({ id, number: id, installerIds: ["renat"], installationDoneAt: `${day}T12:00:00` });
// November 2025: weeks Nov 3–9, 10–16, 17–23, 24–30 (Mon–Sun). The week of Oct 27 is before the minimum starts.
const november = [new Date(2025, 10, 1), new Date(2025, 10, 30, 23, 59, 59, 999)] as const;
const orders = () => [job("A", "2025-11-04"), job("B", "2025-11-04"), job("C", "2025-11-05"), job("D", "2025-11-06"), job("E", "2025-11-12"), job("F", "2025-11-25"), job("G", "2025-10-28")];

test("the weekly minimum is the month × 12 / 52 and only piece-paid employees have one", () => {
  const c = world({ renat }, []);
  assert.equal(c.payrollGuaranteedWeekly(renat), 1153.85);
  assert.equal(c.payrollGuaranteedWeekly({ payConfig: { type: "per_sqft", guaranteedMonthly: 4500 } }), 1038.46);
  assert.equal(c.payrollGuaranteedWeekly({ payConfig: { type: "salary", guaranteedMonthly: 4500 } }), 0);
  assert.equal(c.payrollGuaranteedWeekly({ payConfig: { type: "per_sqft" } }), 0);
});

test("a week below the minimum is topped up, a week above it pays the piece rate, and a bonus is its own line", () => {
  const c = world({ renat }, orders(), [{ id: "b1", userId: "renat", amount: 250, date: "2025-11-20", note: "Malibu" }]);
  const pay = c.calcUserPayoutForPeriod("renat", ...november);
  const tops = pay.breakdown.filter((b: any) => b.kind === "weekly_minimum");
  // Nov 3–9: 4 jobs = $1600, above the minimum. Nov 10–16: $400. Nov 17–23: nothing. Nov 24–30: $400.
  assert.equal(tops.map((b: any) => `${b.week}:${b.amount}`).join(","), "2025-11-10:753.85,2025-11-17:1153.85,2025-11-24:753.85");
  const bonus = pay.breakdown.find((b: any) => b.kind === "bonus");
  assert.equal(bonus.amount, 250);
  assert.match(bonus.label, /^Бонус: Malibu/);
  assert.equal(pay.total, 2400 + 753.85 + 1153.85 + 753.85 + 250);
  // A count for one project (or a copy of the list) has no company extras in it.
  assert.equal(c.calcUserPayoutForPeriod("renat", ...november, [orders()[0]]).total, 400);
});

test("a week belongs to the period that holds its Sunday, so months never count a week twice", () => {
  const c = world({ renat }, orders());
  const octoberTail = c.calcUserPayoutForPeriod("renat", new Date(2025, 9, 1), new Date(2025, 9, 31, 23, 59, 59, 999));
  assert.equal(octoberTail.breakdown.filter((b: any) => b.kind === "weekly_minimum").length, 0, "the minimum starts Nov 3");
  const weekly = [10, 17, 24].map((d) => c.calcUserPayoutForPeriod("renat", new Date(2025, 10, d), new Date(2025, 10, d + 6, 23, 59, 59, 999)));
  assert.equal(weekly.map((w: any) => w.breakdown.filter((b: any) => b.kind === "weekly_minimum").length).join(","), "1,1,1");
  const midweek = c.calcUserPayoutForPeriod("renat", new Date(2025, 10, 10), new Date(2025, 10, 12, 23, 59, 59, 999));
  assert.equal(midweek.breakdown.filter((b: any) => b.kind === "weekly_minimum").length, 0, "Mon–Wed holds no Sunday");
});

test("a week that is still running shows the shortfall as preliminary and pays nothing for it", () => {
  const c = world({ renat }, orders());
  const items = c.payrollWeeklyMinimumItems(renat, new Date(2025, 10, 24), new Date(2025, 10, 30, 23, 59, 59, 999), new Date(2025, 10, 27, 10));
  assert.equal(items.length, 1);
  assert.equal(items[0].preliminary, true);
  assert.equal(items[0].amount, 0);
  assert.equal(items[0].pendingAmount, 753.85);
  assert.match(items[0].label, /ещё идёт/);
});

test("paying the month settles every job, top-up and bonus once, by its own id", () => {
  const c = world({ renat }, orders(), [{ id: "b1", userId: "renat", amount: 250, date: "2025-11-20" }]);
  const iso = november.map((d) => d.toISOString()) as [string, string];
  c.markPayoutPaid("renat", ...iso);
  assert.deepEqual(c.alerts.filter((m: string) => /не записана/.test(m)), []);
  assert.equal(c.db.payrollPayments.length, 1);
  const batch = c.db.payrollPayments[0];
  assert.equal(batch.amount, 5311.55);
  assert.equal(batch.allocations.filter((x: any) => /^wkmin:/.test(x.accrualId)).length, 3);
  assert.equal(batch.allocations.filter((x: any) => x.accrualId === "bonus:b1").length, 1);
  // A top-up or a bonus has no project, so no project's history gets a payout line for it.
  assert.ok(c.db.orders.flatMap((o: any) => o.payouts || []).every((p: any) => p.type === "fixed_per_job"));
  assert.equal(c.db.orders.flatMap((o: any) => o.payouts || []).length, 6);
  const after = c.calcUserPayoutForPeriod("renat", ...november);
  assert.ok(after.breakdown.filter((b: any) => b.orderId == null).every((b: any) => b.paid), "extras show as paid");
  assert.equal(c.payrollPaidForPeriod("renat", ...november), 5311.55);
  c.markPayoutPaid("renat", ...iso);
  assert.equal(c.db.payrollPayments.length, 1, "nothing is paid twice");
  // A bonus added later is paid on its own.
  c.db.payrollBonuses.push({ id: "b2", userId: "renat", amount: 100, date: "2025-11-28" });
  c.markPayoutPaid("renat", ...iso);
  assert.equal(c.db.payrollPayments[1].amount, 100);
});

test("a salaried employee's bonus is paid beside the salary without shortening that day", () => {
  const anna = { id: "anna", name: "Anna", role: "manager", payConfig: { type: "salary", monthlySalary: 3000 } };
  const c = world({ anna }, [], [{ id: "b9", userId: "anna", amount: 300, date: "2025-11-14" }]);
  const iso = november.map((d) => d.toISOString()) as [string, string];
  // The bonus is paid first, the salary afterwards.
  const day = [new Date(2025, 10, 14), new Date(2025, 10, 14, 23, 59, 59, 999)].map((d) => d.toISOString()) as [string, string];
  c.markPayoutPaid("anna", ...day);
  c.markPayoutPaid("anna", ...iso);
  assert.deepEqual(c.alerts.filter((m: string) => /не записана/.test(m)), []);
  assert.equal(Number(c.db.payrollPayments.reduce((s: number, p: any) => s + p.amount, 0).toFixed(2)), 3300);
});

test("the employee's own cabinet shows the minimum week by week and the bonus as «Бонус сверх сделки»", () => {
  const c = world({ renat }, orders(), [{ id: "b1", userId: "renat", amount: 250, date: "2025-11-20" }]);
  const x = c.installerPayExtras(renat, new Date(2025, 10, 27, 10), 3);
  assert.equal(x.weekly, 1153.85);
  assert.equal(x.weeks.map((w: any) => `${w.piece}/${w.topUp}/${w.finished}`).join(","), "400/753.85/false,0/1153.85/true,400/753.85/true,1600/0/true");
  assert.equal(x.bonuses.length, 1);
  assert.match(fn(stages, "renderInstallerPayExtras"), /Бонус сверх сделки/);
  assert.match(fn(html, "renderInstallerPayHistory"), /renderInstallerPayExtras\(u\)/);
  assert.match(fn(html, "renderInstallerDashboard"), /Бонус сверх сделки/);
});

test("the owner sets the minimum and adds bonuses; nobody else can change them", () => {
  assert.match(fn(html, "openUserPayConfig"), /id="pc-guaranteedMonthly"[\s\S]*месяц × 12 \/ 52/);
  assert.match(fn(html, "saveUserPayConfig"), /pc\.guaranteedMonthly = Math\.max\(0,/);
  assert.match(fn(html, "renderPayroll"), /openPayrollBonus\('\$\{p\.user\.id\}'\)/);
  assert.match(fn(stages, "openPayrollBonus"), /currentUser\(\)\?\.role !== 'owner'\) return alert/);
  assert.match(fn(stages, "payrollRemoveBonus"), /уже выплачен/);
  assert.match(route, /!isOwner && JSON\.stringify\(\(nextPayload as Record<string, any>\)\.payrollBonuses/);
  // A week is Monday to Sunday in Los Angeles.
  assert.match(fn(html, "renderPayroll"), /payrollPeriodBounds/);
  assert.match(stages, /America\/Los_Angeles/);
});
