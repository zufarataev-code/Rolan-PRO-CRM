import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");

function fn(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  const end = stages.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return stages.slice(start, end + 3);
}

function world(orders: Array<Record<string, unknown>>) {
  const db = { orders, users: [], payrollPayments: [], payrollBonuses: [] as Array<Record<string, unknown>> };
  const ctx: Record<string, unknown> = {
    db,
    getUser: () => ({ id: "i", name: "Installer", role: "installer", payConfig: { type: "fixed_per_job", fixedPerJob: 400 } }),
    getOrder: (id: string) => orders.find((order) => order.id === id),
    projectStages: () => [],
    projectStageUnstagedOrder: (order: unknown) => order,
    orderRevenue: () => 0,
    orderInstallerPayoutForUser: () => 400,
    orderActualAreaSqft: () => 10,
    financeDate: (value: string) => new Date(value),
    fmtMoney: (value: number) => `$${value}`,
    fmtDate: (value: string) => String(value).slice(0, 10),
    uid: () => "1",
    state: { currentUserId: "owner" },
    save: () => {},
    render: () => {},
    confirm: () => true,
    alert: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(["payrollHoldReason", "payrollWithoutHeld", "payrollAddExtras", "calcUserPayoutForPeriod"].map(fn).join("\n"), ctx);
  return ctx as { calcUserPayoutForPeriod: (...args: unknown[]) => { total: number; breakdown: Array<Record<string, unknown>> } };
}

test("piece pay is left out until the act is signed, then it is payable", () => {
  const open = world([{ id: "a", installerIds: ["i"], installationDoneAt: "2026-11-04T12:00:00" }]);
  const span = [new Date("2026-11-01"), new Date("2026-11-30")] as const;
  const held = open.calcUserPayoutForPeriod("i", span[0], span[1], [{ id: "a", installerIds: ["i"], installationDoneAt: "2026-11-04T12:00:00" }]);
  assert.equal(held.total, 0);
  assert.equal(held.breakdown[0]?.holdReason, "акт не подписан");

  const done = world([{ id: "a", installerIds: ["i"], installationDoneAt: "2026-11-04T12:00:00", actSignedAt: "2026-11-04T18:00:00", status: "completed", paidAt: "2026-11-04T19:00:00" }]);
  const paid = done.calcUserPayoutForPeriod("i", span[0], span[1], [{ id: "a", installerIds: ["i"], installationDoneAt: "2026-11-04T12:00:00", actSignedAt: "2026-11-04T18:00:00", status: "completed", paidAt: "2026-11-04T19:00:00" }]);
  assert.equal(paid.total, 400);
  assert.equal(paid.breakdown[0]?.held, undefined);
});
