import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { LIVING_GLASS_CSS } from "./living-glass";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
function fn(name: string) {
  const src = html.match(new RegExp(`function ${name}\\([^]*?\\n\\}`))?.[0];
  assert.ok(src, name);
  return src;
}
const parser = [fn("measureParseSize"), fn("measureInputToMm"), fn("measureMmToInput"), fn("measureMmToField")].join("\n");
const keypad = [fn("managerMeasureKeypadEdit"), fn("managerMeasureGuidedAdvance"), fn("managerMeasureHidKey"), fn("managerMeasureGuidedPendingKey"), fn("managerMeasureCheckPendingDrafts")].join("\n");
function context() {
  const db = { settings: { inputUnits: "inches", measureLaserHidEnabled: true } };
  const local = new Map<string, string>();
  const inputs = { width: { value: "24.0625", focus() { active = "width"; } }, height: { value: "49.8125", focus() { active = "height"; } }, qty: { value: "2", focus() { active = "qty"; } } };
  let active = "";
  const row = { id: "pane", width: 762, height: 1270, qty: 1, verificationStatus: "VERIFIED" };
  const room = { id: "room", name: "Комната", windows: [row] };
  const order = { id: "order", measurements: { rooms: [room] } };
  const calls: string[] = [];
  const state = { _measureGuidedPending: {} as Record<string, boolean> };
  let role = "measurer";
  const ctx = vm.createContext({
    db, state,
    inches_to_mm: (n: number) => n * 25.4,
    mm_to_inches: (n: number) => n / 25.4,
    managerMeasureGuidedFields: () => inputs,
    WINDOW_QTY_MAX: 999,
    getOrder: () => order,
    windowQtyOf: (win: typeof row) => win.qty,
    managerSizeDraftKey: (oid: string, wid: string, field: string) => oid + ":" + wid + ":" + field,
    localStorage: { getItem: (k: string) => local.get(k) ?? null, removeItem: (k: string) => local.delete(k) },
    managerUpdateWinDim: (_o: string, _r: string, _w: string, f: "width" | "height", val: string, opts: unknown) => {
      assert.equal(JSON.stringify(opts), '{"deferMeasureRender":true}');
      row[f] = ctx.measureInputToMm(val);
      row.verificationStatus = "UNVERIFIED";
      calls.push(f);
    },
    managerCommitWinQty: (_o: string, _r: string, _w: string, val: string) => { row.qty = Number(val); calls.push("qty"); },
    managerMeasureNoteSaved: () => calls.push("saved"),
    refreshManagerMeasureModalAfterFieldChange: () => calls.push("refresh"),
    managerMeasureGuidedError: (input: typeof inputs.width, message: string) => { input.focus(); calls.push(message); return false; },
    currentUser: () => ({ role }),
    measureAllWindows: () => [{ room, win: row }],
    alert: (message: string) => calls.push(message),
  });
  vm.runInContext(parser + "\n" + keypad, ctx);
  return { ctx, db, inputs, row, local, state, order, calls, active: () => active, setRole: (r: string) => { role = r; } };
}

test("all sixteenth fractions and arbitrary decimal inches round-trip without losing a hundredth millimeter", () => {
  const { ctx } = context();
  for (let tick = 1; tick <= 15; tick++) {
    const n = 24 + tick / 16;
    const mm = ctx.measureInputToMm(String(n));
    const display = ctx.measureMmToField(mm);
    assert.equal(ctx.measureParseSize(display).amount, n);
    assert.equal(ctx.measureMmToInput(mm), n);
    assert.equal(ctx.measureInputToMm(display), mm);
  }
  assert.equal(ctx.measureMmToField(ctx.measureInputToMm("24.0625")), "24 1/16");
  assert.equal(ctx.measureMmToField(ctx.measureInputToMm("49.8125")), "49 13/16");
  for (const value of ["49.813", "24.1234", "30.04"]) {
    const mm = ctx.measureInputToMm(value);
    assert.equal(ctx.measureInputToMm(ctx.measureMmToField(mm)), mm);
  }
  assert.equal(ctx.measureParseSize("2' 1/16\"").amount, 24.0625);
  assert.equal(ctx.measureParseSize("24.0625 in").amount, 24.0625);
  assert.equal(ctx.measureParseSize("611.19 mm").amount, 611.19 / 25.4);
  assert.equal(ctx.measureParseSize('24"42').ok, false);
  assert.equal(ctx.measureParseSize("0/16").ok, false);
  assert.equal(ctx.measureParseSize("24 1/0").ok, false);
  assert.equal(ctx.measureParseSize("3' nope").ok, false);
});

