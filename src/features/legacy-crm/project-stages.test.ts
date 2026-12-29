import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-10-10: the next step of a project follows its services. A
// project without services gets them first; one whose services need no sizes
// (or already have them) goes to its estimate and proposal, skipping
// consultation and measurement; field measurement offers this project's
// directions only.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
type Row = Record<string, any>;
const slice = (from: string, to: string) => {
  const start = html.indexOf(from);
  assert.ok(start >= 0, from);
  const end = html.indexOf(to, start + from.length);
  assert.ok(end > start, to);
  return html.slice(start, end);
};

function load(project: Row, role = 'manager') {
  const context: any = vm.createContext({
    Math, Set,
    rpDirPhotoSrc: () => '',
    rpDirPhoto: (_key: string, _size = 40, _cls = '', fallback = '') => fallback,
    projectLines: (o: Row) => o.lines || [],
    projectPendingSizedServices: (o: Row) => o.pending || [],
    orderUserCanSeeMoney: () => role !== 'measurer',
    currentUser: () => ({ role }),
    Date,
    orderMeasurementMissing: (o: Row) => o.issues || [],
    orderNeedsMeasurements: (o: Row) => !!o.needsSizes,
    projectEstimateIsApproved: (o: Row) => !!o.approved,
    getOrderStatus: (o: Row) => ({ step: ({ new: 0, consultation_scheduled: 1, measurement_scheduled: 2, measurement_done: 2, proposal_sent: 3 } as Row)[o.status] ?? 0 }),
    T: (key: string) => key,
    orderMeasureScopes: (o: Row) => o.scopes || [],
    orderMeasureScope: (o: Row) => o.primaryScope || 'solar_film',
    measureScopeCardDesc: () => '',
    academyEsc: (value: unknown) => String(value ?? ''),
    orderRevenue: (o: Row) => o.revenue || 0, orderPaidTotal: () => 0, fmtMoney: (v: number) => `$${v}`, fmtMoneyCents: (v: number) => `$${v}`, projectAreaSqftTotal: (a: number[]) => Math.round(a.reduce((s, v) => s + v, 0) * 100) / 100, fmtDateTime: (v: string) => String(v), orderActualAreaSqft: () => 0, projectWindowsWord: () => 'окон',
    db: { proposals: [] },
    MEASURE_SCOPES: ['solar_film', 'smart_film', 'protective_film', 'decorative_film', 'privacy_film'].map(key => ({ key, short: key, icon: '', accent: '#000' })),
    customerMeasureScopes: () => ['solar_film', 'smart_film', 'protective_film', 'decorative_film', 'privacy_film'].map(key => ({ key, short: key, icon: '', accent: '#000' })),
  });
  vm.runInContext(slice('function projectHasServices(o) {', 'function orderPrimaryNextAction(o) {'), context);
  vm.runInContext(slice('function renderOrderCleanProgress(o) {', 'function clientSocialHandle('), context);
  vm.runInContext(slice('function orderKanbanNextStatus(status) {', 'function orderKanbanAdvance('), context);
  vm.runInContext(slice('function measureStudioHasChosenServices(order) {', 'function openEngineeringMeasureStudio('), context);
  return { c: context, o: project };
}

test('the next step follows the services: add them, measure what needs sizes, then «Расчёт готов → КП» from the card', () => {
  const none = load({ id: 'o', status: 'new' });
  assert.equal(none.c.projectServicesNextAction(none.o).title, 'Добавить услуги проекта');
  const sizeFree = { id: 'o', status: 'new', offeringIds: ['zone'], lines: [{ kind: 'quantity' }] };
  const { c } = load(sizeFree);
  const step = c.projectServicesNextAction(sizeFree);
  assert.equal(step.title, 'Расчёт готов → КП');
  assert.match(step.sub, /Замер не нужен/);
  assert.equal(step.onclick, "openProposalWizard('o')", 'the KP window: composition, then «Собрать КП» (Owner, 2026-10-24)');
  assert.equal(c.projectServicesNextAction({ ...sizeFree, approved: true }).title, 'Сформировать КП');
  // A measured project whose windows are complete goes to its estimate even before the status moved.
  assert.match(c.projectServicesNextAction({ ...sizeFree, needsSizes: true, status: 'measurement_scheduled' }).sub, /Размеры внесены/);
  assert.equal(c.projectServicesNextAction({ ...sizeFree, status: 'measurement_done' }).title, 'Расчёт готов → КП', 'after the measurement too');
  // A per-sq-ft service without sizes goes straight to a measurement (no consultation detour)…
  const unmeasured = { id: 'o', status: 'new', offeringIds: ['a1'], pending: [{ id: 'a1' }], needsSizes: true, issues: ['добавьте окна'] };
  assert.equal(c.projectServicesNextAction(unmeasured).title, 'Замер: выезд замерщика или размеры сейчас');
  assert.equal(c.projectServicesNextAction(unmeasured).onclick, "scheduleMeasurementPrompt('o')");
  // …and a measurement already booked keeps its own step.
  assert.equal(c.projectServicesNextAction({ ...unmeasured, status: 'measurement_scheduled' }), null);
  // …and a finished measurement that misses something is completed, not booked again.
  const unfinished = c.projectServicesNextAction({ ...unmeasured, status: 'measurement_done' });
  assert.deepEqual([unfinished.title, unfinished.onclick], ['Дополнить замер', "openManagerMeasureModal('o')"]);
  // The incoming request alone is not work: after its last line was deleted the project asks for services again.
  assert.equal(c.projectServicesNextAction({ id: 'o', status: 'new', offeringId: 'zone', offeringIds: ['zone'], lines: [] }).title, 'Добавить услуги проекта');
  // After the proposal the usual steps apply.
  assert.equal(c.projectServicesNextAction({ ...sizeFree, status: 'proposal_sent' }), null);
  const primary = slice('function orderPrimaryNextAction(o) {', 'function installerOrderPrimaryAction(');
  assert.match(primary, /const byServices = projectServicesNextAction\(o\);\n  if \(byServices\) return byServices;\n  if \(o\.status === 'new'\)/);
});

