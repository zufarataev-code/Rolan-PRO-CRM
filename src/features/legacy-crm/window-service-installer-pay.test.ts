import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { composeProductionHtml } from "./production-ui";
import { cleanWindowsInstallerPay, prepareServiceSolutions, serviceSolutionsForViewer } from "./service-solutions";

// Owner, 2026-12-22: a service measured by windows also takes «Монтажникам за услугу, $» on the history
// card. The typed sum is what the crew gets: split equally between the people who did the service, with
// no senior bonus on top, in payroll and in the project's cost.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
// The page the CRM really serves: the module's functions replace the legacy ones of the same name.
const composed = composeProductionHtml(html, stages);

function fn(source: string, name: string) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf("\n}\n", start) + 3);
}

const winA = { id: "w1", areaSqft: 100 };
const winB = { id: "w2", areaSqft: 140 };
const group = { id: "offering:safety", name: "Защитная плёнка", windows: [winA, winB], lines: [] };

function context(extra: Record<string, unknown> = {}) {
  const ctx: Record<string, any> = {
    CLOSED_PROJECT_STATUSES: ["completed"],
    projectServiceGroups: () => [group],
    projectServiceAssignment: () => ({ installerIds: ["senior", "junior"] }),
    projectServiceCrew: () => ["senior", "junior"],
    measureAllWindows: () => [{ win: winA }, { win: winB }],
    windowActualAreaSqft: (win: any) => win.areaSqft,
    installerRateForWindow: () => 3,
    windowInstallerPayout: (win: any) => win.areaSqft * 3,
    orderQuickInstallerPayoutForUser: () => 0,
    orderAdditionalWorkPayoutForUser: () => 0,
    installerSeniorFactor: (user: any) => (user?.installerLevel === "senior" ? 1.1 : 1),
    getUser: (id: string) => ({ id, role: "installer", installerLevel: id === "senior" ? "senior" : "", payConfig: { type: "per_sqft" } }),
    // Since #928 the installer is paid a share of every project line: the windows of one service are one line.
    projectLines: (o: any) => [{ name: "Защитная плёнка", offeringId: "safety", windows: [winA, winB], qty: 240, unit: "sqft", unitShort: "sq ft", installerIds: o.installerIds || [] }],
    projectHistoricalEntryLines: () => [{ id: "q" }],
    projectQuickLines: () => [],
    projectQuickDateValue: (value: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : ""),
    projectLineQtyText: (line: any) => `${line.qty} ${line.unit}`,
    installerPayRules: () => ({ minimumPerVisit: 0, travelPerHour: 0 }),
    installerTravel: () => ({ paid: false, hours: 0 }),
    projectStages: () => [],
    installerComplexityFactor: () => 1,
    installerVisitExtras: () => ({ topUp: 0, travel: { perPerson: 0 } }),
    projectActiveQuickLines: () => [],
    installerRateForQuickLine: () => 0,
    ...extra,
  };
  vm.createContext(ctx);
  vm.runInContext([
    fn(stages, "projectLineManualInstallerPay"),
    fn(stages, "projectWindowsManualInstallerPay"),
    fn(stages, "projectWindowsTypedPayGroups"),
    fn(stages, "historyPayrollProject"),
    fn(stages, "historicalProjectInstallerAccruals"),
    ...["payrollLineKind", "installerStaffCrew", "installerLineContractorOnly", "installerLineCoefficient", "installerLineRate",
      "installerServiceShareLines", "installerServiceShare", "installerTypedServiceShare"].map(name => fn(composed, name)),
    fn(composed, "orderInstallerPayoutForUser"),
    fn(composed, "orderInstallerPayoutBreakdown"),
  ].join("\n"), ctx);
  return ctx;
}

