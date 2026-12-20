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
