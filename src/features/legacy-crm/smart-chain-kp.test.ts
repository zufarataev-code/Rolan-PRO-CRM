import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-21: «В КП клиенту: плёнка смарт монтаж; электромонтаж; подключение зоны; один доп
// выключатель на стену к пульту». «Слайд-дверь по количеству полотен… 2-200-4-400-5-1000» — the service and
// the installer pay fill in when the measurer picks a slide with N panels. Services come from «Услуги и цены».

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  const a = src.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};
const constOf = (src: string, name: string) => {
  const a = src.indexOf(`const ${name} =`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf(";\n", a) + 2);
};

function world(offerings: any[], room: any) {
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
    normalizeWinTypeKey: (t: string) => t,
    measureDefaultPanelCount: (w: any) => Math.max(2, parseInt(w?.panelCount) || 2),
    projectOfferingLine: (o: any, qty: number) => ({ id: `l_${o.id}_${Math.random()}`, type: "offering", offeringId: o.id, offeringName: o.name, label: o.name, unit: o.unit, unitPrice: o.pricePerSqft, qty, price: o.pricePerSqft * qty }),
  };
  vm.createContext(ctx);
  vm.runInContext(
    ["smartOfferingRole", "smartCashierOfferings", "smartCashierOffering", "smartProjectRooms", "smartCashierDesiredLines", "smartSlidePanelCount", "smartSlideTier", "smartRoomFilmOfferingId", "syncSmartCashierServices"].map((n) => fnOf(html, n)).join(""),
    ctx,
  );
  return ctx;
}

const base = [
  { id: "film", direction: "smart", name: "Smart Film Install", unit: "sqft", pricePerSqft: 45 },
  { id: "zone_ru", direction: "smart", name: "Подключение зоны", unit: "zone", pricePerSqft: 50 },
  { id: "zone_en", direction: "smart", name: "Smart Film Zone Connection", unit: "zone", pricePerSqft: 60 },
  { id: "switch", direction: "smart", name: "Wall Switch", unit: "piece", pricePerSqft: 120, installerRatePerSqft: 25 },
  { id: "slide", direction: "smart", name: "Подключение слайд-окна / двери", unit: "piece", pricedByPanels: true, pricePerSqft: 0,
    panelTiers: { "2": { price: 200, pay: 50, material: 60 }, "4": { price: 400 } } },
];

const room = (windows: any[], system: any = {}) => ({
  id: "r1",
  name: "Office",
  windows,
  smartSystem: { zones: windows.length, areaSqft: 40, capacityW: 0, controlMode: "group", powerBlockNeeded: false, electricianNeeded: false, ...system },
});

test("the directory's English service is taken first; a project keeps the one it already uses", () => {
  const r = room([{ id: "w1", measureScope: "smart_film", offeringId: "film", qty: 1 }]);
  const ctx = world(base, r);
  const fresh: any = { measurements: { rooms: [r] }, extraServices: [] };
  ctx.syncSmartCashierServices(fresh);
  assert.equal(fresh.extraServices.find((l: any) => l.smartRole === "zone").offeringId, "zone_en");
  const old: any = { measurements: { rooms: [r] }, extraServices: [{ id: "x", offeringId: "zone_ru", smartAuto: true, smartRole: "zone", smartKey: "zone:zone_ru", unitPrice: 50, qty: 1 }] };
  ctx.syncSmartCashierServices(old);
  const zones = old.extraServices.filter((l: any) => l.smartRole === "zone");
  assert.equal(zones.length, 1);
  assert.equal(zones[0].offeringId, "zone_ru", "Ali's and Aviv's projects keep their services and totals");
});

test("an extra wall switch is one line when the room asks for it", () => {
  const r = room([{ id: "w1", measureScope: "smart_film", offeringId: "film", qty: 1 }], { wallSwitchNeeded: true });
  const ctx = world(base, r);
  const o: any = { measurements: { rooms: [r] }, extraServices: [] };
  ctx.syncSmartCashierServices(o);
  const sw = o.extraServices.find((l: any) => l.smartRole === "switch");
  assert.ok(sw);
  assert.equal(sw.qty, 1);
  assert.equal(sw.price, 120);
});

