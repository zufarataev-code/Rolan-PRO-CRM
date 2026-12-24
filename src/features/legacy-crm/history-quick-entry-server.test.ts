import assert from 'node:assert/strict';
import test from 'node:test';
import { prepareServiceSolutions } from './service-solutions';

// Owner, 2026-12-23: «строка "Итог проекта" не пишется, она заблокирована… менеджер… подтвердить оплату».
// The manager's typed total reaches the server as the services' prices; the payment method and the manager's
// confirmation are the draft's own fields. The owner-only manual total stays the owner's.
type Row = Record<string, any>;
const settings = { serviceOfferings: [{ id: 'a1', direction: 'smart', name: 'Smart', unit: 'sqft' }] };
const users = [{ id: 'manager-a', role: 'manager' }];

function workspace(): Row {
  return {
    settings, users,
    orders: [{
      id: 'draft', number: 'R-261223-1', managerId: 'manager-a', status: 'new',
      quickEntry: true, quickEntryDraft: true, serviceType: 'smart_film', offeringIds: ['a1'], offeringUnits: { a1: 'sqft' }, measurements: { rooms: [] },
      extraServices: [
        { id: 'l1', quickProjectLine: true, offeringId: 'a1', unit: 'sqft', qty: 161, price: 4100, serviceType: 'smart_film' },
        { id: 'l2', quickProjectLine: true, offeringId: 'a1', unit: 'sqft', qty: 53, price: 900, serviceType: 'smart_film' },
      ],
    }],
  };
}
const asManager = (current: Row, next: Row) => prepareServiceSolutions(current, next, false, ['manager-a']);

test("a manager's total (new service prices), payment method and confirmation on a draft are accepted", () => {
  const current = workspace();
  const next = structuredClone(current);
  next.orders[0].extraServices[0].price = 4920;
  next.orders[0].extraServices[1].price = 1080;
  next.orders[0].historyPaymentMethod = 'zelle';
  next.orders[0].historyPaymentConfirmedBy = 'manager-a';
  next.orders[0].historyPaymentConfirmedAt = '2026-12-24T10:00:00.000Z';
  next.orders[0].historyArchive = { shareCode: 'AB12', number: 'PO-77' };
  assert.equal(asManager(structuredClone(current), next), null);
});

test("the manual project total stays the owner's", () => {
  const current = workspace();
  const next = structuredClone(current);
  next.orders[0].manualProjectTotal = 6000;
  assert.equal(asManager(structuredClone(current), next), 'Итог проекта вручную может менять только владелец.');
});
