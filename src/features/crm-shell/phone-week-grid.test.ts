import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { eventMinutes, weekBlockLabel, weekGridHours, weekGridLanes } from "./calendar";

test("event time reads as minutes, no time stays null", () => {
  assert.equal(eventMinutes("09:30"), 570);
  assert.equal(eventMinutes("3:00"), 180);
  assert.equal(eventMinutes(""), null);
  assert.equal(eventMinutes("весь день"), null);
});

test("the grid shows 8 to 18 and widens for early and late visits", () => {
  assert.deepEqual(weekGridHours([]), { start: 8, end: 18 });
  assert.deepEqual(weekGridHours([600, 840]), { start: 8, end: 18 });
  assert.deepEqual(weekGridHours([180, null, 1200]), { start: 3, end: 21 });
  assert.deepEqual(weekGridHours([23 * 60 + 30]), { start: 8, end: 24 });
});

test("overlapping visits stand side by side, the rest take the whole column", () => {
  const blocks = weekGridLanes([
    { item: "a", start: 540 },
    { item: "b", start: 570 },
    { item: "c", start: 840 },
    { item: "d", start: 540 },
  ]);
  const by = Object.fromEntries(blocks.map((block) => [block.item, block]));
  assert.equal(by.c.lanes, 1);
  assert.equal(by.c.lane, 0);
  assert.equal(by.a.lanes, 3);
  assert.equal(new Set([by.a.lane, by.b.lane, by.d.lane]).size, 3);
  // An hour after the first one, a lane is free again.
  const later = weekGridLanes([{ item: "x", start: 540 }, { item: "y", start: 600 }]);
  assert.deepEqual(later.map((block) => block.lanes), [1, 1]);
});

test("a narrow block shows initials, a full one the name", () => {
  assert.equal(weekBlockLabel("Valar Atomics", 1), "Valar Atomics");
  assert.equal(weekBlockLabel("Valar Atomics", 2), "VA");
  assert.equal(weekBlockLabel("Frank", 3), "Fr");
});

test("on a phone the week is a grid of seven days by the hour; the computer keeps its seven columns", () => {
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(page, /<PhoneWeek\b/);
  assert.match(page, /className="crm-wk lg:hidden"/);
  assert.match(page, /crm-cal-board hidden lg:grid lg:grid-cols-7/);
  assert.match(page, /repeat\(7, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(page, /snap-x|overflow-x-auto/);
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /\.crm-wk-block \{/);
  assert.match(css, /data-rp-crm-theme="emerald"\] \.rp-crm \.crm-wk-block/);
});
