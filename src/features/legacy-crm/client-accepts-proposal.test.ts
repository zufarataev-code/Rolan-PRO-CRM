import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { findRefusedProject } from './refused-project';
import { acceptsProposalForClient, CLIENT_ACCEPTS_PROPOSAL_TEXT, MANAGER_CASH_ONLY_TEXT, MONEY_AFTER_APPROVAL_TEXT, refuseManualProposalAcceptance, refuseMoneyBeforeApproval } from './client-accepts-proposal';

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

test('only the client\'s own signature accepts it, a payment does not; a step back, a cancel or a new project is not checked', () => {
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_accepted', kpOnline: { signedAt: '2026-12-26T10:00:00Z' } }), null);
  // Owner, 2026-12-28: every money step comes after the client's yes, so new money is not his yes.
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_accepted', payments: [{ amount: 500 }] }), CLIENT_ACCEPTS_PROPOSAL_TEXT);
  assert.equal(save({ status: 'proposal_sent' }, { status: 'proposal_accepted', depositReceived: true }), CLIENT_ACCEPTS_PROPOSAL_TEXT);
  assert.equal(save({ status: 'proposal_sent', paid: 500 }, { status: 'proposal_accepted', paid: 500 }), null, 'money recorded before the rule');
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

// Owner, 2026-12-28: «пока клиент не апрувнул предложение, мы аванс не можем взять на руки. Это жёсткое правило»,
// «у нас все финансовые действия после апрува».
const money = (before: Record<string, unknown> | null, after: Record<string, unknown>, isOwner = true) => refuseMoneyBeforeApproval(
  { orders: before ? [{ id: 'o', ...before }] : [] }, { orders: [{ id: 'o', ...after }] }, isOwner);
const cash = { id: 'p1', amount: 500, method: 'cash' };

test('no money lands on a project before the client accepted the КП, for the owner either', () => {
  for (const status of ['new', 'consultation_scheduled', 'measurement_scheduled', 'measurement_done', 'proposal_sent']) {
    for (const add of [{ payments: [cash] }, { paid: 500 }, { depositReceived: true }, { depositWaivedAt: '2026-12-28T10:00:00Z' }]) {
      for (const isOwner of [true, false]) assert.equal(money({ status }, { status, ...add }, isOwner), MONEY_AFTER_APPROVAL_TEXT, `${status} ${JSON.stringify(add)}`);
    }
  }
  assert.equal(money(null, { status: 'new', payments: [cash] }), MONEY_AFTER_APPROVAL_TEXT, 'a new project');
  assert.equal(money({ status: 'proposal_sent' }, { status: 'cancelled', payments: [cash] }), MONEY_AFTER_APPROVAL_TEXT);
});

test('after his signature, on an accepted project and on a past job money is written as before', () => {
  assert.equal(money({ status: 'proposal_sent' }, { status: 'proposal_accepted', kpOnline: { signedAt: '2026-12-28T10:00:00Z' }, payments: [cash], depositReceived: true }), null);
  assert.equal(money({ status: 'proposal_accepted' }, { status: 'proposal_accepted', payments: [cash], depositReceived: true }, false), null);
  assert.equal(money({ status: 'new', _imported: true }, { status: 'new', _imported: true, payments: [{ ...cash, method: 'zelle' }], depositReceived: true }), null);
  assert.equal(money({ status: 'proposal_accepted' }, { status: 'cancelled', payments: [cash] }), null);
});

test('money already on an old project does not stop its other changes', () => {
  assert.equal(money({ status: 'proposal_sent', paid: 500 }, { status: 'proposal_sent', paid: 500, payments: [cash], notes: 'x' }), null, 'the same sum as a list');
  assert.equal(money({ status: 'new', payments: [cash] }, { status: 'new', payments: [cash], depositReceived: true }), null);
  assert.equal(money({ status: 'new', payments: [cash] }, { status: 'new', payments: [cash, { ...cash, id: 'p2' }] }), MONEY_AFTER_APPROVAL_TEXT, 'more money waits');
});

test('a manager writes the advance in cash only; the КП page\'s own payment passes; the last payment is as before', () => {
  const zelle = { id: 'z', amount: 500, method: 'zelle' };
  assert.equal(money({ status: 'proposal_accepted' }, { status: 'proposal_accepted', payments: [zelle], depositReceived: true }, false), MANAGER_CASH_ONLY_TEXT);
  assert.equal(money({ status: 'proposal_accepted' }, { status: 'proposal_accepted', payments: [zelle], depositReceived: true }, true), null, 'the owner');
  assert.equal(money({ status: 'new', _imported: true }, { status: 'new', _imported: true, payments: [zelle], depositReceived: true }, false), MANAGER_CASH_ONLY_TEXT, 'entered after the fact');
  assert.equal(money({ status: 'completed', historyMode: true }, { status: 'completed', historyMode: true, paid: 900 }, false), MANAGER_CASH_ONLY_TEXT, 'a past job\'s number');
  assert.equal(money(null, { status: 'completed', historyMode: true, payments: [zelle], depositReceived: true }, false), MANAGER_CASH_ONLY_TEXT, 'a past job saved with its money at once');
  assert.equal(money(null, { status: 'completed', historyMode: true, paid: 900 }), null, 'the owner adds one');
  assert.equal(money({ status: 'proposal_accepted' }, { status: 'proposal_accepted', payments: [{ ...zelle, method: 'card', kpDepositId: 'd1' }], depositReceived: true }, false), null);
  assert.equal(money({ status: 'installation_done' }, { status: 'installation_done', payments: [zelle] }, false), null);
});

test('the workspace save checks the money too, for every role and in «Режим наладки»', () => {
  const route = readFileSync('app/api/v1/legacy-crm/state/route.ts', 'utf8');
  assert.match(route, /const moneyError = refuseMoneyBeforeApproval\([^;]+, isOwner\);\n  if \(moneyError\) return refuseSave\("money_before_approval", moneyError\);/);
  assert.match(route, /refuseMoneyBeforeApproval\(current, candidate, isOwner\)\n    \?\? refuseManualProposalAcceptance/);
  assert.ok(route.indexOf('if (moneyError)') < route.indexOf('prisma.legacyWorkspace.updateMany'));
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
