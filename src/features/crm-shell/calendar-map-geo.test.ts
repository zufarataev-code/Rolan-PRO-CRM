import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { cachedPoint, clusterPins, pointsForOpeningView, usablePoint } from "./calendar-map-geo";

test("a failed geocode is not a point on the orders map", () => {
  assert.equal(usablePoint(0, 0), null);
  assert.equal(usablePoint(null, null), null);
  assert.equal(usablePoint("", ""), null);
  assert.equal(usablePoint(Number.NaN, -118.2), null);
  assert.deepEqual(usablePoint(34.15, -118.8), { lat: 34.15, lng: -118.8 });
  assert.equal(cachedPoint({ notFound: true, lat: 34.1, lng: -118.2 }), null);
  assert.equal(cachedPoint({ lat: 0, lon: 0 }), null);
  assert.deepEqual(cachedPoint({ lat: 34.14, lon: -118.25 }), { lat: 34.14, lng: -118.25 });
});

test("the orders map opens on Greater LA pins, not on one bad point across the world", () => {
  const orders = [
    { lat: 34.05, lng: -118.25 },
    { lat: 34.16, lng: -118.84 },
    { lat: 0, lng: 0 },
    { lat: 51.5, lng: -0.12 },
  ];
  const view = pointsForOpeningView(orders, { lat: 34.15, lng: -118.8 });
  assert.equal(view.some((point) => point.lat === 0 && point.lng === 0), false);
  assert.equal(view.some((point) => point.lat === 51.5), false, "a pin outside Greater LA does not open the world view");
  assert.ok(view.some((point) => point.lat === 34.05));
  assert.ok(view.some((point) => point.lng === -118.8), "the office stays in the Greater LA view");
  const onlyOffice = pointsForOpeningView([{ lat: 0, lng: 0 }], { lat: 34.15, lng: -118.8 });
  assert.deepEqual(onlyOffice, [{ lat: 34.15, lng: -118.8 }]);
});

test("orders on the same spot become one cluster", () => {
  const groups = clusterPins([
    { point: { lat: 34.05001, lng: -118.25001 }, id: 1 },
    { point: { lat: 34.05002, lng: -118.25002 }, id: 2 },
    { point: { lat: 34.2, lng: -118.5 }, id: 3 },
  ]);
  assert.equal(groups.length, 2);
  assert.equal(groups.find((group) => group.items.length === 2)?.items.length, 2);
});

test("the orders map stays on the classic roadmap, with touch zoom and a fresh lookup after a failed cache", () => {
  const source = readFileSync("src/features/crm-shell/calendar-map.tsx", "utf8");
  assert.match(source, /gestureHandling: "greedy"/);
  assert.match(source, /mapTypeId: "roadmap"/);
  assert.match(source, /rp-crm-geocache:v2/);
  assert.match(source, /pointsForOpeningView/);
  assert.match(source, /На весь экран/);
  assert.match(source, /Приблизить/);
  assert.doesNotMatch(source, /NEON_MAP_STYLES/);
  assert.doesNotMatch(source, /styles \}/);
  assert.doesNotMatch(source, /mapId/);
  const css = readFileSync("app/crm/crm.css", "utf8");
  assert.match(css, /\.crm-cal-map\.is-full \.crm-cal-map-canvas/);
  assert.match(css, /\.crm-cal-map-stage \{[^}]*display: flex/);
  assert.doesNotMatch(css, /crm-cal-neon-map \.crm-cal-map-canvas \{ background: #041c1a/);
  const models = readFileSync("private/legacy/crm-shell-models.js", "utf8");
  assert.match(models, /lat === 0 && lon === 0/);
});
