import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

// Касса услуг (Owner, 2026-10-19): services enter a project as cards —
// direction → film line / primary service → film and add-ons on one screen — and land through the same
// projectAddOfferingLine path the dropdown used, so nothing downstream changes.

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
type Row = Record<string, any>;

function load(role = 'owner') {
  const db: Row = { settings: { serviceOfferings: [] as Row[], catalog: [] as Row[] }, orders: [] as Row[] };
  const state: Row = { modal: null };
  let sequence = 0;
  const calls: string[] = [];
  const layers: Row[] = [];
  const services = [
    { id: 'smart_film', catalogCategory: 'smart', title: 'Смарт', short: 'Смарт', icon: '🪟' },
    { id: 'protective_film', catalogCategory: 'protective', title: 'Защитная', short: 'Защита', icon: '🛡' },
    { id: 'solar_film', catalogCategory: 'solar', title: 'Солнцезащитная', short: 'Солнце', icon: '☀' },
    { id: 'decorative_film', catalogCategory: 'decorative', title: 'Декоративная', short: 'Декор', icon: '🎨' },
    { id: 'privacy_film', catalogCategory: 'privacy', title: 'Приватная плёнка', short: 'Приватная', icon: '◐' },
    { id: 'general_works', catalogCategory: 'general', title: 'Общее по объекту', short: 'Общее', icon: '🧰', general: true },
  ];
  const context: any = vm.createContext({
    db,
    state,
    console,
    ORDER_PRIMARY_SERVICES: services,
    // Direction photos are covered in entity-tokens.test.ts; here the card keeps its fallback icon.
    rpDirCover: (_key: string, fallback = '') => fallback,
    rpDirPhoto: (_key: string, _size = 40, _cls = '', fallback = '') => fallback,
    rpDirPhotoSrc: () => '',
    CLOSED_PROJECT_STATUSES: ['completed'],
    measureScopeInfo: (key: string) => ({ key }),
    orderMeasureScope: (order: Row) => order.measureScope || order.serviceType,
    primaryServiceInfo: (id: string) => services.find(item => item.id === id),
    canonicalCatalogCategory: (value: string) => value,
    currentUser: () => ({ role }),
    uid: () => `id${++sequence}`,
    alert: () => undefined,
    save: () => calls.push('save'),
    render: () => calls.push('render'),
    closeModal: () => { state.modal = null; calls.push('closeModal'); },
    preservePositionForNextRender: () => undefined,
    openProjectEstimateWorkspace: (oid: string) => calls.push(`estimate:${oid}`),
    getOrder: (id: string) => db.orders.find((order: Row) => order.id === id),
    getCatalogItem: (id: string) => db.settings.catalog.find((item: Row) => item.id === id),
    catalogLabel: (film: Row) => (film ? film.model : '—'),
    catalogFilmName: (film: Row) => film?.productName || '',
    catalogFilmModel: (film: Row) => film?.modelCode || '',
    catalogFilmCategory: (film: Row) => film?.category || '',
    measureAllWindows: (order: Row) => (order.measurements?.rooms || []).flatMap((room: Row) => (room.windows || []).map((win: Row) => ({ room, win }))),
    projectQuickLines: (order: Row) => (order.extraServices || []).filter((line: Row) => line.quickProjectLine),
    orderUserCanSeeMoney: () => role === 'owner' || role === 'manager',
    orderUserCanManage: () => role === 'owner' || role === 'manager',
    toggleNewOrderOffering: (id: string, checked: boolean) => {
      calls.push(`toggle:${id}:${checked}`);
      const ids = [state._newOrderOfferingId, ...(state._newOrderExtraOfferingIds || [])].filter(Boolean).filter((v: string) => v !== id);
      if (checked) ids.push(id);
      state._newOrderOfferingId = ids[0] || ''; state._newOrderExtraOfferingIds = ids.slice(1);
    },
    setNewOrderOfferingMaterial: (id: string, film: string) => { calls.push(`material:${id}:${film}`); (state._newOrderMaterialsByService ||= {})[id] = film; },
    document: {
      body: { appendChild: (node: Row) => { layers.push(node); } },
      getElementById: (id: string) => (id === 'rp-cashier-layer' ? layers.find(node => node.id === id && !node.removed) || null : null),
      createElement: () => ({ id: '', innerHTML: '', removed: false, remove() { this.removed = true; } }),
    },
    projectEstimateMarkChanged: () => undefined,
    // The real projectCardEdit is in the loaded slice; it sets projectCardEditing while the edit runs.
    refreshProjectEstimateWorkspace: () => calls.push(vm.runInContext('projectCardEditing', context) ? 'refresh:card' : 'refresh'),
    invalidateProjectEstimate: () => undefined,
    orderServiceCardStyle: (id: string) => `--svc-color:${id};`,
    projectPlural: (count: number, one: string, few: string, many: string) => count === 1 ? one : count >= 2 && count <= 4 ? few : many,
    isGeneralDirection: (id: string) => id === 'general_works',
    filmDirections: () => services.filter(item => !item.general),
    fmtMoney: (value: number) => `$${value}`,
    jsQuote: (value: string) => value,
    academyEsc: (value: unknown) => String(value ?? ''),
  });
  // Manufacturer switch (Owner, 2026-11-13): the cashier filters its films by brand.
  vm.runInContext(html.slice(html.indexOf('const CORE_FILM_BRANDS = ['), html.indexOf('// The supplier card the house line is ordered through')), context);
  const start = html.indexOf('// ---------- УСЛУГИ ВНУТРИ НАПРАВЛЕНИЙ');
  vm.runInContext(html.slice(start, html.indexOf('function projectQuickLineCatalog(', start)), context);
  vm.runInContext(html.slice(html.indexOf('function offeringServiceType('), html.indexOf('function newOrderSelectedOfferings(')), context);
  vm.runInContext(html.slice(html.indexOf('function projectOfferingCatalogId('), html.indexOf('function projectSelectedSizedOfferings(')), context);
  vm.runInContext(html.slice(html.indexOf('function projectServicePriceRange('), html.indexOf('function projectCardAddService(')), context);
  const add = (fields: Row) => {
    const item: Row = { id: `svc_${fields.name}`, direction: 'protective', active: true, ...fields };
    db.settings.serviceOfferings.push(item);
    return item;
  };
  return { context, db, state, add, calls, layers };
}

