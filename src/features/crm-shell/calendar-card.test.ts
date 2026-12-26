import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
const css = readFileSync("app/crm/crm.css", "utf8");
const part = (name: string) => {
  const from = page.indexOf(`function ${name}(`);
  assert.ok(from >= 0, `${name} is on the page`);
  return page.slice(from, page.indexOf("\n}\n", from));
};

test("a visit is a large card: time, type, the whole client name, the people and the address", () => {
  const card = part("EventCard");
  for (const field of ["event.time", "event.title", "event.client", "event.note", "eventPeople(event)", "event.address"]) assert.ok(card.includes(field), field);
  assert.match(card, /crm-cal-chip/);
  assert.doesNotMatch(card, /truncate/, "nothing on the large card is cut");
});

test("only several services of one project on one day are compact rows, inside that project", () => {
  assert.match(part("DayCards"), /group\.length > 1 \? <ProjectGroup[\s\S]*: <EventCard/);
  assert.match(part("ProjectGroup"), /<ServiceRow/);
  assert.match(part("ServiceRow"), /event\.service \|\| \(event\.kind === "install" && event\.note\) \|\| event\.title/, "a production stage keeps its own name");
  assert.match(part("ServiceRow"), /title=\{tip\}/);
  assert.match(css, /border-left: 3px solid var\(--crm-cal\)/);
  assert.match(css, /color: #e7f6ef/);
});

test("the day, the week and the list under the month draw the same cards", () => {
  assert.equal(page.match(/<DayCards /g)?.length, 2);
  assert.match(page, /crm-cal-mini/, "a month cell keeps its short lines");
  assert.match(page, /crm-cal-legend/);
  // Owner, 2026-12-26 «один в один»: the installer gets the same legend and tiles as the owner.
  assert.doesNotMatch(page, /installer \? \(/);
});

test("a tap opens the project, the installer's order, or the lead", () => {
  const href = part("eventHref");
  assert.match(href, /crmProjectOpenHref\(event\.projectId/);
  assert.match(href, /\/legacy-crm#\/order\//);
  assert.match(href, /\/crm\/leads#show=/);
});
