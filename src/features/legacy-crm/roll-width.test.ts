import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string) {
  const start = html.indexOf(`function ${name}(`);
  const end = html.indexOf("\n}\n", start);
  assert.ok(start > 0 && end > start, name);
  return html.slice(start, end + 3);
}

function load(settings: Record<string, unknown> = {}, inventory: Array<Record<string, unknown>> = []) {
  const db = { settings: { filmRolls: { customWidths: [], ...((settings.filmRolls as object) || {}) }, ...settings }, inventory };
  const context = vm.createContext({
    db,
    MM_PER_INCH: 25.4,
    SQFT_PER_M2: 10.7639104,
    mm2_to_sqft: (mm2: number) => (mm2 / 1_000_000) * 10.7639104,
  });
  const widths = /const FILM_ROLL_RECEIPT_WIDTHS_MM = \[[^\]]+\];/.exec(html)?.[0];
  assert.ok(widths, "standard width list");
  vm.runInContext(
    `${widths}\n${["rollWidthToMm", "filmRollWidthSame", "filmRollWidthLabel", "filmRollReceiptWidthOptionsMm", "rememberCustomRollWidth", "rollCostPerSqft", "filmCutCanonicalRollWidthMm", "filmCutRollFits"].map(fn).join("\n")}`,
    context,
  );
  return context as unknown as {
    db: typeof db;
    rollWidthToMm: (value: unknown) => number;
    filmRollWidthLabel: (value: unknown) => string;
    filmRollReceiptWidthOptionsMm: () => number[];
    rememberCustomRollWidth: (value: unknown) => void;
    rollCostPerSqft: (cost: number, length: number, width: number) => number;
    filmCutCanonicalRollWidthMm: (value: unknown) => number;
    filmCutRollFits: (actual: unknown, required: number) => boolean;
  };
}

test("the receipt list has every standard window, automotive, PPF and smart-film width, sorted, with inches and metres", () => {
  const ctx = load();
  const widths = ctx.filmRollReceiptWidthOptionsMm();
  assert.deepEqual([...widths], [508, 610, 762, 914, 1016, 1219, 1270, 1372, 1500, 1524, 1600, 1829, 2000]);
  assert.equal(widths.includes(1220), false, "1.22 m is the same roll as 48″");
  assert.match(ctx.filmRollWidthLabel(1524), /1\.52 м · 60"/);
  assert.match(ctx.filmRollWidthLabel(1270), /1\.27 м · 50"/);
  assert.match(ctx.filmRollWidthLabel(2000), /2\.00 м · 78\.7"/);
  assert.match(html, /Другая ширина…/);
  assert.match(html, /id="ar-width-custom-value"/);
  assert.match(html, /setRollReceiptWidthUnit\('in'\)/);
  assert.match(html, /setRollReceiptWidthUnit\('m'\)/);
});

test("a custom width is stored per workspace and appears in the list next time", () => {
  const ctx = load();
  ctx.rememberCustomRollWidth(45 * 25.4);
  assert.deepEqual([...(ctx.db.settings.filmRolls as { customWidths: number[] }).customWidths], [1143]);
  assert.ok(ctx.filmRollReceiptWidthOptionsMm().includes(1143));
  ctx.rememberCustomRollWidth(1524);
  assert.deepEqual([...(ctx.db.settings.filmRolls as { customWidths: number[] }).customWidths], [1143], "a standard width is not stored twice");
});

test("sq ft uses the chosen width, including a roll whose stored width is inches or metres", () => {
  const ctx = load();
  const mm = ctx.rollCostPerSqft(500, 30, 1524);
  assert.equal(ctx.rollCostPerSqft(500, 30, 60).toFixed(4), mm.toFixed(4));
  assert.equal(ctx.rollCostPerSqft(500, 30, 1.524).toFixed(4), mm.toFixed(4));
  const narrow = ctx.rollCostPerSqft(500, 30, 914);
  assert.ok(narrow > mm, "a 36″ roll of the same length and price costs more per sq ft");
  assert.equal(ctx.filmCutCanonicalRollWidthMm(60), 1524);
  assert.equal(ctx.filmCutRollFits(36, 914), true);
  assert.equal(ctx.filmCutRollFits(36, 1524), false);
});