test('the stage bar marks a measurement the services do not need as skipped', () => {
  const sizeFree = { id: 'o', status: 'new', offeringIds: ['zone'], lines: [{ kind: 'quantity' }] };
  const { c } = load(sizeFree);
  const bar = c.renderOrderCleanProgress(sizeFree);
  // Owner, 2026-11-05: the bar is a row of stage buttons; states live on the button class.
  assert.match(bar, /order-clean-stage-btn skipped"[\s\S]*?stepConsultation · не нужен/);
  assert.match(bar, /order-clean-stage-btn skipped"[\s\S]*?stepMeasurement · не нужен/);
  assert.match(bar, /order-clean-stage-btn current"[\s\S]*?stepProposal/);
  const sized = { id: 'o', status: 'new', offeringIds: ['a1'], pending: [{ id: 'a1' }], needsSizes: true, issues: ['добавьте окна'] };
  // Owner, 2026-12-18: a project made by hand skips the consultation, but a project that needs sizes still needs the measurement.
  const sizedBar = c.renderOrderCleanProgress(sized);
  assert.match(sizedBar, /order-clean-stage-btn skipped"[\s\S]*?stepConsultation · не нужен/);
  assert.doesNotMatch(sizedBar, /stepMeasurement · не нужен/);
  assert.match(sizedBar, /order-clean-stage-btn current"[\s\S]*?stepMeasurement/);
});

test('the kanban arrow skips consultation and measurement for a settled project', () => {
  const sizeFree = { id: 'o', status: 'new', offeringIds: ['zone'], lines: [{ kind: 'quantity' }] };
  const { c } = load(sizeFree);
  assert.equal(c.projectKanbanNextStatus(sizeFree), 'proposal_sent');
  assert.equal(c.projectKanbanNextStatus({ id: 'o', status: 'new', offeringIds: ['a1'], pending: [{ id: 'a1' }], needsSizes: true, issues: ['добавьте окна'] }), 'consultation_scheduled');
  assert.equal(c.projectKanbanNextStatus({ ...sizeFree, status: 'proposal_sent' }), 'proposal_accepted');
  assert.match(html, /const next = projectKanbanNextStatus\(o\);\n  const projectAddress = orderAddress\(o, c\);/, 'the card shows the same next stage');
});

test('field measurement offers the directions of this project\'s services', () => {
  const project = { id: 'o', status: 'new', offeringIds: ['a1'], scopes: ['protective_film'] };
  const { c } = load(project);
  const own = c.measureStudioScopeButtons('protective_film', project);
  assert.match(own, /data-measure-scope="protective_film"/);
  assert.doesNotMatch(own, /data-measure-scope="solar_film"|data-measure-scope="smart_film"/);
  const legacy = c.measureStudioScopeButtons('solar_film', { id: 'l', status: 'new' });
  assert.equal((legacy.match(/data-measure-scope=/g) || []).length, 5, 'a project without chosen services offers the five business directions');
  assert.match(html, /\$\{measureStudioScopeButtons\(scopeKey, order\)\}/);
});

test('field measurement starts in a direction that needs sizes, not the size-free first service', () => {
  // The first service is a smart zone (no sizes); the protective film needs them.
  const project = { id: 'o', status: 'new', offeringId: 'zone', offeringIds: ['zone', 'a1'], primaryScope: 'smart_film', scopes: ['protective_film'] };
  const { c } = load(project);
  assert.equal(c.measureStudioDefaultScope(project), 'protective_film');
  const buttons = c.measureStudioScopeButtons('protective_film', project);
  assert.doesNotMatch(buttons, /data-measure-scope="smart_film"/, 'the size-free direction is not offered');
  // A window already measured in another direction keeps it visible.
  const withWindow = { ...project, measurements: { rooms: [{ windows: [{ measureScope: 'solar_film' }] }] } };
  assert.match(c.measureStudioScopeButtons('protective_film', withWindow), /data-measure-scope="solar_film"/);
  assert.equal(c.measureStudioDefaultScope({ id: 'l', status: 'new', primaryScope: 'solar_film' }), 'solar_film');
  assert.match(html, /const scopeKey = win\?\.measureScope \|\| measureStudioDefaultScope\(order\);/);
});

test('a project whose services all need no sizes does not open field measurement; a new window keeps a measurable direction', () => {
  const sizeFree = { id: 'o', status: 'new', offeringId: 'zone', offeringIds: ['zone'], primaryScope: 'smart_film', scopes: [] };
  const { c } = load(sizeFree);
  assert.equal((c.measureStudioScopeButtons('smart_film', sizeFree).match(/data-measure-scope=/g) || []).length, 0, 'no direction to measure');
  const studio = slice('function openEngineeringMeasureStudio(orderId) {', 'order.measurements = order.measurements || { rooms: [] };\n  const first');
  assert.match(studio, /if \(measureStudioHasChosenServices\(order\) && !measureStudioProjectScopes\(order\)\.length && !measureAllWindows\(order\)\.length\) \{\n    alert\('Замер не нужен/);
  const newWindow = slice('function measureStudioNewWindow(orderId) {', '\n}\n');
  assert.match(newWindow, /const defaultScope = measureStudioDefaultScope\(order\);/);
});

test('a measurer keeps the measurement actions; a booked visit is not skipped', () => {
  const settled = { id: 'o', status: 'measurement_scheduled', offeringIds: ['zone'], lines: [{ kind: 'quantity' }] };
  assert.equal(load(settled, 'measurer').c.projectServicesNextAction(settled), null, 'the measurer is not sent to the estimate');
  const { c } = load(settled);
  const tomorrow = new Date(Date.now() + 86400000).toISOString();
  const booked = { ...settled, status: 'consultation_scheduled', consultationAt: tomorrow };
  assert.equal(c.projectKanbanNextStatus(booked), 'measurement_scheduled', 'a booked consultation is not skipped');
  const bar = c.renderOrderCleanProgress(booked);
  assert.doesNotMatch(bar, /stepConsultation · не нужен/, 'a booked consultation is not «не нужен»');
  assert.match(bar, /order-clean-stage-btn current"[\s\S]*?stepConsultation</, 'the booked consultation stays the current step');
  assert.match(bar, /order-clean-stage-btn next"[\s\S]*?stepProposal/, 'the proposal is not current yet');
  assert.match(bar, /stepMeasurement · не нужен/);
  const past = { ...booked, consultationAt: new Date(Date.now() - 86400000).toISOString() };
  assert.equal(c.projectKanbanNextStatus(past), 'proposal_sent', 'a visit that already happened does not hold the project');
});


test('stage buttons carry saturated colours: current is filled, done is dense, next is tinted', () => {
  assert.match(html, /\.order-clean-stage-btn\.current \{ background: var\(--stage\); border-color: var\(--stage\);/);
  assert.match(html, /\.order-clean-stage-btn\.done \{ background: color-mix\(in srgb, var\(--stage\) 22%, #fff\);/);
  assert.match(html, /\.order-clean-stage-btn \{[^}]*background: color-mix\(in srgb, var\(--stage\) 10%, #fff\);/);
});

test('measurement has one entry with two paths: a measurer visit or sizes right now', () => {
  const prompt = html.slice(html.indexOf('function scheduleMeasurementPrompt('), html.indexOf('\n}\n', html.indexOf('function scheduleMeasurementPrompt(')));
  assert.match(prompt, /measure-path on"><b>📐 Выезд замерщика<\/b>/);
  assert.match(prompt, /onclick="closeModal\(\); openManagerMeasureModal\('\$\{oid\}'\)"><b>📏 Внести размеры сейчас<\/b>/);
  const stagesSrc = readFileSync('private/legacy/production-stages.js', 'utf8');
  const feed = stagesSrc.slice(stagesSrc.indexOf('function projectFeedHtml('));
  // Owner, 2026-11-06: the lower «Замер / КП и оплата / Монтаж / Документы» sections are gone —
  // the stage buttons open each step and carry its summary on their second line.
  assert.doesNotMatch(feed, /projectFeedSection\('Замер'|projectFeedSection\('КП и оплата'|projectFeedSection\('Монтаж'|projectFeedSection\('Документы и история'/);
  assert.match(html, /const hint = metas\[i\] \? academyEsc\(metas\[i\]\) :/);
});

// UI stage 1 (a1, 2026-12-06): the stage strip is the project's one status. The header keeps
// the project number above the client name; no second status there or in the money-less facts.
test('the project header carries no second status; the stage strip keeps its buttons for /crm', () => {
  const header = slice('function projectPassHtml(', 'function projectLineScopeRows(');
  const stagesSrc = readFileSync('private/legacy/production-stages.js', 'utf8');
  const fnOf = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
  const ctx: any = vm.createContext({
    orderAddress: () => '1 Main St', getUser: () => ({ name: 'Анна' }), academyEsc: (v: unknown) => String(v ?? ''),
    projectCommandContactsHtml: () => '<contacts>', projectPassVisitHtml: () => '<visit>', renderOrderActionCard: () => '<cta>',
    clientAddressLinkHtml: (address: string) => `<a data-client-address>${address}</a>`,
    renderOrderCleanProgress: () => '<div class="order-clean-progress"><button class="order-clean-stage-btn current">Производство</button></div>',
    T: (key: string) => ({ proposal_accepted: 'КП ПРИНЯТО' } as Row)[key] || key,
    fmtMoney: (n: number) => `$${n}`, fmtMoneyCents: (n: number) => `$${n}`, fmtDateTime: String, orderPaidTotal: () => 0, orderDebt: () => 0, orderRevenue: () => 0,
    projectLines: () => [{ key: 'line:x', kind: 'quantity', price: 750 }],
    projectScopeApprovalsGateMoney: () => true, projectScopeApproved: () => false,
    // Merged P0 helpers: no removed service, no frozen price.
    projectScopeRemovedServices: () => [], projectEstimateIsApproved: () => false, projectServiceGroups: () => [], projectFrozenOverride: () => null,
  });
  vm.runInContext(header + ['projectScopePendingLines', 'projectCardLineTotals', 'projectCardPendingTotalHtml', 'projectCardDebtLabel', 'projectScopeNewTotal', 'projectPendingTotalNoteHtml', 'projectCardTotalView'].map(n => fnOf(stagesSrc, n)).join(''), ctx);
  const order = { id: 'o', number: 'R-261206-004', status: 'proposal_accepted' };
  for (const money of [true, false]) {
    const out = ctx.renderProjectCommandHeader(order, { name: 'Kenya' }, { title: 'Подготовить производство и назначить монтаж' }, { money });
    assert.match(out, /<div class="project-command-kicker">Проект R-261206-004<\/div>/, `money=${money}`);
    assert.doesNotMatch(out, /КП ПРИНЯТО/, `money=${money}: no status beside the stage strip`);
    assert.doesNotMatch(out, /<span>Статус<\/span>/, `money=${money}`);
    assert.doesNotMatch(out, /<cta>/, `money=${money}: the next step lives in the feed, not hidden in the header`);
    assert.match(out, /order-clean-stage-btn current">Производство/);
  }
  // a3 in the header, merged with P0 (Codex merge review, MAJOR 1): a $750 service waits and
  // nothing is approved yet → «Сумма по строкам $750 · Ждёт согласования $750», no false $0 as the
  // total and no «Утверждено $0»; the debt is the agreed volume's ($0).
  const withMoney = ctx.renderProjectCommandHeader(order, { name: 'Kenya' }, null, { money: true });
  assert.match(withMoney, /data-project-total-waiting><span>Сумма по строкам<\/span><strong>\$750<\/strong><span[^>]*data-project-pending-total[^>]*>Ждёт согласования \$750<\/span><\/div>/);
  assert.doesNotMatch(withMoney, /<strong>\$0<\/strong><span[^>]*data-project-pending-total/, 'the total is never a false $0 while the lines carry $750');
  assert.doesNotMatch(withMoney, /Утверждено \$0/, 'nothing approved yet: no «Утверждено $0»');
  assert.match(withMoney, /<span>Остаток по согласованному объёму<\/span><strong>\$0<\/strong>/);
  // The strip itself is untouched: same buttons the /crm shell parses, same «Производство» rule.
  const bar = slice('function renderOrderCleanProgress(o)', 'function clientSocialHandle(');
  assert.match(bar, /class="order-clean-stage-btn \$\{state\}"/);
  assert.match(bar, /if \(o\.status === 'proposal_accepted' && !projectProductionPrepared\(o\)\) activeStep = 4;/);
});
