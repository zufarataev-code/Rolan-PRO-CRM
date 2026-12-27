import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { easterSunday, holidayPreviewSeason, livingLogoSeason } from "./living-logo-calendar";

test("new year is falling snow on the letters, with no cap, and the holiday switch still turns it off", () => {
  const logo = readFileSync("src/features/crm-shell/living-logo.tsx", "utf8");
  assert.match(logo, /newyear: Flakes/);
  assert.doesNotMatch(logo, /rp-living-logo__cap/);
  assert.match(logo, /rp-living-logo__snow/);
  assert.match(logo, /HOLIDAY_KEY = "rp-holiday-logo"/);
  assert.match(logo, /holidayPreviewFromLocation/);
});

test("Easter 2026 is 5 April, and the logo uses that week", () => {
  assert.deepEqual(easterSunday(2026), { y: 2026, m: 4, d: 5 });
  assert.equal(livingLogoSeason(new Date("2026-04-05T19:00:00Z")), "easter");
  assert.equal(livingLogoSeason(new Date("2026-03-29T19:00:00Z")), "easter");
  assert.equal(livingLogoSeason(new Date("2026-04-06T19:00:00Z")), "easter");
  assert.equal(livingLogoSeason(new Date("2026-03-28T19:00:00Z")), "regular");
  assert.equal(livingLogoSeason(new Date("2026-04-07T19:00:00Z")), "regular");
});

test("the logo shows a holiday only inside its Los Angeles window, otherwise the plain mark", () => {
  const cases: Array<[string, string]> = [
    ["2026-02-06T20:00:00Z", "regular"],
    ["2026-02-07T20:00:00Z", "valentine"],
    ["2026-02-14T20:00:00Z", "valentine"],
    ["2026-02-15T20:00:00Z", "regular"],
    ["2026-03-19T19:00:00Z", "regular"],
    ["2026-03-20T19:00:00Z", "navruz"],
    ["2026-03-21T19:00:00Z", "navruz"],
    ["2026-03-22T19:00:00Z", "regular"],
    ["2026-05-18T19:00:00Z", "regular"],
    ["2026-05-19T19:00:00Z", "memorial"],
    ["2026-05-25T19:00:00Z", "memorial"],
    ["2026-05-26T19:00:00Z", "regular"],
    ["2026-06-26T19:00:00Z", "regular"],
    ["2026-06-27T19:00:00Z", "independence"],
    ["2026-07-04T19:00:00Z", "independence"],
    ["2026-07-05T19:00:00Z", "regular"],
    ["2026-10-19T19:00:00Z", "regular"],
    ["2026-10-20T19:00:00Z", "halloween"],
    ["2026-10-31T18:00:00Z", "halloween"],
    ["2026-11-01T19:00:00Z", "regular"],
    ["2026-11-20T20:00:00Z", "thanksgiving"],
    ["2026-11-26T20:00:00Z", "thanksgiving"],
    ["2026-11-27T20:00:00Z", "thanksgiving"],
    ["2026-11-28T20:00:00Z", "regular"],
    ["2026-12-14T20:00:00Z", "regular"],
    ["2026-12-15T20:00:00Z", "newyear"],
    ["2026-12-23T20:00:00Z", "newyear"],
    ["2026-12-24T20:00:00Z", "christmas"],
    ["2026-12-25T20:00:00Z", "christmas"],
    ["2026-12-26T20:00:00Z", "christmas"],
    ["2026-12-27T20:00:00Z", "newyear"],
    ["2027-01-07T20:00:00Z", "newyear"],
    ["2027-01-08T20:00:00Z", "regular"],
  ];
  for (const [instant, season] of cases) {
    assert.equal(livingLogoSeason(new Date(instant)), season, instant);
  }
});

test("a preview query picks the holiday, and an unknown value leaves the calendar in charge", () => {
  assert.equal(holidayPreviewSeason("halloween"), "halloween");
  assert.equal(holidayPreviewSeason("July-4"), "independence");
  assert.equal(holidayPreviewSeason("none"), "regular");
  assert.equal(holidayPreviewSeason("patrick"), null);
  assert.equal(livingLogoSeason(new Date("2026-06-01T19:00:00Z"), "halloween"), "halloween");
  assert.equal(livingLogoSeason(new Date("2026-12-27T20:00:00Z"), "none"), "regular");
  assert.equal(livingLogoSeason(new Date("2026-12-27T20:00:00Z"), "unknown"), "newyear");
});

test("reduced motion keeps a still holiday mark and does not hide the decoration", () => {
  const css = readFileSync("app/crm/living-logo.css", "utf8");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /animation: none/);
  assert.doesNotMatch(css, /prefers-reduced-motion: reduce\) \{\s*\.rp-living-logo__snow \{ display: none; \}/);
});
