import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const entry = readFileSync("private/legacy/measurer-window-entry.js", "utf8");

function fn(source: string, name: string): string {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = source.indexOf(") {", start) + 2; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`no end for ${name}`);
}

function load(names: string[]) {
  const ctx: Record<string, unknown> = {};
  vm.createContext(ctx);
  vm.runInContext(names.map((name) => fn(entry, name)).join("\n"), ctx);
  return ctx;
}

test("the measurer phone module opens from the measurement window, and managers keep the old window", () => {
  assert.match(fn(html, "openManagerMeasureModal"), /measurerEntryUsesPhone\(\)/);
  assert.match(fn(html, "openManagerMeasureModal"), /managerDeskUses\(\)/);
  assert.match(fn(html, "openManagerMeasureModal"), /renderManagerMeasureModal\(oid\)/);
  assert.match(fn(html, "refreshManagerMeasureModal"), /measurerEntryRefresh\(oid\)/);
  assert.match(entry, /solarFilmRecommendHtml/);
  assert.match(entry, /Копия окна/);
  assert.match(entry, /Как прошлое/);
  assert.match(entry, /Доступ и высота/);
  assert.match(entry, /measurerEntrySetScope/);
  assert.match(fn(entry, "measurerEntryCommitSize"), /measurerEntrySizeIssue/);
  assert.match(fn(entry, "measurerEntryCopyWindow"), /markWindowMeasurementUnverified/);
});

test("inch fractions, impossible sizes, area and a copied window", () => {
  const ctx = load(["measurerEntryParseSize", "measurerEntrySizeIssue", "measurerEntrySqft", "measurerEntryCopyWindow", "measurerEntryPaneIssue"]);
  const parse = (text: string) => vm.runInContext(`measurerEntryParseSize(${JSON.stringify(text)})`, ctx);
  assert.equal(parse("36 1/2"), 36.5);
  assert.equal(parse("36-1/4"), 36.25);
  assert.equal(parse("1/8"), 0.125);
  assert.equal(parse("48"), 48);
  const issue = (w: number, h: number) => vm.runInContext(`measurerEntrySizeIssue(${w}, ${h})`, ctx);
  assert.equal(issue(900, 1200), "");
  assert.match(String(issue(0, 1200)), /ширину/);
  assert.match(String(issue(20, 1200)), /меньше/);
  assert.match(String(issue(9000, 1200)), /300/);
  assert.match(String(issue(200, 4000)), /12 раз/);
  const sqft = vm.runInContext("measurerEntrySqft(914.4, 1219.2, 1)", ctx);
  assert.equal(Number(sqft).toFixed(2), "12.00");
  ctx.win = { id: "w1", name: "South", width: 900, height: 1200, photoDataUrl: "data:image/png;base64,xx", glassType: "Double pane / IGU", measurement_source: "SURVEYOR_VERIFIED", measurementSource: "SURVEYOR_VERIFIED" };
  const copy = vm.runInContext("measurerEntryCopyWindow(win)", ctx) as { id: string; name: string; width: number; photoDataUrl?: string; glassType: string; measurement_source?: string };
  assert.notEqual(copy.id, "w1");
  assert.equal(copy.width, 900);
  assert.equal(copy.glassType, "Double pane / IGU");
  assert.equal(copy.photoDataUrl, undefined);
  assert.equal(copy.measurement_source, "CUSTOMER");
  assert.match(copy.name, /копия/);
  ctx.win = { width: 1000, height: 1400, panels: [{ width: 1200, height: 700 }, { width: 500, height: 700 }] };
  assert.match(String(vm.runInContext("measurerEntryPaneIssue(win)", ctx)), /шире/);
});

test("automotive fields appear only when the project already names auto film or PPF", () => {
  const ctx = load(["measurerEntryAutomotive"]);
  ctx.serviceOffering = () => null;
  ctx.windowCatalog = () => null;
  assert.equal(vm.runInContext("measurerEntryAutomotive({ tags: ['solar'], measurements: { rooms: [] } })", ctx), false);
  assert.equal(vm.runInContext("measurerEntryAutomotive({ notes: 'PPF on the hood', measurements: { rooms: [] } })", ctx), true);
});

test("launching a project still requires sizes, and a retroactive project still does not", () => {
  assert.match(html, /Нельзя запустить проект в работу без размеров/);
  assert.match(html, /Проект задним числом размеры не требует/);
  assert.match(readFileSync("private/legacy/production-stages.js", "utf8"), /function crmImportMode/);
});
