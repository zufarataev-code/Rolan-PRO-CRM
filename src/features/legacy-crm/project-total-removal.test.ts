import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-11-13:
//  • «снятие плёнки почему-то определилось как солнцезащитная… это услуга
//    универсальная, спутник всех направлений» + «цена за sq ft и общая»;
//  • «внизу должно быть общее поле — сумма, и её можно поменять»;
//  • «заполняю данные — происходит обновление, и данные удаляются».
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const fn = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf('\n}\n', a) + 3); };
type Row = Record<string, any>;

test('old film removal is a general service priced per sq ft, and a typed rate survives a resize', () => {
  const windows: Row[] = [{ area: 40, removalRequired: true }, { area: 10, removalRequired: true }];
  const ctx: Row = {
    db: { settings: {} },
    measureAllWindows: () => windows.map(win => ({ win })),
    windowRemovalRequired: (win: Row) => win.removalRequired,
    windowActualAreaSqft: (win: Row) => win.area,
  };
  vm.createContext(ctx);
  vm.runInContext(['orderRemovalAreaSqft', 'removalPricePerSqft', 'syncOrderWindowRemovalService'].map(name => fn(html, name)).join(''), ctx);
  const order: Row = { extraServices: [] };
  ctx.order = order;
  vm.runInContext('syncOrderWindowRemovalService(order)', ctx);
  const line = order.extraServices[0];
  assert.deepEqual([line.serviceType, line.unit, line.qty, line.unitPrice, line.price], ['general_works', 'sqft', 50, 2.5, 125]);

  line.unitPrice = 3; // the manager's rate from the «Цена» step
  windows[0].area = 60;
  vm.runInContext('syncOrderWindowRemovalService(order)', ctx);
  assert.deepEqual([line.qty, line.unitPrice, line.price], [70, 3, 210], 'the sum follows the area at the typed rate');

  assert.match(fn(html, 'projectLines'), /direction: line\.serviceType \|\| \(line\.autoWindowRemoval \? 'general_works' : ''\)/, 'rows saved before this change leave «Солнцезащитная» too');
  assert.match(fn(html, 'projectLines'), /unitPriced: kind === 'work' && line\.unit === 'sqft' && Number\(line\.unitPrice\) > 0 && qty > 0/);
});

test('Owner, 2026-11-29: the removal tick brings the directory «Film Removal» with its price and the windows\' sq ft', () => {
  const windows: Row[] = [{ area: 16.92, removalRequired: true, measureScope: 'privacy_film' }];
  const forgotten: string[] = [];
  const ctx: Row = {
    db: { settings: {} },
    measureAllWindows: () => windows.map(win => ({ win })),
    windowRemovalRequired: (win: Row) => win.removalRequired,
    windowActualAreaSqft: (win: Row) => win.area,
    orderMeasureScope: () => 'privacy_film',
    serviceOfferingsAll: () => [
      { id: 'frost', name: 'Frost Film', unit: 'sqft', pricePerSqft: 15, direction: 'privacy_film' },
      { id: 'removal_solar', name: 'Film Removal', unit: 'sqft', pricePerSqft: 4, direction: 'solar_film' },
      { id: 'removal_privacy', name: 'Film Removal', unit: 'sqft', pricePerSqft: 5, direction: 'privacy_film' },
    ],
    offeringServiceType: (offering: Row) => offering.direction,
    projectForgetOffering: (o: Row, id: string) => { forgotten.push(id); o.offeringIds = o.offeringIds.filter((x: string) => x !== id); },
  };
  vm.createContext(ctx);
  vm.runInContext(['orderRemovalAreaSqft', 'removalPricePerSqft', 'projectRemovalOffering', 'syncOrderWindowRemovalService'].map(name => fn(html, name)).join(''), ctx);
  const order: Row = { extraServices: [], offeringIds: ['black_silver', 'removal_privacy'] };
  ctx.order = order;
  vm.runInContext('syncOrderWindowRemovalService(order)', ctx);
  const line = order.extraServices[0];
  assert.deepEqual([line.label, line.serviceType, line.qty, line.unitPrice, line.price, line.removalOfferingId], ['Film Removal', 'privacy_film', 16.92, 5, 84.6, 'removal_privacy']);
  assert.deepEqual(forgotten, ['removal_privacy'], 'the same service picked by hand no longer waits for windows of its own');
  windows[0].removalRequired = false;
  vm.runInContext('syncOrderWindowRemovalService(order)', ctx);
  assert.equal(order.extraServices.length, 0, 'untick — the line leaves');
});

function loadTotal(role = 'owner') {
  const removal: Row = { id: 'auto_window_removal', autoWindowRemoval: true, qty: 50, unit: 'sqft', unitPrice: 2.5, price: 125 };
  const silicone: Row = { id: 's1', offeringId: 'svc', qty: 10, unitPrice: 5, price: 50 };
  const win: Row = { id: 'w', area: 50, pricePerSqft: 9 };
  const order: Row = { id: 'o', status: 'measurement_done', complexity: 'standard' };
  const offerings: Row = { film: { id: 'film', name: 'Black Silver', pricePerSqft: 9, minPricePerUnit: 8 }, svc: { id: 'svc', name: 'Силикон', pricePerSqft: 5 } };
  const alerts: string[] = [];
  const ctx: Row = {
    db: { settings: { complexityCoefs: { standard: 1 }, removalPricePerSqft: 2.5 } }, alerts, order, win, removal, silicone,
    CLOSED_PROJECT_STATUSES: ['completed'],
    projectCardInProduction: (item: Row) => ['installation_scheduled', 'completed'].includes(item?.status),
    getOrder: () => order, currentUser: () => ({ role }), orderUserCanSeeMoney: () => true,
    measureAllWindows: () => [{ win }],
    windowRetailPrice: (item: Row) => item.area * (item.pricePerSqft ?? 9),
    projectScopeApproved: (order_: Row, key: string) => (order_.serviceScopeApprovals || []).includes(key),
    serviceOffering: (id: string) => offerings[id] || null,
    windowActualAreaSqft: (item: Row) => item.area,
    projectLines: () => [
      { key: 'w', kind: 'windows', name: 'Black Silver', offeringId: 'film', qty: 50, price: win.area * win.pricePerSqft, windows: [win], sources: [] },
      { key: 'q', kind: 'quantity', name: 'Силикон', offeringId: 'svc', qty: 10, unitShort: 'lft', price: silicone.price, sources: [silicone] },
      { key: 'r', kind: 'work', unitPriced: true, name: 'Снятие старой плёнки', offeringId: '', qty: 50, unitShort: 'sq ft', price: removal.price, sources: [removal] },
    ],
    fmtMoney: (n: number) => `$${Math.round(n)}`, fmtMoneyCents: (n: number) => `$${Math.round(n * 100) / 100}`, alert: (m: string) => alerts.push(m), projectEstimateMarkChanged: () => {}, save: () => {},
  };
  ctx.orderRevenue = () => ctx.projectLines().reduce((sum: number, line: Row) => sum + line.price, 0);
  vm.createContext(ctx);
  vm.runInContext(fn(html, 'projectServicePriceRange') + fn(html, 'removalPricePerSqft')
    + ['projectScopeApprovalsGateMoney', 'projectLineUnitPrice', 'projectLineListPrice', 'projectApplyLineUnitPrice', 'projectTotalAdjustableLines', 'projectTotalIsManual', 'projectWindowRate', 'projectScaleLinePrice', 'projectSetTotal', 'projectResetTotal'].map(name => fn(stages, name)).join(''), ctx);
  return ctx;
}

