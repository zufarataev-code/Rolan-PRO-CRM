import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

test("calendar cards keep people and the address as compact chips", () => {
  const page = readFileSync("app/crm/calendar/page.tsx", "utf8");
  assert.match(page, /crm-cal-chip/);
  assert.match(page, /event\.people\.split/);
  assert.match(page, /!compact && event\.note/);
});
