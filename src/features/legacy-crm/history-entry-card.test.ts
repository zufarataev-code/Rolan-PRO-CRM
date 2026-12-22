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
    orderUserCanSeeMoney: () => true, orderRevenue: () => 10448.51, fmtMoney: (n: number) => `$${n}`, fmtMoneyCents: (n: number) => `$${n.toFixed(2)}`,
    projectTotalAdjustableLines: () => [{ price: 5574 }],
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
  for (const part of ["Magnetron", "Солнцезащитная", "493.56", "по размерам", "historySetWindowsFilm", "historySetPrice", "+ Услуга", "Кто делал", "как у проекта", "historySetServiceDate", "Ринат", "Объект и сроки", "Начало проекта", "Конец проекта", "historySetAddress", "Плёнка уйдёт: <b>562 sq ft</b> — по раскрою", "+ Добавить расход", "Оплачено клиентом", "historySetTotal"]) assert.ok(card.includes(part), part);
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
  assert.ok(card.includes("без размеров") && card.includes("📐 Добавить замеры") && card.includes("Квадратура (замеров нет)"));
  assert.ok(!card.includes("openManagerMeasureModal('o900')\">+ Добавить"), "the funnel's measurement window refuses a draft, so it is not offered");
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

// Owner, 2026-12-18: «расход должен быть в самом низу, кнопка „добавить расход", и уже далее из списка — как расход
// и комментарий к этому расходу». One list at the bottom; a cost can still belong to one service.
test("every cost is at the bottom: «+ Добавить расход», a type from the list, a comment and the service it belongs to", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  ctx.historyRefresh = () => {};
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(!card.includes("без плёнки"), "no dead film field");
  assert.ok(!card.includes("Расходы этой услуги") && !card.includes("data-hist-purchase"), "no cost block inside the service");
  const services = card.indexOf("Услуги</h4>"), payment = card.indexOf("Оплата</h4>"), costs = card.indexOf("data-hist-expenses");
  assert.ok(services < payment && payment < costs, "costs come last, after the payment");
  assert.ok(card.includes("data-hist-add-expense") && card.includes("+ Добавить расход"));
  assert.ok(card.slice(costs).includes("Бензин"), "the project's own cost is in the same list");
  ctx.historyAddExpense("o900");
  const added = o.extraExpenses[1];
  assert.equal(added.serviceId, "line:q1", "with one service the cost is that service's");
  assert.equal(added.lineId, "q1");
  assert.equal(added.type, "material_purchase");
  assert.equal(added.projectDirect, true, "an ordinary direct cost: cost, margin and reports count it");
  ctx.historyUpdateServiceCost("o900", added.id, "label", "блок питания 24V");
  ctx.historyUpdateServiceCost("o900", added.id, "amount", "120");
  assert.equal(added.label, "блок питания 24V");
  assert.equal(added.amount, 120);
  ctx.historyUpdateServiceCost("o900", added.id, "label", "");
  assert.equal(added.label, "Закупка материала", "an empty comment keeps the type's name for the reports");
  ctx.historySetExpenseType("o900", added.id, "electric");
  assert.equal(added.type, "electric");
  ctx.historySetExpenseService("o900", added.id, "");
  assert.equal(added.serviceId, undefined, "«Весь проект»");
  ctx.historySetExpenseService("o900", added.id, "line:nope");
  assert.equal(added.serviceId, undefined, "a service the project does not have is refused");
  ctx.historySetExpenseService("o900", added.id, "line:q1");
  assert.equal(added.serviceId, "line:q1");
  o.extraServices.push({ id: "q2", quickProjectLine: true, label: "Плёнка", serviceType: "solar_film", offeringId: "mag", qty: 100, price: 900, installerIds: [] });
  ctx.historyAddExpense("o900");
  assert.equal(o.extraExpenses[2].serviceId, undefined, "with several services a new cost starts on the whole project");
  const again = ctx.renderHistoryEntryCard(o);
  assert.ok(again.includes("К услуге") && again.includes("Весь проект"), "several services: the cost says which one");
});

