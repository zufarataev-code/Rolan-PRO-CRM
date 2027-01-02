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
  // Old TintWiz orders finished before December 2026: paid before this CRM (Owner, 2026-12-26).
  order('OLDNONE', 'installation_done', { _importSource: 'wiz', installationDoneAt: '2026-11-06T17:00:00.000Z' }),
  order('OLDPART', 'completed', { _importSource: 'wiz', paid: 200, installationAt: '2026-01-15' }),
  order('OLDMARKED', 'installation_done', { _importSource: 'wiz', installationDoneAt: '2026-10-30T17:00:00.000Z', oldOrderStillOwed: { at: '2026-12-26T10:00:00Z', by: 'owner' } }),
  // November 30, 23:30 in Los Angeles; half an hour later is December.
  order('LASTNIGHT', 'installation_done', { _importSource: 'wiz', installationDoneAt: '2026-12-01T07:30:00.000Z' }),
  order('DECEMBER', 'installation_done', { _importSource: 'wiz', installationDoneAt: '2026-12-01T08:00:00.000Z' }),
  // Not finished, or not an old TintWiz order: the usual rule.
  order('OLDPLANNED', 'installation_scheduled', { _importSource: 'wiz', installationAt: '2026-11-19' }),
  order('OWNOLD', 'installation_done', { installationDoneAt: '2026-11-06T17:00:00.000Z' }),
  order('MOVED', 'installation_done', { importedFrom: 'tintwiz', installationDoneAt: '2026-11-06T17:00:00.000Z' }),
];
const owing: Record<string, number> = { ACCEPTED: 1000, SIGNED: 1000, ADVANCE: 630, SCHEDULED: 1000, DONE: 1000, WIZPART: 400, WIZNONE: 1000,
  OLDMARKED: 1000, DECEMBER: 1000, OLDPLANNED: 1000, OWNOLD: 1000, MOVED: 1000 };
const settled = ['OLDNONE', 'OLDPART', 'LASTNIGHT'];

const names = ['orderIsHistoricalDraft', 'orderIncludedInFinancialReports', 'financialOrders', 'orderPayments', 'orderPaidTotal', 'orderAmountDue',
  'orderClientOwes', 'orderPaidBeforeCrm', 'orderDebt', 'orderNoDebtText', 'orderKanbanRevenue', 'orderKanbanDebt', 'renderPaymentsDue', 'renderOldPaidOrders',
  'setOldOrderStillOwed', 'getOrder', 'ensurePaidForStatus'];
const calls: string[] = [];
const context: any = vm.createContext({
  db: { orders: structuredClone(orders) },
  orderRevenue: (o: Row) => o.price, orderPrice: () => 0, currentUser: () => ({ role: 'owner' }), getClient: () => ({ name: 'Клиент' }),
  crmPeriodBar: (_section: string, opts: Row) => `<bar>${opts.count}</bar>`, crmPeriodRows: (_section: string, rows: Row[]) => rows,
  fmtMoney: (n: number) => `$${n}`, fmtDate: String, academyEsc: String, paymentMethodLabel: String,
  state: { currentUserId: 'owner' }, save: () => calls.push('save'), render: () => calls.push('render'), alert: (text: string) => calls.push(text),
  openPaymentModal: () => calls.push('payment window'),
});
vm.runInContext([html.match(/^const PROJECT_PROPOSAL_ACCEPTED_STATUSES = \[[\s\S]*?\];/m)![0], html.match(/^const OLD_ORDERS_PAID_BEFORE = .*$/m)![0], html.match(/^const PAID_PROJECT_STATUSES = .*$/m)![0], ...names.map(name => fn(html, name)), fn(stages, 'projectCardDebtLabel')].join('\n'), context);
const byId = (id: string) => context.db.orders.find((o: Row) => o.id === id);

test('a project is a debt only after the client agreed, paid an advance or has an installation', () => {
  for (const { id } of orders) {
    assert.equal(context.orderDebt(byId(id)), owing[id] ?? 0, id);
    if (id !== 'DRAFT') assert.equal(context.orderKanbanDebt(byId(id)), owing[id] ?? 0, `${id} on the board`);
  }
  assert.equal(context.orderDebt(null), 0);
});

test('«Ожидают оплаты» lists exactly the projects the money totals count', () => {
  const [page, old]: string[] = context.renderPaymentsDue().split('data-old-paid-orders');
  const listed = orders.map(o => o.id).filter(id => page.includes(`openOrder('${id}')`)).sort();
  assert.deepEqual(listed, Object.keys(owing).sort());
  assert.ok(page.includes(`$${Object.values(owing).reduce((sum, n) => sum + n, 0)}`), 'the total on top');
  assert.ok(page.includes(`<bar>${Object.keys(owing).length}</bar>`), 'the period buttons count the same projects');
  assert.ok(page.includes('$600') && page.includes('$400'), 'money kept only in o.paid is shown as received');
  assert.deepEqual(orders.map(o => o.id).filter(id => old.includes(`openOrder('${id}')`)), settled, 'the old paid orders stand apart, with nothing else');
});

