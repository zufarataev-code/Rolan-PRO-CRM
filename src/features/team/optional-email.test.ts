import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { LIVING_GLASS_CSS } from "../legacy-crm/living-glass";

test("a blank employee email becomes an internal login", () => {
  const service = readFileSync("src/features/team/service.ts", "utf8");
  assert.match(service, /staff-\$\{suffix\}@rolanpro\.internal/);
  assert.match(service, /unusedLoginEmail/);
  assert.match(service, /ensureLegacyIdentity/);
  const route = readFileSync("app/api/v1/team/route.ts", "utf8");
  assert.match(route, /Почта необязательна/);
  assert.doesNotMatch(route, /Нужны почта, имя, роли и пароль/);
});

test("the new employee form defaults to installer and keeps role names readable", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /teamRoleCheckboxes\(\['INSTALLER'\]\)/);
  assert.match(html, /Монтажник — свои работы и фотоотчёт/);
  assert.match(html, /team-member-modal/);
  assert.match(LIVING_GLASS_CSS, /\.modal-content\.team-member-modal/);
  assert.match(LIVING_GLASS_CSS, /#E8F5EF !important/);
});