const inch = 25.4;
const windowRow = (id: string) => ({ id, width: 48 * inch, height: 36 * inch, qty: 1, measureScope: 'protective_film', offeringId: '' });

function fixture(role = 'owner') {
  const t = load(role);
  const { db, add } = t;
  db.settings.catalog.push(
    { id: 'f_a1', productName: 'MAGNITRONIC Guard', modelCode: 'A1', model: 'Guard A1', category: 'protective', vlt: 88, archived: false },
    { id: 'f_a1b', productName: 'MAGNITRONIC Guard', modelCode: 'A1B', model: 'Guard A1B', category: 'protective', vlt: 72, archived: false },
    { id: 'f_a1x', productName: 'MAGNITRONIC Guard', modelCode: 'A1X', model: 'Guard A1X', category: 'protective', archived: true },
  );
  const silicone = add({ name: 'Силикон', unit: 'lft', pricePerSqft: 3.5 });
  const high = add({ name: 'Высотные работы', unit: 'zone', pricePerSqft: 120 });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, includes: [silicone.id], filmIds: ['f_a1', 'f_a1b', 'f_a1x'] });
  add({ name: 'Солнце SP35', direction: 'solar', unit: 'sqft', pricePerSqft: 9 });
  add({ name: 'Выключена', unit: 'piece', pricePerSqft: 1, active: false });
  const order: Row = { id: 'o', number: 'P-1', status: 'new', serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [], measurements: { rooms: [{ id: 'r', windows: [windowRow('w1'), windowRow('w2')] }] } };
  db.orders.push(order);
  return { ...t, order, a1, silicone, high };
}