test('an old TintWiz order is not a debt, and nothing about its money is written or recounted', () => {
  for (const id of settled) {
    const o = byId(id);
    assert.equal(context.orderNoDebtText(o, 'Оплачено полностью'), 'оплачен до CRM', id);
  }
  calls.length = 0;
  assert.equal(context.ensurePaidForStatus(byId('OLDNONE'), 'payment_received'), false, 'closing it would date the payment today');
  assert.match(calls.join(), /^Старый заказ, оплачен до CRM/, 'and no payment window opens');
  // The orders are exactly as they came: no payment, date, method or price was added.
  // (Reading the payments gives an order without any an empty list; that was so before.)
  const asSaved = (rows: Row[]) => JSON.parse(JSON.stringify(rows.map(o => ({ ...o, payments: o.payments?.length ? o.payments : undefined }))));
  assert.deepEqual(asSaved(context.db.orders), asSaved(orders));
  // Income, profit and payroll never ask this rule.
  for (const name of ['orderRevenue', 'orderPaidTotal', 'orderPSS', 'orderMargin', 'payrollSalaryAccruals', 'payrollPaidForPeriod', 'buildCashDashboard', 'buildProductPnL', 'buildMarketingRoi']) assert.doesNotMatch(fn(html, name), /orderPaidBeforeCrm|oldOrderStillOwed/, name);
  const users = [html, stages, models].flatMap(source => source.match(/orderPaidBeforeCrm\(/g) || []).length;
  // The owner summary reads the existing debt marker, never invents or persists a payment.
  const ownerCard = fn(stages, 'projectOwnerFinanceHtml');
  assert.match(ownerCard, /orderPaidBeforeCrm\(o\)/);
  assert.match(ownerCard, /orderDebt\(o\)/);
  assert.doesNotMatch(ownerCard, /(?:save|addPayment|syncOrderPaid)\(|o\.(?:paid|payments|paidAt)\s*=/);
  const pulse = fn(html, "projectOperationalPulseHtml");
  assert.match(pulse, /historical = typeof orderPaidBeforeCrm[\s\S]*?historical \? 'Оплачено до CRM'/);
  assert.doesNotMatch(pulse, /(?:save|addPayment|syncOrderPaid)\(|o\.(?:paid|payments|paidAt)\s*=/);
  const reference = fn(html, 'projectReferenceHeaderHtml');
  assert.match(reference, /historical = typeof orderPaidBeforeCrm[\s\S]*?historical \? 'Оплачено до CRM'/);
  assert.match(reference, /deposit = !historical/);
  assert.doesNotMatch(reference, /(?:save|addPayment|syncOrderPaid)\(|o\.(?:paid|payments|paidAt)\s*=/);
  const history = fn(stages, 'renderHistoricalProjectOverview');
  assert.match(history, /beforeCrm = orderPaidBeforeCrm\(o\)/);
  assert.match(history, /beforeCrm \? 'Оплачено до CRM'/);
  assert.doesNotMatch(history, /(?:save|addPayment|syncOrderPaid)\(|o\.(?:paid|payments|paidAt)\s*=/);
  assert.match(fn(models, 'crmShellMoneyDebt'), /paid > sum && !orderPaidBeforeCrm\(order\)/);
  assert.equal(users, 21, 'a new use of the rule needs a look: it may only touch debts or show the historical marker read-only');
});

test('the owner returns an old order to the debts and takes the mark off; others cannot', () => {
  calls.length = 0;
  const o = byId('OLDNONE');
  const money = JSON.stringify([o.price, o.paid, o.payments, o.paidAt]);
  context.setOldOrderStillOwed('OLDNONE', true);
  assert.equal(context.orderDebt(o), 1000);
  assert.deepEqual([o.oldOrderStillOwed.by, o.timeline.at(-1).key, calls.join()], ['owner', 'old_order_still_owed', 'save,render']);
  assert.match(context.renderPaymentsDue().split('data-old-paid-orders')[0], /setOldOrderStillOwed\('OLDNONE',false\)/);
  context.setOldOrderStillOwed('OLDNONE', false);
  assert.equal(context.orderDebt(o), 0);
  assert.equal(o.timeline.at(-1).key, 'old_order_paid_before');
  assert.equal(JSON.stringify([o.price, o.paid, o.payments, o.paidAt]), money);
  // Only an old TintWiz order takes the mark, and only from the owner.
  context.setOldOrderStillOwed('DONE', true);
  assert.equal(byId('DONE').oldOrderStillOwed, undefined);
  const owner = context.currentUser;
  context.currentUser = () => ({ role: 'manager' });
  context.setOldOrderStillOwed('OLDPART', true);
  assert.equal(byId('OLDPART').oldOrderStillOwed, undefined);
  assert.equal(context.renderOldPaidOrders(), '');
  context.currentUser = owner;
});

test('with no debts left the old paid orders are still there for the owner', () => {
  const all = context.db.orders;
  context.db.orders = all.filter((o: Row) => settled.includes(o.id));
  assert.match(context.renderPaymentsDue(), /долгов нет[\s\S]*data-old-paid-orders/);
  context.db.orders = all;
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
  assert.match(models, /debt: orderClientOwes\(o\) && !orderPaidBeforeCrm\(o\) \? Math\.max\(0, revenue - paid\) : 0/);
  // «Деньги» and «Главная» take the debt from this one function (owner, 2026-12-25).
  assert.match(fn(models, 'crmShellMoneyDebt'), /financialOrders\(crmShellOrders\(user\)\)[\s\S]*card\.debt\);[\s\S]*if \(!\(debt > 0\)\) continue/);
  assert.match(fn(html, 'orderCommunicationVars'), /orderClientOwes\(o\)/);
});
