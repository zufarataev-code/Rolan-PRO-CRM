import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/**
 * Owner, 2026-11-28 (RolanPRO_catalog.xlsx): «это утверждённый каталог; всё
 * остальное, чего нет в списке, удали; смарт — Smart Prime Imperial 80, 85, 95;
 * у других поставщиков не меняй ничего; декоративная — 30 моделей; напротив
 * каждой модели кнопка — внести прайс и фото плёнки».
 */
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const block = legacy.slice(
  legacy.indexOf("const MAGNITRONIC_SOLAR_PRIME_SPECS = {"),
  legacy.indexOf("// Official manufacturer catalogs used by Warehouse and Procurement."),
);
const same = (actual: unknown, expected: unknown) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

function makeApi() {
  const ctx: any = vm.createContext({
    canonicalCatalogCategory: (value: string) => String(value || "").replace(/_film$/, ""),
    academyEsc: (value: unknown) => String(value),
    jsQuote: (value: unknown) => String(value),
  });
  vm.runInContext(`${block}\nthis.api = { rolanProApprovedCatalogItems, applyRolanProApprovedCatalog, archiveRetiredRolanProSeeds, ensureMagnitronicSolarPrimeSeries, ensureRolanSmartCatalog, ensureRolanProHouseCatalog, filmBrandKey };`, ctx);
  return ctx.api;
}

test("the approved list is the owner's file plus Smart Prime Imperial and thirty decorative models", () => {
  const items: any[] = makeApi().rolanProApprovedCatalogItems();
  assert.equal(items.length, 5 + 2 + 6 + 2 + 3 + 5 + 30 + 3);
  assert.equal(new Set(items.map((item) => item.id)).size, items.length);
  assert.equal(items.every((item) => item.brand === "Rolan PRO"), true);
  const names = (category: string) => items.filter((item) => item.category === category).map((item) => item.model);
  same(names("solar"), ["Solar Prime Magnitronic SP 05", "Solar Prime Magnitronic SP 15", "Solar Prime Magnitronic SP 35", "Solar Prime Magnitronic SP 50", "Solar Prime Magnitronic SP 70", "Grand Span GS 50", "Grand Span GS 70"]);
  same(names("privacy"), ["Prime Silver 05", "Prime Silver 15", "Prime Silver 25", "Prime Silver 35", "Prime Silver 50", "Prime Silver 60", "Chalk White", "Frosted Cloud", "Noir Mirror NM-05", "Noir Mirror NM-15", "Noir Mirror NM-25"]);
  same(names("protective"), ["Safety Saf-4 mil", "Safety Saf-8 mil", "Safety Saf-12 mil", "Safety Saf-14 mil", "Safety Saf-16 mil"]);
  same(names("smart"), ["Smart Prime Imperial 80", "Smart Prime Imperial 85", "Smart Prime Imperial 95"]);
  const decorative = names("decorative");
  assert.equal(decorative.length, 30);
  assert.equal(decorative[0], "Prime Decoration Dec-1");
  assert.equal(decorative[29], "Prime Decoration Dec-30");
  same([...items.find((item) => item.model === "Prime Silver 25").extraCategories], ["solar"]);
});

