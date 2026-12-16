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

// Owner, 2026-12-16: «у каждой услуги есть свой расход: у блока питания — закупка, у плёнки — плёнка,
// а возможности ввести расходы нет… Мы должны учесть все затраты по каждой услуге».
const draftWithPowerSupply = (): any => ({
  id: "o900", number: "R-261216-465", status: "new", quickEntry: true, quickEntryDraft: true, managerId: "m1", installerIds: [], paid: 0,
  extraServices: [{ id: "q1", quickProjectLine: true, label: "Установка Блока Питания", serviceType: "smart_film", offeringId: "psu", qty: 1, price: 450, installerIds: ["i1"], startDate: "2026-12-14", endDate: "2026-12-14" }],
  extraExpenses: [{ id: "gas1", type: "gas", label: "Бензин", amount: 30, projectDirect: true }],
});
function draftSandbox(o: any, role = "owner") {
  const box = sandbox(o, role);
  let n = 0;
  Object.assign(box.ctx, {
    projectLineUsesFilm: () => false, uid: () => `e${++n}`, fmtDate: (v: string) => String(v).slice(0, 10),
    projectQuickCompletionIssues: () => [], quickEntryState: () => (box.ctx._qe ||= { openId: "o900", notice: "" }),
    projectQuickDateRange: () => ({ startDate: "2026-12-14", endDate: "2026-12-14" }), alert: (m: string) => box.saved.push(`alert:${m}`),
  });
  if (role === "manager") box.ctx.state.currentUserId = "m1";
  return box;
}

test("a service without film asks for its purchase instead of a dead «без плёнки», and the cost is tied to the service", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(!card.includes("без плёнки"), "no dead film field");
  assert.ok(card.includes("Закупка / материал, $") && card.includes(`data-hist-purchase="line:q1"`));
  assert.ok(card.includes("Расходы этой услуги") && card.includes("+ Расход услуги"));
  ctx.historySetServicePurchase("o900", "line:q1", "120");
  const purchase = o.extraExpenses.find((e: any) => e.servicePurchase);
  assert.equal(purchase.serviceId, "line:q1", "the server's key of that service");
  assert.equal(purchase.lineId, "q1");
  assert.equal(purchase.type, "material_purchase");
  assert.equal(purchase.amount, 120);
  assert.equal(purchase.projectDirect, true, "an ordinary direct cost: cost, margin and reports count it");
  ctx.historyAddServiceCost("o900", "line:q1", "electric");
  assert.equal(o.extraExpenses.filter((e: any) => e.serviceId === "line:q1").length, 2);
  ctx.historyAddServiceCost("o900", "line:nope", "electric");
  assert.equal(o.extraExpenses.length, 3, "a cost for a service the project does not have is refused");
  const again = ctx.renderHistoryEntryCard(o);
  assert.ok(again.includes("По услугам: <b>$120</b>"), "the project section shows the services' costs as one line");
  assert.ok(again.includes("Бензин"), "project-wide costs stay in «Расходы проекта»");
  ctx.historySetServicePurchase("o900", "line:q1", "0");
  assert.equal(o.extraExpenses.some((e: any) => e.servicePurchase), false, "0 removes the purchase");
});

test("removing a service takes its own costs with it", () => {
  const o = draftWithPowerSupply();
  o.extraServices.push({ id: "x1", label: "Демонтаж", qty: 1, price: 100 });
  o.extraExpenses.push({ id: "c1", type: "delivery", amount: 40, serviceId: "line:x1" });
  const { ctx } = draftSandbox(o);
  ctx.confirm = () => true;
  ctx.historyRemoveLine("o900", "other", "x1");
  assert.equal(o.extraExpenses.some((e: any) => e.serviceId === "line:x1"), false);
  assert.equal(o.extraExpenses.some((e: any) => e.id === "gas1"), true);
});

test("a draft keeps what was paid and the end date in its own fields, which the server does not roll back", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  ctx.historySetField("o900", "paid", "4500");
  ctx.historySetField("o900", "paidAt", "2026-12-15");
  ctx.historySetProjectDate("o900", "end", "2026-12-14");
  assert.equal(o.historyPaid, 4500);
  assert.equal(o.historyPaidDate, "2026-12-15");
  assert.equal(o.paid, 0, "paid becomes real only on «Добавить проект»");
  assert.equal(o.paidAt, undefined);
  assert.equal(o.installationDoneAt, undefined);
  assert.ok(o.projectEndedAt);
  assert.ok(ctx.renderHistoryEntryCard(o).includes('value="4500"'));
  ctx.historySetField("o900", "measurementDate", "2026-12-01");
  assert.equal(o.historicalMeasurementDate, "2026-12-01", "a measurer's date can now be entered");
});

// Owner, 2026-12-16: «я ввожу данные, а дальше что… после ввода нужна кнопка „добавить проект“, чтобы всё посчиталось».
test("the entry card ends with «Добавить проект» for the owner and the manager", () => {
  const o = draftWithPowerSupply();
  const owner = draftSandbox(o).ctx.renderHistoryEntryCard(o);
  assert.ok(owner.includes(`data-hist-add onclick="historyAddProject('o900')">✓ Добавить проект`));
  assert.ok(!owner.includes("data-hist-finish"), "one final button on a draft");
  const { ctx } = draftSandbox(o, "manager");
  const manager = ctx.renderHistoryEntryCard(o);
  assert.ok(manager.includes("✓ Добавить проект"));
  assert.ok(!manager.includes("Черновик · закроет владелец"));
  assert.match(manager, /historySetTotal[^>]*/);
  assert.ok(/Итог проекта, \$<input disabled/.test(manager), "the manual total is the owner's (the server refuses it)");
});

test("a manager's «Добавить проект» hands the filled draft to the owner", async () => {
  const o = draftWithPowerSupply();
  const { ctx, saved } = draftSandbox(o, "manager");
  await ctx.historyAddProject("o900");
  assert.ok(o.historySubmittedAt);
  assert.equal(o.historySubmittedBy, "m1");
  assert.equal(o.quickEntryDraft, true, "only the owner closes it");
  assert.ok(saved.includes("save"));
  assert.match(ctx._qe.notice, /передан владельцу/);
  ctx.projectQuickCompletionIssues = () => ["не указана цена клиенту"];
  const o2 = draftWithPowerSupply();
  ctx.getOrder = () => o2;
  await ctx.historyAddProject("o900");
  assert.equal(o2.historySubmittedAt, undefined, "an unfinished card says what is missing instead");
  assert.ok(saved.some(line => line.includes("не указана цена клиенту")));
});

test("an ordinary extra service (not quick) keeps its costs under line:<id>", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  assert.equal(ctx.historyServiceCostId({ type: "other", id: "q1" }), "line:q1");
  assert.equal(ctx.historyServiceCostId({ type: "quick", id: "q1" }), "line:q1");
  assert.equal(ctx.historyServiceCostId({ type: "other", id: "" }), "", "no id, no key");
  assert.equal(ctx.historyServiceCostId({ type: "windows", groupId: "offering:f1" }), "offering:f1");
  o.extraExpenses = [{ id: "x1", type: "electric", label: "Электрик", amount: 80, projectDirect: true, serviceId: "line:q1", lineId: "q1" }];
  const html = ctx.historyServiceCostsHtml(o, { type: "other", id: "q1", name: "Установка Блока Питания" }, false);
  assert.ok(html.includes("Расходы этой услуги") && html.includes("80"), "the saved cost shows and can be edited");
});
