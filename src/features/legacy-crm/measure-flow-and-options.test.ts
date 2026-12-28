import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Owner, 2026-12-17 (phone, voice): the date picker of «Замер» did not open; «Принять замер» must
// only take the job; a handed-in measurement changes the status and tells the manager; the film
// takes the place of the empty direction blank; a KP option is never offered unless ticked.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');

function fn(src: string, name: string): string {
  const start = src.indexOf(`function ${name}(`);
  assert.ok(start >= 0, `${name} exists`);
  let depth = 0;
  for (let i = src.indexOf(') {', start) + 2; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    if (src[i] === '}') { depth -= 1; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error(`no end for ${name}`);
}

test('a click anywhere in a date or time field opens its calendar', () => {
  const ctx: any = vm.createContext({});
  vm.runInContext(fn(html, 'openNativeDatePicker'), ctx);
  let opened = 0;
  const input = (type: string, extra: Record<string, unknown> = {}) => ({ tagName: 'INPUT', type, showPicker: () => { opened += 1; }, ...extra });
  ctx.openNativeDatePicker({ target: input('date') });
  ctx.openNativeDatePicker({ target: input('time') });
  ctx.openNativeDatePicker({ target: input('text') });
  ctx.openNativeDatePicker({ target: input('date', { disabled: true }) });
  ctx.openNativeDatePicker({ target: input('date', { showPicker: () => { throw new Error('already open'); } }) });
  assert.equal(opened, 2);
  assert.match(fn(html, 'attachGlobalListeners'), /document\.addEventListener\('click', openNativeDatePicker\)/);
  assert.match(html, /input\[type="date"\]::-webkit-calendar-picker-indicator, input\[type="time"\]::-webkit-calendar-picker-indicator/);
});

test('«Принять замер» takes the job and does not open the measure window', () => {
  assert.match(fn(html, 'measurerOrderPrimaryAction'), /onclick: `acceptMeasurementTask\('\$\{o\.id\}'\)`/);
  assert.doesNotMatch(html, /acceptMeasurementTask\('\$\{o\.id\}', true\)/);
  // Owner, 2026-12-28: «Я на объекте» stamps the arrival and shows the project; the window has its own button there.
  assert.match(fn(html, 'measurerOrderPrimaryAction'), /measureVisitStart\('\$\{o\.id\}'\); openProjectCardFromVisit\('\$\{o\.id\}'\)/);
  assert.doesNotMatch(fn(html, 'measurerOrderPrimaryAction'), /measureVisitStart\([^;]*; openMeasurerV25ForOrder/);
});

test('the manager sees whether the measurer took the job', () => {
  const body = fn(html, 'orderPrimaryNextAction');
  assert.match(body, /title: 'Замер принят замерщиком'/);
  assert.match(body, /title: 'Ждём, когда замерщик примет'/);
  assert.match(body, /o\.measurementAcceptedAt\s*\?/);
  // «Я на объекте» works without accepting: once he is there, nobody waits for him to accept.
  assert.ok(body.indexOf("title: 'Замерщик на объекте'") > 0 && body.indexOf("title: 'Замерщик на объекте'") < body.indexOf("title: 'Ждём, когда замерщик примет'"));
});

function notifyContext(currentUserId: string) {
  const notes: Array<[string, string, string]> = [];
  const telegrams: Array<[string, string]> = [];
  const ctx: any = vm.createContext({
    state: { currentUserId },
    currentUser: () => ({ id: currentUserId, name: 'Ренат' }),
    getClient: () => ({ name: 'Zufar A Ataev' }),
    getUser: (id: string) => ({ id, name: 'Danil', telegramChatId: 'tg-1' }),
    measureAllWindows: () => [{}, {}, {}],
    orderMeasuredSqft: () => 193.75,
    pushInAppNotification: (uid: string, title: string, body: string) => notes.push([uid, title, body]),
    telegramConnected: () => true,
    sendTelegram: (chat: string, text: string) => telegrams.push([chat, text]),
  });
  vm.runInContext(fn(html, 'notifyManagerMeasurementIn'), ctx);
  return { ctx, notes, telegrams };
}

test('a handed-in measurement tells the project manager who did it and what is next', () => {
  const { ctx, notes, telegrams } = notifyContext('u-measurer');
  ctx.notifyManagerMeasurementIn({ id: 'o1', number: 'R-261217-474', managerId: 'u-manager', clientId: 'c1' });
  assert.equal(notes.length, 1);
  assert.equal(notes[0][0], 'u-manager');
  assert.equal(notes[0][1], '📏 Замер внесён');
  assert.match(notes[0][2], /Ренат сдал замер R-261217-474 · Zufar A Ataev · окон: 3, 194 sq ft\. Статус: «Замер выполнен»/);
  assert.equal(telegrams.length, 1);
  assert.match(telegrams[0][1], /Заказ: R-261217-474/);
});

test('a manager who typed the sizes is not told about their own work', () => {
  const { ctx, notes } = notifyContext('u-manager');
  ctx.notifyManagerMeasurementIn({ id: 'o1', number: 'R-1', managerId: 'u-manager' });
  assert.equal(notes.length, 0);
});

test('the status turns «Замер выполнен» and the notice goes out once, on the change', () => {
  const change = fn(html, 'changeStatus');
  assert.match(change, /if \(newStatus === 'measurement_done' && statusBefore !== 'measurement_done'\) notifyManagerMeasurementIn\(o\);/);
  assert.match(html, /if \(v25Done\) \{ notifyStatusChange\(o\); notifyManagerMeasurementIn\(o\); \}/);
});

function blankContext(o: any, offerings: Record<string, any>) {
  const forgotten: string[] = [];
  const added: string[] = [];
  const ctx: any = vm.createContext({
    state: { currentUserId: 'u1', _directionWindow: null },
    getOrder: () => o,
    serviceOffering: (id: string) => offerings[id] || null,
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ id: 'u1' }),
    serviceOfferingDirection: (key: string) => key,
    serviceOfferingInDirection: (offering: any, dir: string) => offering.direction === dir,
    serviceOfferingNeedsSizes: (offering: any) => offering.sized,
    serviceCashierFilms: (offering: any) => (offering.films || []).map((id: string) => ({ id })),
    getCatalogItem: (id: string) => ({ id }),
    catalogLabel: (film: any) => film.id,
    measureAllWindows: (order: any) => order.windows.map((win: any) => ({ win })),
    projectCardEdit: (fnc: () => void) => fnc(),
    projectAddOfferingLine: (_oid: string, id: string) => {
      added.push(id);
      o.windows.filter((win: any) => !win.offeringId).forEach((win: any) => { win.offeringId = id; });
      o.offeringIds = [...new Set([...(o.offeringIds || []), id])];
    },
    projectForgetOffering: (order: any, id: string) => { forgotten.push(id); order.offeringIds = order.offeringIds.filter((x: string) => x !== id); },
    save: () => undefined,
    openProjectDirectionWindow: () => undefined,
  });
  vm.runInContext(fn(stages, 'projectDirectionBlankOffering') + fn(stages, 'projectDirectionAddService'), ctx);
  return { ctx, forgotten, added };
}

test('the film service picked later takes the blank\'s windows and area instead of a second row', () => {
  const o = { id: 'o1', offeringIds: ['solar'], offeringCatalogIds: {}, windows: [{ offeringId: 'solar', sqft: 193.75 }], timeline: [] as any[] };
  const offerings = {
    solar: { id: 'solar', name: 'Солнцезащитная плёнка', direction: 'solar_film', sized: true, films: ['sp5', 'mag15'] },
    magnetron: { id: 'magnetron', name: 'Magnetron', direction: 'solar_film', sized: true, films: ['mag15'] },
  };
  const { ctx, forgotten, added } = blankContext(o, offerings);
  ctx.projectDirectionAddService('o1', 'solar_film', 'magnetron', 'mag15');
  assert.deepEqual(added, ['magnetron']);
  assert.deepEqual(forgotten, ['solar']);
  assert.deepEqual(JSON.parse(JSON.stringify(o.offeringIds)), ['magnetron']);
  assert.equal(o.windows[0].offeringId, 'magnetron');
  assert.equal((o.offeringCatalogIds as any).magnetron, 'mag15');
  assert.match(o.timeline[0].note, /«Солнцезащитная плёнка» заменена на «Magnetron» · mag15/);
});

test('a service that already has its film is never replaced', () => {
  const o = { id: 'o1', offeringIds: ['solar'], offeringCatalogIds: { solar: 'sp5' }, windows: [{ offeringId: 'solar', catalogId: 'sp5' }], timeline: [] as any[] };
  const offerings = {
    solar: { id: 'solar', name: 'Солнцезащитная плёнка', direction: 'solar_film', sized: true, films: ['sp5'] },
    magnetron: { id: 'magnetron', name: 'Magnetron', direction: 'solar_film', sized: true, films: ['mag15'] },
  };
  const { ctx, forgotten } = blankContext(o, offerings);
  ctx.projectDirectionAddService('o1', 'solar_film', 'magnetron', 'mag15');
  assert.deepEqual(forgotten, []);
  assert.equal(o.windows[0].offeringId, 'solar');
});

function optionsContext(o: any, sent = false) {
  const ctx: any = vm.createContext({
    getPremiumProposalByOrder: () => (sent ? { canonicalProposalId: 'p1' } : null),
    getOrder: () => o,
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ id: 'u1' }),
    save: () => undefined,
    state: {},
  });
  vm.runInContext(fn(stages, 'projectProposalOptionsOptIn') + fn(stages, 'projectProposalOptionOffered') + fn(stages, 'projectProposalOptionToggle'), ctx);
  return ctx;
}

