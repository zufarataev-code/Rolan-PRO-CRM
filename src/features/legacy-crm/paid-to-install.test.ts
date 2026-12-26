import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-10-24: «и снова не могу назначить монтаж» — a project paid in full by
// Zelle still had to make and send a KP before installation.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

function world(order: any, readiness: string[] = []) {
  const calls: string[] = [];
  const ctx: any = {
    calls, state: { currentUserId: 'u_o1' }, getOrder: () => order, currentUser: () => ({ role: 'owner' }),
    orderUserCanSeeMoney: () => true, orderUserCanSeeInternalEconomics: () => true,
    orderRevenue: () => 3416.67, orderPaidTotal: (o: any) => (o.payments || []).reduce((s: number, p: any) => s + p.amount, 0),
    companyDepositFor: (t: number) => Math.min(t * 0.1, 1000), fmtMoney: (v: number) => '$' + v,
    projectEstimateReadiness: () => readiness, projectEstimateIsApproved: (o: any) => !!o.projectEstimateApprovedAt,
    projectEstimateApprovalSnapshot: () => ({}), projectEstimatePriceFingerprint: () => 'fp',
    save: () => calls.push('save'), render: () => {}, alert: (m: string) => calls.push('alert:' + m),
    changeStatus: (_: string, s: string, __: unknown, opts: any) => { calls.push('status:' + s + ':' + !!opts.skipWorkflowGuard); order.status = s; return true; },
    projectLines: (o: any) => o.lines || [{ id: 'l1' }], getPremiumProposalByOrder: () => order.proposal || null,
    projectAcceptProposalOffline: () => { calls.push('offline'); if (order.offlineYes !== false) order.status = 'proposal_accepted'; },
    scheduleInstallationPrompt: () => calls.push('install-window'),
  };
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'markOrderDepositReceived') + ['projectEnteredRetroactively', 'projectManualProposalAcceptAllowed', 'projectPaidShortcutStatuses', 'projectInstallShortcutStatuses', 'projectPaidWithoutProposal', 'projectPaidShortcutReady', 'projectPaidWithoutProposalAction', 'projectAcceptPaidWithoutProposal', 'projectInstallShortcutVisible', 'projectInstallShortcutHtml', 'premiumProposalFormed', 'projectStartInstallation'].map(n => fn(stages, n)).join(''), ctx);
  return ctx;
}

test('a project paid without a KP goes on to installation in one step', () => {
  const order: any = { id: 'o', status: 'measurement_done', payments: [{ amount: 3416.67 }], timeline: [] };
  const ctx = world(order);
  assert.equal(vm.runInContext('projectPaidWithoutProposal(getOrder())', ctx), true);
  assert.match(vm.runInContext('projectPaidWithoutProposalAction(getOrder()).title', ctx), /Оплачено → к монтажу/);
  vm.runInContext("projectAcceptPaidWithoutProposal('o')", ctx);
  assert.equal(order.status, 'proposal_accepted');
  assert.equal(order.depositReceived, true);
  assert.ok(order.projectEstimateApprovedAt);
  assert.ok(ctx.calls.includes('status:proposal_accepted:true'));
  assert.match(order.timeline.at(-1).note, /без КП — проект принят/);
});

test('no payment or a token payment keeps the KP path', () => {
  const ctx = world({ id: 'o', status: 'measurement_done', payments: [] });
  assert.equal(vm.runInContext('projectPaidWithoutProposal(getOrder())', ctx), false);
  const small = world({ id: 'o', status: 'measurement_done', payments: [{ amount: 20 }] });
  assert.equal(vm.runInContext('projectPaidWithoutProposal(getOrder())', small), false);
});

test('the paid shortcut comes before «Расчёт готов → КП» and «Отправить КП»', () => {
  const services = fn(html, 'projectServicesNextAction');
  assert.ok(services.indexOf('projectPaidShortcutReady(o)') < services.indexOf("title: 'Расчёт готов → КП'"));
  const next = fn(html, 'orderPrimaryNextAction');
  assert.ok(next.indexOf('projectPaidShortcutReady(o)') < next.indexOf("if (o.status === 'measurement_done') return projectProposalNextAction(o);"));
});

// Audit, 2026-11-17: a quick project (one total area) kept status «Новый» with the
// KP published and the deposit paid; «Назначить монтаж» never appeared.
test('a paid quick project still at «Новый» goes on to installation', () => {
  const order: any = { id: 'o', status: 'new', depositReceived: true, payments: [{ amount: 330 }], timeline: [] };
  const ctx = world(order);
  assert.equal(vm.runInContext('projectPaidWithoutProposal(getOrder())', ctx), true);
  const services = fn(html, 'projectServicesNextAction');
  assert.ok(services.indexOf('projectPaidShortcutReady(o)') < services.indexOf('if (!projectMeasurementSettled(o))'), 'payment is checked before the measurement step');
  vm.runInContext("projectStartInstallation('o')", ctx);
  assert.equal(order.status, 'proposal_accepted');
  assert.deepEqual(ctx.calls.filter((c: string) => c === 'install-window'), ['install-window']);
});

