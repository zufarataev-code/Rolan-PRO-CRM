import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-10-24: «логика оплаты из КП не работает». The client signed the KP
// online and chose Zelle; the project still waited. A $3 416 Zelle payment
// recorded without a KP did not count as the deposit.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(src.lastIndexOf('\n', a) + 1, src.indexOf('\n}\n', a) + 3); };

function world(order: any, prop: any) {
  const calls: string[] = [];
  const ctx: any = {
    state: { currentUserId: 'u_o1' }, calls,
    getOrder: () => order, getPremiumProposalByOrder: () => prop,
    orderPayments: (o: any) => (o.payments = o.payments || []),
    orderPaidTotal: (o: any) => (o.payments || []).reduce((s: number, p: any) => s + p.amount, 0),
    addOrderPayment: (_: string, d: any) => order.payments.push({ ...d }),
    changeStatus: (_: string, status: string) => { calls.push('status:' + status); order.status = status; prop.status = 'Accepted'; return true; },
    fmtMoney: (v: number) => '$' + v, save: () => calls.push('save'), render: () => {},
    orderRevenue: () => 3416.67, companyDepositFor: (t: number) => Math.min(t * 0.1, 1000),
  };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'markOrderDepositReceived') + fn(html, 'paymentCoversDeposit') + fn(html, 'kpOnlinePaymentMethod') + fn(stages, 'premiumApplyServerProposalState'), ctx);
  return ctx;
}

test('a KP signed online moves the project to «КП принято» and remembers the chosen payment', () => {
  const order: any = { id: 'o', status: 'measurement_done', payments: [], timeline: [] };
  const prop: any = { status: 'Draft' };
  const ctx = world(order, prop);
  ctx.server = { client_viewed_at: '2026-10-24T19:47:57Z', agreement: { status: 'signed', signed_at: '2026-10-24T19:49:19Z', signer_name: 'Galina Ataeva' }, deposit: { deposit_id: 'd1', amount: 520.83, status: 'pending', payment_method: 'zelle' } };
  assert.equal(vm.runInContext("premiumApplyServerProposalState('o', server)", ctx), true);
  assert.deepEqual(ctx.calls.filter((c: string) => c.startsWith('status')), ['status:proposal_accepted']);
  assert.equal(order.kpOnline.method, 'zelle');
  assert.equal(order.kpOnline.depositId, 'd1');
  assert.match(order.timeline[0].note, /Клиент подписал КП онлайн · Galina Ataeva/);
  assert.equal(order.depositReceived, undefined, 'Zelle is confirmed by the owner, not assumed');
  // A second sync changes nothing.
  assert.equal(vm.runInContext("premiumApplyServerProposalState('o', server)", ctx), false);
});

test('a deposit paid online (card) becomes a payment and the deposit once', () => {
  const order: any = { id: 'o', status: 'proposal_accepted', payments: [], timeline: [] };
  const ctx = world(order, { status: 'Accepted' });
  ctx.server = { agreement: { status: 'signed', signed_at: 'x' }, deposit: { deposit_id: 'd1', amount: 341.67, status: 'paid', payment_method: 'payment_system', paid_at: '2026-10-25T01:00:00Z' } };
  vm.runInContext("premiumApplyServerProposalState('o', server)", ctx);
  vm.runInContext("premiumApplyServerProposalState('o', server)", ctx);
  assert.equal(order.payments.length, 1);
  assert.equal(order.payments[0].method, 'card');
  assert.equal(order.depositReceived, true);
});

test('a payment that covers the deposit counts as the deposit; a small one does not', () => {
  const order: any = { id: 'o', payments: [{ amount: 3416.67 }] };
  const ctx = world(order, {});
  assert.equal(vm.runInContext('paymentCoversDeposit(getOrder(), 3416.67)', ctx), true);
  order.payments = [{ amount: 50 }];
  assert.equal(vm.runInContext('paymentCoversDeposit(getOrder(), 50)', ctx), false);
  const confirm = fn(html, 'confirmPayment');
  assert.match(confirm, /takingDeposit \|\| paymentCoversDeposit\(o, amount\)/);
  assert.match(confirm, /syncServerDepositPaid\(o\);/);
  assert.match(fn(html, 'syncServerDepositPaid'), /\/api\/v1\/deposits\/\$\{encodeURIComponent\(depositId\)\}\/pay/);
});

