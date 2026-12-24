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

// Round 9 (Codex review 8, blocker 1): quick line → windows (approved later) → windows deleted.
test('round 9: re-confirming the old quick line after its windows were removed refreshes its approval', async () => {
  const { prepareServiceScopeApprovals, scopeApprovalStaleBySibling } = await import('./service-scope-approvals');
  const { serviceGroupScope } = await import('./service-solutions');
  const line = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', price: 300 };
  const order: Row = { id: 'o', status: 'installation_scheduled', managerId: 'm1', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [] }] }, extraServices: [line] };
  const scope = serviceGroupScope(order, 'line:q1');
  order.serviceScopeApprovals = [
    { serviceId: 'line:q1', scope, approvedAt: '2026-12-01T10:00:00.000Z', source: 'accepted_proposal' },
    { serviceId: 'offering:black', scope: '[{"id":"w1","roomId":"r"}]', approvedAt: '2026-12-06T10:00:00.000Z', source: 'client_change_order' },
  ];
  assert.equal(scopeApprovalStaleBySibling(order, 'line:q1', order.serviceScopeApprovals), true);
  const current = { orders: [order] };
  const next = structuredClone(current);
  next.orders[0].serviceScopeApprovals.push({ serviceId: 'line:q1', requestApproval: true, expectedScope: scope, note: '07.12 клиент согласовал' });
  next.orders[0].serviceApprovedAmounts = { 'line:q1': { amount: 300, scope, source: 'client_change_order' } };
  assert.equal(prepareServiceScopeApprovals(current, next, false, ['m1'], 'm1'), null);
  const approvals = next.orders[0].serviceScopeApprovals;
  assert.equal(approvals.filter((a: Row) => a.serviceId === 'line:q1').length, 1, 'still one record');
  const refreshed = approvals.find((a: Row) => a.serviceId === 'line:q1');
  assert.equal(refreshed.source, 'client_change_order');
  assert.ok(refreshed.approvedAt > '2026-12-06T10:00:00.000Z');
  assert.equal(scopeApprovalStaleBySibling(next.orders[0], 'line:q1', approvals), false);
  // A removal already confirmed («[]») does not make the quick line stale.
  order.serviceScopeApprovals[1].scope = '[]';
  assert.equal(scopeApprovalStaleBySibling(order, 'line:q1', order.serviceScopeApprovals), false);
});

// Round 10 (Codex review 9, blocker 1): the reactivated quick line is not approved on the server
// either — no install stage moves before the client's new confirmation.
test('round 10: the old quick line active again after its windows were removed waits for the client on the server too', async () => {
  const { prepareServiceScopeApprovals, serviceScopeApproved } = await import('./service-scope-approvals');
  const { prepareProductionStages } = await import('./production-stages');
  const { serviceGroupScope } = await import('./service-solutions');
  const line = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', price: 300 };
  const order: Row = { id: 'o', status: 'installation_scheduled', managerId: 'm1', serviceType: 'solar_film', measurements: { rooms: [{ id: 'r', windows: [] }] }, extraServices: [line] };
  const scope = serviceGroupScope(order, 'line:q1');
  order.serviceScopeApprovals = [
    { serviceId: 'line:q1', scope, approvedAt: '2026-12-01T10:00:00.000Z', source: 'accepted_proposal' },
    { serviceId: 'offering:black', scope: '[{"id":"w1","roomId":"r"}]', approvedAt: '2026-12-06T10:00:00.000Z', source: 'client_change_order' },
  ];
  order.serviceApprovedAmounts = { 'line:q1': { amount: 300, scope }, 'offering:black': { amount: 400, scope: '[{"id":"w1","roomId":"r"}]' } };
  assert.equal(serviceScopeApproved(order, 'line:q1'), false, 'the windows approved later are what the client agreed to');
  const payload = (o: Row) => ({ users: [{ id: 'm1', role: 'manager' }, { id: 'i1', role: 'installer' }], orders: [o] });
  const stage = { id: 's1', serviceId: 'line:q1', title: 'Монтаж', startsAt: '2026-12-08T16:00:00Z', endsAt: '2026-12-08T22:00:00Z', installerIds: ['i1'], responsibleId: 'i1', contractors: [], laborSharePct: 100, status: 'planned' };
  const before = payload(structuredClone(order));
  const started = payload({ ...structuredClone(order), productionStages: [{ ...stage, status: 'in_progress' }] });
  assert.match(prepareProductionStages(before, started, false, ['m1']) || '', /Сначала согласуйте/);
  // The client's new confirmation (with the agreed amount) refreshes the record: the line is approved.
  const next = { orders: [structuredClone(order)] };
  next.orders[0].serviceScopeApprovals.push({ serviceId: 'line:q1', requestApproval: true, expectedScope: scope, note: '07.12 клиент согласовал' });
  assert.equal(prepareServiceScopeApprovals({ orders: [order] }, next, false, ['m1'], 'm1'), null);
  assert.equal(serviceScopeApproved(next.orders[0], 'line:q1'), true);
  const after = payload(structuredClone(next.orders[0]));
  const startedAfter = payload({ ...structuredClone(next.orders[0]), productionStages: [{ ...stage, status: 'in_progress' }] });
  assert.equal(prepareProductionStages(after, startedAfter, false, ['m1']), null);
});

