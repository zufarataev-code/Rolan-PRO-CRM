import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { LIVING_LOGO_HOLIDAYS, easterSunday, livingLogoSeason } from "./living-logo-calendar";

test("new year is falling snow on the letters, with no cap, and the holiday switch still turns it off", () => {
  const logo = readFileSync("src/features/crm-shell/living-logo.tsx", "utf8");
  assert.match(logo, /newyear: Flakes/);
  assert.doesNotMatch(logo, /rp-living-logo__cap/);
  assert.match(logo, /rp-living-logo__snow/);
  assert.match(logo, /HOLIDAY_KEY = "rp-holiday-logo"/);
});

test("holiday windows live in one config so a new date is one more row", () => {
  const ids = LIVING_LOGO_HOLIDAYS.map((holiday) => holiday.id);
  assert.deepEqual(ids, ["newyear", "christmas", "valentine", "navruz", "easter", "memorial", "independence", "halloween", "thanksgiving"]);
  const logo = readFileSync("src/features/crm-shell/living-logo.tsx", "utf8");
  for (const id of ids) assert.match(logo, new RegExp(`${id}:`));
  const css = readFileSync("app/crm/living-logo.css", "utf8");
  assert.match(css, /prefers-reduced-motion:\s*reduce/);
});

test("Easter 2026 is 5 April, and the logo uses that week", () => {
  assert.deepEqual(easterSunday(2026), { y: 2026, m: 4, d: 5 });
  assert.equal(livingLogoSeason(new Date("2026-04-05T19:00:00Z")), "easter");
  assert.equal(livingLogoSeason(new Date("2026-03-29T19:00:00Z")), "easter");
  assert.equal(livingLogoSeason(new Date("2026-04-06T19:00:00Z")), "easter");
  assert.equal(livingLogoSeason(new Date("2026-03-28T19:00:00Z")), "regular");
});

test("the logo shows the open holiday, otherwise no animation, in Los Angeles", () => {
  const cases: Array<[string, string]> = [
    ["2026-01-20T20:00:00Z", "regular"],
    ["2026-02-07T20:00:00Z", "valentine"],
    ["2026-02-15T20:00:00Z", "regular"],
    ["2026-03-21T19:00:00Z", "navruz"],
    ["2026-03-18T19:00:00Z", "regular"],
    ["2026-05-25T19:00:00Z", "memorial"],
    ["2026-05-18T19:00:00Z", "regular"],
    ["2026-05-19T19:00:00Z", "memorial"],
    ["2026-06-27T19:00:00Z", "independence"],
    ["2026-07-04T19:00:00Z", "independence"],
    ["2026-07-05T19:00:00Z", "regular"],
    ["2026-09-07T19:00:00Z", "regular"],
    ["2026-10-19T19:00:00Z", "regular"],
    ["2026-10-31T18:00:00Z", "halloween"],
    ["2026-11-01T19:00:00Z", "regular"],
    ["2026-11-26T20:00:00Z", "thanksgiving"],
    ["2026-11-28T20:00:00Z", "regular"],
    ["2026-12-14T20:00:00Z", "regular"],
    ["2026-12-15T20:00:00Z", "newyear"],
    ["2026-12-24T20:00:00Z", "christmas"],
    ["2026-12-25T20:00:00Z", "christmas"],
    ["2026-12-27T20:00:00Z", "newyear"],
    ["2027-01-07T20:00:00Z", "newyear"],
    ["2027-01-08T20:00:00Z", "regular"],
  ];
  for (const [instant, season] of cases) {
    assert.equal(livingLogoSeason(new Date(instant)), season, instant);
  }
});
