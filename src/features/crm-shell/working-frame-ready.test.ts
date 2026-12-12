import assert from "node:assert/strict";
import test from "node:test";
import { workingSectionRendered } from "./working-frame-ready";

const base = {
  hash: "#/order/second",
  themed: true,
  view: "orderDetails",
  orderId: "second",
  newProject: false,
  agentOpen: false,
};

test("a changed hash cannot reveal the previously visible project", () => {
  assert.equal(workingSectionRendered("#/order/second", { ...base, orderId: "first" }), false);
  assert.equal(workingSectionRendered("#/order/second", { ...base, view: "orders" }), false);
  assert.equal(workingSectionRendered("#/order/second", { ...base, themed: false }), false);
  assert.equal(workingSectionRendered("#/order/second", base), true);
});

test("each retained section reveals only its own themed content", () => {
  const cases: Array<[string, Partial<typeof base>]> = [
    ["#/section/proposals", { view: "proposals" }],
    ["#/new-project", { view: "orders", newProject: true }],
    ["#/inbox", { view: "notifications" }],
    ["#/notifications", { view: "notifications" }],
    ["#/service-pricing", { view: "servicePricing" }],
    ["#/installer-operations", { view: "installerOps" }],
    ["#/ai", { agentOpen: true }],
  ];
  for (const [hash, patch] of cases) {
    assert.ok(workingSectionRendered(hash, { ...base, hash, ...patch }), hash);
    assert.ok(!workingSectionRendered(hash, { ...base, hash: "#/section/unknown", ...patch }), hash);
  }
  assert.equal(workingSectionRendered("#/new-project", { ...base, hash: "#/new-project", view: "orders" }), false);
});
