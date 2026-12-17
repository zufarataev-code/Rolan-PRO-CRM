import assert from "node:assert/strict";
import test from "node:test";

import { backfillAddressParts, fillWorkspaceAddressParts } from "./backfill-address-parts";

// Owner, 2026-12-17: older projects are laid out into Street / Apt / City / State / ZIP without losing anything.

test("older projects and clients get their empty fields from the one-line address", () => {
  const payload = {
    orders: [
      { id: "o1", address: "364  North McCadden Place Los Angeles CA 90004" },
      { id: "o2", address: "100 Main St, Glendale, CA 91203", addressCity: "Burbank" },
      { id: "o3", address: "back gate" },
    ],
    clients: [{ id: "c1", address: "1200 Ventura Blvd, Sherman Oaks, CA 91423", addresses: [{ address: "5 Ocean Ave, Santa Monica, CA 90401" }] }],
  };
  const result = fillWorkspaceAddressParts(payload);
  assert.deepEqual(result, { orders: 2, clients: 1, clientAddresses: 1, changed: 4 });
  const [o1, o2, o3] = payload.orders as Array<Record<string, string>>;
  assert.equal(o1.addressStreet, "364 North McCadden Place");
  assert.equal(o1.addressZip, "90004");
  assert.equal(o1.address, "364  North McCadden Place Los Angeles CA 90004", "the line itself is kept");
  assert.equal(o2.addressCity, "Burbank", "a field someone filled is never changed");
  assert.equal(o2.addressZip, "91203");
  assert.equal(o3.addressStreet, undefined, "a line without city, state or ZIP is left for a person");
  assert.equal((payload.clients[0].addresses[0] as Record<string, string>).city, "Santa Monica");
  assert.equal(fillWorkspaceAddressParts(payload).changed, 0, "a second run finds nothing");
});

test("the deploy step writes with the revision check and stops when there is nothing to fill", async () => {
  let payload: unknown = { orders: [{ id: "o1", address: "364 North McCadden Place, Los Angeles, CA 90004" }] };
  let revision = 7;
  const writes: unknown[] = [];
  const db = {
    legacyWorkspace: {
      findUnique: async () => ({ payload, revision }),
      updateMany: async (args: { where: { revision: number }; data: { payload: unknown } }) => {
        writes.push(args.where);
        if (args.where.revision !== revision) return { count: 0 };
        payload = args.data.payload;
        revision += 1;
        return { count: 1 };
      },
    },
  } as unknown as Parameters<typeof backfillAddressParts>[0];
  const dry = await backfillAddressParts(db, { write: false });
  assert.equal(dry.changed, 1);
  assert.equal(writes.length, 0);
  const first = await backfillAddressParts(db, { write: true });
  assert.equal(first.orders, 1);
  assert.deepEqual(writes, [{ workspace_id: "primary", revision: 7 }]);
  assert.equal(((payload as { orders: Array<Record<string, string>> }).orders[0]).addressCity, "Los Angeles");
  const again = await backfillAddressParts(db, { write: true });
  assert.equal(again.changed, 0);
  assert.equal(writes.length, 1);
});
