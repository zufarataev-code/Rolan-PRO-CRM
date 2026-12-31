import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-11-03: «панель для быстрого ввода — чтобы менеджер мог внести
// заказ за прошлый месяц: услуга, плёнка, исполнитель, адрес, контакт, откуда
// лид — и сформировать аналитику по услугам, проверить формулы и зарплаты».
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

test('closing a paid import preserves the one dated receipt without inventing proposal acceptance', () => {
  for (const endDate of ['', '2026-12-25']) {
    const receipt = { id: 'p1', amount: 123, date: '2026-12-22' };
    const o: any = { payments: [{ ...receipt }], paid: 123, timeline: [], kpOnline: { depositStatus: 'pending' } };
    const ctx = vm.createContext({ o, state: { currentUserId: 'owner' }, currentUser: () => ({ role: 'owner' }),
      projectQuickDateRange: () => ({ endDate }), orderRevenue: () => 123, orderPayments: () => o.payments,
      orderPaidTotal: () => 123, syncOrderPaid() {}, projectPlannedSchedules: () => [],
      projectEstimateApprovalSnapshot: () => ({ revenue: 123 }), fmtMoney: String, save() {} });
    vm.runInContext(fn(html, 'projectQuickDateValue') + fn(html, 'closeQuickProjectAsCompletedWith') +
      'closeQuickProjectAsCompletedWith(o, { requestedPaid: 123, confirmed: true });', ctx);
    assert.equal(o.paidAt, '2026-12-22T12:00:00.000Z');
    assert.equal(o.timeline.find((e: any) => e.key === 'payment_received').at, o.paidAt);
    assert.equal(o.timeline.some((e: any) => e.key === 'accepted_by_payment'), false);
    assert.equal(o.kpOnline.depositStatus, 'pending');
    assert.deepEqual(o.payments, [receipt]);
  }
});

test('the panel is a view of its own for owner and manager', () => {
  assert.match(html, /\['quickEntry', 'Выполненные проекты', '⚡'\]/);
  assert.match(html, /case 'quickEntry': return renderQuickEntry\(\);/);
  assert.match(fn(stages, 'quickEntryCanUse'), /\['owner', 'manager'\]\.includes/);
});

