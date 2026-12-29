import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { colleagueConsultation } from "@/features/consultations/schedule";

import { groupCalendarDay } from "./calendar";
import { composeEngineSource, runCrmEngine } from "./engine";
import type { CrmCalendar } from "./types";

// Owner, 2026-12-28: «все менеджеры должны видеть задачи, замеры, монтажи, консультации… Потому что, ну, слоты же
// должны быть заняты свободно». A manager had only his own projects in the calendar, so another manager's
// measure looked like a free hour. He now sees every visit, without money and without a way into the project.

const source = composeEngineSource();
const script = new vm.Script(source);
type Order = Record<string, unknown> & { id: string; managerId: string };
type Workspace = { orders: Order[]; settings?: Record<string, unknown> };
const payload = runCrmEngine<Workspace>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));

const range = { model: "calendar", from: "2026-12-21", to: "2026-12-27" } as const;

/** Two projects of one week: `mine` is run by u_m1, `other` by u_m2. */
function week() {
  const data = JSON.parse(JSON.stringify(payload)) as Workspace;
  const [mine, other] = data.orders;
  for (const order of data.orders) Object.assign(order, { consultationAt: null, measurementAt: null, installationAt: null, complaintAt: null });
  Object.assign(mine, { managerId: "u_m1", status: "measurement_scheduled", measurerId: "u_z1", measurementAt: "2026-12-22T19:00:00.000Z" });
  Object.assign(other, { managerId: "u_m2", status: "measurement_scheduled", measurerId: "u_z2", consultationAt: "2026-12-21T20:00:00.000Z", measurementAt: "2026-12-23T19:00:00.000Z" });
  return { data, mine, other };
}

const consultation = {
  consultation_id: "c-1", status: "scheduled",
  scheduled_start_at: "2026-12-24T18:00:00.000Z", scheduled_end_at: "2026-12-24T19:00:00.000Z",
  location_address: "1 Test St, Los Angeles", lead: { lead_id: "", name: "Test Lead", lead_code: "L-1" }, client: null,
  assigned_manager: { user_id: "x", full_name: "Oleg Petrov" }, assigned_consultant: { user_id: "y", full_name: "Test Measurer" },
  manager_notes: "Service: Smart film $25 per sq ft", colleague: true,
};

const calendarOf = (data: Workspace, id: string, role: "owner" | "manager" | "measurer" | "installer", consultations: unknown[] = []) =>
  runCrmEngine<CrmCalendar>(data, { legacyUserIds: [id], role, timeZone: "UTC" }, range, script, { consultations } as never);

test("a manager sees every visit the owner sees", () => {
  const { data } = week();
  const seen = (calendar: CrmCalendar) => calendar.events.map((event) => `${event.kind} ${event.at} ${event.client} ${event.address} ${event.people}`).sort();
  const owner = calendarOf(data, "u_o1", "owner", [consultation]);
  const manager = calendarOf(data, "u_m1", "manager", [consultation]);
  assert.equal(owner.events.length, 4);
  assert.deepEqual(seen(manager), seen(owner));
});

test("another manager's visit names its manager, opens nothing and holds no price", () => {
  const { data, mine, other } = week();
  Object.assign(other, { complaintAt: "2026-12-25T19:00:00.000Z", complaintNote: "Возврат $300" });
  const { events } = calendarOf(data, "u_m1", "manager", [consultation]);
  const own = events.filter((event) => event.projectId);
  const foreign = events.filter((event) => !event.projectId);
  assert.deepEqual([...new Set(own.map((event) => event.projectId))], [mine.id]);
  assert.ok(own.every((event) => event.colleague === undefined));
  assert.deepEqual(foreign.map((event) => event.kind).sort(), ["complaint", "consultation", "consultation", "measure"]);
  for (const event of foreign) {
    assert.equal(event.colleague, "Oleg Petrov");
    assert.equal(event.leadId, "");
    assert.doesNotMatch(JSON.stringify(event), /\$/);
  }
});

test("a manager's own consultation is never another manager's, even when his login and his card have different names", () => {
  const { data } = week();
  const booking = (extra: object) => calendarOf(data, "u_m1", "manager", [{ ...consultation, colleague: undefined, ...extra }]).events.find((event) => event.consultationId === "c-1");
  assert.equal(booking({ assigned_manager: { user_id: "x", full_name: "Anna I." } })?.colleague, undefined);
  assert.equal(booking({ assigned_manager: null })?.colleague, undefined);
  assert.equal(booking({ assigned_manager: null, colleague: true })?.colleague, "не назначен");
});