test('the picker is the cashier button; it opens on the first step only for people who may price', () => {
  const { context, order, state } = fixture();
  assert.match(context.projectOfferingPickerHtml(order, 'projectCardAddService'), /openProjectDirectionPicker\('o'\)/);
  assert.match(context.projectOfferingPickerHtml(order), /openServiceCashier\('o','estimate'\)/);
  context.openServiceCashier('o', 'card');
  const c = context.serviceCashierState();
  assert.deepEqual([c.oid, c.returnTo, c.step], ['o', 'card', 'direction']);
  assert.match(state.modal, /КАССА УСЛУГ · P-1/);
  assert.match(state.modal, /serviceCashierPick\('direction','protective_film'\)/);
  assert.match(state.modal, /serviceCashierPick\('direction','solar_film'\)/);
  assert.match(state.modal, /serviceCashierPick\('direction','smart_film'\)/);
  assert.match(state.modal, /serviceCashierPick\('direction','decorative_film'\)/);
  assert.match(state.modal, /serviceCashierPick\('direction','privacy_film'\)/);
  assert.doesNotMatch(state.modal, /Добавить в проект/, 'nothing to commit before a service is chosen');

  const installer = fixture('installer');
  installer.context.openServiceCashier('o', 'card');
  assert.equal(installer.context.serviceCashierState(), null, 'field roles cannot open the cashier even by hand');
});

test('all five film directions stay visible and an empty direction explains what is missing', () => {
  const { context, state } = fixture();
  context.openServiceCashier('o', 'card');
  assert.deepEqual(
    Array.from(context.serviceCashierDirections(), ({ direction, offerings }: Row) => [direction.id, offerings.length]),
    [['smart_film', 0], ['protective_film', 1], ['solar_film', 1], ['decorative_film', 0], ['privacy_film', 0]],
  );
  context.serviceCashierPick('direction', 'privacy_film');
  assert.equal(context.serviceCashierState().step, 'offering');
  assert.match(state.modal, /В направлении пока нет активных услуг/);
  assert.match(state.modal, /Услуги и цены/);
});

test('the Services and prices home renders five cards and Privacy opens as its own empty workspace', () => {
  const { context, state } = fixture();
  const screen = context.renderServiceOfferingsSection();
  assert.equal((screen.match(/data-service-direction-card=/g) || []).length, 5);
  assert.match(screen, /data-service-direction-card="privacy"/);
  assert.match(screen, /Приватная плёнка/);
  context.openServiceDirectionDirectory('privacy');
  assert.equal(state.servicePricingDirection, 'privacy');
  assert.match(state.modal, /Услуги направления Приватная плёнка/);
  assert.match(state.modal, /Услуг пока нет/);
});

test('direction → film line → film and add-ons in one grid, with inactive and archived items left out', () => {
  const { context, state } = fixture();
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'protective_film');
  assert.equal(context.serviceCashierState().step, 'offering');
  assert.match(state.modal, /A1 8 mil/);
  assert.match(state.modal, /входит: Силикон/);
  assert.doesNotMatch(state.modal, /Высотные работы/, 'size-free work is an add-on, not a film line');
  assert.doesNotMatch(state.modal, /Выключена/);
  assert.doesNotMatch(state.modal, /Солнце SP35/, 'another direction is not on this screen');

  context.serviceCashierPick('offering', 'svc_A1 8 mil');
  assert.equal(context.serviceCashierState().step, 'addons');
  assert.match(state.modal, /Guard A1|A1</);
  assert.doesNotMatch(state.modal, /A1X/, 'archived film is not offered');
  assert.match(state.modal, /Уточнить на замере/);
  assert.match(state.modal, /Высотные работы/, 'a size-free service is beside the films as an add-on');
  assert.match(state.modal, /Добавить в проект/);

  context.serviceCashierPick('material', 'f_a1');
  assert.equal(context.serviceCashierState().step, 'addons', 'choosing a film stays on the combined screen');
  assert.equal(context.serviceCashierState().catalogId, 'f_a1');
  assert.doesNotMatch(state.modal, /serviceCashierPick\('addon','svc_Силикон'\)/, 'an included component is not offered twice');
  assert.match(state.modal, /↳ Силикон<\/span><span>в пакете/);
  assert.match(state.modal, /Добавить в проект/);

  context.serviceCashierPick('addon', 'svc_Высотные работы');
  assert.deepEqual([...context.serviceCashierState().addonIds], ['svc_Высотные работы']);
  context.serviceCashierPick('addon', 'svc_Высотные работы');
  assert.deepEqual([...context.serviceCashierState().addonIds], []);
});

