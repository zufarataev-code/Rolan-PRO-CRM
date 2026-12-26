import test from "node:test";
import assert from "node:assert/strict";
import { estimate, initial, type Film, type Line, twoShares, workCategory, type Work } from "./economics";
const item = (k: Film, area: number, n = 1) => ({ k, a: area * 100, n, models: [], src: "" });
function project(...lines: Line[]) {
  return {
    area: lines.reduce((s, l) => s + l.a, 0),
    lines,
    paid: 50000,
    bill: 50000,
    price: 60000,
    flags: [] as string[],
    status: "Paid in Full",
  };
}
test("the ordinary crew gets one minimum and a commission requires terms", () => {
  const order = project(item("solar", 50));
  const a = estimate(order, initial);
  assert.deepEqual(
    [a.film, a.piece, a.supplement, a.work, a.gross, a.margin],
    [5000, 12500, 7500, 20000, 25000, null],
  );
  assert.equal(estimate(order, { ...initial, manager: 5 }).margin, 22500);
  assert.equal(estimate(order, { ...initial, manager: 5, base: "margin" }).margin, 23750);
  assert.equal(estimate(project(item("s8", 80)), initial).film, 6400);
  assert.equal(estimate(project(item("s12", 80)), initial).work, 24000);
  const safety = estimate({ ...project({ ...item("s14", 80), roll: 12000 }), history: reviewed }, initial);
  assert.deepEqual([safety.film, safety.work], [30000, 24000]);
});
test("Smart minimum per installer, one power unit, per-pane zones and silicone", () => {
  const job = project(item("smart", 100, 4));
  const a = estimate(job, initial);
  assert.deepEqual(
    [a.film, a.piece, a.supplement, a.work, a.silicone, a.power, a.connection, a.direct],
    [70000, 50000, 30000, 80000, 10000, 30000, 10000, 200000],
  );
  assert.equal(estimate(job, { ...initial, crew: 1 }).work, 50000);
  assert.equal(estimate(project(item("smart", 200)), initial).work, 100000);
  assert.equal(estimate(project(item("smart", 50, 0)), initial).direct, null);
});
test("area is not counted twice for mixed work and proposals are not actuals", () => {
  const order = project(item("smart", 50, 2), item("smart", 25, 1), item("decor", 20, 5), item("solar", 10));
  const a = estimate(order, initial);
  assert.deepEqual([a.film, a.zones, a.power, a.work], [55500, 3, 30000, 87500]);
  assert.equal(estimate({ ...order, status: "Proposal Sent" }, initial).ready, false);
  assert.equal(estimate({ ...order, flags: ["review"] }, initial).ready, false);
  for (const f of ["sx", "?", "removal"] as const)
    assert.equal(estimate(project(item(f, 70)), initial).direct, null);
  assert.equal(estimate(project(), initial).work, null);
});

const reviewed: Work = {
  state: "done", day: "2026-03-10", basis: [], team: ["A", "B"], posted: false,
  assigned: false, protectedPay: false, hold: false,
};
test("historical material uses the cut plan, wages use installed area and the split conserves cents", () => {
  const smart = { ...item("smart", 100, 4), roll: 14000 };
  const result = estimate({ ...project(smart), history: reviewed }, initial);
  assert.deepEqual([result.film, result.work, result.direct], [98000, 80000, 228000]);
  assert.deepEqual(twoShares(result.work), [40000, 40000]);
  assert.deepEqual(twoShares(20101), [10051, 10050]);
  assert.deepEqual(twoShares(null), [null, null]);
  const without = estimate({ ...project({ ...smart, roll: null }), history: reviewed }, initial);
  assert.deepEqual([without.film, without.work, without.gross], [null, 80000, null]);
  const hold = estimate({ ...project(smart), history: { ...reviewed, hold: true } }, initial);
  assert.equal(hold.work, null);
  const uncertain = estimate({ ...project(smart), history: { ...reviewed, state: "auto" } }, initial);
  assert.equal(uncertain.ready, false);
});
test("removal adds no material and prevents reporting an incomplete gross margin", () => {
  const solar = { ...item("solar", 35), roll: 6000 };
  const mixed = estimate({ ...project(solar, item("removal", 90)), history: reviewed }, initial);
  assert.deepEqual([mixed.film, mixed.work, mixed.direct, mixed.ready], [6000, 20000, null, false]);
  assert.equal(estimate(project(item("removal", 90)), initial).film, null);
});

test("each order belongs to one reporting category including mixed films and removal", () => {
  const bucket = (...films: Film[]) => workCategory({ hint: "", lines: films.map(k => item(k, 5)) });
  assert.equal(bucket("s8", "s12"), "Защитная");
  assert.equal(bucket("solar", "removal"), "Солнцезащитная");
  assert.equal(bucket("solar", "smart"), "Смешанные");
  assert.equal(bucket("s12", "?"), "Уточнить");
  assert.equal(workCategory({ hint: "smart", lines: [] }), "Smart");
  assert.equal(bucket(), "Уточнить");
});

test("owner supplied private rates override legacy estimates without inventing electrical costs", () => {
  const rates = {...initial, manager: 4, ownerProfile: {
    effectiveDate: "2026-01-01", material: { smart: 333, solar: 111 },
    labor: { smart: 444, solar: 222, removal: 123 }, dispatchMinimum: 12345, managerPercent: 4
  }};
  const o = {...project({...item("smart", 20, 2), roll: 3000}), history: reviewed};
  const a = estimate(o, rates);
  assert.deepEqual([a.film, a.piece, a.work, a.supplement, a.power, a.connection, a.direct, a.margin],
    [9990, 8880, 12345, 3465, null, null, null, null]);
  assert.equal(estimate({...o, history: {...reviewed, extrasCents: 3456}}, rates).direct, 25791);
  assert.equal(estimate({...o, history: {...reviewed, hold: true}}, rates).work, null);
  assert.equal(estimate({...o, lines:[item("smart",20)]},rates).film,null);
  const justRemoval=estimate({...project(item("removal",100)),history:reviewed},rates);
  assert.deepEqual([justRemoval.film,justRemoval.work,justRemoval.direct],[0,12345,null]);
  assert.equal(estimate({...project({...item("s12",50),roll:6000}),history:reviewed},rates).work,null);
});
