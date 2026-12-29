import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { CALENDAR_KIND_COLORS, calendarEventColor, solidCardColors } from "./calendar";
import { CREATE_EVENT_TYPES, findEventProjects } from "./create-event-rules";
import { OWN_EVENT_COLORS, ownEventCard, ownEventErrors, ownEventInput, ownEventInstant, ownEventRange, withOwnEvents } from "./own-events";
import type { CrmProjectsBoard } from "./types";

const good = { title: "Встреча", note: "", color: OWN_EVENT_COLORS[0].color, date: "2026-12-30", time: "14:30" };

test("an own event needs a name, a real day and time, and one of the offered colours", () => {
  assert.deepEqual(ownEventErrors(ownEventInput(good)), {});
  assert.ok(ownEventErrors(ownEventInput({ ...good, title: "  " })).title);
  assert.ok(ownEventErrors(ownEventInput({ ...good, date: "2026-02-31" })).date);
  assert.ok(ownEventErrors(ownEventInput({ ...good, time: "" })).time);
  assert.ok(ownEventErrors(ownEventInput({ ...good, color: "red;}" })).color);
  assert.ok(ownEventErrors(ownEventInput(null)).title);
});

test("the colours of own events are never the colours of the project visits, and letters read on each", () => {
  const visits = new Set<string>(Object.values(CALENDAR_KIND_COLORS));
  for (const { color } of OWN_EVENT_COLORS) {
    assert.equal(visits.has(color), false, color);
    assert.notEqual(solidCardColors(color).bg, "#ffffff", color);
    assert.equal(calendarEventColor({ kind: "event", color }), color, "the calendar keeps the chosen colour");
  }
});

test("the event stands on the office day and clock, summer and winter", () => {
  assert.equal(ownEventInstant("2026-12-30", "14:30")?.toISOString(), "2026-12-30T22:30:00.000Z");
  assert.equal(ownEventInstant("2026-07-01", "23:30")?.toISOString(), "2026-07-02T06:30:00.000Z");
  const card = ownEventCard({ event_id: "e1", title: "Встреча", note: "", color: "#8b5cf6", starts_at: new Date("2026-07-02T06:30:00Z") });
  assert.deepEqual([card.day, card.time, card.projectId, card.address, card.ownId], ["2026-07-01", "23:30", "", "", "e1"]);
  const range = ownEventRange("2026-12-28", "2027-01-03");
  assert.deepEqual([range?.gte.toISOString(), range?.lt.toISOString()], ["2026-12-28T08:00:00.000Z", "2027-01-04T08:00:00.000Z"]);
  assert.equal(ownEventRange("x", "2027-01-03"), null);
});

test("own events take their place among the visits by time", () => {
  const row = (id: string, at: string) => ({ event_id: id, title: id, note: "", color: "#8b5cf6", starts_at: new Date(at) });
  const visit = ownEventCard(row("visit", "2026-12-30T20:00:00Z"));
  assert.deepEqual(withOwnEvents([visit], [row("late", "2026-12-30T22:00:00Z"), row("early", "2026-12-30T18:00:00Z")]).map((item) => item.title), ["early", "visit", "late"]);
});

test("the server keeps and gives only the signed-in person's own events, and the table is only added", () => {
  const route = readFileSync("app/api/v1/crm-ui/calendar/events/route.ts", "utf8");
  assert.match(route, /requireRequestSession\(request, CRM_SHELL_ROLES\)/);
  assert.match(route, /updateMany\(\{ where: \{ event_id: id, user_id: userId \}/);
  assert.match(route, /deleteMany\(\{ where: \{ event_id: id, user_id: userId \}/);
  const sql = readFileSync("prisma/migrations/20261228050000_personal_calendar_events/migration.sql", "utf8");
  assert.match(sql, /CREATE TABLE/);
  assert.doesNotMatch(sql, /DROP|DELETE|TRUNCATE/i);
});

const board = {
  columns: [
    { cards: [{ id: "a", client: "Семён Орлов", number: "R-1", address: "1 Main St" }, { id: "b", client: "Test Client", number: "R-2", address: "2 Oak Ave" }] },
    { cards: [{ id: "a", client: "Семён Орлов", number: "R-1", address: "1 Main St" }, { id: "c", client: "Test Client", number: "R-3", address: "3 Main St" }] },
  ],
} as unknown as CrmProjectsBoard;

test("a project is found by client, number or address, and stands once", () => {
  const ids = (query: string, limit?: number) => findEventProjects(board, query, limit).map((item) => item.id);
  assert.deepEqual(ids(""), ["a", "b", "c"]);
  assert.deepEqual(ids("семен"), ["a"]);
  assert.deepEqual(ids("test main"), ["c"]);
  assert.deepEqual(ids("r-2"), ["b"]);
  assert.deepEqual(ids("нет такого"), []);
  assert.deepEqual(ids("", 1), ["a"]);
  assert.deepEqual(findEventProjects(null, ""), []);
});

test("the calendar and the project offer the same events in the same colours", () => {
  const legacy = readFileSync("private/legacy/calendar-events.js", "utf8");
  for (const { id, title, color } of CREATE_EVENT_TYPES) assert.match(legacy, new RegExp(`id: '${id}'[^}]*title: '${title.replace(".", "\\.")}'[^}]*color: '${color}'`), id);
});

test("a project event is never sent without a chosen project, and the project's own window saves it", () => {
  const window = readFileSync("src/features/crm-shell/create-event.tsx", "utf8");
  assert.match(window, /if \(!project \|\| !type\) return;/);
  assert.match(window, /projectEventPick\?\.\(id, type, day\)/);
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(page, /\{office \? \(\s*<button type="button" className="rp-create bg-primary crm-cal-create" data-create-event/);
});
