import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { composeProductionHtml } from './production-ui';

// Owner, 2026-11-17: «Кабинет проекта» is a trial view of the Project card. It
// must show what the working card shows — same lines, same totals, same next
// step — and must stay invisible until the owner turns it on.
const legacy = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const cabinet = readFileSync('private/legacy/project-cabinet.js', 'utf8');
const html = composeProductionHtml(composeProductionHtml(legacy, stages), cabinet);

type Row = Record<string, any>;

function load(order: Row, role = 'owner', flag = '1') {
  const calls: string[] = [];
  const store: Row = flag ? { rp_project_cabinet: flag } : {};
  const statuses = ['new', 'consultation_scheduled', 'measurement_scheduled', 'measurement_done', 'proposal_sent', 'proposal_accepted',
    'installation_scheduled', 'installation_accepted', 'installation_en_route', 'installation_in_progress', 'installation_done',
    'act_signed', 'payment_received', 'completed', 'review_received'].map(key => ({ key }));
  const context: any = vm.createContext({
    console, Math, Number, String, JSON,
    db: { settings: { inputUnits: 'inches' }, orders: [order] },
    state: {},
    STATUSES: statuses,
    localStorage: { getItem: (key: string) => store[key] ?? null, setItem: (key: string, value: string) => { store[key] = value; }, removeItem: (key: string) => { delete store[key]; } },
    currentUser: () => ({ id: 'u1', role }),
    getUser: (id: string) => ({ i1: { name: 'Тимур' } } as Row)[id],
    getOrder: (id: string) => (id === order.id ? order : undefined),
    projectLines: (o: Row) => o._lines,
    projectServiceProgress: (o: Row, key: string) => o.serviceProgress?.[key] || { status: 'planned' },
    projectLineDirectionInfo: () => ({ icon: '☀️', title: 'Солнцезащитная' }),
    projectCanMarkService: () => true,
    measureAllWindows: (o: Row) => (o.measurements?.rooms || []).flatMap((room: Row) => (room.windows || []).map((win: Row) => ({ room, win }))),
    windowActualAreaSqft: (win: Row) => Number(win.sqft) || 0,
    windowMeasurementIsVerified: (win: Row) => win.verified === true,
    windowCatalog: () => undefined,
    catalogLabel: (item: Row) => item?.name || '',
    mm_to_inches: (mm: number) => mm / 25.4,
    // The working card's stage line: 9 buttons, 4 done, 1 skipped, payment opens a card workspace.
    // The same card as on the working page; its own test is project-pass.test.ts.
    projectPassHtml: (o: Row, c: Row) => `<div data-project-pass>${o.number} ${c?.name}</div>`,
    renderOrderCleanProgress: () => ['done', 'skipped', 'done', 'done', 'done', 'current', 'next', 'next', 'next']
      .map((state, index) => `<button type="button" class="order-clean-stage-btn ${state}" onclick="${index === 7 ? "projectCardOpenWorkspace('payment')" : `stage${index}()`}"></button>`).join(''),
    projectCardOpenWorkspace: (key: string) => { calls.push(`workspace:${key}`); return true; },
    orderRevenue: () => 1000,
    orderPaidTotal: (o: Row) => (o.payments || []).reduce((sum: number, p: Row) => sum + p.amount, 0),
    orderPrimaryNextAction: () => ({ icon: '👷', title: 'Назначить монтаж', sub: 'Выберите исполнителей', onclick: "openInstallPlan('o1')" }),
    orderAddress: () => '1 Main St',
    orderUserCanManage: (user: Row) => ['owner', 'manager'].includes(user?.role),
    statusLabel: (key: string) => key,
    fmtMoney: (value: number) => `$${Number(value).toFixed(0)}`,
    fmtDate: (value: string) => String(value).slice(0, 10),
    academyEsc: (value: unknown) => String(value ?? '').replace(/[&<>"']/g, ''),
    jsQuote: (value: unknown) => String(value ?? ''),
    uid: () => 'm1',
    save: () => calls.push('save'), render: () => calls.push('render'), renderNow: () => calls.push('renderNow'), preservePositionForNextRender: () => undefined,
  });
  const start = html.indexOf('function projectCabinetEnabled(');
  assert.ok(start > 0, 'cabinet module is composed into the legacy page');
  // The cabinet's functions are appended last, right before the boot anchor.
  vm.runInContext(html.slice(start, html.indexOf('// ---------- BOOT ----------', start)), context);
  return { context, calls };
}

function order(): Row {
  return {
    id: 'o1', number: 'R-1', status: 'proposal_accepted', payments: [{ amount: 400 }],
    _lines: [
      { key: 'a', name: 'MP35', qty: 120, unitShort: 'sq ft', price: 700, installerIds: ['i1'], installationAt: '2026-11-18T09:00', windows: [{ id: 'w1', qty: 3, sqft: 120 }, { id: 'w2', qty: 1, sqft: 0 }] },
      { key: 'b', name: 'Силикон', qty: 40, unitShort: 'ft', price: 300, installerIds: [], installationAt: '' },
    ],
    serviceProgress: { a: { status: 'done' } },
    measurements: { rooms: [{ id: 'r1', name: 'Гостиная', windows: [{ id: 'w1', name: 'Окно 1', width: 1524, height: 2438, qty: 3, sqft: 120, verified: true }, { id: 'w2', name: 'Окно 2', qty: 1, sqft: 0 }] }] },
    photos: [{ id: 'p1', dataUrl: 'data:image/png;base64,AA', roomId: 'r1' }],
  };
}

test('the working card has no second set of rings on top — only a link to the overview (Owner, 2026-11-22)', () => {
  const o = order();
  const { context } = load(o, 'owner', '');
  assert.equal(context.projectCabinetEnabled({ role: 'owner' }), false, 'the full view replaces the card only by the owner\'s choice');
  assert.equal(load(o, 'owner', '1').context.projectCabinetEnabled({ role: 'owner' }), true);
  assert.ok(context.projectCabinetEntryBar(o, { role: 'manager' }).includes('Редактировать проект'), 'a manager gets the edit button');
  assert.equal(context.projectCabinetEntryBar(o, { role: 'installer' }), '');
  const strip = context.projectCabinetEntryBar(o, { role: 'owner' });
  assert.ok(strip.includes('Редактировать проект'));
  assert.ok(!strip.includes('этапов пройдено'), 'no rings above the working card');
  assert.ok(!strip.includes('Фото объекта'), 'no tour above the working card');
  assert.ok(strip.includes('projectCabinetToggle(true)'), 'one link opens the overview');
});

test('stages, services, windows and money come from the working CRM functions', () => {
  const { context } = load(order());
  const model = context.projectCabinetModel(order(), {}, { role: 'owner' }, { canSeeMoney: true });
  assert.equal(model.stageTotal, 8, 'a skipped stage is left out, the same count as «этап … из 8»');
  assert.equal(model.stageDone, 4, 'only finished stages that the project still needs count as passed');
  assert.equal(model.stagePct, 50);
  assert.equal(model.workPct, 50);
  assert.equal(model.windowCount, 4);
  assert.equal(model.sizedCount, 3);
  assert.equal(model.revenue, 1000);
  assert.equal(model.paid, 400);
  assert.equal(model.paidPct, 40);
  assert.equal(model.primary.title, 'Назначить монтаж');
});

test('an employee without money access gets no sums in the cabinet', () => {
  const { context } = load(order());
  const model = context.projectCabinetModel(order(), {}, { role: 'owner' }, { canSeeMoney: false });
  assert.equal(model.revenue, 0);
  assert.equal(model.paid, 0);
  const page = context.projectCabinetHtml(order(), { name: 'Michael' }, { role: 'owner' }, { canSeeMoney: false, canManage: true });
  assert.ok(!page.includes('$'));
});

test('each service has its own ring, and incomplete sizes stay on the service card', () => {
  const o = order();
  o._lines[1].unitShort = 'lin ft';
  o._lines[1].hiredNames = ['Силикон Про'];
  const { context } = load(o);
  const page = context.projectCabinetHtml(o, { name: 'Michael' }, { role: 'owner' }, { canSeeMoney: true, canManage: true });
  assert.ok(page.includes('MP35 · 120 из 120 sq ft'), 'a finished film service fills its own ring');
  assert.ok(page.includes('Силикон · 0 из 40 пог. ft'), 'silicone is counted in linear feet');
  assert.ok(page.includes('этапов пройдено'));
  assert.ok(page.includes('оплачено из'));
  assert.ok(!page.includes('окон с размерами'), 'window sizes are not a top ring');
  assert.ok(!page.includes('услуг выполнено'), 'the old services ring is folded into the service rings');
  assert.ok(page.includes('размеры: 3 из 4 окон'), 'incomplete sizes stay on the service card');
  assert.ok(page.includes('Силикон Про'), 'a hired contractor is named under the ring');
  assert.ok(page.includes('#22c55e'), 'the film ring uses the calendar film colour');
  o._lines[1].unitShort = 'sq ft';
  const area = context.projectCabinetHtml(o, { name: 'Michael' }, { role: 'owner' }, { canSeeMoney: true, canManage: true });
  assert.ok(area.includes('Силикон · 0 из 40 sq ft'), 'silicone sold by area keeps square feet');
  const css = readFileSync('private/legacy/project-cabinet.js', 'utf8');
  assert.match(css, /\.rpc \.project-tag-edit\{background:#0d2821;color:#8fd0b4/);
  assert.match(css, /\.rpc \.order-clean-stage-btn:not\(\.current\)\{background:#0d2821/);
});

test('the page keeps the working next step and marks a window on a photo', () => {
  const o = order();
  const { context, calls } = load(o);
  const page = context.projectCabinetHtml(o, { name: 'Michael' }, { role: 'owner' }, { canSeeMoney: true, canManage: true });
  assert.ok(page.includes("openInstallPlan('o1')"));
  assert.ok(page.includes('stage3()'), 'the full view shows the card\'s stage buttons with their actions');
  assert.ok(page.includes("projectCabinetOpenWorkspace('payment')") && !page.includes("projectCardOpenWorkspace('payment')"));
  context.projectCabinetOpenWorkspace('payment');
  assert.deepEqual(calls.slice(-2), ['renderNow', 'workspace:payment'], 'a card-only window opens on the working card');
  assert.ok(page.includes('$400'));
  context.projectCabinetPickWindow('r1|w1');
  context.projectCabinetPhotoTap({ clientX: 150, clientY: 50, currentTarget: { getBoundingClientRect: () => ({ left: 100, top: 0, width: 200, height: 100 }) } }, 'o1', 'p1');
  assert.deepEqual(JSON.parse(JSON.stringify(o.photos[0].marks)), [{ id: 'm1', roomId: 'r1', windowId: 'w1', x: 25, y: 50 }]);
  assert.ok(calls.includes('save'));
  // A second tap moves the point instead of adding another one.
  context.projectCabinetPickWindow('r1|w1');
  context.projectCabinetPhotoTap({ clientX: 200, clientY: 50, currentTarget: { getBoundingClientRect: () => ({ left: 100, top: 0, width: 200, height: 100 }) } }, 'o1', 'p1');
  assert.equal(o.photos[0].marks.length, 1);
  assert.equal(o.photos[0].marks[0].x, 50);
});

test('the optional owner overview has a direct return, the same tracker and guarded owner finance', () => {
  const o = order();
  const { context } = load(o);
  context.projectTouchTrackerHtml = (_o: Row, _c: Row, u: Row, money: boolean) => ['owner','manager'].includes(u.role) ? `tracker; money=${money}` : '';
  context.projectOwnerFinanceHtml = () => 'owner-finance-fixture';
  const ownerPage = context.projectCabinetHtml(o, {}, { role:'owner' }, { canSeeMoney:true, canManage:true });
  assert.match(ownerPage, /projectCabinetToggle\(false\).*Рабочая карточка/);
  assert.match(ownerPage, /tracker; money=true/);
  assert.match(ownerPage, /owner-finance-fixture/);
  const managerPage = context.projectCabinetHtml(o, {}, { role:'manager' }, { canSeeMoney:true, canManage:true });
  assert.doesNotMatch(managerPage, /owner-finance-fixture/);
  const hiddenPage = context.projectCabinetHtml(o, {}, { role:'owner' }, { canSeeMoney:false, canManage:true });
  assert.doesNotMatch(hiddenPage, /owner-finance-fixture/);
  assert.match(hiddenPage, /tracker; money=false/);
});