test("«Оплата исполнителю» from the list turns the row into a payment and back", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  ctx.historyRefresh = () => {};
  ctx.historyAddExpense("o900");
  const row = o.extraExpenses[1];
  ctx.historyUpdateServiceCost("o900", row.id, "amount", "200");
  ctx.historyUpdateServiceCost("o900", row.id, "label", "электрик Саша");
  ctx.historySetExpenseType("o900", row.id, "labor");
  assert.equal(row.type, "labor");
  assert.equal(row.laborRate, 200);
  assert.equal(row.workLabel, "электрик Саша");
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes("historyUpdateLabor") && card.includes("Внештатный"), "who, for what, the rate");
  ctx.historySetExpenseType("o900", row.id, "subcontractor");
  assert.equal(row.type, "subcontractor");
  assert.equal(row.laborRate, undefined);
  assert.equal(row.label, "электрик Саша");
  assert.equal(row.amount, 200);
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
  const html = ctx.historyExpensesSectionHtml(o, ctx.historyRows(o), {}, 5);
  assert.ok(html.includes(`data-hist-expense="x1"`) && html.includes("80"), "the saved cost shows and can be edited");
});

// Owner, 2026-12-16 (approved screen): «имя, фамилия, электронная почта, номер телефона, адрес объекта —
// умный поиск, клиент B2B, B2C… откуда пришёл… у каждой услуги свой исполнитель и своя дата, либо на весь
// проект одних исполнителей… плёнка подтягивается со склада… те данные, которые менеджер не может внести,
// мне как владельцу приходят уведомления, и эти заказы встают в отдельную категорию — внести расходы».
test("the client block takes first and last name, email, phone, B2C/B2B, property type and source", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  const client: any = { id: "c1", name: "Новый клиент", accountType: "b2c", type: "residential", source: "direct" };
  ctx.getClient = () => client;
  ctx.clientDisplayName = (c: any) => c.accountType === "b2b" ? (c.companyName || [c.firstName, c.lastName].filter(Boolean).join(" ")) : [c.firstName, c.lastName].filter(Boolean).join(" ");
  ctx.normalizeAccountType = (v: string) => v === "b2b" ? "b2b" : "b2c";
  ctx.historyRefresh = () => {};
  const card = ctx.renderHistoryEntryCard(o);
  for (const part of ["'firstName'", "'lastName'", "'email'", "'phone'", "'accountType'", "historySetSiteType", "'source'", "B2C · частный", "B2B · компания", "Тип недвижимости", "Откуда пришёл", "facebook"]) assert.ok(card.includes(part), part);
  ctx.historySetClient("o900", "firstName", "Nathan");
  ctx.historySetClient("o900", "lastName", "Wannich");
  ctx.historySetClient("o900", "email", "n@example.com");
  ctx.historySetClient("o900", "source", "facebook");
  assert.equal(client.name, "Nathan Wannich", "the list and reports keep showing the full name");
  assert.equal(client.email, "n@example.com");
  assert.equal(client.source, "facebook");
  assert.equal(o.source, "facebook");
  ctx.historySetClient("o900", "accountType", "b2b");
  ctx.historySetClient("o900", "companyName", "Lawn Kings");
  assert.equal(client.accountType, "b2b");
  assert.equal(client.type, "commercial");
  assert.equal(client.name, "Lawn Kings");
  ctx.historySetSiteType("o900", "commercial");
  assert.equal(o.siteType, "COMMERCIAL");
  ctx.historySetSiteType("o900", "garage");
  assert.equal(o.siteType, "COMMERCIAL", "only the two known property types");
});