test('Magnetron opens the existing Magnitronic SP range and silicone beside it, not every solar film', () => {
  const { context, db, state, add, silicone } = fixture();
  db.settings.catalog.push(
    { id: 'sp05', brand: 'Rolan PRO', series: 'Magnitronic Solar Prime', productName: 'Magnitronic Solar Prime', model: 'Magnitronic Solar Prime SP-5%', modelCode: 'SP-5%', category: 'solar', vlt: 5.7, archived: false },
    { id: 'sp15', brand: 'Rolan PRO', series: 'Magnitronic Solar Prime', productName: 'Magnitronic Solar Prime', model: 'Magnitronic Solar Prime SP-15%', modelCode: 'SP-15%', category: 'solar', vlt: 14, archived: false },
    { id: 'cer15', brand: 'Other', series: 'Ceramic', productName: 'Ceramic', model: 'Ceramic 15', modelCode: '15', category: 'solar', archived: false },
  );
  const magnetron = add({ name: 'Magnetron', direction: 'solar', unit: 'sqft', pricePerSqft: 15, filmIds: [] });
  silicone.directions = ['solar'];

  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'solar_film');
  assert.match(state.modal, /Magnetron/);
  assert.doesNotMatch(state.modal, /onclick="serviceCashierPick\('offering','svc_Силикон'\)"/, 'silicone is not presented as a film line');

  context.serviceCashierPick('offering', magnetron.id);
  assert.equal(context.serviceCashierState().step, 'addons');
  assert.match(state.modal, /SP-5%/);
  assert.match(state.modal, /SP-15%/);
  assert.doesNotMatch(state.modal, /Ceramic 15/, 'another solar family is not mixed into Magnetron');
  assert.match(state.modal, new RegExp(`serviceCashierPick\\('addon','${silicone.id}'\\)`));
  assert.match(state.modal, /rp-cashier-grid compact[\s\S]*SP-5%[\s\S]*SP-15%[\s\S]*Силикон/, 'films and silicone are in one choice grid');
});

test('a saved default material is selected but every compatible film stays visible beside the add-ons', () => {
  const { context, state, a1 } = fixture();
  a1.defaultFilmId = 'f_a1';
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'protective_film');
  context.serviceCashierPick('offering', a1.id);
  assert.equal(context.serviceCashierState().step, 'addons', 'the manager is not forced to select the same material again');
  assert.equal(context.serviceCashierState().catalogId, 'f_a1');
  assert.match(state.modal, /Guard A1/);
  assert.match(state.modal, /Guard A1B|A1B/, 'another compatible film can be selected immediately');
  assert.match(state.modal, /serviceCashierPick\('material','f_a1b'\)/);
});

test('a size-free standalone service has the same final screen; going back clears the later choices', () => {
  const { context, add } = fixture();
  const lift = add({ name: 'Аренда подъёмника', direction: 'general', unit: 'fixed', pricePerSqft: 450 });
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'general_works');
  context.serviceCashierPick('offering', lift.id);
  assert.equal(context.serviceCashierState().step, 'addons');
  context.serviceCashierPick('step', 'direction');
  const c = context.serviceCashierState();
  assert.deepEqual([c.step, c.directionId, c.offeringId], ['direction', '', '']);
  context.serviceCashierPick('offering', 'svc_A1 8 mil');
  assert.equal(c.offeringId, '', 'a service cannot be chosen before its direction');
});

