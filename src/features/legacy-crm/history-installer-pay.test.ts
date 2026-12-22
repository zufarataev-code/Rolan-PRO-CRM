import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { prepareServiceSolutions, serviceSolutionsForViewer } from "./service-solutions";

// Owner, 2026-12-20/21: «если я пишу услуги, за что платим, то они должны отображаться» — every paid
// service of a project entered on the history card goes to payroll on its own date, with its quantity,
// also before the project is closed; the owner may type what the crew gets for one service.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}

function context(lines: any[]) {
  const ctx: Record<string, any> = {
    CLOSED_PROJECT_STATUSES: ["completed", "cancelled"],
    projectHistoricalEntryLines: () => [{ id: "q" }],
    projectQuickLines: () => [],
    projectLines: () => lines,
    projectQuickDateValue: (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : ""),
    projectLineQtyText: (line: any) => `${line.qty} ${line.unit}`,
    installerSeniorFactor: () => 1,
    installerPayRules: () => ({ minimumPerVisit: 0, travelPerHour: 0 }),
    installerTravel: () => ({ paid: false, hours: 0 }),
  };
  vm.createContext(ctx);
  vm.runInContext(["projectLineManualInstallerPay", "historyPayrollProject", "historicalProjectInstallerAccruals"].map(n => fn(stages, n)).join("\n"), ctx);
  return ctx;
}

const user = { id: "u1", payConfig: { type: "per_sqft" } };
const lines = [
  { key: "zones", name: "Подключение зоны", qty: 5, unit: "зон", installerIds: ["u1", "u2"], installerPay: 250, sources: [{ endDate: "2026-12-16" }] },
  { key: "film", name: "Smart 95", qty: 160, unit: "sq ft", installerIds: ["u1", "u2"], installerPay: 860, sources: [{ endDate: "2026-12-16" }] },
  { key: "silicone", name: "Silicone", qty: 160, unit: "sq ft", installerIds: ["u1", "u2"], installerPay: 400, sources: [{ endDate: "2027-01-05" }] },
];

test("an open history project pays each done service on its own date, planned work waits", () => {
  const ctx = context(lines);
  const open = { id: "aviv", number: "R-1", status: "measurement_done", quickEntry: true };
  const payroll = ctx.historicalProjectInstallerAccruals(open, user, new Date("2026-12-21T04:00:00Z"));
  assert.deepEqual(payroll.map((item: any) => [item.label, item.amount]), [["Подключение зоны · 5 зон", 125], ["Smart 95 · 160 sq ft", 430]]);
  const planned = ctx.historicalProjectInstallerAccruals(open, user);
  assert.equal(planned.reduce((sum: number, item: any) => sum + item.amount, 0), 755, "the project's own figures keep the planned work");
  assert.equal(ctx.historicalProjectInstallerAccruals({ ...open, quickEntry: false }, user, new Date()).length, 0, "an ordinary project keeps its usual pay");
  const closed = ctx.historicalProjectInstallerAccruals({ ...open, quickProjectImportedCompleted: true }, user, new Date("2026-12-21T04:00:00Z"));
  assert.equal(closed.length, 3, "a closed import pays all its dated services as before");
});

test("the typed crew pay replaces quantity × rate", () => {
  const ctx = context([]);
  assert.equal(ctx.projectLineManualInstallerPay({ installerPayManual: 300 }), 300);
  assert.equal(ctx.projectLineManualInstallerPay({ installerPayManual: 0 }), 0);
  assert.equal(ctx.projectLineManualInstallerPay({ installerPayManual: "" }), null);
  assert.equal(ctx.projectLineManualInstallerPay({}), null);
  assert.match(fn(stages, "installerWorkLinePay"), /projectLineManualInstallerPay\(line\) : null;\n  if \(manual != null\) return manual;/);
  assert.match(fn(html, "projectLines"), /if \(manualInstallerPay != null\) installerPay = manualInstallerPay;/);
  assert.match(fn(stages, "calcUserPayoutForPeriod"), /historicalProjectInstallerAccruals\(o, u, new Date\(\)\)/);
  assert.match(fn(stages, "renderHistoryEntryCard"), /historyInstallerPayFieldHtml\(o, row, dis\) : ''\}/);
  assert.match(fn(stages, "historySetLineInstallerPay"), /currentUser\(\)\?\.role !== 'owner'/);
});

test("only the owner sets the crew pay of a service", () => {
  const current: any = {
    settings: { catalog: [], serviceOfferings: [{ id: "zone", name: "Подключение зоны", direction: "smart", unit: "zone", pricePerSqft: 50, installerRatePerSqft: 50 }] },
    users: [{ id: "installer", role: "installer" }],
    orders: [{ id: "o", serviceType: "smart_film", extraServices: [{ id: "l", type: "offering", serviceType: "smart_film", offeringId: "zone", qty: 5, unitPrice: 50, price: 250, offeringInstallerRate: 50, installerPayManual: 250 }] }],
  };
  const managerView: any = serviceSolutionsForViewer(current, false);
  assert.equal(managerView.orders[0].extraServices[0].installerPayManual, undefined, "a manager does not see it");
  managerView.orders[0].extraServices[0].installerPayManual = 999;
  assert.equal(prepareServiceSolutions(current, managerView, false), null);
  assert.equal(managerView.orders[0].extraServices[0].installerPayManual, 250, "a manager's value is replaced by the saved one");
  const ownerNext: any = structuredClone(current);
  ownerNext.orders[0].extraServices[0].installerPayManual = 300;
  assert.equal(prepareServiceSolutions(current, ownerNext, true), null);
  assert.equal(ownerNext.orders[0].extraServices[0].installerPayManual, 300);
});
