import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

test("the work order, the sheet, and the print share one cut", () => {
  assert.match(html, /function buildWorkOrderCutData\(order\)/);
  assert.match(html, /const cutData = buildWorkOrderCutData\(order\)/);
  assert.match(html, /renderCutSheetHtml\(order, true, true\)/);
  assert.match(html, /Отход окна, sqft/);
});

test("printed sheets do not load a CDN, and the extra print button is gone", () => {
  const print = html.slice(html.indexOf("function printCutSheet("), html.indexOf("function openTechnicalSheet("));
  assert.equal(print.includes("cdn.tailwindcss.com"), false);
  assert.equal((html.match(/Распечатать наряд/g) || []).length, 1);
});

test("a different waste percent for money stays off until the owner turns the flag on", () => {
  assert.match(html, /function workOrderMoneyRulesOn\(\) \{\n  return Boolean\(db\.settings && db\.settings\.workOrderMoneyRules\);\n\}/);
  assert.match(html, /workOrderMoneyRulesOn\(\) &&/);
});