test("large keypad can replace selected old dimension, enter or correct a sixteenth, and clear without auto-saving", () => {
  const { ctx } = context();
  const edit = ctx.managerMeasureKeypadEdit;
  assert.deepEqual(JSON.parse(JSON.stringify(edit("36", 0, 2, "2"))), { value: "2", caret: 1 });
  assert.equal(edit("24", 2, 2, "1/16").value, "24 1/16");
  assert.equal(edit("24 1/16", 7, 7, "13/16").value, "24 13/16");
  assert.equal(edit("36", 0, 2, "⌫").value, "");
  assert.equal(edit("24 1/16", 7, 7, "clear").value, "");
});

test("HID Tab/Enter moves width to height to quantity; valid complete row alone is written", () => {
  const { ctx, inputs, row, active, calls, local, state } = context();
  const key = (value: string, field: string, shiftKey = false) => {
    let prevented = false;
    ctx.managerMeasureHidKey({ key: value, shiftKey, preventDefault: () => { prevented = true; } }, "order", "room", "pane", field);
    return prevented;
  };
  assert.equal(key("Tab", "width"), true);
  assert.equal(active(), "height");
  assert.equal(key("Enter", "height"), true);
  assert.equal(active(), "qty");
  assert.deepEqual(row, { id: "pane", width: 762, height: 1270, qty: 1, verificationStatus: "VERIFIED" });
  assert.deepEqual(calls, []);
  inputs.qty.value = "2.5";
  assert.equal(key("Enter", "qty"), true);
  assert.match(calls.pop()!, /целое число/);
  assert.equal(row.width, 762);
  inputs.qty.value = "2";
  inputs.height.value = "wrong";
  key("Enter", "qty");
  assert.equal(active(), "height");
  assert.match(calls.pop()!, /высоту/);
  assert.equal(row.height, 1270);
  inputs.height.value = "49.8125";
  local.set("order:pane:guided", "1");
  state._measureGuidedPending["order:pane:guided"] = true;
  key("Enter", "qty");
  assert.deepEqual(row, { id: "pane", width: 611.19, height: 1265.24, qty: 2, verificationStatus: "UNVERIFIED" });
  assert.deepEqual(calls, ["width", "height", "qty", "saved", "refresh"]);
  assert.equal(local.has("order:pane:guided"), false);
  assert.equal(state._measureGuidedPending["order:pane:guided"], undefined);
});

test("disabled HID and Shift+Tab retain keyboard navigation; a pending survey draft blocks confirmation", () => {
  const { ctx, db, calls, local, state, order, setRole } = context();
  db.settings.measureLaserHidEnabled = false;
  const event = { key: "Tab", preventDefault: () => { throw new Error("ordinary Tab intercepted"); } };
  ctx.managerMeasureHidKey(event, "order", "room", "pane", "width");
  db.settings.measureLaserHidEnabled = true;
  ctx.managerMeasureHidKey({ ...event, shiftKey: true }, "order", "room", "pane", "height");
  assert.equal(ctx.managerMeasureCheckPendingDrafts(order), true);
  local.set("order:pane:guided", "1");
  assert.equal(ctx.managerMeasureCheckPendingDrafts(order), false);
  assert.match(calls.pop()!, /несохранённый ввод/);
  local.delete("order:pane:guided");
  state._measureGuidedPending["order:pane:guided"] = true; // private-mode storage failure
  assert.equal(ctx.managerMeasureCheckPendingDrafts(order), false);
  setRole("owner");
  assert.equal(ctx.managerMeasureCheckPendingDrafts(order), true, "owner/customer form not changed");
});

