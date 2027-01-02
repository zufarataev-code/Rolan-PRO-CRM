import assert from "node:assert/strict";
import test from "node:test";

import { readFileSync } from "node:fs";

import { calendarEventHref, opensWorkingCrm, routeHref, sortByTime } from "./calendar-route";

test("the day's route starts at the office and visits the addresses in time order", () => {
  const href = routeHref("Westlake Village, CA", [
    { at: "2026-11-30T19:00:00Z", address: "2 Late St, Encino, CA" },
    { at: "2026-11-30T17:00:00Z", address: "1 Early St, Tarzana, CA" },
    { at: "2026-11-30T18:00:00Z", address: "1 Early St, Tarzana, CA" },
  ]);
  const url = new URL(href);
  assert.equal(url.origin + url.pathname, "https://www.google.com/maps/dir/");
  assert.equal(url.searchParams.get("origin"), "Westlake Village, CA");
  assert.equal(url.searchParams.get("waypoints"), "1 Early St, Tarzana, CA", "the same address twice in a row is one stop");
  assert.equal(url.searchParams.get("destination"), "2 Late St, Encino, CA");
  assert.equal(url.searchParams.get("travelmode"), "driving");
});

test("a day without addresses has no route; without an office the route starts where the driver is", () => {
  assert.equal(routeHref("Office", [{ at: "2026-11-30T17:00:00Z", address: "  " }]), "");
  const url = new URL(routeHref("", [{ at: "2026-11-30T17:00:00Z", address: "1 Main St" }]));
  assert.equal(url.searchParams.get("origin"), null);
  assert.equal(url.searchParams.get("destination"), "1 Main St");
});

test("events sort by time without changing the list they came from", () => {
  const list = [{ at: "2026-11-30T19:00:00Z" }, { at: "2026-11-30T08:00:00Z" }];
  assert.deepEqual(sortByTime(list).map((event) => event.at), ["2026-11-30T08:00:00Z", "2026-11-30T19:00:00Z"]);
  assert.equal(list[0].at, "2026-11-30T19:00:00Z");
});

test("calendar cards and map use role-aware full project links; lead consultations remain separate", () => {
  const project = { projectId: "p-1", consultationId: "", leadId: "" };
  assert.equal(calendarEventHref(project, "measurer"), "/crm/projects/p-1?returnTo=%2Fcrm%2Fcalendar");
  assert.equal(calendarEventHref(project, "installer"), "/crm/projects/p-1?returnTo=%2Fcrm%2Fcalendar");
  assert.equal(calendarEventHref(project, "owner"), "/crm/projects/p-1?returnTo=%2Fcrm%2Fcalendar");
  assert.equal(calendarEventHref(project, "manager"), "/crm/projects/p-1?returnTo=%2Fcrm%2Fcalendar");
  assert.equal(calendarEventHref({projectId: "", consultationId: "c-1", leadId: "l-1"}, "measurer"), "/crm/visits/c-1?returnTo=%2Fcrm%2Fcalendar");
  assert.equal(calendarEventHref({projectId: "", consultationId: "c-1", leadId: "l-1"}, "owner"), "/crm/leads#show=l-1");
  assert.equal(calendarEventHref({projectId: "", consultationId: "", leadId: "", kind: "task"}, "owner"), "/crm/tasks");
  assert.equal(calendarEventHref({projectId: "", consultationId: "", leadId: "", kind: "task"}, "installer"), "/crm/section/tasks");
  assert.equal(calendarEventHref({projectId: "p-1", consultationId: "", leadId: "", kind: "task"}, "manager"), "/crm/projects/p-1?returnTo=%2Fcrm%2Fcalendar");
});

// Next keeps one remembered answer for /legacy-crm with the «#…» of the first link, so a tap on a visit opened «Сегодня».
test("links into the working CRM are plain links, in the calendar and in the menu of the field roles", () => {
  for (const href of ["/legacy-crm", "/legacy-crm#/dashboard", "/legacy-crm#/order/p-1/card", "/legacy-crm?workspace=project#/order/p-1"]) assert.equal(opensWorkingCrm(href), true, href);
  for (const href of ["/crm/projects/p-1", "/crm/calendar", "/legacy-crmx"]) assert.equal(opensWorkingCrm(href), false, href);
  assert.doesNotMatch(readFileSync("app/crm/calendar/page.tsx", "utf8"), /<Link\b/);
  assert.doesNotMatch(readFileSync("src/features/crm-shell/shell.tsx", "utf8"), /<Link\s+(?:key=\{item\.href\}\s+)?href=\{item\.href\}/);
});
