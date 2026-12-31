import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-17: «минимум — это не запрет, а маркер, насколько меньше продал менеджер»;
// «менеджер мог пометить, что аванс получен, и в строке он просто пишет сумму».
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

function statsSandbox(role = 'owner') {
  const offerings: Record<string, any> = {
    film: { id: 'film', name: 'Solar', minPricePerUnit: 8 },
    zone: { id: 'zone', name: 'Zone', minPricePerUnit: 100 },
    free: { id: 'free', name: 'Free' },
  };
  const linesOf: Record<string, any[]> = {
    a: [
      { key: 'w', kind: 'windows', name: 'Solar', offeringId: 'film', qty: 100, price: 600 }, // $6 vs $8 → $200
      { key: 'q', kind: 'quick', name: 'Zone', offeringId: 'zone', qty: 2, price: 150 }, // $75 vs $100 → $50
      { key: 'k', kind: 'work', name: 'Work', qty: 1, price: 10 },
    ],
    b: [{ key: 'w', kind: 'windows', name: 'Solar', offeringId: 'film', qty: 50, price: 500 }], // $10 ≥ $8
    c: [{ key: 'x', kind: 'quantity', name: 'Free', offeringId: 'free', qty: 3, price: 3, sources: [{ unitPrice: 1 }] }],
  };
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } } },
    currentUser: () => ({ role }), getUser: (id: string) => ({ m1: { name: 'Даниил' } } as any)[id],
    getClient: () => ({ name: 'Robert' }), serviceOffering: (id: string) => offerings[id] || null,
    projectLines: (o: any) => linesOf[o.id] || [], fmtMoney: (n: number) => `$${n}`, academyEsc: (v: unknown) => String(v),
  };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'projectServicePriceRange') + ['projectLineUnitPrice', 'projectBelowMinimumLines', 'belowMinimumReportHtml'].map(n => fn(stages, n)).join(''), ctx);
  return ctx;
}

test('a line under its service minimum is counted per unit; the shortfall is (min − price) × quantity', () => {
  const ctx = statsSandbox();
  const lines = ctx.projectBelowMinimumLines({ id: 'a', complexity: 'standard' });
  assert.deepEqual(JSON.parse(JSON.stringify(lines.map((l: any) => [l.name, l.rate, l.min, l.shortfall]))), [['Solar', 6, 8, 200], ['Zone', 75, 100, 50]]);
  assert.equal(ctx.projectBelowMinimumLines({ id: 'b', complexity: 'standard' }).length, 0, 'at or above the minimum is not counted');
  assert.equal(ctx.projectBelowMinimumLines({ id: 'c', complexity: 'standard' }).length, 0, 'a service without a minimum is not counted');
});

test('the owner sees «Ниже минимума» by manager; a manager does not', () => {
  const ctx = statsSandbox();
  const orders = [{ id: 'a', number: 'R-1', managerId: 'm1', complexity: 'standard' }, { id: 'b', number: 'R-2', managerId: 'm1', complexity: 'standard' }];
  const out = ctx.belowMinimumReportHtml(orders);
  assert.match(out, /Ниже минимума · по менеджерам/);
  assert.match(out, /Даниил<\/td><td class="p-2">1<\/td><td class="p-2 font-semibold text-red-700">\$250/);
  assert.match(out, /openOrder\('a'\)/);
  assert.match(out, /Solar: \$6 вместо \$8 за sq ft × 100/);
  assert.doesNotMatch(out, /openOrder\('b'\)/);
  assert.equal(statsSandbox('manager').belowMinimumReportHtml(orders), '');
  assert.match(html, /\$\{isOwner && typeof belowMinimumReportHtml === 'function' \? belowMinimumReportHtml\(orders\) : ''\}/, 'the report is on the owner\'s «Отчёты»');
});

