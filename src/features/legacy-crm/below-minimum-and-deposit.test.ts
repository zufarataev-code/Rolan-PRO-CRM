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

function depositSandbox(o: any, typed: string) {
  const calls: string[] = [];
  const ctx: any = {
    calls, state: { currentUserId: 'm1' }, CLOSED_PROJECT_STATUSES: ['completed'], PAYMENT_METHODS: [{ id: 'zelle', label: 'Zelle' }, { id: 'cash', label: 'Наличные' }],
    getOrder: (id: string) => (id === o.id ? o : null), currentUser: () => ({ role: 'manager' }), orderUserCanSeeMoney: () => true,
    document: { getElementById: (id: string) => ({ [`running-deposit-${o.id}`]: { value: typed }, [`running-deposit-method-${o.id}`]: { value: 'cash' } } as any)[id] || null },
    alert: (m: string) => calls.push('alert:' + m), save: () => calls.push('save'), render: () => calls.push('render'),
    fmtMoney: (n: number) => `$${n}`, academyEsc: (v: unknown) => String(v), uid: () => 'x', paymentLocalDate: () => '2026-12-17',
    cloudStatus: (m: string) => calls.push('status:' + m),
  };
  vm.createContext(ctx);
  vm.runInContext(['orderPayments', 'orderPaidTotal', 'syncOrderPaid', 'addOrderPayment', 'markOrderDepositReceived'].map(n => fn(html, n)).join('') + ['projectRunningDepositHtml', 'projectRecordRunningDeposit'].map(n => fn(stages, n)).join(''), ctx);
  return ctx;
}

test('a running project: the manager types the deposit sum in the card row; it becomes a payment and the deposit is marked', () => {
  const o: any = { id: 'o', status: 'installation_scheduled', timeline: [] };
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
  const o: any = { id: 'o', status: 'new' };
  const empty = depositSandbox(o, '');
  assert.equal(empty.projectRecordRunningDeposit('o'), false);
  assert.ok(empty.calls.includes('alert:Впишите сумму аванса.'));
  assert.equal(o.payments, undefined);
  for (const other of [{ status: 'completed' }, { status: 'new', quickEntry: true }, { status: 'new', quickEntryDraft: true }, { status: 'proposal_accepted' }, { status: 'new', paymentTerms: 'after_completion' }]) {
    const p: any = { id: 'p', ...other };
    assert.equal(depositSandbox(p, '10').projectRunningDepositHtml(p, { canManage: true, money: true }), '', JSON.stringify(other));
  }
  assert.equal(depositSandbox(o, '10').projectRunningDepositHtml(o, { canManage: false, money: true }), '', 'only who manages the project');
  assert.match(stages, /\$\{projectRunningDepositHtml\(o, \{ canManage, money \}\)\}/, 'the row is in the project card');
});
