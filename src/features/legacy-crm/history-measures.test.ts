import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const block = stages.slice(stages.indexOf("function projectIsHistory(o) {"), stages.indexOf("// ---------- ИМПОРТ TINTWIZ"));
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

// Owner, 2026-12-18 (call): «В модуле выполненные заказы надо вводить в рамках одного окна все. Никакую воронку.
// Единственное, обязательно добавлять замеры. Кнопка должна быть „Добавить замеры“. Если замеров нету, то мы
// пишем просто квадратуру, как из CRM». And: «куча заказов, а ни одного реализованного заказа нету. Я не вижу статистику».
function sandbox(orders: any[], role = "owner") {
  const saved: string[] = [];
  const users = [{ id: "u_o1", role: "owner", name: "Zufar" }, { id: "i1", role: "installer", name: "Ринат" }, { id: "m1", role: "manager", name: "Миша" }];
  let n = 0;
  const ctx: any = vm.createContext({
    CLOSED_PROJECT_STATUSES: ["installation_done", "act_signed", "payment_received", "completed", "review_received"],
    db: { users, orders, settings: {} }, state: { currentUserId: "u_o1" }, Date, Map, Set, Math, Number, String, queueMicrotask,
    document: { querySelector: () => null },
    currentUser: () => users.find(u => u.role === role), getUser: (id: string) => users.find(u => u.id === id),
    getOrder: (id: string) => orders.find(o => o.id === id), getClient: () => ({ name: "Nathan" }), orderAddress: () => "",
    usersByRole: (r: string) => users.filter(u => u.role === r), uid: () => `u${++n}`,
    orderUserCanSeeMoney: () => true, fmtMoney: (v: number) => `$${Math.round(v)}`, fmtMoneyCents: (v: number) => `$${v.toFixed(2)}`, fmtDate: (v: string) => String(v).slice(0, 10),
    orderRevenue: (o: any) => (o.extraServices || []).reduce((s: number, l: any) => s + (Number(l.price) || 0), 0),
    academyEsc: (v: any) => String(v ?? ""), jsQuote: (v: any) => String(v),
    projectHistoricalEntryLines: (o: any) => (o.extraServices || []).filter((l: any) => l.quickProjectLine),
    projectLines: () => [], orderMeasureScope: () => "solar_film", projectOwnerFinanceHtml: () => "",
    primaryServiceInfo: (t: string) => ({ solar_film: { title: "Солнцезащитная плёнка" }, privacy_film: { title: "Декоративная плёнка" } } as any)[t] || null,
    projectQuickLineFilms: () => [], getCatalogItem: () => null, catalogLabel: (f: any) => f?.model,
    serviceOfferingsFor: () => [], serviceOfferingDirection: () => "", serviceOffering: () => null, serviceOfferingUnitShort: () => "sq ft",
    projectLineUsesFilm: (l: any) => l.serviceType !== "smart_film",
    filmDirections: () => [], projectEstimateExpenseLabel: (t: string) => t,
    projectEstimateMarkChanged: () => {}, save: () => saved.push("save"), render: () => {}, preservePositionForNextRender: () => {}, refreshQuickProjectEntry: () => {},
    projectServiceGroups: (o: any) => (o.extraServices || []).filter((l: any) => l.quickProjectLine).map((l: any) => ({ id: `line:${l.id}`, lines: [l], windows: [] })),
    projectServiceAssignment: (_o: any, group: any) => ({ id: group.id, installerIds: [], installationAt: "" }),
    calcFilmPlan: () => ({}), filmPlanUsageByCatalog: () => ({}), quickFilmAllowanceFactor: () => 1.25,
    projectPlural: (c: number, one: string, few: string, many: string) => (c === 1 ? one : c >= 2 && c <= 4 ? few : many),
    projectQuickCompletionIssues: () => [], projectQuickDateRange: () => ({ startDate: "", endDate: "" }),
    // Stand-in for the CRM's own quick-line update: sq ft follows the sizes, price follows sq ft.
    projectEstimateUpdateQuickLine: (oid: string, lineId: string, field: string, value: any) => {
      const line = orders.find(o => o.id === oid).extraServices.find((l: any) => l.id === lineId);
      if (field === "qty" && Array.isArray(line.measures) && line.measures.length) return;
      if (field === "measuredQty") field = "qty";
      line[field] = Number(value); line.price = line.qty * (line.unitPrice || 0); saved.push(`qty:${line.qty}`);
    },
    projectEstimateAddQuickLine: (oid: string) => { orders.find(o => o.id === oid).extraServices.push({ id: `new${++n}`, quickProjectLine: true, serviceType: "", qty: 0, unit: "sqft", unitPrice: 0, price: 0 }); },
  });
  vm.runInContext(html.slice(html.indexOf("const OLD_ORDERS_PAID_BEFORE"), html.indexOf("/** What the client owes now")), ctx);
  vm.runInContext(block, ctx);
  return { ctx, saved };
}
const draft = (): any => ({
  id: "o1", number: "R-1", status: "new", quickEntry: true, quickEntryDraft: true, paid: 0, extraExpenses: [],
  extraServices: [{ id: "q1", quickProjectLine: true, label: "SP 70", serviceType: "solar_film", catalogId: "sp70", qty: 0, unit: "sqft", unitPrice: 12, price: 0 }],
});