// Owner, 2026-12-18: «из этих 40 проектов он продал меньше прайса вот столько, то есть маржинальность.
// KPI будет привязываться именно к чистой прибыли, а не к валам».
test('the owner sees each manager\'s month: project profit, margin, how many sold under the minimum and by how much', () => {
  const ctx = statsSandbox();
  const revenue: Record<string, number> = { a: 760, b: 500, c: 300, d: 0 };
  const profit: Record<string, number> = { a: 300, b: 200, c: 100, d: 0 };
  Object.assign(ctx, {
    state: {}, render: () => {},
    orderRevenue: (o: any) => revenue[o.id], orderGrossProfitForCommission: (o: any) => profit[o.id],
  });
  vm.runInContext(['managerResultsMonthKey', 'managerResultsDate', 'managerResultsRows', 'managerResultsReportHtml'].map(n => fn(stages, n)).join('')
    + html.slice(html.indexOf('const CRM_PERIOD_UNITS'), html.indexOf('function renderPaymentsDue()')), ctx);
  const orders = [
    { id: 'a', managerId: 'm1', complexity: 'standard', paidAt: '2026-12-05T18:00:00' },
    { id: 'b', managerId: 'm1', complexity: 'standard', createdAt: '2026-12-10T18:00:00' }, // not paid yet: its created month
    { id: 'c', managerId: 'm1', complexity: 'standard', createdAt: '2026-12-01T10:00:00', paidAt: '2027-01-03T10:00:00' }, // paid in January
    { id: 'd', managerId: 'm1', complexity: 'standard', createdAt: '2026-12-02T10:00:00' }, // no price yet
  ];
  const [row] = ctx.managerResultsRows(orders, '2026-12');
  assert.equal(row.name, 'Даниил');
  assert.equal(row.projects, 2);
  assert.equal(row.revenue, 1260);
  assert.equal(row.profit, 500, 'KPI is project profit, not revenue');
  assert.equal(row.marginPct, 39.7);
  assert.equal(row.below, 1);
  assert.equal(row.shortfall, 250);
  assert.equal(row.profitAtMinimum, 750);
  assert.equal(row.marginPctAtMinimum, 49.7);
  // The report opens on the month it was left on, counted from today.
  const today = new Date();
  const back = (2026 - today.getFullYear()) * 12 + 11 - today.getMonth();
  ctx.crmPeriodKeep('manager-results', 'month', back);
  const out = ctx.managerResultsReportHtml(orders);
  assert.match(out, /Результаты менеджеров/);
  assert.match(out, /от прибыли проекта, а не от выручки/);
  assert.match(out, />1 из 2</);
  assert.match(out, />\$250</);
  assert.match(out, /\$750 · 49\.7%/);
  // Codex review: a window line's price carries the complexity coefficient, so the money it misses does too.
  ctx.db.settings.complexityCoefs.hard = 1.5;
  const [hard] = ctx.managerResultsRows([{ ...orders[0], complexity: 'hard' }], '2026-12');
  // $600 for 100 sq ft at ×1.5 is a $4 base rate: $4 under the $8 minimum on 100 sq ft is $400 before the coefficient.
  const [windows] = ctx.projectBelowMinimumLines({ id: 'a', complexity: 'hard' });
  assert.equal(windows.shortfall, 400, 'the per-unit marker stays before the coefficient');
  assert.equal(windows.revenueGap, 600, 'the project would have had $400 × 1.5 more');
  assert.equal(hard.shortfall, 650, '$600 on the windows + $50 on the zone');
  assert.equal(hard.profitAtMinimum, 950);
  assert.match(out, /data-rp-period="manager-results"/);
  assert.match(out, /Декабрь 2026/);
  ctx.crmPeriodKeep('manager-results', 'month', back + 1);
  assert.match(ctx.managerResultsReportHtml(orders), /Январь 2027/);
  ctx.crmPeriodKeep('manager-results', 'all', 0);
  assert.match(ctx.managerResultsReportHtml(orders), />1 из 3</, '«Всё» takes both months');
  assert.equal(ctx.managerResultsRows(orders, '2027-01')[0].projects, 1);
  const asManager = statsSandbox('manager');
  vm.runInContext(fn(stages, 'managerResultsReportHtml'), asManager);
  assert.equal(asManager.managerResultsReportHtml(orders), '', 'a manager does not see the others');
  assert.match(html, /\$\{isOwner && typeof managerResultsReportHtml === 'function' \? managerResultsReportHtml\(orders\) : ''\}/, 'the report is on the owner\'s «Отчёты»');
});