test('historical entry first creates one draft project, then opens the canonical multi-service editor', () => {
  const create = fn(stages, 'quickEntryCreateDraft') + fn(stages, 'quickEntryNewOrder');
  for (const required of ['дата проекта', 'имя клиента', 'менеджер']) assert.ok(create.includes(required), required);
  assert.doesNotMatch(create, /problems\.push\('замерщик'\)/, 'an unknown historical surveyor is allowed');
  assert.match(create, /extraServices: \[\], extraExpenses: \[\]/, 'the header does not invent a first service');
  assert.match(create, /measurerId: f\.measurer \|\| null/);
  assert.match(create, /historicalMeasurementDate: measurementDate \|\| null/, 'the actual survey date is stored independently from installation dates');
  assert.match(create, /actor\?\.role === 'owner' \? f\.manager : actor\?\.id/, 'a manager cannot create an inaccessible draft for another manager');
  assert.match(create, /managerId,/);
  assert.match(create, /quickEntryDraft: true/);
  assert.match(create, /openQuickProjectEntry\(o\.id\)/, 'the existing project editor owns services, expenses and closing');
  assert.doesNotMatch(create, /quickEntryComplete\(/, 'creating the header must not close the project automatically');
});

test('completed historical material cost is frozen instead of following later warehouse prices', () => {
  const cost = fn(html, 'orderFilmCost');
  const productionCost = fn(stages, 'orderFilmCost');
  assert.match(cost, /quickProjectImportedCompleted === true && Number\.isFinite\(o\._historicalMaterialCost\)/);
  assert.match(productionCost, /quickProjectImportedCompleted === true && Number\.isFinite\(o\._historicalMaterialCost\)/);
  assert.ok(cost.indexOf('_historicalMaterialCost') < cost.indexOf('_inventoryMaterialCost'));
  assert.ok(productionCost.indexOf('_historicalMaterialCost') < productionCost.indexOf('_inventoryMaterialCost'));
});

test('completed historical supply cost is frozen instead of following later warehouse receipts', () => {
  const cost = fn(html, 'projectQuickSupplyCost');
  assert.match(cost, /quickProjectImportedCompleted === true && Number\.isFinite\(o\._historicalSupplyCost\)/);
  assert.ok(cost.indexOf('_historicalSupplyCost') < cost.indexOf('ensureSupplies'));
});

test('historical service plans preserve both the start and end dates', () => {
  const assignment = fn(html, 'projectServiceAssignment');
  const plans = fn(html, 'projectPlannedSchedules');
  assert.match(assignment, /endsAt: line\?\.endDate \? `\$\{line\.endDate\}T17:00:00` : ''/);
  assert.match(plans, /endsAt: assignment\.endsAt \|\| ''/);
});

test('rates come only from the directories: the panel reads orderPSS and calcUserPayoutForPeriod', () => {
  const econ = fn(stages, 'quickEntryEconomics');
  assert.match(econ, /const pss = orderPSS\(o\);/);
  assert.doesNotMatch(econ, /commissionPct\s*\*|installerRatePerSqft\s*\*/, 'no formulas of its own');
  assert.match(econ, /монтажникам насчитано \$0/);
  assert.match(econ, /цена ниже коридора/);
  assert.match(fn(stages, 'quickEntryPeople'), /calcUserPayoutForPeriod\(u\.id, start, end\)/);
});

test('the project header reads all facts before creating the draft', () => {
  const read = fn(stages, 'quickEntryReadForm');
  for (const field of ['date', 'measurementDate', 'manager', 'client', 'phone', 'street', 'city', 'source', 'site', 'measurer', 'notes', 'pricingMode', 'manualTotal', 'endDate']) assert.ok(read.includes(`'${field}'`), field);
});

test('owner can be the surveyor without duplicating the employee card', () => {
  assert.match(fn(stages, 'quickEntryMeasurers'), /\['measurer', 'owner'\]\.includes/);
  assert.match(stages, /Замерщик<select id="qe-measurer"/);
  assert.match(stages, /Фактическая дата замера<input id="qe-measurementDate"/);
});

test('a new historical draft defaults to the current office user instead of the first manager', () => {
  const users = [
    { id: 'first', role: 'manager', active: true },
    { id: 'creator', role: 'manager', active: true },
  ];
  const context: any = vm.createContext({
    db: { users },
    currentUser: () => users[1],
    localDateKey: () => '2026-11-04',
    filmDirections: () => [{ id: 'solar_film' }],
    uid: () => 'k1',
  });
  vm.runInContext(`${fn(stages, 'quickEntryManagers')}; ${fn(stages, 'quickEntryNewLine')}; ${fn(stages, 'quickEntryDefaultForm')}; result = quickEntryDefaultForm();`, context);
  assert.equal(context.result.manager, 'creator');
});

test('manager creation UI is locked to the current manager', () => {
  const renderer = fn(stages, 'renderQuickEntryLegacy');
  assert.match(renderer, /managerChoices = owner \? managers : managers\.filter\(user => user\.id === currentUser\(\)\?\.id\)/);
  assert.match(renderer, /Менеджер создаёт исторический проект только на себя/);
});

test('canonical editor supports many services with their own dates, crew, supplies and direct expenses', () => {
  const renderer = fn(html, 'renderQuickProjectEntry');
  assert.match(renderer, /Можно добавить несколько услуг/);
  assert.match(renderer, /projectEstimateAddQuickLine/);
  assert.match(renderer, /Начало работ/);
  assert.match(renderer, /projectQuickToggleInstaller/);
  assert.match(renderer, /projectQuickAddSupply/);
  assert.match(renderer, /projectQuickUpdateIncludedQty/);
  assert.match(renderer, /Входит в пакет — фактическое количество/);
  assert.match(renderer, /projectQuickAddExpense/);
  assert.match(renderer, /\['owner', 'manager'\]\.includes\(quickRole\)/, 'owner and manager can fill dates, crew and supplies');
  assert.match(renderer, /canCloseHistoricalProject = quickRole === 'owner'/, 'only the owner confirms money and closes the import');
  assert.match(renderer, /canReassignHistoricalManager = quickRole === 'owner'/, 'only the owner can reassign the project manager');
  assert.match(renderer, /Number\.isFinite\(Number\(o\.paid\)\) \? Math\.max\(0, Number\(o\.paid\)\) : 0/, 'an unpaid import must remain at zero instead of looking fully paid');
  assert.match(fn(html, 'projectQuickCompletionIssues'), /quickLines\.some\(line => !line\.offeringId\)/, 'every imported row must choose a concrete service');
  assert.match(fn(html, 'projectQuickCompletionIssues'), /includedLines\.some\(line => Number\(line\.qty\) <= 0\)/, 'every included historical job requires its actual unit quantity');
  assert.match(renderer, /line\.unit === 'sqft' \? projectQuickLineFilms\(line, \{ allowOutOfStock: o\.quickEntryDraft \}\)/, 'a historical film remains selectable even when current stock is zero');
  assert.match(renderer, /projectHistoricalEntryLines\(o\)/, 'film and size-free services share the historical editor');
  const updater = fn(html, 'projectEstimateUpdateQuickLine');
  assert.match(updater, /!serviceOfferingNeedsSizes\(offering\)/);
  assert.match(updater, /projectOfferingLine\(offering/);
  assert.match(fn(html, 'projectQuickCompletionIssues'), /projectLineUsesFilm\(line\) && !line\.catalogId/, 'only a film service requires warehouse film');
  assert.doesNotMatch(renderer, /openProjectEstimateWorkspace/, 'a historical import cannot enter the client proposal flow');
  assert.doesNotMatch(renderer, /сформировать КП/, 'the import UI must not advertise a retroactive proposal');
  const close = fn(html, 'closeQuickProjectAsCompletedWith');
  assert.match(close, /o\.status = full \? 'completed' : 'act_signed'/, 'partial payment leaves debt visible');
  assert.match(close, /const measurementDate = projectQuickDateValue\(o\.historicalMeasurementDate\)/);
  assert.match(close, /o\.measurementDoneAt = o\.measurerId \? \(o\.measurementDoneAt \|\| measurementAt\) : null/, 'fixed-per-job surveyor payroll uses the actual survey date, not installation');
  assert.match(renderer, /Фактическая дата замера/);
  assert.match(close, /projectEstimateApprovalSnapshot\(o, recordedAt, true\)/);
});

test('historical material selection never creates current warehouse demand', () => {
  const update = fn(html, 'projectEstimateUpdateQuickLine');
  const remove = fn(html, 'projectEstimateDeleteQuickLine');
  assert.match(fn(html, 'projectQuickLineCatalog'), /allowOutOfStock \|\| item\.id === selectedCatalogId/);
  assert.match(update, /!o\.quickEntryDraft && warehouseCatalogStockStats\(catalog\.id\)\.availableSqft <= 0/);
  assert.match(update, /if \(!o\.quickEntryDraft\) \{[\s\S]*reconcileManualFilmPurchase/);
  assert.match(remove, /removedCatalogId && !o\.quickEntryDraft/);
});

test('unfinished historical imports stay out of every financial rollup until owner closure', () => {
  const draft = { id: 'draft', quickEntryDraft: true, quickProjectImportedCompleted: false, paid: 0 };
  const closed = { id: 'closed', quickEntryDraft: false, quickProjectImportedCompleted: true, paid: 25 };
  const context: any = vm.createContext({
    db: { orders: [draft, closed] },
    orderPaidTotal: (order: any) => Number(order.paid) || 0,
    orderRevenue: () => 100,
  });
  vm.runInContext(`${fn(html, 'orderIsHistoricalDraft')}; ${fn(html, 'orderIncludedInFinancialReports')}; ${fn(html, 'financialOrders')}; ${html.match(/^const PROJECT_PROPOSAL_ACCEPTED_STATUSES = \[[\s\S]*?\];/m)![0]} ${fn(html, 'orderAmountDue')}; ${html.match(/^const OLD_ORDERS_PAID_BEFORE = .*$/m)![0]} ${fn(html, 'orderPaidBeforeCrm')}; ${fn(html, 'orderClientOwes')}; ${fn(html, 'orderDebt')}; result = { ids: financialOrders().map(o => o.id), draftDebt: orderDebt(db.orders[0]), closedDebt: orderDebt(db.orders[1]) };`, context);
  assert.deepEqual(Array.from(context.result.ids), ['closed']);
  assert.equal(context.result.draftDebt, 0);
  assert.equal(context.result.closedDebt, 75);

  assert.match(fn(html, 'renderOwnerPanel'), /const allOrders = financialOrders\(\)/);
  assert.match(fn(html, 'renderFinanceProjects'), /financialOrders\(\)/);
  assert.match(fn(html, 'renderReports'), /financialOrders\(/);
  assert.match(fn(html, 'buildCashDashboard'), /const reportingOrders = financialOrders\(\)/);
  assert.match(fn(html, 'buildProductPnL'), /financialOrders\(\)\.forEach/);
  assert.match(fn(html, 'buildMarketingRoi'), /financialOrders\(\)\.forEach/);
});

test('unfinished historical imports stay out of installer work and pay views', () => {
  const draft = { id: 'draft', installerIds: ['installer'], quickEntryDraft: true, quickProjectImportedCompleted: false };
  const closed = { id: 'closed', installerIds: ['installer'], quickEntryDraft: false, quickProjectImportedCompleted: true };
  const context: any = vm.createContext({
    db: { orders: [draft, closed] },
    orderIsHistoricalDraft: (order: any) => order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true,
  });
  vm.runInContext(`${fn(html, 'installerVisibleOrders')}; result = installerVisibleOrders('installer').map(order => order.id);`, context);
  assert.deepEqual(Array.from(context.result), ['closed']);
  for (const name of ['renderInstallerDashboard', 'buildInstallerRoute', 'renderInstallerPayHistory', 'renderInstallerAnalytics', 'renderInstallerTasks', 'buildDayRouteBar']) {
    assert.match(fn(html, name), /installerVisibleOrders\(u\.id\)/, name);
  }
});

test('unfinished historical imports stay out of surveyor work and route views', () => {
  const draft = { id: 'draft', measurerId: 'measurer', quickEntryDraft: true, quickProjectImportedCompleted: false };
  const closed = { id: 'closed', measurerId: 'measurer', quickEntryDraft: false, quickProjectImportedCompleted: true };
  const context: any = vm.createContext({
    db: { orders: [draft, closed] },
    orderIsHistoricalDraft: (order: any) => order.quickEntryDraft === true && order.quickProjectImportedCompleted !== true,
  });
  vm.runInContext(`${fn(html, 'measurerVisibleOrders')}; result = measurerVisibleOrders('measurer').map(order => order.id);`, context);
  assert.deepEqual(Array.from(context.result), ['closed']);
  assert.match(fn(html, 'renderMeasurerDashboard'), /measurerVisibleOrders\(u\.id\)/);
  assert.match(fn(html, 'renderMeasurerTasks'), /measurerVisibleOrders\(u\.id\)/);
  assert.match(fn(html, 'buildMeasurerRouteBar'), /measurerVisibleOrders\(u\.id\)/);
});

test('unfinished historical imports cannot leak into the live project funnel', () => {
  assert.match(fn(html, 'renderOrders'), /visibleOrdersForUser\(u\)[\s\S]*\.filter\(order => !orderIsHistoricalDraft\(order\)\)/);
  assert.match(fn(html, 'kanbanMoveOrder'), /if \(orderIsHistoricalDraft\(o\)\)[\s\S]*openQuickProjectEntry\(o\.id\)[\s\S]*return false/);
  assert.match(fn(html, 'changeStatus'), /if \(o\?\.quickEntryDraft === true && o\?\.quickProjectImportedCompleted !== true\)[\s\S]*openQuickProjectEntry\(o\.id\)[\s\S]*return false/);
  assert.match(fn(html, 'openOrder'), /if \(orderIsHistoricalDraft\(order\)\)[\s\S]*openQuickProjectEntry\(id\)[\s\S]*return/);
  assert.match(fn(html, 'renderOrderDetails'), /Черновик переноса[\s\S]*Продолжить перенос/);
  for (const name of ['renderManagerDashboardLegacy', 'renderPrecisionManagerDashboard', 'agentInsights', 'openCalendarSchedulePicker']) {
    assert.match(fn(html, name), /orderIsHistoricalDraft/, name);
  }
});

test('historical imports never trigger automatic customer follow-ups', () => {
  const scheduler = fn(html, 'runFollowUpScheduler');
  assert.match(scheduler, /o\.quickEntry === true \|\| o\.quickEntryDraft === true \|\| o\.quickProjectImportedCompleted === true\) continue/);
});

test('a manager cannot reassign a historical project and lose access to it', () => {
  const order = { id: 'o', quickProjectImportedCompleted: false, managerId: 'manager-a' };
  let saved = false;
  const context: any = vm.createContext({
    getOrder: () => order,
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ id: 'manager-a', role: 'manager' }),
    getUser: () => ({ id: 'manager-b', role: 'manager', active: true }),
    projectEstimateMarkChanged: () => undefined,
    save: () => { saved = true; },
    refreshQuickProjectEntry: () => undefined,
  });
  vm.runInContext(`${fn(html, 'quickProjectUpdateHeader')}; quickProjectUpdateHeader('o', 'managerId', 'manager-b');`, context);
  assert.equal(order.managerId, 'manager-a');
  assert.equal(saved, false);
});

test('historical services are the only source of their directions and a closed import is immutable', () => {
  const sync = fn(html, 'projectEstimateSyncQuickServices');
  assert.match(sync, /const leadService = o\.quickEntry \? '' : orderLeadIntentServiceId\(o\)/);
  assert.match(sync, /o\.quickEntry \? projectHistoricalEntryLines\(o\) : projectQuickLines\(o\)/);
  assert.match(sync, /\[leadService, \.\.\.measuredServices, \.\.\.quickServices\]/);
  assert.match(fn(html, 'quickProjectUpdateHeader'), /o\.quickProjectImportedCompleted/);
});

test('unfinished historical drafts stay reachable regardless of age', () => {
  const db = {
    orders: [
      { id: 'old', quickEntryDraft: true, createdAt: '2020-01-01T00:00:00.000Z' },
      { id: 'new', quickEntryDraft: true, createdAt: '2026-11-01T00:00:00.000Z' },
      { id: 'other-manager', quickEntryDraft: true, createdAt: '2026-11-03T00:00:00.000Z' },
      { id: 'done', quickEntryDraft: false, quickProjectImportedCompleted: true, createdAt: '2026-11-02T00:00:00.000Z' },
    ],
  };
  const context: any = vm.createContext({ db, visibleOrdersForUser: () => db.orders.filter(order => order.id !== 'other-manager') });
  vm.runInContext(`${fn(stages, 'quickEntryDraftOrders')}; result = quickEntryDraftOrders();`, context);
  assert.deepEqual(Array.from(context.result, (order: any) => order.id), ['new', 'old']);
});

test('the historical-project surveyor can be cleared', () => {
  const order = { id: 'o', quickProjectImportedCompleted: false, measurerId: 'measurer' };
  const context: any = vm.createContext({
    getOrder: () => order,
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ role: 'owner' }),
    getUser: () => null,
    projectEstimateMarkChanged: () => undefined,
    save: () => undefined,
    refreshQuickProjectEntry: () => undefined,
  });
  vm.runInContext(`${fn(html, 'quickProjectUpdateHeader')}; quickProjectUpdateHeader('o', 'measurerId', '');`, context);
  assert.equal(order.measurerId, null);
});

