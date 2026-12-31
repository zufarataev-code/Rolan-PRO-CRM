import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18: «если мы не учтём плёнку, не учтём расходы, мы тогда не сможем посчитать прибыль компании».
// The CRM test run showed a sized film line at $0 film cost once any window with a film existed, and an
// unpriced film quietly counted as $0. These tests run the working CRM's own functions.

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");

/** One top-level `function name(...) {...}` from a legacy file, cut at the next top-level line. */
function fn(source: string, name: string) {
  const start = source.indexOf(`\nfunction ${name}(`);
  assert.ok(start >= 0, `${name} is in the legacy file`);
  const end = source.indexOf("\n}\n", start);
  return source.slice(start + 1, end + 3);
}

type Json = Record<string, any>;

function load(file: "html" | "stages", world: { cutCost: number | null; quickPerSqft: Record<string, number>; rolls?: Record<string, Json[]>; usage?: Json; catalog?: Record<string, Json> }) {
  const catalog = world.catalog ?? { sp70: { id: "sp70", brand: "Rolan PRO", model: "Solar SP 70", costPerSqft: 0 } };
  const context: Json = {
    getCatalogItem: (id: string) => catalog[id] ?? null,
    catalogLabel: (item: Json | null) => (item ? `${item.brand} ${item.model}` : ""),
    academyEsc: (value: string) => String(value),
    orderFilmCutMaterialCost: () => world.cutCost,
    windowFilmCost: () => 0, windowActualAreaSqft: (w: Json) => Number(w.sqft) || 0,
    quickLineFilmFactor: () => 1.1,
    warehouseCatalogCostPerSqft: (id: string) => world.quickPerSqft[id] ?? 0,
    inventoryByCatalogId: (id: string) => world.rolls?.[id] ?? [],
    filmCutRollFits: (rollWidthMm: number, widthMm: number) => Number(rollWidthMm) >= widthMm,
    filmCutCanonicalRollWidthMm: (widthMm: number) => Number(widthMm),
    mm2_to_sqft: (mm2: number) => mm2 / 92903.04,
    filmPlanUsageByCatalog: () => world.usage ?? {},
    projectIncludedDirectionOrder: (o: Json) => o,
    projectActiveQuickLines: (o: Json) => (o.extraServices || []).filter((line: Json) => line.quickProjectLine && line.active !== false),
  };
  vm.createContext(context);
  // Smart film is priced by the owner's purchase, so the film cost asks these functions about every film.
  const smart = ["canonicalCatalogCategory", "catalogIsSmartFilm", "orderSmartFilmPurchase", "orderSmartFilmWriteOffCost", "orderSmartFilmCost"].map((name) => fn(html, name));
  const code = [...smart, ...["historicalMeasuredFilmBasis", "orderMeasuredFilmCost", "canonicalOrderFilmCost"].map(name => fn(html, name)), fn(html, "filmInventoryMaterialCost"), fn(html, "orderQuickLineMaterialCost"), fn(html, "orderFilmPriceGaps"), fn(html, "orderFilmPriceGapNoteHtml"),
    file === "html" ? fn(html, "orderFilmCost") : fn(stages, "orderFilmCost")].join("\n");
  vm.runInContext(`${code}\nthis.api = { orderFilmCost, orderFilmPriceGaps, orderFilmPriceGapNoteHtml };`, context);
  return context.api as { orderFilmCost: (o: Json) => number; orderFilmPriceGaps: (o: Json) => Json[]; orderFilmPriceGapNoteHtml: (o: Json) => string };
}

const project = (): Json => ({
  id: "o50",
  measurements: { rooms: [{ windows: [{ id: "w1", catalogId: "sp70" }] }] },
  extraServices: [{ id: "q1", quickProjectLine: true, unit: "sqft", qty: 20, catalogId: "sp70" }],
});

for (const file of ["html", "stages"] as const) {
  test(`${file}: windows and an active quick line both count in the film cost`, () => {
    const api = load(file, { cutCost: 12, quickPerSqft: { sp70: 2 } });
    // 12 for the windows' cut plan + 20 sqft × 1.1 waste × $2.
    assert.equal(api.orderFilmCost(project()), 12 + 20 * 1.1 * 2);
  });

  test(`${file}: with no cut plan the quick line still counts`, () => {
    const api = load(file, { cutCost: null, quickPerSqft: { sp70: 2 } });
    const o = project();
    o.measurements = { rooms: [] };
    assert.equal(api.orderFilmCost(o), 20 * 1.1 * 2);
  });

  test(`${file}: a film already written off keeps its frozen cost`, () => {
    const api = load(file, { cutCost: 12, quickPerSqft: { sp70: 2 } });
    assert.equal(api.orderFilmCost({ ...project(), _inventoryDeducted: true, _inventoryMaterialCost: 77 }), 77);
  });
}

