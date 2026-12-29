import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const handedIn = ["measurementHandedInAt", "measurementDropStaleHandIn"].map((name) => { const a = legacy.indexOf(`function ${name}(`); return legacy.slice(a, legacy.indexOf("\n}\n", a) + 3); }).join("");

function context(user: any, order: any) {
  const notices: any[] = [];
  const ctx: any = vm.createContext({
    state: { currentUserId: user.id },
    currentUser: () => user,
    getOrder: () => order,
    save: () => {},
    render: () => {},
    academyEsc: (value: string) => String(value),
    pushInAppNotification: (...args: any[]) => notices.push(args),
    notices,
  });
  vm.runInContext(handedIn, ctx);
  vm.runInContext(stages.slice(stages.indexOf("function measureVisit(o)")), ctx);
  return ctx;
}

test("«Начал» stamps the visit, accepts the task and notifies the manager", () => {
  const order: any = { id: "o1", number: "R-1", status: "measurement_scheduled", measurerId: "m1", managerId: "mg1", timeline: [] };
  const ctx = context({ id: "m1", role: "measurer", name: "Timur" }, order);
  ctx.measureVisitStart("o1");
  assert.ok(order.measureVisit.startedAt);
  assert.ok(order.measurementAcceptedAt);
  assert.equal(order.timeline.at(-1).key, "measure_visit_started");
  assert.equal(ctx.notices.length, 1);
  const first = order.measureVisit.startedAt;
  ctx.measureVisitStart("o1");
  assert.equal(order.measureVisit.startedAt, first, "a second tap does not restart the clock");
});

test("«Закончил» records the time on site", () => {
  const order: any = { id: "o1", status: "measurement_scheduled", measurerId: "m1", timeline: [], measureVisit: { startedAt: new Date(Date.now() - 47 * 60000).toISOString() } };
  const ctx = context({ id: "m1", role: "measurer" }, order);
  ctx.measureVisitFinish(order);
  assert.ok(order.measureVisit.finishedAt);
  assert.ok(order.measureVisit.minutes >= 46 && order.measureVisit.minutes <= 48);
  assert.match(order.timeline.at(-1).note, /на объекте 4\d мин/);
  assert.equal(ctx.measureVisitDurationText(95), "1 ч 35 мин");
});

test("only the assigned measurer, a manager or the owner can start; not another measurer", () => {
  const order: any = { id: "o1", status: "measurement_scheduled", measurerId: "m1", timeline: [] };
  const ctx = context({ id: "m2", role: "measurer" }, order);
  ctx.measureVisitStart("o1");
  assert.equal(order.measureVisit, undefined);
  assert.equal(ctx.measureVisitBarHtml(order), "");
});

test("the visit buttons sit in the measurement footer and in the measurer's card", () => {
  assert.match(legacy, /measureVisitBarHtml\(o\)/);
  assert.match(legacy, /✓ Сдать замер/);
  assert.match(legacy, /title: 'Я на объекте'/);
  assert.equal((legacy.match(/measureVisitFinish\(o\)/g) || []).length, 3, "every hand-in path stamps the end");
  assert.match(legacy, /measureVisitStartTicker\(oid\)/);
  assert.match(stages, /▶ Я на объекте — начал замер/);
});

test("a visit left open for 3+ hours is flagged to the measurer", () => {
  const order: any = { id: "o1", status: "measurement_scheduled", measurerId: "m1", timeline: [], measureVisit: { startedAt: new Date(Date.now() - 200 * 60000).toISOString() } };
  const ctx = context({ id: "m1", role: "measurer" }, order);
  assert.match(ctx.measureVisitBarHtml(order), /если уехали, нажмите «Закончил»/);
});

