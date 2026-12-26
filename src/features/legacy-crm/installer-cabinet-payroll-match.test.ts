import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-24: «СРМ проверь чтобы все ... совпадали с их кабинетом». The installer's cabinet must read
// its week from the same count as «Зарплата» (calcUserPayoutForPeriod): the project card's crew sum, bonuses,
// road, the weekly minimum and «с прошлых недель». A project without a signed act stays apart from confirmed
// money, as «ожидает закрытия», exactly as before.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

type Row = Record<string, any>;

function analyticsBlock() {
  const start = html.indexOf('function installerFirstName(');
  const end = html.indexOf('function renderInstallerTasks()');
  assert.ok(start > 0 && end > start, 'analytics block not found');
  // The week label comes from the shared period filter.
  return html.slice(html.indexOf('const CRM_PERIOD_UNITS'), html.indexOf('function renderPaymentsDue()')) + html.slice(start, end);
}

// Test data only: two projects of one week, one closed and one waiting for its act.
const orders: Row[] = [
  { id: 'closed', number: 'R-TEST-1', installerIds: ['me', 'mate'], actSignedAt: '2026-12-15T20:00:00Z', installationDoneAt: '2026-12-15T20:00:00Z', clientId: 'c' },
  { id: 'open', number: 'R-TEST-2', installerIds: ['me', 'mate'], installationDoneAt: '2026-12-17T20:00:00Z', clientId: 'c' },
];
// What «Зарплата» counts for the week: the card's crew sum ÷ crew on both projects, a road bonus,
// a bonus top-up and a road compensation line on the open project.
const breakdown: Row[] = [
  { orderId: 'closed', kind: 'installer', amount: 120, date: '2026-12-15T20:00:00Z' },
  { orderId: 'closed', kind: 'installer', amount: 30.5, date: '2026-12-15T20:00:00Z' },
  { orderId: 'open', kind: 'installer', amount: 200, date: '2026-12-17T20:00:00Z' },
  { orderId: null, kind: 'bonus', amount: 40, label: 'Бонус: доплата по проекту', bonusId: 'b1', date: '2026-12-20T12:00:00Z' },
  { orderId: 'open', kind: 'travel_comp', amount: 15, date: '2026-12-17T20:00:00Z' },
];
const payrollTotal = breakdown.reduce((sum, item) => sum + item.amount, 0);

function load(extra: Row = {}) {
  const ctx: any = vm.createContext({
    state: {} as Row,
    db: { orders, settings: {} },
    currentUser: () => ({ id: 'me', role: 'installer' }),
    getOrder: (id: string) => orders.find(order => order.id === id) || null,
    getClient: () => ({ name: 'Client Test' }),
    installerVisibleOrders: (id: string) => orders.filter(order => order.installerIds.includes(id)),
    // What the analytics block's own row helpers read; the rows only matter without a payroll count.
    measureAllWindows: () => [],
    windowCatalog: () => null,
    filmCategory: () => 'other',
    windowActualAreaSqft: () => 0,
    projectQuickLines: () => [],
    projectLines: () => [],
    projectQuickDateValue: (value: string) => value || '',
    historicalProjectInstallerAccruals: () => [],
    getUser: (id: string) => ({ id, role: 'installer', payConfig: { type: 'per_sqft' } }),
    getCatalogItem: () => null,
    primaryServiceInfo: () => null,
    orderInstallerPayoutPerPerson: () => 0,
    orderAddress: () => '',
    fmtDate: (value: string) => String(value).slice(0, 10),
    installerServiceShareLines: () => [],
    // The cabinet's old per-project share, which differs from the card's crew sum on purpose here.
    installerServiceShare: () => 999,
    calcUserPayoutForPeriod: () => ({ total: payrollTotal, breakdown }),
    payrollPeriodBounds: () => ({ start: new Date('2026-12-14T08:00:00Z'), end: new Date('2026-12-21T07:59:59Z'), startYmd: '2026-12-14', endYmd: '2026-12-20' }),
    payrollCarryBefore: () => 310,
    payrollWeekPaid: () => 0,
    fmtMoney: (value: number) => `$${Number(value).toFixed(2)}`,
    academyEsc: (value: unknown) => String(value),
    ...extra,
  });
  vm.runInContext(fn(stages, 'installerCabinetExtraLabel') + fn(stages, 'installerCabinetPaySummary') + fn(stages, 'installerSalaryDue') + fn(stages, 'installerSalaryDisplay') + analyticsBlock()
    + '; this.renderInstallerAnalytics = renderInstallerAnalytics; this.installerCabinetPaySummary = installerCabinetPaySummary; this.installerSalaryDue = installerSalaryDue; this.installerSalaryDisplay = installerSalaryDisplay;', ctx);
  return ctx;
}

