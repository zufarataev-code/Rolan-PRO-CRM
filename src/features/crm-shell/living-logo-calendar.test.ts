import assert from "node:assert/strict";
import test from "node:test";

import { livingLogoSeason } from "./living-logo-calendar";

test("the CRM logo changes at California holiday dates", () => {
  const cases = [
    ["2026-07-04T06:59:59Z", "regular"],
    ["2026-07-04T07:00:00Z", "independence"],
    ["2026-07-05T07:00:00Z", "regular"],
    ["2026-10-24T06:59:59Z", "regular"],
    ["2026-10-24T07:00:00Z", "halloween"],
    ["2026-11-01T06:59:59Z", "halloween"],
    ["2026-11-01T07:00:00Z", "regular"],
    ["2026-12-01T07:59:59Z", "regular"],
    ["2026-12-01T08:00:00Z", "winter"],
    ["2026-12-25T17:00:00Z", "winter"],
    ["2027-01-01T08:00:00Z", "winter"],
    ["2027-01-08T07:59:59Z", "winter"],
    ["2027-01-08T08:00:00Z", "regular"],
  ];
  for (const [instant, season] of cases) {
    assert.equal(livingLogoSeason(new Date(instant)), season, instant);
  }
});
