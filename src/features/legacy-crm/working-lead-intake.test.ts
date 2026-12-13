import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { workingLeadIntakeHtml } from "./working-lead-intake";

test("working CRM page still refreshes leads but never schedules automatic projects", () => {
  const source = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const result = workingLeadIntakeHtml(source);
  assert.match(result, /startCanonicalLeadsPolling\(\);/);
  assert.doesNotMatch(result, /^\s+startLeadAutoProjects\(\);/m);
  assert.match(result, /action === 'claim' \? \{ confirmed_by_manager: true \} : \{\}/);
  assert.match(result, /await claimCanonicalLead\(leadId, 'claim'\)/);
  assert.match(result, /await claimCanonicalLead\(leadId, 'complete'\)/);
  assert.equal(workingLeadIntakeHtml(result), result);
});
