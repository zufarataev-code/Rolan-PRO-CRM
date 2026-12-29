import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_COMMERCIAL_ROOM_PRESETS,
  DEFAULT_RESIDENTIAL_ROOM_PRESETS,
  facadeRoomName,
  nextNumberedRoomName,
  resolveMeasurementPropertyType,
} from "./room-presets";

test("existing measurements without a stored type stay residential", () => {
  assert.equal(resolveMeasurementPropertyType({ measurements: { rooms: [{ name: "Гостиная" }] } }, { accountType: "b2b", companyName: "Acme" }), "residential");
});

test("a new B2B measurement defaults to commercial", () => {
  assert.equal(resolveMeasurementPropertyType({ measurements: { rooms: [] }, accountType: "b2b" }), "commercial");
  assert.equal(resolveMeasurementPropertyType({ measurements: { rooms: [] } }, { companyName: "Acme LLC" }), "commercial");
  assert.equal(resolveMeasurementPropertyType({ measurements: { rooms: [] } }, { accountType: "b2c" }), "residential");
});

test("a stored type wins over the client default", () => {
  assert.equal(resolveMeasurementPropertyType({ measurements: { propertyType: "residential", rooms: [] }, accountType: "b2b" }), "residential");
  assert.equal(resolveMeasurementPropertyType({ measurements: { propertyType: "commercial", rooms: [{ name: "Гостиная" }] } }), "commercial");
});

test("commercial defaults include numbered offices and facade windows", () => {
  assert.equal(DEFAULT_COMMERCIAL_ROOM_PRESETS[0]?.name, "Офис");
  assert.equal(DEFAULT_COMMERCIAL_ROOM_PRESETS[0]?.numbered, true);
  assert.equal(DEFAULT_COMMERCIAL_ROOM_PRESETS[1]?.name, "Фасадные окна");
  assert.ok(DEFAULT_RESIDENTIAL_ROOM_PRESETS.some((item) => item.name === "Гостиная"));
  assert.ok(DEFAULT_RESIDENTIAL_ROOM_PRESETS.some((item) => item.custom && item.name === "Своё название"));
});

test("office numbering and facade labels stay readable", () => {
  assert.equal(nextNumberedRoomName("Офис", []), "Офис 1");
  assert.equal(nextNumberedRoomName("Офис", ["Офис 1"]), "Офис 2");
  assert.equal(facadeRoomName("Фасадные окна", "Север", "2"), "Фасадные окна · Север · Этаж 2");
  assert.equal(facadeRoomName("Фасадные окна"), "Фасадные окна");
});