test("the owner's events carry nothing new, and field roles still see only their own visits", () => {
  const { data, mine } = week();
  assert.ok(calendarOf(data, "u_o1", "owner", [consultation]).events.every((event) => !("colleague" in event) && !("groupId" in event)));
  const measurer = calendarOf(data, "u_z1", "measurer").events;
  assert.ok(measurer.length > 0 && measurer.every((event) => event.projectId === mine.id && !("colleague" in event)));
  assert.equal(calendarOf(data, "u_i1", "installer").events.length, 0);
});

test("services of one closed project stay in one group of the day", () => {
  const groups = groupCalendarDay([
    { projectId: "", groupId: "a", id: 1 }, { projectId: "", groupId: "a", id: 2 }, { projectId: "", id: 3 }, { projectId: "", id: 4 },
  ]);
  assert.equal(groups.length, 3);
});

test("another manager's consultation leaves the server as a schedule only", () => {
  const item = {
    consultation_id: "c-1", title: "Consultation · $900", scheduled_start_at: new Date(0), location_address: "1 Test St",
    manager_notes: "Client asked for a discount\nService: Smart film · $25 per sq ft\nBudget $4,000",
    lead: { lead_id: "lead-1", lead_code: "L-1", name: "Test Lead" },
    deal: { deal_id: "d-1", deal_code: "D-1", title: "Deal $900" },
    client: { client_id: "k-1", client_code: "K-1", name: "Test Client", phone: "555" },
    survey: { survey_id: "s-1" },
  };
  const closed = colleagueConsultation(item, false);
  assert.equal(closed.manager_notes, "Service: Smart film");
  assert.equal(closed.title, "Consultation");
  assert.deepEqual(closed.lead, { lead_id: "", lead_code: "L-1", name: "Test Lead" });
  assert.equal(closed.client?.phone, null);
  assert.equal(closed.deal, null);
  assert.equal(closed.survey, null);
  assert.equal(closed.colleague, true);
  assert.equal(closed.location_address, "1 Test St");
  assert.doesNotMatch(JSON.stringify(closed), /\$|discount|555/);
  assert.equal(colleagueConsultation(item, true).lead?.lead_id, "lead-1");
  assert.equal(colleagueConsultation({ ...item, manager_notes: "Budget $4,000" }, true).manager_notes, null);
});

test("the calendar reads the team list, the consultation card and list keep their own access", () => {
  const route = readFileSync("app/api/v1/consultations/route.ts", "utf8");
  assert.match(route, /listConsultationScheduleForSession\(auth\.session\)/);
  const service = readFileSync("src/features/consultations/service.ts", "utf8");
  assert.match(service, /if \(canAccessConsultation\(session, consultation\)\) return item;[\s\S]*?return colleagueConsultation\(item, leadOpens\);/);
  assert.match(readFileSync("app/manager/crm/consultations/page.tsx", "utf8"), /listConsultationsForSession\(/);
});

test("both copies of the calendar rule use the schedule, and the old calendar shows no money of others", () => {
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const claims = readFileSync("private/legacy/project-claims.js", "utf8");
  for (const text of [legacy, claims]) assert.match(text, /function orderMatchesCalendarRole[\s\S]{0,140}?if \(!orderUserCanSeeSchedule\(o, u\)\) return false;/);
  assert.match(legacy, /const showMoney = [^\n]*&& orderUserCanSeeMoney\(o\);/);
  assert.match(legacy, /financialOrders\(\)\.filter\(o => ids\.has\(o\.id\) && orderUserCanSeeMoney\(o\)\)/);
  assert.match(legacy, /: `calendarColleagueNotice\('\$\{order\.id\}'\)`/);
});

test("the old calendar's card of another manager's visit has no sum and its tap says whose project it is", () => {
  const { data, mine, other } = week();
  Object.assign(other, { complaintAt: "2026-12-25T19:00:00.000Z", complaintNote: "Возврат $300" });
  const cards = runCrmEngine<Array<{ id: string; html: string }>>(data, { legacyUserIds: ["u_m1"], role: "manager", timeZone: "UTC" }, range, new vm.Script(`${source}
const teamCalendarRun = crmShellRun;
crmShellRun = function (input) {
  teamCalendarRun(input);
  return JSON.stringify(calItemsInRange(new Date(2026, 11, 21), new Date(2026, 11, 27)).map(ev => ({ id: ev.o.id, html: renderCalendarEventCard(ev) })));
};`));
  const foreign = cards.filter((card) => card.id === other.id);
  assert.equal(foreign.length, 3);
  for (const card of foreign) {
    assert.doesNotMatch(card.html, /\$|Долг/);
    assert.match(card.html, /calendarColleagueNotice\(/);
  }
  const own = cards.filter((card) => card.id === mine.id);
  assert.ok(own.length > 0 && own.every((card) => /\$/.test(card.html) && /openProjectCardFromVisit\(/.test(card.html)));
});