test('commit puts the service, its film, its package and the add-ons into the project through projectAddOfferingLine', () => {
  const { context, order, state, calls, a1, silicone, high } = fixture();
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'protective_film');
  context.serviceCashierPick('offering', a1.id);
  context.serviceCashierPick('material', 'f_a1');
  context.serviceCashierPick('addon', high.id);
  calls.length = 0;
  context.serviceCashierCommit();

  assert.equal(state.modal, null);
  assert.equal(context.serviceCashierState(), null);
  assert.ok(calls.includes('refresh:card'), 'the card path keeps the edit on the card (projectCardEdit)');
  assert.deepEqual(order.measurements.rooms[0].windows.map((win: Row) => [win.offeringId, win.catalogId, win.filmType]), [[a1.id, 'f_a1', 'Guard A1'], [a1.id, 'f_a1', 'Guard A1']]);
  assert.equal(order.offeringCatalogIds[a1.id], 'f_a1');
  assert.deepEqual(order.extraServices.map((line: Row) => [line.offeringId, line.includedBy || null]).sort(), [[high.id, null], [silicone.id, a1.id]].sort());
  assert.deepEqual([...order.offeringIds].sort(), [a1.id, high.id, silicone.id].sort());
});

test('from the estimate workspace the cashier returns to the estimate; closing returns without changes', () => {
  const { context, order, calls, add } = fixture();
  const lift = add({ name: 'Аренда подъёмника', direction: 'general', unit: 'fixed', pricePerSqft: 450 });
  context.openServiceCashier('o', 'estimate');
  context.closeServiceCashier();
  assert.deepEqual(calls.filter(call => call.startsWith('estimate')), ['estimate:o']);
  assert.equal(order.extraServices.length, 0);
  calls.length = 0;
  context.openServiceCashier('o', 'estimate');
  context.serviceCashierPick('direction', 'general_works');
  context.serviceCashierPick('offering', lift.id);
  context.serviceCashierCommit();
  assert.equal(order.extraServices.length, 1);
  assert.ok(!calls.includes('refresh:card'), 'the estimate path does not pin the edit to the card');
  assert.deepEqual(calls.filter(call => call.startsWith('estimate')), ['estimate:o']);
});

test('a closed project and a service already measured are not offered again', () => {
  const { context, order, a1, state } = fixture();
  order.status = 'completed';
  context.openServiceCashier('o', 'card');
  assert.equal(context.serviceCashierState(), null);
  order.status = 'new';
  order.offeringIds = [a1.id];
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'protective_film');
  assert.match(state.modal, /уже в проекте/);
  context.serviceCashierPick('offering', a1.id);
  assert.equal(context.serviceCashierState().step, 'addons', 'the guard is in the UI; the data path itself stays idempotent');
});

test('in the new-project form the cashier sits on its own layer, reads the intake state and commits through toggleNewOrderOffering', () => {
  const { context, state, calls, layers, a1, high, silicone } = fixture();
  state._newOrderOfferingId = ''; state._newOrderExtraOfferingIds = []; state._newOrderMaterialsByService = {};
  context.openServiceCashier('', 'intake');
  const c = context.serviceCashierState();
  assert.deepEqual([c.returnTo, c.oid, c.step], ['intake', '', 'direction']);
  assert.equal(state.modal, null, 'the form modal is not replaced');
  assert.equal(layers.length, 1);
  assert.match(layers[0].innerHTML, /КАССА УСЛУГ · Новый проект/);

  context.serviceCashierPick('direction', 'protective_film');
  context.serviceCashierPick('offering', a1.id);
  context.serviceCashierPick('material', 'f_a1');
  context.serviceCashierPick('addon', high.id);
  assert.match(layers[0].innerHTML, /Добавить в проект/);
  calls.length = 0;
  context.serviceCashierCommit();

  assert.equal(context.serviceCashierState(), null);
  assert.equal(layers[0].removed, true, 'the layer is removed after commit');
  assert.deepEqual(calls, [`toggle:${a1.id}:true`, `material:${a1.id}:f_a1`, `toggle:${high.id}:true`]);
  assert.deepEqual([state._newOrderOfferingId, ...state._newOrderExtraOfferingIds], [a1.id, high.id]);
  assert.ok(!calls.some(call => call.startsWith(`toggle:${silicone.id}`)), 'an included component is added by the project itself, not by the intake');

  // A second visit sees what was chosen: the service is marked, its film preselected.
  context.openServiceCashier('', 'intake');
  context.serviceCashierPick('direction', 'protective_film');
  assert.match(layers[1].innerHTML, /уже в проекте/);
  context.closeServiceCashier();
  assert.equal(layers[1].removed, true);
  assert.equal(state.modal, null);
});

