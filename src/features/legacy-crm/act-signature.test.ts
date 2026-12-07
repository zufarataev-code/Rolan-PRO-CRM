import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-10-23: «Акт подписан» was a button. The client now signs on
// screen; the CRM's messages open as CRM cards instead of browser windows.

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
type Row = Record<string, any>;
function slice(from: string, to: string) {
  const start = html.indexOf(from);
  const end = html.indexOf(to, start);
  assert.ok(start >= 0 && end > start, `slice ${from}`);
  return html.slice(start, end);
}

function signatureContext(order: Row, extra: Row = {}) {
  const calls: string[] = [];
  const fields: Record<string, any> = { 'act-sign-name': { value: 'Michael Brown' }, 'act-sign-accept': { checked: true } };
  const canvas = { dataset: { strokes: '12' }, width: 600, height: 220, toDataURL: () => 'data:image/png;base64,AAAA', getContext: () => ({ clearRect: () => calls.push('clear') }) };
  const c: any = vm.createContext({
    console,
    state: { currentUserId: 'u_inst', modal: '' },
    db: { settings: { companyName: 'RolanPRO' } },
    getOrder: () => order,
    getClient: () => ({ name: 'Michael Brown' }),
    orderAddress: () => '14500 Ventura Blvd',
    projectLines: () => [{ name: 'Ceramic', qty: 42, unitShort: 'sq ft' }, { name: 'Силикон', qty: 54, unitShort: 'lin ft', excluded: false }],
    projectProposalLineTitle: (line: Row) => (line.name === 'Ceramic' ? 'Solar Window Film — Madico Sunscape Select 15' : 'Structural Silicone'),
    measureAllWindows: () => [{ win: { qty: 1 } }, { win: { qty: 1 } }],
    academyEsc: (v: unknown) => String(v ?? ''),
    fmtDateTime: (v: string) => v,
    render: () => calls.push('render'),
    save: () => calls.push('save'),
    closeModal: () => calls.push('close'),
    changeStatus: (id: string, status: string) => { calls.push(`status:${status}`); order.status = status; return true; },
    alert: (m: string) => calls.push(`alert:${m}`),
    setTimeout: () => 0,
    actSignaturePadInit: () => undefined,
    document: { getElementById: (id: string) => (id === 'act-sign-pad' ? canvas : fields[id] || null) },
    // The owner/manager flow (unchanged by P0 2026-12-06); the installer's flow is tested below.
    ROLANPRO_CLOUD: true,
    orderUserCanManage: () => true,
    currentUser: () => ({ id: 'u_mgr', role: 'manager' }),
    ...extra,
  });
  vm.runInContext(slice('function actSignatureWorkLines(o)', 'function actSignaturePadInit()'), c);
  vm.runInContext(slice('function actSignaturePadClear()', 'function openSignedActDocument(oid)'), c);
  return { c, calls, fields, canvas };
}

test('the client signs the act on screen: name, signature, acceptance, then «Акт подписан»', () => {
  const order: Row = { id: 'o', number: 'R-1', status: 'installation_done' };
  const { c, calls, fields, canvas } = signatureContext(order);
  c.openActSignature('o');
  assert.match(c.state.modal, /Certificate of completion · Акт выполненных работ/);
  assert.match(c.state.modal, /Solar Window Film — Madico Sunscape Select 15 — 42 sq ft/);
  assert.match(c.state.modal, /Completed work · 2 windows/);
  assert.match(c.state.modal, /<canvas id="act-sign-pad"/);

  canvas.dataset.strokes = '1';
  c.confirmActSignature('o');
  assert.ok(calls.includes('alert:Попросите клиента расписаться в поле подписи.'));
  assert.equal(order.status, 'installation_done');
  canvas.dataset.strokes = '12';
  fields['act-sign-accept'].checked = false;
  c.confirmActSignature('o');
  assert.ok(calls.some(call => call.startsWith('alert:Клиент должен отметить')));
  fields['act-sign-accept'].checked = true;
  c.confirmActSignature('o');
  assert.equal(order.status, 'act_signed');
  assert.equal(order.actSignature.name, 'Michael Brown');
  assert.equal(order.actSignature.collectedBy, 'u_inst');
  assert.match(order.actSignature.image, /^data:image\/png/);
  assert.equal(order.actSignature.work.length, 2);
  assert.equal(order.timeline[0].key, 'act_signature');
});