test("everything else of Rolan PRO goes away; stock, projects and other manufacturers survive", () => {
  const api = makeApi();
  const catalog: any[] = [
    { id: "film_magnitronic_prime_sp05", brand: "Rolan PRO", category: "solar", model: "Magnitronic Solar Prime SP-5%", retailPerSqft: 14, vlt: 5.7, media: [{ id: "m1" }] },
    { id: "film_magnitronic_prime_sp20", brand: "Rolan PRO", category: "solar", model: "Magnitronic Solar Prime SP-20%" },
    { id: "film_rolanpro_silver_35", brand: "Rolan PRO", category: "privacy", model: "Silver 35%", supplierRolls: [{ widthIn: 60, priceUsd: 155 }] },
    { id: "film_rolanpro_lux_ir80_20", brand: "Rolan PRO", category: "solar", model: "Lux IR80 20%" },
    { id: "titan", brand: "RolanPRO", category: "solar", model: "Titan Prime" },
    { id: "custom", brand: "Custom", category: "decorative", model: "Frost" },
    { id: "vision", brand: "Rolan PRO MS", category: "smart", model: "Vision 85" },
    { id: "onstock", brand: "Rolan PRO", category: "solar", model: "OnyVa IR90 35%" },
    { id: "inproject", brand: "Rolan PRO", category: "protective", model: "Safety 7 mil" },
    { id: "silicone", brand: "Service", category: "protective", model: "Силикон" },
    { id: "removal", brand: "Rolan PRO", category: "removal", model: "Удаление старой плёнки" },
    { id: "johnson", brand: "Johnson Window Films", category: "solar", model: "Trident" },
    { id: "madico", brand: "Madico", category: "protective", model: "SafetyShield 800" },
    { id: "archived-llumar", brand: "LLumar", category: "solar", model: "N1020", archived: true },
  ];
  const data: any = {
    settings: {
      catalog,
      serviceOfferings: [
        { id: "solar-service", filmIds: ["film_rolanpro_lux_ir80_20", "johnson"], defaultFilmId: "film_rolanpro_lux_ir80_20" },
        { id: "other-service", filmIds: ["madico"] },
      ],
    },
    inventory: [{ catalogId: "onstock", remainingLengthM: 12 }],
    orders: [{ measurements: { rooms: [{ windows: [{ catalogId: "inproject" }] }] } }],
  };
  const result = api.applyRolanProApprovedCatalog(data);
  const after: any[] = data.settings.catalog;
  const byId = (id: string) => after.find((item) => item.id === id);

  assert.equal(result.deleted, 5);
  same(result.archived.map((entry: any) => `${entry.id}:${entry.why}`), ["onstock:есть рулоны на складе", "inproject:стоит в проекте"]);
  for (const id of ["film_magnitronic_prime_sp20", "film_rolanpro_lux_ir80_20", "titan", "custom", "vision"]) assert.equal(byId(id), undefined, id);
  assert.equal(byId("onstock").archived, true);
  assert.equal(byId("inproject").archived, true);

  // An approved model that already existed keeps its id, price, specs and photos.
  const sp05 = byId("film_magnitronic_prime_sp05");
  assert.equal(sp05.model, "Solar Prime Magnitronic SP 05");
  assert.equal(sp05.retailPerSqft, 14);
  assert.equal(sp05.vlt, 5.7);
  assert.equal(sp05.media.length, 1);
  const silver = byId("film_rolanpro_silver_35");
  assert.equal(silver.model, "Prime Silver 35");
  assert.equal(silver.supplierRolls[0].priceUsd, 155);

  // Nothing of another manufacturer or a non-film row is touched.
  same(byId("johnson"), { id: "johnson", brand: "Johnson Window Films", category: "solar", model: "Trident" });
  same(byId("madico"), { id: "madico", brand: "Madico", category: "protective", model: "SafetyShield 800" });
  assert.equal(byId("archived-llumar").archived, true);
  assert.equal(byId("silicone").model, "Силикон");
  assert.equal(byId("removal").model, "Удаление старой плёнки");

  const live = after.filter((item) => !item.archived && api.filmBrandKey(item) === "rolanpro" && ["solar", "protective", "smart", "privacy", "decorative"].includes(item.category) && item.brand !== "Service");
  assert.equal(live.length, 56);
  assert.equal(live.every((item) => item.approvedList === "rolanpro-approved-2026-11-28"), true);

  // A service that sold a removed film now sells the approved films of that shelf.
  const solarService = data.settings.serviceOfferings[0];
  assert.equal(solarService.defaultFilmId, null);
  assert.equal(solarService.filmIds.includes("film_rolanpro_lux_ir80_20"), false);
  assert.equal(solarService.filmIds.includes("johnson"), true);
  assert.equal(solarService.filmIds.includes("film_rp_grand_span_gs_50"), true);
  assert.equal(solarService.filmIds.includes("film_rolanpro_silver_35"), true, "mirror films are also sold on the solar shelf");
  same(data.settings.serviceOfferings[1].filmIds, ["madico"]);

  // Running it again changes nothing.
  const again = api.applyRolanProApprovedCatalog(data);
  assert.equal(again.added, 0);
  assert.equal(again.deleted, 0);
  assert.equal(data.settings.catalog.length, after.length);
});

