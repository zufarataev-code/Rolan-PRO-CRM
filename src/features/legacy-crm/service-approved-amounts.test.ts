import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { protectServiceApprovedAmounts } from './service-scope-approvals';

// P0 round 8 (Codex review 7, blocker 4): the server accepted a change of
// serviceApprovedAmounts from a manager who is not responsible for the project ($300 → $0).
type Row = Record<string, any>;
const SCOPE = '[{"id":"q1","qty":30}]';
function world(extra: Row = {}): { current: Row; next: Row } {
  const order: Row = {
    id: 'o', status: 'installation_scheduled', managerId: 'm1', projectEstimateApprovedAt: null,
    serviceScopeApprovals: [{ serviceId: 'line:q1', scope: SCOPE, approvedAt: '2026-12-01T10:00:00.000Z', source: 'accepted_proposal' }],
    serviceApprovedAmounts: { 'line:q1': { amount: 300, scope: SCOPE, at: '2026-12-01T10:00:00.000Z', source: 'accepted_proposal' } },
    ...extra,
  };
  const current = { orders: [order] };
  return { current, next: structuredClone(current) };
}
const amount = (payload: Row) => payload.orders[0].serviceApprovedAmounts?.['line:q1']?.amount;

test('round 8: a manager not responsible for the project cannot replace the approved $300 with $0', () => {
  const { current, next } = world();
  next.orders[0].serviceApprovedAmounts['line:q1'].amount = 0;
  protectServiceApprovedAmounts(current, next, false, ['m2']);
  assert.equal(amount(next), 300);
  // Nor delete it, nor add a record.
  const other = world();
  delete other.next.orders[0].serviceApprovedAmounts;
  protectServiceApprovedAmounts(other.current, other.next, false, ['m2']);
  assert.equal(amount(other.next), 300);
});

test('round 8: the responsible manager cannot lower or zero a frozen amount without an approval', () => {
  for (const value of [0, 120, 900]) {
    const { current, next } = world();
    next.orders[0].serviceApprovedAmounts['line:q1'].amount = value;
    protectServiceApprovedAmounts(current, next, false, ['m1']);
    assert.equal(amount(next), 300, String(value));
  }
  const { current, next } = world();
  delete next.orders[0].serviceApprovedAmounts['line:q1'];
  protectServiceApprovedAmounts(current, next, false, ['m1']);
  assert.equal(amount(next), 300, 'a record is not deleted');
  // A record for a volume the server never approved is not taken.
  const stray = world();
  stray.next.orders[0].serviceApprovedAmounts['line:z'] = { amount: 999, scope: '[]' };
  protectServiceApprovedAmounts(stray.current, stray.next, false, ['m1']);
  assert.equal(stray.next.orders[0].serviceApprovedAmounts['line:z'], undefined);
});

test('round 8: the responsible manager freezes the amount of a volume the server approved, once', () => {
  const NEW = '[{"id":"q1","qty":40}]';
  const { current, next } = world();
  // The server approved 40 sq ft in an earlier save; this save freezes $400 for it.
  current.orders[0].serviceScopeApprovals = [{ serviceId: 'line:q1', scope: NEW, approvedAt: '2026-12-06T10:00:00.000Z', source: 'client_change_order' }];
  next.orders[0].serviceScopeApprovals = structuredClone(current.orders[0].serviceScopeApprovals);
  next.orders[0].serviceApprovedAmounts['line:q1'] = { amount: 400, scope: NEW, source: 'client_change_order' };
  protectServiceApprovedAmounts(current, next, false, ['m1']);
  assert.equal(amount(next), 400);
  // A second change for the same volume is not taken…
  const again = { orders: [structuredClone(next.orders[0])] };
  const later = structuredClone(again);
  later.orders[0].serviceApprovedAmounts['line:q1'].amount = 10;
  protectServiceApprovedAmounts(again, later, false, ['m1']);
  assert.equal(amount(later), 400);
  // …unless the calculation is confirmed in the same save («Подтвердить расчёт»).
  later.orders[0].serviceApprovedAmounts['line:q1'].amount = 500;
  later.orders[0].projectEstimateApprovedAt = '2026-12-06T11:00:00.000Z';
  protectServiceApprovedAmounts(again, later, false, ['m1']);
  assert.equal(amount(later), 500);
  // The removal of a service is frozen as $0 at the empty volume.
  const removal = world();
  removal.current.orders[0].serviceScopeApprovals.push({ serviceId: 'line:q1', scope: '[]', approvedAt: '2026-12-06T12:00:00.000Z' });
  removal.next.orders[0].serviceScopeApprovals = structuredClone(removal.current.orders[0].serviceScopeApprovals);
  removal.next.orders[0].serviceApprovedAmounts['line:q1'] = { amount: 0, scope: '[]' };
  protectServiceApprovedAmounts(removal.current, removal.next, false, ['m1']);
  assert.equal(amount(removal.next), 0);
});

test('round 8: «КП принято» in the save, the owner, and an unchanged record pass', () => {
  const { current, next } = world({ status: 'proposal_sent' });
  next.orders[0].status = 'proposal_accepted';
  next.orders[0].serviceApprovedAmounts = { 'line:q1': { amount: 280, scope: SCOPE, source: 'signed_proposal' } };
  protectServiceApprovedAmounts(current, next, false, ['m1']);
  assert.equal(amount(next), 280);
  const owner = world();
  owner.next.orders[0].serviceApprovedAmounts['line:q1'].amount = 0;
  protectServiceApprovedAmounts(owner.current, owner.next, true, []);
  assert.equal(amount(owner.next), 0, 'the owner may edit');
  const same = world();
  same.next.orders[0].serviceApprovedAmounts['line:q1'].name = 'Black';
  protectServiceApprovedAmounts(same.current, same.next, false, ['m2']);
  assert.equal(amount(same.next), 300);
  // A new project (nothing stored yet) is not touched.
  const fresh = { orders: [] as Row[] };
  const created = { orders: [{ id: 'n', managerId: 'm1', serviceApprovedAmounts: { 'line:a': { amount: 5, scope: '[]' } } }] };
  protectServiceApprovedAmounts(fresh, created, false, ['m2']);
  assert.equal(created.orders[0].serviceApprovedAmounts['line:a'].amount, 5);
});

test('round 8: the state save applies the rule after the server\'s approvals, in the testing mode too', () => {
  const route = readFileSync('app/api/v1/legacy-crm/state/route.ts', 'utf8');
  const approvals = route.indexOf('if (rule(scopeError)) return refuseSave("invalid_service_approval"');
  const protect = route.indexOf('protectServiceApprovedAmounts(currentWorkspace.payload as Record<string, unknown>, nextPayload as Record<string, unknown>, isOwner, managerLegacyIds);');
  assert.ok(approvals > 0 && protect > approvals, 'right after prepareServiceScopeApprovals');
  assert.doesNotMatch(route.slice(protect - 20, protect), /rule\(/, 'not switched off by the testing mode');
});
