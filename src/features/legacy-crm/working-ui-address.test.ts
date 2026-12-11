import assert from "node:assert/strict";
import { test } from "node:test";
import { workingUiAddress } from "./working-ui-address";
import { directWorkspacePresentation } from "./direct-workspace-presentation";

test("only working project cards open directly", () => {
  assert.equal(workingUiAddress("/crm/projects/order-a1"), "/legacy-crm?workspace=project#/order/order-a1");
  for (const path of ["/crm", "/crm/projects", "/crm/leads", "/crm/agent", "/mail", "/crm/projects/a%2fb", "/crm/section/accounting"]) {
    assert.equal(workingUiAddress(path), null);
  }
});

test("the portrait patch is idempotent and leaves code outside the header untouched", () => {
  const existing = '<div class="topbar-user-pill" title="${academyEsc(u.name)}">${academyEsc(u.name)} · ${T(u.role)}</div>';
  const original = ["before", existing, "after"].join("\n");
  const result = directWorkspacePresentation(original);
  assert.match(result, /class="crm-topbar-portrait"/);
  assert.match(result, /^before\n.*\nafter$/s);
  assert.equal(directWorkspacePresentation(result), result);
});
