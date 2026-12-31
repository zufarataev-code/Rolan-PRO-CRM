import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CALENDAR_KIND_COLORS, CALENDAR_WORK_COLORS } from "./status-colors";
import { CALENDAR_TASK_PALETTE } from "./task-form";

test("the approved bright calendar and task colours share the same palette", () => {
  assert.deepEqual(CALENDAR_KIND_COLORS, { consultation:"#3b82f6", measure:"#f5b82e", install:"#22c55e", complaint:"#ef4444", task:"#7c3aed" });
  assert.equal(CALENDAR_TASK_PALETTE.find(x=>x.id==="electric")?.color,CALENDAR_WORK_COLORS.electric);
  assert.equal(CALENDAR_TASK_PALETTE.find(x=>x.id==="finish")?.color,CALENDAR_WORK_COLORS.finish);
  assert.equal(CALENDAR_TASK_PALETTE.find(x=>x.id==="film")?.color,CALENDAR_KIND_COLORS.install);
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  assert.match(legacy,/RP_ENTITY\.calendarKind\?\.\[type\]/);
});