test("the canonical living-glass layer pairs the guided readout and help with the current theme's ink", () => {
  const lightReadout = /\.mm-v2-guided \.mm-v2-pad-readout \{([^}]+)\}/g;
  const readouts = [...LIVING_GLASS_CSS.matchAll(lightReadout)].map(match => match[1]);
  assert.ok(readouts.some(rule => /background: #ffffff !important/.test(rule) && /color: #002e32 !important/.test(rule)));
  assert.ok(readouts.some(rule => /background: #0a221c !important/.test(rule) && /color: #f7fffb !important/.test(rule)));
  assert.match(LIVING_GLASS_CSS, /\.mm-v2-guided \.mm-v2-pad-readout :is\(span, b\),[\s\S]*?\.mm-v2-guided-help :is\(summary, p\),[\s\S]*?color: #002e32 !important;/);
});


test("keypad focus belongs to one project, room and window, and a successful save clears it", () => {
  const { ctx } = context();
  vm.runInContext(fn("managerMeasurePadFocusMatches"), ctx);
  ctx.state._mmPadFocus = {oid: "order", rid: "room", wid: "pane"};
  assert.equal(ctx.managerMeasurePadFocusMatches("order", "room", "pane"), true);
  assert.equal(ctx.managerMeasurePadFocusMatches("other", "room", "pane"), false);
  assert.equal(ctx.managerMeasurePadFocusMatches("order", "other", "pane"), false);
  assert.equal(ctx.managerMeasurePadFocusMatches("order", "room", "other"), false);
  ctx.managerMeasureGuidedAdvance("order", "room", "pane", "width");
  assert.equal(ctx.managerMeasurePadFocusMatches("order", "room", "pane"), true);
  ctx.managerMeasureGuidedAdvance("order", "room", "pane", "qty");
  assert.equal(ctx.managerMeasurePadFocusMatches("order", "room", "pane"), false);
  assert.equal(ctx.state._mmPadFocus, null);
});


test("a cached modal redraw restores the active keypad and local draft only for the matching window", () => {
  const classes = new Set<string>();
  const calls: string[] = [];
  const state = { _mmPadFocus: { oid: "o", rid: "r", wid: "w" } };
  const section = {
    dataset: { measureOid: "o", measureRid: "r", measureWid: "w" },
    querySelector: () => ({}),
    classList: { toggle: (name: string, enabled: boolean) => enabled ? classes.add(name) : classes.delete(name) },
  };
  const ctx = vm.createContext({
    state, document: { querySelector: () => section },
    managerRestoreSizeDrafts: (oid: string) => calls.push(oid),
    managerMeasureGuidedButton: () => calls.push("button"),
  });
  vm.runInContext(fn("managerMeasurePadFocusMatches") + "\n" + fn("managerMeasureRestorePadAfterRender"), ctx);
  ctx.managerMeasureRestorePadAfterRender();
  assert.equal(classes.has("mm-v2-pad-open"), true);
  assert.deepEqual(calls, ["o", "button"]);
  section.dataset.measureWid = "different";
  ctx.managerMeasureRestorePadAfterRender();
  assert.equal(classes.has("mm-v2-pad-open"), false);
  assert.deepEqual(calls, ["o", "button", "o"]);
  assert.match(fn("renderNow"), /managerMeasureRestorePadAfterRender\(\);\s*restoreNewWindowDraft\(\);\s*restoreRenderPositionStable\(snapshot\);/);
});
