import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { applyGeofenceAction, geofenceSettings, keepGeofenceSessions, milesBetween, outsideGeofence } from "./geofence";

test("the geofence switch ships off and the default radius is one mile", () => {
  assert.deepEqual(geofenceSettings({}), { enabled: false, radiusMiles: 1 });
  assert.equal(outsideGeofence({}, { lat: 34.1, lon: -118.8 }, { lat: 35, lon: -118 }), false);
});

test("a point more than one mile away is outside", () => {
  const site = { lat: 34.15, lon: -118.8 };
  const near = { lat: 34.1505, lon: -118.8 };
  const far = { lat: 34.18, lon: -118.8 };
  assert.ok(milesBetween(site, near) < 1);
  assert.ok(milesBetween(site, far) > 1);
  const on = { installerGeofenceEnabled: true, installerGeofenceRadiusMiles: 1 };
  assert.equal(outsideGeofence(on, site, near), false);
  assert.equal(outsideGeofence(on, site, far), true);
});

test("hours are the time from start to finish", () => {
  const order: Record<string, unknown> = { id: "o1" };
  assert.equal(applyGeofenceAction(order, { action: "start", userId: "i1", at: "2026-12-22T16:00:00.000Z" }), "ok");
  assert.equal(applyGeofenceAction(order, { action: "finish", userId: "i1", at: "2026-12-22T18:30:00.000Z" }), "ok");
  assert.equal((order.laborHours as Record<string, number>).i1, 2.5);
});

test("a browser save cannot rewrite a geofence session while the switch is on", () => {
  const current = {
    settings: { installerGeofenceEnabled: true, installerGeofenceRadiusMiles: 1 },
    orders: [{ id: "o1", siteSessions: { i1: { startedAt: "2026-12-22T16:00:00.000Z" } }, laborHours: { i1: 1 } }],
  };
  const next = {
    settings: { installerGeofenceEnabled: false, installerGeofenceRadiusMiles: 9 },
    orders: [{ id: "o1", siteSessions: {}, laborHours: { i1: 8 } }],
  };
  keepGeofenceSessions(current, next);
  assert.equal(next.settings.installerGeofenceEnabled, true);
  assert.deepEqual(next.orders[0]?.laborHours, { i1: 1 });
});

test("«Приехал» pressed while «Поехал» is still being saved is repeated over the fresh state", () => {
  const route = readFileSync("app/api/v1/installer-geofence/route.ts", "utf8");
  const loop = route.slice(route.indexOf("for (let attempt"));
  assert.ok(loop.indexOf("findUnique") < loop.indexOf("updateMany"), "every attempt reads the workspace again");
  assert.match(loop, /if \(!saved\.count\) continue;/);
  assert.match(loop, /\}\n  return apiError\(409, "revision_conflict"/);
});