test('a typed project total moves every priced line by the same share and lands exactly', () => {
  const ctx = loadTotal();
  assert.equal(ctx.orderRevenue(), 625); // 450 + 50 + 125
  assert.equal(vm.runInContext("projectSetTotal('o','1000')", ctx), true);
  assert.ok(Math.abs(ctx.orderRevenue() - 1000) < 0.005, String(ctx.orderRevenue()));
  assert.ok(Math.abs(ctx.win.pricePerSqft / 9 - 1.6) < 0.001 && Math.abs(ctx.removal.unitPrice / 2.5 - 1.6) < 1e-9 && Math.abs(ctx.silicone.unitPrice / 5 - 1.6) < 1e-9, 'one share for all lines');
  assert.equal(ctx.removal.price, 200, 'a counted row keeps price = quantity × rate');
  assert.equal(ctx.order.manualProjectTotal, 1000);
  assert.equal(vm.runInContext('projectTotalIsManual(order)', ctx), true);

  assert.equal(vm.runInContext("projectResetTotal('o')", ctx), true);
  assert.deepEqual([ctx.win.pricePerSqft, ctx.silicone.unitPrice, ctx.removal.unitPrice, ctx.orderRevenue()], [9, 5, 2.5, 625], '«↺ вернуть цены» restores the prices from before the manual total');
  assert.equal(ctx.order.manualProjectTotal, undefined);
  assert.equal(ctx.order.manualProjectTotalBase, undefined);
});

test('the reset restores custom work and hand-typed prices too, not only directory prices', () => {
  const ctx = loadTotal();
  const custom: Row = { id: 'c1', price: 300 };
  const lines = ctx.projectLines();
  ctx.win.pricePerSqft = 11; // typed by hand before the total: not the $9 list price
  ctx.projectLines = () => [
    { key: 'w', kind: 'windows', name: 'Black Silver', offeringId: 'film', qty: 50, price: ctx.win.area * ctx.win.pricePerSqft, windows: [ctx.win], sources: [] },
    { key: 'c', kind: 'work', name: 'Подрядчик', offeringId: '', qty: 1, price: custom.price, sources: [custom] },
  ];
  assert.equal(lines.length, 3);
  assert.equal(ctx.orderRevenue(), 850);
  vm.runInContext("projectSetTotal('o','1000')", ctx);
  vm.runInContext("projectSetTotal('o','1200')", ctx); // a second total keeps the first snapshot
  assert.ok(Math.abs(ctx.orderRevenue() - 1200) < 0.005);
  vm.runInContext("projectResetTotal('o')", ctx);
  assert.deepEqual([ctx.win.pricePerSqft, custom.price, ctx.orderRevenue()], [11, 300, 850]);
});

test('a quick-entry project can be repriced by its total; quick rows of a measured project stay out', () => {
  const ctx = loadTotal();
  const quick: Row = { id: 'q1', quickProjectLine: true, qty: 40, unit: 'sqft', unitPrice: 10, price: 400 };
  ctx.projectLines = () => [{ key: 'k', kind: 'quick', name: 'Solar', offeringId: '', qty: 40, price: quick.price, sources: [quick] }];
  ctx.measureAllWindows = () => [];
  assert.equal(vm.runInContext("projectSetTotal('o','500')", ctx), true);
  assert.deepEqual([quick.price, quick.unitPrice], [500, 12.5]);

  ctx.measureAllWindows = () => [{ win: ctx.win }];
  assert.equal(vm.runInContext('projectTotalAdjustableLines(order).length', ctx), 0, 'measured windows carry the revenue then');
});

test('only the owner can set a manual total; a closed project is not repriced', () => {
  const manager = loadTotal('manager');
  assert.equal(vm.runInContext("projectSetTotal('o','500')", manager), false, '$7.20 / sq ft is under the $8 minimum');
  assert.equal(manager.alerts.length, 0);
  assert.equal(manager.orderRevenue(), 625, 'nothing changed');

  const owner = loadTotal('owner');
  assert.equal(vm.runInContext("projectSetTotal('o','500')", owner), true);
  assert.ok(Math.abs(owner.orderRevenue() - 500) < 0.005);

  owner.order.status = 'completed';
  assert.equal(vm.runInContext("projectSetTotal('o','900')", owner), false);
});

