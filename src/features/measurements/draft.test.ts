import assert from "node:assert/strict";
import test from "node:test";

import { measurementCaptureEnabled, parseMeasurementDraft } from "./draft";

test("the capture switch ships off", () => {
  assert.equal(measurementCaptureEnabled({}), false);
  assert.equal(measurementCaptureEnabled({ measurementCaptureEnabled: true }), true);
});

test("dictated sizes become draft rows and a line without both sizes is dropped", () => {
  const draft = parseMeasurementDraft("Спальня\nОкно у кровати 36 x 60 2 шт\nбез размера\nПлёнка solar");
  assert.equal(draft.rows.length, 1);
  assert.deepEqual(draft.rows[0], {
    room: "Спальня",
    name: "Окно у кровати 2 шт",
    widthIn: 36,
    heightIn: 60,
    qty: 2,
    film: "",
    notes: "",
  });
  assert.equal(draft.wishes[0], "Плёнка solar");
});
