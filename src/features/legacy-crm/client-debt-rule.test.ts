import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-26: the client has not approved, yet the CRM says we are waiting for the money. «Так не должно быть».
// The client owes once they accepted the КП, paid an advance, or the installation is scheduled or done.
type Row = Record<string, any>;
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const models = readFileSync('private/legacy/crm-shell-models.js', 'utf8');
const fn = (source: string, name: string) => {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return source.slice(start, source.indexOf('\n}', start) + 2);
};

const order = (id: string, status: string, extra: Row = {}): Row => ({ id, number: id, clientId: 'c', status, price: 1000, paid: 0, createdAt: '2026-12-20T18:00:00Z', ...extra });
const orders = [
  order('SENT', 'proposal_sent'),
  order('NEW', 'new'),
  // The estimate approved inside the company is not the client's yes.
  order('MEASURED', 'measurement_done', { projectEstimateApprovedAt: '2026-12-20', projectEstimateSnapshot: { revenue: 1000 } }),
  order('ACCEPTED', 'proposal_accepted'),
  order('SIGNED', 'proposal_sent', { kpOnline: { signedAt: '2026-12-21' } }),
  order('ADVANCE', 'measurement_done', { payments: [{ id: 'p', amount: 370, method: 'zelle', date: '2026-12-21' }], paid: 370 }),
  order('SCHEDULED', 'installation_scheduled'),
  order('DONE', 'installation_done'),
  // Went back after it was accepted and its new КП is not signed: only a leftover date.
  order('BACK', 'proposal_sent', { proposalAcceptedAt: '2026-12-10', kpOnline: { signedAt: null } }),
  // A date left in a project that is not on the installation stage is not a scheduled installation.
  order('DATE', 'proposal_sent', { installationAt: '2027-01-05' }),
  order('CANCELLED', 'cancelled', { paid: 200 }),
  order('LOST', 'lost'),
  // Brought over from TintWiz: the money is only in `o.paid`.
  order('WIZPAID', 'completed', { _importSource: 'wiz', paid: 1000 }),
  order('WIZPART', 'completed', { _importSource: 'wiz', paid: 600 }),
  order('WIZNONE', 'installation_done', { _importSource: 'wiz', paid: null }),
  order('DRAFT', 'installation_done', { quickEntryDraft: true }),
];
const owing: Record<string, number> = { ACCEPTED: 1000, SIGNED: 1000, ADVANCE: 630, SCHEDULED: 1000, DONE: 1000, WIZPART: 400, WIZNONE: 1000 };

const names = ['orderIsHistoricalDraft', 'orderIncludedInFinancialReports', 'financialOrders', 'orderPayments', 'orderPaidTotal', 'orderAmountDue',
  'orderClientOwes', 'orderDebt', 'orderNoDebtText', 'orderKanbanRevenue', 'orderKanbanDebt', 'renderPaymentsDue'];
const context: any = vm.createContext({
  db: { orders: structuredClone(orders) },
  orderRevenue: (o: Row) => o.price, orderPrice: () => 0, currentUser: () => ({ role: 'owner' }), getClient: () => ({ name: 'Клиент' }),
  crmPeriodBar: (_section: string, opts: Row) => `<bar>${opts.count}</bar>`, crmPeriodRows: (_section: string, rows: Row[]) => rows,
  fmtMoney: (n: number) => `$${n}`, fmtDate: String, academyEsc: String, paymentMethodLabel: String,
});
vm.runInContext([html.match(/^const PROJECT_PROPOSAL_ACCEPTED_STATUSES = \[[\s\S]*?\];/m)![0], ...names.map(name => fn(html, name)), fn(stages, 'projectCardDebtLabel')].join('\n'), context);
const byId = (id: string) => context.db.orders.find((o: Row) => o.id === id);

test('a project is a debt only after the client agreed, paid an advance or has an installation', () => {
  for (const { id } of orders) {
    assert.equal(context.orderDebt(byId(id)), owing[id] ?? 0, id);
    if (id !== 'DRAFT') assert.equal(context.orderKanbanDebt(byId(id)), owing[id] ?? 0, `${id} on the board`);
  }
  assert.equal(context.orderDebt(null), 0);
});

test('«Ожидают оплаты» lists exactly the projects the money totals count', () => {
  const page: string = context.renderPaymentsDue();
  const listed = orders.map(o => o.id).filter(id => page.includes(`openOrder('${id}')`)).sort();
  assert.deepEqual(listed, Object.keys(owing).sort());
  assert.ok(page.includes(`$${Object.values(owing).reduce((sum, n) => sum + n, 0)}`), 'the total on top');
  assert.ok(page.includes('<bar>7</bar>'), 'the period buttons count the same projects');
  assert.ok(page.includes('$600') && page.includes('$400'), 'money kept only in o.paid is shown as received');
});

test('a payment may still be taken before the client agrees, and the project is not called paid', () => {
  assert.equal(context.orderAmountDue(byId('SENT')), 1000);
  assert.equal(context.orderNoDebtText(byId('SENT'), 'Оплачено полностью'), 'клиент ещё не согласовал');
  assert.equal(context.orderNoDebtText(byId('WIZPAID'), 'Оплачено полностью'), 'Оплачено полностью');
  assert.equal(context.orderNoDebtText(byId('CANCELLED'), 'без долга'), 'проект отменён');
  assert.equal(context.projectCardDebtLabel({}, byId('SENT')), 'К оплате');
  assert.equal(context.projectCardDebtLabel({}, byId('ACCEPTED')), 'Остаток');
});

test('the shell card, the home list and «Деньги» use the same rule', () => {
  assert.match(models, /debt: orderClientOwes\(o\) \? Math\.max\(0, revenue - paid\) : 0/);
  // «Деньги» and «Главная» take the debt from this one function (owner, 2026-12-25).
  assert.match(fn(models, 'crmShellMoneyDebt'), /financialOrders\(crmShellOrders\(user\)\)[\s\S]*row\.card\.debt > 0\.01/);
  assert.match(fn(html, 'orderCommunicationVars'), /orderClientOwes\(o\)/);
});
