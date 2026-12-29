import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { projectScopedWorkspace } from "./project-scope";

// Owner, 2026-12-18: «СРМ тормозит», «Делай все» — a project opened by its link is shown
// first from a small answer holding only that project, while the whole workspace loads.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stateRoute = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
const fn = (name: string) => {
  const start = html.search(new RegExp(`(async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

const workspace = () => ({
  users: [{ id: "u_z1", role: "owner" }, { id: "u_i1", role: "installer" }],
  settings: { company: "RolanPRO", catalog: [{ id: "film-1" }] },
  clients: [{ id: "c1", name: "Anna" }, { id: "c2", name: "Boris" }],
  orders: [
    { id: "o1", clientId: "c1", notes: "x".repeat(500) },
    { id: "o2", clientId: "c2", notes: "y".repeat(500) },
  ],
  archivedOrders: [{ id: "o9", clientId: "c2" }],
  tasks: [{ id: "t1", orderId: "o1" }, { id: "t2", orderId: "o2" }, { id: "t3", projectId: "o1" }],
  payments: [{ id: "p1", clientId: "c1" }, { id: "p2", clientId: "c2" }],
  vendors: [{ id: "v1", name: "Film China" }],
});

test("a project link gets only that project, its client and its records", () => {
  const scoped = projectScopedWorkspace(workspace(), "o1");
  assert.ok(scoped);
  assert.deepEqual((scoped.orders as { id: string }[]).map((row) => row.id), ["o1"]);
  assert.deepEqual(scoped.archivedOrders, []);
  assert.deepEqual((scoped.clients as { id: string }[]).map((row) => row.id), ["c1"]);
  assert.deepEqual((scoped.tasks as { id: string }[]).map((row) => row.id), ["t1", "t3"]);
  assert.deepEqual((scoped.payments as { id: string }[]).map((row) => row.id), ["p1"]);
  assert.deepEqual(scoped.users, workspace().users, "the team stays whole, so the card can be chosen");
  assert.deepEqual(scoped.settings, workspace().settings);
  assert.deepEqual(scoped.vendors, workspace().vendors);
  assert.ok(JSON.stringify(scoped).length < JSON.stringify(workspace()).length * 0.7);
});

test("an archived project is found too; an unknown one is refused", () => {
  const scoped = projectScopedWorkspace(workspace(), "o9");
  assert.deepEqual((scoped?.archivedOrders as { id: string }[]).map((row) => row.id), ["o9"]);
  assert.deepEqual(scoped?.orders, []);
  assert.deepEqual((scoped?.clients as { id: string }[]).map((row) => row.id), ["c2"]);
  assert.equal(projectScopedWorkspace(workspace(), "nope"), null);
  assert.equal(projectScopedWorkspace(workspace(), ""), null);
  assert.equal(projectScopedWorkspace(null, "o1"), null);
});

test("the server cuts the viewer's own workspace and never caches the answer", () => {
  assert.match(stateRoute, /const scopedProjectId = request\.nextUrl\.searchParams\.get\("order"\);/);
  assert.match(stateRoute, /projectScopedWorkspace\(stubWorkspaceThumbs\(data\.payload, thumbIndex\(workspace\.payload, workspace\.revision\)\), scopedProjectId\)/,
    "the cut starts from the viewer's own view, photos as previews");
  assert.match(stateRoute, /apiError\(404, "project_not_found"/);
  assert.match(stateRoute, /response\.headers\.set\("Cache-Control", "no-store"\);/);
  assert.ok(stateRoute.indexOf("scopedProjectId") < stateRoute.indexOf("return jsonWithEtag("), "before the whole-workspace answer");
});

test("the browser shows the project first, locked, and never keeps or saves it", () => {
  const boot = fn("cloudBoot");
  assert.match(boot, /const deviceCopyShown = cloudShowDeviceView\(\);/);
  assert.match(boot, /const meRequest = fetch\('\/api\/v1\/auth\/me', \{ cache: 'no-store' \}\);\n\s*if \(!deviceCopyShown && typeof cloudShowScopedProject === 'function'\) cloudShowScopedProject\(meRequest\);/);
  assert.ok(boot.indexOf("cloudShowScopedProject(meRequest)") < boot.indexOf("Promise.all"), "asked before the whole workspace is awaited");
  const show = fn("cloudShowScopedProject");
  assert.match(show, /fetch\('\/api\/v1\/legacy-crm\/state\?order=' \+ encodeURIComponent\(projectId\), \{ cache: 'no-store' \}\)/);
  assert.match(show, /if \(cloudReady \|\| db \|\|/, "never over the whole workspace or the device copy");
  assert.match(show, /root\.inert = true;\n\s*root\.dataset\.deviceCopy = '1';/, "locked like the device copy");
  assert.match(fn("cacheCrmWorkspace"), /if \(db\?\.__scoped\) return false;/);
});

test("the project link and the card are read like the full open does", () => {
  const store: Record<string, string> = { rolanpro_cloud_card: "u_i1" };
  const sandbox: Record<string, unknown> = {
    window: {},
    location: { hash: "#/order/o%201/edit" },
    localStorage: { getItem: (key: string) => store[key] ?? null },
    teamLegacyRoleFromServer: (roles: string[]) => (roles?.length === 1 && roles[0] === "INSTALLER" ? "installer" : null),
  };
  vm.runInNewContext(`${fn("cloudScopedProjectId")}${fn("cloudFieldCard")}${fn("cloudScopedCard")}this.api = { cloudScopedProjectId, cloudScopedCard };`, sandbox);
  const api = sandbox.api as { cloudScopedProjectId(): string; cloudScopedCard(me: unknown, payload: unknown): { id: string } | null };
  assert.equal(api.cloudScopedProjectId(), "o 1");
  const payload = workspace();
  assert.equal(api.cloudScopedCard({ legacy_user_ids: ["u_z1", "u_i1"], roles: ["OWNER", "INSTALLER"] }, payload)?.id, "u_i1", "the remembered card");
  delete store.rolanpro_cloud_card;
  assert.equal(api.cloudScopedCard({ legacy_user_ids: ["u_z1", "u_i1"], roles: ["OWNER", "INSTALLER"] }, payload)?.id, "u_z1");
  assert.equal(api.cloudScopedCard({ legacy_user_ids: ["u_z1", "u_i1"], roles: ["INSTALLER"] }, payload)?.id, "u_i1", "one server role lands on its card");
  assert.equal(api.cloudScopedCard({ legacy_user_ids: ["u_x"], roles: ["OWNER"] }, payload), null);
  (sandbox.location as { hash: string }).hash = "#/overview";
  assert.equal(api.cloudScopedProjectId(), "");
});