test('field roles cannot open the intake cashier', () => {
  const { context, layers } = fixture('installer');
  context.openServiceCashier('', 'intake');
  assert.equal(context.serviceCashierState(), null);
  assert.equal(layers.length, 0);
});

// Owner, 2026-10-22 (ТЗ кассы): works that belong to the site, not to a film —
// removal, washing, electrician, equipment, contractor — live in «Общее по
// объекту», ride along with any direction as add-ons, and can be sold alone.
test('general works are offered as add-ons under any film direction and as their own direction', () => {
  const { context, state, add } = fixture();
  const wash = add({ name: 'Мойка окон', direction: 'general', unit: 'piece', pricePerSqft: 15 });
  const lift = add({ name: 'Аренда подъёмника', direction: 'general', unit: 'fixed', pricePerSqft: 450 });
  context.openServiceCashier('o', 'card');
  assert.match(state.modal, /serviceCashierPick\('direction','general_works'\)/, 'the additional card appears once it has services');
  context.serviceCashierPick('direction', 'protective_film');
  context.serviceCashierPick('offering', 'svc_A1 8 mil');
  assert.match(state.modal, /Доп\. работа[\s\S]*Аренда подъёмника[\s\S]*Мойка окон/, 'general works are cards beside the other choices');
  assert.match(state.modal, /Высотные работы/, 'own-direction add-ons stay in the same grid');
  context.serviceCashierPick('addon', wash.id);
  assert.deepEqual([...context.serviceCashierState().addonIds], [wash.id]);

  // Sold alone: direction «Общее» → its services → add-ons are the other general works.
  context.closeServiceCashier();
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'general_works');
  assert.match(state.modal, /Мойка окон/);
  context.serviceCashierPick('offering', lift.id);
  assert.equal(context.serviceCashierState().step, 'addons', 'general work opens the same combined final screen');
  assert.match(state.modal, /Аренда подъёмника · плёнка и дополнительные работы[\s\S]*Мойка окон/);
  assert.doesNotMatch(state.modal, /rp-cashier-kind">Плёнка/, 'a size-free general service has no material choice');
});

test('a general service never takes sizes: its units exclude sq ft and lin ft', () => {
  const { context } = fixture();
  assert.deepEqual([...context.serviceOfferingUnitsFor('general').map((u: Row) => u.id)], ['piece', 'zone', 'fixed', 'custom']);
  assert.equal(context.serviceOfferingUnit({ direction: 'general', unit: 'sqft' }), 'piece', 'a saved sq-ft unit on a general service falls back to per piece');
  assert.equal(context.serviceOfferingUnit({ direction: 'solar', unit: 'sqft' }), 'sqft');
  assert.equal(context.serviceOfferingNeedsSizes({ direction: 'general', unit: 'sqft' }), false);
});

// Owner, 2026-10-22: a service is created in one direction and may be offered
// in others (silicone in protective and smart, high-access work everywhere).
test('a size-free service shared into other directions is offered under each and lands under the one it was sold in', () => {
  const { context, state, add, order } = fixture();
  const silicone = add({ name: 'Силикон по кромке', direction: 'protective', unit: 'lft', pricePerSqft: 3.5, directions: ['solar', 'smart'] });
  assert.deepEqual([...context.serviceOfferingDirections(silicone)], ['protective', 'solar', 'smart']);
  assert.ok(context.serviceOfferingsFor('solar').some((item: Row) => item.id === silicone.id), 'offered under solar');
  assert.ok(!context.serviceOfferingsFor('solar', { homeOnly: true }).some((item: Row) => item.id === silicone.id), 'but edited only at home');

  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'solar_film');
  assert.doesNotMatch(state.modal, /Силикон по кромке/, 'the shared service is not confused with a film line');
  context.serviceCashierPick('offering', 'svc_Солнце SP35');
  assert.match(state.modal, /Доп\. работа[\s\S]*Силикон по кромке/, 'it is an add-on beside the solar film choices');
  context.serviceCashierPick('addon', silicone.id);
  context.serviceCashierCommit();
  const line = order.extraServices.find((item: Row) => item.offeringId === silicone.id);
  assert.equal(line.serviceType, 'solar_film', 'the line belongs to the direction it was sold in, not to its home');
  assert.ok(order.serviceTypes.includes('solar_film'), 'the project gains the sold direction');
});

