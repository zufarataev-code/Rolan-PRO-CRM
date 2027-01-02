import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { googleMapsErrorCode, googleMapsErrorReason } from "./calendar-map-errors";

test("Google's console line gives the reason the map is refused", () => {
  assert.equal(
    googleMapsErrorCode("Google Maps JavaScript API error: BillingNotEnabledMapError\nhttps://developers.google.com/maps/documentation/javascript/error-messages#billing-not-enabled-map-error"),
    "BillingNotEnabledMapError",
  );
  assert.equal(googleMapsErrorCode("Google Maps JavaScript API error: RefererNotAllowedMapError"), "RefererNotAllowedMapError");
  assert.equal(googleMapsErrorCode("Google Maps JavaScript API warning: RetiredVersion"), null, "a warning does not switch the map");
  assert.equal(googleMapsErrorCode("Some other error"), null);
  assert.match(googleMapsErrorReason("BillingNotEnabledMapError"), /оплата/);
  assert.match(googleMapsErrorReason("RefererNotAllowedMapError"), /адреса CRM/);
  assert.match(googleMapsErrorReason("Unknown"), /не принял/);
});

test("the calendar map falls back to the free map instead of Google's error window", () => {
  const source = readFileSync("src/features/crm-shell/calendar-map.tsx", "utf8");
  assert.match(source, /watchGoogleErrors\(\)/, "listens for Google's refusal");
  assert.match(source, /loadLeaflet\(\)/, "loads the free map");
  assert.match(source, /sha256-20nQCchB9co0qIjJZRGuk2\/Z9VM\+kNiyxNV1lvTlZBo=/, "the same Leaflet build, checked by hash");
  assert.match(source, /provider === "free"/);
  assert.match(source, /Карта временно недоступна/);
  assert.match(source, /gm-err-container/);
  const unavailable = source.slice(source.indexOf('if (neon && provider === "unavailable")'), source.indexOf("return (\n    <section className={cnMap"));
  assert.match(unavailable, /Маршрут: \{routeDayLabel\}/, "the day route stays when the embedded map is down");
  assert.match(unavailable, /role === "owner" && googleError/, "the owner sees Google's error name on the placeholder");
  assert.match(unavailable, /Google: \{googleError\}/);
});

test("on a phone the calendar is compact: the map can be hidden, the cards come first", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../../../app/crm/calendar/page.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../../../app/crm/crm.css", import.meta.url), "utf8");
  // The map's own switch is on the screen itself, not only in the top bar that a phone does not show.
  assert.match(page, /"Скрыть карту" : "Показать карту"/);
  assert.match(page, /matchMedia\("\(min-width: 1024px\)"\)/);
  assert.doesNotMatch(page, /order-last lg:order-none/);
  assert.ok(page.indexOf("crm-cal-board") < page.indexOf("<CalendarMap"), "the week grid stands above the map");
  // The kind tiles wrap into a grid on a phone, so none are cut off at 390px.
  assert.match(css, /@media \(max-width: 639px\) \{\s*\.rp-crm \.crm-cal-kinds:not\(\.crm-cal-work-chips\) \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  // Owner, 2026-12-26 «один в один»: the installer has the owner's kind tiles, not chips of his own.
  assert.doesNotMatch(page, /INSTALLER_WORK_CHIPS/);
  assert.doesNotMatch(page, /crm-cal-work-chips/);
  assert.doesNotMatch(page, /Мои монтажи/);
  // Owner, 2026-12-26: the week is never laid out like the day. On a phone it is all seven days at once
  // by the hour (PhoneWeek); on a computer seven columns of cards.
  assert.match(page, /<PhoneWeek\b/);
  assert.match(page, /crm-cal-board hidden lg:grid lg:grid-cols-7/);
  assert.doesNotMatch(page, /crm-cal-board flex flex-col/);
  assert.doesNotMatch(page, /snap-x|overflow-x-auto/);
});

test("a delayed free-map resize cannot touch the removed map on navigation", () => {
  const source = readFileSync("src/features/crm-shell/calendar-map.tsx", "utf8");
  assert.match(source, /window.clearTimeout\(initialResizeTimer.current\)/);
  assert.match(source, /mapRef.current\?\.map === map && el.isConnected/);
  assert.match(source, /mapRef.current !== current \|\| !current.el.isConnected/);
});