// Round 10 (Codex review 9, blocker 5): the client confirms the same volume again (after its
// windows were removed) at a new agreed amount — the server stores that amount and returns it.
test('round 10: re-approving the same volume at the new agreed $350 stores $350; without an approval the manager cannot raise it', async () => {
  const { prepareServiceScopeApprovals } = await import('./service-scope-approvals');
  const { serviceGroupScope } = await import('./service-solutions');
  const line = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', offeringId: 'black', qty: 30, unit: 'sqft', price: 350 };
  const order: Row = { id: 'o', managerId: 'm', status: 'installation_scheduled', extraServices: [line], measurements: { rooms: [] } };
  const scope = serviceGroupScope(order, 'line:q1');
  order.serviceScopeApprovals = [
    { serviceId: 'line:q1', scope, approvedAt: '2026-12-01T00:00:00.000Z', source: 'accepted_proposal' },
    { serviceId: 'offering:black', scope: '[{"id":"w","roomId":"r"}]', approvedAt: '2026-12-02T00:00:00.000Z', source: 'client_change_order' },
  ];
  order.serviceApprovedAmounts = { 'line:q1': { scope, amount: 300 } };
  const current = { orders: [order] };
  // Codex's scenario: the request and the new amount in one save.
  const next = structuredClone(current);
  next.orders[0].serviceScopeApprovals.push({ serviceId: 'line:q1', requestApproval: true, expectedScope: scope, note: 'Клиент согласовал' });
  next.orders[0].serviceApprovedAmounts['line:q1'].amount = 350;
  assert.equal(prepareServiceScopeApprovals(current, next, false, ['m'], 'm'), null);
  protectServiceApprovedAmounts(current, next, false, ['m']);
  assert.equal(next.orders[0].serviceScopeApprovals.find((a: Row) => a.serviceId === 'line:q1').source, 'client_change_order');
  assert.equal(next.orders[0].serviceApprovedAmounts['line:q1'].amount, 350, 'the new agreed amount, not the old $300');
  // The same raise without the client's approval in this save: the stored $300 stays.
  const raise = structuredClone(current);
  raise.orders[0].serviceApprovedAmounts['line:q1'].amount = 350;
  assert.equal(prepareServiceScopeApprovals(current, raise, false, ['m'], 'm'), null);
  protectServiceApprovedAmounts(current, raise, false, ['m']);
  assert.equal(raise.orders[0].serviceApprovedAmounts['line:q1'].amount, 300);
  // A forged «approval» entry (not written by the server in this save) does not unlock it: the
  // server rebuilds the approvals from its own copy first.
  const forged = structuredClone(current);
  forged.orders[0].serviceScopeApprovals.push({ serviceId: 'line:q1', scope, approvedAt: '2026-12-07T00:00:00.000Z', source: 'client_change_order' });
  forged.orders[0].serviceApprovedAmounts['line:q1'].amount = 350;
  assert.equal(prepareServiceScopeApprovals(current, forged, false, ['m'], 'm'), null);
  protectServiceApprovedAmounts(current, forged, false, ['m']);
  assert.equal(forged.orders[0].serviceApprovedAmounts['line:q1'].amount, 300);
  // Another manager's approval request is refused; the amount stays.
  const other = structuredClone(next); other.orders[0].serviceApprovedAmounts['line:q1'].amount = 999;
  protectServiceApprovedAmounts(current, other, false, ['someone']);
  assert.equal(other.orders[0].serviceApprovedAmounts['line:q1'].amount, 300);
});

test('round 10: the save answer returns the stored approved amounts to the owner and the manager, and the browser applies them', () => {
  const route = readFileSync('app/api/v1/legacy-crm/state/route.ts', 'utf8');
  assert.match(route, /\.\.\.\(isPrivileged \? \{ serviceApprovedAmounts: order\.serviceApprovedAmounts \?\? null \} : \{\}\)/);
  const browser = readFileSync('private/legacy/production-stages.js', 'utf8');
  assert.match(browser, /hasOwnProperty\.call\(update, 'serviceApprovedAmounts'\)\) fields\.serviceApprovedAmounts = update\.serviceApprovedAmounts/);
});