function depositSandbox(o: any, typed: string, role = 'owner') {
  const calls: string[] = [];
  const ctx: any = {
    calls, state: { currentUserId: 'm1' }, CLOSED_PROJECT_STATUSES: ['completed'], PAYMENT_METHODS: [{ id: 'zelle', label: 'Zelle' }, { id: 'cash', label: 'Наличные' }],
    getOrder: (id: string) => (id === o.id ? o : null), currentUser: () => ({ role }), orderUserCanSeeMoney: () => true,
    document: { getElementById: (id: string) => ({ [`running-deposit-${o.id}`]: { value: typed }, [`running-deposit-method-${o.id}`]: { value: 'cash' } } as any)[id] || null },
    alert: (m: string) => calls.push('alert:' + m), save: () => calls.push('save'), render: () => calls.push('render'),
    fmtMoney: (n: number) => `$${n}`, academyEsc: (v: unknown) => String(v), uid: () => 'x', paymentLocalDate: () => '2026-12-17',
    cloudStatus: (m: string) => calls.push('status:' + m),
  };
  vm.createContext(ctx);
  vm.runInContext(['orderPayments', 'orderPaidTotal', 'syncOrderPaid', 'addOrderPayment', 'markOrderDepositReceived'].map(n => fn(html, n)).join('') + ['projectEnteredRetroactively', 'projectMoneyOpen', 'projectRunningDepositHtml', 'projectRecordRunningDeposit', 'projectTakesCashAdvance'].map(n => fn(stages, n)).join(''), ctx);
  return ctx;
}

test('a project moved from the old system: the owner types the deposit sum in the card row; it becomes a payment and the deposit is marked', () => {
  const o: any = { id: 'o', status: 'installation_scheduled', timeline: [], _imported: true };
  const ctx = depositSandbox(o, '1500');
  const row = ctx.projectRunningDepositHtml(o, { canManage: true, money: true });
  assert.match(row, /Аванс уже получен\? Впишите сумму/);
  assert.match(row, /onclick="projectRecordRunningDeposit\('o'\)">Аванс получен</);
  assert.equal(ctx.projectRecordRunningDeposit('o'), true);
  assert.equal(o.payments.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify([o.payments[0].amount, o.payments[0].method, o.payments[0].note])), [1500, 'cash', 'Аванс']);
  assert.equal(o.paid, 1500);
  assert.equal(o.depositReceived, true);
  assert.match(o.timeline.at(-1).note, /Аванс \$1500/);
  assert.equal(ctx.projectRunningDepositHtml(o, { canManage: true, money: true }), '', 'the row goes once the deposit is in');
  assert.equal(ctx.projectRecordRunningDeposit('o'), false, 'not recorded twice');
  assert.equal(o.payments.length, 1);
});

test('the deposit row asks for a sum and stays away from closed projects, history entries and the KP step', () => {
  const o: any = { id: 'o', status: 'new', _imported: true };
  const empty = depositSandbox(o, '');
  assert.equal(empty.projectRecordRunningDeposit('o'), false);
  assert.ok(empty.calls.includes('alert:Впишите сумму аванса.'));
  assert.equal(o.payments, undefined);
  for (const other of [{ status: 'completed' }, { status: 'new', quickEntry: true }, { status: 'new', quickEntryDraft: true }, { status: 'proposal_accepted' }, { status: 'new', paymentTerms: 'after_completion' }]) {
    const p: any = { id: 'p', _imported: true, ...other };
    assert.equal(depositSandbox(p, '10').projectRunningDepositHtml(p, { canManage: true, money: true }), '', JSON.stringify(other));
  }
  assert.equal(depositSandbox(o, '10').projectRunningDepositHtml(o, { canManage: false, money: true }), '', 'only who manages the project');
  assert.match(stages, /\$\{projectRunningDepositHtml\(o, \{ canManage, money \}\)\}/, 'the row is in the project card');
});