test("a fresh database ends with the approved list only, and an old tab cannot bring the starter films back", () => {
  const api = makeApi();
  const data: any = { settings: { catalog: [], serviceOfferings: [] }, inventory: [], orders: [] };
  api.ensureMagnitronicSolarPrimeSeries(data.settings.catalog);
  api.ensureRolanSmartCatalog(data.settings.catalog);
  api.ensureRolanProHouseCatalog(data.settings.catalog, []);
  api.applyRolanProApprovedCatalog(data);
  assert.equal(data.settings.catalog.length, 56);
  assert.equal(data.settings.catalog.some((item: any) => /Vision|SP-20|Lux IR80/.test(item.model)), false);

  api.ensureMagnitronicSolarPrimeSeries(data.settings.catalog);
  api.ensureRolanSmartCatalog(data.settings.catalog);
  assert.equal(api.archiveRetiredRolanProSeeds(data.settings.catalog), 10);
  assert.equal(data.settings.catalog.filter((item: any) => !item.archived).length, 56);
});

test("the list is applied once and the starter films are no longer written back", () => {
  assert.match(legacy, /if \(!db\._rolanProApprovedCatalog20261128\) \{\s+ensureMagnitronicSolarPrimeSeries\(s\.catalog\);\s+ensureRolanSmartCatalog\(s\.catalog\);\s+\}/);
  assert.match(legacy, /if \(!db\._rolanProApprovedCatalog20261128\) \{\s+const approvedResult = applyRolanProApprovedCatalog\(db\);[\s\S]{0,200}?\} else \{\s+archiveRetiredRolanProSeeds\(db\.settings\.catalog\);/);
});

test("every model row carries the photo-and-price button; the price is the owner's", () => {
  assert.match(legacy, /<th class="text-left p-2">Фото и цена<\/th>/);
  assert.match(legacy, /<td class="p-2">\$\{typeof filmCardButtonHtml === 'function' \? filmCardButtonHtml\(item\) : ''\}<\/td>/);
  assert.match(stages, /\$\{showArchive \? '' : filmCardButtonHtml\(item\)\}/);
  assert.match(stages, /function saveFilmCardPrice\(id\) \{\s+const item = getCatalogItem\(id\);\s+if \(!item \|\| !filmCardCanEditPrice\(\)\) return;/);
  assert.match(stages, /function filmCardCanEditPrice\(\) \{ return currentUser\(\)\?\.role === 'owner'; \}/);

  const from = stages.indexOf("function filmCardCanEdit()");
  const to = stages.indexOf("function openFilmCardModal(id)");
  const ctx: any = vm.createContext({ role: "owner", academyEsc: (value: unknown) => String(value), jsQuote: (value: unknown) => String(value) });
  vm.runInContext(`function currentUser() { return { role }; }\n${stages.slice(from, to)}\nthis.button = filmCardButtonHtml;`, ctx);
  assert.match(ctx.button({ id: "a" }), /data-film-card="a"[\s\S]*openFilmCardModal\('a'\)[\s\S]*Фото и цена/);
  assert.match(ctx.button({ id: "a", retailPerSqft: 12.5, media: [{ id: "m", dataUrl: "data:image/jpeg;base64,xx" }] }), /<img src="data:image\/jpeg;base64,xx"[\s\S]*\$12\.50 \/ sq ft · фото 1/);
  ctx.role = "installer";
  assert.equal(ctx.button({ id: "a" }), "");
});
