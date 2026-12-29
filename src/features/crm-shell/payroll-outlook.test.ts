import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmOverview } from "./types";

const source = composeEngineSource();
const script = new vm.Script(source);
const demo = runCrmEngine<{ users: Array<Record<string, unknown>>; orders: Array<Record<string, unknown>>; settings: Record<string, unknown> }>(
  null,
  { legacyUserIds: [], role: "owner" },
  { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`),
);
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const, timeZone: "America/Los_Angeles" };

function dayAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000).toISOString();
}

function workspace(includeOwner: boolean) {
  const data = structuredClone(demo);
  const ownerUser = data.users.find((user) => user.role === "owner")!;
  const installer = data.users.find((user) => user.role === "installer")!;
  ownerUser.payConfig = { type: "salary", monthlySalary: 9000 };
  installer.payConfig = { type: "fixed_per_job", fixedPerJob: 200 };
  data.orders = [
    {
      id: "recent-team",
      number: "QA-PAY-1",
      status: "completed",
      installerIds: [installer.id],
      installationDoneAt: dayAgo(2),
      installationAt: dayAgo(2),
      actSignedAt: dayAgo(2),
      paidAt: dayAgo(2),
      createdAt: dayAgo(2),
      price: 1000,
    },
    {
      id: "old-team",
      number: "QA-PAY-2",
      status: "completed",
      installerIds: [installer.id],
      installationDoneAt: dayAgo(40),
      installationAt: dayAgo(40),
      actSignedAt: dayAgo(40),
      paidAt: dayAgo(40),
      createdAt: dayAgo(40),
      price: 1000,
    },
  ];
  data.settings = {
    ...data.settings,
    businessRules: { automations: { ownerPayrollInOutlook: includeOwner } },
  };
  return data;
}

test("the 14-day outlook leaves the owner out and keeps old team debt on its own line", () => {
  const overview = runCrmEngine<CrmOverview>(workspace(false), owner, { model: "overview" }, script);
  const outlook = overview.payrollOutlook;
  assert.ok(outlook, "owner home gets the payroll outlook");
  assert.equal(outlook.includeOwner, false);
  assert.ok(outlook.ownerAccruals > 0, "the owner has unpaid accruals");
  assert.ok(outlook.teamOverdue > 0, "team pay older than 14 days is kept");
  assert.ok(outlook.due14 > 0, "recent team pay is due within 14 days");
  assert.equal(outlook.due14, outlook.teamDue14);
  assert.ok(outlook.due14 < outlook.teamDue14 + outlook.teamOverdue + outlook.ownerAccruals, "the outlook is not the whole unpaid balance");
  assert.ok(!outlook.ownerIds.includes(String(demo.users.find((user) => user.role === "installer")?.id)));
});

test("turning the setting on puts the owner's due pay into the 14-day outlook", () => {
  const off = runCrmEngine<CrmOverview>(workspace(false), owner, { model: "overview" }, script).payrollOutlook!;
  const on = runCrmEngine<CrmOverview>(workspace(true), owner, { model: "overview" }, script).payrollOutlook!;
  assert.equal(on.includeOwner, true);
  assert.ok(on.due14 > off.due14, "owner pay due in 14 days is added only when the setting is on");
  assert.equal(on.ownerAccruals, off.ownerAccruals);
});

test("a manager does not receive the payroll outlook", () => {
  const overview = runCrmEngine<CrmOverview>(workspace(false), { legacyUserIds: ["u_m1"], role: "manager" }, { model: "overview" }, script);
  assert.equal(overview.payrollOutlook, null);
  assert.equal(overview.payrollDue, null);
});
