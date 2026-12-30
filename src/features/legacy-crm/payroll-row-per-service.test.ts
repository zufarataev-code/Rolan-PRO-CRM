import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-25: «распиши по услугам: ставка, часы … если в проекте и в «Зарплате» разные суммы, формула
// неправильная». Each payroll row prints only its own service, with the rate really paid, so that
// quantity × rate × coefficient ÷ crew is the sum credited, and the project card shows the same figure.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}

const STATEMENT = [
  "payrollLaYmd", "payrollLaWeekday", "payrollAddDays", "payrollLaWall", "payrollPeriodBounds", "payrollActiveWeekMark", "payrollWeekPaid",
  "payrollLineKind", "installerStaffCrew", "installerLineContractorOnly", "installerLineCoefficient", "installerLineRate",
  "installerServiceShareLines", "payrollStatementServices", "payrollServiceFormula", "payrollCents", "payrollRateText",
  "payrollServiceRowText", "payrollStatementRows", "payrollWeekStatementHtml",
];
const ACCRUALS = ["projectLineManualInstallerPay", "historyPayrollProject", "historicalProjectInstallerAccruals"];

function world(order: any, lines: any[], extra: Record<string, unknown> = {}) {
  const ctx: any = vm.createContext({
    Intl, db: { payrollWeekMarks: [], settings: {} }, getOrder: () => order, getClient: () => ({ name: "Test client" }),
    currentUser: () => ({ role: "owner" }), academyEsc: (value: unknown) => String(value), fmtMoney: (value: number) => `$${Math.round(Number(value))}`,
    fmtDate: (value: string) => String(value).slice(0, 10), getUser: (id: string) => ({ id, name: `Worker ${id}`, role: "installer" }),
    projectLines: () => lines, installerComplexityFactor: () => 1.2, installerSeniorFactor: () => 1, installerRateForQuickLine: () => 50,
    CLOSED_PROJECT_STATUSES: ["completed", "cancelled"], projectHistoricalEntryLines: () => [{ id: "q" }], projectQuickLines: () => [],
    projectQuickDateValue: (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : ""),
    projectLineQtyText: (line: any) => `${line.qty} ${line.unit}`, installerPayRules: () => ({ minimumPerVisit: 0, travelPerHour: 0 }),
    installerTravel: () => ({ paid: false, hours: 0 }),
    ...extra,
  });
  vm.runInContext([...STATEMENT, ...ACCRUALS, "historyCrewShareHtml"].map((name) => fn(stages, name)).join("\n"), ctx);
  return ctx;
}

const crew3 = ["i1", "i2", "i3"];
const lines = [
  // A typed crew sum for one unit of work with no installer rate in the catalog.
  { key: "electric", name: "Electrical", kind: "quantity", qty: 1, unit: "шт", unitShort: "шт", installerIds: crew3, installerPay: 300, installerPayTyped: true, sources: [{ endDate: "2026-12-16" }] },
  // Units paid at the rate the project uses ($25), while the catalog rate is another ($50).
  { key: "zones", name: "Zone hookup", kind: "quantity", qty: 5, unit: "зон", unitShort: "зон", installerIds: ["i1", "i2"], installerPay: 125, sources: [{ endDate: "2026-12-16" }] },
  // Film at $2.50 with the complexity coefficient 1.2.
  { key: "film", name: "Film", kind: "quick", qty: 120, unit: "sqft", unitShort: "sq ft", installerIds: ["i1", "i2"], installerPay: 120 * 2.5 * 1.2, sources: [{ endDate: "2026-12-17" }] },
];
const order = { id: "p1", number: "P-1", clientId: "c1", quickEntry: true, installerIds: crew3, laborHours: {}, actSignedAt: "2026-12-18T20:00:00Z" };
const user = { id: "i1", payConfig: { type: "per_sqft" } };

test("a history line carries its own service, and its row's product is the sum credited", () => {
  const ctx = world(order, lines);
  const items = ctx.historicalProjectInstallerAccruals(order, user);
  assert.equal(items.length, 3);
  for (const item of items) {
    const s = item.service;
    assert.ok(s, item.label);
    const product = s.qty > 0 ? s.qty * s.rate * s.coef / s.crew * s.senior : s.total / s.crew * s.senior;
    assert.ok(Math.abs(product - item.amount) < 0.005, `${item.label}: ${product} vs ${item.amount}`);
  }
  const week = ctx.payrollPeriodBounds("week", 0, "", "", new Date("2026-12-16T20:00:00Z"));
  const out = ctx.payrollWeekStatementHtml(user, items, week.start, week.end);
  assert.match(out, /Electrical: 1 шт × \$300 ÷ 3 = \$100/);
  assert.match(out, /Zone hookup: 5 зон × \$25 ÷ 2 = \$62\.50/);
  assert.match(out, /Film: 120 sq ft × \$2\.50 × 1\.2 ÷ 2 = \$180/, "the $2.50 rate is not rounded to $3");
  assert.match(out, /\(сумма вписана вручную\)/);
  for (const name of ["Electrical", "Zone hookup", "Film:"]) {
    assert.equal(out.split(name).length - 1, 1, `${name} is printed once, not once for every service of the project`);
  }
  assert.doesNotMatch(out, /× \$50/, "the catalog rate the project did not use is not shown");
});

test("a project counted as a whole shows its services and what it pays on top of them", () => {
  const plain = { ...order, quickEntry: false };
  const sqft = [{ key: "w", name: "Solar film", qty: 100, unit: "sqft", unitShort: "sq ft", installerIds: ["i1", "i2"], sources: [], windows: [] }];
  const ctx = world(plain, sqft, { installerRateForQuickLine: () => 3 });
  const week = ctx.payrollPeriodBounds("week", 0, "", "", new Date("2026-12-16T20:00:00Z"));
  // 100 × $3 ÷ 2 = $150 of service; the item also holds a $50 visit top-up.
  const out = ctx.payrollWeekStatementHtml(user, [{ kind: "per_sqft", orderId: "p1", label: "x", amount: 200, date: "2026-12-16T20:00:00Z" }], week.start, week.end);
  assert.match(out, /Solar film: 100 sq ft × \$3 ÷ 2 = \$150/);
  assert.match(out, /Сверх услуг \(минимум за выезд, дорога, надбавка старшему\): \+\$50/);
  assert.match(out, /<b>\$200<\/b>/);
});

test("the project card shows each person's pay for a service with the same formula as payroll", () => {
  const ctx = world(order, lines);
  const card = ctx.historyCrewShareHtml(order, lines[1]);
  assert.match(card, /data-hist-crew-share/);
  assert.match(card, /каждому \(Worker i1, Worker i2\): Zone hookup: 5 зон × \$25 ÷ 2 = \$62\.50/);
  const items = ctx.historicalProjectInstallerAccruals(order, user);
  const row = ctx.payrollServiceRowText(items.find((item: any) => item.accrualId === "zones").service);
  assert.ok(card.includes(row), "the card and «Зарплата» print the same row");
  assert.equal(ctx.historyCrewShareHtml(order, { ...lines[1], installerIds: [] }), "");
});

test("the history card puts the crew share under both pay fields", () => {
  assert.match(fn(stages, "historyInstallerPayFieldHtml"), /historyCrewShareHtml\(o, payLine\)/);
  assert.match(fn(stages, "historyWindowsInstallerPayFieldHtml"), /historyCrewShareHtml\(o, line\)/);
});
