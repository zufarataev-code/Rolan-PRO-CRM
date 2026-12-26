import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-10-27: «замер внёс, КП сформировал, у нас был договор — а монтаж не назначить».
// UI stage 1 (b4, 2026-12-06): both manual-consent buttons go through projectAcceptProposalOffline;
// the «Sent» marks are written only after changeStatus's checks pass, and the deposit form opens
// once, after the server confirmed the current KP version.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
const asyncFn = (src: string, name: string) => { const a = src.indexOf(`async function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

type Approve = { ok: boolean; code?: string };
function world({ canonical = 'p1', refuse = false, approve = { ok: true } as Approve, swapTo = '', yes = true, depositExpected = true, propPatch = {} as Record<string, unknown>, noProp = false, orderStatus = 'measurement_done', funnel = false } = {}) {
  // Owner, 2026-12-26: the manual consent is for a project entered after the fact; a funnel project's KP is the client's.
  const order: any = { id: 'o', status: orderStatus, timeline: [], ...(funnel ? {} : { historyMode: true }) };
  const prop: any = { orderId: 'o', status: 'Draft', publishedAt: '2026-12-06', canonicalProposalId: canonical || undefined, ...propPatch };
  const calls: string[] = [];
  let release: (value: Approve) => void = () => {};
  const ctx: any = {
    order, prop, calls, state: { currentUserId: 'm' },
    premiumManualApprovalRuns: new Map(),
    getOrder: () => order, currentUser: () => ({ role: 'manager' }), orderUserCanSeeMoney: () => true,
    getPremiumProposalByOrder: () => noProp ? null : (swapTo &&order.status === 'proposal_accepted' && ctx.approved ? { ...prop, canonicalProposalId: swapTo } : prop),
    premiumProposalLocked: () => false,
    confirm: () => yes, alert: (m: string) => calls.push('alert:' + m), cloudStatus: (m: string) => calls.push('status:' + m),
    closeProposalWizard: () => calls.push('close'), closeModal: () => calls.push('close'), render: () => {},
    projectDepositExpected: () => depositExpected,
    markDepositReceived: (id: string) => calls.push('deposit:' + id),
    premiumApprovalErrorText: (r: Approve) => 'error:' + r.code,
    // changeStatus: the checks first, then the caller's marks, then «КП принято» and /approve (as the CRM does).
    changeStatus: (_id: string, status: string, _by: string, opts: any) => {
      calls.push('changeStatus:' + status);
      if (refuse) return false;
      opts?.beforeCommit?.(order);
      order.status = status;
      order.timeline.push({ key: status });
      prop.status = 'Accepted';
      if (prop.canonicalProposalId) {
        const run = new Promise<Approve>(resolve => { release = value => { ctx.approved = value.ok; resolve(value); }; });
        ctx.premiumManualApprovalRuns.set(order.id, { proposalId: prop.canonicalProposalId, run });
      }
      return true;
    },
  };
  vm.createContext(ctx);
  vm.runInContext(asyncFn(stages, 'projectAcceptProposalOffline') + fn(stages, 'premiumProposalFormed') + fn(stages, 'projectDepositFormOpen') + fn(stages, 'projectEnteredRetroactively') + fn(stages, 'projectManualProposalAcceptAllowed') + fn(stages, 'projectClientAcceptsText'), ctx);
  return { ctx, order, prop, calls, answer: () => release(approve) };
}

test('the manual consent stays on the card only; the KP send step is one send button (Owner, 2026-12-12)', () => {
  assert.doesNotMatch(fn(stages, 'proposalWizardHtml'), /projectAcceptProposalOffline|Клиент уже согласен|whatsappLink|smsLink/);
  assert.match(fn(stages, 'proposalWizardHtml'), /class="rp-kpwin-send\$\{sent \|\| run\?\.result\?\.ok \? ' again' : ''\}" \$\{run\?\.sending \? 'disabled' : ''\} onclick="proposalWizardSendNow\('\$\{o\.id\}'\)"/);
  // Owner, 2026-12-26: «Отметить КП принятым» stays for a project entered after the fact; a funnel project waits for the client.
  assert.match(fn(html, 'orderPrimaryNextAction'), /title: 'Отметить КП принятым', sub: 'Проект внесён задним числом[^\n]*onclick: `projectAcceptProposalOffline\('\$\{o\.id\}'\)`/);
  assert.match(fn(html, 'orderPrimaryNextAction'), /!projectManualProposalAcceptAllowed\(o\)\) \{[\s\S]*?title: 'Ждём ответа клиента по КП'[^\n]*onclick: `openProposalWizard\('\$\{o\.id\}','send'\)`/);
  assert.match(fn(html, 'projectProposalNextAction'), /одна кнопка «Отправить клиенту»/);
  // changeStatus runs the caller's marks after its checks; the manual /approve run is handed to the button.
  const status = fn(html, 'changeStatus');
  assert.ok(status.indexOf('ensurePaidForStatus(o, newStatus') < status.indexOf('opts.beforeCommit(o)'));
  assert.ok(status.indexOf('opts.beforeCommit(o)') < status.indexOf('o.status = newStatus;'));
  assert.match(fn(html, 'premiumMarkLatestProposalAccepted'), /premiumManualApprovalRuns\.set\(order\.id, \{ proposalId: prop\.canonicalProposalId, run \}\)/);
});

test('a funnel project: nobody marks the client\'s KP accepted by hand (Owner, 2026-12-26)', async () => {
  for (const orderStatus of ['proposal_sent', 'measurement_done']) {
    const { ctx, order, prop, calls } = world({ funnel: true, orderStatus, propPatch: { status: 'Sent' } });
    assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", ctx), false);
    assert.equal(order.status, orderStatus);
    assert.equal(prop.status, 'Sent');
    assert.equal(calls.length, 1);
    assert.match(calls[0], /^alert:КП, отправленное клиенту, принимает только сам клиент/);
  }
  const none = world({ funnel: true, noProp: true, orderStatus: 'proposal_sent' });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", none.ctx), false);
  assert.equal(none.order.status, 'proposal_sent');
});

test('after the server confirms the current KP, the deposit form opens once', async () => {
  const { ctx, order, prop, calls, answer } = world();
  const done = vm.runInContext("projectAcceptProposalOffline('o')", ctx);
  assert.equal(order.status, 'proposal_accepted', 'accepted in the CRM at once');
  assert.equal(prop.status, 'Accepted');
  assert.match(order.timeline[0].note, /КП согласовано с клиентом напрямую \(договор\)/);
  assert.ok(order.proposalSentAt);
  assert.ok(calls.includes('status:КП принято в CRM. Отправляем согласие на сервер…'));
  assert.equal(calls.filter(c => c.startsWith('deposit:')).length, 0, 'no deposit form before the server answers');
  // A second tap while /approve runs does nothing more.
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", ctx), false);
  assert.ok(calls.includes('status:Согласие клиента уже отправляется на сервер — дождитесь ответа'));
  assert.equal(calls.filter(c => c.startsWith('changeStatus')).length, 1);
  answer();
  assert.equal(await done, true);
  assert.deepEqual(calls.filter(c => c.startsWith('deposit:')), ['deposit:o']);
  assert.equal(ctx.state._offlineAcceptBusy.o, undefined, 'the button is free again');
});

test('a refused local check changes no status and writes no history', async () => {
  const { ctx, order, prop, calls } = world({ refuse: true });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", ctx), false);
  assert.equal(order.status, 'measurement_done');
  assert.equal(prop.status, 'Draft');
  assert.equal(prop.sentAt, undefined);
  assert.equal(order.proposalSentAt, undefined);
  assert.deepEqual(order.timeline, []);
  assert.equal(calls.filter(c => c.startsWith('deposit:')).length, 0);
});

test('missing_selection, no connection or a changed KP version open no deposit form', async () => {
  for (const approve of [{ ok: false, code: 'missing_selection' }, { ok: false, code: 'network' }]) {
    const { ctx, calls, answer } = world({ approve });
    const done = vm.runInContext("projectAcceptProposalOffline('o')", ctx);
    answer();
    assert.equal(await done, false, approve.code);
    assert.equal(calls.filter(c => c.startsWith('deposit:')).length, 0, approve.code);
  }
  const superseded = world({ approve: { ok: false, code: 'proposal_superseded' } });
  const s = vm.runInContext("projectAcceptProposalOffline('o')", superseded.ctx);
  superseded.answer();
  assert.equal(await s, false);
  assert.ok(superseded.calls.includes('alert:error:proposal_superseded'), 'a version change is explained');
  const swapped = world({ swapTo: 'p2' });
  const w = vm.runInContext("projectAcceptProposalOffline('o')", swapped.ctx);
  swapped.answer();
  assert.equal(await w, false);
  assert.ok(swapped.calls.some(c => /версия КП изменилась/.test(c)));
  assert.equal(swapped.calls.filter(c => c.startsWith('deposit:')).length, 0);
});

test('an old KP without a server version keeps the local acceptance and says so; cancel writes nothing', async () => {
  const old = world({ canonical: '' });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", old.ctx), true);
  assert.equal(old.order.status, 'proposal_accepted');
  assert.ok(old.calls.some(c => /У этого КП нет версии на сервере/.test(c)));
  assert.equal(old.calls.filter(c => c.startsWith('deposit:')).length, 0);
  const no = world({ yes: false });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", no.ctx), false);
  assert.equal(no.calls.length, 0);
  assert.equal(no.prop.status, 'Draft');
  // No deposit due (paid already / after completion): the form is not opened.
  const paid = world({ depositExpected: false });
  const p = vm.runInContext("projectAcceptProposalOffline('o')", paid.ctx);
  paid.answer();
  assert.equal(await p, true);
  assert.equal(paid.calls.filter(c => c.startsWith('deposit:')).length, 0);
  // «Назначить монтаж» in the installation window keeps its own window open.
  assert.match(fn(stages, 'projectStartInstallation'), /projectAcceptProposalOffline\(oid, \{ openDeposit: false \}\)/);
});

// UI stage 1, Codex review r1 (b4): one «КП сформировано» test; the deposit form opens once.
test('a sent KP without publishedAt is accepted: an old sent KP and a new «Sent» version alike', async () => {
  // A new version made by newPremiumProposalVersion: «Sent», a server id, no publishedAt.
  const version = world({ propPatch: { status: 'Sent', publishedAt: undefined, sentAt: '2026-12-06T10:00:00Z' }, orderStatus: 'proposal_sent' });
  const done = vm.runInContext("projectAcceptProposalOffline('o')", version.ctx);
  assert.equal(version.order.status, 'proposal_accepted');
  version.answer();
  assert.equal(await done, true);
  assert.deepEqual(version.calls.filter(c => c.startsWith('deposit:')), ['deposit:o']);
  assert.ok(!version.calls.includes('alert:Сначала сформируйте КП.'));
  // An old sent KP without a server version: the local path, as before.
  const old = world({ canonical: '', propPatch: { status: 'Sent', publishedAt: undefined }, orderStatus: 'proposal_sent' });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", old.ctx), true);
  assert.ok(old.calls.some(c => /У этого КП нет версии на сервере/.test(c)));
  // A draft never published is not a KP yet.
  const draft = world({ propPatch: { publishedAt: undefined } });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", draft.ctx), false);
  assert.deepEqual(draft.calls, ['alert:Сначала сформируйте КП.']);
  // A project at «КП отправлено» with no KP in this CRM keeps the plain step.
  const none = world({ noProp: true, orderStatus: 'proposal_sent' });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", none.ctx), true);
  assert.equal(none.order.status, 'proposal_accepted');
  // The criterion itself, and the KP wizard uses it too.
  const formed = (p: unknown) => vm.runInContext(`premiumProposalFormed(${JSON.stringify(p)})`, version.ctx);
  assert.equal(formed(null), false);
  assert.equal(formed({ status: 'Draft' }), false);
  assert.equal(formed({ status: 'Draft', publishedAt: 'x' }), true);
  assert.equal(formed({ status: 'Sent' }), true);
  assert.equal(formed({ status: 'Viewed' }), true);
  assert.equal(formed({ status: 'Cancelled', publishedAt: 'x' }), false);
  for (const name of ['openProposalWizard', 'proposalWizardHtml', 'projectStartInstallation']) assert.match(fn(stages, name), /premiumProposalFormed\(/, name);
});

test('while /approve runs the deposit is not opened by hand; a form already open keeps its input', async () => {
  const { ctx, calls, answer } = world();
  const done = vm.runInContext("projectAcceptProposalOffline('o')", ctx);
  // The card's next step is a disabled «wait», and the handler refuses a manual open.
  vm.runInContext(fn(stages, 'projectOfflineAcceptPending'), ctx);
  assert.equal(vm.runInContext("projectOfflineAcceptPending('o')", ctx), true);
  const next = fn(html, 'orderPrimaryNextAction');
  assert.ok(next.indexOf('projectOfflineAcceptPending(o.id)') < next.indexOf("title: 'Отметить аванс'"), 'the wait step comes before «Отметить аванс»');
  assert.match(next, /projectOfflineAcceptPending\(o\.id\)\) return \{ icon: '⏳', title: 'Ждём подтверждения сервера'[^}]*disabled: true \}/);
  const deposit = fn(html, 'markDepositReceived');
  assert.match(deposit, /if \(!opts\.afterApproval && typeof projectOfflineAcceptPending === 'function' && projectOfflineAcceptPending\(orderId\)\)/);
  assert.match(deposit, /if \(typeof projectDepositFormOpen === 'function' && projectDepositFormOpen\(orderId\)\) return;/);
  // The manager opened the deposit form anyway (another window) and typed into it.
  ctx.state._paymentModal = { orderId: 'o', kind: 'deposit' };
  ctx.state.modal = '<input id="pay-amount" type="number" value="500">';
  answer();
  assert.equal(await done, true);
  assert.equal(calls.filter(c => c.startsWith('deposit:')).length, 0, 'the open form is not opened again');
  assert.ok(calls.includes('status:Согласие по КП подтверждено сервером. Форма аванса уже открыта.'));
  assert.equal(vm.runInContext("projectOfflineAcceptPending('o')", ctx), false, 'the next step is live again');
});

test('«КП принято» in «КП и документы» goes through the same path', () => {
  const details = fn(html, 'renderOrderCleanDetails');
  assert.match(details, /title: 'КП принято', sub: 'перевести этап', onclick: `projectAcceptProposalOffline\('\$\{o\.id\}'\)`/);
  assert.doesNotMatch(details, /changeStatus\('\$\{o\.id\}','proposal_accepted'\)/);
});

// UI stage 1, Codex review r2 (b4): a new KP version of a project that is already accepted. The
// status stays; the current version itself goes to /approve, and the deposit follows that answer.
function acceptedWorld(orderStatus: string, approve: Approve = { ok: true }) {
  const w = world({ orderStatus, propPatch: { status: 'Sent', version: 2, publishedAt: undefined, canonicalProposalId: 'p2' } });
  let release: (value: Approve) => void = () => {};
  Object.assign(w.ctx, {
    PROJECT_PROPOSAL_ACCEPTED_STATUSES: ['proposal_accepted', 'installation_scheduled', 'installation_done', 'completed'],
    ensureOrderWorkflowTransition: () => { w.calls.push('check'); return true; },
    projectEditBlocked: () => false, save: () => w.calls.push('save'),
    premiumMarkLatestProposalAccepted: (o: any) => {
      w.prop.status = 'Accepted';
      const run = new Promise<Approve>(resolve => { release = resolve; });
      w.calls.push('approve:' + w.prop.canonicalProposalId);
      w.ctx.premiumManualApprovalRuns.set(o.id, { proposalId: w.prop.canonicalProposalId, run });
    },
  });
  return { ...w, answer: () => release(approve) };
}

test('«Клиент уже согласен» on a new version of an accepted project confirms that version via /approve', async () => {
  for (const status of ['proposal_accepted', 'installation_scheduled']) {
    const { ctx, order, prop, calls, answer } = acceptedWorld(status);
    const done = vm.runInContext("projectAcceptProposalOffline('o')", ctx);
    assert.equal(calls.filter(c => c.startsWith('changeStatus')).length, 0, `${status}: the status is not changed`);
    assert.equal(order.status, status);
    assert.equal(prop.status, 'Accepted');
    assert.deepEqual(calls.filter(c => c.startsWith('approve:')), ['approve:p2'], 'one /approve for the current version');
    assert.ok(order.timeline.some((e: any) => e.key === 'premium_proposal_version_accepted' && /КП v2/.test(e.note)));
    assert.equal(calls.filter(c => c.startsWith('deposit:')).length, 0, 'no deposit before the answer');
    assert.equal(calls.some(c => /КП принято в CRM\. Сервер не получил|нет версии на сервере/.test(c)), false, 'no «local only» message');
    answer();
    assert.equal(await done, true);
    assert.deepEqual(calls.filter(c => c.startsWith('deposit:')), ['deposit:o'], `${status}: the deposit opens on the answer`);
  }
  // A refused /approve opens no deposit form.
  const refused = acceptedWorld('proposal_accepted', { ok: false, code: 'missing_selection' });
  const r = vm.runInContext("projectAcceptProposalOffline('o')", refused.ctx);
  refused.answer();
  assert.equal(await r, false);
  assert.equal(refused.calls.filter(c => c.startsWith('deposit:')).length, 0);
  // A refused check writes nothing.
  const blocked = acceptedWorld('proposal_accepted');
  blocked.ctx.ensureOrderWorkflowTransition = () => false;
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", blocked.ctx), false);
  assert.equal(blocked.prop.status, 'Sent');
  assert.deepEqual(blocked.order.timeline, []);
});

// UI stage 1, Codex review r2 (b4): an old local KP «Draft» + publishedAt (no server link) passes the
// real changeStatus check the KP window already accepted; history is written only after the checks.
function realStatusWorld({ approved = true, funnel = false } = {}) {
  const order: any = { id: 'o', status: 'proposal_sent', timeline: [], ...(funnel ? {} : { historyMode: true }) };
  const prop: any = { orderId: 'o', status: 'Draft', publishedAt: '2026-12-01T10:00:00Z' };
  const calls: string[] = [];
  const ctx: any = {
    order, prop, calls, state: { currentUserId: 'm' }, premiumManualApprovalRuns: new Map(),
    getOrder: () => order, currentUser: () => ({ role: 'manager' }), orderUserCanSeeMoney: () => true, orderUserCanManage: () => true,
    getPremiumProposalByOrder: () => prop, premiumProposalLocked: () => false,
    confirm: () => true, alert: (m: string) => calls.push('alert:' + m), cloudStatus: (m: string) => calls.push('status:' + m),
    closeProposalWizard: () => {}, closeModal: () => {}, render: () => {}, save: () => {}, T: (s: string) => s,
    projectDepositExpected: () => false, markDepositReceived: () => {}, projectEditBlocked: () => false, crmImportMode: () => false,
    PROJECT_SCHEDULED_STATUSES: ['installation_scheduled'], CLOSED_PROJECT_STATUSES: ['completed'],
    projectEstimateIsApproved: () => approved, openRequiredOrderWorkflowStep: () => calls.push('open-step'),
    ensureVerifiedMeasurementsForStatus: () => true, ensurePaidForStatus: () => true,
    premiumMarkLatestProposalAccepted: () => { prop.status = 'Accepted'; },
    notifyStatusChange: () => {}, autoNotifyClient: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext(asyncFn(stages, 'projectAcceptProposalOffline') + fn(stages, 'premiumProposalFormed')
    + ['projectEnteredRetroactively', 'projectManualProposalAcceptAllowed', 'projectClientAgreed', 'projectClientAcceptanceRequired', 'projectClientAcceptsText'].map(n => fn(stages, n)).join('')
    + ['publishedPremiumProposalForOrder', 'orderWorkflowTransitionIssues', 'ensureOrderWorkflowTransition', 'changeStatus'].map(n => fn(html, n)).join(''), ctx);
  return { ctx, order, prop, calls };
}

test('an old local «Draft» KP with publishedAt is accepted by the real changeStatus; history only after checks', async () => {
  const ok = realStatusWorld();
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", ok.ctx), true);
  assert.equal(ok.order.status, 'proposal_accepted');
  assert.equal(ok.prop.status, 'Accepted');
  assert.deepEqual(ok.order.timeline.map((e: any) => e.key), ['premium_proposal_sent', 'proposal_accepted']);
  assert.equal(ok.calls.some(c => /сформируйте/.test(c)), false, 'the transition check agrees with the KP window');
  // The same criterion: the window and the transition check.
  for (const p of [{ status: 'Draft', publishedAt: 'x' }, { status: 'Sent' }, { status: 'Draft', canonicalPublicUrl: 'u' }, { status: 'Draft' }, null]) {
    ok.ctx.getPremiumProposalByOrder = () => p;
    assert.equal(!!vm.runInContext("publishedPremiumProposalForOrder('o')", ok.ctx), vm.runInContext(`premiumProposalFormed(${JSON.stringify(p)})`, ok.ctx), JSON.stringify(p));
  }
  // A refused check (estimate not approved): no status, no «Sent», no history.
  const refused = realStatusWorld({ approved: false });
  assert.equal(await vm.runInContext("projectAcceptProposalOffline('o')", refused.ctx), false);
  assert.equal(refused.order.status, 'proposal_sent');
  assert.equal(refused.prop.status, 'Draft');
  assert.equal(refused.prop.sentAt, undefined);
  assert.deepEqual(refused.order.timeline, []);
});

// Owner, 2026-12-26: «когда КП на стадии у клиента, мы за него не можем принять — только клиент». No role and no
// mode moves a funnel project to «КП принято» or later by hand; the client's signature or payment does.
test('the real changeStatus: a funnel project is accepted only by the client\'s signature or payment', () => {
  const w = realStatusWorld({ funnel: true });
  const move = (status: string, opts = '{}') => vm.runInContext(`changeStatus('o', '${status}', 'm', ${opts})`, w.ctx);
  for (const status of ['proposal_accepted', 'installation_scheduled', 'completed']) {
    assert.equal(move(status), false, status);
    assert.equal(w.order.status, 'proposal_sent');
  }
  assert.match(w.calls.at(-1) || '', /^alert:КП, отправленное клиенту, принимает только сам клиент/);
  w.ctx.currentUser = () => ({ role: 'owner' });
  w.ctx.crmImportMode = () => true;
  assert.equal(move('proposal_accepted'), false, 'the owner and «Режим наладки» too');
  w.ctx.crmImportMode = () => false;
  assert.equal(vm.runInContext("projectClientAcceptanceRequired({ status: 'proposal_sent' }, 'measurement_done')", w.ctx), false, 'a step back is not an acceptance');
  assert.equal(move('proposal_accepted', '{ proposalSignedOnline: true }'), true, 'the client\'s online signature');
  const signed = realStatusWorld({ funnel: true });
  signed.order.kpOnline = { signedAt: '2026-12-26T10:00:00Z' };
  assert.equal(vm.runInContext("changeStatus('o', 'proposal_accepted', 'm', {})", signed.ctx), true, 'signed on the server');
  const paid = realStatusWorld({ funnel: true });
  paid.order.payments = [{ amount: 500 }];
  assert.equal(vm.runInContext("changeStatus('o', 'proposal_accepted', 'm', {})", paid.ctx), true, 'the client paid');
  assert.equal(vm.runInContext("projectClientAcceptanceRequired({ status: 'proposal_sent' }, 'cancelled')", paid.ctx), false, 'a cancel is not an acceptance');
  // A project entered after the fact keeps the manual step.
  const backfill = realStatusWorld();
  assert.equal(vm.runInContext("changeStatus('o', 'proposal_accepted', 'm', {})", backfill.ctx), true);
});
