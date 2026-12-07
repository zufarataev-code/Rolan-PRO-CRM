import assert from "node:assert/strict";
import test from "node:test";

const payload = {
  clients: [
    { id: "c1", firstName: "Anna", lastName: "Lee", phone: "(818) 555-0101", email: "anna@example.com", address: "1 Main St" },
    { id: "c2", accountType: "b2b", companyName: "Acme Offices", firstName: "Robert", lastName: "Smith", phone: "818-555-0202" },
  ],
  orders: [
    { id: "o1", number: "R-261201-001", clientId: "c1", status: "proposal_sent", managerId: "m1", createdAt: "2026-12-01T10:00:00Z", payments: [{ amount: 500 }, { amount: 250 }], projectEstimateSnapshot: { revenue: 3000 }, timeline: [{ key: "proposal_sent", at: "2026-12-02" }] },
    { id: "o2", number: "R-261203-002", clientId: "c2", status: "new", managerId: "m2", createdAt: "2026-12-03T10:00:00Z", paid: 0 },
  ],
  archivedOrders: [{ id: "o3", number: "R-261101-001", clientId: "c1", status: "completed", managerId: "m1", createdAt: "2026-11-01T10:00:00Z" }],
};
(globalThis as any).prisma = new Proxy({}, {
  get: (_t, key) => (key === "legacyWorkspace" ? { findUnique: async () => ({ payload: structuredClone(payload) }) } : undefined),
});

let read: typeof import("./legacy-read");
test.before(async () => {
  read = await import("./legacy-read");
});

test("projects come from the CRM workspace with client, money and last step", async () => {
  const { total, items } = await read.findLegacyProjects({}, null);
  assert.equal(total, 2);
  assert.equal(items[0].number, "R-261203-002");
  assert.equal(items[0].client_name, "Acme Offices");
  const anna = items[1];
  assert.equal(anna.client_name, "Anna Lee");
  assert.equal(anna.paid, 750);
  assert.equal(anna.approved_total, 3000);
  assert.deepEqual(anna.last_event, { key: "proposal_sent", at: "2026-12-02" });
});

test("projects are found by phone digits, number or name; archive only on request", async () => {
  assert.equal((await read.findLegacyProjects({ query: "+1 818 555 0101" }, null)).total, 1);
  assert.equal((await read.findLegacyProjects({ query: "R-261203" }, null)).total, 1);
  assert.equal((await read.findLegacyProjects({ query: "anna", include_archived: true }, null)).total, 2);
  assert.equal((await read.findLegacyProjects({ status: "new" }, null)).total, 1);
});

test("a manager sees only their own projects and those clients", async () => {
  assert.deepEqual((await read.findLegacyProjects({}, ["m1"])).items.map((item) => item.id), ["o1"]);
  const clients = await read.findLegacyClients({ query: "acme" }, ["m1"]);
  assert.equal(clients.ok && clients.total, 0);
});

test("a B2B client is found by its representative's name", async () => {
  const clients = await read.findLegacyClients({ query: "robert smith" }, null);
  assert.equal(clients.ok && clients.items[0].name, "Acme Offices");
  assert.equal((await read.findLegacyProjects({ query: "smith" }, null)).items[0].id, "o2");
});

test("clients need a query and show how many projects they have", async () => {
  assert.equal((await read.findLegacyClients({}, null)).ok, false);
  const found = await read.findLegacyClients({ query: "anna" }, null);
  assert.equal(found.ok && found.items[0].projects, 2);
});