test("the address uses the CRM's smart search and saves a picked suggestion once, with its parts", async () => {
  const o = draftWithPowerSupply();
  const { ctx, saved } = draftSandbox(o);
  ctx.addressSuggestSearch = () => {};
  ctx.historyRefresh = () => {};
  ctx.historyComputeDistance = () => saved.push("distance");
  const values: Record<string, string> = { "hist-addr-full-o900": "9321 Cherokee Ln, Beverly Hills, CA 90210", "hist-addr-street-o900": "9321 Cherokee Ln", "hist-addr-city-o900": "Beverly Hills", "hist-addr-state-o900": "CA", "hist-addr-zip-o900": "90210" };
  ctx.document = { getElementById: (id: string) => (id in values ? { value: values[id] } : null), querySelector: () => null };
  ctx.setTimeout = (f: () => void) => { f(); return 1; };
  ctx.clearTimeout = () => {};
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes(`oninput="addressSuggestSearch(this)"`) && card.includes("addressQuickPick('hist-addr-o900')"), "the same search as the client card");
  assert.ok(card.includes(`data-full="hist-addr-full-o900"`) && card.includes(`onchange="historyAddressPartsChanged('o900')"`));
  ctx.historyAddressTyped("o900", { dataset: { suggestToken: "picked_1" }, value: "9321 Cherokee" });
  assert.equal(o.address, undefined, "a picked suggestion is not saved as the typed text");
  ctx.historyAddressPartsChanged("o900");
  assert.equal(o.address, "9321 Cherokee Ln, Beverly Hills, CA 90210");
  assert.equal(o.addressCity, "Beverly Hills");
  assert.equal(o.addressZip, "90210");
  assert.ok(saved.includes("distance"), "the distance from the office is counted again");
});

// Owner, 2026-12-18: «выбираем исполнителей — они должны автоматически ставиться на весь проект. А если …
// одну делал кто-то другой, я просто в этой услуге выбираю, кто именно делал. Это могут быть штатные или наёмные».
test("one tick puts an installer on every service; a service can have its own crew", () => {
  const o = draftWithPowerSupply();
  o.extraServices.push({ id: "q2", quickProjectLine: true, label: "Плёнка", serviceType: "solar_film", offeringId: "mag", qty: 100, price: 900, installerIds: [], startDate: "2026-12-15", endDate: "2026-12-15" });
  const { ctx } = draftSandbox(o);
  ctx.historyRefresh = () => {};
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes("Исполнители проекта") && card.includes("historyToggleProjectInstaller('o900','i2',this.checked)"));
  assert.ok(card.includes("как у проекта") && card.includes("historySetRowCrewOwn('o900','q2',true)"), "each service follows the project and can take another performer");
  assert.ok(!card.includes("historyToggleServiceInstaller"), "no per-service chips until «Другой исполнитель»");
  ctx.historyToggleProjectInstaller("o900", "i2", true);
  for (const id of ["q1", "q2"]) assert.ok(o.extraServices.find((l: any) => l.id === id).installerIds.includes("i2"), id);
  assert.ok(o.serviceSchedules.every((p: any) => p.installerIds.includes("i2")));
  assert.ok(o.installerIds.includes("i2"));
  ctx.historyToggleProjectInstaller("o900", "i2", false);
  assert.ok(o.extraServices.every((l: any) => !l.installerIds.includes("i2")));
  ctx.historyToggleProjectInstaller("o900", "m1", true);
  assert.ok(o.extraServices.every((l: any) => !l.installerIds.includes("m1")), "only installers");

  // «Другой исполнитель» on q2: its crew is its own and the project's ticks no longer touch it.
  ctx.historyToggleProjectInstaller("o900", "i2", true);
  ctx.historySetRowCrewOwn("o900", "q2", true);
  const own = ctx.renderHistoryEntryCard(o);
  assert.ok(own.includes("Кто делал эту услугу") && own.includes("historyToggleServiceInstaller('o900'"), "chips on the service");
  assert.ok(own.includes("Специальность"), "a hired contractor is picked on the same service");
  ctx.__histContractors = [{ id: "c1", name: "Иван", trades: ["electrician"] }];
  const withHired = ctx.renderHistoryEntryCard(o);
  assert.ok(withHired.includes("historyToggleServiceHired") && withHired.includes("Иван"), "the directory contractor is on the service");
  const q2 = () => o.extraServices.find((l: any) => l.id === "q2");
  ctx.historyToggleServiceInstaller("o900", "", "q2", "i2", false);
  assert.deepEqual([...q2().installerIds], []);
  ctx.historyToggleProjectInstaller("o900", "i2", false);
  ctx.historyToggleProjectInstaller("o900", "i2", true);
  assert.deepEqual([...q2().installerIds], [], "the project's crew does not overwrite a service's own crew");
  assert.ok(o.extraServices.find((l: any) => l.id === "q1").installerIds.includes("i2"));
  ctx.historySetRowCrewOwn("o900", "q2", false);
  assert.deepEqual([...q2().installerIds], ["i2"], "«Как у проекта» puts the project's crew back");

  // A service added later starts with the project's crew.
  o.extraServices.push({ id: "q3", quickProjectLine: true, label: "Ещё", serviceType: "solar_film", offeringId: "mag", qty: 10, price: 90, installerIds: [], startDate: "", endDate: "" });
  assert.equal(ctx.historyFillProjectCrew(o), true);
  assert.deepEqual([...o.extraServices.find((l: any) => l.id === "q3").installerIds], ["i2"]);
});