// P0 review #1/#3 (2026-12-06): the installer's signing attempt is kept apart from the act;
// the act appears only from the server's answer for this project and attempt id. An unknown
// outcome keeps the attempt (no rollback) and the same attempt is sent again. No messages.
type FieldServer = 'accept' | 'refuse' | 'removed' | 'offline' | 'lost-but-saved';
function fieldContext(server: FieldServer | FieldServer[]) {
  const order: Row = { id: 'o', number: 'R-2', status: 'installation_done', timeline: [{ key: 'installation_done' }] };
  const statuses: string[] = [];
  const sent: Row[] = [];
  const modes = Array.isArray(server) ? server : [server];
  const plan = [...modes];
  let saves = 0;
  let pulls = 0;
  let c: any = null;
  const setResult = (answer: Row) => vm.runInContext(`actSignatureResults[${JSON.stringify(answer.id)}] = ${JSON.stringify(answer)};`, c);
  const ctx = signatureContext(order, {
    orderUserCanManage: () => false,
    currentUser: () => ({ id: 'u_inst', role: 'installer' }),
    uid: () => 'abc123',
    cloudStatus: (m: string) => statuses.push(m),
    notifyStatusChange: () => statuses.push('notify'),
    autoNotifyClient: () => statuses.push('client'),
    cloudPullRemoteChanges: async () => {
      pulls += 1;
      // The save landed although its answer was lost: the server's copy carries the act.
      if (saves && modes.includes('lost-but-saved')) {
        order.actSignature = { name: 'Michael Brown', attemptId: sent[sent.length - 1].attemptId, signedAt: '2026-12-06T20:00:00.000Z', collectedBy: 'install' };
        order.status = 'act_signed';
      }
      return true;
    },
    cloudPersistConfirmed: async () => {
      saves += 1;
      const mode = plan.length > 1 ? plan.shift() : plan[0];
      const attempt = order.actSignatureAttempt;
      sent.push({ ...attempt });
      if (mode === 'offline' || mode === 'lost-but-saved') return false;
      // What cloudPersist does with act_signature_results (its source is checked in field-workspace.test.ts).
      const answer: Row = mode === 'accept'
        ? { id: 'o', attemptId: attempt.attemptId, accepted: true, actSignature: { name: attempt.name, attemptId: attempt.attemptId, signedAt: '2026-12-06T20:00:00.000Z', collectedBy: 'install' }, actSignedAt: '2026-12-06T20:00:00.000Z', status: 'act_signed' }
        : { id: 'o', attemptId: attempt.attemptId, accepted: false, reason: mode === 'removed' ? 'not_assigned' : 'refused' };
      setResult(answer);
      delete order.actSignatureAttempt;
      if (answer.accepted) { order.actSignature = answer.actSignature; order.actSignedAt = answer.actSignedAt; order.status = 'act_signed'; }
      return true;
    },
  });
  c = ctx.c;
  return { ...ctx, order, statuses, sent, saves: () => saves, pulls: () => pulls };
}

test('an installer signs in one save; the act counts as signed only after the server answers this attempt', async () => {
  const ok = fieldContext('accept');
  assert.equal(await ok.c.confirmActSignature('o'), true);
  assert.equal(ok.saves(), 1, 'one save');
  assert.ok(!ok.calls.some(call => call.startsWith('status:')), 'no second save through changeStatus');
  assert.equal(ok.sent[0].attemptId, 'act_abc123', 'the attempt carries its own id');
  assert.equal(ok.sent[0].name, 'Michael Brown');
  assert.equal(ok.order.status, 'act_signed');
  assert.equal(ok.order.actSignature.signedAt, '2026-12-06T20:00:00.000Z', 'the server stamp');
  assert.ok(ok.calls.includes('alert:Акт подписан клиентом: Michael Brown.'));
  assert.ok(!ok.statuses.includes('notify') && !ok.statuses.includes('client'), 'review #3: no staff or client messages from the field signing');
  // A repeated tap after the act is signed does not offer a second signature.
  assert.equal(await ok.c.confirmActSignature('o'), false);
  assert.equal(ok.saves(), 1);

  for (const mode of ['refuse', 'removed'] as const) {
    const ctx = fieldContext(mode);
    assert.equal(await ctx.c.confirmActSignature('o'), false, mode);
    assert.equal(ctx.order.status, 'installation_done', mode);
    assert.equal(ctx.order.actSignature, undefined, `${mode}: no signature the server did not take`);
    assert.equal(ctx.order.actSignatureAttempt, undefined, `${mode}: a final refusal ends the attempt`);
    assert.ok(ctx.calls.some(call => call.startsWith('alert:Сервер не принял подпись акта')), mode);
    assert.ok(!ctx.statuses.includes('notify'), mode);
  }
  const removed = fieldContext('removed');
  await removed.c.confirmActSignature('o');
  assert.ok(removed.calls.some(call => /больше не в бригаде/.test(call)), 'the reason is named');

  const early = fieldContext('accept');
  early.order.status = 'installation_in_progress';
  assert.equal(await early.c.confirmActSignature('o'), false);
  assert.equal(early.saves(), 0);
  assert.ok(early.calls.includes('alert:Акт подписывается после завершения монтажа.'));
});

