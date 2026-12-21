import assert from 'node:assert/strict';
import test from 'node:test';

import { prepareServiceSolutions } from './service-solutions';

type Row = Record<string, any>;

// Owner, 2026-12-21: «если я пишу услуги, за что платим, то они должны отображаться». «+ Услуга» saves a blank
// per-sq-ft line; picking электромонтаж (no sizes) must turn it into a quantity line, not a film line.
function workspace(line: Row): Row {
  return {
    settings: {
      serviceOfferings: [
        { id: 'smart95', direction: 'smart', name: 'Smart 95', unit: 'sqft', pricePerSqft: 80, installerRatePerSqft: 5 },
        { id: 'electro', direction: 'smart', name: 'Электромонтаж', unit: 'piece', pricePerSqft: 500, installerRatePerSqft: 300 },
      ],
    },
    orders: [{ id: 'o1', serviceType: 'smart_film', quickEntry: true, extraServices: [line] }],
  };
}

const blank = { id: 'l1', quickProjectLine: true, serviceType: 'smart_film', offeringId: '', unit: 'sqft', qty: 0, unitPrice: 0, price: 0 };

test('a blank quick line becomes a quantity line when a service with no sizes is picked', () => {
  const current = workspace(blank);
  const next = workspace({ id: 'l1', type: 'offering', serviceType: 'smart_film', offeringId: 'electro', unit: 'piece', qty: 1, unitPrice: 0, price: 0 });
  assert.equal(prepareServiceSolutions(current, next, true), null);
  const line = next.orders[0].extraServices[0];
  assert.equal(line.quickProjectLine, undefined);
  assert.equal(line.type, 'offering');
  assert.equal(line.unit, 'piece');
});

test('a line already stuck as per sq ft on a service with no sizes can be repaired', () => {
  const current = workspace({ ...blank, offeringId: 'electro', qty: 1, price: 500 });
  const next = workspace({ id: 'l1', type: 'offering', serviceType: 'smart_film', offeringId: 'electro', unit: 'piece', qty: 1, unitPrice: 0, price: 0 });
  assert.equal(prepareServiceSolutions(current, next, true), null);
  const line = next.orders[0].extraServices[0];
  assert.equal(line.quickProjectLine, undefined);
  assert.equal(line.unit, 'piece');
});

test('a film line stays per sq ft', () => {
  const current = workspace({ ...blank, offeringId: 'smart95', qty: 50, price: 4000 });
  const next = workspace({ ...blank, offeringId: 'smart95', qty: 50, price: 4000 });
  delete next.orders[0].extraServices[0].quickProjectLine;
  assert.equal(prepareServiceSolutions(current, next, true), null);
  assert.equal(next.orders[0].extraServices[0].quickProjectLine, true);
});
