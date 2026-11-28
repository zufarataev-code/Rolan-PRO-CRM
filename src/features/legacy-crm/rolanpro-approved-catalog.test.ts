import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/**
 * Owner, 2026-11-28: «я просил в CRM добавить вот эти плёнки и по смарту,
 * остальные все удалить в Rolan PRO» (RolanPRO_catalog.xlsx + Smart Prime
 * Imperial 80, 85, 95) and «напротив каждой модели — кнопка: добавить фото
 * или карточку плёнки и внести прайс».
 */
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const block = legacy.slice(
  legacy.indexOf("const CORE_FILM_BRANDS = ["),
  legacy.indexOf("// Official manufacturer catalogs used by Warehouse and Procurement."),
);
const same = (actual: unknown, expected: unknown) => assert.deepEqual(JSON.parse(JSON.stringify(actual)), expected);

function makeContext() {
  const ctx: any = vm.createContext({
    canonicalCatalogCategory: (value: string) => String(value || "").replace(/_film$/, ""),
    academyEsc: (value: unknown) => String(value),
    jsQuote: (value: unknown) => String(value),
  });
  vm.runInContext(`${block}\nthis.api = { rolanProApprovedCatalogItems, applyRolanProApprovedCatalog, rolanProApprovedCatalogApplied };`, ctx);
  return ctx.api;
}

test("the approved file unfolds into 56 Rolan PRO models, smart included", () => {
  const api = makeContext();
  const items: any[] = api.rolanProApprovedCatalogItems();
  assert.equal(items.length, 56);
  assert.equal(new Set(items.map((item) => item.id)).size, 56);
  assert.equal(items.every((item) => item.brand === "Rolan PRO" && item.approvedList === "rolanpro-2026-11-28"), true);
  const count = (category: string) => items.filter((item) => item.category === category).length;
  same({ solar: count("solar"), privacy: count("privacy"), protective: count("protective"), decorative: count("decorative"), smart: count("smart") }, { solar: 7, privacy: 11, protective: 5, decorative: 30, smart: 3 });
  same(items.filter((item) => item.category === "smart").map((item) => item.model), ["Smart Prime Imperial 80", "Smart Prime Imperial 85", "Smart Prime Imperial 95"]);
  same(items.filter((item) => item.productName === "Solar Prime").map((item) => item.modelCode), ["SP 05", "SP 15", "SP 35", "SP 50", "SP 70"]);
  assert.equal(items.find((item) => item.model === "Prime Decoration Dec-30").filmCategory, "Prime Decoration");
  assert.equal(items.find((item) => item.model === "Safety Saf-14 mil").thickness, 14);
  assert.match(items.find((item) => item.model === "Grand Span GS 70").note, /2 м, бесшовная/);
  // Приватная = зеркальные; matte lives in privacy per the file and is also shown in decorative.
  const silver = items.find((item) => item.model === "Prime Silver 35");
  assert.equal(silver.category, "privacy");
  assert.equal(silver.filmCategory, "Зеркальная");
  same([...items.find((item) => item.model === "Chalk White").extraCategories], ["decorative"]);
});

test("Rolan PRO keeps only the approved list; other manufacturers and service rows are untouched", () => {
  const api = makeContext();
  const catalog: any[] = [
    { id: "film_magnitronic_prime_sp05", brand: "Rolan PRO", category: "solar", model: "Magnitronic Solar Prime SP-5%", vlt: 5.7, retailPerSqft: 12 },
    { id: "film_magnitronic_prime_sp20", brand: "Rolan PRO", category: "solar", model: "Magnitronic Solar Prime SP-20%" },
    { id: "own_imperial", brand: "Rolan PRO", category: "smart", model: "Smart Prime Imperial 85", retailPerSqft: 55, addedManuallyAt: "2026-11-20" },
    { id: "film_smart_ms_vision_85", brand: "Rolan PRO MS", category: "smart", model: "Vision Vision 85" },
    { id: "film_rolanpro_silver_35", brand: "Rolan PRO", category: "privacy", model: "Silver 35%" },
    { id: "custom", brand: "Custom", category: "decorative", model: "Old matte" },
    { id: "j", brand: "Johnson Window Films", category: "solar", model: "MBL35" },
    { id: "m", brand: "Madico", category: "protective", model: "SafetyShield" },
    { id: "ll", brand: "LLumar", category: "solar", model: "N1020", archived: true },
    { id: "removal", brand: "Service", category: "removal", model: "Удаление старой плёнки" },
    { id: "silicone", brand: "Service", category: "protective", model: "Силикон + герметизация" },
  ];
  const data = {
    settings: { catalog, serviceOfferings: [{ id: "s1", filmIds: ["film_smart_ms_vision_85"] }] },
    inventory: [{ catalogId: "film_rolanpro_silver_35", remainingLengthM: 10 }],
    orders: [{ measurements: { rooms: [{ windows: [{ catalogId: "custom" }] }] } }],
  };
  assert.equal(api.rolanProApprovedCatalogApplied(catalog), false);
  const result = api.applyRolanProApprovedCatalog(data);
  assert.equal(result.reused, 2);
  assert.equal(result.added, 54);
  assert.equal(api.rolanProApprovedCatalogApplied(catalog), true);
  // SP 05 is the Magnitronic SP-5%: same id, measured spec and price kept, approved name.
  const sp05 = catalog.find((item) => item.id === "film_magnitronic_prime_sp05");
  assert.equal(sp05.model, "Solar Prime SP 05");
  assert.equal(sp05.vlt, 5.7);
  assert.equal(sp05.retailPerSqft, 12);
  assert.equal(sp05.archived, false);
  // The owner's own Smart Prime Imperial 85 is reused, not duplicated.
  assert.equal(catalog.filter((item) => item.model === "Smart Prime Imperial 85").length, 1);
  assert.equal(catalog.find((item) => item.id === "own_imperial").retailPerSqft, 55);
  // The rest of Rolan PRO is archived, not deleted.
  same(catalog.filter((item) => item.archived && item.archiveReason?.includes("2026-11-28")).map((item) => item.id).sort(), ["custom", "film_magnitronic_prime_sp20", "film_rolanpro_silver_35", "film_smart_ms_vision_85"]);
  assert.equal(result.archived, 4);
  same(result.inUse.map((entry: any) => `${entry.id}:${entry.why}`).sort(), ["custom:стоит в проекте", "film_rolanpro_silver_35:есть рулоны на складе", "film_smart_ms_vision_85:была привязана к услуге"]);
  for (const id of ["j", "m", "removal", "silicone"]) assert.equal(catalog.find((item) => item.id === id).archived, undefined, id);
  assert.equal(catalog.find((item) => item.id === "ll").archiveReason, undefined);
  const live = catalog.filter((item) => !item.archived && /rolan/i.test(item.brand));
  assert.equal(live.length, 56);
});