test("the entry card has a clear «Добавить замеры» button next to «+ Услуга», no funnel", () => {
  const o = draft();
  const { ctx } = sandbox([o]);
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes(`onclick="historyAddMeasuredService('o1')">📐 Добавить замеры`));
  assert.ok(card.includes("+ Услуга"));
  assert.ok(card.includes("Замеров нет — «+ Услуга» и впишите общую квадратуру"));
  assert.ok(card.includes(`onclick="historyAddMeasure('o1','q1')">📐 Добавить замеры`), "every film service offers its own sizes");
  assert.ok(card.includes("Квадратура (замеров нет)"), "without sizes the sq ft is typed, as in the CRM");
  assert.doesNotMatch(card, /openManagerMeasureModal/, "the funnel's window refuses drafts and is not used here");
});

test("sizes typed in the card give the service its sq ft, and the film leaves exactly as measured", () => {
  const o = draft();
  const { ctx } = sandbox([o]);
  ctx.historyAddMeasure("o1", "q1");
  const m = o.extraServices[0].measures[0];
  ctx.historySetMeasure("o1", "q1", m.id, "w", "48");
  ctx.historySetMeasure("o1", "q1", m.id, "h", "72");
  ctx.historySetMeasure("o1", "q1", m.id, "count", "3");
  assert.equal(o.extraServices[0].qty, 72, "48 × 72 in = 24 sq ft × 3 windows");
  assert.equal(o.extraServices[0].price, 864, "the price follows the sq ft");
  ctx.historyAddMeasure("o1", "q1");
  const second = o.extraServices[0].measures[1];
  ctx.historySetMeasure("o1", "q1", second.id, "w", "36");
  ctx.historySetMeasure("o1", "q1", second.id, "h", "36");
  assert.equal(o.extraServices[0].qty, 81);
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes("Метраж по замерам, sq ft<input disabled value=\"81.00\""), "the typed sq ft gives way to the sizes");
  assert.ok(card.includes("Замеры</b><span>4 окна · 81.00 sq ft"));
  assert.ok(card.includes("Плёнка уйдёт: <b>81 sq ft</b> — по замерам: 4 окна"), "no 25% margin when measured");
  ctx.projectEstimateUpdateQuickLine("o1", "q1", "qty", 500);
  assert.equal(o.extraServices[0].qty, 81, "a typed sq ft cannot override the sizes");
  ctx.historyRemoveMeasure("o1", "q1", second.id);
  ctx.historyRemoveMeasure("o1", "q1", m.id);
  assert.equal(o.extraServices[0].measures, undefined, "with no sizes left the service is typed again");
  assert.ok(ctx.renderHistoryEntryCard(o).includes("Квадратура (замеров нет)"));
});