test('the cabinet summary adds up to the same total as «Зарплата» and splits confirmed from waiting', () => {
  const ctx = load();
  const pay = ctx.installerCabinetPaySummary({ id: 'me' }, { total: payrollTotal, breakdown }, ctx.payrollPeriodBounds());
  assert.equal(pay.total, payrollTotal, 'cabinet total equals the payroll count');
  assert.equal(pay.confirmed, 120 + 30.5 + 40, 'closed project and the bonus are confirmed money');
  assert.equal(pay.pending, 200 + 15, 'the open project and its road wait for the act');
  assert.equal(pay.carry, undefined, '«с прошлых недель» is not given to the installer until the owner confirms the old debt');
  const closed = pay.objects.find((row: Row) => row.order.id === 'closed');
  assert.equal(closed.amount, 150.5, 'the project line is the payroll count, not the old service share');
  assert.equal(pay.extras.length, 2, 'bonus and road are separate lines');
  assert.equal(pay.extras[0].label, 'Доплата', 'the owner\'s bonus comment is not shown to the installer');
  assert.equal(pay.extras[1].label, 'Дорога');
  assert.equal(pay.extras[1].waits, true);
});

test('К выплате excludes amounts waiting for the object to close', () => {
  const ctx = load();
  const pay = ctx.installerCabinetPaySummary({ id: 'me' }, { total: payrollTotal, breakdown }, ctx.payrollPeriodBounds());
  const due = ctx.installerSalaryDue(pay);
  assert.equal(due.due, 190.5, 'confirmed closed work and the bonus');
  assert.equal(due.pending, 215, 'the open project and its road stay apart');
  assert.equal(due.due + due.pending, pay.total);
  assert.notEqual(due.due, pay.total, 'pending close is not inside К выплате');
});

test('the installer salary screen shows confirmed pay and keeps the unclosed amount off «К выплате»', () => {
  const ctx = load();
  const page = ctx.renderInstallerAnalytics();
  assert.match(page, /<small>К выплате<\/small><strong>\$190\.50<\/strong>/, 'К выплате = confirmed payroll money');
  assert.match(page, /Ожидает закрытия объекта<\/span><b>\$215\.00<\/b>/);
  assert.doesNotMatch(page, /С прошлых недель/, 'the installer does not see «с прошлых недель»');
  assert.doesNotMatch(page, /\$405\.50/, 'pending close is not added to К выплате');
  assert.match(page, /Доплата<\/span><b>\$40\.00/);
  assert.doesNotMatch(page, /доплата по проекту/, 'the owner\'s comment stays in «Зарплата»');
  assert.match(page, /По неделям/);
  assert.doesNotMatch(page, /\$999/, 'the old per-project share is not used when the payroll count exists');
  assert.doesNotMatch(page, /retail|Цена для клиента|маржа/i);
});

test('the displayed salary lines add up to К выплате', () => {
  const ctx = load();
  const display = ctx.installerSalaryDisplay({ id: 'me' }, { total: payrollTotal, breakdown }, ctx.payrollPeriodBounds());
  assert.equal(display.listed, display.due, 'listed closed lines, доплаты and carry equal К выплате');
  assert.equal(display.due, 190.5);
  assert.equal(display.services.reduce((sum: number, line: Row) => sum + line.amount, 0) + display.extras.reduce((sum: number, line: Row) => sum + line.amount, 0) + display.carry, 190.5);
  assert.ok(display.services.every((line: Row) => line.object === 'R-TEST-1'), 'each closed line names its object');
  assert.equal(display.pendingObjects.reduce((sum: number, line: Row) => sum + line.amount, 0), 215);
  assert.ok(display.pendingObjects.every((line: Row) => line.object === 'R-TEST-2'), 'pending lines name the open object');
  const page = ctx.renderInstallerAnalytics();
  assert.match(page, /R-TEST-1/);
  assert.match(page, /R-TEST-2/);
  const money = (text: string) => [...text.matchAll(/\$([0-9]+\.[0-9]{2})/g)].map(match => Number(match[1]));
  const services = page.slice(page.indexOf('data-installer-services'), page.indexOf('data-installer-extras'));
  const extras = page.slice(page.indexOf('data-installer-extras'), page.indexOf('data-installer-history'));
  const listed = [...money(services), ...money(extras)].reduce((sum, value) => sum + value, 0);
  assert.equal(Number(listed.toFixed(2)), 190.5, 'the lines on the screen add up to К выплате');
});

