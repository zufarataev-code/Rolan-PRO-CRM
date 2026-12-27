import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";

// Owner, 2026-12-26: «я добавил, назначил замеры, у меня пишет этап КП. Как КП, когда этап — замер? У нас после
// внесения замера этап КП». «Режим наладки» lifted the check of the sizes together with the block, so a booked
// visit read as a finished measurement. The whole CRM script runs here: the stage bar, the percent, the ring of the
// cabinet and the next step are the ones the project's page shows.

const source = composeEngineSource();
const script = new vm.Script(source);
type Row = Record<string, unknown>;
type Project = {
  status: string; stagePct: number; stageDone: number;
  stages: Array<{ label: string; state: string }>;
  next: { title: string; sub?: string } | null;
};
type Data = Row & { orders: Array<Row & { id: string }>; settings: Row; proposals: unknown[] };

const demo = runCrmEngine<Data>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

const PAST = "2026-01-10T17:00:00.000Z";
const typicalWindow = (extra: Row = {}) => ({ id: "w1", name: "Окно 1", width: 1016, height: 1778, qty: 1, catalogId: "", offeringId: "film", measureScope: "solar_film", sizePlaceholder: { width: true, height: true }, ...extra });
const rooms = (...windows: Row[]) => ({ rooms: [{ id: "r1", name: "Гостиная", windows }] });

/** One project of the demo workspace, made the way the «Новый проект» form makes it. */
function workspace(order: Row, testing = true) {
  const data = JSON.parse(JSON.stringify(demo)) as Data;
  const base = data.orders[0];
  data.settings.testingMode = { on: testing };
  data.settings.importMode = { on: false };
  data.settings.serviceOfferings = [
    { id: "film", name: "Солнцезащитная", unit: "sqft", serviceType: "solar_film", pricePerSqft: 20, active: true },
    { id: "privacy", name: "Приватная", unit: "sqft", serviceType: "privacy_film", pricePerSqft: 20, active: true },
    { id: "zone", name: "Зона", unit: "zone", serviceType: "smart_film", pricePerSqft: 50, active: true },
  ];
  data.proposals = [];
  data.orders = [{
    id: base.id, number: "R-1", clientId: base.clientId, managerId: base.managerId, measurerId: "u_z1", createdAt: PAST,
    status: "new", serviceType: "", serviceTypes: ["solar_film"], offeringIds: ["film"], offeringUnits: { film: "sqft" },
    measurements: { rooms: [] }, extraServices: [], payments: [], paid: 0, paymentTerms: "deposit_before_work", timeline: [], ...order,
  }];
  return data;
}
function project(order: Row, testing = true) {
  const data = workspace(order, testing);
  const result = runCrmEngine<{ project: Project }>(data, { legacyUserIds: ["u_o1"], role: "owner" }, { model: "project", projectId: data.orders[0].id }, script).project;
  return { ...result, current: result.stages.find((stage) => stage.state === "current")?.label };
}
const kanbanNext = (order: Row, testing = true) => {
  const probe = new vm.Script(`${source}\ncrmShellRun = function (input) { db = JSON.parse(input).payload; migrateSchema(); state.currentUserId = 'u_o1'; return JSON.stringify({ next: projectKanbanNextStatus(db.orders[0]), blocks: orderMeasurementCompletionIssues(db.orders[0]) }); };`);
  return runCrmEngine<{ next: string; blocks: string[] }>(workspace(order, testing), { legacyUserIds: ["u_o1"], role: "owner" }, { model: "overview" }, probe);
};

const booked = { status: "measurement_scheduled", measurementAt: PAST };

test("a booked measurement stays «Замер» until sizes are entered, with the blocks lifted too", () => {
  for (const measurements of [{ rooms: [] }, rooms(typicalWindow())]) {
    const open = project({ ...booked, measurements });
    assert.equal(open.status, "Замер назначен");
    assert.equal(open.current, "Замер");
    assert.ok(open.stageDone <= 2, "the ring does not count the measurement as passed");
    assert.doesNotMatch(open.next?.title ?? "", /КП/);
    assert.deepEqual(open.stages, project({ ...booked, measurements }, false).stages, "the same bar with the mode off");
  }
  // The visit is not over, so the board's arrow leads to finishing it — and nothing is blocked on the way.
  assert.deepEqual(kanbanNext({ ...booked }), { next: "measurement_done", blocks: [] });
});