test('the card footer carries the editable total; lines show the rate their sum is made of', () => {
  const card = fn(stages, 'renderProjectCardServices');
  assert.match(card, /edit && lines\.length \? projectTotalEditHtml\(o\)/, 'read-only roles and closed projects keep the plain total');
  const totalEditor = fn(stages, 'projectTotalEditHtml');
  assert.match(totalEditor, /currentUser\(\)\?\.role !== 'owner'/, 'a manager sees the total but cannot edit it');
  assert.match(totalEditor, /aria-label="Итог проекта"[^>]*onchange="projectCardSetTotal\('\$\{o\.id\}',this\.value\)"/);
  assert.match(card, /projectLineRateText\(o, line\)/);
  assert.match(fn(stages, 'projectLineRateText'), /fmtSqftPrice\(projectLineUnitPrice\(o, line\)\)/, 'cents are shown: $2.50, not $3');
});

test('a rejected save shows the exact business rule instead of pretending the server is offline', () => {
  const persist = fn(stages, 'cloudPersist');
  assert.match(persist, /const reason = String\(error\?\.message \|\| ''\)\.trim\(\)/);
  assert.match(persist, /Не сохранено: \$\{reason\}/);
  assert.doesNotMatch(persist, /Сервер отклонил сохранение — данные оставлены на устройстве/);
});

function loadBackground() {
  const fields: Row[] = [];
  let renders = 0;
  const timers: Array<() => void> = [];
  const ctx: Row = {
    document: { activeElement: null, querySelectorAll: () => fields },
    Date, Array,
    setTimeout: (callback: () => void) => { timers.push(callback); return timers.length; },
    clearTimeout: () => undefined,
    preservePositionForNextRender: () => undefined,
    render: () => { renders += 1; },
  };
  vm.createContext(ctx);
  vm.runInContext('let __lastFieldInputAt = 0; let __backgroundRenderTimer = null;' + ['formUnsavedFieldCount', 'userIsEnteringData', 'renderBackground'].map(name => fn(html, name)).join('')
    + 'function typed() { __lastFieldInputAt = Date.now(); }', ctx);
  return { ctx, fields, timers, renders: () => renders };
}

test('a background redraw waits while typed data is not saved yet, then runs', () => {
  const { ctx, fields, timers, renders } = loadBackground();
  vm.runInContext('renderBackground()', ctx);
  assert.equal(renders(), 1, 'nothing typed — the screen refreshes at once');

  const size: Row = { tagName: 'INPUT', type: 'number', value: '48', defaultValue: '' };
  fields.push(size, { tagName: 'INPUT', type: 'search', value: 'josh', defaultValue: '' }, { tagName: 'SELECT', options: [{ selected: true, defaultSelected: false }, { selected: false, defaultSelected: false }], selectedIndex: 0 });
  vm.runInContext('typed(); renderBackground()', ctx);
  assert.equal(renders(), 1, 'the typed size is still only on the screen — do not redraw over it');
  assert.equal(timers.length, 1, 'tries again in a moment');
  assert.equal(vm.runInContext('formUnsavedFieldCount()', ctx), 1, 'a search box and an untouched select are not unsaved data');

  size.defaultValue = '48'; // the field was committed and the person's own render drew it
  timers[0]();
  assert.equal(renders(), 2);
});

test('remote data and status polls redraw in the background; a new release does not reload over typed data', () => {
  assert.match(fn(html, 'cloudPullRemoteChanges'), /renderBackground\(\);/);
  assert.match(fn(html, 'refreshEmailChannelStatus'), /renderBackground\(\);/, 'the 5-minute mail poll');
  assert.match(fn(html, 'syncZadarmaCalls'), /if \(changed\) \{ save\(\); renderBackground\(\); \}/);
  assert.match(fn(html, 'syncTwilioMessages'), /else renderBackground\(\);/);
  assert.match(fn(html, 'fetchCanonicalLeads'), /if \(options\.background\) renderBackground\(\); else render\(\);/, 'the «Обновить» button still redraws at once');
  assert.match(fn(html, 'cloudUserIsBusy'), /!!document\.getElementById\('rp-cashier-layer'\) \|\| userIsEnteringData\(\)/, 'the open cashier and unsaved fields hold the reload');
});

