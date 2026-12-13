import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-10: «вот эта карточка открывается у менеджера, у овнера, а она должна открываться у
// замерщика. Менеджер из своей панели нажимает „внести размеры“ — у него своя форма: размеры от клиента,
// а полноценный модуль замера открывается у замерщика. Исходя из этого идёт начисление зарплаты».
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };

type Ctx = Record<string, unknown>;
function context(role: string, extra: Ctx = {}) {
  const ctx: Ctx = {
    state: { currentUserId: 'me' },
    currentUser: () => ({ id: 'me', role }),
    getUser: (id: string) => ({ u_z1: { id: 'u_z1', name: 'Замерщик' } } as Record<string, unknown>)[id] ?? null,
    academyEsc: (value: unknown) => String(value ?? ''),
    jsQuote: (value: unknown) => String(value ?? ''),
    orderUserCanManage: () => role === 'owner' || role === 'manager',
    localStorage: { getItem: () => JSON.stringify(['tech', 'smart']), setItem: () => undefined },
    ...extra,
  };
  vm.createContext(ctx);
  for (const name of ['measureClientSizesForm', 'measureClientSizesIntroHtml', 'measureMarkClientSizes', 'measureMarkSurvey', 'orderMeasurerSurveyAt',
    'measureFieldGroups', 'measureFieldPrefsKey', 'measureFieldPrefs', 'measureHiddenClasses', 'measureFieldsBarHtml']) {
    vm.runInContext(name === 'measureFieldPrefsKey' ? stages.slice(stages.indexOf('function measureFieldPrefsKey('), stages.indexOf('\n', stages.indexOf('function measureFieldPrefsKey('))) : fn(stages, name), ctx);
  }
  return ctx;
}
const run = <T,>(ctx: Ctx, code: string) => vm.runInContext(code, ctx as vm.Context) as T;

test('the measurement module is the measurer\'s; a manager and the owner get «Размеры от клиента»', () => {
  for (const role of ['owner', 'manager']) {
    const ctx = context(role);
    assert.equal(run<boolean>(ctx, 'measureClientSizesForm()'), true, role);
    // No on-site fields and no «Поля» bar, whatever this person had switched on before.
    assert.equal(run<number>(ctx, 'measureFieldPrefs().size'), 0, role);
    assert.equal(run<string>(ctx, 'measureFieldsBarHtml("o1")'), '', role);
    assert.equal(run<string>(ctx, 'measureHiddenClasses()'), 'mm-hide-direction mm-hide-tech mm-hide-notes mm-hide-smart', role);
  }
  const measurer = context('measurer');
  assert.equal(run<boolean>(measurer, 'measureClientSizesForm()'), false);
  assert.equal(run<string>(measurer, '[...measureFieldPrefs()].join(",")'), 'tech,smart');
  assert.match(run<string>(measurer, 'measureFieldsBarHtml("o1")'), /✓ Размеры и количество/);
});