// P0, 2026-12-06 (#2): a manual «КП принято» never reached the server, so /pay answered
// 409 proposal_not_approved while the card showed the deposit paid.
type Reply = { status: number; body: any } | 'network' | Promise<{ status: number; body: any }>;
function kpWorld(opts: { canonical?: boolean; replies?: Record<string, Reply[]> } = {}) {
  const order: any = { id: 'o', status: 'proposal_sent', payments: [], timeline: [], kpOnline: { depositId: 'd1', depositStatus: 'pending' } };
  const prop: any = { token: 't', orderId: 'o', status: 'Sent', version: 1, ...(opts.canonical === false ? {} : { canonicalProposalId: 'p1' }) };
  const calls: string[] = [];
  const alerts: string[] = [];
  const replies = opts.replies || {};
  const ctx: any = {
    db: { proposals: [prop] }, state: { currentUserId: 'u_m' }, order, prop, calls, alerts,
    getOrder: () => order, getPremiumProposalByOrder: () => prop, getPremiumProposalByToken: () => prop,
    orderUserCanViewProposal: () => true, save: () => {}, render: () => {}, alert: (m: string) => alerts.push(m),
    cloudStatus: () => {}, academyEsc: (v: string) => String(v),
    fetch: async (url: string, init: any) => {
      const kind = url.endsWith('/approve') ? 'approve' : url.endsWith('/pay') ? 'pay' : url;
      calls.push(`${init?.method || 'GET'} ${kind}`);
      // By default /pay answers for the deposit it was asked about.
      const asked = decodeURIComponent((url.match(/\/deposits\/([^/]+)\/pay$/) || [])[1] || 'd1');
      const reply = (replies[kind] || []).shift() ?? { status: 200, body: kind === 'approve' ? { data: { proposal: { status: 'approved' } } } : { data: { deposit: { deposit_id: asked, status: 'paid' } } } };
      if (reply === 'network') throw new Error('offline');
      const { status, body } = await reply;
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    },
  };
  vm.createContext(ctx);
  vm.runInContext('const kpDepositSyncInFlight = new Map(); const premiumApproveInFlight = new Map();'
    + ['syncServerDepositPaid', 'premiumMarkLatestProposalAccepted', 'premiumIsCurrentProposal', 'premiumApproveCanonicalProposal', 'premiumApprovalErrorText', 'premiumConfirmManualAcceptance', 'premiumResyncProposalApproval', 'premiumKpSyncNoticeHtml'].map(name => fn(html, name)).join(''), ctx);
  return ctx;
}
const flush = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => { let resolve: (v: any) => void = () => {}; const promise = new Promise<any>(r => { resolve = r; }); return { promise, resolve }; };

test('the in-flight maps the KP sync relies on are declared on the page', () => {
  assert.match(html, /^const kpDepositSyncInFlight = new Map\(\);$/m);
  assert.match(html, /^const premiumApproveInFlight = new Map\(\);$/m);
  assert.match(fn(html, 'changeStatus'), /premiumMarkLatestProposalAccepted\(o, \{ signedOnline: opts\.proposalSignedOnline === true \}\)/);
});

