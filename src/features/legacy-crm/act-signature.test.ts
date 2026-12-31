import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-20: «никто не может подписать кроме клиента» — the act is signed only by the
// client on their own link. The CRM's messages open as CRM cards instead of browser windows.

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
type Row = Record<string, any>;
function slice(from: string, to: string) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `slice ${from}`);
  return html.slice(start, end);
}

function actContext(order: Row, extra: Row = {}) {
  const calls: string[] = [];
  const sent: Row[] = [];
  const c: any = vm.createContext({
    console,
    state: { currentUserId: 'u_mgr', modal: '' },
    db: { settings: { companyName: 'RolanPRO' } },
    getOrder: () => order,
    getClient: () => ({ name: 'Michael Brown' }),
    orderAddress: () => '14500 Ventura Blvd',
    projectLines: () => [{ name: 'Ceramic', qty: 42, unitShort: 'sq ft' }, { name: 'Силикон', qty: 54, unitShort: 'lin ft', excluded: false }],
    projectProposalLineTitle: (line: Row) => (line.name === 'Ceramic' ? 'Solar Window Film — Madico Sunscape Select 15' : 'Structural Silicone'),
    measureAllWindows: () => [{ win: { qty: 1 } }, { win: { qty: 1 } }],
    orderRevenue: () => 1234.567,
    orderAmountDue: () => 734.57,
    fmtMoneyCents: (v: number) => `$${v.toFixed(2)}`,
    academyEsc: (v: unknown) => String(v ?? ''),
    fmtDateTime: (v: string) => v,
    render: () => calls.push('render'),
    save: () => calls.push('save'),
    closeModal: () => calls.push('close'),
    alert: (m: string) => calls.push(`alert:${m}`),
    confirm: () => true,
    fetch: async (url: string) => { calls.push(`fetch:${url}`); return { ok: true, json: async () => ({ data: { url: 'https://crm.example/act/TOKEN' } }) }; },
    dispatchClientCommunication: async (_o: Row, subject: string, body: string, key: string, opts: Row) => { sent.push({ subject, body, key, ...opts }); return ['SMS отправлено']; },
    orderUserCanManage: () => true,
    currentUser: () => ({ id: 'u_mgr', role: 'manager' }),
    ROLANPRO_CLOUD: true,
    cloudReady: true,
    cloudPersistConfirmed: async () => { calls.push('persist'); return true; },
    ...extra,
  });
  vm.runInContext(slice('const ACT_POST_STATUSES = ', 'function openSignedActDocument(oid)'), c);
  return { c, calls, sent };
}

test('the team cannot sign the act: the act window only sends the client their own link', async () => {
  const order: Row = { id: 'o', number: 'R-1', clientId: 'c', status: 'installation_done', timeline: [] };
  const { c, calls, sent } = actContext(order);
  c.openActSignature('o');
  assert.match(c.state.modal, /Акт подписывает только клиент — по своей ссылке/);
  assert.match(c.state.modal, /Solar Window Film — Madico Sunscape Select 15 — 42 sq ft/);
  assert.match(c.state.modal, /sendClientActLink\('o'\)">Отправить клиенту ссылку/);
  assert.doesNotMatch(c.state.modal, /canvas|act-sign-pad|act-sign-name|Подписать/);

  await c.sendClientActLink('o');
  assert.ok(calls.indexOf('persist') >= 0 && calls.indexOf('persist') < calls.indexOf('fetch:/api/v1/legacy-crm/act-link?order=o'), 'the server holds the act before the link is made');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].key, 'act_link_client_notice');
  assert.equal(sent[0].manual, true);
  assert.match(sent[0].smsBody, /sign the certificate of completion here: https:\/\/crm\.example\/act\/TOKEN/);
  assert.match(sent[0].emailBody, /After you sign, the page shows the balance due and how to pay\./);
  assert.equal(order.status, 'installation_done', 'sending the link does not sign anything');
  assert.equal(order.actSignature, undefined);
  assert.ok(order.actRequest.sentAt);
  assert.deepEqual(order.actRequest.work, ['Solar Window Film — Madico Sunscape Select 15 — 42 sq ft', 'Structural Silicone — 54 lin ft']);
  assert.equal(order.actRequest.windows, 2);
  assert.equal(order.actRequest.total, 1234.57);
  assert.equal(order.timeline.at(-1).key, 'act_link_sent');
  c.openActSignature('o');
  assert.match(c.state.modal, /Отправить ссылку ещё раз/);

  // An installer sees who signs; there is nothing to sign or send.
  const installer = actContext({ id: 'o', number: 'R-1', status: 'installation_done' }, { orderUserCanManage: () => false, currentUser: () => ({ id: 'u_inst', role: 'installer' }) });
  installer.c.openActSignature('o');
  assert.match(installer.c.state.modal, /Ссылку на подпись клиенту отправляет менеджер/);
  assert.doesNotMatch(installer.c.state.modal, /sendClientActLink|copyClientActLink/);
  await installer.c.sendClientActLink('o');
  assert.equal(installer.sent.length, 0);
});

