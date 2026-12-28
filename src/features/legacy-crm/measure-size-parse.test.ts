import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function slice(from: string, to: string) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `slice ${from}`);
  return html.slice(start, end);
}

function parser(units: "inches" | "mm") {
  const db = { settings: { inputUnits: units } };
  const context: any = vm.createContext({ db });
  vm.runInContext(
    `const MM_PER_INCH = 25.4;\n${slice("function inches_to_mm(inch)", "function mm_to_inches(mm)")}${slice("function measureInputToMm(value)", "function windowSizeEntered")}`,
    context,
  );
  return context;
}

test("tape fractions and feet become inches without blocking a draft", () => {
  const c = parser("inches");
  assert.equal(c.measureParseSize("36 1/2").amount, 36.5);
  assert.equal(c.measureParseSize("36-1/2").amount, 36.5);
  assert.equal(c.measureParseSize("1/2").amount, 0.5);
  assert.equal(c.measureParseSize("3' 6\"").amount, 42);
  assert.equal(c.measureParseSize("3ft 6in").amount, 42);
  assert.equal(c.measureParseSize("").empty, true);
  assert.equal(c.measureParseSize("36 1/").ok, false);
  assert.equal(c.measureInputToMm("36 1/2"), Math.round(36.5 * 25.4 * 100) / 100);
});

test("millimetre mode keeps whole millimetres and still accepts feet", () => {
  const c = parser("mm");
  assert.equal(c.measureInputToMm("1829.4"), 1829);
  assert.equal(c.measureParseSize("3'").amount, 36 * 25.4);
});

test("phone measurement keeps one opening card, duplicate copies, and draft sizes", () => {
  assert.match(html, /function managerDuplicateWin\(oid, rid, wid, extra = 1\)/);
  assert.match(html, /Дублировать ×2/);
  assert.match(html, /Дублировать ×3/);
  assert.match(html, /rp-measure-draft:/);
  assert.match(html, /aria-label="Ширина" type="text"/);
  assert.match(html, /managerRestoreSizeDrafts\(oid\)/);
  assert.match(html, /mm-running-total/);
  assert.match(html, /measurementCaptureEnabled = false/);
  assert.match(html, /measureCutAllowanceIn = 1/);
  assert.match(html, /measureLaserHidEnabled = false/);
  assert.match(html, /function measureRoundUpEighth/);
  assert.match(html, /Окно \+ · сначала фото/);
  assert.match(html, /Повторить последнее/);
  assert.match(html, /Лазер: подключить/);
  assert.match(html, /sqft стекла/);
  assert.match(html, /Список \(\$\{openingCount\}\)/);
  assert.match(html, /function measureOpeningWord/);
  assert.match(html, /отход <i class="mm-v2-waste/);
  assert.match(html, /measureWasteLabel\(o\)/);
  assert.match(html, /function measurePieceFitsRoll/);
  assert.match(html, /if \(!win.catalogId \|\| !windowSizeEntered\(win\)\) return;/);
  assert.match(html, /Сформировать КП/);
  assert.match(html, /1\/8/);
  assert.match(html, /managerMeasureHidKey/);
  const modal = html.slice(html.indexOf("function renderManagerMeasureModal"), html.indexOf("function openManagerMeasureModal"));
  assert.match(modal, /managerWindowPhotosHtml\(o, r, w\)/);
  assert.doesNotMatch(modal, /Замер голосом или фото/);
});
