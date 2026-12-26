import assert from "node:assert/strict";
import test from "node:test";

import { MCP_TOOLS } from "@/lib/mcp/tools";

import { planEditWindow, planSetFilm } from "./crm-project-manager";

// Owner's project R-261223-502, 2026-12-24: Madico SafetyShield 14 mil was put on the windows through the
// connector, but the service line stayed «Смарт плёнка» at $18/sq ft. A film of another direction must move the
// window there, under that direction's service and price, as the CRM card does. Test data only.

type Row = Record<string, any>;

const inch = 25.4;
const smartWin = (id: string, w: number, h: number, qty: number, extra: Row = {}) => ({
  id, name: id, width: w * inch, height: h * inch, qty, winType: "picture",
  measureScope: "smart_film", offeringId: "s_smart", offeringName: "Смарт плёнка", pricePerSqft: 18, offeringInstallerRate: 5,
  catalogId: "f_smart", filmType: "Smart · PDLC", ...extra,
});

const workspace = (order: Row = {}, settings: Row = {}): Row => ({
  users: [{ id: "u_o1", name: "Owner", role: "owner" }, { id: "u_m1", name: "Manager", role: "manager" }],
  settings: {
    catalog: [
      { id: "f_smart", brand: "Test Smart", model: "PDLC White", category: "smart", retailPerSqft: 30 },
      { id: "f_smart2", brand: "Test Smart", model: "PDLC Grey", category: "smart", retailPerSqft: 32 },
      { id: "f_safety", brand: "Test Safety", model: "Shield 14 mil", category: "protective", retailPerSqft: 9 },
      { id: "f_safety8", brand: "Test Safety", model: "Shield 8 mil", category: "protective", retailPerSqft: 7 },
      { id: "f_both", brand: "Test Both", model: "Frost Smart", category: "decorative", extraCategories: ["smart"] },
      { id: "f_deco", brand: "Test Deco", model: "Dots", category: "decorative" },
    ],
    serviceOfferings: [
      { id: "s_smart", name: "Смарт плёнка", direction: "smart", unit: "sqft", pricePerSqft: 18, installerRatePerSqft: 5, filmIds: ["f_smart", "f_smart2"] },
      { id: "s_draft", name: "Новая услуга", direction: "protective", unit: "sqft", filmIds: ["f_safety"] },
      { id: "s_silicone", name: "Силикон", direction: "protective", unit: "sqft", noFilm: true, pricePerSqft: 2 },
      { id: "s_safety", name: "Защитная плёнка 14 mil", direction: "protective", unit: "sqft", pricePerSqft: 11, installerRatePerSqft: 3, materialCostPerUnit: 2.5, filmIds: ["f_safety"], sort: 2 },
      { id: "s_safety_all", name: "Защитная плёнка", direction: "protective", unit: "sqft", pricePerSqft: 10, installerRatePerSqft: 3, sort: 3 },
      { id: "s_zone", name: "Подключение зоны", direction: "smart", unit: "zone", pricePerSqft: 25 },
      ...(settings.extraOfferings || []),
    ],
  },
  clients: [{ id: "c1", firstName: "Test", name: "Test Client", phone: "(555) 555-0101" }],
  orders: [
    {
      id: "o1",
      number: "R-000000-001",
      clientId: "c1",
      status: "measurement_done",
      managerId: "u_m1",
      serviceType: "smart_film",
      serviceTypes: ["smart_film"],
      offeringIds: ["s_smart"],
      offeringUnits: { s_smart: "sqft" },
      measurements: {
        rooms: [
          { id: "r1", name: "Гостиная", windows: [smartWin("w1", 60, 80, 2), smartWin("w2", 30, 40, 1)] },
          { id: "r2", name: "Спальня", windows: [smartWin("w3", 36, 48, 3)] },
        ],
      },
      timeline: [],
      ...order,
    },
  ],
  archivedOrders: [],
  proposals: [],
});

const input = { scope: null, source: "claude" };
const NOW = new Date("2026-12-24T19:00:00.000Z");
const orderOf = (payload: Row) => payload.orders[0];
const windowsOf = (payload: Row) => orderOf(payload).measurements.rooms.flatMap((room: Row) => room.windows);

test("a safety film on a Smart project moves every window to the safety service and its price", () => {
  const plan = planSetFilm(workspace(), { project: "R-000000-001", film: "Shield 14 mil" }, input, NOW);
  assert.ok(plan.ok && plan.changed && plan.payload, plan.ok ? "" : plan.message);
  if (!plan.ok || !plan.payload) return;
  for (const item of windowsOf(plan.payload)) {
    assert.equal(item.catalogId, "f_safety");
    assert.equal(item.measureScope, "protective_film", "the window leaves «Смарт плёнка»");
    assert.equal(item.offeringId, "s_safety", "the first service of the direction that sells this film, never a draft or a no-film service");
    assert.equal(item.offeringName, "Защитная плёнка 14 mil");
    assert.equal(item.pricePerSqft, 11, "the price is the new service's, not the Smart $18");
    assert.equal(item.offeringInstallerRate, 3);
    assert.equal(item.offeringMaterialCost, 2.5);
    assert.equal(item.filmFrom, "project");
  }
  const order = orderOf(plan.payload);
  assert.ok(order.offeringIds.includes("s_safety"));
  assert.equal(order.offeringUnits.s_safety, "sqft");
  assert.ok(order.serviceTypes.includes("protective_film"));
  assert.equal(order.projectFilmByScope.protective_film, "f_safety");
  assert.equal(order.projectFilmByScope.smart_film, undefined, "the Smart direction does not get a safety film as its project film");
  assert.match(order.timeline.at(-1).note, /3 окн\. перенесено в «Защитная плёнка», услуга «Защитная плёнка 14 mil» \$11\/кв\. фт/);
  assert.deepEqual((plan.detail as Row).moved, [{ windows: 3, direction: "protective_film", service: "Защитная плёнка 14 mil", price_per_sqft: 11 }]);
  assert.equal(order.projectEstimateApprovedAt ?? null, null, "the estimate is opened again");
});