test('a KP option such as «Silicon day» is offered only after the manager ticks it', () => {
  const o: any = { id: 'o1' };
  const ctx = optionsContext(o);
  assert.equal(ctx.projectProposalOptionOffered(o, 'silicon'), false);
  ctx.projectProposalOptionToggle('o1', 'silicon', true);
  assert.equal(ctx.projectProposalOptionOffered(o, 'silicon'), true);
  ctx.projectProposalOptionToggle('o1', 'silicon', false);
  assert.equal(ctx.projectProposalOptionOffered(o, 'silicon'), false);
  assert.match(fn(stages, 'projectProposalOptionalOfferings'), /if \(all \|\| projectProposalOptionOffered\(o, offering\.id\)\)/);
});

test('a project whose KP already went out keeps its options as they were', () => {
  const o: any = { id: 'o1', kpOptionsExcluded: ['warranty'] };
  const ctx = optionsContext(o, true);
  assert.equal(ctx.projectProposalOptionOffered(o, 'silicon'), true);
  assert.equal(ctx.projectProposalOptionOffered(o, 'warranty'), false);
});

function installContext(draft: any) {
  const ctx: any = vm.createContext({ state: { _installWindow: { draft } }, installRerender: () => undefined, Date, Math, Number });
  vm.runInContext(fn(stages, 'installPlanEnd') + fn(stages, 'installRangeText') + fn(stages, 'installSpanDays') + fn(stages, 'installDraftSet') + fn(stages, 'installDraftDuration'), ctx);
  return ctx;
}

