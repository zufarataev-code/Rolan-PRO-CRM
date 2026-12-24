import assert from "node:assert/strict";
import test from "node:test";

type Stored = { payload: Record<string, unknown>; revision: number };

// src/lib/db.ts reuses globalThis.prisma; give it an in-memory workspace.
let legacyWorkspace: Record<string, unknown> = {};
(globalThis as any).prisma = new Proxy({}, { get: (_t, key) => (key === "legacyWorkspace" ? legacyWorkspace : undefined) });
let upsertColdProspects: typeof import("./cold-prospects").upsertColdProspects;
test.before(async () => {
  ({ upsertColdProspects } = await import("./cold-prospects"));
});

function fakeWorkspace(initial: Stored, beforeFirstWrite?: (db: Stored) => void) {
  const db: Stored = structuredClone(initial);
  let writes = 0;
  legacyWorkspace = {
    findUnique: async () => structuredClone(db),
    updateMany: async ({ where, data }: any) => {
      if (writes++ === 0 && beforeFirstWrite) beforeFirstWrite(db);
      if (where.revision !== db.revision) return { count: 0 };
      db.payload = data.payload;
      db.revision += 1;
      return { count: 1 };
    },
  };
  return db;
}

test("a browser save in between is kept: the gateway re-reads and re-applies on the new revision", async () => {
  const db = fakeWorkspace(
    { payload: { coldProspects: [], orders: [{ id: "o1" }] }, revision: 5 },
    (current) => {
      // A manager saved from the browser while the gateway was writing.
      current.payload = { ...current.payload, orders: [{ id: "o1" }, { id: "o2" }] };
      current.revision = 6;
    },
  );
  const result = await upsertColdProspects(
    { companies: [{ companyName: "Acme", phone: "818-555-1234", city: "Burbank" }] },
    { actorUserId: "svc", scope: null, source: "claude" },
  );
  assert.equal(result.ok, true);
  assert.equal(db.revision, 7);
  assert.deepEqual((db.payload.orders as unknown[]).length, 2);
  const prospects = db.payload.coldProspects as Array<Record<string, unknown>>;
  assert.equal(prospects.length, 1);
  assert.equal(prospects[0].source, "claude");
});

test("nothing new means no write and no new revision", async () => {
  const db = fakeWorkspace({ payload: { coldProspects: [{ id: "cp_1", companyName: "Acme", phone: "8185551234", city: "Burbank" }] }, revision: 3 });
  const result = await upsertColdProspects(
    { companies: [{ companyName: "Acme", phone: "(818) 555-1234" }] },
    { actorUserId: "svc", scope: null, source: "claude" },
  );
  assert.equal(result.ok && result.added + result.updated, 0);
  assert.equal(db.revision, 3);
});

test("a manager cannot assign new companies to someone else", async () => {
  const db = fakeWorkspace({ payload: { coldProspects: [] }, revision: 1 });
  await upsertColdProspects(
    { companies: [{ companyName: "Acme", phone: "8185551234" }], assigned_to: "other-manager" },
    { actorUserId: "u1", scope: ["u1"], source: "mascot" },
  );
  assert.equal((db.payload.coldProspects as Array<Record<string, unknown>>)[0].assignedTo, null);
});

test("bad input is refused before touching the workspace", async () => {
  fakeWorkspace({ payload: {}, revision: 1 });
  const empty = await upsertColdProspects({ companies: [] }, { actorUserId: "svc", scope: null, source: "claude" });
  assert.equal(empty.ok, false);
  const big = await upsertColdProspects({ companies: Array.from({ length: 501 }, () => ({ companyName: "A" })) }, { actorUserId: "svc", scope: null, source: "claude" });
  assert.equal(big.ok, false);
});
