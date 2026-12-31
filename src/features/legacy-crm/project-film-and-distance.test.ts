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
    projectSelectedSizedOfferings: () => [],
    projectOfferingCatalogId: (o: any, id: string) => films[o.offeringCatalogIds?.[id]]?.id || "",
    state: {},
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
  vm.runInContext(`${["projectFilmId", "projectFilmOfferings", "projectServicesFilmId", "projectFilmPickerFold", "projectFilmFits", "projectFilmFor", "projectSetProjectFilm"].map((name) => fn(html, name)).join("\n")}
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

// Owner, 2026-12-26 (R-261226-516): «я уже выбрал SP 70, а категория открывается опять, и надо выбирать плёнку
// на весь проект… она должна быть по умолчанию».
function serviceFilmSandbox(patch: any = {}) {
  const films: Record<string, any> = Object.fromEntries([["sp70", "SP 70"], ["sp35", "SP 35"], ["sp15", "SP 15"]]
    .map(([id, model]) => [id, { id, brand: "Rolan PRO", model, category: "solar" }]));
  const services = [{ id: "magnetron", name: "Magnetron", filmIds: ["sp70", "sp35"] }, { id: "silver", name: "Silver", filmIds: ["sp15", "sp35"] }];
  const order: any = {
    id: "o1", offeringIds: ["magnetron"], offeringCatalogIds: { magnetron: "sp70" }, extraServices: [],
    measurements: { rooms: [{ id: "r1", windows: [] }] }, ...patch,
  };
  const context: any = vm.createContext({
    order, films, state: {}, asked: [], answer: true,
    getOrder: () => order,
    currentUser: () => ({ role: "manager" }),
    orderUserCanSeeMoney: () => true,
    getCatalogItem: (id: string) => films[id] || null,
    primaryServiceInfo: () => ({ catalogCategory: "solar", title: "Солнцезащитная" }),
    serviceDirectionAllowsFilm: () => true,
    measureAllWindows: (o: any) => o.measurements.rooms.flatMap((room: any) => room.windows.map((win: any) => ({ room, win }))),
    orderMeasureScope: () => "solar_film",
    projectHistoricalEntryLines: (o: any) => o.extraServices,
    projectActiveQuickLines: (o: any) => o.extraServices.filter((line: any) => line.quickProjectLine && !line.superseded),
    projectLineUsesFilm: (line: any) => line.unit === "sqft" && !line.noFilm,
    projectSelectedSizedOfferings: (o: any) => services.filter((item) => o.offeringIds.includes(item.id)),
    projectOfferingCatalogId: (o: any, id: string) => films[o.offeringCatalogIds?.[id]]?.id || "",
    serviceOffering: (id: string) => services.find((item) => item.id === id) || null,
    serviceOfferingNoFilm: () => false,
    serviceOfferingAllowedFilmIds: (item: any) => item.filmIds,
    academyEsc: (value: unknown) => String(value ?? ""),
    catalogLabel: (film: any) => film.model,
    catalogShortLabel: (film: any) => film.model,
    projectFilmChoices: () => Object.values(films),
    projectFilmDraft: () => ({}),
    filmBrandPickerHtml: () => "<picker>",
    projectQuickLineLabel: (_line: any, film: any) => film.model,
    projectEstimateSyncQuickLine: () => {}, syncProjectIncludedServices: () => {}, projectEstimateSyncQuickServices: () => {},
    reconcileManualFilmPurchase: () => {}, invalidateProjectEstimate: () => {}, save: () => {}, projectFilmRefresh: () => {},
  });
  context.confirm = (text: string) => { context.asked.push(text); return context.answer; };
  vm.runInContext(["projectFilmId", "projectFilmOfferings", "projectServicesFilmId", "projectFilmFits", "projectFilmFor", "projectSetProjectFilm",
    "projectFilmPickerIsOpen", "projectFilmPickerFold", "projectFilmPickerToggle", "filmFoldedPickerHtml", "projectFilmServiceNotes",
    "projectFilmBarHtml", "projectFilmWindowNote"].map((name) => fn(html, name)).join("\n"), context);
  return context;
}
const win = (id: string, catalogId: string, extra: any = {}) => ({ id, measureScope: "solar_film", offeringId: "magnetron", catalogId, ...extra });

test("SP 70 chosen with the service is the project's film at once, and the category list stays folded", () => {
  const ctx = serviceFilmSandbox();
  assert.equal(ctx.projectFilmId(ctx.order, "solar_film"), "sp70");
  assert.equal(ctx.projectFilmFor(ctx.order, "solar_film", "magnetron"), "sp70");
  const bar = ctx.projectFilmBarHtml(ctx.order, "solar_film", true);
  assert.match(bar, /data-film-chosen="sp70"/);
  assert.match(bar, /SP 70/);
  assert.match(bar, />Поменять</);
  assert.doesNotMatch(bar, /<picker>|не выбрана/);
  ctx.projectFilmPickerToggle("o1", "solar_film");
  assert.match(ctx.projectFilmBarHtml(ctx.order, "solar_film", true), /<picker>/, "«Поменять» opens the list");
  ctx.projectSetProjectFilm("o1", "solar_film", "sp35");
  assert.doesNotMatch(ctx.projectFilmBarHtml(ctx.order, "solar_film", true), /<picker>/, "the list folds after the choice");
  assert.doesNotMatch(ctx.projectFilmBarHtml(ctx.order, "solar_film", false), /<button/, "nothing to press without the right to edit");
});

test("no film is made up: on-site choice, different films of two services and client variants stay unchosen", () => {
  const onSite = serviceFilmSandbox({ offeringCatalogIds: {}, filmChoicePending: true });
  assert.equal(onSite.projectFilmId(onSite.order, "solar_film"), "");
  assert.match(onSite.projectFilmBarHtml(onSite.order, "solar_film", true), /не выбрана[\s\S]*Выбрать плёнку/);
  const two = serviceFilmSandbox({ offeringIds: ["magnetron", "silver"], offeringCatalogIds: { magnetron: "sp70", silver: "sp15" } });
  assert.equal(two.projectFilmId(two.order, "solar_film"), "");
  const bar = two.projectFilmBarHtml(two.order, "solar_film", true);
  assert.match(bar, /у услуг разные плёнки/);
  assert.match(bar, /Magnetron: SP 70/);
  assert.match(bar, /Silver: SP 15/);
  const half = serviceFilmSandbox({ offeringIds: ["magnetron", "silver"] });
  assert.equal(half.projectFilmId(half.order, "solar_film"), "", "one service is still without a film");
  const client = serviceFilmSandbox({ filmVariants: ["sp70", "sp35"] });
  assert.equal(client.projectFilmId(client.order, "solar_film"), "");
  const cleared = serviceFilmSandbox({ projectFilmByScope: { solar_film: "" } });
  assert.equal(cleared.projectFilmId(cleared.order, "solar_film"), "", "a cleared project film is not filled back");
});

test("changing the project film moves the service, its windows and the next ones; hand picks stay", () => {
  const ctx = serviceFilmSandbox({ measurements: { rooms: [
    { id: "r1", defaultCatalogByScope: { solar_film: "sp70" }, windows: [
      win("w1", "sp70"), win("w2", ""), win("w3", "sp70", { filmFrom: "manual" }), win("w4", "sp15"), win("w5", "sp70", { filmOnSite: true }),
    ] },
    { id: "r2", defaultCatalogByScope: { solar_film: "sp15" }, windows: [win("w6", "sp70")] },
  ] } });
  ctx.projectSetProjectFilm("o1", "solar_film", "sp35");
  const [r1, r2] = ctx.order.measurements.rooms;
  assert.deepEqual(r1.windows.map((item: any) => item.catalogId), ["sp35", "sp35", "sp70", "sp15", "sp70"]);
  assert.equal(r2.windows[0].catalogId, "sp70", "a room with its own film is not touched");
  assert.equal(ctx.order.offeringCatalogIds.magnetron, "sp35", "the next new window takes the new film");
  assert.equal(r1.defaultCatalogByScope.solar_film, "sp35");
  assert.equal(r2.defaultCatalogByScope.solar_film, "sp15");
  assert.equal(ctx.projectFilmWindowNote(ctx.order, r1.windows[0]), "как во всём проекте");
  assert.equal(ctx.projectFilmWindowNote(ctx.order, r1.windows[2]), "только это окно");
});

test("windows saved before the marks existed are changed only after a yes", () => {
  const rooms = () => ({ measurements: { rooms: [{ id: "r1", windows: [win("w1", "sp70"), win("w2", "sp70", { filmFrom: "project" }), win("w3", "sp15"), win("w4", "")] }] } });
  const no = serviceFilmSandbox(rooms());
  no.answer = false;
  no.projectSetProjectFilm("o1", "solar_film", "sp35");
  assert.equal(no.asked.length, 1);
  assert.match(no.asked[0], /окон: 1\)/, "only the window with no mark is asked about");
  assert.deepEqual(no.order.measurements.rooms[0].windows.map((item: any) => item.catalogId), ["sp70", "sp35", "sp15", "sp35"]);
  assert.equal(no.order.measurements.rooms[0].windows[0].filmFrom, undefined, "it stays unmarked, so the next change asks again");
  const yes = serviceFilmSandbox(rooms());
  yes.projectSetProjectFilm("o1", "solar_film", "sp35");
  assert.deepEqual(yes.order.measurements.rooms[0].windows.map((item: any) => item.catalogId), ["sp35", "sp35", "sp15", "sp35"]);
  yes.projectSetProjectFilm("o1", "solar_film", "sp70");
  assert.equal(yes.asked.length, 1, "marked windows follow without a question");
});

test("a service that is not sold with the new film keeps its own, and the bar says so", () => {
  const ctx = serviceFilmSandbox({ offeringIds: ["magnetron", "silver"], offeringCatalogIds: { magnetron: "sp35", silver: "sp35" },
    measurements: { rooms: [{ id: "r1", windows: [win("w1", "sp35"), win("w2", "sp35", { offeringId: "silver" })] }] } });
  assert.equal(ctx.projectFilmId(ctx.order, "solar_film"), "sp35");
  ctx.projectSetProjectFilm("o1", "solar_film", "sp70");
  assert.deepEqual({ ...ctx.order.offeringCatalogIds }, { magnetron: "sp70", silver: "sp35" });
  assert.deepEqual(ctx.order.measurements.rooms[0].windows.map((item: any) => item.catalogId), ["sp70", "sp35"]);
  assert.match(ctx.projectFilmBarHtml(ctx.order, "solar_film", true), /Silver: SP 35/);
});

test("every film picker on the project screens is folded, and a hand pick is always marked", () => {
  for (const [src, name] of [[html, "projectWindowSolutionHtml"], [html, "projectFilmBarHtml"], [stages, "projectServiceMeasurementModeHtml"]] as const) {
    assert.match(fn(src, name), /filmFoldedPickerHtml\(\{[\s\S]*picker: \(\) =>/, name);
  }
  assert.match(fn(html, "managerSetWinCatalog"), /w\.filmFrom = catalogId \? 'manual' : ''/);
  for (const name of ["projectSetWindowFilm", "projectSetWindowFilmSpecial", "projectPickWindowFilmFromList"]) assert.match(fn(stages, name), /win\.filmFrom = 'manual'/, name);
  assert.match(fn(html, "projectFilmRefresh"), /refreshProjectEstimateWorkspace\(oid\)/);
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


test("historical line shows its real selected film even when project default is empty", () => {
  const ctx = serviceFilmSandbox({ offeringIds: [], offeringCatalogIds: {}, extraServices: [
    { id: "historic", quickProjectLine: true, serviceType: "solar_film", offeringId: "magnetron", label: "Magnetron", unit: "sqft", catalogId: "sp35", filmFrom: "manual" },
    { id: "no-film", quickProjectLine: true, serviceType: "solar_film", label: "Removal", unit: "sqft", noFilm: true },
    { id: "old", quickProjectLine: true, serviceType: "solar_film", label: "Old", unit: "sqft", catalogId: "sp15", superseded: true },
  ] });
  const before = JSON.stringify(ctx.order);
  const bar = ctx.projectFilmBarHtml(ctx.order, "solar_film", true);
  assert.match(bar, /выбрана в услуге/);
  assert.match(bar, /Magnetron: SP 35/);
  assert.doesNotMatch(bar, /не выбрана|SP 15|Removal/);
  assert.equal(ctx.projectFilmId(ctx.order, "solar_film"), "", "no project default is invented");
  assert.equal(JSON.stringify(ctx.order), before, "render never changes service or default film");
});