test('the short form says whose sizes these are and who measures on site', () => {
  const ctx = context('manager');
  const assigned = run<string>(ctx, 'measureClientSizesIntroHtml({ id: "o1", status: "measurement_scheduled", measurerId: "u_z1" })');
  assert.match(assigned, /Размеры со слов клиента/);
  assert.match(assigned, /делает замерщик в своём кабинете: <b>Замерщик<\/b>/);
  assert.match(assigned, /scheduleMeasurementPrompt\('o1'\)">Изменить выезд замерщика/);
  const none = run<string>(ctx, 'measureClientSizesIntroHtml({ id: "o1", status: "new" })');
  assert.match(none, /он ещё не назначен/);
  assert.match(none, />Назначить выезд замерщика</);
  // After the measurement stage there is nothing to assign from this form.
  assert.doesNotMatch(run<string>(ctx, 'measureClientSizesIntroHtml({ id: "o1", status: "proposal_sent" })'), /data-client-sizes-assign/);
});

test('the window draws the right face: title, steps, on-site blocks, confirming exact sizes', () => {
  const modal = fn(html, 'renderManagerMeasureModal');
  assert.match(modal, /const clientSizes = typeof measureClientSizesForm === 'function' && measureClientSizesForm\(\);/);
  assert.match(modal, /\$\{clientSizes \? 'РАЗМЕРЫ ОТ КЛИЕНТА' : 'ЗАМЕР ОБЪЕКТА'\}/);
  assert.match(modal, /data-measure-face="\$\{clientSizes \? 'client-sizes' : 'survey'\}"/);
  assert.match(modal, /\$\{clientSizes \? measureClientSizesIntroHtml\(o\) : managerMeasureProgressHtml\(o, activeScopeKey\)\}/);
  assert.match(modal, /\$\{clientSizes \? '' : typeof plaudMeasureBlockHtml === 'function'/);
  assert.match(modal, /\$\{clientSizes \? '' : typeof projectFilmOnSiteVariantsHtml === 'function'/);
  // Exact sizes are confirmed by the measurer: the manager sees whose size it is, with no button.
  assert.match(modal, /\$\{clientSizes \? `<span class="mm-size-source[\s\S]{0,400}'✓ Замерил замерщик' : 'От клиента'\}<\/span>` : `<button/);
  assert.match(modal, /\$\{!clientSizes && managerConfirmableWindows\(o\)\.length \?/);
  const footer = fn(html, 'managerMeasureFooterActionHtml');
  assert.match(footer, /const visit = !clientSizes && typeof measureVisitBarHtml === 'function' \? measureVisitBarHtml\(o\) : '';/);
});

test('who made the measurement is written down when it is finished', () => {
  const done = fn(html, 'completeManagerMeasurement');
  assert.match(done, /if \(typeof measureMarkSurvey === 'function'\) measureMarkSurvey\(o\);\s+closeModal\(\);\s+changeStatus\(oid, 'measurement_done'\);\s+state\.view = 'measurements';/);
  assert.match(done, /if \(visitStarted && typeof measureVisitFinish === 'function'\) measureVisitFinish\(o\);\s+else if \(typeof measureMarkClientSizes === 'function'\) measureMarkClientSizes\(o\);/);
  const ctx = context('manager');
  const order = run<Record<string, unknown>>(ctx, 'var o = { id: "o1" }; measureMarkClientSizes(o); o');
  assert.equal(order.measurementBy, 'client');
  assert.equal(order.clientSizesEnteredBy, 'me');
  assert.equal((order.timeline as { key: string }[])[0].key, 'client_sizes_entered');
  // A measurement the measurer handed in is not turned back into the client's sizes.
  assert.equal(run<string>(ctx, 'var s = { id: "o2" }; measureMarkSurvey(s); measureMarkClientSizes(s); s.measurementBy'), 'survey');
});

test('the measurer is paid for a measurement made on site, not for sizes typed from the client\'s words', () => {
  const verified = (win: Record<string, unknown>) => win.source === 'survey';
  const ctx = context('owner', {
    measureVisit: (o: { measureVisit?: unknown }) => o.measureVisit ?? {},
    measureAllWindows: (o: { windows?: unknown[] }) => (o.windows ?? []).map((win) => ({ win })),
    windowMeasurementIsVerified: verified,
  });
  const at = (order: unknown) => { (ctx as Ctx).order = order; return run<string | null>(ctx, 'orderMeasurerSurveyAt(order)'); };
  // Before this rule: as it always was.
  assert.equal(at({ measurerId: 'u_z1', measurementDoneAt: '2026-11-01T10:00:00Z' }), '2026-11-01T10:00:00Z');
  assert.equal(at({ measurerId: 'u_z1' }), null);
  assert.equal(at({ measurementDoneAt: '2026-11-01T10:00:00Z' }), null);
  // The measurer handed it in.
  assert.equal(at({ measurerId: 'u_z1', measurementDoneAt: '2026-12-10T10:00:00Z', measurementBy: 'survey', measurementSurveyAt: '2026-12-10T10:05:00Z' }), '2026-12-10T10:05:00Z');
  // The manager typed the client's sizes: nothing is earned…
  const client = { measurerId: 'u_z1', measurementDoneAt: '2026-12-10T10:00:00Z', measurementBy: 'client' };
  assert.equal(at(client), null);
  // …until the measurer comes: a finished visit of their own, or exact sizes they confirmed.
  assert.equal(at({ ...client, measureVisit: { finishedAt: '2026-12-12T18:00:00Z', finishedBy: 'u_z1' } }), '2026-12-12T18:00:00Z');
  assert.equal(at({ ...client, measureVisit: { finishedAt: '2026-12-12T18:00:00Z', finishedBy: 'u_m1' } }), null);
  assert.equal(at({ ...client, windows: [
    { source: 'survey', measurementVerifiedBy: 'u_z1', measurementVerifiedAt: '2026-12-11T09:00:00Z' },
    { source: 'survey', measurementVerifiedBy: 'u_z1', measurementVerifiedAt: '2026-12-13T09:00:00Z' },
    { source: 'survey', measurementVerifiedBy: 'u_m1', measurementVerifiedAt: '2026-12-14T09:00:00Z' },
    { source: 'client' },
  ] }), '2026-12-13T09:00:00Z');
  const payout = fn(stages, 'calcUserPayoutForPeriod');
  assert.match(payout, /if \(u\.id === o\.measurerId\) \{ dateField = typeof orderMeasurerSurveyAt === 'function' \? orderMeasurerSurveyAt\(o\) : o\.measurementDoneAt; trigger = Boolean\(dateField\); \}/);
});
