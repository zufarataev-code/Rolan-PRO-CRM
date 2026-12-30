import assert from "node:assert/strict";
import test from "node:test";

import { destinationForRoles } from "./destination";

test("владелец и менеджер попадают в новый интерфейс /crm", () => {
  assert.equal(destinationForRoles(["OWNER"]), "/crm");
  assert.equal(destinationForRoles(["MANAGER"]), "/crm");
});

test("полевые роли попадают в ту же рабочую CRM", () => {
  assert.equal(destinationForRoles(["CONSULTANT"]), "/legacy-crm");
  assert.equal(destinationForRoles(["INSTALLER"]), "/legacy-crm");
});

test("при нескольких ролях выигрывает более широкая", () => {
  assert.equal(destinationForRoles(["INSTALLER", "CONSULTANT"]), "/legacy-crm");
  assert.equal(destinationForRoles(["MANAGER", "CONSULTANT"]), "/crm");
});

test("без ролей пользователь остаётся на входе", () => {
  assert.equal(destinationForRoles([]), "/login");
});

test("нераспознанная офисная роль входит в /crm, а не обратно на вход", () => {
  assert.equal(destinationForRoles(["UNKNOWN"]), "/crm");
  assert.equal(destinationForRoles(["SALES_LEAD"]), "/crm");
  assert.equal(destinationForRoles(["sales"]), "/crm");
  assert.equal(destinationForRoles(["Менеджер"]), "/crm");
});
