import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// Owner, 2026-11-28: one window took Black Silver, the next could not take another privacy film.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("a window offers every per-sq-ft service of its direction, the project's first", () => {
  const ui = html.slice(html.indexOf("function projectWindowSolutionHtml("), html.indexOf("function applyWindowOffering("));
  assert.match(ui, /filter\(item => serviceOfferingNeedsSizes\(item\) \|\| item\.id === win\.offeringId\)\s*\.sort\(\(a, b\) => Number\(selectedIds\.has\(b\.id\)\) - Number\(selectedIds\.has\(a\.id\)\)\)/);
  assert.match(ui, / · добавить в проект/);
});

test("choosing another service of the direction is accepted and joins the project", () => {
  const setter = html.slice(html.indexOf("function projectSetWindowSolution("), html.indexOf("} else if (field === 'catalogId') {", html.indexOf("function projectSetWindowSolution(")));
  assert.doesNotMatch(setter, /selectedOfferings\.some/);
  assert.match(setter, /o\.offeringIds = \[\.\.\.new Set\(\[\.\.\.\(o\.offeringIds \|\| \[\]\), offering\.id\]\)\];/);
});
