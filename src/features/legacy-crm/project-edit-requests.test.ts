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