test("the typed sum of a window service is read per service; anything else counts as not typed", () => {
  const ctx = context();
  assert.equal(ctx.projectWindowsManualInstallerPay({ windowsInstallerPayManual: { "offering:safety": 720 } }, "offering:safety"), 720);
  assert.equal(ctx.projectWindowsManualInstallerPay({ windowsInstallerPayManual: { "offering:safety": 0 } }, "offering:safety"), 0);
  assert.equal(ctx.projectWindowsManualInstallerPay({ windowsInstallerPayManual: { "offering:safety": "" } }, "offering:safety"), null);
  assert.equal(ctx.projectWindowsManualInstallerPay({ windowsInstallerPayManual: { other: 5 } }, "offering:safety"), null);
  assert.equal(ctx.projectWindowsManualInstallerPay({}, "offering:safety"), null);
  assert.equal(ctx.projectWindowsTypedPayGroups({ windowsInstallerPayManual: { "offering:safety": 720 } })[0].amount, 720);
});

test("payroll of a history project splits a typed sum equally, without the senior bonus", () => {
  const ctx = context({
    projectLines: () => [
      { key: "offering:safety", name: "Защитная плёнка", kind: "windows", qty: 240, unit: "sq ft", installerIds: ["senior", "junior"], installerPay: 720, installerPayTyped: true, sources: [], installationAt: "2026-12-18T12:00:00.000Z" },
      { key: "line:s", name: "Silicone", kind: "quick", qty: 100, unit: "sq ft", installerIds: ["senior", "junior"], installerPay: 200, sources: [], installationAt: "2026-12-18T12:00:00.000Z" },
    ],
  });
  const o = { id: "o", number: "R-1", quickEntry: true, status: "measurement_done" };
  const pay = (id: string) => ctx.historicalProjectInstallerAccruals(o, ctx.getUser(id), new Date("2026-12-21T04:00:00Z")).map((item: any) => [item.label, Math.round(item.amount * 100) / 100]);
  assert.deepEqual(pay("senior"), [["Защитная плёнка · 240 sq ft", 360], ["Silicone · 100 sq ft", 110]]);
  assert.deepEqual(pay("junior"), [["Защитная плёнка · 240 sq ft", 360], ["Silicone · 100 sq ft", 100]]);
});

test("the project's installer cost takes the typed sum in place of the windows' rate", () => {
  const typed = { installerIds: ["senior", "junior"], windowsInstallerPayManual: { "offering:safety": 720 } };
  const ctx = context();
  assert.equal(ctx.orderInstallerPayoutForUser(typed, "senior"), 360);
  assert.equal(ctx.orderInstallerPayoutForUser(typed, "junior"), 360);
  const byRate = { installerIds: ["senior", "junior"] };
  assert.equal(Math.round(ctx.orderInstallerPayoutForUser(byRate, "junior") * 100) / 100, 360, "without a typed sum the windows pay by the rate");
});

test("the composed page pays the typed sum on a project that is not a history project, also with complexity", () => {
  // Codex review on #910: the module replaces the legacy payout functions, so the typed sum must live there.
  assert.match(fn(composed, "orderInstallerPayoutForUser"), /installerTypedServiceShare\(o, userId\)/);
  assert.match(fn(composed, "installerServiceShareLines"), /projectWindowsTypedPayGroups/);
  assert.match(fn(composed, "orderInstallerPayoutBreakdown"), /projectWindowsTypedPayGroups/);
  const ctx = context({ installerComplexityFactor: () => 1.2, projectHistoricalEntryLines: () => [] });
  const typed = { installerIds: ["senior", "junior"], complexity: "ladder", windowsInstallerPayManual: { "offering:safety": 500 } };
  assert.equal(ctx.orderInstallerPayoutForUser(typed, "senior"), 250, "split equally, no senior bonus, no factor on the typed sum");
  assert.equal(ctx.orderInstallerPayoutForUser(typed, "junior"), 250);
  assert.equal(ctx.orderInstallerPayoutBreakdown(typed).total, 500);
  const byRate = { installerIds: ["senior", "junior"], complexity: "ladder" };
  assert.equal(Math.round(ctx.orderInstallerPayoutForUser(byRate, "junior") * 100) / 100, 432, "by the rate: 240 sq ft × 3 × 1.2 / 2");
  assert.equal(ctx.orderInstallerPayoutBreakdown({ windowsInstallerPayManual: { "offering:safety": 500 } }).total, 500, "no crew yet: the typed sum is the reference");
});

