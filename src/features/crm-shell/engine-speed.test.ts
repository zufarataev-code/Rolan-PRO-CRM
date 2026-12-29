import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine, type EngineRequest } from "./engine";

// Owner, 2026-12-28: «СРМ очень долго грузиться». One answer works out a project's lines, revenue, pay and cost
// once (crmShellRememberAnswers). Every figure must be the one the CRM gets without it.
const source = composeEngineSource();
const script = new vm.Script(source);
const plain = new vm.Script(`${source}\ncrmShellRememberAnswers = function () {};`);
const demo = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

type Row = Record<string, unknown> & { id: string };

/** The demo projects in several states: finished, with an excluded direction, a quick line, an owner's smart purchase. */
function workspace() {
  const base = demo as { orders: Row[]; users: Row[]; settings: { catalog: Row[] } };
  const installers = base.users.filter((user) => user.role === "installer").map((user) => user.id);
  const statuses = ["new", "measurement_done", "proposal_sent", "installation_scheduled", "installation_done", "payment_received"];
  const orders = Array.from({ length: 24 }, (_, index) => {
    const order = structuredClone(base.orders[index % base.orders.length]);
    order.id = `s${index}`;
    order.number = `R-${index}`;
    order.status = statuses[index % statuses.length];
    order.installerIds = installers.slice(0, 1 + (index % 2));
    if (index % 4 === 0) order.installationDoneAt = new Date(Date.now() - index * 864e5).toISOString();
    if (index % 4 === 1) order.payments = [{ id: `p${index}`, amount: 100 + index, date: new Date(Date.now() - index * 864e5).toISOString(), method: "zelle" }];
    if (index % 5 === 2) order.excludedProjectDirections = ["sun_protection"];
    if (index % 5 === 3) order.extraServices = [{ id: `q${index}`, quickProjectLine: true, unit: "sqft", qty: 20 + index, price: 900, catalogId: base.settings.catalog[0]?.id, label: "Быстрая строка" }];
    if (index % 6 === 5) order.smartFilmPurchase = { amount: 500 };
    return order;
  });
  return { ...demo, orders };
}

test("the figures are the same whether or not an answer remembers what it already worked out", () => {
  const payload = workspace();
  const year = new Date().getFullYear();
  const requests: EngineRequest[] = [
    { model: "projects" }, { model: "clients" }, { model: "tasks" }, { model: "leadLinks" }, { model: "materials" },
    { model: "project", projectId: "s3" }, { model: "project", projectId: "s4" }, { model: "margin", projectId: "s5" },
    ...(["week", "year", "all"] as const).flatMap((period) => [
      { model: "overview" as const, period }, { model: "money" as const, period }, { model: "analytics" as const, period },
    ]),
    { model: "ownerDynamics", from: `${year}-01-01`, to: `${year}-12-31` },
    { model: "myPay", from: `${year}-01-01`, to: `${year}-12-31` },
  ];
  // The clock parts of an answer (a minute, «N дней») are not the subject: both runs are made side by side.
  for (const viewer of [{ legacyUserIds: ["u_o1"], role: "owner" as const }, { legacyUserIds: ["u_m1"], role: "manager" as const }]) {
    for (const request of requests) {
      const name = `${viewer.role} ${JSON.stringify(request)}`;
      const fast = runCrmEngine<Record<string, unknown>>(payload, viewer, request, script);
      assert.deepEqual(fast, runCrmEngine(payload, viewer, request, plain), name);
    }
  }
  const board = runCrmEngine<{ columns: { count: number }[] }>(payload, { legacyUserIds: ["u_o1"], role: "owner" }, { model: "projects" }, script);
  assert.ok(board.columns.reduce((sum, column) => sum + column.count, 0) >= 20, "the comparison is made on real projects");
});

test("a slow server does not turn a long answer into an empty screen", () => {
  const hook = readFileSync("src/features/crm-shell/use-crm-data.ts", "utf8");
  assert.match(hook, /response\.status >= 500\)\) \{\s*await new Promise/, "one more try before the error");
  assert.match(hook, /keep \? current\.data : null/, "a failed refresh leaves the screen as it was");
});
