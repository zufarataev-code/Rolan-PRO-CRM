import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("calendar cards keep people and the address as compact chips", () => {
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(page, /crm-cal-chip/);
  assert.match(page, /event\.people\.split/);
  assert.match(page, /!compact && event\.note/);
});

test("the week board is one dense row: time, short type, client, and crew initials", () => {
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(page, /function WeekEventRow/);
  assert.match(page, /<WeekDayList events=\{events\} \/>/);
  assert.match(page, /title=\{tip\}/);
  assert.match(page, /crmProjectOpenHref\(event\.projectId/);
  assert.match(page, /event\.service \|\| event\.title/);
  assert.match(page, /crm-cal-legend/);
  assert.doesNotMatch(page, /WeekDayList[\s\S]*crm-cal-chip/);
  assert.match(css, /\.crm-cal-row \{[\s\S]*max-height: 32px/);
  assert.match(css, /border-left: 3px solid var\(--crm-cal\)/);
  assert.match(css, /color: #e7f6ef/);
});
