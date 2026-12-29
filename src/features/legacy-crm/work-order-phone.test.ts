import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const fn = (name: string) => {
  const start = html.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf("\n}\n", start) + 3);
};

test("work order services show the name once and the crew, date and area as separate items", () => {
  const context: Record<string, unknown> = {
    academyEsc: (value: unknown) => String(value ?? ""),
    projectLines: () => [{
      key: "film",
      name: "Солнцезащитная плёнка",
      kind: "windows",
      windows: [{}, {}, {}],
      qty: 79,
      unitShort: "sq ft",
    }],
    projectWindowsWord: () => "окна",
    projectLineNote: () => "Солнцезащитная плёнка · 3 окна",
    projectLineCrewText: () => ({ people: "Ринат, Нурик", date: "23.12.2026, 17:00" }),
    projectLineQtyText: () => "79 sq ft",
  };
  vm.createContext(context);
  vm.runInContext(fn("workOrderServiceRowsHtml"), context);
  const out = (context.workOrderServiceRowsHtml as (order: object) => string)({});
  assert.equal((out.match(/Солнцезащитная плёнка/g) || []).length, 1);
  assert.match(out, /<span>3 окна<\/span>/);
  assert.match(out, /<span>Ринат, Нурик<\/span>/);
  assert.match(out, /<span>23\.12\.2026, 17:00<\/span>/);
  assert.match(out, /<span>79 sq ft<\/span>/);
  assert.doesNotMatch(out, /Солнцезащитная плёнкаСолнцезащитная/);
  assert.doesNotMatch(out, /17:0079/);
});

test("confirming installation issues the work order in the working CRM", () => {
  assert.match(html, /ensureProjectWorkOrder\(getOrder\(oid\) \|\| o\)/);
  assert.match(html, /typeof ensureProjectWorkOrder === 'function'/);
  assert.match(html, /item\.note/);
  assert.match(html, /cloudPersistConfirmed/);
  assert.match(html, /actualWidth/);
  const context: Record<string, unknown> = {};
  vm.createContext(context);
  vm.runInContext(["workOrderFingerprint", "ensureProjectWorkOrder"].map(fn).join("\n") + "\nconst WORK_ORDER_LIVE = ['installation_scheduled', 'installation_accepted', 'installation_en_route', 'installation_in_progress'];", context);
  const order: Record<string, unknown> = {
    status: "proposal_accepted",
    installationAt: "2026-12-30T17:00:00.000Z",
    installerIds: ["i1"],
    address: "100 Test Street",
    notes: "",
    serviceSchedules: [],
    extraServices: [],
    measurements: { rooms: [] },
  };
  assert.equal((context.ensureProjectWorkOrder as (order: object) => unknown)(order), null);
  order.status = "installation_scheduled";
  const first = (context.ensureProjectWorkOrder as (order: Record<string, unknown>) => { version: number })(order);
  assert.equal(first.version, 1);
  order.installationAt = "2026-12-31T17:00:00.000Z";
  const second = (context.ensureProjectWorkOrder as (order: Record<string, unknown>) => { version: number })(order);
  assert.equal(second.version, 2);
});
