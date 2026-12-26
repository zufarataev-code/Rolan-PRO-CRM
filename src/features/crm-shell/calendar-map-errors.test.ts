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
});

test("on a phone the calendar is compact: the map can be hidden, the cards come first", async () => {
  const { readFile } = await import("node:fs/promises");
  const page = await readFile(new URL("../../../app/crm/calendar/page.tsx", import.meta.url), "utf8");
  const css = await readFile(new URL("../../../app/crm/crm.css", import.meta.url), "utf8");
  // The map's own switch is on the screen itself, not only in the top bar that a phone does not show.
  assert.match(page, /"Скрыть карту" : "Показать карту"/);
  assert.match(page, /matchMedia\("\(min-width: 1024px\)"\)/);
  assert.match(page, /order-last lg:order-none/);
  // The kind tiles wrap into a grid on a phone, so none are cut off at 390px.
  assert.match(css, /@media \(max-width: 639px\) \{\s*\.rp-crm \.crm-cal-kinds:not\(\.crm-cal-work-chips\) \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(page, /INSTALLER_WORK_CHIPS/);
  assert.match(page, /crm-cal-work-chips/);
  assert.doesNotMatch(page, /Мои монтажи/);
  // Owner, 2026-12-26: the week is never laid out like the day. On a phone it is day columns that
  // scroll sideways, a column at a time; on a computer seven columns.
  assert.match(page, /crm-cal-board flex snap-x snap-mandatory[^"]*overflow-x-auto[^"]*lg:grid lg:grid-cols-7/);
  assert.match(page, /crm-cal-day [^"]*w-\[78%\] max-w-\[300px\][^"]*snap-start/);
  assert.doesNotMatch(page, /crm-cal-board flex flex-col/);
  // A new week opens on the chosen day, not on Monday.
  assert.match(page, /board\.scrollLeft \+= column\.getBoundingClientRect\(\)\.left/);
});
