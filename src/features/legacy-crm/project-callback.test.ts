import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-26: «клиент говорит: наберите меня через неделю. Нужно пометить, чтобы напомнило… и чтобы
// автоматические касания не шли и не надоедали». «Перезвонить» on a project holds automatic messages to its client
// until the date; visit notices and the manager's own messages still go; after «Позвонил» nothing piles up.
type Row = Record<string, any>;
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const fn = (name: string) => {
  const start = html.search(new RegExp(`(?:async )?function ${name}\\(`));
  assert.ok(start >= 0, name);
  return html.slice(start, html.indexOf('\n}', start) + 2);
};

function sandbox(now = Date.parse('2026-12-09T22:10:00Z')) {
  const RealDate = Date;
  class FixedDate extends RealDate {
    constructor(...args: any[]) { super(...((args.length ? args : [now]) as [])); }
    static now() { return now; }
  }
  const db: Row = { tasks: [], orders: [{ id: 'o1', number: 'R-1', clientId: 'c1', status: 'proposal_sent', managerId: 'u-dan', timeline: [] }], clients: [{ id: 'c1', name: 'Anna Lee', phone: '+18185550100', smsConsent: true }], settings: {} };
  const fields: Row = { 'callback-quick': { value: 'week' }, 'callback-at': { value: '' }, 'callback-note': { value: '  на ремонте,  после праздников ' } };
  const sent: string[] = [];
  const context: Row = {
    Date: FixedDate, db, state: {}, sent,
    getOrder: (id: string) => db.orders.find((o: Row) => o.id === id),
    getClient: (id: string) => db.clients.find((c: Row) => c.id === id),
    currentUser: () => ({ id: 'u-dan' }), orderUserCanManage: () => true, orderUserCanAccess: () => true,
    uid: (() => { let n = 0; return () => `x${++n}`; })(),
    statusLabel: () => 'КП отправлено', save: () => {}, render: () => {}, closeModal: () => {}, alert: (text: string) => { throw new Error(text); },
    academyEsc: (value: unknown) => String(value ?? ''),
    document: { getElementById: (id: string) => fields[id] ?? null, querySelectorAll: () => [] },
    projectClientAutoNotificationsAllowed: () => true,
    communicationSettings: () => ({ channels: {} }),
    communicationChannelEnabled: (channel: string) => { sent.push(channel); return false; },
    recordCommunicationDispatch: () => ({}),
    pushInAppNotification: () => {}, clientEmailAllowed: () => false, T: (key: string) => key,
  };
  vm.createContext(context);
  for (const name of ['callbackPauseActive', 'orderCallbackPause', 'callbackOpenPause', 'callbackWhenText', 'callbackQuickAt', 'renderCallbackPauseControl', 'saveProjectCallback', 'finishProjectCallback', 'dispatchClientCommunication']) {
    vm.runInContext(fn(name), context);
  }
  return context;
}

test('«Перезвонить» on a project: task with name, phone, what he said and his status; pause on project and client', () => {
  const ctx = sandbox();
  assert.equal(vm.runInContext(`saveProjectCallback('o1')`, ctx), true);
  const [task] = ctx.db.tasks;
  assert.equal(task.title, '📞 Перезвонить: Anna Lee');
  assert.equal(task.source, 'callback');
  assert.equal(task.phone, '+18185550100');
  assert.equal(task.callbackNote, 'на ремонте, после праздников');
  assert.equal(task.callbackStatusThen, 'КП отправлено · R-1');
  assert.equal(task.responsibleId, 'u-dan');
  // A week from Wednesday 14:10 is Wednesday 14:30 Los Angeles.
  assert.equal(task.dueAt, '2026-12-16T22:30:00.000Z');
  assert.equal(ctx.db.orders[0].callbackPause.until, task.dueAt);
  assert.equal(ctx.db.clients[0].callbackPause.taskId, task.id);
  const card = vm.runInContext(`renderCallbackPauseControl(getOrder('o1'), true)`, ctx);
  assert.match(card, /Автосообщения на паузе до/);
  assert.match(card, /«на ремонте, после праздников»/);
  assert.match(card, /Позвонил/);
  assert.match(card, /Снять/);
  // A second promise moves the task, it does not double it.
  vm.runInContext(`saveProjectCallback('o1')`, ctx);
  assert.equal(ctx.db.tasks.filter((t: Row) => t.status === 'open').length, 1);
});