test("the top «Добавить замеры» fills an empty film service or adds a new one", () => {
  const o = draft();
  const { ctx } = sandbox([o]);
  ctx.historyAddMeasuredService("o1");
  assert.equal(o.extraServices.length, 1);
  assert.equal(o.extraServices[0].measures.length, 1, "the empty service gets the first window");
  o.extraServices[0].qty = 10;
  ctx.historyAddMeasuredService("o1");
  assert.equal(o.extraServices.length, 2, "a service with sizes is left alone: a new one is added");
  assert.equal(o.extraServices[1].measures.length, 1);
  const { ctx: installer } = sandbox([draft()], "installer");
  installer.historyAddMeasure("o1", "q1");
  assert.equal(installer.db.orders[0].extraServices[0].measures, undefined, "only those who can edit the card");
});

test("closing needs sizes or sq ft for each film service, and complete sizes", () => {
  const issues = fn(html, "projectQuickCompletionIssues");
  assert.match(issues, /в замерах не указаны ширина или высота окна/);
  assert.match(issues, /у услуги нет ни замеров, ни квадратуры/);
  assert.match(html, /function quickLineFilmFactor\(line\) \{[\s\S]*?measured \? 1 : quickFilmAllowanceFactor\(\);/);
  assert.match(html, /\(Number\(line\.qty\) \|\| 0\) \* quickLineFilmFactor\(line\);\n    demand\[line\.catalogId\]/, "the warehouse check takes the measured sq ft");
  assert.match(fn(html, "orderQuickLineMaterialCost"), /quickLineFilmFactor\(line\)/, "and so does the film cost");
  const update = fn(html, "projectEstimateUpdateQuickLine");
  assert.match(update, /if \(field === 'qty' && Array\.isArray\(line\.measures\) && line\.measures\.length\) return;\n[\s\S]*?\n  if \(field === 'measuredQty'\) field = 'qty';/, "typed sq ft cannot override sizes");
  // Owner, 2026-12-18: on a funnel project film sq ft is never typed — it comes only from measured windows.
  assert.match(update, /if \(field === 'qty' && typeof projectFootageNeedsMeasurements === 'function' && projectFootageNeedsMeasurements\(o\) && projectLineUsesFilm\(line\)\) \{/);
  assert.match(fn(stages, "historyApplyMeasures"), /projectEstimateUpdateQuickLine\(oid, line\.id, 'measuredQty', historyMeasuresSqft\(list\)\)/);
});

test("completed projects count in the section's statistics at once: revenue, paid, sq ft and by direction", () => {
  const done = (id: string, status: string, at: string, lines: any[], paid: number, extra: any = {}) => ({ id, number: id, status, installationDoneAt: at, paid, extraServices: lines, ...extra });
  const orders = [
    done("a", "completed", "2026-12-05T12:00:00Z", [{ id: "l1", quickProjectLine: true, serviceType: "solar_film", qty: 300, unit: "sqft", price: 3000 }], 3000, { quickEntry: true, quickProjectImportedCompleted: true }),
    done("b", "act_signed", "2026-12-10T12:00:00Z", [{ id: "l2", quickProjectLine: true, serviceType: "privacy_film", qty: 100, unit: "sqft", price: 1500 }, { id: "l3", quickProjectLine: true, serviceType: "solar_film", qty: 50, unit: "sqft", price: 500 }], 1000),
    done("c", "completed", "2026-11-20T12:00:00Z", [{ id: "l4", quickProjectLine: true, serviceType: "solar_film", qty: 200, unit: "sqft", price: 2000 }], 2000),
    { id: "d", number: "d", status: "new", quickEntry: true, quickEntryDraft: true, extraServices: [{ id: "l5", quickProjectLine: true, serviceType: "solar_film", qty: 80, unit: "sqft", price: 900 }] },
    done("e", "measurement_done", "2026-12-11T12:00:00Z", [{ id: "l6", quickProjectLine: true, serviceType: "solar_film", qty: 999, unit: "sqft", price: 9999 }], 0),
  ];
  const { ctx } = sandbox(orders);
  ctx.quickEntryMonthRange = () => ({ start: new Date(2026, 11, 1), end: new Date(2026, 11, 31, 23, 59, 59) });
  ctx.quickEntryMonthLabel = () => "Декабрь 2026";
  const stats = ctx.historyStats(ctx.historyStatsOrders(new Date(2026, 11, 1), new Date(2026, 11, 31, 23, 59, 59)));
  assert.equal(stats.projects, 2, "only completed, not drafts or live projects");
  assert.equal(stats.revenue, 5000);
  assert.equal(stats.paid, 4000);
  assert.equal(stats.debt, 1000);
  assert.equal(stats.sqft, 450);
  const solar = stats.services.find((s: any) => s.key === "solar_film");
  assert.deepEqual({ ...solar }, { key: "solar_film", projects: 2, revenue: 3500, sqft: 350 });
  const html2 = ctx.historyStatsHtml("2026-12", [orders[3]]);
  assert.ok(html2.includes("Статистика выполненных · Декабрь 2026"));
  assert.ok(html2.includes("за 2026 год: 3 проекта · $7000 · 650 sq ft"), "the year adds November");
  assert.ok(html2.includes("Солнцезащитная плёнка") && html2.includes("Декоративная плёнка"));
  assert.ok(html2.includes("В черновиках 1 проект на $900 — в статистику попадут после «Добавить проект»"));
  assert.match(fn(stages, "renderQuickEntry"), /historyStatsHtml\(s\.month, allDrafts\)/, "the section shows it above the lists");
});

test("statistics count a superseded quick estimate once: the measured windows replace it", () => {
  // An ordinary project switched from a quick estimate to detailed measurements keeps the old quick line,
  // which revenue already leaves out; the directions and sq ft must leave it out too.
  const o: any = { id: "p", number: "p", status: "completed", installationDoneAt: "2026-12-05T12:00:00Z", paid: 800,
    extraServices: [{ id: "old", quickProjectLine: true, serviceType: "solar_film", qty: 100, unit: "sqft", price: 1000 }] };
  const { ctx } = sandbox([o]);
  ctx.projectQuickLineIsActive = (_o: any, line: any) => line?.id !== "old";
  ctx.projectLines = () => [{ kind: "windows", key: "solar", name: "Окна", qty: 80, price: 800, direction: "solar_film", windows: [{ measureScope: "solar_film" }], sources: [] }];
  const stats = ctx.historyStats([o]);
  const solar = stats.services.find((s: any) => s.key === "solar_film");
  assert.deepEqual({ ...solar }, { key: "solar_film", projects: 1, revenue: 800, sqft: 80 });
  assert.equal(stats.sqft, 80);
});

test("sizes stay editable when a measured service is switched to one without film", () => {
  // Otherwise the quantity stays locked to the sizes, the sizes are hidden, and a blank size blocks closing.
  assert.match(stages, /\$\{row\.usesFilm \|\| row\.measures\.length \? historyMeasuresHtml\(o, row, editable\) : ''\}/);
});


test("quick history service badge follows actual complete dimensions, not the storage mode", () => {
  const o = draft();
  const { ctx } = sandbox([o]);
  assert.match(ctx.renderHistoryEntryCard(o), /hist-pill man">без размеров/);
  ctx.historyAddMeasure("o1", "q1");
  const m = o.extraServices[0].measures[0];
  ctx.historySetMeasure("o1", "q1", m.id, "w", "40");
  assert.match(ctx.renderHistoryEntryCard(o), /hist-pill man">уточните размеры/);
  ctx.historySetMeasure("o1", "q1", m.id, "h", "110");
  ctx.historySetMeasure("o1", "q1", m.id, "count", "2");
  assert.match(ctx.renderHistoryEntryCard(o), /hist-pill ok">по размерам · 2 окна/);
  assert.equal(o.extraServices[0].qty, 61.11);
  const measuredCard = ctx.renderHistoryEntryCard(o);
  assert.match(measuredCard, /data-hist-measured-summary><span>Площадь по размерам<\/span><strong>61.11 sqft/);
  assert.doesNotMatch(measuredCard, /hist-pill man">без размеров/);
  ctx.historyRemoveMeasure("o1", "q1", m.id);
  assert.match(ctx.renderHistoryEntryCard(o), /hist-pill man">без размеров/);
});

test("history editor opens existing claim dialog only for an authorized editor", () => {
  const o = draft();
  const { ctx } = sandbox([o]);
  ctx.claimCanManage = () => true;
  assert.match(ctx.renderHistoryEntryCard(o), /data-hist-add-claim onclick="claimOpenCreate\('o1',true\)">\+ Рекламация/);
  const field = sandbox([o], "installer").ctx;
  field.claimCanManage = () => false;
  assert.doesNotMatch(field.renderHistoryEntryCard(o), /data-hist-add-claim/);
});

test('recorded payments show the actual ledger and cannot be overwritten by the historic aggregate field', () => {
  const o = draft();
  Object.assign(o,{status:'completed',quickEntryDraft:false,quickProjectImportedCompleted:true,paid:700,payments:[{amount:700,date:'2026-11-06',method:''},{amount:700,date:'2026-12-31',method:'zelle'}]});
  const {ctx} = sandbox([o]);
  const alerts:string[]=[]; ctx.alert=(s:string)=>alerts.push(s);
  const card=ctx.renderHistoryEntryCard(o);
  assert.match(card,/Оплачено клиентом, \$<input disabled[^>]*value="1400"/);
  assert.match(card,/data-hist-payments-ledger/); assert.match(card,/2026-11-06/); assert.match(card,/2026-12-31/);
  assert.match(card,/требуется сверка/);
  ctx.historySetField('o1','paid',700);
  assert.equal(alerts.length,1); assert.equal(o.paid,700); assert.equal(o.payments.length,2);
});


test('only the owner can request removal of an unlinked manual duplicate of legacy payment', () => {
  const o=draft(); Object.assign(o,{status:'completed',quickEntryDraft:false,quickProjectImportedCompleted:true,paid:700,payments:[{id:'old',amount:700,date:'2026-11-06',legacyPaid:true},{id:'new',amount:700,date:'2026-12-31',method:'zelle'}]});
  const {ctx}=sandbox([o]); const requests:unknown[][]=[]; ctx.deleteOrderPayment=(...args:unknown[])=>requests.push(args);
  assert.equal(ctx.historyManualPaymentDuplicate(o,o.payments[0]),false);
  assert.equal(ctx.historyManualPaymentDuplicate(o,o.payments[1]),true);
  assert.match(ctx.renderHistoryEntryCard(o),/data-hist-payment-duplicate/);
  ctx.historyRemoveManualPaymentDuplicate('o1','new'); assert.equal(requests.length,1); assert.equal(requests[0][1],'new');
  assert.equal(o.payments.length,2,'preview and routing do not themselves remove records');
  o.payments[1].bankTransactionId='linked'; assert.equal(ctx.historyManualPaymentDuplicate(o,o.payments[1]),false);
  delete o.payments[1].bankTransactionId; const manager=sandbox([o],'manager').ctx; assert.equal(manager.historyManualPaymentDuplicate(o,o.payments[1]),false);
});