test('moving the install start keeps how long the work takes', () => {
  const draft: any = { installerIds: [], installationAt: new Date(2026, 11, 1, 8).toISOString(), endsAt: new Date(2026, 11, 3, 16).toISOString() };
  const ctx = installContext(draft);
  assert.equal(ctx.installSpanDays(draft), 3);
  ctx.installDraftSet('installationAt', '2026-12-08T09:00');
  assert.equal(new Date(draft.endsAt).getTime(), new Date(2026, 11, 10, 17).getTime());
  assert.equal(ctx.installSpanDays(draft), 3);
  ctx.installDraftDuration(4, 0);
  assert.equal(ctx.installSpanDays(draft), 1);
});

test('the install window, the installer\'s card and the project card show the planned end', () => {
  assert.match(stages, /Монтажник увидит срок: <b>\$\{academyEsc\(installRangeText\(d\)\)\}<\/b>/);
  assert.match(html, /<span>📅 \$\{fmtInstallSpan\(o\)\}<\/span><b class="installer-day-label">\$\{academyEsc\(fieldDayLabel\(o\.installationAt\)\)\}<\/b>/);
  assert.match(html, /Монтаж: \$\{fmtInstallSpan\(order\)\}/);
  const ctx: any = vm.createContext({ state: { lang: 'ru' }, Date, Math, Number });
  vm.runInContext(fn(html, 'fmtDateTime') + fn(html, 'fmtInstallSpan') + fn(stages, 'installPlanEnd') + fn(stages, 'installRangeText'), ctx);
  ctx.projectPlannedSchedules = (o: any) => o.serviceSchedules;
  // Los Angeles clock (UTC-8 in December), whatever the zone of the machine.
  const o = { installationAt: '2026-12-01T16:00:00.000Z', serviceSchedules: [
    { id: 'a', installationAt: '2026-12-01T16:00:00.000Z', endsAt: '2026-12-02T00:00:00.000Z' },
    { id: 'b', installationAt: '2026-12-02T17:00:00.000Z', endsAt: '2026-12-03T23:00:00.000Z' },
  ] };
  const text = ctx.fmtInstallSpan(o);
  assert.match(text, /08:00 → .*3.*15:00/);
});

test("booking a measurer visit on a later-stage project keeps its stage", () => {
  const body = fn(html, "confirmScheduleMeasurement");
  assert.match(body, /if \(!o\.status \|\| PROJECT_PRE_PROPOSAL_STATUSES\.includes\(o\.status\)\) \{\n\s+changeStatus\(oid, 'measurement_scheduled'/);
  assert.match(body, /key: 'measurement_booked'/);
  assert.match(html, /measurement_booked: 'Назначен выезд замерщика'/);
});
