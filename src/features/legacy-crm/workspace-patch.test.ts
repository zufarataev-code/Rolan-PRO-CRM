import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { applyWorkspacePatch } from "./workspace-patch";

// Owner, 2026-12-18 («СРМ тормозит», «Делай все»): a save sends only what changed.

const src = readFileSync("private/legacy/production-stages.js", "utf8");
const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
function fn(name: string) {
  const start = src.search(new RegExp(`(async )?function ${name}\\(`));
  const end = src.indexOf("\n}\n", start);
  assert.ok(start >= 0 && end > start, name);
  return src.slice(start, end + 2);
}
const HELPERS = ["cloudPatchRecordId", "cloudPatchRecordIds", "cloudPatchIsObject", "cloudWorkspacePatch"];
function browser(extra: Record<string, unknown> = {}) {
  const ctx: any = vm.createContext({ JSON, Map, Set, Object, Array, Number, String, ...extra });
  vm.runInContext(HELPERS.map(fn).join("\n"), ctx);
  return ctx;
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function workspace() {
  return {
    users: [{ id: "u1", name: "Zufar" }],
    clients: [{ id: "c1", name: "Daniel" }, { id: "c2", name: "Alpha" }],
    orders: Array.from({ length: 50 }, (_, index) => ({ id: `o${index}`, number: `R-${index}`, clientId: "c1", notes: "x".repeat(200), measurements: { rooms: [] } })),
    settings: { company: "RolanPRO", testingMode: { on: false } },
    geocache: { "Hampshire Rd": { lat: 1, lng: 2 }, "Old Rd": { lat: 3, lng: 4 } },
    tags: ["smart", "solar"],
    _migrationV1: true,
  };
}

test("the changes rebuild exactly the workspace the browser saves", () => {
  const ctx = browser();
  const base = workspace();
  const next: any = clone(base);
  next.orders[3].measurements.rooms.push({ id: "r1", name: "Office" });
  next.orders.splice(10, 1);
  next.orders.push({ id: "o-new", number: "R-new", clientId: "c2" });
  [next.clients[0], next.clients[1]] = [next.clients[1], next.clients[0]];
  next.settings.company = "RolanPRO Inc";
  delete next.geocache["Old Rd"];
  next.geocache["Agoura Hills"] = { lat: 5, lng: 6 };
  next.tags = ["smart"];
  next.notes = [{ id: "n1", text: "new key" }];
  delete next._migrationV1;

  const patch = JSON.parse(JSON.stringify(ctx.cloudWorkspacePatch(base, next)));
  assert.deepEqual(patch.arrays.orders.upsert.map((order: any) => order.id), ["o3", "o-new"], "only the changed and new projects travel");
  assert.equal(patch.arrays.orders.ids.length, 50);
  assert.deepEqual(patch.arrays.clients.upsert, [], "a new order of contacts sends ids only");
  assert.equal(patch.arrays.users, undefined, "an unchanged list is not sent");
  assert.deepEqual(patch.objects.geocache, { set: { "Agoura Hills": { lat: 5, lng: 6 } }, del: ["Old Rd"] });
  assert.ok(JSON.stringify(patch).length < JSON.stringify(next).length / 5);

  const rebuilt = applyWorkspacePatch(clone(base), patch);
  assert.ok(rebuilt.ok);
  assert.deepEqual(rebuilt.ok && rebuilt.payload, next);
});

test("untouched projects come from the server's copy, changed ones from the browser", () => {
  const ctx = browser();
  const base = workspace();
  const next: any = clone(base);
  next.orders[1].number = "R-edited";
  const view: any = clone(base);
  view.orders[2].serverStamp = "settled"; // the server's own normalisation of an untouched project
  const rebuilt = applyWorkspacePatch(view, JSON.parse(JSON.stringify(ctx.cloudWorkspacePatch(base, next))));
  assert.ok(rebuilt.ok);
  const orders = (rebuilt.ok ? rebuilt.payload.orders : []) as any[];
  assert.equal(orders[1].number, "R-edited");
  assert.equal(orders[2].serverStamp, "settled");
});

test("a save the server cannot rebuild is refused, never guessed", () => {
  const view: any = workspace();
  delete view.tags;
  assert.deepEqual(applyWorkspacePatch(view, { keys: ["tags"] }), { ok: false, reason: "unknown_key:tags" });
  assert.equal(applyWorkspacePatch(view, { keys: ["orders"], arrays: { orders: { ids: ["missing"], upsert: [] } } }).ok, false);
  assert.equal(applyWorkspacePatch(view, { keys: ["orders"], arrays: { orders: { ids: [], upsert: [{ id: "x" }] } } }).ok, false);
  assert.equal(applyWorkspacePatch(view, { keys: ["__proto__"] }).ok, false);
  assert.equal(applyWorkspacePatch(view, { keys: ["settings"], objects: { settings: { set: JSON.parse('{"__proto__":{"x":1}}') } } }).ok, false);
  assert.equal(applyWorkspacePatch(view, { keys: [], set: { orders: [] } }).ok, false, "a change to an unlisted key");
  assert.equal(applyWorkspacePatch(view, null).ok, false);
  assert.equal(applyWorkspacePatch(view, { keys: ["clients", "clients"] }).ok, false);
});

test("a list with a repeated or missing id is sent whole", () => {
  const ctx = browser();
  const base: any = { rows: [{ id: "a" }, { id: "a" }], loose: [{ name: "x" }] };
  const next: any = { rows: [{ id: "a" }, { id: "a", v: 1 }], loose: [{ name: "y" }] };
  const patch = JSON.parse(JSON.stringify(ctx.cloudWorkspacePatch(base, next)));
  assert.deepEqual(Object.keys(patch.set).sort(), ["loose", "rows"]);
  const rebuilt = applyWorkspacePatch(clone(base), patch);
  assert.deepEqual(rebuilt.ok && rebuilt.payload, next);
});

function persistRun(responses: Array<{ status: number; body: unknown }>) {
  const sent: any[] = [];
  const statuses: string[] = [];
  const ctx = browser({
    db: workspace(), cloudBaseSnapshot: workspace(), cloudRevision: 7, cloudReady: true, cloudSaveInFlight: false, cloudSaveQueued: false,
    Date, Math, Error, console,
    fetch: async (_url: string, init: any) => {
      sent.push(JSON.parse(init.body));
      const next = responses.shift()!;
      return { status: next.status, ok: next.status < 300, json: async () => next.body };
    },
    cloudCancelRetry: () => {}, cloudStatus: (text: string) => statuses.push(text), render: () => {}, renderBackground: () => {},
    projectClaimServiceFollowUps: () => 0, projectRunClaimedFollowUps: async () => {}, cloudScheduleSave: () => {},
    cloudScheduleRetry: () => {}, alert: () => {}, cloneCloudWorkspaceValue: (value: unknown) => clone(value),
  });
  vm.runInContext(fn("cloudPersist"), ctx);
  ctx.db.orders[4].number = "R-changed";
  return { ctx, sent, statuses, result: vm.runInContext("cloudPersist()", ctx) as Promise<boolean> };
}

test("cloudPersist sends only the changed project", async () => {
  const { ctx, sent, result } = persistRun([{ status: 200, body: { data: { revision: 8, production_stage_updates: [] } } }]);
  assert.equal(await result, true);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].payload, undefined);
  assert.deepEqual(sent[0].patch.arrays.orders.upsert.map((order: any) => order.id), ["o4"]);
  assert.equal(sent[0].revision, 7);
  assert.equal(ctx.cloudRevision, 8);
  assert.equal(ctx.cloudBaseSnapshot.orders[4].number, "R-changed");
});