test("«Как у проекта» on an older project brings back the crew the project had, not an empty one", () => {
  const o = draftWithPowerSupply();
  o.extraServices.push({ id: "q2", quickProjectLine: true, label: "Плёнка", serviceType: "solar_film", offeringId: "mag", qty: 100, price: 900, installerIds: [], startDate: "2026-12-15", endDate: "2026-12-15" });
  const { ctx } = draftSandbox(o);
  ctx.historyRefresh = () => {};
  ctx.historyToggleProjectInstaller("o900", "i2", true);
  delete o.historyCrewIds; // a project saved before the project crew was kept
  ctx.historySetRowCrewOwn("o900", "q2", true);
  ctx.historyToggleServiceInstaller("o900", "line:q2", "q2", "i1", true);
  ctx.historyToggleServiceInstaller("o900", "line:q2", "q2", "i2", false);
  ctx.historySetRowCrewOwn("o900", "q2", false);
  assert.deepEqual([...o.extraServices.find((l: any) => l.id === "q2").installerIds], ["i2"]);
});

test("a film service shows what the warehouse holds and what happens when it is short", () => {
  const { ctx } = sandbox(order());
  ctx.warehouseCatalogStockStats = () => ({ availableSqft: 200 });
  const short = ctx.historyStockLineHtml({ catalogId: "sp70" }, { sqft: 562 });
  assert.match(short, /На складе 200 sq ft, нужно 562: не хватает 362 sq ft/);
  assert.match(short, /Проект добавится как обычно — владельцу придёт уведомление/, "a shortage never holds the project");
  ctx.warehouseCatalogStockStats = () => ({ availableSqft: 900 });
  assert.match(ctx.historyStockLineHtml({ catalogId: "sp70" }, { sqft: 562 }), /На складе: <b>900 sq ft<\/b>/);
  assert.equal(ctx.historyStockLineHtml({ catalogId: "" }, { sqft: 562 }), "", "no film, no stock line");
  assert.ok(ctx.renderHistoryEntryCard(order()).includes("На складе: <b>900 sq ft</b>"), "the line sits under the film's use");
});

test("a manager's handover notifies each owner and lands in the owner's list «Внести расходы»", async () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o, "manager");
  ctx.db.notifications = [];
  await ctx.historyAddProject("o900");
  const handovers = ctx.db.notifications.filter((n: any) => n.kind === "history_costs");
  assert.equal(handovers.length, 1, "one notice per owner");
  const notice = handovers[0];
  assert.equal(notice.userId, "u_o1");
  assert.equal(notice.link, "#/order/o900", "opens the entry card of that project");
  assert.match(notice.title, /Внести расходы: R-261216-465/);
  assert.match(notice.body, /Миша заполнил выполненный проект/);
  assert.equal(notice.readAt, null);
  const page = stages.slice(stages.indexOf("function renderQuickEntry() {"), stages.indexOf("// ---------- РАСХОДЫ У КАЖДОЙ УСЛУГИ"));
  assert.match(page, /\$\{isOwner \? 'Внести расходы' : 'Переданы владельцу'\} · \$\{submitted\.length\}/);
  assert.match(page, /const drafts = allDrafts\.filter\(o => !o\.historySubmittedAt\)/, "handed-over drafts leave the ordinary draft list");
  const { ctx: owner } = draftSandbox(o);
  const card = owner.renderHistoryEntryCard(o);
  assert.match(card, /Внести расходы: Миша передал проект/);
});

