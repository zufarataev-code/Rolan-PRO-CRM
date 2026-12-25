import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { recommendSolarFilm, SOLAR_FILM_RECOMMEND_RULES } from "./solar-film-recommend";

const catalog = [
  { id: "sp5", brand: "Rolan PRO", model: "Magnitronic Solar Prime SP-5%", category: "solar", vlt: 5.7, tser: 93.3 },
  { id: "sp15", brand: "Rolan PRO", model: "Magnitronic Solar Prime SP-15%", category: "solar", vlt: 14, tser: 88.5 },
  { id: "sp20", brand: "Rolan PRO", model: "Magnitronic Solar Prime SP-20%", category: "solar", vlt: 23.5, tser: 83.2 },
  { id: "sp35", brand: "Rolan PRO", model: "Magnitronic Solar Prime SP-35%", category: "solar", vlt: 35.5, tser: 77.1 },
  { id: "sp50", brand: "Rolan PRO", model: "Magnitronic Solar Prime SP-50%", category: "solar", vlt: 58.1, tser: 68.2 },
  { id: "sp70", brand: "Rolan PRO", model: "Magnitronic Solar Prime SP-70%", category: "solar", vlt: 68, tser: 63.6 },
  { id: "safety", brand: "Rolan PRO", model: "Safety 8 mil", category: "safety", vlt: 80, tser: 20 },
];

test("a south-facing double-pane Low-E window does not get a dark absorptive film", () => {
  const rec = recommendSolarFilm({
    measureScope: "solar_film",
    glassConstruction: "double_pane_igu",
    glassLowE: true,
    orientation: "S",
    solar: { goal: "Heat reduction" },
  }, catalog);
  assert.equal(rec.primary?.id, "sp50");
  assert.ok(rec.alternatives.every((item) => item.id !== "sp5" && item.id !== "sp15" && item.id !== "sp20"));
  assert.match(rec.warnings.join(" "), /термошока/);
});

test("single-pane west glass can take a darker heat film, and privacy prefers a lower VLT", () => {
  const heat = recommendSolarFilm({
    glassConstruction: "single_pane",
    glassTreatment: "tempered",
    orientation: "W",
    solar: { goal: "Heat reduction" },
  }, catalog);
  assert.equal(heat.primary?.id, "sp5");
  const privacy = recommendSolarFilm({
    glassConstruction: "single_pane",
    glassTreatment: "tempered",
    orientation: "N",
    solar: { goal: "Daytime privacy" },
  }, catalog);
  assert.equal(privacy.primary?.id, "sp5");
});

test("a catalog shade such as Select 10 is treated as a dark film", () => {
  const rec = recommendSolarFilm({
    glassConstruction: "double_pane_igu",
    glassLowE: true,
    orientation: "S",
    solar: { goal: "Heat reduction" },
  }, [...catalog, { id: "select10", brand: "Madico", model: "Sunscape Select 10", category: "solar" }]);
  assert.notEqual(rec.primary?.id, "select10");
  assert.ok(rec.alternatives.every((item) => item.id !== "select10"));
});

test("missing glass fields stay optional and old records still get a cautious suggestion", () => {
  const rec = recommendSolarFilm({ measureScope: "solar_film" }, catalog);
  assert.equal(rec.ready, false);
  assert.ok(rec.primary);
  assert.match(rec.warnings.join(" "), /укажите стекло/);
  assert.equal(recommendSolarFilm({}, []).primary, null);
});

test("the measurement window shows the solar suggestion and the guided sizes step still opens that window", () => {
  const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /function solarFilmRecommendRules\(/);
  assert.match(stages, /function solarFilmRecommendHtml\(/);
  assert.match(stages, /Поставить \$\{academyEsc\(rec\.primary\.label\)\}/);
  assert.match(html, /managerSetSolarGoal/);
  assert.match(html, /Цель клиента/);
  assert.match(html, /openMeasurerV25ForOrder\(oid\)/);
  assert.match(html, /Для солнцезащитной CRM предложит плёнку/);
  assert.equal(SOLAR_FILM_RECOMMEND_RULES.lowEHotMinVlt, 50);
  assert.deepEqual(SOLAR_FILM_RECOMMEND_RULES.hotSides, ["S", "SE", "SW", "W"]);
});
