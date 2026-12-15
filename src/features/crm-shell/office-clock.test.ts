import assert from "node:assert/strict";
import test from "node:test";

import { OFFICE_HOURS, workdayStatus } from "./office-clock";

const at = (hour: number, minute: number) => new Date(Date.UTC(2026, 5, 15, hour + 7, minute));

test("the workday is 8:00 to 17:00 Los Angeles by default", () => {
  assert.deepEqual({ start: OFFICE_HOURS.startHour, end: OFFICE_HOURS.endHour, zone: OFFICE_HOURS.timeZone }, { start: 8, end: 17, zone: "America/Los_Angeles" });
  assert.equal(workdayStatus(at(7, 30)).label, "до начала");
  assert.equal(workdayStatus(at(7, 30)).progress, 0);
  const mid = workdayStatus(at(12, 30));
  assert.equal(mid.phase, "open");
  assert.equal(mid.label, "осталось 4ч 30м");
  assert.ok(mid.progress > 0.4 && mid.progress < 0.6);
  assert.equal(workdayStatus(at(17, 0)).label, "день завершён");
  assert.equal(workdayStatus(at(18, 5)).progress, 1);
  assert.equal(workdayStatus(at(8, 0)).label, "осталось 9ч 0м");
});
