import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { applyVisitChange, nextVisit, publicVisitFromPayload } from "./client-visit-core";

// Owner, 2026-11-01: the client's link led into the staff CRM; the client could
// neither pay nor move a visit. The proposal page now shows the visit and takes
// the request; the CRM link points at that page.
const now = new Date("2026-11-01T12:00:00Z");
const payload = () => ({
  users: [{ id: "u_owner", role: "owner" }, { id: "u_m", role: "manager" }],
  clients: [{ id: "c1", name: "Michael", address: "3201 Hoover St" }],
  orders: [{ id: "o1", number: "R-1", clientId: "c1", managerId: "u_m", status: "installation_scheduled", installationAt: "2026-11-05T16:00:00Z", timeline: [] }],
  notifications: [] as any[],
});

test("the next visit: measurement before the KP, installation after it, never a draft plan", () => {
  assert.equal(nextVisit({ status: "measurement_scheduled", measurementAt: "2026-11-03T16:00:00Z" }, now)?.type, "measure");
  assert.equal(nextVisit({ status: "installation_scheduled", installationAt: "2026-11-05T16:00:00Z" }, now)?.type, "install");
  assert.equal(nextVisit({ status: "proposal_accepted", installationAt: "2026-11-05T16:00:00Z", serviceSchedules: [{ id: "x" }] }, now), null);
  assert.equal(nextVisit({ status: "completed", installationAt: "2026-11-05T16:00:00Z" }, now), null);
  assert.equal(nextVisit({ status: "installation_scheduled", installationAt: "2026-10-01T16:00:00Z" }, now), null, "a past date is not offered");
});

test("a reschedule request lands in the project and notifies the manager and the owner", () => {
  const data = payload();
  const result = applyVisitChange(data, "o1", { action: "reschedule", requestedAt: "2026-11-07T17:00:00Z", reason: "не будем дома" }, now);
  assert.equal(typeof result, "object");
  const order = data.orders[0] as any;
  assert.equal(order.clientRequests.length, 1);
  assert.deepEqual([order.clientRequests[0].type, order.clientRequests[0].eventType, order.clientRequests[0].status], ["reschedule", "install", "new"]);
  assert.equal(order.timeline.at(-1).key, "client_reschedule_requested");
  assert.deepEqual(data.notifications.map(n => n.userId).sort(), ["u_m", "u_owner"]);
  assert.equal(order.installationAt, "2026-11-05T16:00:00Z", "the date changes only when the manager confirms");
  assert.equal(applyVisitChange(data, "o1", { action: "cancel", reason: "ещё раз" }, now), "already_requested");
  assert.equal(publicVisitFromPayload(data, "o1", now)?.pending?.type, "reschedule");
});

test("bad requests are refused", () => {
  assert.equal(applyVisitChange(payload(), "o1", { action: "reschedule", requestedAt: "2026-10-01T10:00:00Z", reason: "ok" }, now), "invalid_time");
  assert.equal(applyVisitChange(payload(), "o1", { action: "cancel", reason: " " }, now), "invalid_reason");
  assert.equal(applyVisitChange(payload(), "nope", { action: "cancel", reason: "ok" }, now), "not_found");
});

test("client links open the proposal page, not the staff CRM", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const start = html.indexOf("function clientPortalUrl(orderId) {");
  const fn = html.slice(start, html.indexOf("\n}\n", start));
  assert.match(fn, /getPremiumProposalByOrder\(orderId\)/);
  assert.match(fn, /premiumProposalUrl\(proposal\)/);
  assert.doesNotMatch(fn, /#\/client\//);
  const pkg = readFileSync("src/components/public-proposal-package.tsx", "utf8");
  assert.match(pkg, /<PublicVisitCard accessToken=\{accessToken\} language=\{language\} viewOnly=\{viewOnly\} \/>/);
});