test("a project whose services need sizes asks for the measurement, not for the КП", () => {
  const fresh = project({});
  assert.equal(fresh.current, "Замер");
  assert.equal(fresh.next?.title, "Замер: выезд замерщика или размеры сейчас");
  assert.equal(kanbanNext({}).next, "consultation_scheduled");
});

test("sizes entered take the project to «КП» on every screen", () => {
  const measured = { ...booked, measurements: rooms(typicalWindow({ width: 900, height: 1500, sizePlaceholder: undefined })) };
  const ready = project(measured);
  assert.equal(ready.current, "КП");
  assert.equal(ready.next?.title, "Расчёт готов → КП");
  assert.match(ready.next?.sub ?? "", /Размеры внесены/);
  assert.equal(kanbanNext(measured).next, "proposal_sent");
  assert.ok(ready.stagePct > project(booked).stagePct);
  // With the mode off a window without a film is still unfinished, as before.
  assert.equal(project(measured, false).current, "Замер");
});

test("a size that was changed counts even when the «typical» mark stayed; an untouched side does not", () => {
  const at = (extra: Row) => project({ ...booked, measurements: rooms(typicalWindow(extra)) }).current;
  assert.equal(at({ width: 457.2, height: 762 }), "КП");
  assert.equal(at({ width: 900, sizePlaceholder: { height: true } }), "Замер", "only the width was typed");
});

test("services without sizes go to «КП» without a measurement", () => {
  const zones = project({ serviceTypes: ["smart_film"], offeringIds: ["zone"], offeringUnits: { zone: "zone" }, extraServices: [{ id: "l1", type: "offering", offeringId: "zone", serviceType: "smart_film", label: "Зона", unit: "zone", qty: 2, unitPrice: 50, price: 100 }] });
  assert.equal(zones.current, "КП");
  assert.match(zones.next?.sub ?? "", /Замер не нужен/);
});

test("a typed total area is a size only for a service without film", () => {
  const quick = (line: Row = {}, order: Row = {}) => project({ offeringMeasurementModes: { film: "quick" }, extraServices: [{ id: "q1", quickProjectLine: true, offeringId: "film", serviceType: "solar_film", unit: "sqft", measurementMode: "quick", qty: 120, unitPrice: 20, price: 2400, ...line }], ...order }).current;
  // Owner, 2026-12-18: «метраж без замеров нельзя отправить» — the КП would be refused, so the stage does not offer it.
  assert.equal(quick(), "Замер");
  assert.equal(quick({ noFilm: true }), "КП");
  assert.equal(quick({ noFilm: true, qty: 0 }), "Замер");
  assert.equal(quick({ noFilm: true }, { offeringIds: ["film", "privacy"], offeringUnits: { film: "sqft", privacy: "sqft" }, serviceTypes: ["solar_film", "privacy_film"] }), "Замер", "the second service still waits for its sizes");
  // One service measured by windows, the other by its own area: both have sizes.
  const mixed = { offeringIds: ["film", "privacy"], offeringUnits: { film: "sqft", privacy: "sqft" }, serviceTypes: ["solar_film", "privacy_film"], offeringMeasurementModes: { privacy: "quick" }, measurements: rooms(typicalWindow({ width: 900, height: 1200, sizePlaceholder: undefined })) };
  assert.equal(quick({ offeringId: "privacy", serviceType: "privacy_film", noFilm: true }, mixed), "КП");
  assert.equal(quick({ offeringId: "privacy", serviceType: "privacy_film", noFilm: true, qty: 0 }, mixed), "Замер");
});

test("a finished measurement is not reopened by a service left without a window; one without sizes is", () => {
  const done = { status: "measurement_done", serviceTypes: ["solar_film", "privacy_film"], offeringIds: ["film", "privacy"], offeringUnits: { film: "sqft", privacy: "sqft" } };
  assert.equal(project({ ...done, measurements: rooms(typicalWindow({ width: 900, sizePlaceholder: undefined })) }).next?.title, "Расчёт готов → КП");
  const empty = project({ ...done, measurements: rooms(typicalWindow()) });
  assert.equal(empty.next?.title, "Дополнить замер");
  assert.match(empty.next?.sub ?? "", /внесите ширину и высоту/);
});

test("money received keeps its shortcut: the bar and the step agree", () => {
  const paid = project({ ...booked, extraServices: [{ id: "c1", type: "custom", label: "Работа", qty: 1, price: 1000, unitPrice: 1000 }], paid: 1000, depositReceived: true, payments: [{ id: "p1", amount: 1000, at: PAST, method: "cash" }] });
  assert.equal(paid.next?.title, "Оплачено → к монтажу");
  assert.equal(paid.current, "КП");
});