test("the top project card exposes the site's contact and independent check-in/out", () => {
  const order: any = { id: "o1", number: "R-1", status: "measurement_scheduled", measurementAt: new Date().toISOString(), measurerId: "m1", timeline: [], measurements: {rooms: []} };
  const ctx = context({ id: "m1", role: "measurer" }, order);
  ctx.projectSiteInfo = () => ({ contactName: "Site Contact", contactPhone: "+1 (310) 555-0101" });
  const client = {name: "Customer", phone: "+1 310 555 0102"};
  let card = ctx.measureVisitCardHtml(order, client);
  assert.match(card, /Site Contact/);
  assert.match(card, /tel:\+13105550101/);
  assert.match(card, /data-visit-project-action="arrive" onclick="measureVisitStart/);
  // Owner, 2026-12-28: arrival comes before the sizes and never waits for «Выехал».
  assert.match(card, /📍 Я на объекте/);
  assert.match(card, /data-visit-project-action="depart" onclick="measureVisitDepart/);
  assert.doesNotMatch(card, /data-visit-project-action="(measure|finish)"/, "the measurement opens only after arrival");
  ctx.measureVisitCheckOut("o1");
  assert.equal(order.measureVisit, undefined, "cannot finish before arriving");
  ctx.measureVisitStart("o1");
  card = ctx.measureVisitCardHtml(order, client);
  assert.equal(order.measureVisit.enRouteAt, undefined, "«Выехал» was never pressed");
  assert.doesNotMatch(card, /data-visit-project-action="(arrive|depart)"/);
  assert.match(card, /✓ На объекте с/);
  assert.match(card, /data-visit-project-action="measure" onclick="openMeasurerV25ForOrder/, "a separate button opens the measurement");
  assert.match(card, /📐 Внести замер/);
  assert.match(card, /data-visit-project-action="finish" onclick="measureVisitCheckOut/);
  ctx.measureVisitCheckOut("o1");
  const stamp = order.measureVisit.finishedAt;
  ctx.measureVisitCheckOut("o1");
  assert.equal(order.measureVisit.finishedAt, stamp);
  assert.equal(order.status, "measurement_scheduled", "check-out does not claim the dimensions were handed in");
  assert.equal(order.measurements.rooms.length, 0);
  assert.equal(order.timeline.filter((x: any) => x.key === "measure_visit_finished").length, 1);
  card = ctx.measureVisitCardHtml(order, client);
  assert.doesNotMatch(card, /data-visit-project-action="finish"/);
  assert.match(card, /Выезд закончен в .* замер ещё не сдан/);
  assert.match(card, /data-visit-project-action="measure"/, "the sizes can still be entered and handed in");
  const reopened = ctx.measureVisitBarHtml(order);
  assert.match(reopened, /✓ Выезд закончен/);
  assert.match(reopened, /замер ещё не сдан/);
  assert.doesNotMatch(reopened, /Замер закончен/);
  assert.equal(order.measurementDoneAt, undefined);
  ctx.measureVisitFinish(order); // Hand-in after a physical checkout must preserve the first stamp.
  assert.equal(order.measureVisit.finishedAt, stamp);
  assert.equal(order.timeline.filter((x: any) => x.key === "measure_visit_finished").length, 1);
  assert.equal(context({ id: "other", role: "measurer" }, order).measureVisitCardHtml(order, client), "");
  assert.equal(context({ id: "manager", role: "manager" }, order).measureVisitCardHtml(order, client), "");
  assert.match(context({ id: "owner", role: "owner" }, order).measureVisitCardHtml(order, client), /Выезд на замер/);
  assert.match(legacy, /measureVisitCardHtml\(o, c\)/);
});

test("returning from measurements explicitly reopens the same project's full card without completing it", () => {
  const extract = (name: string) => {
    const at = legacy.indexOf("function " + name + "(");
    return legacy.slice(at, legacy.indexOf("\n}\n", at) + 3);
  };
  const order = { id: "o1", status: "measurement_scheduled" };
  const ctx: any = vm.createContext({
    state: {modal: "old measure", _directionWindow: {oid: "o1"}, view: "calendar"},
    getOrder: () => order, currentUser: () => ({id: "m1", role: "measurer"}),
    orderUserCanAccess: () => true, orderIsHistoricalDraft: () => false,
    openOrder: (id: string) => {ctx.state.openOrderId = id; ctx.state.view = "orderDetails";},
    save: () => {}, measureVisitStartTicker: () => {},
  });
  vm.runInContext(extract("openProjectCardFromVisit") + "\n" + extract("managerMeasureBackToProject"), ctx);
  ctx.managerMeasureBackToProject("o1");
  assert.equal(ctx.state.modal, null);
  assert.equal(ctx.state.view, "orderDetails");
  assert.equal(ctx.state.openOrderId, "o1");
  assert.equal(order.status, "measurement_scheduled");
  assert.match(legacy, /data-measure-back-project/);
  assert.match(legacy, /openProjectCardFromVisit\('\$\{order.id\}'\)/);
});

test("the return button is outside the legacy header which the active mm-v2 screen hides", () => {
  const start = legacy.indexOf("function renderManagerMeasureModal(oid)");
  const modal = legacy.slice(start, legacy.indexOf("function openManagerMeasureModal", start));
  assert.ok(modal.indexOf('class="measure-visit-returnbar"') >= 0);
  assert.ok(modal.indexOf('data-measure-back-project') < modal.indexOf('class="manager-measure-header"'));
  assert.match(modal, /!clientSizes && !measurementHandedInAt\(o\) \? 'Сдать замер' : 'Сформировать КП'/);
});

test("submission after checkout preserves the checkout time; submit-first also ends a running visit", () => {
  const at = legacy.indexOf("function completeManagerMeasurement(oid, backdateDay)");
  const complete = legacy.slice(at, legacy.indexOf("\n}\n", at) + 3);
  for (const checkedOut of [true, false]) {
    const order: any = { id: "o1", status: "measurement_scheduled", measurerId: "m1", timeline: [], measurements: {rooms: []} };
    const ctx: any = context({id: "m1", role: "measurer"}, order);
    let missing = ["Add a window"];
    ctx.document = {getElementById: () => null, querySelectorAll: () => []};
    ctx.alert = () => {};
    ctx.measureVisitRefresh = () => {};
    ctx.orderWorkflowTransitionIssues = () => missing;
    ctx.orderTechnicalMeasurementIssues = () => [];
    ctx.measurementOverdueDayKey = () => null;
    ctx.measureMarkSurvey = () => {};
    ctx.closeModal = () => {};
    ctx.changeStatus = (_: string, status: string) => {order.status = status; order.measurementDoneAt = new Date().toISOString();};
    vm.runInContext(complete, ctx);
    ctx.measureVisitStart("o1");
    if (checkedOut) ctx.measureVisitCheckOut("o1");
    const stamp = order.measureVisit.finishedAt;
    ctx.completeManagerMeasurement("o1");
    assert.equal(order.status, "measurement_scheduled", "incomplete measurements cannot be submitted");
    assert.equal(order.measureVisit.finishedAt, stamp);
    missing = [];
    ctx.completeManagerMeasurement("o1");
    assert.equal(order.status, "measurement_done");
    assert.ok(order.measurementDoneAt);
    assert.ok(order.measureVisit.finishedAt);
    if (checkedOut) assert.equal(order.measureVisit.finishedAt, stamp);
    assert.equal(order.timeline.filter((x: any) => x.key === "measure_visit_finished").length, 1);
    assert.doesNotMatch(ctx.measureVisitBarHtml(order), /замер ещё не сдан/);
  }
});

// Owner, 2026-12-29: «если я завтра выезжаю, я же не могу сейчас выехать туда».
test("«Выехал на объект» is there only on the day of the measure in Los Angeles", () => {
  const order: any = { id: "o1", number: "R-1", status: "measurement_scheduled", measurerId: "m1", timeline: [], measurementAt: new Date(Date.now() + 26 * 3_600_000).toISOString() };
  const ctx = context({ id: "m1", role: "measurer", name: "Timur" }, order);
  // Midnight is Los Angeles midnight, not London's.
  assert.equal(ctx.fieldDayReached("2026-12-30T18:00:00.000Z", new Date("2026-12-30T07:59:00.000Z")), false);
  assert.equal(ctx.fieldDayReached("2026-12-30T18:00:00.000Z", new Date("2026-12-30T08:01:00.000Z")), true);
  assert.equal(ctx.fieldDayReached("", new Date()), false, "a measure without a date has no day to leave on");

  const before = ctx.measureVisitCardHtml(order, { name: "Client", phone: "+13105550100" });
  assert.match(before, /data-visit-waits/);
  assert.match(before, /появится в день замера/);
  assert.doesNotMatch(before, /<button/);
  ctx.measureVisitDepart("o1");
  assert.equal(order.measureVisit?.enRouteAt, undefined, "a call from an old page does not leave either");

  order.measurementAt = new Date().toISOString();
  assert.match(ctx.measureVisitCardHtml(order, { name: "Client", phone: "+13105550100" }), /Выехал на объект/);
  ctx.measureVisitDepart("o1");
  assert.ok(order.measureVisit.enRouteAt);
});