// Owner, 2026-12-18: «если на складе нет плёнки, только мне приходит уведомление… я сделаю приход по плёнке, и тогда
// будут данные полные, но это не должно мешать создать проект и закрыть для менеджера. За расход по плёнке я отвечаю».
test("film short at the warehouse: the owner gets a notice, the manager's handover still goes through", async () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o, "manager");
  ctx.db.notifications = [];
  ctx.warehouseCatalogStockStats = () => ({ availableSqft: 200 });
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.historyFilmShortageList(o))), [{ catId: "sp70", sqft: 362 }]);
  await ctx.historyAddProject("o900");
  assert.ok(o.historySubmittedAt, "the shortage does not hold the handover");
  const short = ctx.db.notifications.filter((n: any) => n.kind === "film_shortage");
  assert.equal(short.length, 1);
  assert.equal(short[0].userId, "u_o1");
  assert.equal(short[0].link, "#/order/o900");
  assert.match(short[0].body, /SP 70/, "names the film");
  assert.match(short[0].body, /362 sq ft/);
  assert.ok(o._historyShortageNotifiedAt, "the owner is told once, not again when the film is written off");
  ctx.warehouseCatalogStockStats = () => ({ availableSqft: 900 });
  assert.equal(ctx.historyFilmShortageList(o).length, 0, "enough film, no notice");
});

test("dates open the calendar and a half-typed year like 0002 is not saved", () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  ctx.historyRefresh = () => {};
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes(`min="2015-01-01"`) && card.includes("historyOpenDatePicker(this)"), "the date fields have a calendar and limits");
  assert.ok(card.includes("if(historyDateOk(this))historySetProjectDate("), "a wrong year is checked before saving");
  const before = o.projectStartedAt;
  ctx.historySetProjectDate("o900", "start", "0002-10-20");
  assert.equal(o.projectStartedAt, before, "year 0002 is not saved");
  ctx.historySetProjectDate("o900", "start", "2026-10-20");
  assert.equal(String(o.projectStartedAt).slice(0, 10), "2026-10-20");
  const input = { value: "0002-10-20", title: "", classList: { on: false, toggle(_c: string, v: boolean) { this.on = v; }, contains() { return this.on; } } };
  assert.equal(ctx.historyDateOk(input), false);
  assert.ok(input.classList.on && input.title.includes("2015"));
});

test("the distance from the office is counted only for a picked address or one with a ZIP", async () => {
  const o = draftWithPowerSupply();
  const { ctx } = draftSandbox(o);
  ctx.historyRefresh = () => {};
  let geocoded = 0;
  ctx.geocodeAddress = async () => { geocoded += 1; return { lat: 34.1, lon: -118.8 }; };
  ctx.db.settings.officeAddress = "615 Hampshire Road Westlake Village CA 91361";
  ctx.orderAddress = (order: any) => order.address || "";
  o.distanceKm = 476; o.distanceSource = "auto";
  ctx.historySetAddress("o900", "CA west 615");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(geocoded, 0, "a loose text is not looked up");
  assert.equal(o.distanceKm, 0, "the old distance is dropped");
  const card = ctx.renderHistoryEntryCard(o);
  assert.ok(card.includes("Выберите адрес из подсказок") && !card.includes("миль"), "no miles for a loose text");
  ctx.historySetAddress("o900", "9321 Cherokee Lane, Beverly Hills, CA 90210");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(geocoded, 2, "an address with a ZIP is looked up (office and site)");
});