test('a manual «КП принято» calls /approve, and a deposit recorded meanwhile goes to /pay after it', async () => {
  const approve = deferred();
  const ctx = kpWorld({ replies: { approve: [approve.promise] } });
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
  assert.equal(ctx.prop.status, 'Accepted');
  assert.equal(ctx.prop.serverApproval.status, 'pending', 'local acceptance is not the server status yet');
  // The deposit is recorded while /approve is still running.
  ctx.order.depositReceived = true;
  ctx.order.payments.push({ amount: 500 });
  const pay = vm.runInContext('syncServerDepositPaid(order)', ctx);
  await flush();
  assert.deepEqual(ctx.calls, ['POST approve'], '/pay waits for /approve');
  approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
  await pay; await flush();
  assert.deepEqual(ctx.calls, ['POST approve', 'POST pay']);
  assert.equal(ctx.prop.serverApproval.status, 'confirmed');
  assert.equal(ctx.order.kpOnline.depositStatus, 'paid');
  assert.equal(ctx.order.kpDepositSync, undefined);
  assert.equal(ctx.alerts.length, 0);
});

// UI stage 1 (b4, 2026-12-06): «Клиент уже согласен» reads the very /approve run that the
// acceptance started (no second request); the deposit form waits for its answer.
test('the manual /approve run is handed to the button once; an old KP or an online signature hands nothing', async () => {
  assert.match(html, /^const premiumManualApprovalRuns = new Map\(\);$/m);
  const ctx = kpWorld();
  vm.runInContext('var premiumManualApprovalRuns = new Map();', ctx);
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
  const handoff = vm.runInContext("premiumManualApprovalRuns.get('o')", ctx);
  assert.equal(handoff.proposalId, 'p1');
  const result = await handoff.run;
  assert.equal(result.ok, true);
  assert.deepEqual(ctx.calls, ['POST approve'], 'the button reads the same request');
  assert.equal(ctx.alerts.length, 0, 'success is reported by the button, not by a second alert');

  const refused = kpWorld({ replies: { approve: [{ status: 409, body: { errors: [{ code: 'missing_selection', message: 'no selection' }] } }] } });
  vm.runInContext('var premiumManualApprovalRuns = new Map();', refused);
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', refused);
  const answer = await vm.runInContext("premiumManualApprovalRuns.get('o').run", refused);
  assert.equal(answer.ok, false);
  assert.equal(answer.code, 'missing_selection');
  assert.match(refused.alerts[0], /missing_selection/, 'the refusal is explained once');

  for (const [label, world, args] of [['old KP', kpWorld({ canonical: false }), ''], ['online', kpWorld(), ', { signedOnline: true }']] as const) {
    vm.runInContext('var premiumManualApprovalRuns = new Map();', world);
    vm.runInContext(`premiumMarkLatestProposalAccepted(order${args})`, world);
    assert.equal(vm.runInContext('premiumManualApprovalRuns.size', world), 0, label);
  }
});

test('without a server KP nothing is sent; an online signature sends no extra /approve', async () => {
  const local = kpWorld({ canonical: false });
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', local);
  await flush();
  assert.deepEqual(local.calls, []);
  assert.equal(local.prop.status, 'Accepted');

  const online = kpWorld();
  vm.runInContext('premiumMarkLatestProposalAccepted(order, { signedOnline: true })', online);
  await flush();
  assert.deepEqual(online.calls, []);
  assert.equal(online.prop.serverApproval.status, 'confirmed');
  assert.equal(online.prop.acceptedBy, 'client');
  assert.match(fn(stages, 'premiumApplyServerProposalState'), /changeStatus\(oid, 'proposal_accepted', null, \{[^}]*proposalSignedOnline: true, signedProposalItems: [^}]*\}\)/);
});

test('a double press sends one /approve and one /pay', async () => {
  const ctx = kpWorld();
  await Promise.all([vm.runInContext('premiumApproveCanonicalProposal(prop)', ctx), vm.runInContext('premiumApproveCanonicalProposal(prop)', ctx)]);
  assert.deepEqual(ctx.calls, ['POST approve']);
  await Promise.all([vm.runInContext('syncServerDepositPaid(order)', ctx), vm.runInContext('syncServerDepositPaid(order)', ctx)]);
  assert.deepEqual(ctx.calls, ['POST approve', 'POST pay']);
});