test('a per-sq-ft service cannot be shared and sharing is dropped when a service becomes per sq ft', () => {
  const { context, add } = fixture();
  const film = add({ name: 'Плёнка X', direction: 'solar', unit: 'sqft', pricePerSqft: 9, directions: ['smart'] });
  assert.deepEqual([...context.serviceOfferingDirections(film)], ['solar'], 'directions on a per-sq-ft service are ignored');
  assert.match(context.serviceOfferingDirectionsEditorHtml(film), /живёт в своём направлении/);
  const sil = add({ name: 'Герметик', direction: 'protective', unit: 'lft', pricePerSqft: 3, directions: ['smart'] });
  const editor = context.serviceOfferingDirectionsEditorHtml(sil);
  assert.match(editor, /type="checkbox" checked onchange="toggleServiceOfferingDirection\('svc_Герметик','smart'/);
  assert.doesNotMatch(editor, /toggleServiceOfferingDirection\('svc_Герметик','protective'/, 'the home direction is not a checkbox');
  context.updateServiceOffering(sil.id, 'unit', 'sqft');
  assert.deepEqual([...(sil.directions || [])], []);
});

test('the film step opens on Rolan PRO and the manufacturer switch brings that manufacturer\'s list (Owner, 2026-11-13)', () => {
  const { context, db, state, add } = fixture();
  db.settings.catalog.push(
    { id: 'p_rp1', brand: 'Rolan PRO', filmCategory: 'Зеркальная · Sputter', productName: 'Elegance', modelCode: '20%', model: 'Elegance 20%', category: 'privacy', archived: false },
    { id: 'p_rp2', brand: 'Rolan PRO', filmCategory: 'Непрозрачная', productName: 'Blackout', modelCode: '', model: 'Blackout', category: 'privacy', archived: false },
    { id: 'p_j1', brand: 'Johnson Window Films', filmCategory: 'Specialty', productName: 'Black', modelCode: 'BLKOUT', model: 'Black BLKOUT', category: 'privacy', archived: false },
    { id: 'p_ll', brand: 'LLumar', productName: 'Mirror', modelCode: 'R15', model: 'Mirror R15', category: 'privacy', archived: true },
  );
  const mirror = add({ name: 'Приватность', direction: 'privacy', unit: 'sqft', pricePerSqft: 11 });
  context.openServiceCashier('o', 'card');
  context.serviceCashierPick('direction', 'privacy_film');
  context.serviceCashierPick('offering', mirror.id);
  assert.match(state.modal, /Производитель/);
  assert.match(state.modal, /data-film-brand="rolanpro" aria-pressed="true"/);
  assert.match(state.modal, /Elegance 20%/, 'a bare shade is shown with its product name');
  assert.match(state.modal, /serviceCashierPick\('material','p_rp2'\)/);
  assert.match(state.modal, /data-cashier-film-category[^>]*>Зеркальная · Sputter<[\s\S]*data-cashier-film-category[^>]*>Непрозрачная</);
  assert.doesNotMatch(state.modal, /serviceCashierPick\('material','p_j1'\)/);
  assert.doesNotMatch(state.modal, /p_ll/, 'an archived manufacturer is not offered at all');

  context.serviceCashierPickBrand('johnson');
  assert.match(state.modal, /data-film-brand="johnson" aria-pressed="true"/);
  assert.match(state.modal, /serviceCashierPick\('material','p_j1'\)/);
  assert.doesNotMatch(state.modal, /serviceCashierPick\('material','p_rp1'\)/);

  context.serviceCashierPick('material', 'p_j1');
  context.serviceCashierPickBrand('');
  assert.match(state.modal, /data-film-brand="johnson" aria-pressed="true"/, 'with no explicit choice the list follows the chosen film');
  context.serviceCashierPickBrand('__all');
  assert.match(state.modal, /serviceCashierPick\('material','p_rp1'\)[\s\S]*serviceCashierPick\('material','p_j1'\)/);
});
