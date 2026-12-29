import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { createFieldWorkspace } from "@/features/legacy-crm/field-workspace";
import { legacyPushEvents, type LegacyPeople } from "@/features/push/events";
import { ROLE_CODES } from "@/lib/auth/constants";

import { CALENDAR_KIND_COLORS } from "./calendar";
import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmCalendar } from "./types";

// Owner, 2026-12-28 (voice): «в рамках проекта… должно быть создать событие… выбрать список событий, которые он
// хочет по этому проекту. Консультация, доп. метраж, либо рекламация». The real CRM script runs here.

type Row = Record<string, any>;
const source = composeEngineSource();
const script = new vm.Script(source);
const payload = runCrmEngine<{ orders: Row[] }>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

const DAY = "2026-12-22";
const MAIN_AT = "2026-12-22T19:00:00.000Z";
const EXTRA_AT = "2026-12-23T22:00:00.000Z";

/** One project measured by u_z1, with an additional measurement by u_z2 and one that was cancelled. */
function withExtra() {
  const data = JSON.parse(JSON.stringify(payload)) as { orders: Row[]; clients: Row[] };
  const [order] = data.orders;
  data.orders = [order];
  Object.assign(order, {
    status: "measurement_scheduled", measurerId: "u_z1", consultationAt: "2026-12-21T18:00:00.000Z", measurementAt: MAIN_AT,
    extraMeasurements: [
      { id: "xm_1", at: EXTRA_AT, measurerId: "u_z2", note: "Два окна на втором этаже" },
      { id: "xm_2", at: EXTRA_AT, measurerId: "u_z1", note: "", cancelledAt: "2026-12-20T10:00:00.000Z" },
    ],
  });
  return { data, order };
}
const calendar = (data: unknown, id: string, role: "owner" | "measurer") => runCrmEngine<CrmCalendar>(data,
  { legacyUserIds: [id], role, timeZone: "UTC" }, { model: "calendar", from: "2026-12-21", to: "2026-12-27" }, script).events;

/** Runs CRM code as the office person with form fields filled in, and returns the workspace after it. */
function act(data: unknown, code: string, fields: Record<string, string> = {}, user = "u_o1") {
  const run = new vm.Script(`${source}
crmShellRun = function (raw) {
  db = JSON.parse(raw).payload; migrateSchema(); state.currentUserId = ${JSON.stringify(user)};
  const fields = ${JSON.stringify(fields)};
  document.getElementById = id => id in fields ? { value: fields[id], classList: { add() {}, remove() {} }, focus() {} } : null;
  const alerts = [], notified = []; let saved = 0;
  confirm = () => true; alert = text => alerts.push(String(text));
  render = () => {}; save = () => { saved++; };
  notifyClientEventScheduled = (id, type) => notified.push(type);
  const o = db.orders[0]; const oid = o.id;
  const result = (() => { ${code} })();
  return JSON.stringify({ order: o, modal: state.modal || '', alerts, notified, saved, result: result === undefined ? null : result });
};`);
  return runCrmEngine<{ order: Row; modal: string; alerts: string[]; notified: string[]; saved: number; result: any }>(data, { legacyUserIds: [user], role: "owner" }, { model: "overview" }, run);
}

test("the project offers the event list in the colours of the calendar", () => {
  const { data } = withExtra();
  const { modal } = act(data, "projectEventOpen(oid);");
  assert.deepEqual([...modal.matchAll(/data-event-type="(\w+)"/g)].map((match) => match[1]), ["consultation", "measure", "extra", "install", "complaint"]);
  for (const title of ["Консультация", "Замер", "Доп. замер", "Монтаж", "Рекламация"]) assert.ok(modal.includes(`<b>${title}</b>`), title);
  for (const color of Object.values(CALENDAR_KIND_COLORS)) assert.ok(modal.includes(`border-left:5px solid ${color}`), color);
  assert.match(modal, /data-extra-measure="xm_1"/);
  assert.doesNotMatch(modal, /data-extra-measure="xm_2"/, "a cancelled trip is not listed");
});