test('missing_selection is shown with its reason; the deposit is not shown paid and /pay is not tried', async () => {
  const approve = deferred();
  const ctx = kpWorld({ replies: { approve: [approve.promise] } });
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
  ctx.order.depositReceived = true;
  ctx.order.payments.push({ amount: 500 });
  const pay = vm.runInContext('syncServerDepositPaid(order)', ctx);
  approve.resolve({ status: 409, body: { errors: [{ code: 'missing_selection', message: 'At least one selected proposal item is required before approval.' }] } });
  await pay; await flush();
  assert.deepEqual(ctx.calls, ['POST approve']);
  assert.equal(ctx.prop.serverApproval.status, 'failed');
  assert.equal(ctx.prop.serverApproval.code, 'missing_selection');
  assert.match(ctx.alerts.join('\n'), /missing_selection/);
  assert.equal(ctx.order.kpOnline.depositStatus, 'pending');
  assert.equal(ctx.order.kpDepositSync.status, 'failed');
  assert.equal(ctx.order.payments.length, 1, 'the payment stays in the CRM journal once');
  const notice = vm.runInContext('premiumKpSyncNoticeHtml(order, prop)', ctx);
  assert.match(notice, /Согласие по КП записано только в CRM/);
  assert.match(notice, /аванс в КП ещё не подтверждён/);
  assert.match(html, /premiumResyncProposalApproval\('\$\{prop\.token\}'\)">Подтвердить согласие на сервере<\/button>/, 'the KP window keeps the explicit retry');
});

test('409 or no connection on /pay: one payment, the deposit not shown paid, and no /approve from the 409', async () => {
  for (const reply of [{ status: 409, body: { errors: [{ code: 'proposal_not_approved' }] } }, 'network'] as Reply[]) {
    const ctx = kpWorld({ replies: { pay: [reply] } });
    ctx.prop.status = 'Accepted';
    ctx.order.status = 'proposal_accepted';
    ctx.order.depositReceived = true;
    ctx.order.payments.push({ amount: 500 });
    const result = await vm.runInContext('syncServerDepositPaid(order)', ctx);
    assert.equal(result.ok, false);
    assert.deepEqual(ctx.calls, ['POST pay'], 'a 409 never calls /approve by itself');
    assert.equal(ctx.order.kpOnline.depositStatus, 'pending');
    assert.equal(ctx.order.kpDepositSync.code, reply === 'network' ? 'network' : 'proposal_not_approved');
    assert.equal(ctx.order.payments.length, 1);
  }
});

test('a /pay answer for another deposit is not taken as this one paid', async () => {
  const ctx = kpWorld({ replies: { pay: [{ status: 200, body: { data: { deposit: { deposit_id: 'other', status: 'paid' } } } }] } });
  ctx.order.depositReceived = true;
  await vm.runInContext('syncServerDepositPaid(order)', ctx);
  assert.equal(ctx.order.kpOnline.depositStatus, 'pending');
});

test('the explicit «Подтвердить согласие на сервере» approves, then sends the recorded deposit once', async () => {
  const ctx = kpWorld();
  ctx.prop.status = 'Accepted';
  ctx.order.status = 'proposal_accepted';
  ctx.order.depositReceived = true;
  ctx.order.payments.push({ amount: 500 });
  ctx.order.kpDepositSync = { status: 'failed', code: 'proposal_not_approved' };
  await vm.runInContext("premiumResyncProposalApproval('t')", ctx);
  assert.deepEqual(ctx.calls, ['POST approve', 'POST pay']);
  assert.equal(ctx.order.kpOnline.depositStatus, 'paid');
  assert.equal(ctx.order.kpDepositSync, undefined);
  assert.match(ctx.alerts.at(-1), /подтверждено сервером/);
  assert.equal(ctx.order.payments.length, 1);
});

test('the server approval keeps a signature made at the same moment (AGREEMENT_SIGNED)', () => {
  const service = readFileSync('src/features/proposals/service.ts', 'utf8');
  const approve = service.slice(service.indexOf('export async function approveProposal('), service.indexOf('export async function createDepositForProposal('));
  assert.match(approve, /if \(proposal\.project\?\.project_id \|\| isProposalPublicLocked\(proposal\.status\)\)/);
  assert.match(approve, /tx\.proposal\.updateMany\(\{[\s\S]*notIn: \[PROPOSAL_STATUSES\.AGREEMENT_SIGNED, PROPOSAL_STATUSES\.APPROVED, PROPOSAL_STATUSES\.EXPIRED, PROPOSAL_STATUSES\.SUPERSEDED\][\s\S]*if \(changed\.count !== 1\) \{/);
  assert.doesNotMatch(approve, /tx\.proposal\.update\(\{/);
});

// P0 review #6: the client's selection is re-checked inside the same conditional update.
test('approval re-checks the selection in the same statement; an emptied selection is missing_selection', () => {
  const service = readFileSync('src/features/proposals/service.ts', 'utf8');
  const approve = service.slice(service.indexOf('export async function approveProposal('), service.indexOf('export async function createDepositForProposal('));
  assert.match(approve, /tx\.proposal\.updateMany\(\{\s*where: \{\s*proposal_id: proposalId,\s*status: \{[\s\S]*?\},\s*selected_total_amount: \{ gt: 0 \},\s*\}/);
  assert.match(approve, /toNumber\(now\.selected_total_amount\) <= 0\s*\? \("missing_selection" as const\)/);
  assert.match(approve, /if \(outcome === "missing_selection"\) \{\s*return "missing_selection" as const;/);
});

// P0 review #5: two /pay at once — only the request that moves the deposit writes the events.
test('/pay moves the deposit to paid conditionally; the second request gets the saved deposit', () => {
  const service = readFileSync('src/features/proposals/service.ts', 'utf8');
  const pay = service.slice(service.indexOf('export async function markDepositPaid('));
  assert.match(pay, /tx\.deposit\.updateMany\(\{\s*where: \{\s*deposit_id: depositId,\s*status: \{ not: DEPOSIT_STATUSES\.PAID \},/);
  assert.match(pay, /if \(changed\.count !== 1\) return \{ updated, moved: false \};[\s\S]*await onDepositPaid\(tx/);
  assert.match(pay, /if \(!transition\.moved\) \{\s*return \{\s*deposit: serializeDepositRecord\(paid\),/);
  assert.doesNotMatch(pay.slice(0, pay.indexOf('logSalesActivity')), /tx\.deposit\.update\(\{/);
});

// P0 review #4: the manual approval and the deposit belong to the project's current KP version.
function versionWorld() {
  const ctx = kpWorld();
  const newer: any = { token: 't2', orderId: 'o', status: 'Accepted', version: 2, canonicalProposalId: 'p2' };
  ctx.db.proposals.push(newer);
  ctx.newer = newer;
  ctx.getPremiumProposalByOrder = () => newer;
  return ctx;
}

test('an older open KP version is not sent to /approve when the newer one is current', async () => {
  const ctx = versionWorld();
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
  await flush();
  assert.deepEqual(ctx.calls, [], 'no /approve for the older version');
  const result = await vm.runInContext("premiumResyncProposalApproval('t')", ctx);
  assert.equal(result, null);
  assert.match(ctx.alerts.join('\n'), /не текущая версия КП/);
  assert.deepEqual(ctx.calls, []);
});

test('a newer KP version that appears while /approve runs: its deposit is not sent', async () => {
  const approve = deferred();
  const ctx = kpWorld({ replies: { approve: [approve.promise] } });
  ctx.prop.status = 'Accepted';
  ctx.order.status = 'proposal_accepted';
  ctx.order.depositReceived = true;
  ctx.order.kpOnline.proposalId = 'p1';
  const run = vm.runInContext("premiumResyncProposalApproval('t')", ctx);
  await flush();
  ctx.getPremiumProposalByOrder = () => ({ orderId: 'o', canonicalProposalId: 'p2', version: 2 });
  approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
  const result = await run;
  assert.equal(result.code, 'proposal_superseded');
  assert.deepEqual(ctx.calls, ['POST approve'], 'no /pay after the pinned version stopped being current');
});

// P0 review #4, round 3: /pay waiting on /approve re-checks the KP version and the deposit.
test('/pay waiting for /approve is not sent when the KP version or the deposit changed meanwhile', async () => {
  for (const change of ['version', 'deposit', 'linked']) {
    const approve = deferred();
    const ctx = kpWorld({ replies: { approve: [approve.promise] } });
    const urls: string[] = [];
    const baseFetch = ctx.fetch;
    ctx.fetch = (url: string, init: any) => { urls.push(url); return baseFetch(url, init); };
    vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
    ctx.order.depositReceived = true;
    ctx.order.payments.push({ amount: 500 });
    // An older record without the link (no kpOnline.proposalId) is covered too.
    const pay = vm.runInContext('syncServerDepositPaid(order)', ctx);
    await flush();
    if (change === 'version') ctx.getPremiumProposalByOrder = () => ({ orderId: 'o', canonicalProposalId: 'p2', version: 2 });
    if (change === 'deposit') ctx.order.kpOnline = { depositId: 'd2', depositStatus: 'pending', proposalId: 'p1' };
    if (change === 'linked') ctx.order.kpOnline.proposalId = 'p2';
    approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
    const result = await pay; await flush();
    assert.equal(result.code, 'proposal_superseded', change);
    assert.equal(urls.some(url => url.includes('/deposits/d1/')), false, `${change}: no /pay for the old deposit`);
    if (change === 'deposit') {
      // The new deposit of the same, current version is sent by the confirmed approval itself.
      assert.deepEqual(urls.filter(url => url.endsWith('/pay')), ['/api/v1/deposits/d2/pay']);
    } else {
      assert.deepEqual(ctx.calls, ['POST approve'], `${change}: no /pay for the old KP version`);
      assert.notEqual(ctx.order.kpOnline.depositStatus, 'paid', change);
      assert.equal(ctx.order.kpDepositSync.code, 'proposal_superseded', change);
      assert.match(ctx.order.kpDepositSync.message, /не текущая версия КП/, change);
    }
  }
  // Unchanged version and deposit: /pay goes after /approve as before.
  const approve = deferred();
  const ctx = kpWorld({ replies: { approve: [approve.promise] } });
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
  ctx.order.depositReceived = true;
  const pay = vm.runInContext('syncServerDepositPaid(order)', ctx);
  await flush();
  approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
  assert.equal((await pay).ok, true);
  assert.deepEqual(ctx.calls, ['POST approve', 'POST pay']);
});

// P0 review #4, round 4: a sync replaces the project object while /approve runs — the check
// reads the CURRENT object from the live state (getOrder by id), not the captured one.
test('/pay waiting for /approve re-reads the project from the live state when its object was replaced', async () => {
  for (const change of ['deposit', 'linked']) {
    const approve = deferred();
    const ctx = kpWorld({ replies: { approve: [approve.promise] } });
    const urls: string[] = [];
    const baseFetch = ctx.fetch;
    ctx.fetch = (url: string, init: any) => { urls.push(url); return baseFetch(url, init); };
    vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
    ctx.order.depositReceived = true;
    ctx.order.kpOnline.proposalId = 'p1';
    const pay = vm.runInContext('syncServerDepositPaid(order)', ctx);
    await flush();
    // The captured object keeps d1/p1; the live state now holds a new object for the project.
    const replaced: any = structuredClone({ ...ctx.order, kpOnline: change === 'deposit'
      ? { depositId: 'd2', depositStatus: 'pending', proposalId: 'p1' }
      : { depositId: 'd1', depositStatus: 'pending', proposalId: 'p2' } });
    ctx.getOrder = () => replaced;
    approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
    const result = await pay; await flush();
    assert.equal(result.code, 'proposal_superseded', change);
    assert.equal(urls.some(url => url.includes('/deposits/d1/pay')), false, `${change}: no /pay for the old deposit`);
    // Round 5: the reason is shown on the current project object only while it still waits for
    // the same deposit; a new deposit (d2) keeps its own state.
    if (change === 'linked') assert.equal(replaced.kpDepositSync?.code, 'proposal_superseded', `${change}: the reason is shown on the current project object`);
    else {
      assert.equal(replaced.kpDepositSync, undefined, `${change}: the old deposit's answer does not touch the new deposit`);
      // The confirmed approval then sends the live project's own deposit (round 5 (a)).
      assert.deepEqual(urls.filter(url => url.endsWith('/pay')), ['/api/v1/deposits/d2/pay']);
    }
    if (change === 'linked') assert.notEqual(replaced.kpOnline.depositStatus, 'paid', change);
  }
  // The same project object replaced by an identical copy: /pay goes, and «paid» lands on the live copy.
  const approve = deferred();
  const ctx = kpWorld({ replies: { approve: [approve.promise] } });
  vm.runInContext('premiumMarkLatestProposalAccepted(order)', ctx);
  ctx.order.depositReceived = true;
  const pay = vm.runInContext('syncServerDepositPaid(order)', ctx);
  await flush();
  const copy: any = structuredClone(ctx.order);
  ctx.getOrder = () => copy;
  approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
  assert.equal((await pay).ok, true);
  assert.deepEqual(ctx.calls, ['POST approve', 'POST pay']);
  assert.equal(copy.kpOnline.depositStatus, 'paid');
});

// P0 review #4, round 5 (a): after a manual /approve the deposit is read from the live project
// (getOrder by id), never from the object captured when the button was pressed.
test('manual approval: /pay goes for the deposit of the live project object, not the stale one', async () => {
  for (const change of ['deposit', 'paid'] as const) {
    const approve = deferred();
    const ctx = kpWorld({ replies: { approve: [approve.promise] } });
    const urls: string[] = [];
    const baseFetch = ctx.fetch;
    ctx.fetch = (url: string, init: any) => { urls.push(url); return baseFetch(url, init); };
    ctx.prop.status = 'Accepted';
    ctx.order.status = 'proposal_accepted';
    ctx.order.depositReceived = true;
    ctx.order.kpOnline.proposalId = 'p1';
    const run = vm.runInContext("premiumResyncProposalApproval('t')", ctx);
    await flush();
    // A sync replaced the project object while /approve was running; the captured one keeps d1.
    const live: any = structuredClone({ ...ctx.order, kpOnline: change === 'deposit'
      ? { depositId: 'd2', depositStatus: 'pending', proposalId: 'p1' }
      : { depositId: 'd1', depositStatus: 'paid', proposalId: 'p1' } });
    ctx.getOrder = () => live;
    approve.resolve({ status: 200, body: { data: { proposal: { status: 'approved' } } } });
    const result = await run; await flush();
    assert.equal(result.ok, true, change);
    assert.equal(urls.some(url => url.includes('/deposits/d1/pay')), false, `${change}: no /pay for the stale deposit`);
    if (change === 'deposit') assert.deepEqual(urls.filter(url => url.endsWith('/pay')), ['/api/v1/deposits/d2/pay'], 'the live deposit is sent');
    else assert.deepEqual(urls.filter(url => url.endsWith('/pay')), [], 'a deposit already paid on the live object is not resent');
    assert.equal(ctx.order.kpOnline.depositStatus, 'pending', `${change}: the stale object is not written`);
  }
});

// P0 review #4, round 5 (b): a late /pay refusal for an older deposit (or an older KP version)
// does not overwrite the state of the project's current deposit.
test('a late /pay refusal for an old deposit or KP version leaves the current deposit state alone', async () => {
  for (const change of ['deposit', 'version', 'paid', 'same'] as const) {
    const pay = deferred();
    const ctx = kpWorld({ replies: { pay: [pay.promise] } });
    ctx.prop.status = 'Accepted';
    ctx.order.status = 'proposal_accepted';
    ctx.order.depositReceived = true;
    ctx.order.kpOnline.proposalId = 'p1';
    const run = vm.runInContext('syncServerDepositPaid(order)', ctx);
    await flush();
    assert.deepEqual(ctx.calls, ['POST pay']);
    const currentSync = { status: 'pending', depositId: 'd2', marker: 'current' };
    if (change === 'deposit') { ctx.order.kpOnline = { depositId: 'd2', depositStatus: 'pending', proposalId: 'p2' }; ctx.order.kpDepositSync = currentSync; }
    if (change === 'version') {
      ctx.order.kpOnline.proposalId = 'p2';
      ctx.getPremiumProposalByOrder = () => ({ orderId: 'o', canonicalProposalId: 'p2', version: 2 });
    }
    if (change === 'paid') ctx.order.kpOnline.depositStatus = 'paid';
    pay.resolve({ status: 409, body: { errors: [{ code: 'proposal_not_approved' }] } });
    const result = await run; await flush();
    assert.equal(result.ok, false, change);
    if (change === 'deposit') {
      assert.equal(ctx.order.kpDepositSync, currentSync, 'the current deposit state is kept');
      assert.deepEqual(ctx.order.kpOnline, { depositId: 'd2', depositStatus: 'pending', proposalId: 'p2' });
    } else if (change === 'same') {
      assert.equal(ctx.order.kpDepositSync.code, 'proposal_not_approved', 'the same deposit and version: the refusal is shown');
    } else {
      assert.equal(ctx.order.kpDepositSync, undefined, `${change}: the old answer is not written`);
    }
  }
});

test('a deposit the server linked to an older KP version is not sent to /pay', async () => {
  const ctx = kpWorld();
  ctx.order.depositReceived = true;
  ctx.order.kpOnline.proposalId = 'p0';
  const result = await vm.runInContext('syncServerDepositPaid(order)', ctx);
  assert.equal(result.code, 'proposal_superseded');
  assert.deepEqual(ctx.calls, []);
  // Older records without the link keep their previous path.
  delete ctx.order.kpOnline.proposalId;
  await vm.runInContext('syncServerDepositPaid(order)', ctx);
  assert.deepEqual(ctx.calls, ['POST pay']);
});

test('a late GET answer for an older KP version does not touch the current version', () => {
  const order: any = { id: 'o', status: 'proposal_accepted', payments: [], timeline: [], kpOnline: { proposalId: 'p2', depositId: 'd2', depositStatus: 'pending' } };
  const ctx = world(order, { status: 'Accepted', canonicalProposalId: 'p2' });
  ctx.server = { proposal_id: 'p1', status: 'approved', deposit: { deposit_id: 'd1', amount: 100, status: 'paid' } };
  assert.equal(vm.runInContext("premiumApplyServerProposalState('o', server, 'p1')", ctx), false);
  assert.equal(order.kpOnline.depositId, 'd2');
  assert.equal(order.depositReceived, undefined);
  // The answer for the current version is applied and remembers which KP the deposit belongs to.
  ctx.server = { proposal_id: 'p2', status: 'approved', deposit: { deposit_id: 'd2', amount: 100, status: 'pending' } };
  vm.runInContext("premiumApplyServerProposalState('o', server, 'p2')", ctx);
  assert.equal(order.kpOnline.proposalId, 'p2');
});

test('opening the project reads the KP from the server; the deposit step names the client’s choice', () => {
  assert.match(fn(stages, 'projectFeedHtml'), /setTimeout\(\(\) => premiumSyncClientProposal\(o\.id\), 0\);/);
  assert.match(fn(stages, 'premiumSyncClientProposal'), /const requestedId = prop\.canonicalProposalId;\n\s*fetch\(`\/api\/v1\/proposals\/\$\{encodeURIComponent\(requestedId\)\}`/);
  assert.match(fn(stages, 'premiumSyncClientProposal'), /premiumApplyServerProposalState\(oid, server, requestedId(?:, \{ background \})?\)/);
  assert.match(html, /Клиент подписал КП и выбрал \$\{paymentMethodLabel\(kpOnlinePaymentMethod\(o\.kpOnline\.method\)\)\}/);
});
