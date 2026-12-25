import assert from "node:assert/strict";
import test from "node:test";

import { destinationForActiveRole, resolveActiveRole } from "./active-role";

test("the chosen role is used only when the person holds it", () => {
  assert.equal(resolveActiveRole(["CONSULTANT", "INSTALLER"], "INSTALLER", "CONSULTANT"), "INSTALLER");
  assert.equal(resolveActiveRole(["CONSULTANT", "INSTALLER"], "OWNER", "INSTALLER"), "INSTALLER");
  assert.equal(resolveActiveRole(["CONSULTANT", "INSTALLER"], "OWNER", "MANAGER"), "CONSULTANT");
  assert.equal(resolveActiveRole(["INSTALLER"], null, null), "INSTALLER");
});

test("installer and measurer open the existing field cabinet", () => {
  assert.equal(destinationForActiveRole("INSTALLER"), "/legacy-crm");
  assert.equal(destinationForActiveRole("CONSULTANT"), "/legacy-crm");
  assert.equal(destinationForActiveRole("OWNER"), "/crm");
  assert.equal(destinationForActiveRole("MANAGER"), "/crm");
});
