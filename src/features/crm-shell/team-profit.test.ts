import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { composeEngineSource, runCrmEngine } from "./engine";
import { teamProfitForViewer } from "./team-profit-view";

// Owner, 2026-12-28 (call): «менеджеры должны видеть прибыльную часть… система сама должна высчитывать
// стоимость плёнки и стоимость монтажа». The profit is counted on the server over the whole workspace.
const source = composeEngineSource();
const script = new vm.Script(source);
const demo = runCrmEngine<Record<string, any>>(null, { legacyUserIds: [], role: "owner" }, { model: "overview" },
  new vm.Script(`${source}\ncrmShellRun = function () { seedDemo(); migrateSchema(); return JSON.stringify(db); };`));
const owner = { legacyUserIds: ["u_o1"], role: "owner" as const };
const manager = { legacyUserIds: ["u_m1"], role: "manager" as const };
const ask = (payload: unknown, viewer: typeof owner | typeof manager, projectId = "o1") =>
  runCrmEngine<Record<string, any>>(payload, viewer, { model: "teamProfit", projectId }, script);

test("the project's manager sees the same cost and gross profit the owner's CRM counts, and only the totals", () => {
  const own = ask(demo, owner);
  const his = ask(demo, manager);
  assert.deepEqual(his, own);
  assert.ok(his.price > 0 && his.cost > 0, "film and crew are counted");
  assert.equal(Math.round((his.price - his.cost) * 100), Math.round(his.profit * 100));
  assert.deepEqual(Object.keys(his).sort(), ["cost", "crew", "pct", "price", "profit", "projectId", "smart", "smartFilm", "smartParts"]);
  assert.ok(!/installer|rate|payroll|material/i.test(JSON.stringify(his)));
});

test("a manager gets no numbers of a project that is not his", () => {
  assert.equal(ask(demo, { legacyUserIds: ["u_m2"], role: "manager" }).error, "forbidden");
  assert.equal(ask(demo, manager, "nope").error, "not_found");
});

test("smart film the owner has not bought yet counts at the catalog's purchase price, so the profit is not too high", () => {
  const before = ask(demo, manager);
  const payload = structuredClone(demo);
  const film = payload.settings.catalog.find((item: any) => (payload.orders[0].measurements.rooms[0].windows || []).some((win: any) => win.catalogId === item.id))
    ?? payload.settings.catalog[0];
  Object.assign(film, { category: "smart", costPerSqft: 10, wastePct: 8 });
  for (const room of payload.orders[0].measurements.rooms) for (const win of room.windows || []) win.catalogId = film.id;
  const estimate = ask(payload, manager);
  assert.equal(estimate.smart, true);
  assert.equal(estimate.smartFilm, "estimate");
  assert.ok(estimate.profit < before.profit, "the film is a cost before the purchase is in");
  // Once the owner enters his purchase, that sum replaces the estimate.
  payload.orders[0].smartFilmPurchase = { amount: 123.45 };
  const bought = ask(payload, manager);
  assert.equal(bought.smartFilm, "purchase");
  // A film with no known purchase price is said so, not counted as free in silence.
  delete payload.orders[0].smartFilmPurchase;
  film.costPerSqft = 0;
  assert.equal(ask(payload, manager).smartFilm, "unpriced");
});

test("an installer paid by the hour still counts on the project, at the services' crew rates, the same for the manager", () => {
  const base = ask(demo, manager);
  assert.equal(base.crew, "project");
  const payload = structuredClone(demo);
  for (const id of payload.orders[0].installerIds) payload.users.find((user: any) => user.id === id).payConfig = { type: "hourly", hourlyRate: 25 };
  const hourly = ask(payload, manager);
  assert.equal(hourly.crew, "reference");
  assert.deepEqual(hourly, ask(payload, owner));
  // The crew is not free: the cost stays near the per-sq-ft crew's, far above film and materials alone.
  assert.ok(hourly.cost > base.cost * 0.8, `${hourly.cost} vs ${base.cost}`);
  assert.doesNotMatch(JSON.stringify(hourly), /hourly|Rate/, "the rate does not leave the server");
});

test("the server sends the totals only, whatever else the CRM script returns", () => {
  const out = teamProfitForViewer({ projectId: "o1", price: 1000.004, cost: 400, profit: 600, pct: 60.04, smart: true, smartFilm: "estimate", smartParts: ["power", "<b>"], installerPay: 300 });
  assert.deepEqual(out, { projectId: "o1", price: 1000, cost: 400, profit: 600, pct: 60, smart: true, smartFilm: "estimate", smartParts: ["power"], crew: "project" });
});

test("the КП costs card asks the server for a manager and keeps the owner's own economics for him", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  assert.match(stages, /\/api\/v1\/crm-ui\/team-profit\?projectId=/);
  assert.match(stages, /\$\{ownerView \? economics : proposalTeamProfitHtml\(o\)\}/);
  assert.match(stages, /\$\{economics \|\| proposalTeamProfitHtml\(o\)\}/);
  const route = readFileSync("src/features/crm-shell/team-profit.ts", "utf8");
  assert.match(route, /ROLE_CODES\.OWNER, ROLE_CODES\.MANAGER/);
  assert.match(route, /teamProfitForViewer\(result\)/);
});
