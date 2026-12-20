import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-20: the measurer's smart module — a film-and-side hint from the glass and the facade side,
// the facade side from the phone compass, and the window type and glass from a photo.
const legacyCrm = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const legacyFn = (name: string) => {
  const a = legacyCrm.indexOf(`function ${name}(`);
  assert.ok(a >= 0, name);
  return legacyCrm.slice(a, legacyCrm.indexOf("\n}\n", a) + 3);
};
const solarCtx = () => {
  const ctx: Record<string, unknown> = { academyEsc: (v: string) => String(v) };
  vm.createContext(ctx);
  vm.runInContext(
    "const MANAGER_SOLAR_HOT_SIDES = ['S', 'SE', 'SW', 'W'];" +
      legacyFn("managerGlassProfile") + legacyFn("managerSolarAdvice") + legacyFn("managerSolarAdviceHtml"),
    ctx,
  );
  return (code: string, win: object) => vm.runInContext(code, Object.assign(ctx, { win }));
};

test("film hint asks for the glass and the facade side first", () => {
  const run = solarCtx();
  assert.equal(run("managerSolarAdvice(win).ready", {}), false);
  assert.equal(run("managerSolarAdvice(win).ready", { glassConstruction: "double_pane_igu" }), false);
  assert.equal(run("managerSolarAdviceHtml(win)", { glassConstruction: "double_pane_igu" }), "");
});

test("film hint picks the film and the side from the glass and the facade", () => {
  const run = solarCtx();
  const advice = (win: object) => run("managerSolarAdvice(win)", win);
  assert.equal(advice({ glassConstruction: "single_pane", glassTreatment: "wired", orientation: "N" }).side, "out");
  assert.equal(advice({ glassConstruction: "double_pane_igu", glassLowE: true, orientation: "SW" }).side, "out");
  assert.equal(advice({ glassConstruction: "double_pane_igu", glassLowE: true, orientation: "N" }).side, "in");
  assert.match(advice({ glassConstruction: "double_pane_igu", orientation: "S" }).film, /низкое поглощение/);
  assert.match(advice({ glassConstruction: "single_pane", orientation: "W" }).film, /Зеркальная/);
  assert.match(advice({ glassType: "Single pane", orientation: "E" }).film, /Любая/);
});

test("film hint is marked as a hint and flags a different chosen side", () => {
  const run = solarCtx();
  const html = run("managerSolarAdviceHtml(win)", { glassConstruction: "double_pane_igu", glassLowE: true, orientation: "S", side: "in" });
  assert.match(html, /проверь по таблице производителя/);
  assert.match(html, /Снаружи/);
  assert.match(html, /Выбрана установка изнутри/);
  assert.match(legacyCrm, /managerSolarRiskHtml\(w\) \+ managerSolarAdviceHtml\(w\)/);
});

test("photo AI fills only what the measurer has not set and keeps sizes", () => {
  const ctx: Record<string, unknown> = {
    WIN_TYPES: [{ key: "sliding_door" }, { key: "picture" }],
    orderMeasureScope: () => "solar",
    normalizeMeasureWindowTypeForScope: (_s: string, t: string) => t,
    syncWindowPanelsForType: () => {},
    syncSmartWindowPlan: () => {},
    managerGlassProfileLabel: (p: { construction: string }) => p.construction,
    winTypeInfo: (key: string) => ({ panelMode: key === "french_window" ? "french_grid" : "sliding" }),
    measureDefaultPanels: (win: { frenchCols: number; frenchRows: number }) =>
      Array.from({ length: win.frenchCols * win.frenchRows }, () => ({})),
  };
  vm.createContext(ctx);
  vm.runInContext(legacyFn("managerGlassProfile") + legacyFn("managerApplyWindowPhotoAI"), ctx);
  const w: Record<string, unknown> = { width: 1000, height: 2000, glassTreatment: "tempered", internalNotes: "старое" };
  const applied = vm.runInContext(
    `managerApplyWindowPhotoAI({}, { name: 'Гостиная' }, w, { window_type: 'sliding_door', panel_count: 2, glass_type: 'Laminated glass', confidence: 'medium', notes: 'двойной стеклопакет' })`,
    Object.assign(ctx, { w }),
  );
  assert.deepEqual([...applied], ["тип окна", "стекло"]);
  assert.equal(w.winType, "sliding_door");
  assert.equal(w.panelCount, 2);
  assert.equal(w.glassTreatment, "tempered");
  assert.equal(w.width, 1000);
  assert.match(String(w.internalNotes), /старое\nAI по фото \(medium\): двойной стеклопакет/);
});

test("photo AI keeps a saved Low-E answer and the French grid seen on the photo", () => {
  const ctx: Record<string, unknown> = {
    WIN_TYPES: [{ key: "french_window" }],
    orderMeasureScope: () => "solar",
    normalizeMeasureWindowTypeForScope: (_s: string, t: string) => t,
    // The real sync resets a French grid to its default 2×3.
    syncWindowPanelsForType: (win: Record<string, unknown>) => { win.frenchCols = 2; win.frenchRows = 3; },
    syncSmartWindowPlan: () => {},
    managerGlassProfileLabel: (p: { construction: string }) => p.construction,
    winTypeInfo: () => ({ panelMode: "french_grid" }),
    measureDefaultPanels: (win: { frenchCols: number; frenchRows: number }) =>
      Array.from({ length: win.frenchCols * win.frenchRows }, () => ({})),
  };
  vm.createContext(ctx);
  vm.runInContext(legacyFn("managerGlassProfile") + legacyFn("managerApplyWindowPhotoAI"), ctx);
  const w: Record<string, unknown> = { glassLowE: false };
  vm.runInContext(
    `managerApplyWindowPhotoAI({}, {}, w, { window_type: 'french_window', french_cols: 4, french_rows: 5, glass_type: 'Low-E glass' })`,
    Object.assign(ctx, { w }),
  );
  assert.equal(w.frenchCols, 4);
  assert.equal(w.frenchRows, 5);
  assert.equal((w.panels as unknown[]).length, 20);
  assert.equal(w.glassLowE, false);
});

test("the measure window has the photo AI and compass buttons", () => {
  assert.match(legacyCrm, /onclick="managerWindowPhotoAI\('\$\{oid\}','\$\{r\.id\}','\$\{w\.id\}'\)">✨ Тип по фото<\/button>/);
  assert.match(legacyCrm, /fetch\('\/api\/v1\/field\/window-photo'/);
  assert.match(legacyCrm, /onclick="managerCaptureCompass\('\$\{oid\}','\$\{r\.id\}','\$\{w\.id\}'\)">🧭 По компасу<\/button>/);
});
