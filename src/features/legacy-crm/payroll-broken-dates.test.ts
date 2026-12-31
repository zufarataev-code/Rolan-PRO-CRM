import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-20: old projects (#900 Nathan Wannich) showed up in this week's pay because their
// done date was the broken string «T12:00:00.000Z»; test projects read «0.0 sqft» on a paid line.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}

const ctx: Record<string, any> = {
  db: { orders: [] },
  projectLines: (o: { lines?: unknown[] }) => o.lines || [],
  orderActualAreaSqft: (o: { area?: number }) => o.area || 0,
  academyEsc: (v: unknown) => String(v),
};
vm.createContext(ctx);
vm.runInContext(["payrollDateValue", "payrollDoneDate", "payrollUndatedWork", "payrollUndatedWorkHtml", "payrollWorkLabel"].map(n => fn(stages, n)).join("\n"), ctx);

const week = [new Date(2026, 11, 14), new Date(2026, 11, 20, 23, 59, 59)];

test("a broken date is not in every week; the next real date of the work is used", () => {
  const calc = new Function("getUser", "payrollSalaryAccruals", "projectStages", "historicalProjectInstallerAccruals", "orderInstallerPayoutForUser", "orderActualAreaSqft", "db",
    `${fn(stages, "payrollOrderAccrualPaid")}; ${fn(stages, "calcUserPayoutForPeriod")}; return calcUserPayoutForPeriod;`)(
    () => ({ id: "u1", payConfig: { type: "per_sqft" } }), () => [], () => [], () => [], () => 100, () => 40, { orders: [] });
  const orders = [
    { id: "a", number: "#900", installerIds: ["u1"], installationDoneAt: "T12:00:00.000Z", installationAt: "2026-10-02T18:00:00.000Z" },
    { id: "b", number: "#901", installerIds: ["u1"], installationDoneAt: "2026-12-16T20:00:00.000Z" },
    { id: "c", number: "#902", installerIds: ["u1"], installationDoneAt: "T12:00:00.000Z" },
  ];
  assert.deepEqual(calc("u1", week[0], week[1], orders).breakdown.map((b: { orderNumber: string }) => b.orderNumber), ["#901"]);
  assert.deepEqual(calc("u1", new Date(2026, 9, 1), new Date(2026, 9, 31, 23, 59), orders).breakdown.map((b: { orderNumber: string }) => b.orderNumber), ["#900"]);
  assert.equal(ctx.payrollDoneDate("T12:00:00.000Z", "", "2026-11-03T18:00:00.000Z"), "2026-11-03T18:00:00.000Z");
  assert.equal(ctx.payrollDoneDate("", "2026-12-16T20:00:00.000Z"), "", "work not marked done is not accrued from the planned date");
  assert.equal(ctx.payrollDateValue("garbage", "T12:00:00.000Z"), "");
});

test("work marked done with no real date is listed for the owner instead of joining every period", () => {
  const orders = [
    { id: "a", number: "#900", status: "completed", installerIds: ["u1"], installationDoneAt: "T12:00:00.000Z" },
    { id: "b", number: "#901", status: "completed", installerIds: ["u1"], installationDoneAt: "2026-12-16T20:00:00.000Z" },
    { id: "c", number: "#902", status: "cancelled", installerIds: ["u1"], installationDoneAt: "T12:00:00.000Z" },
  ];
  assert.deepEqual(ctx.payrollUndatedWork("u1", orders).map((o: { number: string }) => o.number), ["#900"]);
});

test("a project closed from history without work dates is listed too, a dated one is not", () => {
  const orders = [
    { id: "h1", number: "#910", status: "completed", quickProjectImportedCompleted: true, installationDoneAt: null, actSignedAt: null, lines: [{ installerIds: ["u1"], sources: [{ endDate: "" }] }] },
    { id: "h2", number: "#911", status: "completed", quickProjectImportedCompleted: true, installationDoneAt: null, actSignedAt: null, lines: [{ installerIds: ["u1"], sources: [{ endDate: "2026-12-16" }] }] },
    { id: "h3", number: "#912", status: "completed", quickProjectImportedCompleted: true, installationDoneAt: null, lines: [{ installerIds: ["u2"], sources: [] }] },
  ];
  assert.deepEqual(ctx.payrollUndatedWork("u1", orders).map((o: { number: string }) => o.number), ["#910"]);
});

test("a paid line without measured sq ft names the work, not «0.0 sqft»", () => {
  assert.equal(ctx.payrollWorkLabel({ area: 171.17 }), "171.2 sqft × ставки");
  assert.equal(ctx.payrollWorkLabel({ area: 0, lines: [{ name: "Smart film" }, { name: "Электрика" }] }), "Smart film, Электрика");
  assert.equal(ctx.payrollWorkLabel({ area: 0, lines: [] }), "Работы по проекту");
});

test("the accrual and the historical import use the safe dates", () => {
  const calc = fn(stages, "calcUserPayoutForPeriod");
  assert.doesNotMatch(calc, /const dt = new Date\(dateField\)/);
  assert.match(calc, /doneDate\(o\.installationDoneAt, o\.actSignedAt, o\.installationAt\)/);
  assert.match(fn(stages, "historicalProjectInstallerAccruals"), /\[line\.installationAt, o\.installationDoneAt, o\.installationAt\]\.find\(/);
  const close = fn(html, "closeQuickProjectAsCompletedWith");
  assert.match(close, /const endAt = endDay \? `\$\{endDay\}T12:00:00\.000Z` : null;/);
  assert.match(fn(html, "renderPayroll"), /payrollUndatedWorkHtml\(p\.user\.id\)/);
});
