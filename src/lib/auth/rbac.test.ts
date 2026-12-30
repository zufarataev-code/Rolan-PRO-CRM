import assert from "node:assert/strict";
import test from "node:test";

import { ROLE_CODES } from "@/lib/auth/constants";
import { getRolesForPath, hasAnyRole } from "@/lib/auth/rbac";
import { normalizeRoleCode } from "@/lib/auth/constants";

test("a manager login stored as manager, sales or Менеджер is the manager role", () => {
  assert.equal(normalizeRoleCode("manager"), ROLE_CODES.MANAGER);
  assert.equal(normalizeRoleCode("Sales"), ROLE_CODES.MANAGER);
  assert.equal(normalizeRoleCode("Менеджер"), ROLE_CODES.MANAGER);
  assert.equal(hasAnyRole(["manager"], [ROLE_CODES.MANAGER]), true);
  assert.equal(hasAnyRole(["sales"], [ROLE_CODES.MANAGER]), true);
  assert.equal(hasAnyRole(["installer"], [ROLE_CODES.MANAGER]), false);
});

test("manager can use the dedicated pricing API without gaining other settings access", () => {
  assert.deepEqual(getRolesForPath("/api/v1/settings/pricing"), [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  assert.deepEqual(getRolesForPath("/api/v1/settings/company-overhead"), [ROLE_CODES.OWNER]);
});

test("server AI gateway is limited to owner and manager", () => {
  assert.deepEqual(getRolesForPath("/api/v1/ai/claude"), [ROLE_CODES.OWNER, ROLE_CODES.MANAGER]);
  assert.deepEqual(getRolesForPath("/api/v1/ai/installer"), [ROLE_CODES.INSTALLER]);
});

test("the shared calendar is not limited to the four canonical roles", () => {
  assert.equal(getRolesForPath("/crm/calendar"), null);
  assert.equal(getRolesForPath("/api/v1/crm-ui/calendar"), null);
});

test("every employee opens the same legacy-crm route", () => {
  assert.deepEqual(getRolesForPath("/legacy-crm/survey"), [
    ROLE_CODES.OWNER,
    ROLE_CODES.MANAGER,
    ROLE_CODES.CONSULTANT,
    ROLE_CODES.INSTALLER,
  ]);
  assert.deepEqual(getRolesForPath("/legacy-crm/installer/jobs/job_123"), [
    ROLE_CODES.OWNER,
    ROLE_CODES.MANAGER,
    ROLE_CODES.CONSULTANT,
    ROLE_CODES.INSTALLER,
  ]);
  assert.deepEqual(getRolesForPath("/legacy-crm"), [
    ROLE_CODES.OWNER,
    ROLE_CODES.MANAGER,
    ROLE_CODES.CONSULTANT,
    ROLE_CODES.INSTALLER,
  ]);
});
