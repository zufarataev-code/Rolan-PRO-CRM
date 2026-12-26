import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { findRefusedProject } from './refused-project';
import { acceptsProposalForClient, CLIENT_ACCEPTS_PROPOSAL_TEXT, refuseManualProposalAcceptance } from './client-accepts-proposal';

// Owner, 2026-12-26: «когда КП на стадии у клиента, мы за него не можем принять — убери, только клиента;
// такая логика касалась, когда мы переносили проект задним числом».
const save = (before: Record<string, unknown>, after: Record<string, unknown>) =>
  refuseManualProposalAcceptance({ orders: [{ id: 'o', number: 'R-1', ...before }] }, { orders: [{ id: 'o', number: 'R-1', ...after }] });

test('a funnel project moved to «КП принято» or later by hand is refused for every role', () => {
  for (const from of ['proposal_sent', 'measurement_done', 'new']) {
    for (const to of ['proposal_accepted', 'installation_scheduled', 'completed']) {
      assert.equal(save({ status: from }, { status: to }), CLIENT_ACCEPTS_PROPOSAL_TEXT, `${from} → ${to}`);
    }
  }
});

test('the client\'s own signature or payment accepts it; a step back, a cancel or a new project is not checked', () => {
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_accepted', kpOnline: { signedAt: '2026-12-26T10:00:00Z' } }), null);
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_accepted', payments: [{ amount: 500 }] }), null);
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_accepted', depositReceived: true }), null);
  assert.equal(save({ status: 'proposal_sent' }, { status: 'measurement_done' }), null);
  assert.equal(save({ status: 'proposal_sent' }, { status: 'cancelled' }), null);
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_sent', notes: 'x' }), null);
  assert.equal(refuseManualProposalAcceptance({ orders: [] }, { orders: [{ id: 'n', status: 'completed' }] }), null, 'a new project');
});

test('projects already accepted stay as they are; a project entered after the fact keeps the manual step', () => {
  assert.equal(save({ status: 'proposal_accepted' }, { status: 'installation_scheduled' }), null);
  assert.equal(save({ status: 'installation_done' }, { status: 'completed' }), null);
  for (const flag of ['quickEntry', 'quickProjectImportedCompleted', 'historyMode', '_imported']) {
    assert.equal(save({ status: 'proposal_sent', [flag]: true }, { status: 'proposal_accepted', [flag]: true }), null, flag);
  }
  assert.equal(acceptsProposalForClient(undefined, { status: 'proposal_accepted' }), false);
});

test('the refusal names the one project, so the browser sets only its change aside', () => {
  const current = { orders: [{ id: 'a', number: 'R-A', status: 'proposal_sent' }, { id: 'b', number: 'R-B', status: 'new' }] };
  const next = { orders: [{ id: 'a', number: 'R-A', status: 'proposal_accepted' }, { id: 'b', number: 'R-B', status: 'new', notes: 'call back' }] };
  assert.equal(refuseManualProposalAcceptance(current, next), CLIENT_ACCEPTS_PROPOSAL_TEXT);
  assert.equal(findRefusedProject(current, next, refuseManualProposalAcceptance)?.id, 'a');
});

test('the workspace save checks it first, for the owner and in «Режим наладки» too', () => {
  const route = readFileSync('app/api/v1/legacy-crm/state/route.ts', 'utf8');
  assert.match(route, /const acceptanceError = refuseManualProposalAcceptance\(currentWorkspace\.payload as Record<string, unknown>, nextPayload as Record<string, unknown>\);\n  if \(acceptanceError\) return refuseSave\("client_must_accept_proposal", acceptanceError\);/);
  assert.match(route, /refuseManualProposalAcceptance\(current, candidate\)\n    \?\? prepareServiceScopeApprovals/);
  assert.ok(route.indexOf('if (acceptanceError)') < route.indexOf('prisma.legacyWorkspace.updateMany'));
});

test('the CRM: no «Отметить КП принятым» on a funnel project; the next step waits for the client', () => {
  const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
  const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
  const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
  const status = fn(html, 'changeStatus');
  assert.ok(status.indexOf('projectClientAcceptanceRequired(o, newStatus, opts)') < status.indexOf('const importing ='), 'before «Режим наладки» lifts any check');
  const next = fn(html, 'orderPrimaryNextAction');
  assert.ok(next.indexOf("title: 'Ждём ответа клиента по КП'") < next.indexOf("title: 'Отметить КП принятым'"));
  assert.match(fn(html, 'renderOrderCleanDetails'), /!projectManualProposalAcceptAllowed\(o\) \? '' : renderOrderActionCard\(\{ icon: '✅', title: 'КП принято'/);
  assert.match(fn(stages, 'projectAcceptProposalOffline'), /if \(!projectManualProposalAcceptAllowed\(o\)\) \{ alert\(projectClientAcceptsText\(\)\); return false; \}/);
  for (const name of ['confirmProposal', 'premiumAcceptProposal']) assert.match(fn(html, name), /projectManualProposalAcceptAllowed/, name);
  // The advance (Zelle, cash) is a separate task: its field and buttons are untouched here.
  assert.match(stages, /Аванс уже получен\?/);
});
