import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmInventory } from "./types";

const source = composeEngineSource();
const script = new vm.Script(source);
const payload = runCrmEngine<Record<string, unknown>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

test("the warehouse table keeps SKU, roll size, reserve and the last movement of each film", () => {
  const catalog = JSON.parse(JSON.stringify((payload.settings as { catalog: Array<{ id: string; brand?: string; model?: string; sku?: string; modelCode?: string; rollWidthsIn?: number[] }> }).catalog));
  const film = catalog[0];
  film.brand = "Rolan PRO";
  film.sku = "RP-OWN-60";
  film.modelCode = "RP-OWN-60";
  film.rollWidthsIn = [60, 72];
  const stocked = {
    ...payload,
    settings: { ...(payload.settings as object), catalog },
    inventory: [{ id: "roll-own", catalogId: film.id, rollCode: "RP-ROLL-OWN", widthMm: 1524, originalLengthM: 30, remainingLengthM: 20, costTotal: 800 }],
    inventoryMovements: [
      { id: "m-own", at: "2026-12-20T18:00:00.000Z", catalogId: film.id, itemId: "roll-own", itemName: "Rolan PRO own", direction: "receipt", qty: 20, unit: "м" },
      { id: "m-other", at: "2026-12-21T18:00:00.000Z", catalogId: catalog[1]?.id, itemId: "other", itemName: "Other film", direction: "issue", qty: 1, unit: "м" },
    ],
    orders: [
      ...((payload.orders as object[]) || []),
      {
        id: "o-reserve",
        number: "R-TEST-RES",
        status: "installation_scheduled",
        managerId: "u_m1",
        measurements: { rooms: [{ id: "r1", name: "Room", windows: [{ id: "w1", name: "W", width: 1200, height: 1500, qty: 1, catalogId: film.id }] }] },
      },
    ],
  };
  const stock = runCrmEngine<CrmInventory>(stocked, { legacyUserIds: ["u_o1"], role: "owner" }, { model: "inventory" }, script);
  const row = stock.film.find((item) => item.id === film.id);
  assert.ok(row, "the stocked film is on the table");
  assert.equal(row?.sku, "RP-OWN-60");
  assert.match(row?.rollWidths || "", /60″/);
  assert.equal(row?.lastMove?.receipt, true);
  assert.equal(row?.lastMove?.qty, 20);
  assert.ok((row?.rollRows.length ?? 0) >= 1);
  assert.ok((row?.availableM ?? 0) <= (row?.lengthM ?? 0));
});

test("a lost project does not reserve film that is still on the shelf", () => {
  const catalog = JSON.parse(JSON.stringify((payload.settings as { catalog: Array<{ id: string }> }).catalog));
  const film = catalog[0];
  const stocked = {
    ...payload,
    settings: { ...(payload.settings as object), catalog },
    inventory: [{ id: "roll-lost", catalogId: film.id, widthMm: 1524, originalLengthM: 30, remainingLengthM: 20, costTotal: 800 }],
    orders: [{
      id: "o-lost",
      number: "R-TEST-LOST",
      status: "lost",
      managerId: "u_m1",
      measurements: { rooms: [{ id: "r1", name: "Room", windows: [{ id: "w1", name: "W", width: 1200, height: 1500, qty: 1, catalogId: film.id }] }] },
    }],
  };
  const stock = runCrmEngine<CrmInventory>(stocked, { legacyUserIds: ["u_o1"], role: "owner" }, { model: "inventory" }, script);
  const row = stock.film.find((item) => item.id === film.id);
  assert.equal(row?.reservedSqft, 0);
  assert.equal(row?.availableM, row?.lengthM);
});

test("a Rolan PRO film on the shelf keeps its SKU and roll sizes for own-brand sales", () => {
  const catalog = JSON.parse(JSON.stringify((payload.settings as { catalog: Array<Record<string, unknown>> }).catalog));
  catalog[0].brand = "Rolan PRO";
  catalog[0].sku = "RP-HOUSE-35";
  catalog[0].modelCode = "RP-HOUSE-35";
  catalog[0].rollWidthsIn = [60, 72];
  const stock = runCrmEngine<CrmInventory>({
    ...payload,
    settings: { ...(payload.settings as object), catalog },
    inventory: [{ id: "roll-sale", catalogId: catalog[0].id, widthMm: 1524, originalLengthM: 30, remainingLengthM: 12, costTotal: 400 }],
  }, { legacyUserIds: ["u_o1"], role: "owner" }, { model: "inventory" }, script);
  const row = stock.film.find((item) => item.id === catalog[0].id);
  assert.equal(row?.sku, "RP-HOUSE-35");
  assert.match(row?.rollWidths || "", /60″/);
  assert.match(row?.rollWidths || "", /72″/);
});
