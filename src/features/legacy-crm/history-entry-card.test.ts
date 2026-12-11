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
    filmBrandOptions: () => [], filmBrandActive: () => "__all", filmBrandFilter: (films: any[]) => films,
    quickEntryEconomics: () => ({ revenue: 0, margin: 0, marginPct: 0, flags: [], pss: { film: 0, installers: 0, manager: 0, measurer: 0, total: 0 } }),
    projectQuickLineFilms: () => [{ id: "sp70" }], getCatalogItem: (id: string) => ({ id, brand: "Rolan PRO", model: "SP 70" }), catalogLabel: (f: any) => f.model,
    serviceOfferingsFor: () => [], serviceOfferingDirection: () => "", serviceOffering: () => null, serviceOfferingUnitShort: () => "sq ft", projectLineUsesFilm: () => true,
    filmDirections: () => [], projectEstimateExpenseLabel: (t: string) => t, projectWizDirectionNoticeHtml: () => "<div data-wiz-direction-notice></div>",
    projectEstimateMarkChanged: () => {}, save: () => saved.push("save"), render: () => {}, preservePositionForNextRender: () => {},
    projectSetLinePrice: (_id: string, _key: string, _v: any, opts: any) => { saved.push(`price:${opts.history}`); return true; },
    projectSetTotal: (_id: string, _v: any, opts: any) => { saved.push(`total:${opts.force}`); return true; },
    refreshQuickProjectEntry: () => {},
    projectServiceGroups: (o: any) => [{ id: "offering:mag", lines: [], windows: [] }, ...(o.extraServices || []).filter((l: any) => l.quickProjectLine).map((l: any) => ({ id: `line:${l.id}`, lines: [l], windows: [] }))],
    projectServiceAssignment: (o: any, group: any) => (o.serviceSchedules || []).find((p: any) => p.id === group.id) || { id: group.id, installerIds: o.installerIds || [], installationAt: "2026-11-14T09:00:00" },
    calcFilmPlan: () => ({}), filmPlanUsageByCatalog: () => ({ sp70: { consumedSqft: 562 } }),
    quickFilmAllowanceFactor: () => 1.25,
  });
  vm.runInContext(block, ctx);
  return { ctx, saved };
}
const order = (): any => ({ id: "o900", number: "Zakaz #900", status: "completed", _importSource: "wiz", _imported: true, installerIds: ["i1"], extraServices: [], extraExpenses: [], paid: 5000 });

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
  for (const part of ["Magnetron", "Солнцезащитная", "493.56", "по размерам", "historySetWindowsFilm", "historySetPrice", "+ Услуга", "Монтажники этой услуги", "historyToggleServiceInstaller", "historySetServiceDate", "Ринат", "Объект и сроки", "Начало проекта", "Конец проекта", "historySetAddress", "Плёнка уйдёт: <b>562 sq ft</b> — по раскрою", "Расходы проекта", "Оплачено клиентом", "historySetTotal"]) assert.ok(card.includes(part), part);
  assert.doesNotMatch(card, /Замер назначен|Сформировать КП|Подготовка производства/);
});

test("edits on a closed project go through: price with history flag, total forced, crew on the project", () => {
  const o = order();
  const { ctx, saved } = sandbox(o);
  ctx.historySetPrice("o900", "offering:mag", 6000);
  ctx.historySetTotal("o900", 11000);
  ctx.historyToggleServiceInstaller("o900", "offering:mag", "", "i2", true);
  ctx.historySetServiceDate("o900", "offering:mag", "", "2026-11-16");
  assert.deepEqual(saved.slice(0, 2), ["price:true", "total:true"]);
  const plan = o.serviceSchedules.find((p: any) => p.id === "offering:mag");
  assert.deepEqual([...plan.installerIds], ["i1", "i2"], "each service keeps its own crew");
  assert.equal(plan.installationAt, "2026-11-16T09:00:00", "and its own date");
  assert.deepEqual([...o.installerIds], ["i1", "i2"]);
  const { ctx: installer } = sandbox(order(), "installer");
  assert.equal(installer.historyCardEditable(order()), false);
});

test("the project page opens the entry card for history projects and editing them does not reopen the funnel", () => {
  assert.match(html, /\(projectIsHistory\(o\) \|\| plainEditOpen\) && historyCardEditable\(o\) && !state\.historyFullCard\?\.\[o\.id\]/);
  assert.match(html, /function invalidateProjectEstimate\(o, reason = ''\) \{\n  if \(!o\) return;\n[^\n]*\n[^\n]*\n  if \(typeof projectIsHistory === 'function' && projectIsHistory\(o\)\) return;/);
  assert.match(stages, /function projectSetLinePrice\(oid, key, value, opts = \{\}\)/);
  assert.doesNotMatch(block, /^(const|let) /m);
});

test("a service with no sizes shows its film with the 25% margin: 300 → 375", () => {
  const o: any = order();
  o.extraServices = [{ id: "q1", quickProjectLine: true, label: "Frost Film", serviceType: "privacy_film", catalogId: "frost", qty: 300, price: 1800, unit: "sqft" }];
  const { ctx } = sandbox(o);
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes("Плёнка уйдёт: <b>375 sq ft</b> — 300 + 25% запас"));
  assert.ok(card.includes("без размеров") && card.includes("+ Добавить размеры (тогда точно)"));
});

test("no-size film everywhere uses the one margin from the settings", () => {
  assert.match(html, /function quickFilmAllowanceFactor\(\) \{[^}]*quickFilmAllowancePct[^}]*25\) \/ 100;/);
  assert.doesNotMatch(html, /\(Number\(catalog\?\.wastePct\) \|\| 0\)/, "quick lines no longer read the removed film-card waste");
  assert.match(html, /Запас плёнки без размеров, %/);
});
