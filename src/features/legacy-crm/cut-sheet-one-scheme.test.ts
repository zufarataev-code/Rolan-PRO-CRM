import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

// Owner, 2026-12-17: «нужна понятная схема раскроя: старт, крой и всё, дублирующий список не нужен».
const html = readFileSync(join(process.cwd(), "private/legacy/rolanpro-crm-cloud.html"), "utf8");

function body(name: string) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  let depth = 0;
  for (let i = html.indexOf(") {", start) + 2; i < html.length; i++) {
    if (html[i] === "{") depth++;
    if (html[i] === "}" && --depth === 0) return html.slice(start, i + 1);
  }
  throw new Error(name);
}

test("the cut sheet is one roll scheme: no table, no 60/72 comparison, no KPI tiles", () => {
  const sheet = body("renderCutSheetHtml");
  assert.match(sheet, /filmCutRollRuns\(plan\)\.map\(\(run, idx\) => filmCutContinuousRollHtml\(run, idx, printMode\)\)/);
  assert.doesNotMatch(sheet, /<table/);
  assert.doesNotMatch(sheet, /filmCutVariantCardHtml|варианты по складу/);
  assert.doesNotMatch(sheet, /Расход рулона|Листы \+ запас/);
  assert.match(sheet, /plan\.unfit/, "a sheet that does not fit any roll is still flagged");
});

test("the roll scheme shows the start and the end, and no list of the same pieces beside it", () => {
  const roll = body("filmCutContinuousRollHtml");
  assert.match(roll, /СТАРТ — начало рулона/);
  assert.match(roll, /КОНЕЦ — /);
  assert.doesNotMatch(roll, /cut-roll-piece-list|Детали внутри рулона/);
});

test("the 60/72 comparison still lives in the project workspace", () => {
  assert.match(body("filmCutVariantSummaryHtml"), /filmCutVariantCardHtml/);
});