// Owner, 2026-11-13: «нужна возможность выбрать исполнителей на весь проект».
test('one crew and one date go to every service still to do; done services keep their history', () => {
  const schedules: Row = { a: { id: 'a', installerIds: [], installationAt: '' }, b: { id: 'b', installerIds: ['old'], installationAt: '2026-11-01T17:00:00.000Z' }, done: { id: 'done', installerIds: ['old'], installationAt: '2026-10-01T17:00:00.000Z' } };
  const order: Row = { id: 'o', status: 'proposal_accepted', timeline: [] };
  const calls: string[] = [];
  const ctx: Row = {
    state: { currentUserId: 'u', _installWindow: { oid: 'o', key: '*', draft: { installerIds: ['i1', 'i2'], installationAt: '2026-11-20T17:00:00.000Z', endsAt: '', note: 'парковка во дворе' } } },
    PROJECT_SCHEDULED_STATUSES: ['installation_scheduled'],
    getOrder: () => order, projectCardCanPlan: () => true, alert: (m: string) => calls.push(`alert:${m}`),
    installWindowRows: () => [{ group: { id: 'a' }, done: false }, { group: { id: 'b' }, done: false }, { group: { id: 'done' }, done: true }],
    projectCardSchedule: (_o: Row, id: string) => schedules[id],
    projectCardKeepsPlan: () => true, projectCardSyncCrew: () => calls.push('sync'),
    projectServiceGroups: () => [], installRangeText: () => 'пт 20 нояб.', installCrewText: (plan: Row) => plan.installerIds.join(', '),
    save: () => calls.push('save'), openInstallWindow: (oid: string) => calls.push(`open:${oid}`),
  };
  vm.createContext(ctx);
  assert.match(stages, /^function installWholeProjectKey\(\) \{ return '\*'; \}$/m);
  vm.runInContext("function installWholeProjectKey() { return '*'; }" + ['installPlanComplete', 'installSaveService'].map(name => fn(stages, name)).join(''), ctx);
  vm.runInContext("installSaveService('o','*')", ctx);
  for (const id of ['a', 'b']) assert.deepEqual([schedules[id].installerIds.join(','), schedules[id].installationAt, schedules[id].endsAt, schedules[id].note], ['i1,i2', '2026-11-20T17:00:00.000Z', '2026-11-21T01:00:00.000Z', 'парковка во дворе']);
  assert.deepEqual(schedules.done.installerIds, ['old'], 'a finished service is not replanned');
  assert.match(order.timeline[0].note, /^Весь проект \(2\): /);
  assert.deepEqual(calls, ['sync', 'save', 'open:o']);

  const view = fn(stages, 'installWindowHtml');
  assert.match(view, /openRows\.length > 1 && projectCardCanPlan\(o\) \? `<button type="button" class="install-row open" data-install-whole/, 'offered only when there is more than one service to plan');
  assert.match(fn(stages, 'installWorkKind'), /if \(\/снят\|удален\|демонтаж\|removal\/\.test\(text\)\) return 'other';/, 'old film removal is not labelled «Монтаж плёнки»');
});

// Codex review of PR #512, second pass.
test('windows of one service keep their own rates through a manual total and its reset', () => {
  const ctx = loadTotal();
  const a: Row = { id: 'a', area: 10, pricePerSqft: 10 };
  const b: Row = { id: 'b', area: 10, pricePerSqft: 20 };
  const c: Row = { id: 'c', area: 10 }; // no own rate: $9 from the catalog
  const price = (item: Row) => item.area * (item.pricePerSqft ?? 9);
  ctx.projectLines = () => [{ key: 'w', kind: 'windows', name: 'Black Silver', offeringId: 'film', qty: 30, price: price(a) + price(b) + price(c), windows: [a, b, c], sources: [] }];
  assert.equal(ctx.orderRevenue(), 390);
  vm.runInContext("projectSetTotal('o','780')", ctx);
  assert.deepEqual([a.pricePerSqft, b.pricePerSqft, c.pricePerSqft], [20, 40, 18], 'each window doubles, none is flattened to the average');
  vm.runInContext("projectResetTotal('o')", ctx);
  assert.deepEqual([a.pricePerSqft, b.pricePerSqft, c.pricePerSqft], [10, 20, null], 'the window without its own rate reads the catalog again');
  assert.equal(ctx.orderRevenue(), 390);
});

test('services waiting for scope approval are not repriced by the total', () => {
  const ctx = loadTotal();
  ctx.order.status = 'installation_scheduled';
  ctx.order.serviceScopeApprovals = ['w'];
  const all = ctx.projectLines;
  ctx.orderRevenue = () => all().filter((line: Row) => line.key === 'w').reduce((sum: number, line: Row) => sum + line.price, 0);
  assert.equal(ctx.orderRevenue(), 450);
  assert.equal(vm.runInContext("projectSetTotal('o','900')", ctx), true);
  assert.deepEqual([ctx.win.pricePerSqft, ctx.silicone.unitPrice, ctx.removal.unitPrice, ctx.orderRevenue()], [18, 5, 2.5, 900]);
});

test('with counted rows only, the cents remainder still lands on the typed total', () => {
  const ctx = loadTotal();
  const one: Row = { id: 'x', offeringId: 'svc', qty: 3, unitPrice: 10.06 / 3, price: 10.06 };
  const two: Row = { id: 'y', offeringId: 'svc', qty: 7, unitPrice: 29.94 / 7, price: 29.94 };
  ctx.projectLines = () => [
    { key: 'x', kind: 'quantity', name: 'A', offeringId: 'svc', qty: 3, unitShort: 'шт', price: one.price, sources: [one] },
    { key: 'y', kind: 'quantity', name: 'B', offeringId: 'svc', qty: 7, unitShort: 'шт', price: two.price, sources: [two] },
  ];
  ctx.measureAllWindows = () => [];
  assert.equal(vm.runInContext("projectSetTotal('o','50')", ctx), true);
  assert.equal(Math.round(ctx.orderRevenue() * 100) / 100, 50);
  assert.equal(ctx.order.manualProjectTotal, 50);
  for (const row of [one, two]) assert.equal(Math.round(row.unitPrice * row.qty * 100) / 100, row.price, 'rate × quantity rebuilds the same sum after a sync');
});

test('a manager cannot set the total for quick rows or measured windows', () => {
  const quickCtx = loadTotal('manager');
  const quick: Row = { id: 'q1', quickProjectLine: true, offeringId: 'film', qty: 40, unit: 'sqft', unitPrice: 10, price: 400 };
  quickCtx.projectLines = () => [{ key: 'k', kind: 'quick', name: 'Black Silver', offeringId: 'film', qty: 40, price: quick.price, sources: [quick] }];
  quickCtx.measureAllWindows = () => [];
  assert.equal(vm.runInContext("projectSetTotal('o','440')", quickCtx), false);
  assert.equal(quick.price, 400);

  const ctx = loadTotal('manager');
  const a: Row = { id: 'a', area: 10, pricePerSqft: 9 };
  const b: Row = { id: 'b', area: 10, pricePerSqft: 20 };
  ctx.projectLines = () => [{ key: 'w', kind: 'windows', name: 'Black Silver', offeringId: 'film', qty: 20, price: a.area * a.pricePerSqft + b.area * b.pricePerSqft, windows: [a, b], sources: [] }];
  assert.equal(vm.runInContext("projectSetTotal('o','250')", ctx), false);
  assert.deepEqual([a.pricePerSqft, b.pricePerSqft], [9, 20]);
});

// Owner, 2026-11-23, Zakaz #908: approvals left from an earlier accepted proposal made the
// estimate total $0 while the card showed $2 079. Before the client accepts, every service counts.
test('before the proposal is accepted, old scope approvals do not hide services from the total', () => {
  const ctx = loadTotal();
  ctx.order.serviceScopeApprovals = [];
  assert.equal(vm.runInContext('projectTotalAdjustableLines(order).length', ctx), 3);
  assert.equal(vm.runInContext("projectSetTotal('o','1250')", ctx), true);
  assert.equal(Math.round(ctx.orderRevenue() * 100) / 100, 1250);
});

// P0, 2026-12-06 (#3d, R-261206-004): the card showed «Клиенту $0» while the line said $750.
test('the total shows the lines’ own sum and the part waiting for approval; revenue stays gated', () => {
  for (const role of ['owner', 'manager']) {
    const ctx = loadTotal(role);
    ctx.order.status = 'installation_scheduled';
    ctx.order.serviceScopeApprovals = ['q', 'r']; // the windows service changed after «КП принято»
    ctx.orderRevenue = () => ctx.projectLines().filter((line: Row) => ctx.order.serviceScopeApprovals.includes(line.key)).reduce((sum: number, line: Row) => sum + line.price, 0);
    ctx.projectServiceGroups = () => ctx.projectLines().map((line: Row) => ({ id: line.key, name: line.name, windows: [], lines: [] }));
    vm.runInContext(['projectScopePendingLines', 'projectScopeNewTotal', 'projectScopeRemovedServices', 'projectLatestScopeApproval', 'projectFrozenApprovedAmount', 'projectPendingTotalNoteHtml', 'projectTotalEditHtml', 'projectServiceIdentity', 'projectLegacyRemovedAmount', 'projectScopeReplacement', 'projectFrozenOverride', 'projectSignedFrozenAmount'].map(name => fn(stages, name)).join('') + 'function projectEstimateIsApproved(o){return !!o?.projectEstimateApprovedAt;}', ctx);
    const view = vm.runInContext('projectTotalEditHtml(order)', ctx);
    assert.equal(ctx.orderRevenue(), 175, 'the waiting $450 is not in the financial total');
    assert.match(view, /Утверждено \$175 · новый расчёт \$625 ждёт подтверждения клиента/, role);
    assert.match(view, role === 'owner' ? /value="175"/ : /<strong>Клиенту \$175<\/strong>/, role);
    ctx.order.serviceScopeApprovals = ['w', 'q', 'r'];
    assert.doesNotMatch(vm.runInContext('projectTotalEditHtml(order)', ctx), /ждёт подтверждения клиента/, 'nothing waits — no note');
    // Codex merge review (MINOR 3): «Клиенту …» at the bottom of «Состав проекта» is to the cent.
    if (role === 'manager') {
      ctx.orderRevenue = () => 749.67;
      assert.match(vm.runInContext('projectTotalEditHtml(order)', ctx), /<strong>Клиенту \$749\.67<\/strong>/, 'not «$750»');
    }
  }
  assert.match(fn(stages, 'renderProjectCardServices'), /<strong>Клиенту \$\{fmtMoneyCents\(orderRevenue\(o\)\)\}<\/strong>/);
});

// UI stage 1 (a3, 2026-12-06): one total for the header, «Состав проекта» and «Чек проекта» —
// the sum of the card's active lines. Revenue, debt and deposit keep orderRevenue's rules.
function lineTotals(lines: Row[], approved: string[]) {
  const ctx: Row = {
    projectLines: () => lines,
    projectScopeApprovalsGateMoney: (o: Row) => Array.isArray(o.serviceScopeApprovals),
    projectScopeApproved: (_o: Row, key: string) => approved.includes(key),
    // P0 round 7 (merged): an approved service removed since also waits; none removed here.
    projectScopeRemovedServices: () => [],
    // orderRevenue's rules: no excluded direction, only approved services once approvals gate money.
    orderRevenue: (o: Row) => lines.filter(line => !line.excluded && (!Array.isArray(o.serviceScopeApprovals) || approved.includes(line.key))).reduce((sum, line) => sum + line.price, 0),
    fmtMoney: (n: number) => `$${n}`,
    fmtMoneyCents: (n: number) => `$${n}`,
  };
  vm.createContext(ctx);
  vm.runInContext(['projectScopePendingLines', 'projectCardLineTotals', 'projectCardPendingTotalHtml', 'projectCardDebtLabel'].map(name => fn(stages, name)).join(''), ctx);
  return ctx;
}
test('the card total is its active lines: waiting service, quick and detailed services, excluded direction, package, old project', () => {
  const lines = [
    { key: 'offering:film', kind: 'windows', price: 1000 },
    { key: 'offering:smart', kind: 'quick', price: 300 }, // another service entered as one total area
    { key: 'line:elec', kind: 'quantity', price: 750 }, // added after «КП принято», waits for the client
    { key: 'line:sil', kind: 'included', price: 0 }, // package component
    { key: 'offering:decor', kind: 'windows', price: 500, excluded: true },
  ];
  const ctx = lineTotals(lines, ['offering:film', 'offering:smart', 'line:sil']);
  const accepted = { serviceScopeApprovals: [] };
  const totals = vm.runInContext('projectCardLineTotals', ctx)(accepted);
  assert.deepEqual({ ...totals }, { lines: 2050, pending: 750, revenue: 1300, differs: true });
  assert.match(ctx.projectCardPendingTotalHtml(totals), /data-project-pending-total[^>]*>Ждёт согласования \$750</);
  assert.equal(ctx.projectCardDebtLabel(totals), 'Остаток по согласованному объёму');
  assert.equal(ctx.orderRevenue(accepted), 1300, 'revenue (and so debt and deposit) is the same number as before');
  // An old project without approvals counts exactly as before: lines = revenue, plain «Остаток».
  const old = ctx.projectCardLineTotals({});
  assert.deepEqual({ ...old }, { lines: 2050, pending: 0, revenue: 2050, differs: false });
  assert.equal(ctx.projectCardPendingTotalHtml(old), '');
  assert.equal(ctx.projectCardDebtLabel(old), 'Остаток');
  // The analysis example: one $750 line waiting → $750 by lines, $750 waiting, $0 by the agreed volume.
  const single = lineTotals([{ key: 'line:x', kind: 'quantity', price: 750 }], []);
  assert.deepEqual({ ...single.projectCardLineTotals({ serviceScopeApprovals: [] }) }, { lines: 750, pending: 750, revenue: 0, differs: true });
});
// Codex review r1 (a3, MINOR): the totals are compared in whole cents.
test('a gap of exactly one cent is always labelled; float noise is not', () => {
  const cent = (linePrices: number[], revenue: number) => {
    const ctx = lineTotals(linePrices.map((price, i) => ({ key: `l${i}`, kind: 'quantity', price })), []);
    ctx.orderRevenue = () => revenue;
    return ctx.projectCardLineTotals({});
  };
  // 0.03 by lines against 0.02 revenue: 0.03 - 0.02 = 0.0099… in floats (the old check missed it).
  assert.ok(Math.abs(0.03 - 0.02) < 0.01, 'the float trap the review names');
  const oneCent = cent([0.03], 0.02);
  assert.equal(oneCent.differs, true);
  assert.equal(oneCent.lines, 0.03);
  assert.equal(cent([0.11], 0.1).differs, true);
  assert.equal(cent([0.1, 0.2], 0.3).differs, false, '0.1 + 0.2 is 30 cents');
  assert.equal(cent([50, 50.01], 100).differs, true);
  assert.match(fn(stages, 'projectCardLineTotals'), /differs: linesCents !== revenueCents/);
});
// Merge of P0 rounds 6–10 and UI stage 1 (2026-12-06; Codex merge review, MAJOR 1): the card total
// is always «Сумма по строкам»; an approved amount that differs is named beside it («Утверждено $A»,
// P0's note while a change waits) with «Ждёт согласования $Y»; never a false $0; to the cent.
test('merge: the card total view — lines total, approved named beside it, waiting part, never a false $0, to the cent', () => {
  const view = (lines: Row[], approved: string[], order: Row, opts: { revenue?: number, removed?: Row[] } = {}) => {
    const ctx = lineTotals(lines, approved);
    if (opts.revenue !== undefined) ctx.orderRevenue = () => opts.revenue;
    if (opts.removed) ctx.projectScopeRemovedServices = () => opts.removed;
    Object.assign(ctx, {
      fmtMoney: (n: number) => `$${Math.round(n)}`, fmtMoneyCents: (n: number) => `$${n.toFixed(2)}`,
      projectEstimateIsApproved: () => false, projectServiceGroups: () => [], projectFrozenOverride: () => null,
    });
    vm.runInContext(['projectScopeNewTotal', 'projectPendingTotalNoteHtml', 'projectCardTotalView'].map(name => fn(stages, name)).join(''), ctx);
    return ctx.projectCardTotalView(order);
  };
  const lines = [{ key: 'offering:film', kind: 'windows', price: 1000 }, { key: 'line:elec', kind: 'quantity', price: 750 }];
  const waiting = view(lines, ['offering:film'], { serviceScopeApprovals: [] });
  assert.equal(waiting.label, 'Сумма по строкам');
  assert.equal(waiting.amount, 1750, 'the main total is the lines\' $1750');
  assert.equal(waiting.approved, 1000, 'the approved amount is kept beside it');
  assert.equal(waiting.waiting, true);
  // P0's text kept verbatim, then the waiting part.
  assert.match(waiting.noteHtml, /Утверждено \$1000\.00 · новый расчёт \$1750\.00 ждёт подтверждения клиента<\/span><span[^>]*data-project-pending-total[^>]*>Ждёт согласования \$750\.00</);
  // The P0 scenario: approved $300, the new calculation $400 waits.
  const p0 = view([{ key: 'q', kind: 'quick', price: 400 }], [], { serviceScopeApprovals: [] }, { revenue: 300 });
  assert.equal(p0.amount, 400);
  assert.match(p0.noteHtml, /Утверждено \$300\.00 · новый расчёт \$400\.00 ждёт подтверждения клиента/);
  assert.match(p0.noteHtml, /Ждёт согласования \$400\.00/);
  // Nothing approved yet: «Сумма по строкам $750 · Ждёт согласования $750», no «Утверждено $0».
  const fresh = view([{ key: 'line:x', kind: 'quantity', price: 750 }], [], { serviceScopeApprovals: [] });
  assert.equal(fresh.amount, 750, 'never a false $0 while the lines carry $750');
  assert.equal(fresh.approved, 0);
  assert.doesNotMatch(fresh.noteHtml, /Утверждено/);
  assert.match(fresh.noteHtml, /^<span[^>]*data-project-pending-total[^>]*>Ждёт согласования \$750\.00<\/span>$/);
  // Nothing waits (an old project): UI stage 1's «Сумма по строкам», no note.
  const plain = view(lines, [], {});
  assert.deepEqual({ ...plain }, { label: 'Сумма по строкам', amount: 1750, approved: 1750, noteHtml: '', waiting: false });
  // Lines differ from the approved amount with nothing waiting: «Утверждено $A» named explicitly.
  const differs = view([{ key: 'a', kind: 'windows', price: 500 }], [], {}, { revenue: 450 });
  assert.equal(differs.amount, 500);
  assert.match(differs.noteHtml, /^<span[^>]*data-project-approved-total[^>]*>Утверждено \$450\.00<\/span>$/);
  // P0 round 10 #2: an older project's only line deleted — the lines are honestly $0 and the
  // last confirmed price is named beside them with P0's note.
  const removed = view([], [], { serviceScopeApprovals: [] }, { revenue: 400, removed: [{ key: 'offering:film', name: 'Film' }] });
  assert.equal(removed.amount, 0);
  assert.equal(removed.approved, 400);
  assert.match(removed.noteHtml, /Утверждено \$400\.00 · новый расчёт \$0\.00 ждёт подтверждения клиента/);
  // To the cent: $749.67 approved against $750 new never reads «$750 · $750».
  const cents = view([{ key: 'a', kind: 'windows', price: 749.67 }, { key: 'b', kind: 'quantity', price: 0.33 }], ['a'], { serviceScopeApprovals: [] });
  assert.equal(cents.amount, 750);
  assert.equal(cents.approved, 749.67);
  assert.match(cents.noteHtml, /Утверждено \$749\.67 · новый расчёт \$750\.00/);
});
test('the header, «Состав проекта» and «Чек проекта» read the one line total; debt and deposit stay on their P0 rules', () => {
  const header = html.slice(html.indexOf('function renderProjectCommandHeader('), html.indexOf('function projectLineScopeRows('));
  // Review r4: shown to the cent (fmtMoneyCents) like the client KP; the numbers are the same formulas.
  // Merge P0 + UI stage 1: all three read projectCardTotalView — «Сумма по строкам» with nothing
  // waiting, P0's approved amount with P0's note while a change waits (behaviour: test below).
  assert.match(header, /const view = !money \? null : typeof projectCardTotalView === 'function' \? projectCardTotalView\(o, totals\)/);
  assert.match(header, /<span>\$\{academyEsc\(view\.label\)\}<\/span><strong>\$\{fmtMoneyCents\(view\.amount\)\}<\/strong>\$\{view\.noteHtml\}/);
  assert.match(header, /<strong>\$\{office && typeof orderClientOwes[\s\S]*?\? \'КП не принято\' : fmtMoneyCents\(orderDebt\(o\)\)\}<\/strong>/, 'the debt is still orderDebt');
  const feed = fn(stages, 'projectFeedHtml');
  assert.match(feed, /const totals = money \? projectCardLineTotals\(o\) : null;/);
  assert.match(feed, /const totalView = money \? projectCardTotalView\(o, totals\) : null;/);
  assert.match(feed, /<h3>Состав проекта<\/h3>\$\{money \? `<b>\$\{fmtMoneyCents\(totalView\.amount\)\}<\/b>\$\{totalView\.noteHtml\}` : ''\}/);
  assert.match(fn(stages, 'projectFeedCheckHtml'), /const view = projectCardTotalView\(o, totals\);[\s\S]*fmtMoneyCents\(view\.amount\)/);
  // The deposit rows and the revenue formula are untouched.
  assert.match(feed, /projectFeedRow\('Аванс', o\.depositReceived \? `✓ \$\{fmtMoneyCents\(orderExpectedDeposit\(o\) \|\| 0\)\}` : fmtMoneyCents\(orderExpectedDeposit\(o\)\)\)/);
  // (Merged: P0 rounds 7–10 add the frozen approved amounts, the waiting and removed services' last approved prices.)
  assert.match(fn(stages, 'orderRevenue'), /return orderFilmRevenue\(filtered\)\+orderExtraServicesRevenue\(filtered\)\+frozen\+waiting\+removed;/);
});

test('the estimate window and the project card edit the same total', () => {
  const cabinet = readFileSync('private/legacy/project-cabinet.js', 'utf8');
  assert.match(cabinet, /data-cabinet-total>\$\{projectTotalEditHtml\(o\)\}/);
  assert.match(html, /projectTotalEditHtml\(o\)\.replace\(\/projectCard\(Set\|Reset\)Total/);
  assert.match(fn(stages, 'projectEstimateSetTotal'), /projectSetTotal\(oid, value\);\s*refreshProjectEstimateWorkspace\(oid\);/);
  assert.match(fn(stages, 'orderRevenue'), /if \(projectScopeApprovalsGateMoney\(o\)\)/);
  assert.match(html, /Закрыть \(всё сохранено\)/);
});

test('historical paid removal geometry preserves $3,213.86, not a repeated sqft multiplication, and leaves receipt/payroll facts alone', () => {
  const windows=[{area:48*29*21/144,removalRequired:false},{area:4*21*29/144,removalRequired:true}];
  const order:Row={id:'historic',status:'completed',paid:3213.86,payments:[{id:'receipt',amount:3213.86}],payouts:[{id:'paid-work',amount:250,paid:true}],extraServices:[{id:'auto_window_removal',type:'removal',autoWindowRemoval:true,qty:213,unit:'sqft',unitPrice:15.0885,price:3213.86,installerPayManual:500}]};
  const ctx:Row={db:{settings:{removalPricePerSqft:5}},order,CLOSED_PROJECT_STATUSES:['completed'],
    projectIsHistory:()=>true,historyIsDraft:()=>false,historyCardEditable:()=>true,
    getOrder:()=>order, historyRefresh:()=>{},alert:()=>{}, orderRevenue:()=>order.extraServices.reduce((sum:number,r:Row)=>sum+r.price,0),
    measureAllWindows:()=>windows.map(win=>({win})),windowRemovalRequired:(w:Row)=>w.removalRequired,windowActualAreaSqft:(w:Row)=>w.area,
    projectLines:()=>[{kind:'work',unitPriced:true,key:'line:auto_window_removal',qty:order.extraServices[0].qty,sources:[order.extraServices[0]]}],
    projectSetLinePrice:(_id:string,_key:string,value:number)=>ctx.projectApplyLineUnitPrice(ctx.projectLines()[0],value),
  };
  vm.createContext(ctx);
  vm.runInContext(['orderRemovalAreaSqft','removalPricePerSqft','syncOrderWindowRemovalService'].map(name=>fn(html,name)).join('')+
    ['projectApplyLineUnitPrice','historySetPrice','historyGeometryConfirmed','historyGeometrySnapshot'].map(name=>fn(stages,name)).join(''),ctx);
  const source=order.extraServices[0];
  const receipt=JSON.stringify(order.payments), payout=JSON.stringify(order.payouts);
  vm.runInContext("syncOrderWindowRemovalService(order,{preserveHistoricalPrice:!!historyGeometrySnapshot(order)})",ctx);
  assert.equal(source.qty,16.92); assert.equal(source.price,3213.86);
  assert.ok(Math.abs(source.unitPrice-3213.86/16.92)<1e-8);
  vm.runInContext("historySetPrice('historic','line:auto_window_removal','3213.86')",ctx);
  assert.equal(source.price,3213.86); assert.equal(order.paid,3213.86);
  assert.equal(source.installerPayManual,500);
  assert.equal(JSON.stringify(order.payments),receipt); assert.equal(JSON.stringify(order.payouts),payout);
  assert.equal(windows.reduce((n,w)=>n+w.area,0).toFixed(2),'219.92');
});

test('historical removal pay uses existing source row; no second bonus or cash record',()=>{
  const source:Row={id:'auto_window_removal',autoWindowRemoval:true,type:'removal',qty:16.92,installerIds:['a','b']};
  const order:Row={id:'o',extraServices:[source],payouts:[{id:'existing',paid:true,amount:250}],payments:[{amount:3213.86}]};
  const ctx:Row={order,source,getOrder:()=>order,historyCardEditable:()=>true,currentUser:()=>({role:'owner'}),projectHistoricalEntryLines:()=>[],
    projectEstimateMarkChanged:()=>{},save:()=>{},historyRefresh:()=>{},fmtMoney:(n:number)=>String(n), projectServiceCrew:()=>['a','b'],
    installerAdditionalWorkRate:()=>3};
  vm.createContext(ctx);
  vm.runInContext(['historySetLineInstallerPay','projectLineManualInstallerPay','installerWorkLinePay','orderAdditionalWorkPayoutForUser'].map(name=>fn(stages,name)).join(''),ctx);
  const before=JSON.stringify(order.payouts);
  vm.runInContext("historySetLineInstallerPay('o','auto_window_removal','500')",ctx);
  assert.equal(order.extraServices.length,1); assert.equal(source.installerPayManual,500);
  assert.equal(vm.runInContext("orderAdditionalWorkPayoutForUser(order,{id:'a'})",ctx),250);
  assert.equal(vm.runInContext("orderAdditionalWorkPayoutForUser(order,{id:'b'})",ctx),250);
  assert.equal(JSON.stringify(order.payouts),before);
  assert.match(fn(stages,'renderHistoryEntryCard'),/owner && row\.auto \? historyInstallerPayFieldHtml/);
});

test('closed historical 3-day job: two exact manual groups $1600.37 + $1399.63 split to $1500 each, automatic road/minimum excluded',()=>{
  const order:Row={id:'historic',status:'completed',installerIds:['a','b'],installationDoneAt:'2026-11-18T20:00:00Z',travelCompensation:{a:19,b:19},payments:[{id:'prior'}],payouts:[{id:'existing'}]};
  const w1={id:'w1',area:420},w2={id:'w2',area:505};
  const groups=[{id:'g1',windows:[w1],lines:[]},{id:'g2',windows:[w2],lines:[]}];
  const lines=groups.map((group,i)=>({key:group.id,kind:'windows',name:group.id,qty:group.windows[0].area,windows:group.windows,installerIds:['a','b'],installerPayTyped:true,installerPay:i===0?1600.37:1399.63}));
  const ctx:Row={order,db:{settings:{}},CLOSED_PROJECT_STATUSES:['completed'],projectIsHistory:()=>true,
    projectLines:()=>lines,projectWindowsTypedPayGroups:()=>groups.map((group,i)=>({group,amount:i===0?1600.37:1399.63})),
    projectStages:()=>[],getUser:(id:string)=>({id,role:'installer',payConfig:{type:'per_sqft'}}),
    installerTravel:()=>({paid:true,hours:1.5,trips:3,perPerson:90}),installerPayRules:()=>({minimumPerVisit:1200,travelPerHour:20}),
    installTripCount:()=>3,orderInstallerBrigadeBase:()=>3000,installerSeniorFactor:()=>1.2,
    historicalProjectInstallerAccruals:()=>[],historyPayrollProject:()=>true,installerLineContractorOnly:()=>false,
    installerStaffCrew:(ids:string[])=>ids,installerLineCoefficient:()=>1,installerLineRate:()=>2.5,payrollLineKind:()=> 'installation',
  };
  vm.createContext(ctx);vm.runInContext(['historicalCrewPayComplete','installerServiceShareLines','installerServiceShare','installerTypedServiceShare','installerVisitExtras','orderInstallerPayoutForUser','orderInstallerPayoutBreakdown'].map(name=>fn(stages,name)).join(''),ctx);
  assert.equal(vm.runInContext('historicalCrewPayComplete(order)',ctx),true);
  assert.equal(vm.runInContext("orderInstallerPayoutForUser(order,'a')",ctx),1500);
  assert.equal(vm.runInContext("orderInstallerPayoutForUser(order,'b')",ctx),1500);
  assert.equal(vm.runInContext('orderInstallerPayoutBreakdown(order).total',ctx),3000);
  assert.equal(vm.runInContext('installerVisitExtras(order).travel.perPerson',ctx),0);
  assert.deepEqual(order.travelCompensation,{a:19,b:19});
  assert.equal(order.payouts.length,1); assert.equal(order.payments.length,1);
  // Stitched historical accrual path uses the same exact cent split, not a second calculation.
  ctx.projectHistoricalEntryLines=()=>[{id:'q'}];
  ctx.projectQuickDateValue=()=>'';ctx.projectLineQtyText=(l:Row)=>String(l.qty);
  vm.runInContext(fn(stages,'historicalProjectInstallerAccruals'),ctx);
  for(const user of ['a','b']){
    const rows=ctx.historicalProjectInstallerAccruals(order,ctx.getUser(user));
    assert.equal(rows.length,2);assert.equal(rows.reduce((sum:number,r:Row)=>sum+r.amount,0),1500);
    assert.ok(rows.every((r:Row)=>r.date===order.installationDoneAt));
  }
  lines[1].installerPayTyped=false;
  assert.equal(vm.runInContext('installerVisitExtras(order).travel.perPerson',ctx),90,'partly rated historical project keeps normal rules');
});

test('owner revising already-actual historical costs updates existing actualAmount only, no duplicate expense or banking row',()=>{
  const order:Row={id:'o',extraExpenses:[{id:'rental',actual:true,amount:350,actualAmount:350,plannedAmount:340},{id:'supplies',actual:true,amount:300,actualAmount:300},{id:'fuel',actual:true,amount:150,actualAmount:150},{id:'planned',actual:false,amount:30,plannedAmount:30}],payments:[{id:'receipt'}]};
  const ctx:Row={order,getOrder:()=>order,historyServiceCostEditable:()=>true,historyKnownServiceIds:()=>new Set(),currentUser:()=>({role:'owner'}),projectIsHistory:()=>true,projectEstimateMarkChanged:()=>{},save:()=>{},historyRefresh:()=>{}};
  vm.createContext(ctx);vm.runInContext(fn(stages,'historyUpdateServiceCost'),ctx);
  for(const [id,value] of [['rental',600],['supplies',200],['fuel',200],['planned',40]]) vm.runInContext(`historyUpdateServiceCost('o','${id}','amount',${value})`,ctx);
  assert.deepEqual(order.extraExpenses.map((e:Row)=>e.actualAmount),[600,200,200,undefined]);
  assert.equal(order.extraExpenses[0].plannedAmount,340);
  assert.equal(order.extraExpenses.length,4); assert.equal(order.payments.length,1);
});
