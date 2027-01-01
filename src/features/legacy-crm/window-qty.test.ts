import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function fn(name: string) {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
}

function qtyWorld() {
  const context: Record<string, unknown> = {};
  vm.createContext(context);
  vm.runInContext(
    `const WINDOW_QTY_MAX = 999;\n${fn("parseWindowQty")}${fn("windowQtyOf")}${fn("windowActualQtyOf")}`,
    context,
  );
  return context as {
    parseWindowQty: (raw: unknown, opts?: { blank?: string }) => number | "";
    windowQtyOf: (win: { qty?: unknown }) => number;
    windowActualQtyOf: (win: { qty?: unknown; actualQty?: unknown }) => number;
  };
}

test("window quantity parsing keeps empty while typing and accepts 0 and 12", () => {
  const { parseWindowQty } = qtyWorld();
  assert.equal(parseWindowQty(""), "");
  assert.equal(parseWindowQty("", { blank: "zero" }), 0);
  assert.equal(parseWindowQty("0"), 0);
  assert.equal(parseWindowQty("12"), 12);
  assert.equal(parseWindowQty("12", { blank: "zero" }), 12);
  assert.equal(parseWindowQty("999"), 999);
  assert.equal(parseWindowQty("1000"), 999);
  assert.equal(parseWindowQty("0", { blank: "zero" }), 0);
});

test("stored quantity treats a missing value as 1 and zero as zero", () => {
  const { windowQtyOf, windowActualQtyOf } = qtyWorld();
  assert.equal(windowQtyOf({}), 1);
  assert.equal(windowQtyOf({ qty: 0 }), 0);
  assert.equal(windowQtyOf({ qty: 12 }), 12);
  assert.equal(windowActualQtyOf({ qty: 12, actualQty: 0 }), 0);
  assert.equal(windowActualQtyOf({ qty: 0 }), 0);
});

test("client quantity keeps the numeric keyboard; guided survey quantity uses the full-screen keypad", () => {
  const ctx = vm.createContext({
    db: {settings: {inputUnits: "inches"}}, jsQuote: String, academyEsc: String,
    windowQtyOf: () => 1, windowQtyFieldValue: () => "1", windowSizeEntered: () => false,
  });
  vm.runInContext(fn("managerMeasureFieldsV2Html"),ctx);
  const args = ["project",{id:"room"},{id:"window"},"",""];
  const normal = ctx.managerMeasureFieldsV2Html(...args,false);
  const guided = ctx.managerMeasureFieldsV2Html(...args,true);
  assert.match(normal, /id="mm-v2-qty"[^>]*inputmode="numeric"/);
  assert.doesNotMatch(normal, /id="mm-v2-qty"[^>]*inputmode="none"/);
  assert.match(guided, /id="mm-v2-qty"[^>]*inputmode="none"[^>]*onclick="managerMeasureShowPad\(\)"/);
  assert.match(html, /Количество окон/);
  assert.match(html, /function managerCommitWinQty/);
  assert.match(html, /\+ Ещё окно/);
  assert.match(html, /\+ Добавить окно/);
  assert.match(html, /Такое же как предыдущее/);
  assert.match(html, /Отправляется…/);
  assert.match(html, /Повторить/);
});
