import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-26: the measurement window offers a solar film by four kinds (magnetron, ceramic, mirror and the rest),
// then the manufacturers that have it, then the films. The kind is a field of the film; no film is renamed or removed.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const cut = (from: string, to: string) => html.slice(html.indexOf(from), html.indexOf(to, html.indexOf(from)));
const fn = (name: string) => cut(`function ${name}(`, "\n}") + "\n}";

function setup() {
  const ctx: any = vm.createContext({
    academyEsc: (value: unknown) => String(value ?? ""), jsQuote: (value: unknown) => String(value ?? ""),
    canonicalServiceDirection: (value: string) => String(value || "").replace(/_film$/, ""),
    serviceDirectionAllowsFilm: (direction: string, film: any) => film.category === direction || (film.extraCategories || []).includes(direction),
    catalogFilmCategory: (film: any) => film.filmCategory || "",
    catalogShortLabel: (film: any) => `${film.brand} ${film.model}`, catalogLabel: (film: any) => `${film.brand} ${film.model}`,
    warehouseCatalogStockStats: (id: string) => ({ availableSqft: id === "sp35" ? 120 : 0 }),
  });
  vm.runInContext([cut("const CORE_FILM_BRANDS", "function filmBrandFilter("), fn("filmNameWithoutBrand"), fn("filmStepsHtml"),
    "this.api = { SOLAR_FILM_KINDS, filmSolarKind, ensureSolarFilmKinds, filmStepsHtml, solarFilmKindLabel };"].join("\n"), ctx);
  return ctx.api;
}
const film = (id: string, brand: string, model: string, more: object = {}) => ({ id, brand, model, category: "solar", ...more });
const list = () => [
  film("sp35", "Rolan PRO", "Solar Prime Magnitronic SP 35", { filmCategory: "Solar Prime Magnitronic" }),
  film("sp70", "Rolan PRO", "Solar Prime Magnitronic SP 70", { filmCategory: "Solar Prime Magnitronic" }),
  film("gs50", "Rolan PRO", "Grand Span GS 50", { composition: "Керамическая · ширина 2 м" }),
  film("ps25", "Rolan PRO", "Prime Silver 25", { category: "privacy", extraCategories: ["solar"], filmCategory: "Зеркальная" }),
  film("mbl", "Johnson", "Blue Silver MBL 20"),
  film("rs", "Madico", "Reflective Silver"),
  film("nova", "Madico", "Nova", { filmCategory: "Solar Control" }),
  film("dyed", "Rolan PRO", "Professional Black 20%", { composition: "Non Reflective · 1 ply" }),
];
const groups = (markup: string) => [...markup.matchAll(/aria-label="([^"]+)"><span>[^<]*<\/span>(.*?)<\/div>/gs)]
  .map(([, name, body]) => [name, [...body.matchAll(/<button[^>]*>(.*?)<\/button>/gs)].map((hit) => hit[1].replace(/<[^>]+>/g, "").trim())]);
const actions = { category: "cat('o'", brand: "brand('o'", query: "q()", pick: "pick('o'", steps: true };

test("every film gets its kind from the catalog or the manufacturer; what nobody states is «Другие»", () => {
  const api = setup();
  const kinds = Object.fromEntries(list().map((item) => [item.id, api.filmSolarKind(item)]));
  assert.deepEqual(kinds, { sp35: "magnetron", sp70: "magnetron", gs50: "ceramic", ps25: "mirror", mbl: "mirror", rs: "mirror", nova: "other", dyed: "other" });
  assert.equal(api.SOLAR_FILM_KINDS.length, 4);
});

test("the kind is written into the film once, and a kind set by hand stays", () => {
  const api = setup();
  const catalog: any[] = [...list(), film("own", "Madico", "Optivision", { solarKind: "other" }), film("frost", "Rolan PRO", "Frost Mirror", { category: "decorative" })];
  const names = catalog.map((item) => item.model);
  assert.equal(api.ensureSolarFilmKinds(catalog), 6);
  assert.equal(api.ensureSolarFilmKinds(catalog), 0);
  assert.equal(catalog.find((item) => item.id === "own").solarKind, "other");
  assert.equal(catalog.find((item) => item.id === "nova").solarKind, undefined, "not stated, so not written");
  assert.equal(catalog.find((item) => item.id === "frost").solarKind, undefined, "only solar films");
  assert.deepEqual(catalog.map((item) => item.model), names, "no film is renamed or removed");
});

test("kind, then the manufacturers that have it, then the film", () => {
  const api = setup();
  const at = (draft: object, selected = "") => groups(api.filmStepsHtml(list(), selected, draft, actions));
  assert.deepEqual(at({}), [["Категория", ["Магнитронные", "Керамические", "Зеркальные", "Другие"]]]);
  assert.deepEqual(at({ category: "mirror" })[1], ["Бренд", ["Rolan PRO", "Johnson", "Madico"]]);
  assert.deepEqual(at({ category: "mirror", brand: "johnson" })[2], ["Плёнка", ["Blue Silver MBL 20"]]);
  // One manufacturer in the kind: that step is not asked, and its name is not repeated in the films.
  assert.deepEqual(at({ category: "magnetron", brand: "" }).slice(1), [["Плёнка", ["Solar Prime Magnitronic SP 35 120 sq ft", "Solar Prime Magnitronic SP 70"]]]);
  // Opened again, the steps stand where the chosen film is.
  assert.equal(at({ category: "Зеркальная", brand: "Rolan PRO" }, "ps25").length, 3);
});

test("the other directions keep the categories of the catalog, and a single category is not asked", () => {
  const api = setup();
  const safety = [film("s4", "Rolan PRO", "Safety Saf-4 mil", { category: "protective", filmCategory: "Защитная" }), film("m14", "Madico", "14 mil", { category: "protective", filmCategory: "Защитная" })];
  assert.deepEqual(groups(api.filmStepsHtml(safety, "", {}, actions)), [["Бренд", ["Rolan PRO", "Madico"]]]);
});

test("the steps are the computer's: the phone and the other windows keep their picker", () => {
  assert.match(fn("filmBrandPickerHtml"), /if \(actions\.steps\) return filmStepsHtml/);
  assert.match(fn("projectWindowSolutionHtml"), /const steps = !!inMeasurement && managerSizesDesktop\(\);/);
  assert.match(fn("managerClientSizesHtml"), /orderUserCanManage\(currentUser\(\)\), true\)/);
  assert.match(fn("renderManagerMeasureModal"), /projectFilmBarHtml\(o, activeScopeKey, orderUserCanManage\(currentUser\(\)\)\)/);
  assert.match(fn("managerRoomHeadHtml"), /managerSizesDesktop\(\) \? managerRoomFilmStepsHtml/);
  assert.match(fn("saveCatalogSpec"), /cs-solar-kind/, "the owner corrects the kind on the film's card");
});
