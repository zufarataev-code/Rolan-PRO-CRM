import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { openDatePickerOnClick, shouldOpenDatePicker } from "./date-field";

// Owner, 2026-12-17: «по всей CRM, где нужно вносить дату, она работает криво».
test("every date and time field opens its calendar on a mouse click", () => {
  let opened = 0;
  const field = (type: string, extra: Record<string, unknown> = {}) => ({ tagName: "INPUT", type, showPicker: () => { opened += 1; }, ...extra });
  for (const type of ["date", "time", "datetime-local", "month"]) openDatePickerOnClick({ target: field(type), pointerType: "mouse" });
  assert.equal(opened, 4);
  openDatePickerOnClick({ target: field("text") });
  openDatePickerOnClick({ target: field("date", { disabled: true }) });
  openDatePickerOnClick({ target: field("date", { readOnly: true }) });
  openDatePickerOnClick({ target: { tagName: "DIV", type: "date", showPicker: () => { opened += 1; } } });
  assert.equal(opened, 4);
  assert.doesNotThrow(() => openDatePickerOnClick({ target: field("date", { showPicker: () => { throw new Error("already open"); } }) }));
});

test("a phone tap is left to the phone's own date wheel", () => {
  assert.equal(shouldOpenDatePicker({ tagName: "INPUT", type: "date", showPicker() {} }, "touch"), false);
  assert.equal(shouldOpenDatePicker({ tagName: "INPUT", type: "date" }, "mouse"), false);
});

test("the root layout mounts the opener once for the whole new interface", () => {
  const layout = readFileSync("app/layout.tsx", "utf8");
  assert.match(layout, /<DatePickerOpener \/>/);
});

test("on a phone every date field is a finger high, 16px and never wider than the screen", () => {
  for (const file of ["app/globals.css", "private/legacy/rolanpro-crm-cloud.html"]) {
    const css = readFileSync(file, "utf8");
    assert.match(css, /@media \(max-width: 768px\) \{\s*input\[type="date"\], input\[type="time"\], input\[type="datetime-local"\], input\[type="month"\] \{[^}]*min-height: 44px; font-size: 16px;/, file);
    assert.match(css, /input\[type="month"\]::-webkit-calendar-picker-indicator \{ opacity: 1; cursor: pointer; display: block; \}/, file);
  }
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /if \(event\.pointerType === 'touch'\) return;/);
});
