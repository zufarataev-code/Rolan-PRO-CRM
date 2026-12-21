import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-12-18 (voice): «я хотел выбрать замер, но он мне не дал это сделать и назначил только консультацию…
// если мы создаём проект вручную — человека уже проконсультировали, мы ему назначаем не консультацию, а замер».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

test("a new project's next step is the measurement, not a consultation", () => {
  const next = fn("orderPrimaryNextAction");
  const line = next.split("\n").find((row) => row.includes("o.status === 'new'")) ?? "";
  assert.match(line, /title: 'Назначить замер'/);
  assert.match(line, /scheduleMeasurementPrompt\('\$\{o\.id\}'\)/);
  assert.doesNotMatch(next, /title: 'Назначить консультацию'/);
});

test("the stage line of a new project skips the unbooked consultation and stands on the measurement", () => {
  const bar = fn("renderOrderCleanProgress");
  assert.match(bar, /const consultationSkipped = o\.status === 'new' && !o\.consultationAt;/);
  assert.match(bar, /if \(consultationSkipped\) activeStep = Math\.max\(activeStep, 2\);/);
  assert.match(bar, /\(i === 1 && consultationSkipped\)/);
  assert.match(bar, /scheduleConsultationPrompt\('\$\{o\.id\}'\)/, "a consultation can still be booked from its step");
});

test("«Назначить работу» in the calendar offers the measurement first", () => {
  assert.match(fn("openCalendarSchedulePicker"), /calendar-schedule-kind"><option value="measure" selected>Замер<\/option>/);
});
