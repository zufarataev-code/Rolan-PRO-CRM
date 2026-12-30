import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("server diagnose finds the production Node binary and keeps later checks running", () => {
  const workflow = readFileSync(".github/workflows/server-diagnose.yml", "utf8");
  assert.match(workflow, /\/home\/runcloud\/rolanpro-runtime\/bin\/node/);
  assert.match(workflow, /Calendar staff roles \(no contact data\)[\s\S]*if: always\(\)/);
  assert.match(workflow, /Google Maps key \(set or not, no key printed\)[\s\S]*if: always\(\)/);
  assert.match(workflow, /continue-on-error: true/);
  assert.match(workflow, /calendarScope/);
  assert.match(workflow, /ownerWeekCount/);
  assert.doesNotMatch(workflow, /full_name.*console\.log/);
  assert.doesNotMatch(workflow, /must_change_password/);
  assert.doesNotMatch(workflow, /mustChangePassword/);
});