test("slide windows and doors add the slide service by number of panels, with the table's price, pay and material", () => {
  const r = room([
    { id: "w1", measureScope: "smart_film", offeringId: "film", qty: 1, winType: "sliding_window", panelCount: 2 },
    { id: "w2", measureScope: "smart_film", offeringId: "film", qty: 2, winType: "sliding_door", panelCount: 2 },
    { id: "w3", measureScope: "smart_film", offeringId: "film", qty: 1, winType: "sliding_door", panelCount: 4 },
    { id: "w4", measureScope: "smart_film", offeringId: "film", qty: 1, winType: "fixed" },
  ]);
  const ctx = world(base, r);
  const o: any = { measurements: { rooms: [r] }, extraServices: [] };
  ctx.syncSmartCashierServices(o);
  const slides = o.extraServices.filter((l: any) => l.smartRole === "slide");
  assert.equal(slides.length, 2);
  const two = slides.find((l: any) => l.smartPanels === 2);
  const four = slides.find((l: any) => l.smartPanels === 4);
  assert.equal(two.qty, 3);
  assert.equal(two.unitPrice, 200);
  assert.equal(two.price, 600);
  assert.equal(two.offeringInstallerRate, 50);
  assert.equal(two.offeringMaterialCost, 60);
  assert.equal(four.price, 400);
  assert.equal(four.offeringInstallerRate, 0, "an empty pay stays empty until the owner fills it in");
});

test("a panel count the owner has not priced yet is flagged, not guessed", () => {
  const ctx = world(base, room([]));
  assert.deepEqual({ ...ctx.smartSlideTier(base[4], 5) }, { price: 0, pay: 0, material: null, priced: false });
  assert.equal(ctx.smartSlideTier(base[4], 2).priced, true);
});

function kpWorld() {
  const ctx: any = {};
  vm.createContext(ctx);
  vm.runInContext(constOf(html, "SMART_KP_ELECTRIC_ROLES") + ["smartKpLineRole", "smartKpFoldLines", "smartKpFoldItems"].map((n) => fnOf(html, n)).join(""), ctx);
  return ctx;
}

test("the client's KP: block and wiring are one «Electrical Installation», silicone is not listed", () => {
  const ctx = kpWorld();
  const item = (key: string, role: string, price: number) => ({ title_en: key, line_price: price, quantity: 1, dynamic_fields: { project_line_key: key, offering_id: key, ...(role ? { smart_role: role } : {}) } });
  const items = ctx.smartKpFoldItems([item("film", "", 4200), item("zone", "zone", 100), item("block", "power", 300), item("sil", "silicone", 0), item("wire", "electric", 300), item("switch", "switch", 120)]);
  assert.deepEqual([...items.map((i: any) => i.title_en)], ["film", "zone", "Electrical Installation", "switch"]);
  const electric = items[2];
  assert.equal(electric.line_price, 600);
  assert.deepEqual({ ...electric.dynamic_fields.project_line_amounts }, { block: 300, wire: 300 });
  const total = items.reduce((s: number, i: any) => s + i.line_price, 0);
  assert.equal(total, 4200 + 100 + 600 + 120, "the KP total does not change");
});

test("the manager's preview folds the same way", () => {
  const ctx = kpWorld();
  const line = (key: string, role: string, price: number) => ({ key, name: key, kind: "quantity", price, sources: [{ smartRole: role }] });
  const lines = ctx.smartKpFoldLines([{ key: "film", kind: "windows", price: 4200, sources: [] }, line("block", "power", 300), line("sil", "silicone", 0), line("wire", "electric", 300)]);
  assert.equal(lines.length, 2);
  assert.equal(lines[1].name, "Электромонтаж");
  assert.equal(lines[1].price, 600);
  assert.equal(lines[1].parts.length, 2);
});

test("a signed «Electrical Installation» returns to the block and wiring lines in their KP shares", () => {
  const ctx: any = { projectServiceGroups: () => [{ id: "block" }, { id: "wire" }, { id: "film", windows: [] }] };
  vm.createContext(ctx);
  vm.runInContext(fnOf(stages, "projectSignedProposalAmounts"), ctx);
  const amounts = ctx.projectSignedProposalAmounts({}, [
    { line_price: 4200, dynamic_fields: { project_line_key: "film" } },
    { line_price: 660, dynamic_fields: { project_line_amounts: { block: 300, wire: 300 } } },
  ]);
  assert.deepEqual({ ...amounts }, { film: 4200, block: 330, wire: 330 });
});

test("the directory edits the slide table; the estimate explains its sums", () => {
  assert.match(html, /function serviceOfferingPanelTiersEditorHtml\(offering\)/);
  assert.match(html, /field === 'panelTier'/);
  assert.match(html, /function projectEstimateCostBreakdown\(o, pss\)/);
  assert.match(html, /доля этого проекта в выручке месяца/);
});