test('the historical-project actual survey date can be corrected independently', () => {
  const order: any = { id: 'o', quickProjectImportedCompleted: false, historicalMeasurementDate: '2026-10-01' };
  const context: any = vm.createContext({
    getOrder: () => order,
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ role: 'owner' }),
    projectQuickDateValue: (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : '',
    projectEstimateMarkChanged: () => undefined,
    save: () => undefined,
    refreshQuickProjectEntry: () => undefined,
  });
  vm.runInContext(`${fn(html, 'quickProjectUpdateHeader')}; quickProjectUpdateHeader('o', 'historicalMeasurementDate', '2026-09-15');`, context);
  assert.equal(order.historicalMeasurementDate, '2026-09-15');
});


// Owner, 2026-11-04/05: the section stays ONE window — services with «+ услуга», each
// with its own date, crew (or a hired specialist) and supplies — and commits through
// the same historical model as the editor (draft order → completion checks → close).
test('one-screen entry: many services in the form, committed through the historical model', () => {
  assert.match(fn(stages, 'quickEntryDefaultForm'), /lines: \[quickEntryNewLine\(keep\)\]/);
  assert.match(fn(stages, 'quickEntryNewLine'), /installers: \[\], hired: '', hiredName: '', supplies: \[\]/);
  assert.match(fn(stages, 'quickEntryAddLine'), /lines\.push\(quickEntryNewLine\(\{ date: last\?\.date, endDate: last\?\.endDate, dir: last\?\.dir \}\)\)/, '«+ услуга» keeps the last date range and direction');
  assert.match(fn(stages, 'renderQuickEntryLegacy'), /onclick="quickEntryAddLine\(\)">\+ Добавить услугу/);
  const commit = fn(stages, 'quickEntryCommit');
  for (const required of ['имя клиента', 'менеджер', 'дата начала работ', 'дата окончания работ', 'окончание раньше начала', 'услуга`', 'плёнка`', 'объём (sq ft / шт)', 'сумма клиенту', 'хотя бы один исполнитель или наёмный']) assert.ok(commit.includes(required), required);
  assert.match(commit, /quickEntryNewOrder\(f, client, address, \{ managerId, date: firstDate, measurementDate \}\)/, 'same order skeleton as the draft path');
  assert.match(commit, /type: 'subcontractor'/, 'a hired specialist is a direct project expense tied to its line');
  assert.match(commit, /line\.hiredExpenseId = expense\.id/);
  assert.match(commit, /projectQuickSyncProjectInstallers\(o\)/, 'line installers become project installers, so payroll sees them');
  assert.match(commit, /const issues = projectQuickCompletionIssues\(o\);/, 'the editor\'s completion checks guard the one-screen path too');
  assert.match(commit, /closeQuickProjectAsCompletedWith\(current, \{ requestedPaid: paid, paidDate: lastDate, method/, 'closing is the editor\'s own code');
  assert.match(commit, /if \(actor\?\.role !== 'owner' \|\| !closeProject\)[\s\S]*черновик сохранён, закроет владелец/, 'a manager leaves a draft for the owner and the owner may save without posting');
  const build = fn(stages, 'quickEntryBuildLine');
  assert.match(build, /if \(serviceOfferingNeedsSizes\(offering\)\)[\s\S]*quickProjectLine: true[\s\S]*\} else \{[\s\S]*projectOfferingLine\(offering, qty, src\.dir\)/, 'film services become quick lines, size-free ones directory lines');
  assert.match(build, /startDate: date, endDate, installerIds: installers, supplyItems/);
  assert.match(fn(html, 'projectQuickCompletionIssues'), /\['subcontractor', 'labor'\]\.includes\(expense\.type\) && expense\.lineId === line\.id/, 'a hired specialist or a hired worker satisfies the installer rule');
  const calc = fn(stages, 'quickEntryLineCalc');
  assert.match(calc, /installerRateForQuickLine\(null, ref\)/, 'line preview uses the service rate');
  assert.match(calc, /qty \* rate \* complexityFactor \/ n/, 'the preview applies the same complexity multiplier as payroll');
  assert.match(calc, /warehouseCatalogCostPerSqft\(catalogId, true\)/);
});

test('manual project total is allocated into the service rows instead of becoming a second total', () => {
  const lines = [
    { offering: 'film', qty: '100', price: '1000' },
    { offering: 'silicone', qty: '50', price: '500' },
  ];
  const form: any = { pricingMode: 'auto', manualTotal: '' };
  const offerings: Record<string, any> = {
    film: { id: 'film', name: 'Film', pricePerSqft: 10 },
    silicone: { id: 'silicone', name: 'Silicone', pricePerSqft: 10 },
  };
  const context: any = vm.createContext({
    Math,
    form,
    quickEntryLines: () => lines,
    serviceOffering: (id: string) => offerings[id],
    projectServicePriceRange: () => ({ min: 1, max: 100 }),
    currentUser: () => ({ role: 'owner' }),
    alert: () => undefined,
  });
  vm.runInContext(`${fn(stages, 'quickEntryEffectiveQty')}; ${fn(stages, 'quickEntryLineBasePrice')}; ${fn(stages, 'quickEntryDistributeTotal')}; result = quickEntryDistributeTotal(form, 2000);`, context);
  assert.equal(context.result, true);
  assert.equal(form.pricingMode, 'manual');
  assert.equal(form.manualTotal, '2000');
  assert.equal(lines.reduce((sum, line) => sum + Number(line.price), 0), 2000);
  assert.deepEqual(lines.map(line => Math.round(Number(line.price) / Number(line.qty) * 100) / 100), [13.33, 13.33]);

  context.currentUser = () => ({ role: 'manager' });
  vm.runInContext('result = quickEntryDistributeTotal(form, 1800);', context);
  assert.equal(context.result, false, 'a manager cannot distribute a manual project total');
  assert.equal(lines.reduce((sum, line) => sum + Number(line.price), 0), 2000);
});

test('the one-screen UI exposes automatic/manual totals and a real project date range', () => {
  const renderer = fn(stages, 'renderQuickEntryLegacy');
  assert.match(renderer, /Внести выполненный проект/);
  assert.match(renderer, /1\. Проект и клиент/);
  assert.match(renderer, /2\. Как вводим сумму клиенту/);
  assert.match(renderer, /3\. Услуги проекта/);
  assert.match(renderer, /4\. Прямые расходы проекта/);
  assert.match(renderer, /Авто · сумма из услуг/);
  assert.match(renderer, /owner \? `<button[^`]*Итог проекта вручную/, 'the manual-total control is owner-only');
  assert.match(renderer, /quickEntryApplyManualTotal\(\)/);
  assert.match(renderer, /Начало работ<input id="qe-l\$\{i\}-date"/);
  assert.match(renderer, /Окончание<input id="qe-l\$\{i\}-endDate"/);
  assert.match(renderer, /умножает оплату монтажа плёнки/);
  assert.match(renderer, /Сохранить черновик/);
  assert.match(renderer, /Закрыть выполненный проект/);
  assert.match(renderer, /quickEntryCommit\(\{ closeProject: false \}\)/);
});

test('historical entry selects an existing CRM contact and requires an explicit new-client action', () => {
  const defaults = fn(stages, 'quickEntryDefaultForm');
  const read = fn(stages, 'quickEntryReadForm');
  const search = fn(stages, 'quickEntryClientInput');
  const select = fn(stages, 'quickEntrySelectClient');
  const create = fn(stages, 'quickEntryFindOrCreateClient');
  const renderer = fn(stages, 'renderQuickEntryLegacy');

  assert.match(defaults, /client: '', clientId: '', clientNewConfirmed: false/);
  assert.match(read, /'clientId'/);
  assert.match(read, /f\.clientNewConfirmed = clientNewConfirmed === '1'/);
  assert.match(search, /searchClientsFuzzy\(query\)/, 'the same contact search as ordinary Project intake is reused');
  assert.match(search, /Не тот контакт\? Всё равно создать нового/);
  assert.match(search, /quickEntrySelectClient/);
  assert.match(search, /quickEntryConfirmNewClient/);
  assert.match(select, /visibleClientsForUser\(\)\.find/);
  assert.match(select, /f\.clientId = client\.id/);
  assert.match(select, /f\.phone = client\.phone/);
  assert.match(select, /prepareExistingClientForOrder\(client\)/);
  assert.match(create, /const selectedId = String\(f\.clientId/);
  assert.match(create, /Выберите существующего клиента из найденных контактов или нажмите «Создать нового клиента»/);
  assert.match(create, /if \(!f\.clientNewConfirmed\)/);
  assert.match(create, /clientsMatchingContact\(phone, ''\)/, 'phone identity still prevents duplicates after explicit new selection');
  assert.match(renderer, /Начните вводить имя, телефон или компанию/);
  assert.match(renderer, /Новый клиент · CRM проверит телефон перед сохранением/);
  assert.match(html, /c\.companyName, c\.contactTitle, c\.phone/, 'company contacts are searchable too');
  assert.match(html, /@supports not \(container-type: inline-size\)[\s\S]*@media \(max-width: 480px\)[\s\S]*\.qe-client-picker \{ grid-column:1; \}/, 'old mobile browsers do not create an implicit second client column');
});

test('the one-screen form takes direct project expenses — rent, delivery, gas, other — into the project and its margin', () => {
  // Owner, 2026-11-06: «расходы в рамках проекта: аренда, доставка и ещё что-нибудь — списываем прямо в этот проект».
  const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
  assert.match(fn(stages, 'quickEntryDefaultForm'), /expenses: \[\],/);
  assert.match(stages, /function quickEntryExpenseTypes\(\) \{ return \[\['rent', 'Аренда'\], \['delivery', 'Доставка'\], \['gas', 'Бензин'\], \['equipment', 'Оборудование'\], \['other', 'Другое'\]\]; \}/);
  assert.match(fn(stages, 'quickEntryReadForm'), /quickEntryExpenses\(\)\.forEach\(\(e, j\) => \{\n\s*\['type', 'label', 'amount'\]\.forEach\(k => \{ const val = v\(`qe-x\$\{j\}-\$\{k\}`\)/);
  const renderer = fn(stages, 'renderQuickEntryLegacy');
  assert.match(renderer, /const previewOrder = quickEntryPreviewOrder\(f\);/);
  assert.match(renderer, /const previewPss = orderPSS\(previewOrder\);/);
  assert.match(renderer, /const previewProfitability = projectProfitability\(previewOrder\);/);
  assert.match(renderer, /const previewMargin = previewProfitability\.grossProfit;/);
  assert.match(fn(stages, 'renderQuickEntryLegacy'), /<div class="qe-expenses">/);
  assert.match(fn(stages, 'quickEntryCommit'), /o\.extraExpenses\.push\(\{ id: uid\(\), type: quickEntryExpenseTypes\(\)\.some\(\(\[value\]\) => value === e\.type\) \? e\.type : 'other', label: String\(e\.label \|\| ''\)\.trim\(\) \|\| typeLabel, amount, projectDirect: true, date: firstDate, createdAt: now \}\)/);
  assert.match(fn(stages, 'renderQuickEntryLegacy'), /⭐ старшему \+/, 'the crew line says when the senior bonus is in the payout');
});
