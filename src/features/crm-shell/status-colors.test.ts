import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { CALENDAR_KIND_COLORS, CALENDAR_WORK_COLORS, STAGE_NEON, STAGE_BASE } from "./status-colors";
import { stageNeon } from "./stage-neon";
import { CALENDAR_TASK_PALETTE } from "./task-form";

test("the approved bright calendar is the same palette as the project funnel and task colours", () => {
  assert.deepEqual(CALENDAR_KIND_COLORS, { consultation:"#3b82f6", measure:"#f5b82e", install:"#22c55e", complaint:"#ef4444", task:"#7c3aed" });
  for (const [stage,kind] of [["consult","consultation"],["measure","measure"],["install","install"]] as const) {
    assert.equal(stageNeon(stage,"unused"), CALENDAR_KIND_COLORS[kind]);
    assert.equal(STAGE_BASE[stage], CALENDAR_KIND_COLORS[kind]);
  }
  assert.equal(new Set(Object.values(STAGE_NEON)).size,9);
  assert.equal(CALENDAR_TASK_PALETTE.find(x=>x.id==="electric")?.color,CALENDAR_WORK_COLORS.electric);
  assert.equal(CALENDAR_TASK_PALETTE.find(x=>x.id==="finish")?.color,CALENDAR_WORK_COLORS.finish);
  assert.equal(CALENDAR_TASK_PALETTE.find(x=>x.id==="film")?.color,CALENDAR_KIND_COLORS.install);
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html","utf8");
  assert.match(legacy,/RP_ENTITY\.stageBase\[stage\.id\]/);
  assert.match(legacy,/RP_ENTITY\.calendarKind\?\.\[type\]/);
});