test("«Изменить размеры» in the entry card opens the measurement window in history-entry mode", () => {
  assert.match(block, /onclick="openManagerMeasureModal\('\$\{o\.id\}', \{ historyEntry: true \}\)">Изменить размеры</);
  assert.ok(!/openManagerMeasureModal\('\$\{o\.id\}'\)">Изменить размеры/.test(block), "no draft-refusing call left");
});

/** The real measurement opener and footer from the CRM page, run on a past order still being typed in. */
function measureSandbox(order: any) {
  const pick = (start: string, end: string) => { const i = html.indexOf(start); const j = html.indexOf(end, i); assert.ok(i > 0 && j > i, start); return html.slice(i, j); };
  const code = [
    pick("function orderIsHistoricalDraft(o) {", "/** Historical imports become company money"),
    pick("function openManagerMeasureModal(oid, opts = {}) {", "function managerSolarMeasurementIssues("),
    pick("function managerMeasureFooterActionHtml(o) {", "let __managerMeasureFieldRefreshTimer"),
  ].join("\n");
  const calls: string[] = [];
  const ctx: any = vm.createContext({
    state: {}, alert: (m: string) => calls.push(`alert:${m}`), getOrder: () => order,
    projectEditBlocked: () => false, openQuickProjectEntry: (id: string) => calls.push(`entry:${id}`),
    renderManagerMeasureModal: (id: string) => `modal:${id}`, render: () => calls.push("render"),
    measureVisitStartTicker: () => calls.push("visit-ticker"), measureVisitBarHtml: () => "<visit-bar>", measureClientSizesForm: () => false,
    projectSyncServicesFromWindows: (id: string) => calls.push(`sync:${id}`), save: () => calls.push("save"), closeModal: () => calls.push("close"),
    changeStatus: (_id: string, s: string) => calls.push(`status:${s}`), crmNotice: () => {}, preservePositionForNextRender: () => {},
  });
  vm.runInContext(code, ctx);
  return { ctx, calls };
}

test("«📐 Добавить замеры» opens the sizes window for a past order being typed in; «Готово» goes back to its card, no funnel step", () => {
  const draft = { id: "o900", status: "new", quickEntry: true, quickEntryDraft: true };
  const { ctx, calls } = measureSandbox(draft);
  ctx.openManagerMeasureModal("o900", { historyEntry: true });
  assert.equal(ctx.state.modal, "modal:o900");
  assert.ok(!calls.some(c => c.startsWith("alert:") || c === "visit-ticker"), calls.join(","));
  const footer = ctx.managerMeasureFooterActionHtml(draft);
  assert.match(footer, /managerMeasureBackToHistoryEntry\('o900'\)/);
  assert.doesNotMatch(footer, /completeManagerMeasurement|<visit-bar>/);
  ctx.managerMeasureBackToHistoryEntry("o900");
  assert.deepEqual(calls.slice(-4), ["sync:o900", "save", "close", "entry:o900"]);
  assert.ok(!calls.some(c => c.startsWith("status:")), "the funnel status never changes");
});

test("without the entry card's flag a past order still refuses a measurement visit", () => {
  const draft = { id: "o900", status: "new", quickEntry: true, quickEntryDraft: true };
  const { ctx, calls } = measureSandbox(draft);
  ctx.openManagerMeasureModal("o900");
  assert.equal(ctx.state.modal, undefined);
  assert.ok(calls.some(c => c.startsWith("alert:")) && calls.includes("entry:o900"));
});

test("«Редактировать» on a live project only saves edits: no «Готово: смонтировано и оплачено», no stage moves", () => {
  // Owner, 2026-12-18: «нажимаю редактировать… и он мне сразу предлагает „готово, смонтировано и оплачено". Мы даже монтаж не назначили».
  const live: any = { ...order(), status: "measurement_done", _importSource: undefined, _imported: false, paid: 0, installationAt: null, installationDoneAt: null };
  const { ctx } = sandbox(live);
  ctx.state.plainEditOrderId = live.id;
  assert.equal(ctx.historyLiveEdit(live), true);
  const card = ctx.renderHistoryEntryCard(live);
  assert.ok(card.includes("data-hist-save"), "one «Сохранить» closes the edit");
  assert.ok(card.includes("data-hist-live-edit"), "the card says the stage does not change");
  assert.doesNotMatch(card, /historyFinish|смонтировано и оплачено|historyMarkDone|Выполнен, но оплачен не весь/);
  ctx.historyFinish(live.id);
  ctx.historyMarkDone(live.id);
  assert.equal(live.status, "measurement_done", "nothing closes the live project");
  ctx.historySetProjectDate(live.id, "end", "2026-12-20");
  assert.equal(live.installationDoneAt, null, "the end date does not mark it installed");
  assert.ok(live.projectEndedAt, "the end date is kept apart");
  // A finished project opened the same way still offers to close it.
  const done: any = { ...order(), status: "installation_done", paid: 0 };
  const other = sandbox(done);
  other.ctx.state.plainEditOrderId = done.id;
  assert.equal(other.ctx.historyLiveEdit(done), false);
  assert.match(other.ctx.renderHistoryEntryCard(done), /data-hist-finish/);
});

test("a quick-entry project that is installed but not fully paid can be marked done, not only «Готово: оплачено»", () => {
  // Owner, 2026-12-20: week projects (Aviv, 50% paid) must show their real stage without going through the КП again.
  const quick: any = { ...order(), status: "measurement_done", quickEntry: true, quickEntryDraft: false, _imported: false, _importSource: undefined, paid: 2504, installationAt: "2026-12-16T17:00:00.000Z", installationDoneAt: null };
  const { ctx } = sandbox(quick);
  const card = ctx.renderHistoryEntryCard(quick);
  assert.match(card, /historyMarkDone\('o900'\)/);
  assert.match(card, /Выполнен, но оплачен не весь/);
  const issued: string[] = [];
  ctx.projectQuickDateRange = () => ({ endDate: "2026-12-16" });
  ctx.historyIssueFilm = (_o: any, end: string) => issued.push(end);
  ctx.historyRefresh = () => {};
  ctx.historyMarkDone(quick.id);
  assert.deepEqual(issued, ["2026-12-16"], "the film is written off the warehouse once");
  assert.equal(quick.status, "installation_done", "partly paid → installed, not closed as paid");
  assert.equal(quick.installationDoneAt, "2026-12-16T17:00:00.000Z", "the real install date is kept");
});

// Owner, 2026-12-20: «карточка проекта отличается от этапов CRM, мы вообще не применяем овальные окна (поля)… тени».
test("the entry card wears the stage card's header, panels and square fields", () => {
  const { ctx } = sandbox(order());
  const card = ctx.renderHistoryEntryCard(order());
  assert.match(card, /<div class="hist-hero project-command-hero" data-hist-hero>/, "the stage card's header panel");
  assert.match(card, /class="project-command-kicker hist-kicker">Проект Zakaz #900 · выполнен/);
  assert.match(card, /<h1 class="project-command-title hist-title">Nathan Wannich<\/h1>/);
  assert.match(card, /class="project-command-facts hist-facts">[\s\S]*Итог проекта, \$<input[\s\S]*<span>Оплачено<\/span><strong>\$5000<\/strong>[\s\S]*<span>Остаток<\/span><strong>\$5448\.51<\/strong>/, "three fact cells like «Сумма по строкам / Оплачено / Остаток»");
  assert.ok(!card.includes("hist-head"), "no second, white header");

  const rule = (selector: string) => new RegExp(`\\n\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{([^}]*)\\}`).exec(html)?.[1] ?? "";
  const page = rule(".order-workspace-modal-body.hist-page");
  for (const part of ["max-height: none", "overflow: visible", "background: transparent"]) assert.ok(page.includes(part), `no white sheet with its own scroll: ${part}`);
  const sec = rule(".hist-sec");
  assert.match(sec, /border-radius: 6px/, "the stage panel's corners");
  assert.match(sec, /background: var\(--lg-panel/, "the stage panel's glass");
  assert.match(sec, /box-shadow: var\(--lg-shadow/, "the stage panel's shadow, not its own");
  for (const name of [".hist-f input, .hist-f select", ".hist-svc", ".hist-chip", ".hist-add", ".hist-measures", ".hist-exp-item", ".hist-num"]) {
    assert.match(rule(name), /border-radius: 4px/, `${name}: square like the stage card's cells`);
  }
  assert.match(rule(".hist-card .addr-search-button"), /background: var\(--lg-action/, "«Найти» in the CRM's green, not blue");
  assert.match(rule(".hist-card .project-film-bar"), /background: transparent/, "no blue film bar");

  const glass = readFileSync("src/features/legacy-crm/living-glass.ts", "utf8");
  assert.match(glass, /\.hist-card \$\{FORM_FIELD\}\$\{NON_DOCUMENT\} \{\n  border-radius: 4px !important;/, "the layer's rounded fields stop at this card");
});
