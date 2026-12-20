import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { prepareServiceSolutions } from "./service-solutions";

// Owner, 2026-12-20: «смарт-плёнка состоит: подключение зоны, электромонтаж (блок и разводка), монтаж
// плёнки, силикон»; «силикон… перечислить мы в перечне работ должны, чтобы клиент понимал, из чего стоит
// проект». A new Smart room starts with the wiring and the block ticked; silicone joins the project as a
// package line of the film service: listed, $0 to the client, its own area for the crew.

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  const a = src.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};

const offerings: any[] = [
  { id: "film", direction: "smart", name: "Smart Film Install", unit: "sqft", pricePerSqft: 45 },
  { id: "zone", direction: "smart", name: "Подключение зоны", unit: "zone", pricePerSqft: 100 },
  { id: "block", direction: "smart", name: "Блок питания 400W", unit: "piece", pricePerSqft: 300 },
  { id: "wire", direction: "smart", name: "Электромонтаж до зон", unit: "fixed", pricePerSqft: 350 },
  { id: "sil", direction: "smart", name: "Силикон", unit: "sqft", noFilm: true, pricePerSqft: 0, installerRatePerSqft: 1.5 },
];

function world(room: any) {
  const ctx: any = {
    offerings,
    serviceOfferingUnit: (o: any) => o?.unit || "sqft",
    serviceOfferingNeedsSizes: (o: any) => (o?.unit || "sqft") === "sqft",
    serviceOfferingNoFilm: (o: any) => (o?.unit || "sqft") === "sqft" && o?.noFilm === true,
    serviceOfferingsFor: (d: string) => offerings.filter((o) => o.direction === d),
    smartPowerCapacity: (name: string) => Number(String(name || "").match(/(\d+)\s*W/i)?.[1]) || 0,
    smartWindowsInRoom: (r: any) => (r?.windows || []).filter((w: any) => w.measureScope === "smart_film"),
    windowPerimeterLinearFt: () => 10,
    syncSmartRoomPlan: () => room.smartSystem,
    projectServiceProgress: () => ({ status: "" }),
    projectOfferingLine: (o: any, qty: number) => ({ id: `l_${o.id}`, type: "offering", offeringId: o.id, offeringName: o.name, label: o.name, unit: o.unit, unitPrice: o.pricePerSqft, qty, price: o.pricePerSqft * qty }),
  };
  vm.createContext(ctx);
  vm.runInContext(
    ["smartOfferingRole", "smartCashierOfferings", "smartCashierOffering", "smartProjectRooms", "smartCashierDesiredLines", "smartRoomFilmOfferingId", "syncSmartCashierServices", "projectOfferingLines"].map((n) => fnOf(html, n)).join(""),
    ctx,
  );
  return ctx;
}

const smartRoom = (system: any) => ({
  id: "r1",
  name: "Bathroom",
  windows: [{ id: "w1", measureScope: "smart_film", offeringId: "film", qty: 2 }],
  smartSystem: { zones: 2, areaSqft: 96.87, capacityW: 400, controlMode: "group", ...system },
});

test("a Smart project assembles the four services: zones, block, wiring and silicone in the package", () => {
  const room = smartRoom({ powerBlockNeeded: true, electricianNeeded: true });
  const ctx = world(room);
  const o: any = { measurements: { rooms: [room] }, extraServices: [], serviceTypes: ["smart_film"] };
  ctx.syncSmartCashierServices(o);
  const byOffering = Object.fromEntries(o.extraServices.map((l: any) => [l.offeringId, l]));
  assert.deepEqual(Object.keys(byOffering).sort(), ["block", "sil", "wire", "zone"]);
  assert.equal(byOffering.zone.qty, 2);
  assert.equal(byOffering.zone.price, 200);
  assert.equal(byOffering.sil.includedBy, "film", "silicone is a package line of the film service");
  assert.equal(byOffering.sil.qty, 96.87);
  assert.equal(byOffering.sil.price, 0, "the client pays nothing for silicone");
  assert.equal(byOffering.sil.unitPrice, 0);
  assert.equal(byOffering.sil.qtyManual, true, "the package sync keeps the room's own area");
  assert.ok(!(o.offeringIds || []).includes("sil"), "an area package line does not make the project wait for its own windows");
  assert.ok(ctx.projectOfferingLines(o).some((l: any) => l.offeringId === "sil"), "it is a size-free row of the project, listed in the KP");
});

test("silicone already in the package through the directory is the same line, not a second one", () => {
  const room = smartRoom({ powerBlockNeeded: false, electricianNeeded: false });
  const ctx = world(room);
  const o: any = { measurements: { rooms: [room] }, extraServices: [{ id: "old", offeringId: "sil", includedBy: "film", unit: "sqft", qty: 1, unitPrice: 0, price: 0 }] };
  ctx.syncSmartCashierServices(o);
  const sil = o.extraServices.filter((l: any) => l.offeringId === "sil");
  assert.equal(sil.length, 1);
  assert.equal(sil[0].id, "old");
  assert.equal(sil[0].qty, 96.87);
});

