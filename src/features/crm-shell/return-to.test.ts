import assert from "node:assert/strict";
import test from "node:test";

import { crmProjectOpenHref, safeCrmReturnTo } from "./return-to";

test("only an internal CRM screen is a return address", () => {
  assert.equal(safeCrmReturnTo("/crm/calendar?mode=week&day=2026-12-23&kind=install"), "/crm/calendar?mode=week&day=2026-12-23&kind=install");
  assert.equal(safeCrmReturnTo("/crm/clients"), "/crm/clients");
  assert.equal(safeCrmReturnTo("/crm/projects"), "/crm/projects");
  assert.equal(safeCrmReturnTo("https://evil.example/crm/calendar"), null);
  assert.equal(safeCrmReturnTo("//evil.example"), null);
  assert.equal(safeCrmReturnTo("/legacy-crm"), null);
  assert.equal(safeCrmReturnTo("/crm/projects/o1"), null);
  assert.equal(safeCrmReturnTo("/crm/../login"), null);
});

test("opening a project remembers the screen it was opened from", () => {
  assert.equal(
    crmProjectOpenHref("o_demo", "/crm/calendar?mode=day&day=2026-12-22"),
    "/crm/projects/o_demo?returnTo=%2Fcrm%2Fcalendar%3Fmode%3Dday%26day%3D2026-12-22",
  );
});
