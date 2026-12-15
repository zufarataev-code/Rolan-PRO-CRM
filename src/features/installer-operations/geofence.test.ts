import assert from "node:assert/strict";
import test from "node:test";

import { GEOFENCE_MILES, INSTALLER_GEOFENCE_ENABLED, geofenceDecision, haversineMiles, shiftMayOpen, withinGeofence, workMinutes } from "./geofence";

const office = { lat: 34.136, lng: -118.774 };
const nearby = { lat: 34.14, lng: -118.774 };
const far = { lat: 34.2, lng: -118.9 };

test("one mile is the fence, and the shift opens at 7 or 8", () => {
  assert.equal(INSTALLER_GEOFENCE_ENABLED, false);
  assert.ok(haversineMiles(office, nearby) < GEOFENCE_MILES);
  assert.equal(withinGeofence(office, nearby), true);
  assert.equal(withinGeofence(office, far), false);
  assert.equal(shiftMayOpen(7), true);
  assert.equal(shiftMayOpen(8), true);
  assert.equal(shiftMayOpen(9), false);
  assert.equal(workMinutes(new Date("2026-12-15T15:00:00Z"), new Date("2026-12-15T17:30:00Z")), 150);
});

test("the fence blocks a far installer unless the owner overrides, and it does nothing while off", () => {
  assert.deepEqual(geofenceDecision({ enabled: false, installer: far, site: office, localHour: 6 }), { allowed: true, reason: null, override: false, miles: null });
  assert.equal(geofenceDecision({ enabled: true, installer: far, site: office, localHour: 8 }).reason, "outside_geofence");
  assert.equal(geofenceDecision({ enabled: true, installer: nearby, site: office, localHour: 7 }).allowed, true);
  assert.equal(geofenceDecision({ enabled: true, installer: far, site: office, localHour: 8, ownerOverride: true }).override, true);
  assert.equal(geofenceDecision({ enabled: true, installer: null, site: null, localHour: 8 }).reason, "site_not_geocoded");
  assert.equal(geofenceDecision({ enabled: true, installer: nearby, site: office, localHour: 10 }).reason, "shift_not_open");
});
