import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { leadCadenceStopped, leadNurtureDue } from "./lead-cadence";

test("nurture is due on an open lead and stops when a project exists", () => {
  const lead = { id: "l1", status: "new", receivedAt: new Date(Date.now() - 4 * 86_400_000).toISOString() };
  assert.equal(leadNurtureDue(lead), "day 3");
  assert.equal(leadCadenceStopped(lead), false);
  assert.equal(leadNurtureDue({ ...lead, projectId: "o1" }), null);
  assert.equal(leadCadenceStopped({ ...lead, status: "converted" }), true);
});

test("project nurture texts are not sent once the lead is a project", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(html, /fu_nurture'\)\) continue/);
});
