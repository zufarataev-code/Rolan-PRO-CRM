import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("calendar cards keep people and the address as compact chips", () => {
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(page, /crm-cal-service-chip/);
  assert.match(page, /eventPeople/);
  assert.match(page, /groupCalendarDay/);
});

test("the week board is one compact card per project: time range, services, and crew initials", () => {
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(page, /function ProjectDayCard/);
  assert.match(page, /<DayCards events=\{events\} expanded=\{expanded\} onToggle=\{toggleCard\} compact \/>/);
  assert.match(page, /calendarTimeRange/);
  assert.match(page, /crmProjectOpenHref\(event\.projectId/);
  assert.match(page, /calendarServiceChip/);
  assert.match(page, /crm-cal-period/);
  assert.match(page, /crm-cal-legend/);
  assert.match(page, /aria-expanded=\{expanded\}/);
  assert.match(css, /\.crm-cal-project \{/);
  assert.match(css, /background: #06352c/);
  assert.match(css, /color: #f4fff9/);
  assert.match(css, /\.crm-cal-project :is\(b, strong, span, small, button, a, li\)/);
  assert.match(css, /\.crm-cal-count \{[\s\S]*background: #8fd0b4/);
});
