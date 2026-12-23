import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string) {
  const start = stages.search(new RegExp(`\\nfunction ${name}\\(`));
  assert.ok(start >= 0, name);
  const next = stages.slice(start + 1).search(/\nfunction [A-Za-z0-9_]+\(/);
  return stages.slice(start, next < 0 ? undefined : start + 1 + next);
}

test("warehouse return stays off until the owner turns it on", () => {
  const roll = { id: "r1", remainingLengthM: 2 };
  const order = { id: "o1", number: "R-1", _inventoryLog: [{ rollId: "r1", catId: "film", lengthM: 3, materialCost: 10 }], timeline: [] };
  const ctx = vm.createContext({
    db: { settings: { automations: {} }, inventory: [roll] },
    state: { currentUserId: "u1" },
    recordInventoryMovement: () => {},
  });
  vm.runInContext(["warehouseReturnOn", "warehouseReturnProjectFilm"].map(fn).join("\n"), ctx);
  assert.equal((ctx as any).warehouseReturnProjectFilm(order, "архив"), null);
  assert.equal(roll.remainingLengthM, 2);
  (ctx as any).db.settings.automations.warehouseReturn = true;
  (ctx as any).warehouseReturnProjectFilm(order, "архив");
  assert.equal(roll.remainingLengthM, 5);
  (ctx as any).warehouseReturnProjectFilm(order, "архив ещё раз");
  assert.equal(roll.remainingLengthM, 5, "a second archive does not return the film twice");
});

test("archive and restore call the warehouse return only through the switch", () => {
  assert.match(html, /warehouseReturnProjectFilm\(o,/);
  assert.match(html, /warehouseReissueProjectFilm\(o\)/);
  assert.match(stages, /warehouseReturn === true/);
});
