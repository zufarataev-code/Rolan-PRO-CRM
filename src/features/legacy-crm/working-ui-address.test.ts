import assert from "node:assert/strict";
import { test } from "node:test";
import { workingUiAddress } from "./working-ui-address";
import { directWorkspacePresentation } from "./direct-workspace-presentation";

test("office links open the working view, not an embedded workspace", () => {
  assert.equal(workingUiAddress("/crm", true), "/legacy-crm");
  assert.equal(workingUiAddress("/crm/projects/order-a1", false), "/legacy-crm#/order/order-a1");
  assert.equal(workingUiAddress("/crm/leads", false), "/legacy-crm#/section/leads");
  assert.equal(workingUiAddress("/crm/agent", false), "/legacy-crm#/ai");
});

test("owner-only and unrelated routes retain their original access rules", () => {
  assert.equal(workingUiAddress("/crm/section/accounting", false), null);
  assert.equal(workingUiAddress("/crm/section/accounting", true), "/legacy-crm#/section/accounting");
  assert.equal(workingUiAddress("/mail", true), null);
  assert.equal(workingUiAddress("/crm/projects/a%2fb", true), null);
  assert.equal(workingUiAddress("/crm/section/unknown", true), null);
});

test("the portrait patch is idempotent and leaves code outside the header untouched", () => {
  const existing = '<div class="topbar-user-pill" title="${academyEsc(u.name)}">${academyEsc(u.name)} · ${T(u.role)}</div>';
  const original = ["before", existing, "after"].join("\n");
  const result = directWorkspacePresentation(original);
  assert.match(result, /class="crm-topbar-portrait"/);
  assert.match(result, /^before\n.*\nafter$/s);
  assert.equal(directWorkspacePresentation(result), result);
});