test("a film with no purchase price is named, not counted as a silent $0", () => {
  const api = load("html", { cutCost: 0, quickPerSqft: {}, usage: { sp70: { consumedSqft: 30 } } });
  const gaps = api.orderFilmPriceGaps(project());
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].label, "Rolan PRO Solar SP 70");
  assert.equal(Math.round(gaps[0].sqft), 30 + 22);
  assert.match(api.orderFilmPriceGapNoteHtml(project()), /Цена закупки плёнки не внесена:<\/b> Rolan PRO Solar SP 70 \(52 sqft\)/);
  assert.match(api.orderFilmPriceGapNoteHtml(project()), /задним числом/);
});

// 1524 mm = 60" roll, 1829 mm = 72" roll; the cut plan needs 10 m at 1500 mm wide.
const sixtyInchCut = { sp70: { consumedSqft: 30, widths: { 1500: 10 } } };

test("once a priced receipt is in stock the gap note goes away", () => {
  const api = load("html", {
    cutCost: 0, quickPerSqft: { sp70: 2.5 }, usage: sixtyInchCut,
    rolls: { sp70: [{ id: "r1", widthMm: 1524, remainingLengthM: 30, originalLengthM: 30, costTotal: 300 }] },
  });
  assert.equal(api.orderFilmPriceGaps(project()).length, 0);
  assert.equal(api.orderFilmPriceGapNoteHtml(project()), "");
});

test("a priced narrow roll does not hide the unpriced wide roll the cut plan needs", () => {
  const api = load("html", {
    cutCost: 0, quickPerSqft: {}, usage: { sp70: { consumedSqft: 59, widths: { 1829: 10 } } },
    rolls: { sp70: [
      { id: "r60", widthMm: 1524, remainingLengthM: 30, originalLengthM: 30, costTotal: 300 },
      { id: "r72", widthMm: 1829, remainingLengthM: 30, originalLengthM: 30, costTotal: 0 },
    ] },
  });
  const gaps = api.orderFilmPriceGaps({ ...project(), extraServices: [] });
  assert.equal(gaps.length, 1);
  assert.equal(Math.round(gaps[0].sqft), Math.round(1829 * 10 * 1000 / 92903.04));
});

test("a cut plan longer than the priced stock names the shortage", () => {
  const api = load("html", {
    cutCost: 0, quickPerSqft: {}, usage: sixtyInchCut,
    rolls: { sp70: [{ id: "r1", widthMm: 1524, remainingLengthM: 4, originalLengthM: 30, costTotal: 300 }] },
  });
  const gaps = api.orderFilmPriceGaps({ ...project(), extraServices: [] });
  assert.equal(gaps.length, 1);
  assert.equal(Math.round(gaps[0].sqft), Math.round(1500 * 6 * 1000 / 92903.04));
});

test("a stock price or the model's own cost fills an unpriced roll, so no gap is shown", () => {
  const rolls = { sp70: [{ id: "r72", widthMm: 1829, remainingLengthM: 30, originalLengthM: 30, costTotal: 0 }] };
  const usage = { sp70: { consumedSqft: 59, widths: { 1829: 10 } } };
  assert.equal(load("html", { cutCost: 0, quickPerSqft: { sp70: 2.5 }, usage, rolls }).orderFilmPriceGaps(project()).length, 0);
  const priced = { sp70: { id: "sp70", brand: "Rolan PRO", model: "Solar SP 70", costPerSqft: 1.8 } };
  assert.equal(load("html", { cutCost: 0, quickPerSqft: {}, usage, rolls, catalog: priced }).orderFilmPriceGaps(project()).length, 0);
});

test("the project card shows the unpriced film and the estimate shows the picked film", () => {
  assert.match(stages, /data-film-price-gap/);
  assert.match(html, /canSeeInternalEconomics \? orderFilmPriceGapNoteHtml\(o\) : ''/);
  assert.match(html, /pendingSizedServices\.map\(offering => \{\s*const catalogId = projectOfferingCatalogId\(o, offering\.id\);/);
});