test("every type opens the form the CRM already has", () => {
  const { data } = withExtra();
  assert.match(act(data, "projectEventPick(oid, 'consultation');").modal, /Назначить консультацию/);
  assert.match(act(data, "projectEventPick(oid, 'measure');").modal, /confirmScheduleMeasurement/);
  assert.match(act(data, "projectEventPick(oid, 'extra');").modal, /data-extra-measure-form/);
  assert.match(act(data, "projectEventPick(oid, 'complaint');").modal, /data-claim-create="/, "the one claim form of «Рекламации»");
  assert.equal(act(data, "return projectEventPick(oid, 'other');").result, false);
});

test("a measurer or an installer cannot create project events", () => {
  const { data } = withExtra();
  assert.equal(act(data, "projectEventOpen(oid); projectExtraMeasurePrompt(oid);", {}, "u_z1").modal, "");
  const after = act(data, "projectExtraMeasureSave(oid);", { "xsch-date": "2026-12-24", "xsch-time": "10:00", "xsch-measurer": "u_z1" }, "u_z1");
  assert.equal(after.order.extraMeasurements.length, 2);
});

test("an additional measurement keeps the first one and the stage as they were and writes nobody", () => {
  const { data } = withExtra();
  const { order, notified, saved } = act(data, "projectExtraMeasureSave(oid);",
    { "xsch-date": "2026-12-24", "xsch-time": "10:00", "xsch-measurer": "u_z2", "xsch-note": " Балкон " });
  assert.equal(order.extraMeasurements.length, 3);
  const added = order.extraMeasurements[2];
  assert.equal(added.at, "2026-12-24T18:00:00.000Z", "office clock");
  assert.equal(added.measurerId, "u_z2");
  assert.equal(added.note, "Балкон");
  assert.equal(order.measurementAt, MAIN_AT);
  assert.equal(order.measurerId, "u_z1");
  assert.equal(order.status, "measurement_scheduled");
  assert.equal(order.timeline.at(-1).key, "extra_measurement_booked");
  assert.deepEqual(notified, []);
  assert.ok(saved > 0);
});

test("an additional measurement needs its date, its time and the address of the object", () => {
  const { data } = withExtra();
  assert.equal(act(data, "projectExtraMeasureSave(oid);", { "xsch-date": "2026-12-24", "xsch-time": "", "xsch-measurer": "u_z2" }).order.extraMeasurements.length, 2);
  const noAddress = act(data, "orderAddress = () => ''; projectExtraMeasureSave(oid);", { "xsch-date": "2026-12-24", "xsch-time": "10:00", "xsch-measurer": "u_z2" });
  assert.equal(noAddress.order.extraMeasurements.length, 2);
  assert.match(noAddress.alerts.join(" "), /адрес/);
});

test("an additional measurement can be moved and cancelled", () => {
  const { data } = withExtra();
  const moved = act(data, "projectExtraMeasureSave(oid, 'xm_1');", { "xsch-date": "2026-12-26", "xsch-time": "09:30", "xsch-measurer": "u_z1" }).order;
  assert.equal(moved.extraMeasurements.length, 2);
  assert.equal(moved.extraMeasurements[0].at, "2026-12-26T17:30:00.000Z");
  assert.equal(moved.extraMeasurements[0].measurerId, "u_z1");
  const cancelled = act(data, "projectExtraMeasureCancel(oid, 'xm_1');").order;
  assert.ok(cancelled.extraMeasurements[0].cancelledAt);
  assert.equal(calendar({ ...data, orders: [cancelled] }, "u_o1", "owner").filter((event) => event.title === "Доп. замер").length, 0);
});

test("a consultation in a project past the measurement does not move it back in the funnel", () => {
  const fields = { "csch-date": "2026-12-24", "csch-time": "10:00", "csch-measurer": "u_z1" };
  const late = act(withExtra().data, "confirmScheduleConsultation(oid);", fields).order;
  assert.equal(late.status, "measurement_scheduled");
  assert.equal(late.consultationAt, "2026-12-24T18:00:00.000Z");
  assert.equal(late.timeline.at(-1).key, "consultation_booked");
  const fresh = withExtra();
  fresh.order.status = "new";
  assert.equal(act(fresh.data, "confirmScheduleConsultation(oid);", fields).order.status, "consultation_scheduled");
});

test("the office sees both measurements, each measurer only their own", () => {
  const { data } = withExtra();
  const office = calendar(data, "u_o1", "owner").filter((event) => event.kind === "measure");
  assert.deepEqual(office.map((event) => event.at), [MAIN_AT, EXTRA_AT]);
  assert.deepEqual(office.map((event) => event.title === "Доп. замер"), [false, true]);
  assert.equal(new Set(office.map((event) => event.id)).size, 2);
  assert.notEqual(office[0].people, office[1].people);
  assert.equal(office[1].note, "Два окна на втором этаже");
  assert.equal(office[0].color, office[1].color, "both are the yellow of a measurement");

  const first = calendar(data, "u_z1", "measurer");
  assert.deepEqual(first.map((event) => [event.kind, event.at]).sort(), [["consultation", "2026-12-21T18:00:00.000Z"], ["measure", MAIN_AT]]);
  const second = calendar(data, "u_z2", "measurer");
  assert.deepEqual(second.map((event) => [event.kind, event.at, event.mine]), [["measure", EXTRA_AT, true]], "no consultation and no first measurement");
  assert.ok(second[0].day > DAY);
});

test("the server gives the project to the measurer of its additional measurement while it stands", () => {
  const { data, order } = withExtra();
  const ids = (user: string) => ((createFieldWorkspace(data as any, [ROLE_CODES.CONSULTANT], [user]) as Row).orders as Row[]).map((row) => row.id);
  assert.deepEqual(ids("u_z2"), [order.id]);
  order.extraMeasurements[0].cancelledAt = "2026-12-20T10:00:00.000Z";
  assert.deepEqual(ids("u_z2"), []);
});

test("the measurer of an additional measurement gets a push once", () => {
  const people: LegacyPeople = { userIdForLegacy: (id) => `U-${id}`, ownerUserIds: [], actorUserId: "U-u_o1" };
  const now = Date.parse("2026-12-20T00:00:00.000Z");
  const { data } = withExtra();
  const before = JSON.parse(JSON.stringify(data));
  before.orders[0].extraMeasurements = [];
  const pushes = legacyPushEvents(before, data, people, now);
  assert.deepEqual(pushes.map((event) => [event.title, event.recipients]), [["Вам назначен доп. замер", ["U-u_z2"]]]);
  assert.deepEqual(legacyPushEvents(data, data, people, now), []);
});

test("«Создать событие» stands on the project card of the owner and the manager and leaves claims to their form", () => {
  const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.equal(cabinet.split("${fresh}${event}<button").length - 1, 2);
  assert.match(cabinet, /data-create-event onclick="projectEventOpen\(/);
  assert.match(html, /\.project-entry-bar:has\(> :is\(:nth-child\(2\), :nth-child\(4\)\):last-child\) \{ grid-template-columns:1fr 1fr; \}/, "on a phone the owner's four buttons stand two in a row");
  assert.doesNotMatch(cabinet, /claimOpenCreate/);
});
