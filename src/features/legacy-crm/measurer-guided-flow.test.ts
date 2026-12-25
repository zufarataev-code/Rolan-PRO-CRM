import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string): string {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = html.indexOf(") {", start) + 2; i < html.length; i += 1) {
    if (html[i] === "{") depth += 1;
    if (html[i] === "}") {
      depth -= 1;
      if (depth === 0) return html.slice(start, i + 1);
    }
  }
  throw new Error(`no end for ${name}`);
}

function guidedContext() {
  const ctx: Record<string, unknown> = {
    state: {},
    measureVisit: (o: { measureVisit?: object }) => o.measureVisit || {},
    measureAllWindows: (o: { measurements?: { rooms?: Array<{ windows?: Array<{ width?: number; height?: number }> }> } }) =>
      (o.measurements?.rooms || []).flatMap((room) => (room.windows || []).map((win) => ({ room, win }))),
  };
  vm.createContext(ctx);
  vm.runInContext(
    ["measurerGuidedPhotos", "measurerGuidedHasSizes", "measurerGuidedStepKey"].map(fn).join("\n"),
    ctx,
  );
  return ctx;
}

test("the measurer home opens the visit card instead of jumping straight into a status button", () => {
  assert.match(fn("renderMeasurerDashboard"), /openMeasurerGuidedVisit\('\$\{nextTask\.id\}'\)/);
  assert.match(fn("renderMeasurerList"), /openMeasurerGuidedVisit\('\$\{o\.id\}'\)/);
  assert.match(fn("renderOrderDetails"), /renderMeasurerGuidedVisit\(o\)/);
  assert.match(html, /u\.role === 'measurer' && o\.measurerId === u\.id/);
});

test("the guided visit keeps the saved accept, depart, arrival, sizes and photos", () => {
  const next = fn("measurerGuidedNext");
  assert.match(next, /acceptMeasurementTask\(oid\)/);
  assert.match(next, /measureVisitDepart\(oid\)/);
  assert.match(next, /measureVisitStart\(oid\)/);
  assert.match(next, /openMeasurerV25ForOrder\(oid\)/);
  assert.match(next, /measurerGuidedAddPhoto\(oid\)/);
  assert.match(next, /completeManagerMeasurement\(oid\)/);
  assert.match(fn("renderMeasurerGuidedVisit"), /measurer-guided-steps/);
  assert.match(fn("renderMeasurerGuidedVisit"), /measurer-guided-primary/);
  assert.match(fn("renderMeasurerGuidedVisit"), /measurer-guided-site/);
  assert.match(fn("renderMeasurerGuidedVisit"), /Код доступа/);
  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.match(glass, /measurer-guided-card :is\(h2,\.measurer-guided-meta/);
  assert.match(fn("managerMeasureFooterActionHtml"), /Размеры сохранены — дальше/);
});

test("the visit card advances one saved step at a time", () => {
  const ctx = guidedContext();
  const step = (order: object) => vm.runInContext("measurerGuidedStepKey(order)", Object.assign(ctx, { order }));
  const base = { status: "measurement_scheduled", measureVisit: {}, photos: [], measurements: { rooms: [] } };
  assert.equal(step(base), "accept");
  assert.equal(step({ ...base, measurementAcceptedAt: "2026-12-25T18:00:00.000Z" }), "depart");
  assert.equal(step({ ...base, measurementAcceptedAt: "x", measureVisit: { enRouteAt: "x" } }), "onsite");
  assert.equal(step({ ...base, measurementAcceptedAt: "x", measureVisit: { enRouteAt: "x", startedAt: "x" } }), "sizes");
  const sized = {
    ...base,
    measurementAcceptedAt: "x",
    measureVisit: { startedAt: "x" },
    measurements: { rooms: [{ windows: [{ width: 900, height: 1200 }] }] },
  };
  assert.equal(step(sized), "photos");
  assert.equal(step({ ...sized, photos: [{ category: "measurement" }] }), "summary");
  assert.equal(step({ ...sized, measurementDoneAt: "x", status: "measurement_done" }), "done");
});

test("managers still open the ordinary project card", () => {
  const details = fn("renderOrderDetails");
  assert.match(details, /renderOrderCleanDetails/);
  assert.doesNotMatch(details, /role === 'manager'[\s\S]{0,80}renderMeasurerGuidedVisit/);
});
