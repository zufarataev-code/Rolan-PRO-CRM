import assert from "node:assert/strict";
import test from "node:test";

import { activeHoliday, holidayGreetingLine, localDay, normalizeHolidayDecorSettings } from "./holiday-calendar";

const at = (iso: string) => new Date(iso);

test("December shows the New Year Santa hat with the run-up greeting", () => {
  const holiday = activeHoliday(at("2026-12-08T18:00:00Z"));
  assert.equal(holiday?.key, "new_year");
  assert.equal(holiday?.icon, "santa_hat");
  assert.equal(holiday?.greetingRu, "С наступающим Новым годом!");
  assert.equal(holiday?.greetingEn, "Happy Holidays!");
});

test("January 1–7 says Happy New Year, January 8 has no decor", () => {
  assert.equal(activeHoliday(at("2027-01-03T20:00:00Z"))?.greetingEn, "Happy New Year!");
  assert.equal(activeHoliday(at("2027-01-07T20:00:00Z"))?.key, "new_year");
  assert.equal(activeHoliday(at("2027-01-08T20:00:00Z")), null);
});

test("the day is counted in Los Angeles time, not UTC", () => {
  // 2026-12-01 05:00 UTC is still November 30 in LA.
  assert.deepEqual(localDay(at("2026-12-01T05:00:00Z")), { year: 2026, month: 11, day: 30 });
  assert.notEqual(activeHoliday(at("2026-12-01T05:00:00Z"))?.key, "new_year");
  assert.equal(activeHoliday(at("2026-12-01T09:00:00Z"))?.key, "new_year");
});

test("other holidays: Valentine's, July 4, Halloween, Thanksgiving week", () => {
  assert.equal(activeHoliday(at("2027-02-14T20:00:00Z"))?.icon, "heart");
  assert.equal(activeHoliday(at("2027-02-06T20:00:00Z")), null);
  assert.equal(activeHoliday(at("2027-07-04T20:00:00Z"))?.icon, "firework");
  assert.equal(activeHoliday(at("2027-10-31T20:00:00Z"))?.icon, "pumpkin");
  // Thanksgiving 2026 is Thursday, November 26: decor from Friday the 20th through Friday the 27th.
  assert.equal(activeHoliday(at("2026-11-20T20:00:00Z"))?.key, "thanksgiving");
  assert.equal(activeHoliday(at("2026-11-27T20:00:00Z"))?.key, "thanksgiving");
  assert.equal(activeHoliday(at("2026-11-28T20:00:00Z")), null);
  assert.equal(activeHoliday(at("2026-11-19T20:00:00Z")), null);
});

test("the owner's switch turns decor off entirely or holiday by holiday", () => {
  assert.equal(activeHoliday(at("2026-12-08T18:00:00Z"), normalizeHolidayDecorSettings({ enabled: false })), null);
  assert.equal(activeHoliday(at("2026-12-08T18:00:00Z"), normalizeHolidayDecorSettings({ disabled: ["new_year"] })), null);
  assert.equal(activeHoliday(at("2026-12-08T18:00:00Z"), normalizeHolidayDecorSettings(undefined))?.key, "new_year");
  assert.deepEqual(normalizeHolidayDecorSettings({ disabled: ["halloween", "bogus", 3] }).disabled, ["halloween"]);
});

test("a closing line for messages to the client", () => {
  const holiday = activeHoliday(at("2026-12-08T18:00:00Z"));
  assert.equal(holidayGreetingLine(holiday, "en"), "🎄 Happy Holidays from Rolan PRO!");
  assert.equal(holidayGreetingLine(holiday, "ru"), "🎄 С наступающим Новым годом! Ваша команда Rolan PRO");
  assert.equal(holidayGreetingLine(null, "en"), "");
});