test("the project lines and the history card carry the field for a window service", () => {
  assert.match(fn(html, "projectLines"), /installerPay: windowsTypedPay != null \? windowsTypedPay : sum\(win => windowInstallerPayout\(win\) \* \(typeof installerWindowPayFactor/);
  assert.match(fn(html, "projectLines"), /installerPayTyped: windowsTypedPay != null/);
  assert.match(fn(html, "projectLines"), /installerPayTyped: manualInstallerPay != null/);
  assert.match(fn(stages, "renderHistoryEntryCard"), /owner && typeof historyWindowsInstallerPayFieldHtml === 'function' \? historyWindowsInstallerPayFieldHtml\(o, row, dis\) : ''/);
  assert.match(fn(stages, "historyWindowsInstallerPayFieldHtml"), /Монтажникам за услугу, \$/);
  assert.match(fn(stages, "historySetWindowsInstallerPay"), /currentUser\(\)\?\.role !== 'owner'/);
});

test("the history card saves the typed sum per service, and an empty field goes back to the rate", () => {
  const order: any = { id: "o" };
  const ctx = context({
    getOrder: () => order,
    historyCardEditable: () => true,
    currentUser: () => ({ role: "owner" }),
    fmtMoney: (value: number) => `$${value}`,
    projectEstimateMarkChanged: () => {},
    save: () => {},
    historyRefresh: () => {},
  });
  vm.runInContext(fn(stages, "historySetWindowsInstallerPay"), ctx);
  ctx.historySetWindowsInstallerPay("o", "offering:safety", "719.996");
  const saved = () => JSON.stringify(order.windowsInstallerPayManual);
  assert.equal(saved(), JSON.stringify({ "offering:safety": 720 }));
  ctx.historySetWindowsInstallerPay("o", "line:x", "100");
  assert.equal(saved(), JSON.stringify({ "offering:safety": 720 }), "only a service measured by windows");
  ctx.historySetWindowsInstallerPay("o", "offering:safety", "");
  assert.equal(order.windowsInstallerPayManual, undefined);
  ctx.currentUser = () => ({ role: "manager" });
  ctx.historySetWindowsInstallerPay("o", "offering:safety", "500");
  assert.equal(order.windowsInstallerPayManual, undefined, "a manager cannot type it");
});

test("only the owner sets it on the server; an installer sees it for his own service only", () => {
  const current: any = {
    settings: { catalog: [], serviceOfferings: [] },
    users: [{ id: "installer", role: "installer" }],
    orders: [{ id: "o", serviceType: "safety_film", installerIds: ["installer"], windowsInstallerPayManual: { "offering:safety": 720 } }],
  };
  const managerView: any = serviceSolutionsForViewer(current, false);
  assert.equal(managerView.orders[0].windowsInstallerPayManual, undefined, "a manager does not see it");
  managerView.orders[0].windowsInstallerPayManual = { "offering:safety": 5 };
  assert.equal(prepareServiceSolutions(current, managerView, false), null);
  assert.deepEqual(managerView.orders[0].windowsInstallerPayManual, { "offering:safety": 720 }, "a manager's value is replaced by the saved one");

  const installerView: any = serviceSolutionsForViewer(current, false, ["installer"]);
  assert.deepEqual(installerView.orders[0].windowsInstallerPayManual, { "offering:safety": 720 });
  const otherView: any = serviceSolutionsForViewer(current, false, ["someone-else"]);
  assert.equal(otherView.orders[0].windowsInstallerPayManual, undefined);

  const ownerNext: any = structuredClone(current);
  ownerNext.orders[0].windowsInstallerPayManual = { "offering:safety": 500, "line:x": 3, "direction:smart_film": -1 };
  assert.equal(prepareServiceSolutions(current, ownerNext, true), null);
  assert.deepEqual(ownerNext.orders[0].windowsInstallerPayManual, { "offering:safety": 500 }, "only valid sums for window services are kept");
  assert.deepEqual(cleanWindowsInstallerPay({ "direction:solar_film": 12.345, junk: 1 }), { "direction:solar_film": 12.35 });
});
