import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { applyVisitChange, nextVisit, publicVisitFromPayload, visitPageFromPayload } from "./client-visit-core";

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
  assert.match(pkg, /<PublicVisitCard accessToken=\{accessToken\} language=\{language\} \/>/);
});

// Owner, 2026-11-28: «пока бригада не выехала — клиент сам переносит или отменяет;
// когда ребята уже едут — только через менеджера». Same for the measurement visit.
test("once the crew or the measurer left, the client cannot change the visit and gets the company's phone", () => {
  const data: any = payload();
  data.users = [{ id: "u_owner", role: "owner", name: "Zufar Ataev", phone: "+1 805 000 0000" }, { id: "u_m", role: "manager", name: "Misha K", phone: "+1 818 111 2233" }];
  const order = data.orders[0];
  assert.equal(publicVisitFromPayload(data, "o1", now)?.locked, null);
  order.status = "installation_en_route";
  const shown = publicVisitFromPayload(data, "o1", now);
  assert.equal(shown?.locked, "en_route");
  assert.deepEqual(shown?.contact, { name: "RolanPRO", phone: "(424) 325-0512" });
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

test("the visit time has come: no self-service change either; the visit page shows the company's phone", () => {
  const data: any = payload();
  data.users = [{ id: "u_owner", role: "owner", name: "Zufar Ataev", phone: "+1 805 000 0000" }, { id: "u_m", role: "manager", name: "Misha" }];
  const late = new Date("2026-11-05T16:30:00Z");
  assert.equal(publicVisitFromPayload(data, "o1", late)?.locked, "started");
  assert.deepEqual(visitPageFromPayload(data, "o1", late)?.contact, { name: "RolanPRO", phone: "(424) 325-0512" });
  assert.equal(applyVisitChange(data, "o1", { action: "cancel", reason: "ok ok" }, late), "en_route");
});

// Owner, 2026-12-21: the proposal showed «Call <manager> · <personal number>».
// «Не нужно личные номера отправлять клиентам» — only the company number leaves.
test("the proposal page never gets an employee's name or phone, in any visit state or in the answer to a request", () => {
  const staff = [
    { id: "u_owner", role: "owner", name: "Ownername X", phone: "+1 805 000 0000" },
    { id: "u_m", role: "manager", name: "Managername Y", phone: "+380 50 000 0000" },
    { id: "u_i", role: "installer", name: "Installername Z", phone: "+1 818 222 3333" },
  ];
  const world = (order: Record<string, unknown>): any => ({ ...payload(), users: staff, orders: [{ id: "o1", number: "R-1", clientId: "c1", managerId: "u_m", measurerId: "u_m", installerIds: ["u_i"], timeline: [], ...order }] });
  const states = [
    { status: "consultation_scheduled", consultationAt: "2026-11-05T16:00:00Z" },
    { status: "measurement_scheduled", measurementAt: "2026-11-05T16:00:00Z" },
    { status: "measurement_scheduled", measurementAt: "2026-11-01T16:00:00Z", measureVisit: { enRouteAt: "2026-11-01T11:50:00Z" } },
    { status: "installation_scheduled", installationAt: "2026-11-05T16:00:00Z" },
    { status: "installation_en_route", installationAt: "2026-11-01T11:00:00Z" },
    { status: "installation_scheduled", installationAt: "2026-11-01T11:00:00Z" },
  ];
  const clean = (sent: unknown, label: string) => {
    assert.equal(typeof sent, "object", label);
    const text = JSON.stringify(sent);
    for (const person of staff) {
      assert.ok(!text.includes(person.phone), `${label}: ${person.role} phone`);
      assert.ok(!text.includes(person.name.split(" ")[0]), `${label}: ${person.role} name`);
    }
    assert.deepEqual((sent as any).contact, { name: "RolanPRO", phone: "(424) 325-0512" }, label);
  };
  for (const state of states) clean(publicVisitFromPayload(world(state), "o1", now), `GET ${JSON.stringify(state)}`);
  // No phones or no staff at all: the button still has the company number.
  clean(publicVisitFromPayload({ ...world(states[4]), users: [] }, "o1", now), "GET without staff");
  clean(applyVisitChange(world(states[3]), "o1", { action: "cancel", reason: "передумали" }, now), "POST cancel");
  clean(applyVisitChange(world(states[1]), "o1", { action: "reschedule", requestedAt: "2026-11-07T17:00:00Z", reason: "не будем дома" }, now), "POST reschedule");

  // Who is coming is read only for the /visit page, never for the proposal link.
  const service = readFileSync("src/features/proposals/client-visit.ts", "utf8");
  const proposalPart = service.slice(service.indexOf("export async function getPublicVisit("), service.indexOf("export async function getVisitForOrder("));
  assert.ok(proposalPart.length > 100);
  assert.doesNotMatch(proposalPart, /visitPageFromPayload|visitCrewFromPayload/);

  // Owner, 2026-12-21, about the visit page: «Да, номер компании». Names and
  // photos of who is coming stay, every phone there is the company's.
  for (const state of states) {
    const page = visitPageFromPayload(world(state), "o1", now);
    const text = JSON.stringify(page);
    assert.ok(page?.crew?.length, JSON.stringify(state));
    for (const person of staff) assert.ok(!text.includes(person.phone), `/visit ${JSON.stringify(state)}: ${person.role} phone`);
    assert.ok(page.crew.every(member => !("phone" in member)));
    assert.deepEqual(page.contact, { name: "RolanPRO", phone: "(424) 325-0512" });
  }
  // The card builds its phone links only from that contact.
  const card = readFileSync("src/components/public-visit-card.tsx", "utf8");
  assert.deepEqual([...new Set([...card.matchAll(/telHref\(([^)]*)\)/g)].map(match => match[1]))].filter(arg => !arg.includes(":")), ["visit.contact.phone"]);
});

test("every phone link written into the client's proposal is the company number", () => {
  for (const file of ["client-proposal-view", "solar-proposal-story", "smart-proposal-story", "public-payment-options", "public-proposal-package"]) {
    const source = readFileSync(`src/components/${file}.tsx`, "utf8");
    for (const [, digits] of source.matchAll(/(?:tel|sms):([+\d][\d\s()+-]*)/g)) assert.equal(digits.replace(/\D/g, ""), "14243250512", file);
    for (const [shown] of source.matchAll(/\(\d{3}\) \d{3}-\d{4}/g)) assert.equal(shown, "(424) 325-0512", file);
    assert.doesNotMatch(source, /(?:tel|sms|wa\.me|whatsapp):?[^"'`]*\$\{/i, `${file}: no phone link built from data`);
  }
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