test('a prior-week carry is its own line and stays inside К выплате', () => {
  const withCarry = [...breakdown, { orderId: null, kind: 'carry', label: 'Перенос с прошлых недель', amount: 25, date: '2026-12-14T08:00:00Z' }];
  const ctx = load({ calcUserPayoutForPeriod: () => ({ total: payrollTotal + 25, breakdown: withCarry }) });
  const display = ctx.installerSalaryDisplay({ id: 'me' }, { total: payrollTotal + 25, breakdown: withCarry }, ctx.payrollPeriodBounds());
  assert.equal(display.carry, 25);
  assert.equal(display.listed, display.due);
  assert.equal(display.due, 215.5);
  const page = ctx.renderInstallerAnalytics();
  assert.match(page, /Перенос с прошлых недель<\/span><b>\$25\.00/);
  assert.match(page, /<small>К выплате<\/small><strong>\$215\.50<\/strong>/);
});

test('without the payroll count the cabinet falls back to the old per-project share', () => {
  const ctx = load({ calcUserPayoutForPeriod: undefined });
  const page = ctx.renderInstallerAnalytics();
  assert.doesNotMatch(page, /Бонусы и доплаты/);
  assert.doesNotMatch(page, /С прошлых недель/);
});

// «Работы» and «Сегодня»: a project's share comes from the payroll count when it has the project.
function loadShare(calcItems: Row[], road = 0) {
  const order = { id: 'h1', number: 'R-TEST-3', actSignedAt: '2026-12-15T20:00:00Z', installerIds: ['me', 'mate'] };
  const ctx: any = vm.createContext({
    getUser: (id: string) => ({ id, role: 'installer', payConfig: { type: 'per_sqft' } }),
    calcUserPayoutForPeriod: (_id: string, _s: Date, _e: Date, orders: Row[]) => ({ breakdown: orders.includes(order) ? calcItems : [] }),
    projectTravelCompensation: () => road,
    projectTravelCompensationCounts: () => true,
    // The old formula, which differs on purpose: quantity × rate × coefficient ÷ crew.
    orderInstallerPayoutForUser: () => 999,
    installerServiceShare: () => 999,
    installerAdjustmentTotal: () => 0,
    payrollWeekPaid: () => 0,
    fmtMoney: (value: number) => `$${Number(value).toFixed(2)}`,
  });
  vm.runInContext(['installerOrderPayrollItems', 'installerOrderPayrollShare', 'installerPayStatus'].map(name => fn(stages, name)).join('\n')
    + '; this.installerPayStatus = installerPayStatus; this.installerOrderPayrollShare = installerOrderPayrollShare;', ctx);
  return { ctx, order };
}

test('a project counted in «Зарплата» shows the same share on «Работы» and «Сегодня», road included', () => {
  const { ctx, order } = loadShare([
    { orderId: 'h1', kind: 'per_sqft', label: 'Smart · 50 sq ft', amount: 100 },
    { orderId: 'h1', kind: 'per_sqft', label: 'Зоны · 2', amount: 50 },
  ], 25);
  assert.equal(ctx.installerOrderPayrollShare(order, 'me'), 175);
  const status = ctx.installerPayStatus(order, 'me');
  assert.equal(status.amount, 175);
  assert.match(status.label, /^\$175\.00 — начислено$/);
});

test('work the payroll has not counted yet keeps the planned share', () => {
  const { ctx, order } = loadShare([]);
  assert.equal(ctx.installerOrderPayrollShare(order, 'me'), null);
  assert.equal(ctx.installerPayStatus(order, 'me').amount, 999);
});

test('an unclosed project shows no sum on «Работы» and «Сегодня»', () => {
  const { ctx, order } = loadShare([{ orderId: 'h1', kind: 'per_sqft', label: 'Smart', amount: 100 }]);
  const status = ctx.installerPayStatus({ ...order, actSignedAt: null }, 'me');
  assert.equal(status.pending, true);
  assert.equal(status.label, 'ожидает закрытия');
  assert.doesNotMatch(status.label, /\$/);
});
