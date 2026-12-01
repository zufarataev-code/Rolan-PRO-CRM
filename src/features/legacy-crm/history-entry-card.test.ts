import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const block = stages.slice(stages.indexOf("function projectIsHistory(o) {"), stages.indexOf("// ---------- ИМПОРТ TINTWIZ"));

/** Owner, 2026-11-30: one entry card for finished / imported / after-the-fact projects, no funnel. */
function sandbox(order: any, role = "owner") {
  const saved: string[] = [];
  const users = [{ id: "u_o1", role: "owner", name: "Zufar" }, { id: "i1", role: "installer", name: "Ринат" }, { id: "i2", role: "installer", name: "Нурик" }, { id: "m1", role: "manager", name: "Миша" }];
  const ctx: any = vm.createContext({
    CLOSED_PROJECT_STATUSES: ["installation_done", "act_signed", "payment_received", "completed", "review_received"],
    db: { users, orders: [order], settings: {} }, state: { currentUserId: "u_o1" },
    document: { querySelector: () => null },
    currentUser: () => users.find(u => u.role === role),
    getUser: (id: string) => users.find(u => u.id === id),
    getOrder: () => order, getClient: () => ({ name: "Nathan Wannich" }), orderAddress: () => "9321 Cherokee Lane",
    usersByRole: (r: string) => users.filter(u => u.role === r),
    orderUserCanSeeMoney: () => true, orderRevenue: () => 10448.51, fmtMoney: (n: number) => `$${n}`,
    academyEsc: (v: any) => String(v ?? ""), jsQuote: (v: any) => String(v),
    projectHistoricalEntryLines: (o: any) => (o.extraServices || []).filter((l: any) => l.quickProjectLine),
    projectLines: () => [{ kind: "windows", key: "offering:mag", name: "Magnetron", windows: [{ id: "w", measureScope: "solar_film", catalogId: "sp70" }], qty: 493.56, price: 5574, offeringId: "mag" }],
    orderMeasureScope: () => "solar_film", primaryServiceInfo: () => ({ icon: "☀️", title: "Солнцезащитная плёнка" }),
    projectQuickLineFilms: () => [{ id: "sp70" }], getCatalogItem: (id: string) => ({ id, brand: "Rolan PRO", model: "SP 70" }), catalogLabel: (f: any) => f.model,
    serviceOfferingsFor: () => [], serviceOfferingDirection: () => "", serviceOffering: () => null, serviceOfferingUnitShort: () => "sq ft", projectLineUsesFilm: () => true,
    filmDirections: () => [], projectEstimateExpenseLabel: (t: string) => t, projectWizDirectionNoticeHtml: () => "<div data-wiz-direction-notice></div>",
    projectEstimateMarkChanged: () => {}, save: () => saved.push("save"), render: () => {}, preservePositionForNextRender: () => {},
    projectSetLinePrice: (_id: string, _key: string, _v: any, opts: any) => { saved.push(`price:${opts.history}`); return true; },
    projectSetTotal: (_id: string, _v: any, opts: any) => { saved.push(`total:${opts.force}`); return true; },
    refreshQuickProjectEntry: () => {},
  });
  vm.runInContext(block, ctx);
  return { ctx, saved };
}
const order = () => ({ id: "o900", number: "Zakaz #900", status: "completed", _importSource: "wiz", _imported: true, installerIds: ["i1"], extraServices: [], extraExpenses: [], paid: 5000 });

test("finished, imported and after-the-fact projects are history; a live one is not", () => {
  const { ctx } = sandbox(order());
  assert.equal(ctx.projectIsHistory({ status: "completed" }), true);
  assert.equal(ctx.projectIsHistory({ status: "new", quickEntry: true }), true);
  assert.equal(ctx.projectIsHistory({ status: "new", _imported: true }), true);
  assert.equal(ctx.projectIsHistory({ status: "measurement_done" }), false);
});

test("the card shows direction, film, sq ft from sizes, price, crew, expenses and payment — no stages", () => {
  const { ctx } = sandbox(order());
  const card = ctx.renderHistoryEntryCard(order());
  for (const part of ["Magnetron", "Солнцезащитная", "493.56", "по размерам", "historySetWindowsFilm", "historySetPrice", "+ Услуга без размеров", "Ринат", "Расходы проекта", "Оплачено клиентом", "historySetTotal"]) assert.ok(card.includes(part), part);
  assert.doesNotMatch(card, /Замер назначен|Сформировать КП|Подготовка производства/);
});

test("edits on a closed project go through: price with history flag, total forced, crew on the project", () => {
  const o = order();
  const { ctx, saved } = sandbox(o);
  ctx.historySetPrice("o900", "offering:mag", 6000);
  ctx.historySetTotal("o900", 11000);
  ctx.historyToggleInstaller("o900", "i2", true);
  assert.deepEqual(saved.slice(0, 2), ["price:true", "total:true"]);
  assert.deepEqual([...o.installerIds], ["i1", "i2"]);
  const { ctx: installer } = sandbox(order(), "installer");
  assert.equal(installer.historyCardEditable(order()), false);
});

test("the project page opens the entry card for history projects and editing them does not reopen the funnel", () => {
  assert.match(html, /projectIsHistory\(o\) && historyCardEditable\(o\) && !state\.historyFullCard\?\.\[o\.id\]/);
  assert.match(html, /function invalidateProjectEstimate\(o, reason = ''\) \{\n  if \(!o\) return;\n[^\n]*\n[^\n]*\n  if \(typeof projectIsHistory === 'function' && projectIsHistory\(o\)\) return;/);
  assert.match(stages, /function projectSetLinePrice\(oid, key, value, opts = \{\}\)/);
  assert.doesNotMatch(block, /^(const|let) /m);
});
