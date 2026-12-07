import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { dedupePendingEditRequests } from "./project-edit-requests";

// P0 review #8 (2026-12-06): two tabs asked the owner at the same moment; the merge kept
// two waiting requests and two owner notices.
test("one waiting edit request per project and manager; the saved one wins, extra notices go", () => {
  const current = { orders: [{ id: "p", editRequests: [{ id: "r1", by: "mgr", at: "2026-12-06T10:00:01Z", status: "pending" }] }] };
  const next: Record<string, any> = {
    orders: [{
      id: "p",
      editRequests: [
        { id: "r2", by: "mgr", at: "2026-12-06T10:00:00Z", status: "pending" },
        { id: "r1", by: "mgr", at: "2026-12-06T10:00:01Z", status: "pending" },
        { id: "r3", by: "other", at: "2026-12-06T10:00:02Z", status: "pending" },
        { id: "r0", by: "mgr", at: "2026-12-05T10:00:00Z", status: "declined" },
      ],
      timeline: [
        { key: "edit_requested", at: "2026-12-06T10:00:00Z", by: "mgr" },
        { key: "edit_requested", at: "2026-12-06T10:00:01Z", by: "mgr" },
      ],
    }],
    notifications: [{ id: "n1", editRequestId: "r1" }, { id: "n2", editRequestId: "r2" }, { id: "n3" }],
  };
  dedupePendingEditRequests(current, next);
  assert.deepEqual(next.orders[0].editRequests.map((r: any) => r.id), ["r1", "r3", "r0"], "the request already on the server stays");
  assert.deepEqual(next.orders[0].timeline.map((e: any) => e.at), ["2026-12-06T10:00:01Z"]);
  assert.deepEqual(next.notifications.map((n: any) => n.id), ["n1", "n3"]);

  // Neither saved yet: the earliest one stays.
  const fresh: Record<string, any> = { orders: [{ id: "p", editRequests: [
    { id: "b", by: "mgr", at: "2026-12-06T10:00:05Z", status: "pending" },
    { id: "a", by: "mgr", at: "2026-12-06T10:00:04Z", status: "pending" },
  ] }] };
  dedupePendingEditRequests({ orders: [{ id: "p" }] }, fresh);
  assert.deepEqual(fresh.orders[0].editRequests.map((r: any) => r.id), ["a"]);

  const route = readFileSync("app/api/v1/legacy-crm/state/route.ts", "utf8");
  assert.match(route, /dedupePendingEditRequests\(currentWorkspace\.payload as Record<string, unknown>, nextPayload as Record<string, unknown>\);/);
});

// P0 review #8, round 3: the first request is already on the server; a second tab that has
// not seen it sends a new request id. The saved one wins; the dropped notice goes.
test("a second tab's new request does not replace the saved one; its owner notice is removed", () => {
  const saved = { id: "r1", by: "mgr", at: "2026-12-06T10:00:01Z", reason: "first", status: "pending" };
  const current = {
    orders: [{ id: "p", editRequests: [saved], timeline: [{ key: "edit_requested", at: saved.at, by: "mgr", note: "first" }] }],
    notifications: [{ id: "n1", userId: "owner", editRequestId: "r1" }],
  };
  // The stale tab's copy does not carry r1, its history record or its notice.
  const next: Record<string, any> = {
    orders: [{ id: "p", notes: "unrelated edit",
      editRequests: [{ id: "r2", by: "mgr", at: "2026-12-06T10:00:03Z", reason: "second", status: "pending" }],
      timeline: [{ key: "edit_requested", at: "2026-12-06T10:00:03Z", by: "mgr", note: "second" }] }],
    notifications: [{ id: "n2", userId: "owner", editRequestId: "r2" }, { id: "n9" }],
  };
  dedupePendingEditRequests(current, next);
  assert.deepEqual(next.orders[0].editRequests.map((r: any) => r.id), ["r1"], "the server-saved request wins");
  assert.equal(next.orders[0].editRequests[0].reason, "first");
  assert.deepEqual(next.orders[0].timeline.map((e: any) => e.at), [saved.at], "one history record, of the saved request");
  assert.deepEqual(next.notifications.map((n: any) => n.id), ["n9", "n1"], "the dropped notice goes; the saved one stays once");
  assert.equal(next.orders[0].notes, "unrelated edit", "the tab's other edits are kept");

  // A tab that already carries r1 and adds r2 ends the same way, with no duplicate notice.
  const both: Record<string, any> = {
    orders: [{ id: "p", editRequests: [saved, { id: "r2", by: "mgr", at: "2026-12-06T10:00:03Z", status: "pending" }] }],
    notifications: [{ id: "n1", editRequestId: "r1" }, { id: "n2", editRequestId: "r2" }],
  };
  dedupePendingEditRequests(current, both);
  assert.deepEqual(both.orders[0].editRequests.map((r: any) => r.id), ["r1"]);
  assert.deepEqual(both.notifications.map((n: any) => n.id), ["n1"]);

  // The owner already decided r1: a new request of the manager is a new request and stays.
  const decided = { orders: [{ id: "p", editRequests: [{ ...saved, status: "declined" }] }], notifications: [] };
  const again: Record<string, any> = {
    orders: [{ id: "p", editRequests: [{ ...saved, status: "declined" }, { id: "r3", by: "mgr", at: "2026-12-06T11:00:00Z", status: "pending" }] }],
    notifications: [{ id: "n3", editRequestId: "r3" }],
  };
  dedupePendingEditRequests(decided, again);
  assert.deepEqual(again.orders[0].editRequests.map((r: any) => r.id), ["r1", "r3"]);
  assert.deepEqual(again.notifications.map((n: any) => n.id), ["n3"]);
});