// Round 9 (Codex review 8, blocker 5): the volume and its agreed amount arrive in one save.
test('round 9: a manager\'s scope approval is accepted only together with the amount of that volume', async () => {
  const { prepareServiceScopeApprovals } = await import('./service-scope-approvals');
  const { serviceGroupScope } = await import('./service-solutions');
  const line = { id: 'q1', quickProjectLine: true, measurementMode: 'quick', serviceType: 'solar_film', offeringId: 'black', qty: 30, unit: 'sqft', price: 300 };
  const base: Row = { id: 'o', status: 'installation_scheduled', managerId: 'm1', serviceType: 'solar_film', measurements: { rooms: [] }, extraServices: [line] };
  const oldScope = serviceGroupScope(base, 'line:q1');
  base.serviceScopeApprovals = [{ serviceId: 'line:q1', scope: oldScope, approvedAt: '2026-12-01T10:00:00.000Z', source: 'accepted_proposal' }];
  base.serviceApprovedAmounts = { 'line:q1': { amount: 300, scope: oldScope, source: 'accepted_proposal' } };
  base.extraServices[0].qty = 40; base.extraServices[0].price = 400; // waits for the client
  const scope = serviceGroupScope(base, 'line:q1');
  const current = { orders: [base] };
  const ask = () => { const next = structuredClone(current); next.orders[0].serviceScopeApprovals.push({ serviceId: 'line:q1', requestApproval: true, expectedScope: scope, note: '07.12 клиент согласовал' }); return next; };
  // 1) Without the amount (an older tab): not approved, the browser is told to refresh.
  const bare = ask(); const refusals: Row[] = [];
  assert.equal(prepareServiceScopeApprovals(current, bare, false, ['m1'], 'm1', refusals as any), null);
  assert.deepEqual(refusals, [{ id: 'o', serviceId: 'line:q1', reason: 'stale_tab' }]);
  assert.equal(bare.orders[0].serviceScopeApprovals.some((a: Row) => a.scope === scope), false);
  // 2) With the amount in the same save: approved, and the amount is kept as the first freeze.
  const full = ask(); full.orders[0].serviceApprovedAmounts['line:q1'] = { amount: 400, scope, source: 'client_change_order' };
  assert.equal(prepareServiceScopeApprovals(current, full, false, ['m1'], 'm1'), null);
  assert.equal(full.orders[0].serviceScopeApprovals.some((a: Row) => a.serviceId === 'line:q1' && a.scope === scope), true);
  protectServiceApprovedAmounts(current, full, false, ['m1']);
  assert.deepEqual([full.orders[0].serviceApprovedAmounts['line:q1'].amount, full.orders[0].serviceApprovedAmounts['line:q1'].scope], [400, scope]);
  // An amount of another volume does not count.
  const wrong = ask(); wrong.orders[0].serviceApprovedAmounts['line:q1'] = { amount: 400, scope: '[{"id":"q1","qty":45}]' };
  assert.equal(prepareServiceScopeApprovals(current, wrong, false, ['m1'], 'm1'), null);
  assert.equal(wrong.orders[0].serviceScopeApprovals.some((a: Row) => a.scope === scope), false);
  // 3) The owner's approval is accepted as before.
  const owner = ask();
  assert.equal(prepareServiceScopeApprovals(current, owner, true, [], 'owner'), null);
  assert.equal(owner.orders[0].serviceScopeApprovals.some((a: Row) => a.scope === scope), true);
});

test('round 9: the browser sends the agreed amount in the same save as the approval request and restores it on refusal', () => {
  const src = readFileSync('private/legacy/production-stages.js', 'utf8');
  const a = src.indexOf('\nasync function projectApproveScope(');
  const body = src.slice(a, src.indexOf('\n}\n', a));
  const push = body.indexOf("o.serviceScopeApprovals.push({ serviceId: key, requestApproval: true, expectedScope, note });");
  const freeze = body.indexOf("projectFreezeApprovedAmount(o, key, expectedScope, amount, 'client_change_order', group.name);");
  const saveCall = body.indexOf('save();', push);
  assert.ok(push > 0 && freeze > push && saveCall > freeze, 'frozen before the save that carries the request');
  assert.match(body, /if \(amountBefore === undefined\) delete rest\[key\]; else rest\[key\] = amountBefore;/);
});