test("the switch runs once and the old Rolan PRO seeds no longer come back", () => {
  assert.match(legacy, /if \(!db\._rolanProApprovedCatalog20261128\) \{\s+const approved = applyRolanProApprovedCatalog\(db\);/);
  assert.match(legacy, /function ensureMagnitronicSolarPrimeSeries\(catalog\) \{\s+if \(!Array\.isArray\(catalog\)\) return 0;[\s\S]{0,300}if \(rolanProApprovedCatalogApplied\(catalog\)\) return 0;/);
  assert.match(legacy, /function ensureRolanSmartCatalog\(catalog\) \{\s+if \(!Array\.isArray\(catalog\)\) return 0;[\s\S]{0,300}if \(rolanProApprovedCatalogApplied\(catalog\)\) return 0;/);
  // Cleanup order: house list → other brands → approved Rolan PRO list.
  const migrate = legacy.slice(legacy.indexOf("function migrateSchema() {"));
  assert.ok(migrate.indexOf("_filmBrandCleanup20261113") < migrate.indexOf("_rolanProApprovedCatalog20261128"));
});

test("every model list has the card button: photo, film card and price", () => {
  assert.match(legacy, /function filmCardButtonHtml\(item\)/);
  assert.match(legacy, /function openFilmCardModal\(catalogId\)/);
  assert.match(legacy, /onchange="setFilmCardField\('\$\{id\}','retailPerSqft',this\.value\)"/);
  assert.match(legacy, /pickFilmCardFile\('\$\{id\}','photo'\)/);
  assert.match(legacy, /pickFilmCardFile\('\$\{id\}','card'\)/);
  assert.match(legacy, /input\.accept = kind === 'photo' \? 'image\/\*' : 'image\/\*,application\/pdf';/);
  // Настройки → Каталог (only films in work), Склад → категория, модель, Все плёнки.
  assert.match(legacy, /\$\{\(s\.catalog\|\|\[\]\)\.filter\(c => c && !c\.archived\)\.map\(c => `[\s\S]*?\$\{filmCardButtonHtml\(c\)\}<button class="btn-ghost text-red-600 text-xs" onclick="deleteCatalogItem/);
  const models = legacy.slice(legacy.indexOf("function renderFilmCategoryModels(category) {"), legacy.indexOf("function renderFilmModelStock(catalogId) {"));
  assert.match(models, /\$\{filmCardButtonHtml\(item\)\} Открыть →/);
  const model = legacy.slice(legacy.indexOf("function renderFilmModelStock(catalogId) {"), legacy.indexOf("function renderFilmInventory() {"));
  assert.match(model, /filmCardButtonHtml\(item\)/);
  assert.match(stages, /filmCardButtonHtml\(item\)/);
});

test("the card saves the client price and a note, owner only", () => {
  const fn = legacy.slice(legacy.indexOf("function filmCardCanEdit()"), legacy.indexOf("function filmCardFileHref("));
  const setter = legacy.slice(legacy.indexOf("function setFilmCardField("), legacy.indexOf("/** Photo or card file:"));
  let saved = 0;
  const film: any = { id: "f1", brand: "Rolan PRO", model: "Solar Prime SP 35", retailPerSqft: null };
  const ctx: any = vm.createContext({
    role: "owner",
    currentUser() { return { role: ctx.role }; },
    getCatalogItem: (id: string) => (id === "f1" ? film : null),
    save: () => { saved++; },
    academyEsc: (value: unknown) => String(value),
    jsQuote: (value: unknown) => String(value),
  });
  vm.runInContext(`${fn}\n${setter}\nthis.set = setFilmCardField; this.button = filmCardButtonHtml;`, ctx);
  ctx.set("f1", "retailPerSqft", "14.555");
  assert.equal(film.retailPerSqft, 14.56);
  ctx.set("f1", "note", "  Керамическая  ");
  assert.equal(film.note, "Керамическая");
  ctx.set("f1", "retailPerSqft", "");
  assert.equal(film.retailPerSqft, null);
  ctx.set("f1", "costPerSqft", "3");
  assert.equal(film.costPerSqft, undefined);
  assert.equal(saved, 3);
  assert.match(ctx.button(film), /data-film-card="f1"/);
  ctx.role = "manager";
  assert.equal(ctx.button(film), "");
  ctx.set("f1", "retailPerSqft", "20");
  assert.equal(film.retailPerSqft, null);
});
