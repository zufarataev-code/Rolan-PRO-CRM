import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const block = stages.slice(stages.indexOf("function wizImportHasRealServices(o) {"), stages.indexOf("// ---------- РЕЖИМ ВНЕДРЕНИЯ"));

/** Owner, 2026-11-29, Zakaz #900: «зачем тут третья услуга „импорт Wiz“ — я добавил направление, размеры, услуги». */
function run(o: any, role = "owner") {
  const totals: number[] = [];
  const ctx: any = vm.createContext({
    db: { orders: [o] }, state: { currentUserId: "u" },
    currentUser: () => ({ role }),
    windowActualAreaSqft: (win: any) => win.area || 0,
    orderRevenue: (x: any) => (x.extraServices || []).reduce((s: number, l: any) => s + (l.price || 0), 0) + (x.measurements.rooms || []).flatMap((r: any) => r.windows).reduce((s: number, w: any) => s + (w.price || 0), 0),
    projectSetTotal: (_id: string, target: number, opts: any) => { assert.equal(opts.force, true); totals.push(target); return true; },
  });
  vm.runInContext(block, ctx);
  return { changed: ctx.wizImportCleanupAll(), totals };
}
const wiz = () => ({
  id: "o", _importSource: "wiz", _wizPrice: 10448.51, status: "completed", manualProjectTotal: 10448.51,
  extraServices: [{ id: "x", type: "custom", label: "Услуга по проекту (импорт Wiz)", qty: 1, price: 4488 }],
  measurements: { rooms: [
    { name: "Импорт", windows: [{ id: "p", importPlaceholder: true, area: 900 }] },
    { name: "Living", windows: [{ id: "w1", offeringId: "magnetron", area: 493.56, price: 3180 }, { id: "w2", offeringId: "ceramic", area: 431.65, price: 2781 }] },
  ] },
});

test("the Wiz line and the placeholder window leave once the project has real services; the TintWiz price stays", () => {
  const o: any = wiz();
  const { changed, totals } = run(o);
  assert.equal(changed, true);
  assert.equal(o.extraServices.length, 0);
  assert.deepEqual(o.measurements.rooms.map((r: any) => r.name), ["Living"]);
  assert.deepEqual(totals, [10448.51], "the real lines take the imported price, even on a closed project");
  assert.ok(o._wizPlaceholderCleared);
  assert.equal(run(o).changed, false, "runs once");
});

test("a Wiz project with no real service yet keeps its placeholder; other roles never trigger it", () => {
  const bare: any = wiz();
  bare.measurements.rooms = [bare.measurements.rooms[0]];
  assert.equal(run(bare).changed, false);
  assert.equal(bare.extraServices.length, 1);
  assert.equal(run(wiz(), "installer").changed, false);
});

test("a manager's browser never runs the cleanup, so the manager's saves are not refused over the project total", () => {
  const o: any = wiz();
  const { changed, totals } = run(o, "manager");
  assert.equal(changed, false);
  assert.equal(o.extraServices.length, 1);
  assert.equal(o.manualProjectTotal, 10448.51);
  assert.deepEqual(totals, []);
});

test("save() runs the cleanup once, guarded against its own save", () => {
  const save = html.slice(html.indexOf("let wizCleanupRunning = false;"), html.indexOf("function T(key)"));
  assert.match(save, /if \(!wizCleanupRunning && typeof wizImportCleanupAll === 'function'\)/);
  assert.match(stages, /function projectSetTotal\(oid, value, opts = \{\}\)/);
  assert.doesNotMatch(block, /^(const|let) /m);
});
