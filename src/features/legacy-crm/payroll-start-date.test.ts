import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const protection = readFileSync("src/features/legacy-crm/manager-pay-protection.ts", "utf8");

function load(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = stages.indexOf("\nfunction ", start + 1);
  return stages.slice(start, next < 0 ? stages.length : next);
}

const names = [
  "payrollLaYmd", "payrollLaWeekday", "payrollAddDays", "payrollLaWall", "payrollPeriodBounds",
  "payrollActiveWeekMark", "payrollWeekMarksBetween", "payrollWeekPaid", "payrollCarryRealTime", "payrollCarryStart",
  "payrollUserStartYmd", "payrollUserStart", "payrollClosedBeforeStart", "payrollCarryRaw",
  "payrollCarryParts", "payrollCarryBefore", "payrollSetStartDate", "payrollClearStartDate",
  "payrollLaterWeekMark", "payrollCarryNoteHtml", "payrollStartControlHtml",
];

// One installer; jobs, marks and payments are generic test numbers.
function sandbox(jobs: { at: string; amount: number }[], marks: { weekStart: string; amount: number }[] = [], payConfig: Record<string, unknown> = {}) {
  const saved: number[] = [];
  const context = vm.createContext({
    db: {
      orders: [{ createdAt: "2026-08-01T18:00:00Z" }],
      users: [{ id: "u", name: "Installer", role: "installer", payConfig: { type: "per_sqft", ...payConfig } }],
      payrollWeekMarks: marks.map(mark => ({ userId: "u", ...mark })),
      payrollPayments: [],
    },
    state: { currentUserId: "owner" },
    getUser: (id: string) => (context as any).db.users.find((user: any) => user.id === id),
    currentUser: () => ({ id: "owner", role: "owner" }),
    calcUserPayoutForPeriod: (_: string, from: Date, to: Date) => ({
      total: jobs.filter(job => new Date(job.at) >= from && new Date(job.at) <= to).reduce((sum, job) => sum + job.amount, 0),
    }),
    payrollPaidForPeriod: () => 0,
    fmtDate: (iso: string) => iso.slice(0, 10),
    fmtMoney: (value: number) => `$${value}`,
    confirm: () => true,
    alert: (text: string) => { throw new Error(text); },
    save: () => saved.push(1),
    render: () => {},
    // The CRM's own helpers; there is no global esc() in the CRM page.
    academyEsc: (value: unknown) => String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;"),
    jsQuote: (value: unknown) => String(value ?? "").replace(/\\/g, "\\\\").replace(/'/g, "\\'"),
  });
  vm.runInContext(names.map(load).join("\n"), context);
  return { context: context as any, saved };
}

const week = (ctx: any, day: string) => ctx.payrollPeriodBounds("week", 0, "", "", new Date(day));

test("without a start day the old debt stays in «с прошлых недель»", () => {
  const { context } = sandbox([{ at: "2026-10-10T20:00:00Z", amount: 500 }, { at: "2026-12-16T20:00:00Z", amount: 300 }]);
  assert.equal(context.payrollCarryBefore("u", week(context, "2026-12-23T20:00:00Z").start), 300 + 500);
});

test("a start day closes what was owed before it, and the weeks from it stay as they were", () => {
  const { context } = sandbox(
    [{ at: "2026-10-10T20:00:00Z", amount: 500 }, { at: "2026-12-16T20:00:00Z", amount: 300 }, { at: "2026-12-23T20:00:00Z", amount: 200 }],
    [],
    { payrollStartsOn: "2026-12-14" },
  );
  const first = week(context, "2026-12-16T20:00:00Z");
  assert.equal(context.payrollCarryBefore("u", first.start), 0);
  assert.equal(context.payrollClosedBeforeStart("u"), 500);
  // The week after it still carries the unpaid week of 14 Dec, and nothing older.
  assert.equal(context.payrollCarryBefore("u", week(context, "2026-12-23T20:00:00Z").start), 300);
});

test("week marks before the start day do not turn into an overpayment", () => {
  const { context } = sandbox(
    [{ at: "2026-12-02T20:00:00Z", amount: 400 }, { at: "2026-12-16T20:00:00Z", amount: 300 }],
    [{ weekStart: "2026-11-30", amount: 400 }],
    { payrollStartsOn: "2026-12-14" },
  );
  assert.equal(context.payrollCarryBefore("u", week(context, "2026-12-23T20:00:00Z").start), 300);
});

test("setting and clearing the day writes no payment, keeps an audit line and brings the debt back", () => {
  const { context, saved } = sandbox([{ at: "2026-10-10T20:00:00Z", amount: 500 }]);
  const start = week(context, "2026-12-16T20:00:00Z").start;
  context.payrollSetStartDate("u", "2026-12-14");
  assert.equal(context.db.users[0].payConfig.payrollStartsOn, "2026-12-14");
  assert.equal(context.payrollCarryBefore("u", start), 0);
  assert.equal(context.db.payrollPayments.length, 0);
  assert.equal(context.db.payrollWeekMarks.length, 0);
  assert.equal(context.db.payrollAudit[0].action, "pay_start_set");
  assert.equal(context.db.payrollAudit[0].closedAmount, 500);
  context.payrollClearStartDate("u");
  assert.equal(context.db.users[0].payConfig.payrollStartsOn, undefined);
  assert.equal(context.db.users[0].payConfig.type, "per_sqft");
  assert.equal(context.payrollCarryBefore("u", start), 500);
  assert.equal(context.db.payrollAudit[1].action, "pay_start_cleared");
  assert.equal(saved.length, 2);
});

test("only the owner sets the day, and a manager's save cannot change it", () => {
  assert.match(load("payrollSetStartDate"), /role !== 'owner'/);
  assert.match(load("payrollClearStartDate"), /role !== 'owner'/);
  assert.match(protection, /"payrollStartsOn", "payrollStatementStartsOn"\] as const/);
});

test("the owner's line under a person's pay draws in both states with the CRM's own helpers", () => {
  const { context } = sandbox([{ at: "2026-10-10T20:00:00Z", amount: 500 }, { at: "2026-12-16T20:00:00Z", amount: 300 }]);
  const start = week(context, "2026-12-23T20:00:00Z").start;
  const open = context.payrollCarryNoteHtml("u", start, "2026-12-21");
  assert.match(open, /Считать зарплату с этой даты/);
  assert.match(open, /value="2026-12-21"/);
  context.payrollSetStartDate("u", "2026-12-14");
  const closed = context.payrollCarryNoteHtml("u", start, "2026-12-21");
  assert.match(closed, /Вернуть старый долг/);
  assert.match(closed, /\$500/);
  for (const name of ["payrollCarryNoteHtml", "payrollStartControlHtml"]) {
    assert.doesNotMatch(load(name), /(^|[^A-Za-z])esc\(/, `${name} must not call a bare esc()`);
  }
});
