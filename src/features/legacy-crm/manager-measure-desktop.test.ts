import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const desk = readFileSync("private/legacy/manager-measure-desktop.js", "utf8");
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

test("desktop client sizes open as a full-screen table, and the phone window stays", () => {
  assert.match(html, /function openManagerMeasureModal/);
  assert.match(fn(html, "openManagerMeasureModal"), /managerDeskOpen\(oid\)/);
  assert.match(fn(html, "refreshManagerMeasureModal"), /managerDeskRefresh\(oid\)/);
  assert.match(fn(desk, "managerDeskUses"), /innerWidth >= 1024/);
  assert.match(fn(desk, "managerDeskHtml"), /Размеры от клиента/);
  assert.match(fn(desk, "managerDeskHtml"), /Комната/);
  assert.match(fn(desk, "managerDeskHtml"), /aria-label="Удалить"/);
  assert.match(fn(desk, "managerDeskHtml"), /Ширина/);
  assert.match(fn(desk, "managerDeskHtml"), /sq ft/);
  assert.match(fn(desk, "managerDeskHtml"), /Рулоны/);
  assert.match(fn(desk, "managerDeskKey"), /managerDeskAddRow/);
  assert.match(fn(desk, "managerDeskCommitSize"), /measurerEntrySizeIssue/);
  assert.match(fn(desk, "managerDeskFinish"), /completeManagerMeasurement/);
  assert.match(fn(desk, "managerDeskCss"), /position:sticky/);
  assert.match(entry, /function measurerEntryUsesPhone/);
});

test("an impossible desktop size is refused before it is stored", () => {
  const ctx: Record<string, unknown> = {
    db: { settings: { inputUnits: "inches" } },
    state: {},
    inches_to_mm: (inch: number) => inch * 25.4,
    measurerEntryParseSize: (text: string) => Number(text) || 0,
    measurerEntrySizeIssue: (width: number, height: number) => (width > 0 && height > 0 && (width < 50 || height < 50) ? "Размер меньше 2 дюймов — проверьте рулетку" : ""),
    getOrder: () => ctx.order,
    save: () => { ctx.saved = true; },
    managerDeskRefresh: () => { ctx.refreshed = true; },
    order: {
      measurements: { rooms: [{ id: "r1", name: "Гостиная", windows: [{ id: "w1", width: 0, height: 0, sizePlaceholder: { width: true, height: true } }] }] },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(`${fn(desk, "managerDeskToMm")}\n${fn(desk, "managerDeskCommitSize")}`, ctx);
  const commit = ctx.managerDeskCommitSize as (oid: string, rid: string, wid: string, field: string, text: string) => boolean;
  assert.equal(commit("o1", "r1", "w1", "width", "1"), false);
  const win = (ctx.order as { measurements: { rooms: Array<{ windows: Array<{ width: number }> }> } }).measurements.rooms[0].windows[0];
  assert.equal(win.width, 0);
  assert.equal(commit("o1", "r1", "w1", "width", "36"), true);
  assert.ok(win.width > 900);
});