test('the link is not sent or copied until the server holds the act', async () => {
  const order: Row = { id: 'o', number: 'R-1', clientId: 'c', status: 'installation_done', timeline: [] };
  const { c, calls, sent } = actContext(order, { cloudPersistConfirmed: async () => false });
  await c.sendClientActLink('o');
  await c.copyClientActLink('o');
  assert.equal(sent.length, 0);
  assert.ok(!calls.some(call => call.startsWith('fetch:')), 'no link is made');
  assert.equal(calls.filter(call => call.startsWith('alert:Акт ещё не сохранён на сервере')).length, 2);
  assert.equal(order.actRequest.sentAt, undefined);
  const notice = slice('async function autoNotifyClient(o, statusKey) {', '// ---------- NOTIFICATIONS ----------');
  assert.match(notice, /if \(actLink && !\(await persistClientActRequest\(o\)\)\) actLink = '';/);
  assert.ok(notice.indexOf('persistClientActRequest') < notice.indexOf('dispatchClientCommunication'));
});

test('after the client signs, the act opens and the payment step follows', () => {
  const order: Row = { id: 'o', number: 'R-1', status: 'act_signed', actSignature: { name: 'Michael Brown', signedAt: '2026-12-20T18:00:00.000Z', via: 'client_link', work: ['Film — 10 sq ft'] } };
  const { c } = actContext(order);
  c.openActSignature('o');
  assert.match(c.state.modal, /✓ Клиент подписал акт: Michael Brown/);
  assert.match(c.state.modal, /по своей ссылке/);
  assert.match(c.state.modal, /openSignedActDocument\('o'\)">Открыть акт/);
  assert.match(c.state.modal, /openPaymentModal\('o',\{kind:'final',thenStatus:'payment_received'\}\)">Получить оплату · \$734\.57/);
});

test('no status change skips the client signature, also in «режим наладки»; old projects keep their close', () => {
  const order: Row = { id: 'o', status: 'installation_done' };
  const { c, calls } = actContext(order);
  for (const status of ['act_signed', 'payment_received', 'completed', 'review_received']) {
    assert.equal(c.actStatusNeedsClient(order, status), true, status);
  }
  assert.ok(calls.some(call => call.startsWith('alert:Акт подписывает только клиент')));
  assert.equal(c.actStatusNeedsClient(order, 'installation_in_progress'), false);
  assert.equal(c.actStatusNeedsClient({ ...order, actSignature: { name: 'A' } }, 'act_signed'), false, 'signed by the client');
  assert.equal(c.actStatusNeedsClient({ id: 'p', status: 'act_signed' }, 'payment_received'), false, 'already past the act');
  for (const marker of ['quickEntry', 'quickEntryDraft', 'quickProjectImportedCompleted', 'historyMode', '_imported']) {
    assert.equal(c.actStatusNeedsClient({ id: 'h', status: 'installation_done', [marker]: true }, 'completed'), false, marker);
  }
  const status = slice('function changeStatus(orderId, newStatus, by, opts = {}) {', '// Owner, 2026-10-27: «режим внедрения»');
  assert.match(status, /if \(typeof actStatusNeedsClient === 'function' && actStatusNeedsClient\(o, newStatus\)\) return false;/);
  assert.ok(status.indexOf('actStatusNeedsClient') < status.length, 'checked before the import mode lifts the step checks');
});

test('the on-screen signature is gone; the cards and the completion notice lead to the client link', () => {
  for (const removed of ['function confirmActSignature', 'function confirmFieldActSignature', 'function sendFieldActSignature', 'function actSignaturePadInit', 'act-sign-pad', '.act-signature-pad']) {
    assert.equal(html.includes(removed), false, removed);
  }
  const next = slice('function orderPrimaryNextAction(o)', 'function installerOrderPrimaryAction(o)');
  const installer = slice('function installerOrderPrimaryAction(o)', 'function renderOrderActionCard(a)');
  assert.ok(next.includes("onclick: `openActSignature('${o.id}')`"));
  assert.match(next, /'Отправить клиенту акт на подпись'/);
  assert.match(installer, /title: 'Акт подписывает клиент'/);
  assert.doesNotMatch(next + installer, /changeStatus\('\$\{o\.id\}','act_signed'\)/);
  assert.match(html, /Акт подписан клиентом: <b>\$\{academyEsc\(o\.actSignature\.name\)\}<\/b>/);
  const notice = slice('async function autoNotifyClient(o, statusKey) {', '// ---------- NOTIFICATIONS ----------');
  assert.match(notice, /statusKey === 'installation_done' && !o\.actSignature && typeof clientActLink === 'function' \? await clientActLink\(o\.id\)/);
  assert.match(notice, /sign the certificate of completion/);
  assert.match(html, /o\.actSignature \? 'подписан' : o\.actRequest\?\.sentAt \? 'ссылка у клиента' : ''/);
});

test('CRM messages open as a CRM card, queue, and survive a reload', () => {
  const store: Record<string, string> = {};
  const body: Row[] = [];
  const makeEl = (): Row => {
    const el: Row = { id: '', className: '', innerHTML: '', remove: () => { const i = body.indexOf(el); if (i >= 0) body.splice(i, 1); }, querySelector: (sel: string) => (sel === '#crm-notice-ok' ? (el.ok ||= { focus() {}, onclick: null }) : (el.text ||= { textContent: '' })) };
    return el;
  };
  const c: any = vm.createContext({
    console,
    sessionStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v; }, removeItem: (k: string) => { delete store[k]; } },
    document: { getElementById: (id: string) => body.find(el => el.id === id) || null, createElement: () => makeEl(), body: { appendChild: (el: Row) => body.push(el) } },
    setTimeout: (fn: () => void) => fn(),
  });
  vm.runInContext(slice('const CRM_NOTICE_KEY = ', "if (typeof window !== 'undefined' && typeof document !== 'undefined' && !window.__crmNoticeInstalled)"), c);
  c.crmNotice('Первое');
  c.crmNotice('Второе');
  const layer = body.find(el => el.id === 'crm-notice-layer')!;
  assert.equal(layer.text.textContent, 'Первое');
  assert.match(layer.innerHTML, /ещё 1/);
  assert.deepEqual(JSON.parse(store.rolanpro_pending_notice), ['Первое', 'Второе'], 'kept for a reload');
  c.crmNoticeClose();
  assert.equal(layer.text.textContent, 'Второе');
  c.crmNoticeClose();
  assert.equal(body.length, 0);
  assert.equal(store.rolanpro_pending_notice, undefined);
  assert.match(html, /window\.alert = message => crmNotice\(message\);/);
});

test('the card no longer offers a second way to the measurement', () => {
  assert.doesNotMatch(stages, /title:'Создать или связать замер'/);
});