test("when the server cannot rebuild the save, the same save goes whole and the device keeps saving whole", async () => {
  const { ctx, sent, statuses, result } = persistRun([
    { status: 422, body: { errors: [{ code: "patch_base_mismatch", message: "Send the whole CRM workspace for this save." }] } },
    { status: 200, body: { data: { revision: 8, production_stage_updates: [] } } },
  ]);
  assert.equal(await result, true);
  assert.equal(sent.length, 2);
  assert.ok(sent[0].patch);
  assert.equal(sent[1].patch, undefined);
  assert.equal(sent[1].payload.orders[4].number, "R-changed");
  assert.equal(ctx.cloudWorkspacePatch.paused, true);
  assert.equal(statuses.at(-1), "Сохранено");
});

test("a session the server takes only whole saves from stops sending changes", async () => {
  const { ctx, sent, result } = persistRun([
    { status: 422, body: { errors: [{ code: "patch_unavailable", message: "Send the whole CRM workspace for this save." }] } },
    { status: 200, body: { data: { revision: 8, production_stage_updates: [] } } },
  ]);
  assert.equal(await result, true);
  assert.equal(sent[1].patch, undefined);
  assert.equal(ctx.cloudWorkspacePatch.off, true);
});

test("the server takes changes only from the owner and managers, on the stored copy as GET gives it", () => {
  assert.match(route, /if \(isPatch && \(!isPrivileged \|\| auth\.session\.preview \|\| body\.revision === 0\)\)/);
  assert.match(route, /const stored = structuredClone\(currentWorkspace\.payload\)/);
  const patchAt = route.indexOf("const patched = applyWorkspacePatch(view, body.patch);");
  assert.ok(patchAt > route.indexOf("currentWorkspace.revision !== body.revision"), "only after the revision check");
  assert.ok(patchAt < route.indexOf("body.payload = restoreWorkspaceThumbs("), "before every other check reads the save");
  assert.match(html, /cloudBaseSnapshot = cloneCloudWorkspaceValue\(remotePayload\);\n  if \(typeof cloudWorkspacePatch === 'function'\) cloudWorkspacePatch\.paused = false;/,
    "a fresh copy from the server lets the device send changes again");
});
