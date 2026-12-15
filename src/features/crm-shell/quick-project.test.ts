import assert from "node:assert/strict";
import test from "node:test";

import { buildQuickProject, searchClients } from "./quick-project";

test("a short project reuses a client with the same phone and does not notify them", () => {
  const first = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "+1 (310) 555-0199", address: "1 Main St", source: "google", serviceId: "solar_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T18:00:00Z"));
  assert.equal(first.order.status, "new");
  assert.equal(first.order.clientNotificationsMuted, true);
  assert.equal(first.order.serviceType, "solar_film");
  assert.ok(first.client);
  const second = buildQuickProject({
    clients: [first.client as Record<string, unknown>],
    orders: [first.order],
  }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "2 Main St", source: "direct", serviceId: "smart_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T19:00:00Z"));
  assert.equal(second.client, null);
  assert.equal(second.order.clientId, first.client?.id);
  assert.equal(second.order.clientNotificationsMuted, true);
  assert.equal(second.order.filmChoicePending, true);
  assert.notEqual(second.order.number, first.order.number);
});

test("a short project refuses an empty name or an unknown service", () => {
  assert.throws(() => buildQuickProject({ clients: [], orders: [] }, {
    firstName: "А", lastName: "", phone: "3105550199", address: "1 Main St", source: "direct", serviceId: "solar_film",
  }, { legacyUserId: "u1" }));
  assert.throws(() => buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", source: "direct", serviceId: "nope",
  }, { legacyUserId: "u1" }));
});

test("a new project number continues past archived numbers", () => {
  const draft = buildQuickProject({
    clients: [],
    orders: [{ number: "R-261214-002" }],
    archivedOrders: [{ number: "R-261214-001" }],
  }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", serviceId: "solar_film",
  }, { legacyUserId: "u_m1" }, new Date("2026-12-14T18:00:00Z"));
  assert.equal(draft.order.number, "R-261214-003");
});

test("a company keeps several sites and contacts", () => {
  const draft = buildQuickProject({ clients: [], orders: [] }, {
    firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "1 Main St", serviceId: "solar_film",
    accountType: "b2b", companyName: "Rolan Design",
    objectAddresses: ["9 Oak", "4 Pine"],
    contacts: [{ name: "Gary", role: "Owner", decisionMaker: true }, { name: "Lee", role: "Office", decisionMaker: false }],
  }, { legacyUserId: "u_o1" }, new Date("2026-12-14T21:00:00Z"));
  const addresses = draft.client?.addresses as Array<{ address: string }>;
  assert.deepEqual(addresses.map((item) => item.address), ["1 Main St", "9 Oak", "4 Pine"]);
  assert.equal((draft.client?.contacts as Array<{ name: string }>).length, 2);
});

test("search finds a client and the form attaches that card instead of a copy", () => {
  const clients = [{ id: "c1", name: "Анна Иванова", firstName: "Анна", lastName: "Иванова", phone: "3105550199", email: "anna@example.com", address: "1 Main St", addresses: [] }];
  const found = searchClients(clients, "анна");
  assert.equal(found[0]?.id, "c1");
  const attached = buildQuickProject({ clients, orders: [] }, {
    clientId: "c1", firstName: "Анна", lastName: "Иванова", phone: "3105550199", address: "9 New St", serviceId: "privacy_film",
  }, { legacyUserId: "u_o1" }, new Date("2026-12-14T20:00:00Z"));
  assert.equal(attached.client, null);
  assert.equal(attached.order.clientId, "c1");
  assert.equal((attached.updatedClient?.addresses as Array<{ address: string }>).some((item) => item.address === "9 New St"), true);
});
