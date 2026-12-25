import test from "node:test";
import assert from "node:assert/strict";
import { estimate, initial, type Film } from "./economics";
const item = (k: Film, area: number, n = 1) => ({ k, a: area * 100, n, models: [], src: "" });
function project(...lines: ReturnType<typeof item>[]) {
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
  for (const f of ["s14", "sx", "?", "removal"] as const)
    assert.equal(estimate(project(item(f, 70)), initial).direct, null);
  assert.equal(estimate(project(), initial).work, null);
});
