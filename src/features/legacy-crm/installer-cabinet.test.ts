import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { INSTALLER_CABINET_CSS, INSTALLER_CABINET_HTML } from "./installer-cabinet";

test("the installer cabinet uses the light ocean scrim and sends the calendar to the unified screen", () => {
  assert.match(INSTALLER_CABINET_CSS, /bg-ocean-1280/);
  assert.match(INSTALLER_CABINET_CSS, /rgb\(214 236 226 \/ \.28\)/);
  assert.match(INSTALLER_CABINET_CSS, /#8FD0B4/);
  assert.match(INSTALLER_CABINET_CSS, /installer-search-toggle/);
  assert.match(INSTALLER_CABINET_CSS, /#145a4c/);
  assert.match(INSTALLER_CABINET_HTML, /\/crm\/calendar/);
  assert.match(INSTALLER_CABINET_HTML, /2600/);
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /key === 'calendar' && user\?\.role === 'installer'/);
  assert.match(readFileSync("private/legacy/crm-shell-models.js", "utf8"), /'installer'/);
  assert.match(readFileSync("app/crm/calendar/page.tsx", "utf8"), /Мои монтажи/);
  assert.match(readFileSync("app/crm/calendar/page.tsx", "utf8"), /event\.mine === false/);
  assert.match(readFileSync("app/crm/crm.css", "utf8"), /@layer utilities/);
  assert.match(html, /installerAfterPhotosRequired/);
  assert.match(html, /Начать смену/);
  assert.match(html, /Завершить смену/);
  assert.match(html, /installer-service-ring-dial/);
  assert.doesNotMatch(html, /ROLANPRO TECHNICAL SHEET/);
  assert.doesNotMatch(html, />Technical sheet</);
  assert.doesNotMatch(html, />Cut sheet</);
  assert.doesNotMatch(html, /Technical Sheet/);
  assert.doesNotMatch(html, /Cut Sheet/);
  assert.match(html, /function maskStaffSecret/);
  assert.match(html, /staffOwnerRecordsHtml/);
  assert.match(html, /Мои условия/);
  assert.match(html, /\['analytics', 'Неделя'/);
  assert.match(html, /installer-day-label/);
  assert.match(html, /installer-payout-value/);
  assert.match(INSTALLER_CABINET_CSS, /white-space: nowrap/);
  assert.match(INSTALLER_CABINET_CSS, /installer-week-service|installer-week \.installer-week-line/);
  assert.match(readFileSync("src/lib/auth/rbac.ts", "utf8"), /\/api\/v1\/crm-ui\/calendar/);
});
