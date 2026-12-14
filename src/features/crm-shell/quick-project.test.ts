import assert from "node:assert/strict";
import test from "node:test";

import { buildQuickProject } from "./quick-project";

test("a short project reuses a client with the same phone and does not notify them", () => {
  const first = buildQuickProject({ clients: [], orders: [] }, {
    name: "Анна", phone: "+1 (310) 555-0199", address: "1 Main St", source: "google", serviceId: "solar_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T18:00:00Z"));
  assert.equal(first.order.status, "new");
  assert.equal(first.order.clientNotificationsMuted, true);
  assert.equal(first.order.serviceType, "solar_film");
  assert.ok(first.client);
  const second = buildQuickProject({
    clients: [first.client as Record<string, unknown>],
    orders: [first.order],
  }, {
    name: "Анна", phone: "3105550199", address: "2 Main St", source: "direct", serviceId: "smart_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T19:00:00Z"));
  assert.equal(second.client, null);
  assert.equal(second.order.clientId, first.client?.id);
  assert.notEqual(second.order.number, first.order.number);
});

test("a short project refuses an empty name or an unknown service", () => {
  assert.throws(() => buildQuickProject({ clients: [], orders: [] }, {
    name: "A", phone: "3105550199", address: "", source: "direct", serviceId: "solar_film",
  }, { legacyUserId: "u1" }));
  assert.throws(() => buildQuickProject({ clients: [], orders: [] }, {
    name: "Анна", phone: "3105550199", address: "", source: "direct", serviceId: "nope",
  }, { legacyUserId: "u1" }));
});
