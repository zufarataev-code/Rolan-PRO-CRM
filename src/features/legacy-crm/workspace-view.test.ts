import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "@/features/crm-shell/engine";
import { crmShellCacheKey } from "@/features/crm-shell/server";
import type { DirectoryMember } from "@/features/team/directory";
import { RecentCache, loadWorkspaceView, readWorkspaceRow, resetWorkspaceCache, workspaceFullReads, type WorkspaceRow } from "./workspace-view";

// The CRM's own demo workspace, produced by the CRM's own code.
const source = composeEngineSource();
const demo = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
}

function fakeDb(rows: { current: { payload: Record<string, unknown>; revision: number; updated_at: Date } }) {
  let heads = 0;
  return {
    get heads() { return heads; },
    legacyWorkspace: {
      async findUnique({ select }: { where: { workspace_id: string }; select: Record<string, true> }) {
        if (!select.payload) {
          heads += 1;
          return { revision: rows.current.revision, updated_at: rows.current.updated_at };
        }
        return { ...rows.current };
      },
    },
  };
}

const members: DirectoryMember[] = [
  { userId: "owner", email: "o@example.com", fullName: "Owner", roles: ["OWNER"], isActive: true, legacyUserIds: ["u_o1"] },
  { userId: "manager", email: "m@example.com", fullName: "Manager", roles: ["MANAGER"], isActive: true, legacyUserIds: ["u_m1"] },
  { userId: "installer", email: "i@example.com", fullName: "Installer", roles: ["INSTALLER"], isActive: true, legacyUserIds: ["u_i1"] },
];

test("the whole workspace is read from the database once per saved revision, not on every screen", async () => {
  resetWorkspaceCache();
  const rows = { current: { payload: { orders: [] as unknown[] }, revision: 4, updated_at: new Date("2026-12-07T10:00:00Z") } };
  const db = fakeDb(rows);
  const first = await readWorkspaceRow(db);
  const second = await readWorkspaceRow(db);
  assert.equal(first?.revision, 4);
  assert.equal(second, first, "the same copy is reused");
  assert.equal(workspaceFullReads(), 1);
  assert.equal(db.heads, 2, "every screen still asks which revision is current");

  rows.current = { payload: { orders: [{ id: "new" }] }, revision: 5, updated_at: new Date("2026-12-07T10:01:00Z") };
  assert.deepEqual((await readWorkspaceRow(db))?.payload, { orders: [{ id: "new" }] }, "a save is seen at once");
  assert.equal(workspaceFullReads(), 2);

  // A writer that changes the payload without moving the revision still moves updated_at.
  rows.current = { ...rows.current, payload: { orders: [] }, updated_at: new Date("2026-12-07T10:02:00Z") };
  assert.deepEqual((await readWorkspaceRow(db))?.payload, { orders: [] });
  assert.equal(workspaceFullReads(), 3);
  resetWorkspaceCache();
});

test("the shared copy is never changed by what each role receives", async () => {
  const row: WorkspaceRow = { payload: deepFreeze(structuredClone(demo)), revision: 9, updated_at: new Date("2026-12-07T10:00:00Z") };
  const deps = { readRow: async () => row, loadMembers: async () => members };
  // Frozen objects throw on any write in these (strict) modules.
  const owner = await loadWorkspaceView({ user: { user_id: "owner" }, roles: ["OWNER"] }, deps);
  const manager = await loadWorkspaceView({ user: { user_id: "manager" }, roles: ["MANAGER"] }, deps);
  const installer = await loadWorkspaceView({ user: { user_id: "installer" }, roles: ["INSTALLER"] }, deps);
  assert.ok(owner && manager && installer);
  assert.equal(installer.legacyUserIds[0], "u_i1");
  assert.ok((installer.data.payload.orders as unknown[]).length <= (owner.data.payload.orders as unknown[]).length, "a field role sees only its own projects");
  assert.equal(JSON.stringify(row.payload), JSON.stringify(demo), "the cached workspace is untouched");
});

test("anything that changes what a viewer receives changes the cache key", async () => {
  let row: WorkspaceRow = { payload: structuredClone(demo), revision: 9, updated_at: new Date("2026-12-07T10:00:00Z") };
  let directory = members;
  const deps = { readRow: async () => row, loadMembers: async () => directory };
  const key = async (session: Parameters<typeof loadWorkspaceView>[0]) => (await loadWorkspaceView(session, deps))?.key;
  const owner = { user: { user_id: "owner" }, roles: ["OWNER"] };

  const base = await key(owner);
  assert.equal(await key(owner), base, "same viewer, same revision: same key");
  assert.notEqual(await key({ user: { user_id: "manager" }, roles: ["MANAGER"] }), base);
  assert.notEqual(await key({ ...owner, preview: { roles: ["OWNER"] } }), base, "a role preview never shares the owner's copy");

  directory = members.map((member) => (member.userId === "manager" ? { ...member, isActive: false } : member));
  const afterDirectory = await key(owner);
  assert.notEqual(afterDirectory, base, "an employee change is seen at once");

  row = { ...row, revision: 10 };
  assert.notEqual(await key(owner), afterDirectory, "a save is seen at once");
});

test("a ready screen is kept per viewer, time zone and request", () => {
  const viewer = { legacyUserIds: ["u_o1"], role: "owner", timeZone: "America/Los_Angeles" };
  const base = crmShellCacheKey("v1", viewer, { model: "overview" });
  assert.equal(crmShellCacheKey("v1", viewer, { model: "overview" }), base);
  assert.notEqual(crmShellCacheKey("v2", viewer, { model: "overview" }), base);
  assert.notEqual(crmShellCacheKey("v1", { ...viewer, timeZone: "Asia/Tashkent" }, { model: "overview" }), base);
  assert.notEqual(crmShellCacheKey("v1", viewer, { model: "projects" }), base);
  assert.notEqual(crmShellCacheKey("v1", viewer, { model: "project", projectId: "o1" }), crmShellCacheKey("v1", viewer, { model: "project", projectId: "o2" }));
  assert.notEqual(crmShellCacheKey("v1", viewer, { model: "calendar", from: "a", to: "b" }, [{ id: 1 }]), crmShellCacheKey("v1", viewer, { model: "calendar", from: "a", to: "b" }, []));
});

test("kept answers expire and the oldest leaves first", () => {
  let now = 0;
  const cache = new RecentCache<number>(2, 1000, () => now);
  cache.set("a", 1);
  cache.set("b", 2);
  assert.equal(cache.get("a"), 1);
  cache.set("c", 3);
  assert.equal(cache.get("b"), undefined, "least recently used is dropped");
  assert.equal(cache.get("a"), 1);
  now = 1001;
  assert.equal(cache.get("a"), undefined, "an expired answer is recalculated");
  assert.equal(cache.size, 1);
});

test("the new interface and the state route read the workspace through the same view", () => {
  const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");
  const shell = read("src/features/crm-shell/server.ts");
  const state = read("app/api/v1/legacy-crm/state/route.ts");
  assert.match(shell, /loadWorkspaceView\(auth\.session\)/);
  assert.doesNotMatch(shell, /readLegacyState/, "no second JSON round trip of the whole workspace");
  assert.match(state, /const view = await loadWorkspaceView\(auth\.session\);/);
  assert.doesNotMatch(state.slice(state.indexOf("export async function GET"), state.indexOf("export async function PUT")), /legacyWorkspace\.findUnique/);
});
