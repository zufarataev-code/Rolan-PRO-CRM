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
  assert.match(confirm, /flow\.kind === 'deposit' \|\| paymentCoversDeposit\(o, amount\)/);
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
      const reply = (replies[kind] || []).shift() ?? { status: 200, body: kind === 'approve' ? { data: { proposal: { status: 'approved' } } } : { data: { deposit: { deposit_id: 'd1', status: 'paid' } } } };
      if (reply === 'network') throw new Error('offline');
      const { status, body } = await reply;
      return { ok: status >= 200 && status < 300, status, json: async () => body };
    },
  };
  vm.createContext(ctx);
  vm.runInContext('const kpDepositSyncInFlight = new Map(); const premiumApproveInFlight = new Map();'
    + ['syncServerDepositPaid', 'premiumMarkLatestProposalAccepted', 'premiumApproveCanonicalProposal', 'premiumApprovalErrorText', 'premiumConfirmManualAcceptance', 'premiumResyncProposalApproval', 'premiumKpSyncNoticeHtml'].map(name => fn(html, name)).join(''), ctx);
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
  assert.match(fn(stages, 'premiumApplyServerProposalState'), /changeStatus\(oid, 'proposal_accepted', null, \{[^}]*proposalSignedOnline: true \}\)/);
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
  assert.match(approve, /tx\.proposal\.updateMany\(\{[\s\S]*notIn: \[PROPOSAL_STATUSES\.AGREEMENT_SIGNED, PROPOSAL_STATUSES\.APPROVED\][\s\S]*if \(changed\.count !== 1\) return false;/);
  assert.doesNotMatch(approve, /tx\.proposal\.update\(\{/);
});

test('opening the project reads the KP from the server; the deposit step names the client’s choice', () => {
  assert.match(fn(stages, 'projectFeedHtml'), /setTimeout\(\(\) => premiumSyncClientProposal\(o\.id\), 0\);/);
  assert.match(fn(stages, 'premiumSyncClientProposal'), /\/api\/v1\/proposals\/\$\{encodeURIComponent\(prop\.canonicalProposalId\)\}/);
  assert.match(html, /Клиент подписал КП и выбрал \$\{paymentMethodLabel\(kpOnlinePaymentMethod\(o\.kpOnline\.method\)\)\}/);
});
