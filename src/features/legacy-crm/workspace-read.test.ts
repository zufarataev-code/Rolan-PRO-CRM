import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { ROLE_CODES } from "@/lib/auth/constants";
import { createFieldWorkspace } from "@/features/legacy-crm/field-workspace";
import { stubWorkspaceThumbs, thumbIndex } from "@/features/legacy-crm/photo-thumbs";
import { projectScopedWorkspace } from "@/features/legacy-crm/project-scope";
import { serviceSolutionsForViewer } from "@/features/legacy-crm/service-solutions";
import { applyEmployeeDirectory } from "@/features/team/directory";
import { readCalendarWorkspace, readWorkspaceShared, resetWorkspaceShared } from "./workspace-read";

function fakeDatabase() {
  const db = { stamp: "1", loads: 0, payload: { n: 1 } };
  return {
    db,
    reader: {
      stamp: async () => db.stamp,
      load: async () => {
        db.loads += 1;
        return { stamp: db.stamp, payload: { ...db.payload }, revision: 7, updated_at: new Date(0) };
      },
    },
  };
}

test("the workspace is read once while the row is the same, and again right after any write", async () => {
  resetWorkspaceShared();
  const { db, reader } = fakeDatabase();
  const together = await Promise.all([readWorkspaceShared(reader), readWorkspaceShared(reader), readWorkspaceShared(reader)]);
  assert.equal(db.loads, 1, "screens opening together share one reading");
  assert.equal(together[0], await readWorkspaceShared(reader));
  // A write that forgets to raise `revision` still changes the row's stamp.
  db.stamp = "2";
  db.payload = { n: 2 };
  assert.deepEqual((await readWorkspaceShared(reader))?.payload, { n: 2 });
  assert.equal(db.loads, 2);
  resetWorkspaceShared();
});

test("a failed reading is not remembered, and no workspace is no workspace", async () => {
  resetWorkspaceShared();
  const { reader } = fakeDatabase();
  await assert.rejects(readWorkspaceShared({ ...reader, load: async () => { throw new Error("db"); } }));
  assert.ok(await readWorkspaceShared(reader));
  assert.equal(await readWorkspaceShared({ ...reader, stamp: async () => null }), null);
  resetWorkspaceShared();
});

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(deepFreeze);
  }
  return value;
}

test("nothing the state answer is built with changes the shared workspace", () => {
  const picture = `data:image/jpeg;base64,${"A".repeat(4000)}`;
  const payload = deepFreeze({
    users: [{ id: "i1", role: "installer", email: "i@x.test", name: "I" }, { id: "gone", role: "manager", active: true }],
    clients: [{ id: "c1", name: "C", phone: "1" }],
    orders: [{
      id: "o1", clientId: "c1", installerIds: ["i1"], serviceType: "solar_film", photos: [{ id: "p", url: "/x", dataUrl: picture }],
      extraServices: [{ id: "l1", offeringId: "of", offeringInstallerRate: 2, offeringMaterialCost: 3 }],
      productionStages: [{ id: "s", payroll: [{ userId: "i1", amount: 5 }] }],
      measurements: { rooms: [{ id: "r", windows: [{ id: "w", width: 10, height: 10, offeringId: "of", offeringMaterialCost: 1 }] }] },
    }],
    settings: { serviceOfferings: [{ id: "of", installerRate: 1, panelTiers: { a: { pay: 1, material: 1, price: 2 } } }], catalog: [] },
    tasks: [], notifications: [], geocache: {},
  }) as Record<string, unknown>;
  const members = [{ userId: "u", email: "i@x.test", fullName: "New name", roles: [ROLE_CODES.INSTALLER], isActive: true, legacyUserIds: ["i1"] }];
  const view = deepFreeze(applyEmployeeDirectory(payload, members)) as Record<string, unknown>;
  // Frozen input: any write to it throws.
  for (const owner of [true, false]) {
    const seen = serviceSolutionsForViewer(view, owner, []);
    projectScopedWorkspace(stubWorkspaceThumbs(seen, thumbIndex(payload)), "o1");
  }
  serviceSolutionsForViewer(createFieldWorkspace(view, [ROLE_CODES.INSTALLER], ["i1"]), false, ["i1"]);
});

test("the calendar answer asks PostgreSQL for calendar tasks only", () => {
  const source = readFileSync("src/features/legacy-crm/workspace-read.ts", "utf8");
  const server = readFileSync("src/features/crm-shell/server.ts", "utf8");
  assert.match(source, /export async function readCalendarWorkspace/);
  assert.match(source, /task->>'source' = 'calendar'/);
  assert.match(source, /task->>'status', ''\) <> 'done'/);
  assert.match(server, /readCalendarWorkspace\(\)/);
  assert.doesNotMatch(server, /readWorkspaceShared/);
  assert.equal(typeof readCalendarWorkspace, "function");
});

test("only the read-only answer uses the shared workspace; a save reads its own copy", () => {
  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  const [read, save] = route.split("export async function PUT(");
  assert.match(read, /await readWorkspaceShared\(\)/);
  assert.doesNotMatch(save, /readWorkspaceShared/);
  assert.match(save, /const currentWorkspace = await prisma\.legacyWorkspace\.findUnique/);
});