test('«Назначить монтаж» stays on the card until the crew is booked', () => {
  // Owner, 2026-12-26: before the client accepts (or pays), only a project entered after the fact offers it.
  const order: any = { id: 'o', status: 'measurement_done', payments: [], timeline: [], historyMode: true };
  const ctx = world(order);
  const visible = (primary: string) => vm.runInContext(`projectInstallShortcutVisible(getOrder(), { onclick: ${JSON.stringify(primary)} })`, ctx);
  assert.equal(visible("openProposalWizard('o')"), true);
  assert.match(vm.runInContext("projectInstallShortcutHtml(getOrder(), { onclick: '' })", ctx), /projectStartInstallation\('o'\)/);
  assert.equal(visible("scheduleInstallationPrompt('o')"), false, 'no second button when the next step is already installation');
  assert.equal(visible("projectAcceptPaidWithoutProposal('o')"), false);
  order.status = 'installation_scheduled';
  assert.equal(visible("openProposalWizard('o')"), false, 'a booked project plans in its own window');
  order.status = 'measurement_done'; order.lines = [];
  assert.equal(visible(''), false, 'nothing to install without services');
  // UI stage 1 (a2, Codex decision): the shortcut lives in the «Монтаж» stage window, not beside «Следующий шаг».
  assert.ok(!stages.includes('${projectInstallShortcutHtml(o, primary)}</div>'), 'not beside the next step');
  const schedule = html.slice(html.indexOf('  const scheduleBody = `'), html.indexOf('  const financeBody = '));
  assert.match(schedule, /\$\{o\.status !== 'proposal_accepted' && typeof projectInstallShortcutHtml === 'function' \? projectInstallShortcutHtml\(o, primary\) : ''\}/, 'the installation window offers it before «КП принято»');
  assert.ok(schedule.indexOf("title: 'Монтаж'") < schedule.indexOf('projectInstallShortcutHtml(o, primary)'));
});

test('the shortcut records the client\'s yes the way the project allows', () => {
  // A project entered after the fact: the client agreed earlier, the manual step stays.
  const published: any = { id: 'o', status: 'measurement_done', payments: [], timeline: [], proposal: { publishedAt: '2026-11-17' }, historyMode: true };
  const a = world(published);
  vm.runInContext("projectStartInstallation('o')", a);
  assert.deepEqual(a.calls, ['offline', 'install-window']);

  const declined: any = { id: 'o', status: 'proposal_sent', payments: [], timeline: [], proposal: { publishedAt: '2026-11-17' }, offlineYes: false, historyMode: true };
  const b = world(declined);
  vm.runInContext("projectStartInstallation('o')", b);
  assert.deepEqual(b.calls, ['offline'], 'no window when the manager cancels the confirm');

  // Owner, 2026-12-26: a funnel project's KP at the client is accepted by the client only; the shortcut is
  // neither shown nor able to accept it.
  const funnel: any = { id: 'o', status: 'proposal_sent', payments: [], timeline: [], proposal: { publishedAt: '2026-11-17' } };
  const f = world(funnel);
  assert.equal(vm.runInContext("projectInstallShortcutVisible(getOrder(), { onclick: '' })", f), false);
  vm.runInContext("projectStartInstallation('o')", f);
  assert.equal(funnel.status, 'proposal_sent');
  assert.equal(f.calls.length, 1);
  assert.match(f.calls[0], /^alert:Монтаж назначают после того, как клиент принял КП по своей ссылке или оплатил/);

  const bare: any = { id: 'o', status: 'new', payments: [], timeline: [], historyMode: true };
  const c = world(bare);
  vm.runInContext("projectStartInstallation('o')", c);
  assert.equal(bare.status, 'new');
  assert.match(c.calls[0], /^alert:.*сформируйте КП или отметьте оплату/);

  const accepted: any = { id: 'o', status: 'proposal_accepted', payments: [], timeline: [] };
  const d = world(accepted);
  vm.runInContext("projectStartInstallation('o')", d);
  assert.deepEqual(d.calls, ['install-window']);
});

// Codex review on #617: a paid project with a pending service or missing sizes cannot be
// accepted by payment yet, so its card keeps the measurement step instead of a dead end.
test('a paid project with an unfinished estimate keeps its measurement step', () => {
  const order: any = { id: 'o', status: 'new', depositReceived: true, payments: [{ amount: 330 }], timeline: [] };
  const ctx = world(order, ['размеры окон']);
  assert.equal(vm.runInContext('projectPaidWithoutProposal(getOrder())', ctx), true);
  assert.equal(vm.runInContext('projectPaidShortcutReady(getOrder())', ctx), false);
  assert.equal(vm.runInContext('projectPaidShortcutReady(getOrder())', world(order)), true);
});