test("without a film service on the windows silicone has no parent and waits", () => {
  const room = smartRoom({ powerBlockNeeded: false, electricianNeeded: false });
  room.windows[0].offeringId = "";
  const ctx = world(room);
  const o: any = { measurements: { rooms: [room] }, extraServices: [] };
  ctx.syncSmartCashierServices(o);
  assert.ok(!o.extraServices.some((l: any) => l.offeringId === "sil"));
});

test("a room new to the Smart plan starts with the wiring and the block ticked; a planned room keeps its choice", () => {
  const room = fnOf(html, "syncSmartRoomPlan");
  assert.match(room, /const freshRoom = !room\?\.smartSystem;/);
  assert.match(room, /electricianNeeded: typeof current\.electricianNeeded === 'boolean' \? current\.electricianNeeded : freshRoom \|\| legacy\.electricianNeeded === true,/);
  assert.match(room, /powerBlockNeeded: typeof current\.powerBlockNeeded === 'boolean' \? current\.powerBlockNeeded : freshRoom,/);
});

test("the room card lists all four services; silicone reads «в пакете, клиенту $0»", () => {
  const card = fnOf(stages, "managerSmartRoomFieldsHtml");
  for (const text of ["Монтаж плёнки", "Подключение зон", "Электромонтаж · блок питания", "Электромонтаж · разводка", "row('silicone', 'Силикон'", "в пакете, клиенту $0", "⚡ Электромонтаж: разводка", "🔌 Электромонтаж: блок питания"]) assert.ok(card.includes(text), text);
  assert.doesNotMatch(card, /Только если требуется подключение к сети/);
  const create = fnOf(stages, "smartCreateOffering");
  assert.match(create, /role === 'silicone'\s*\n\s*\? \{ pricePerSqft: 0, installerRatePerSqft: price, noFilm: true \}/);
  assert.ok(fnOf(stages, "smartRoleDefaults").includes("silicone: { name: 'Силикон', unit: 'sqft', noFilm: true }"));
});

// Codex review on PR 855: the server must keep the Smart silicone line free (directory without
// «входит в услугу») and accept silicone priced by area, for owners and managers alike.
const smartServer = (siliconeUnit: string, parentDirection = 'smart'): Record<string, any> => ({
  settings: {
    serviceOfferings: [
      { id: 'smart_install', direction: parentDirection, name: 'Монтаж смарт-плёнки', unit: 'sqft', pricePerSqft: 25, active: true },
      { id: 'sil', direction: 'protective', name: 'Силикон', unit: siliconeUnit, pricePerSqft: 5, active: true },
    ],
    catalog: [],
  },
  users: [],
  orders: [{ id: 'o', serviceType: 'smart_film', extraServices: [], measurements: { rooms: [{ id: 'r', windows: [{ id: 'w', offeringId: 'smart_install', measureScope: 'smart_film' }] }] } }],
});
const siliconeLine = (unit: string) => ({ id: 'sl', type: 'offering', offeringId: 'sil', serviceType: 'smart_film', unit, qty: 13.12, unitPrice: 0, price: 0, includedBy: 'smart_install', smartAuto: true, smartRole: 'silicone' });

for (const owner of [true, false]) {
  test(`server keeps Smart silicone free by lin ft and by area (${owner ? 'owner' : 'manager'})`, () => {
    for (const unit of ['lft', 'sqft']) {
      const next = smartServer(unit);
      next.orders[0].extraServices = [siliconeLine(unit)];
      if (unit !== 'sqft') (next.orders[0] as Record<string, unknown>).offeringUnits = { sil: unit };
      assert.equal(prepareServiceSolutions(smartServer(unit), next, owner), null, unit);
      const line = next.orders[0].extraServices[0] as Record<string, unknown>;
      assert.deepEqual([line.includedBy, line.unit, line.unitPrice, line.price], ['smart_install', unit, 0, 0], unit);
    }
  });
}

test('server does not make silicone free outside a Smart package', () => {
  const next = smartServer('lft', 'solar');
  next.orders[0].extraServices = [siliconeLine('lft')];
  (next.orders[0] as Record<string, unknown>).offeringUnits = { sil: 'lft' };
  // A silicone line under a non-Smart parent is either refused or saved as an ordinary priced row.
  const error = prepareServiceSolutions(smartServer('lft', 'solar'), next, true);
  const line = next.orders[0].extraServices[0] as Record<string, unknown>;
  if (error === null) {
    assert.equal(line.includedBy, undefined);
    assert.notEqual(line.price, 0);
  } else assert.match(error, /направлению/);
});
