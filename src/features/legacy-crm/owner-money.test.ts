import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { hidesOwnerMoney, keepOwnerMoney, withoutOwnerMoney } from "@/features/legacy-crm/owner-money";
import { serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";
import { applyWorkspacePatch } from "@/features/legacy-crm/workspace-patch";

// Owner, 2026-12-11 (step 1 of the CRM review): managers must not see company money or other people's pay.
const workspace = () => ({
  orders: [{ id: "o1" }],
  finance: { version: 1, accounts: [{ id: "chase", balance: 628 }], transactions: [{ id: "t1", amount: 5000 }], importedSources: ["x"] },
  opex: [{ id: "rent", amount: 3000 }, { id: "salary-renat", amount: 5000 }],
  payrollPayments: [{ id: "p1", userId: "manager-1", amount: 900 }, { id: "p2", userId: "installer-1", amount: 1200 }],
  payrollBonuses: [{ id: "b1", userId: "installer-1", amount: 300 }, { id: "b2", userId: "manager-1", amount: 100 }],
  users: [
    { id: "owner-1", name: "Owner", payConfig: { base: 1 } },
    { id: "manager-1", name: "Manager", payConfig: { commissionPct: 5 }, commissionPct: 5 },
    { id: "installer-1", name: "Installer", payConfig: { perSqft: 2 }, hourlyRate: 30 },
  ],
});

test("only a manager without the owner role has company money hidden", () => {
  assert.equal(hidesOwnerMoney(["MANAGER"]), true);
  assert.equal(hidesOwnerMoney(["OWNER"]), false);
  assert.equal(hidesOwnerMoney(["OWNER", "MANAGER"]), false);
  assert.equal(hidesOwnerMoney(["INSTALLER"]), false);
});

test("a manager gets the workspace without company money, with their own pay", () => {
  const source = workspace();
  const seen = withoutOwnerMoney(source, ["manager-1"]);
  assert.deepEqual(seen.finance, { version: 1, accounts: [], transactions: [], importedSources: [] });
  assert.deepEqual(seen.opex, []);
  assert.deepEqual(seen.payrollPayments, [{ id: "p1", userId: "manager-1", amount: 900 }]);
  assert.deepEqual(seen.payrollBonuses, [{ id: "b2", userId: "manager-1", amount: 100 }]);
  const cards = Object.fromEntries((seen.users as Array<Record<string, unknown>>).map((card) => [card.id, card]));
  assert.deepEqual(cards["manager-1"].payConfig, { commissionPct: 5 });
  assert.equal(cards["manager-1"].commissionPct, 5);
  // Employee cards pass through here; a colleague's pay numbers go in hideOtherPeoplesPay.
  assert.deepEqual(cards["installer-1"].payConfig, { perSqft: 2 });
  assert.equal(cards["installer-1"].name, "Installer");
  assert.deepEqual(seen.orders, [{ id: "o1" }]);
  // The stored workspace itself is untouched.
  assert.equal(source.finance.accounts.length, 1);
  assert.equal(source.users[2].hourlyRate, 30);
});

test("a manager's save keeps company money and every pay setting as stored", () => {
  const current = workspace();
  const next: Record<string, unknown> = {
    ...withoutOwnerMoney(workspace(), ["manager-1"]),
    orders: [{ id: "o1" }, { id: "o2" }],
  };
  (next.users as Array<Record<string, unknown>>).push({ id: "new-1", name: "New installer", payConfig: { perSqft: 1.5 } });
  (next.users as Array<Record<string, unknown>>)[1].payConfig = { commissionPct: 50 };
  keepOwnerMoney(current, next);
  assert.deepEqual(next.finance, current.finance);
  assert.deepEqual(next.opex, current.opex);
  assert.deepEqual(next.payrollPayments, current.payrollPayments);
  assert.deepEqual(next.payrollBonuses, current.payrollBonuses);
  const cards = Object.fromEntries((next.users as Array<Record<string, unknown>>).map((card) => [card.id, card]));
  assert.deepEqual(cards["manager-1"].payConfig, { commissionPct: 5 }, "a manager cannot raise their own commission");
  assert.deepEqual(cards["installer-1"].payConfig, { perSqft: 2 });
  assert.equal(cards["installer-1"].hourlyRate, 30);
  assert.deepEqual(cards["new-1"].payConfig, { perSqft: 1.5 }, "a new card keeps its defaults");
  assert.deepEqual(next.orders, [{ id: "o1" }, { id: "o2" }], "the manager's own work is saved");
});

test("a manager's patch save is applied to the same view they read and still keeps company money", () => {
  const stored = workspace();
  const view = withoutOwnerMoney(stored, ["manager-1"]);
  const patched = applyWorkspacePatch(view, {
    keys: ["orders", "users", "payrollPayments"],
    arrays: {
      orders: { ids: ["o1", "o2"], upsert: [{ id: "o2" }] },
      users: { ids: ["owner-1", "manager-1", "installer-1"], upsert: [{ id: "manager-1", name: "Manager", payConfig: { commissionPct: 50 } }] },
      payrollPayments: { ids: ["p1"], upsert: [] },
    },
  });
  assert.equal(patched.ok, true, "a patch built from the manager's view fits that view");
  if (!patched.ok) return;
  const next: Record<string, unknown> = { ...view, ...patched.payload };
  keepOwnerMoney(stored, next);
  assert.deepEqual(next.finance, stored.finance);
  assert.deepEqual(next.opex, stored.opex);
  assert.deepEqual(next.payrollPayments, stored.payrollPayments, "other people's pay records survive the save");
  const cards = Object.fromEntries((next.users as Array<Record<string, unknown>>).map((card) => [card.id, card]));
  assert.deepEqual(cards["manager-1"].payConfig, { commissionPct: 5 });
  assert.deepEqual(cards["installer-1"].payConfig, { perSqft: 2 });
  assert.deepEqual(next.orders, [{ id: "o1" }, { id: "o2" }]);
});

test("the state route hides money on read and keeps it on a manager's save", () => {
  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  const view = readFileSync("src/features/legacy-crm/viewer-workspace.ts", "utf8");
  assert.match(route, /payload: await viewerWorkspacePayload\(workspace, auth\.session\)/);
  assert.match(view, /hidesOwnerMoney\(session\.roles\) \? withoutOwnerMoney\(payload, legacyUserIds\)/);
  // The screens of /crm and the field screens take the same view, never the workspace itself.
  for (const file of ["src/features/crm-shell/server.ts", "src/features/field-measure/server.ts", "app/api/v1/crm-ui/owner-home/route.ts"]) {
    const reader = readFileSync(file, "utf8");
    assert.match(reader, /readViewerWorkspace\(auth\.session\)/, file);
    assert.doesNotMatch(reader, /readLegacyState|readWorkspaceShared|legacyWorkspace\./, file);
  }
  assert.match(route, /isPrivileged && hidesOwnerMoney\(auth\.session\.roles\)\) \{\s*keepOwnerMoney\(currentWorkspace\.payload/);
  assert.match(route, /hidesOwnerMoney\(auth\.session\.roles\)\s*\? withoutOwnerMoney\(directoryView, viewerLegacyIds\)/, "a patch save uses the manager's own view");
});

test("on the manager's read a colleague keeps how he is paid, not his pay numbers", () => {
  const source = workspace();
  (source.users as Array<Record<string, unknown>>).push({
    id: "manager-2", name: "Second manager", commissionPct: 7,
    payConfig: { type: "profit", profitTerms: [{ baseSalary: 1234, plan: 31234 }], baseSalary: 1234 },
  });
  const seen = serviceSolutionsForViewer(withoutOwnerMoney(source, ["manager-1"]), false, [], ["manager-1"]);
  const cards = Object.fromEntries((seen.users as Array<Record<string, unknown>>).map((card) => [card.id, card]));
  const other = cards["manager-2"].payConfig as Record<string, unknown>;
  assert.equal(other.type, "profit");
  assert.equal("profitTerms" in other, false);
  assert.equal("baseSalary" in other, false);
  assert.equal("commissionPct" in cards["manager-2"], false);
  assert.deepEqual(cards["manager-1"].payConfig, { commissionPct: 5 });
  assert.deepEqual(seen.opex, []);
});

test("a manager keeps what the company paid for his own projects, so their profit is right", () => {
  // Owner, 2026-12-28: a manager sees the profit of his own projects.
  const source = {
    ...workspace(),
    orders: [{ id: "own", managerId: "manager-1" }, { id: "other", managerId: "manager-2" }],
    finance: {
      version: 1,
      accounts: [{ id: "chase", balance: 628 }],
      importedSources: [],
      transactions: [
        { id: "t1", type: "expense", scope: "business", category: "project_expense", orderId: "own", projectExpenseId: "e1",
          amount: 450, date: "2026-12-20", accountId: "chase", note: "Lift rental", vendor: "Sunbelt" },
        { id: "t2", type: "expense", scope: "business", category: "project_expense", orderId: "other", amount: 900 },
        { id: "t3", type: "expense", scope: "personal", category: "project_expense", orderId: "own", amount: 70 },
        { id: "t4", type: "income", scope: "business", category: "client_payment", orderId: "own", amount: 5000 },
        { id: "t5", type: "expense", scope: "business", category: "payroll", orderId: "own", amount: 1200 },
      ],
    },
  };
  const seen = withoutOwnerMoney(source, ["manager-1"]);
  assert.deepEqual(seen.finance, {
    version: 1, accounts: [], importedSources: [],
    transactions: [{ id: "t1", type: "expense", scope: "business", category: "project_expense", orderId: "own",
      projectExpenseId: "e1", amount: 450, date: "2026-12-20" }],
  });
  // His save still keeps every row of «Учёт» exactly as stored.
  const next = { ...seen } as Record<string, unknown>;
  keepOwnerMoney(source, next);
  assert.deepEqual(next.finance, source.finance);
});