// Owner, 2026-12-26: «ручной ввод аванса тоже не нужен, это касалось заказов, которые мы переносили… возможно, он оплатил кэшем, тогда мы это пишем».
test('an ordinary project has no typed deposit row; cash goes through the payment window', () => {
  const o: any = { id: 'o', status: 'installation_scheduled', timeline: [] };
  const ctx = depositSandbox(o, '1500');
  const rights = { canManage: true, money: true };
  assert.equal(ctx.projectRunningDepositHtml(o, rights), '');
  assert.equal(ctx.projectRecordRunningDeposit('o'), false);
  assert.equal(o.payments, undefined);
  assert.equal(ctx.projectTakesCashAdvance(o, rights), true);
  for (const other of [{ depositReceived: true }, { _imported: true }, { historyMode: true }, { status: 'completed' }, { status: 'cancelled' }, { paymentTerms: 'after_completion' }]) {
    assert.equal(ctx.projectTakesCashAdvance({ ...o, ...other }, rights), false, JSON.stringify(other));
  }
  assert.equal(ctx.projectTakesCashAdvance(o, { canManage: false, money: true }), false);
  assert.match(stages, /openPaymentModal\('\$\{o\.id\}', \{ kind: 'deposit', method: 'cash' \}\)/, 'the same window as «+ Поступление»');
});

// Owner, 2026-12-28: «ручной режим у меня должен быть, у менеджеров его не должно быть».
test('a manager has no typed deposit, on a moved project either', () => {
  const o: any = { id: 'o', status: 'installation_scheduled', timeline: [], _imported: true };
  const ctx = depositSandbox(o, '1500', 'manager');
  assert.equal(ctx.projectRunningDepositHtml(o, { canManage: true, money: true }), '');
  assert.equal(ctx.projectRecordRunningDeposit('o'), false);
  assert.equal(o.payments, undefined);
  const set = fn(stages, 'historySetField');
  assert.ok(set.indexOf("if (!draft && currentUser()?.role !== 'owner') return;") > 0, 'nor the paid sum of a past job already added');
});

// Owner, 2026-12-28: «все действия по авансу — это после того, когда клиент сделал approve… это жёсткое правило».
test('no cash is taken while the КП waits for the client; his signature opens it', () => {
  const rights = { canManage: true, money: true };
  for (const status of ['new', 'consultation_scheduled', 'measurement_scheduled', 'measurement_done', 'proposal_sent']) {
    const o: any = { id: 'o', status };
    const ctx = depositSandbox(o, '');
    assert.equal(ctx.projectTakesCashAdvance(o, rights), false, status);
    assert.equal(ctx.projectMoneyOpen(o), false, status);
    assert.equal(ctx.projectMoneyOpen({ ...o, kpOnline: { signedAt: '2026-12-28T10:00:00Z' } }), true, status);
    assert.equal(ctx.projectMoneyOpen({ ...o, historyMode: true }), true, 'entered after the fact');
  }
  const ctx = depositSandbox({ id: 'o', status: 'proposal_accepted' }, '');
  assert.equal(ctx.projectTakesCashAdvance({ id: 'o', status: 'proposal_accepted' }, rights), true);
  assert.equal(ctx.projectMoneyOpen({ status: 'cancelled' }), false, 'a cancelled deal the client never accepted');
  assert.equal(ctx.projectMoneyOpen({ status: 'cancelled', paid: 500 }), true);
});