test("a service without linked films sells every film of its direction", () => {
  const plan = planSetFilm(workspace(), { project: "R-000000-001", film: "Shield 8 mil", room: "Спальня" }, input, NOW);
  assert.ok(plan.ok && plan.payload, plan.ok ? "" : plan.message);
  if (!plan.ok || !plan.payload) return;
  const [w1, w2, w3] = windowsOf(plan.payload);
  assert.equal(w3.offeringId, "s_safety_all");
  assert.equal(w3.pricePerSqft, 10);
  assert.equal(w3.measureScope, "protective_film");
  assert.equal(w1.offeringId, "s_smart", "windows of other rooms stay as they were");
  assert.equal(w2.measureScope, "smart_film");
});

test("a film that no service of its direction sells is refused and nothing changes", () => {
  const plan = planSetFilm(workspace(), { project: "R-000000-001", film: "Dots" }, input, NOW);
  assert.ok(!plan.ok);
  if (plan.ok) return;
  assert.equal(plan.code, "invalid_payload");
  assert.match(plan.message, /no service of that direction sells it/);
  const one = planEditWindow(workspace(), { project: "R-000000-001", op: "change", window: "w1", film: "Dots" }, input, NOW);
  assert.ok(!one.ok);
});

test("a film of the window's own direction, or placed «также в» it, changes only the film", () => {
  for (const film of ["PDLC Grey", "Frost Smart"]) {
    const plan = planSetFilm(workspace(), { project: "R-000000-001", film, windows: ["w2"] }, input, NOW);
    assert.ok(plan.ok && plan.payload, plan.ok ? "" : plan.message);
    if (!plan.ok || !plan.payload) return;
    const w2 = windowsOf(plan.payload)[1];
    assert.equal(w2.measureScope, "smart_film");
    assert.equal(w2.offeringId, "s_smart");
    assert.equal(w2.pricePerSqft, 18);
    assert.deepEqual((plan.detail as Row).moved, []);
    assert.deepEqual(orderOf(plan.payload).serviceTypes, ["smart_film"]);
  }
});

test("dry_run shows the move and writes nothing", () => {
  const before = workspace();
  const plan = planSetFilm(before, { project: "R-000000-001", film: "Shield 14 mil", dry_run: true }, input, NOW);
  assert.ok(plan.ok && !plan.changed && !plan.payload);
  if (!plan.ok) return;
  assert.equal((plan.detail as Row).moved[0].service, "Защитная плёнка 14 mil");
  assert.ok(windowsOf(before).every((item: Row) => item.offeringId === "s_smart" && item.measureScope === "smart_film"));
});

test("edit_crm_project_window: a new or changed window with a film of another direction moves there", () => {
  const change = planEditWindow(workspace(), { project: "R-000000-001", op: "change", window: "w1", film: "Shield 14 mil" }, input, NOW);
  assert.ok(change.ok && change.payload, change.ok ? "" : change.message);
  if (!change.ok || !change.payload) return;
  const [w1, w2] = windowsOf(change.payload);
  assert.equal(w1.measureScope, "protective_film");
  assert.equal(w1.offeringId, "s_safety");
  assert.equal(w1.pricePerSqft, 11);
  assert.equal(w2.offeringId, "s_smart", "only the window named moves");
  assert.equal((change.detail as Row).moved_to.service, "Защитная плёнка 14 mil");
  assert.equal((change.detail as Row).film_warning, undefined);

  const add = planEditWindow(workspace(), { project: "R-000000-001", op: "add", room: "Кухня", width_in: 40, height_in: 50, qty: 1, film: "Shield 14 mil" }, input, NOW);
  assert.ok(add.ok && add.payload, add.ok ? "" : add.message);
  if (!add.ok || !add.payload) return;
  const kitchen = orderOf(add.payload).measurements.rooms.find((room: Row) => room.name === "Кухня").windows[0];
  assert.equal(kitchen.measureScope, "protective_film");
  assert.equal(kitchen.offeringId, "s_safety");
  assert.match(orderOf(add.payload).timeline.at(-1).note, /перенесено в «Защитная плёнка»/);
});

test("a French door moving into Smart becomes a picture window, which Smart allows", () => {
  const order = {
    serviceType: "protective_film",
    serviceTypes: ["protective_film"],
    measurements: { rooms: [{ id: "r1", name: "Холл", windows: [{ id: "d1", name: "d1", width: 36 * inch, height: 80 * inch, qty: 1, winType: "french_door_double", frenchCols: 2, frenchRows: 3, measureScope: "protective_film" }] }] },
  };
  const plan = planSetFilm(workspace(order), { project: "R-000000-001", film: "PDLC White" }, input, NOW);
  assert.ok(plan.ok && plan.payload, plan.ok ? "" : plan.message);
  if (!plan.ok || !plan.payload) return;
  const door = windowsOf(plan.payload)[0];
  assert.equal(door.measureScope, "smart_film");
  assert.equal(door.winType, "picture");
  assert.equal(door.frenchCols, undefined);
  assert.equal(door.offeringId, "s_smart");
  assert.equal(door.pricePerSqft, 18);
});

test("the tool tells the assistant that a film of another direction moves the windows", () => {
  const tool = MCP_TOOLS.find((item) => item.name === "set_crm_project_film");
  assert.ok(tool);
  assert.match(tool!.description, /moves the windows to that direction/);
  assert.doesNotMatch(tool!.description, /the price comes from the catalog/);
});