// Owner, 2026-11-28: «пока бригада не выехала — клиент сам переносит или отменяет;
// когда ребята уже едут — только через менеджера». Same for the measurement visit.
test("once the crew or the measurer left, the client cannot change the visit and gets the manager's phone", () => {
  const data: any = payload();
  data.users = [{ id: "u_owner", role: "owner", name: "Zufar Ataev", phone: "+1 805 000 0000" }, { id: "u_m", role: "manager", name: "Misha K", phone: "+1 818 111 2233" }];
  const order = data.orders[0];
  assert.equal(publicVisitFromPayload(data, "o1", now)?.locked, null);
  order.status = "installation_en_route";
  const shown = publicVisitFromPayload(data, "o1", now);
  assert.equal(shown?.locked, "en_route");
  assert.deepEqual(shown?.contact, { name: "Misha", phone: "+1 818 111 2233" });
  assert.equal(applyVisitChange(data, "o1", { action: "cancel", reason: "передумали" }, now), "en_route");
  assert.equal(order.clientRequests, undefined, "nothing lands in the project");

  const measure: any = { ...payload(), users: data.users };
  measure.orders[0] = { id: "o1", number: "R-2", clientId: "c1", managerId: "u_m", status: "measurement_scheduled", measurementAt: "2026-11-01T16:00:00Z", timeline: [] };
  assert.equal(publicVisitFromPayload(measure, "o1", now)?.locked, null);
  measure.orders[0].measureVisit = { enRouteAt: "2026-11-01T11:50:00Z" };
  assert.equal(publicVisitFromPayload(measure, "o1", now)?.locked, "en_route");
  assert.equal(applyVisitChange(measure, "o1", { action: "reschedule", requestedAt: "2026-11-04T16:00:00Z", reason: "не успеваем" }, now), "en_route");
  // Rebooked to a later day after that trip: the old departure no longer locks it.
  measure.orders[0].measurementAt = "2026-11-03T16:00:00Z";
  assert.equal(publicVisitFromPayload(measure, "o1", now)?.locked, null);
});

test("the visit time has come: no self-service change either; no manager phone falls back to the owner", () => {
  const data: any = payload();
  data.users = [{ id: "u_owner", role: "owner", name: "Zufar Ataev", phone: "+1 805 000 0000" }, { id: "u_m", role: "manager", name: "Misha" }];
  const late = new Date("2026-11-05T16:30:00Z");
  assert.equal(publicVisitFromPayload(data, "o1", late)?.locked, "started");
  assert.deepEqual(publicVisitFromPayload(data, "o1", late)?.contact, { name: "Zufar", phone: "+1 805 000 0000" });
  assert.equal(applyVisitChange(data, "o1", { action: "cancel", reason: "ok ok" }, late), "en_route");
});

test("«Выехал» for the measurer and the crew send the client the visit link", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const auto = html.slice(html.indexOf("async function autoNotifyClient("), html.indexOf("// ---------- NOTIFICATIONS ----------"));
  assert.match(auto, /statusKey === 'installation_en_route' \? await clientVisitLink\(o\.id\)/);
  assert.match(html, /title: 'Выехал на замер'.*measureVisitDepart/);
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  const depart = stages.slice(stages.indexOf("function measureVisitDepart("), stages.indexOf("/** Stamped when the measurement is handed in"));
  assert.match(depart, /enRouteAt: at/);
  assert.match(depart, /await clientVisitLink\(o\.id\)/);
  assert.match(depart, /sendClientOperationalMessage\(o, subject, body, 'measure_en_route_client_notice'/);
  assert.match(stages, /o\.measureVisit = \{ \.\.\.measureVisit\(o\), startedAt: at/, "«Начал» keeps the departure time");
});

test("a measurement booked as a window shows the client the same window (Owner, 2026-12-18)", () => {
  const data: any = payload();
  data.orders[0] = { id: "o1", number: "R-1", clientId: "c1", managerId: "u_m", status: "measurement_scheduled", measurementAt: "2026-11-03T16:00:00Z", measurementWindowEndAt: "2026-11-03T17:00:00Z", timeline: [] };
  assert.equal(publicVisitFromPayload(data, "o1", now)?.until, "2026-11-03T17:00:00.000Z");
  data.orders[0].measurementWindowEndAt = "2026-11-03T15:00:00Z";
  assert.equal(publicVisitFromPayload(data, "o1", now)?.until, null, "an end before the start is an exact time");
  delete data.orders[0].measurementWindowEndAt;
  assert.equal(publicVisitFromPayload(data, "o1", now)?.until, null);
  const card = readFileSync("src/components/public-visit-card.tsx", "utf8");
  assert.match(card, /visit\.until \? `\$\{start\}–\$\{new Date\(visit\.until\)/);
});
