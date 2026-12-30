import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-28: a tap on the stage «Замер» opens the card with the sizes already entered; with none it offers
// «Добавить размеры», and only that button opens the measurement window.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const handedIn = ["measurementHandedInAt", "measurementDropStaleHandIn"].map((name) => { const a = legacy.indexOf(`function ${name}(`); return legacy.slice(a, legacy.indexOf("\n}\n", a) + 3); }).join("");
const slice = (from: string, to: string) => stages.slice(stages.indexOf(from), stages.indexOf(to, stages.indexOf(from)));

function open(role: string, order: any, extra: any = {}) {
  const user = { id: role === "measurer" ? "m1" : role, role, name: role };
  const ctx: any = vm.createContext({
    state: { currentUserId: user.id, modal: null },
    db: { settings: { inputUnits: "inches" } },
    PROJECT_PRE_PROPOSAL_STATUSES: ["new", "consultation_scheduled", "measurement_scheduled"],
    currentUser: () => user, getUser: (id: string) => (id === "m1" ? { id, name: "Тестовый замерщик" } : null),
    getOrder: () => order, getClient: () => ({ name: "Тестовый клиент" }), orderAddress: () => "1 Test St",
    orderUserCanAccess: () => true, orderUserCanManage: (u: any) => ["owner", "manager"].includes(u.role),
    orderUserCanMeasure: (o: any, u: any) => u.role === "measurer" && o.measurerId === u.id,
    academyEsc: (value: unknown) => String(value ?? ""), fmtDateTime: (value: string) => `date ${value}`,
    measureAllWindows: (o: any) => (o.windows || []).map((win: any) => ({ room: { id: "r", name: "Зал" }, win })),
    windowSizeEntered: (w: any) => !w.sizePlaceholder,
    projectSizesData: (o: any) => ({ rows: o.windows, rooms: [], composition: [], unit: "in", qty: 1, area: 10, excludedArea: 0, place: "" }),
    projectWindowsWord: () => "окно", render: () => {}, save: () => {}, ...extra,
  });
  vm.runInContext(slice("function projectSizesOrder(orderId) {", "/** The sheet of the file:"), ctx);
  vm.runInContext(handedIn, ctx);
  vm.runInContext(stages.slice(stages.indexOf("function measureVisit(o)")), ctx);
  ctx.openProjectMeasureStage(order.id);
  return ctx;
}
const booked = (extra: any = {}) => ({ id: "o1", number: "R-1", status: "measurement_scheduled", measurerId: "m1", measurementAt: "2027-01-05T18:00:00.000Z", measurementAcceptedAt: "x", timeline: [], windows: [], ...extra });
const actions = (html: string) => [...html.matchAll(/data-measure-stage-action="(\w+)"/g)].map((m) => m[1]);

test("with no sizes the stage offers «Добавить размеры», and only that button opens the window", () => {
  for (const role of ["owner", "manager", "measurer"]) {
    const html = open(role, booked({ measureVisit: { startedAt: "2027-01-05T18:00:00.000Z" } })).state.modal;
    assert.match(html, /data-measure-stage="empty"/, role);
    assert.match(html, /Размеров пока нет/, role);
    assert.match(html, /class="btn-primary" data-measure-stage-action="sizes" onclick="openManagerMeasureModal\('o1'\)">📐 Добавить размеры/, role);
    assert.match(html, /Тестовый замерщик/);
  }
});

test("a window with only a typical size still counts as no sizes", () => {
  const html = open("manager", booked({ windows: [{ width: 40, height: 70, sizePlaceholder: { width: true } }] })).state.modal;
  assert.match(html, /data-measure-stage="empty"/);
  assert.match(html, /Окон добавлено: 1/);
});

test("entered sizes are shown with a button to change them", () => {
  const html = open("manager", booked({ windows: [{ width: 40, height: 70 }] })).state.modal;
  assert.match(html, /data-measure-stage="sizes"/);
  assert.match(html, /<h3>Замер · R-1/);
  assert.match(html, /Изменить или добавить/);
  assert.doesNotMatch(html, /Размеров пока нет/);
});

test("the person on the visit is asked for «Я на объекте» first; a manager can book the visit", () => {
  assert.deepEqual(actions(open("measurer", booked()).state.modal), ["arrive", "sizes"]);
  assert.deepEqual(actions(open("owner", booked()).state.modal), ["arrive", "sizes", "book"]);
  assert.deepEqual(actions(open("manager", booked()).state.modal), ["sizes", "book"]);
  assert.match(open("manager", booked({ status: "new", measurementAt: null, measurerId: null })).state.modal, /📅 Назначить выезд/);
  assert.deepEqual(actions(open("manager", booked({ status: "proposal_accepted" })).state.modal), ["sizes"]);
  const order: any = booked();
  const ctx = open("measurer", order);
  ctx.measureVisitStart("o1");
  ctx.openProjectMeasureStage("o1");
  assert.deepEqual(actions(ctx.state.modal), ["sizes"]);
});

test("«Определить на замере» leaves the office only the measurer's visit", () => {
  assert.deepEqual(actions(open("manager", booked(), { projectFilmDecidedOnMeasure: () => true }).state.modal), ["book"]);
});

test("the stage line and the manager's waiting cards open this card, the installer keeps the work order", () => {
  const bar = legacy.slice(legacy.indexOf("function renderOrderCleanProgress(o) {"));
  assert.match(bar, /color: neon\('measure', '#0891b2'\), onclick: canMeasure \? `openProjectMeasureStage\('\$\{o\.id\}'\)` : `openWorkOrder\('\$\{o\.id\}'\)`/);
  const primary = legacy.slice(legacy.indexOf("function orderPrimaryNextAction(o) {"), legacy.indexOf("function measurerOrderPrimaryAction(o) {"));
  // Assign the measurer, he is at the address, waiting for him to accept, accepted, measuring.
  assert.equal(primary.match(/openProjectMeasureStage/g)?.length, 5);
  assert.doesNotMatch(primary, /openMeasurerV25ForOrder/);
});

test("the project feed does not repeat the visit card's step", () => {
  assert.match(slice("function projectFeedHtml(o, c, u, ctx) {", "\n}\n"), /if \(visitOnTop\) ctx = \{ \.\.\.ctx, primary: null \};/);
});
