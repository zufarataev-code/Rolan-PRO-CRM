import assert from "node:assert/strict";
import test from "node:test";

import { destinationForRoles } from "./destination";

test("владелец и менеджер попадают в новый интерфейс /crm", () => {
  assert.equal(destinationForRoles(["OWNER"]), "/crm");
  assert.equal(destinationForRoles(["MANAGER"]), "/crm");
});

test("специалист по установке попадает в свой кабинет в /crm, замерщик пока в рабочую CRM", () => {
  assert.equal(destinationForRoles(["CONSULTANT"]), "/legacy-crm");
  assert.equal(destinationForRoles(["INSTALLER"]), "/crm");
});

test("при нескольких ролях выигрывает более широкая", () => {
  // Кто был замерщиком в последний раз, того /crm сам отправит в его кабинет (field-cabinet.ts).
  assert.equal(destinationForRoles(["INSTALLER", "CONSULTANT"]), "/crm");
  assert.equal(destinationForRoles(["MANAGER", "CONSULTANT"]), "/crm");
});

test("без известных ролей пользователь остаётся на входе", () => {
  assert.equal(destinationForRoles([]), "/login");
  assert.equal(destinationForRoles(["UNKNOWN"]), "/login");
});