test('an unknown outcome keeps the attempt and the history; the same attempt is sent again', async () => {
  const ctx = fieldContext(['offline', 'accept']);
  ctx.order.timeline.push({ key: 'note_from_other_tab' });
  assert.equal(await ctx.c.confirmActSignature('o'), false);
  assert.equal(ctx.pulls(), 1, 'the server copy is read again');
  assert.equal(ctx.order.status, 'installation_done');
  assert.equal(ctx.order.actSignature, undefined);
  assert.equal(ctx.order.actSignatureAttempt.attemptId, 'act_abc123', 'the attempt stays for a retry');
  assert.deepEqual(ctx.order.timeline.map((event: Row) => event.key), ['installation_done', 'note_from_other_tab'], 'no history rollback');
  assert.ok(ctx.calls.some(call => /ещё не подтвердил/.test(call)));
  assert.ok(ctx.calls.some(call => /Клиенту расписываться заново не нужно/.test(call)));
  // «Отправить подпись ещё раз»: the same attempt, then accepted.
  assert.equal(await ctx.c.sendFieldActSignature('o'), true);
  assert.equal(ctx.sent[1].attemptId, ctx.sent[0].attemptId, 'the same attempt id is resent');
  assert.equal(ctx.order.status, 'act_signed');

  // The answer was lost but the save landed: re-reading the server copy shows the act.
  const lost = fieldContext('lost-but-saved');
  assert.equal(await lost.c.confirmActSignature('o'), true);
  assert.equal(lost.order.actSignatureAttempt, undefined);
  assert.ok(lost.calls.includes('alert:Акт подписан клиентом: Michael Brown.'));

  const primary = slice('function installerOrderPrimaryAction(o)', 'function renderOrderActionCard(a)');
  assert.match(primary, /o\.actSignatureAttempt && !o\.actSignature\) return \{ icon: '⏳', title: 'Отправить подпись ещё раз'/);
  assert.match(primary, /sendFieldActSignature\('\$\{o\.id\}'\)/);
  const field = slice('async function confirmFieldActSignature(oid, name, canvas)', 'function openSignedActDocument(oid)');
  assert.doesNotMatch(field, /notifyStatusChange|autoNotifyClient/);
});

test('both the installer and the manager reach the act through the signature; the card shows it', () => {
  const next = slice('function orderPrimaryNextAction(o)', 'function installerOrderPrimaryAction(o)');
  const installer = slice('function installerOrderPrimaryAction(o)', 'function renderOrderActionCard(a)');
  assert.ok(next.includes("onclick: `openActSignature('${o.id}')`"));
  assert.ok(installer.includes("onclick: `openActSignature('${o.id}')`"));
  assert.doesNotMatch(next + installer, /changeStatus\('\$\{o\.id\}','act_signed'\)/);
  assert.match(html, /Акт подписан клиентом: <b>\$\{academyEsc\(o\.actSignature\.name\)\}<\/b>/);
  assert.match(html, /onclick="openSignedActDocument\('\$\{o\.id\}'\)">Открыть акт/);
  assert.match(html, /\.act-signature-pad \{[^}]*touch-action:none/);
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