test('while paused: automatic status messages wait, visit notices and manual sends go', async () => {
  const ctx = sandbox();
  vm.runInContext(`saveProjectCallback('o1')`, ctx);
  await vm.runInContext(`dispatchClientCommunication(getOrder('o1'), 'Status', 'body', 'status_changed', { kind: 'status' })`, ctx);
  assert.deepEqual(ctx.sent, [], 'nothing reached the channels');
  assert.match(ctx.db.orders[0].timeline.at(-1).note, /не ушло: клиент просил перезвонить/);
  await vm.runInContext(`dispatchClientCommunication(getOrder('o1'), 'Visit', 'body', 'measure', { kind: 'operational' })`, ctx);
  assert.ok(ctx.sent.length > 0, 'a visit notice still goes');
  ctx.sent.length = 0;
  await vm.runInContext(`dispatchClientCommunication(getOrder('o1'), 'Hi', 'body', 'manual', { manual: true })`, ctx);
  assert.ok(ctx.sent.length > 0, 'the manager may still write himself');
});

test('«Позвонил» closes the task, ends the pause and starts a fresh automation window', async () => {
  const ctx = sandbox();
  vm.runInContext(`saveProjectCallback('o1')`, ctx);
  assert.equal(vm.runInContext(`finishProjectCallback('o1','done')`, ctx), true);
  assert.equal(ctx.db.tasks[0].status, 'done');
  assert.ok(ctx.db.orders[0].callbackPause.doneAt);
  assert.ok(ctx.db.orders[0].clientNotificationsEnabledAt, 'follow-ups due before now are not sent afterwards');
  assert.equal(vm.runInContext(`orderCallbackPause(getOrder('o1'))`, ctx), null);
  assert.match(vm.runInContext(`renderCallbackPauseControl(getOrder('o1'), true)`, ctx), /📞 Перезвонить/);
  await vm.runInContext(`dispatchClientCommunication(getOrder('o1'), 'Status', 'body', 'status_changed', { kind: 'status' })`, ctx);
  assert.ok(ctx.sent.length > 0);
});

test('the follow-up scheduler skips a paused project and never sends what fell inside the pause', () => {
  const body = fn('runFollowUpScheduler');
  assert.match(body, /orderCallbackPause\(o\)\) continue;/);
  assert.match(body, /dueAt >= heldFrom && dueAt <= heldTill\) continue;/);
});

test('quick choices on a project land in working hours: at night or in the evening, the morning of a working day', () => {
  const at = (now: string, kind: string) => vm.runInContext(`callbackQuickAt('${kind}', new Date(${Date.parse(now)})).toISOString()`, sandbox());
  // Wednesday Dec 9, 04:05 Los Angeles → a week later at 9:00, not 04:05.
  assert.equal(at('2026-12-09T12:05:00Z', 'week'), '2026-12-16T17:00:00.000Z');
  // 21:05 → tomorrow 9:00; 18:10 → morning too.
  assert.equal(at('2026-12-10T05:05:00Z', 'tomorrow'), '2026-12-10T17:00:00.000Z');
  assert.equal(at('2026-12-10T02:10:00Z', '3d'), '2026-12-12T17:00:00.000Z');
  // During the day the hour stays: 14:10 → 14:30.
  assert.equal(at('2026-12-09T22:10:00Z', 'tomorrow'), '2026-12-10T22:30:00.000Z');
  // Saturday night + 1 = Sunday → Monday 9:00.
  assert.equal(at('2026-12-13T06:00:00Z', 'tomorrow'), '2026-12-14T17:00:00.000Z');
});
