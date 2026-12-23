import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-17: «выбрать плёнку на весь проект… автоматически подставлялась сразу на все окна… если требуется,
// то мы поменяем» and «почему опять расстояние до объекта автоматически не считается?».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const cabinet = readFileSync("private/legacy/project-cabinet.js", "utf8");
const fn = (src: string, name: string) => {
  const a = src.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  const start = src.lastIndexOf("\n", a) + 1;
  return src.slice(start, src.indexOf("\n}\n", a) + 3);
};

function filmSandbox() {
  const films: Record<string, any> = {
    f1: { id: "f1", brand: "3M", model: "Prestige 70", category: "solar" },
    f2: { id: "f2", brand: "Llumar", model: "Air 80", category: "solar" },
    d1: { id: "d1", brand: "3M", model: "Frost", category: "decorative" },
  };
  const order: any = {
    id: "o1",
    measurements: { rooms: [{ id: "r1", windows: [
      { id: "w1", measureScope: "solar_film", catalogId: "" },
      { id: "w2", measureScope: "solar_film", catalogId: "f2", filmFrom: "manual" },
      { id: "w3", measureScope: "decorative_film", catalogId: "" },
    ] }] },
    extraServices: [{ id: "l1", quickProjectLine: true, serviceType: "solar_film", catalogId: "", qty: 171 }],
  };
  const context: any = vm.createContext({
    order, films, saved: 0, refreshed: 0,
    getOrder: () => order,
    currentUser: () => ({ role: "manager" }),
    orderUserCanSeeMoney: () => true,
    getCatalogItem: (id: string) => films[id] || null,
    primaryServiceInfo: (scope: string) => ({ catalogCategory: scope === "solar_film" ? "solar" : "decorative" }),
    serviceDirectionAllowsFilm: (category: string, film: any) => film?.category === category,
    measureAllWindows: (o: any) => o.measurements.rooms.flatMap((room: any) => room.windows.map((win: any) => ({ room, win }))),
    orderMeasureScope: () => "solar_film",
    projectHistoricalEntryLines: (o: any) => o.extraServices,
    serviceOffering: () => null,
    serviceOfferingNoFilm: () => false,
    serviceOfferingAllowedFilmIds: () => [],
    catalogLabel: (film: any) => `${film.brand} ${film.model}`,
    projectQuickLineLabel: (_line: any, film: any) => film.model,
    projectEstimateSyncQuickLine: () => {},
    syncProjectIncludedServices: () => {},
    projectEstimateSyncQuickServices: () => {},
    reconcileManualFilmPurchase: () => {},
    invalidateProjectEstimate: () => {},
  });
  vm.runInContext(`${["projectFilmId", "projectFilmFits", "projectFilmFor", "projectSetProjectFilm"].map((name) => fn(html, name)).join("\n")}
    function save() { saved += 1; } function projectFilmRefresh() { refreshed += 1; }`, context);
  return context;
}

test("one film for the whole project fills every window and line of its direction", () => {
  const ctx = filmSandbox();
  vm.runInContext(`projectSetProjectFilm('o1', 'solar_film', 'f1')`, ctx);
  const [w1, w2, w3] = ctx.order.measurements.rooms[0].windows;
  assert.equal(w1.catalogId, "f1");
  assert.equal(w1.filmFrom, "project");
  assert.equal(w2.catalogId, "f2", "a film chosen by hand on one window is kept");
  assert.equal(w3.catalogId, "", "another direction is not touched");
  assert.equal(ctx.order.extraServices[0].catalogId, "f1", "the sq ft line takes it too");
  assert.equal(ctx.order.projectFilmByScope.solar_film, "f1");
  vm.runInContext(`projectSetProjectFilm('o1', 'solar_film', 'f2')`, ctx);
  assert.equal(w1.catalogId, "f2", "changing the project film moves the windows that had it");
  assert.equal(ctx.order.extraServices[0].catalogId, "f2");
  vm.runInContext(`projectSetProjectFilm('o1', 'solar_film', 'd1')`, ctx);
  assert.equal(ctx.order.projectFilmByScope.solar_film, "f2", "a film of another direction is refused");
});

test("new windows and lines take the project film; a film picked by hand is marked as such", () => {
  assert.match(fn(html, "managerWindowDefaults"), /projectFilmFor\(o, scopeKey, win\.offeringId\)/);
  assert.match(fn(html, "projectEstimateAddQuickLine"), /projectFilmFor\(o, serviceType/);
  assert.match(fn(html, "projectEstimateUpdateQuickLine"), /projectFilmFor\(o, service\.id\)/);
  assert.match(fn(html, "projectEstimateUpdateQuickLine"), /line\.filmFrom = catalog \? 'manual' : ''/);
  assert.match(fn(html, "projectSetWindowSolution"), /win\.filmFrom = 'manual'/);
  assert.match(fn(html, "managerApplyFilmToRoom"), /w\.filmFrom = c \? 'manual' : ''/);
  assert.match(fn(stages, "historySetWindowsFilm"), /win\.filmFrom = film \? 'manual' : ''/);
  assert.match(fn(html, "renderManagerMeasureModal"), /projectFilmBarHtml\(o, activeScopeKey/);
  assert.match(fn(stages, "renderHistoryEntryCard"), /projectFilmBarHtml\(o, projectFilmScopes\(o\)/);
  assert.match(fn(html, "projectFilmBarHtml"), /filmBrandPickerHtml/);
  assert.match(fn(html, "filmBrandPickerHtml"), /data-film-picker-steps="2"/);
  assert.match(fn(html, "filmBrandPickerHtml"), /2 · Бренд/);
});

test("a failed map lookup no longer passes as found, and the distance is counted when a project opens", async () => {
  const context: any = vm.createContext({
    geocodeAddress: async (address: string) => (address === "office" ? { lat: 34.15, lon: -118.8 } : { notFound: true }),
    fetch: async () => ({ ok: true, json: async () => ({ features: [{ geometry: { coordinates: [-118.34, 34.08] } }] }) }),
    console: { warn: () => {} },
  });
  vm.runInContext(fn(stages, "projectGeocode"), context);
  const office = await vm.runInContext(`projectGeocode('office')`, context);
  assert.deepEqual({ ...office }, { lat: 34.15, lon: -118.8 });
  const site = await vm.runInContext(`projectGeocode('364 North McCadden Place Los Angeles CA 90004')`, context);
  assert.deepEqual({ ...site }, { lat: 34.08, lon: -118.34 }, "the free Photon lookup answers when OpenStreetMap does not");
  assert.match(fn(stages, "historyComputeDistance"), /await projectGeocode\(address\)/);
  assert.match(fn(html, "renderProjectEstimateWorkspace"), /projectEnsureDistance\(o\)/);
  assert.match(fn(cabinet, "projectCabinetHtml"), /projectEnsureDistance\(o\)/);
  assert.match(fn(html, "projectEstimateUpdateSetting"), /o\.distanceSource = 'manual'/);
});
