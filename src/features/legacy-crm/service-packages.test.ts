import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { itemIncludedLabel } from '../../components/proposal-item-display';
import { prepareServiceSolutions } from './service-solutions';

const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
type Row = Record<string, any>;

function load(role = 'owner') {
  const db: Row = { settings: { serviceOfferings: [] as Row[], catalog: [] }, orders: [] as Row[] };
  let sequence = 0;
  const services = [
    { id: 'protective_film', catalogCategory: 'protective', title: 'Защитная' },
    { id: 'solar_film', catalogCategory: 'solar', title: 'Солнцезащитная' },
  ];
  const context: any = vm.createContext({
    db,
    console,
    ORDER_PRIMARY_SERVICES: services,
    primaryServiceInfo: (id: string) => services.find(item => item.id === id),
    canonicalCatalogCategory: (value: string) => value,
    currentUser: () => ({ role }),
    uid: () => `id${++sequence}`,
    alert: () => undefined,
    save: () => undefined,
    render: () => undefined,
    getOrder: (id: string) => db.orders.find((order: Row) => order.id === id),
    measureAllWindows: (order: Row) => (order.measurements?.rooms || []).flatMap((room: Row) => (room.windows || []).map((win: Row) => ({ room, win }))),
    projectQuickLines: (order: Row) => (order.extraServices || []).filter((line: Row) => line.quickProjectLine),
    orderUserCanSeeMoney: () => true,
    projectEstimateMarkChanged: () => undefined,
    projectQuickDateValue: (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || '')) ? value : '',
    refreshProjectEstimateWorkspace: () => undefined,
    invalidateProjectEstimate: () => undefined,
    fmtMoney: (value: number) => `$${value}`,
    academyEsc: (value: unknown) => String(value ?? ''),
  });
  const start = html.indexOf('// ---------- УСЛУГИ ВНУТРИ НАПРАВЛЕНИЙ');
  vm.runInContext(html.slice(start, html.indexOf('function projectQuickLineCatalog(', start)), context);
  vm.runInContext(html.slice(html.indexOf('function offeringServiceType('), html.indexOf('function newOrderSelectedOfferings(')), context);
  const add = (fields: Row) => {
    const item: Row = { id: `svc_${fields.name}`, direction: 'protective', active: true, ...fields };
    db.settings.serviceOfferings.push(item);
    return item;
  };
  return { context, db, add };
}

const inch = 25.4;
const windowRow = (id: string, offeringId = '') => ({ id, width: 48 * inch, height: 36 * inch, qty: 2, measureScope: 'protective_film', offeringId });

test('linear-foot quantity is the perimeter of every pane times the window quantity', () => {
  const { context } = load();
  assert.equal(context.windowPerimeterLinearFt(windowRow('w')), 28);
  assert.equal(context.windowPerimeterLinearFt({ actualPanels: [{ width: 12 * inch, height: 24 * inch }, { width: 36 * inch, height: 24 * inch }], qty: 2 }), 32);
  assert.equal(context.windowPerimeterLinearFt({ width: 1000, height: 1000, actualWidth: 304.8, actualHeight: 304.8, qty: 1 }), 4);
  assert.equal(context.serviceOfferingUnitShort({ unit: 'lft' }), 'lin ft');
  assert.equal(context.serviceOfferingNeedsSizes({ unit: 'lft' }), false);
});

test('a package adds its included service as a separate free operational line and removes it with the parent', () => {
  const { context, db, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft', pricePerSqft: 3.5, installerRatePerSqft: 1, materialCostPerUnit: 0.4 });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, includes: [silicone.id] });
  const order: Row = { id: 'o', serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [], measurements: { rooms: [{ id: 'r', windows: [windowRow('w1'), windowRow('w2')] }] } };
  db.orders.push(order);

  context.projectAddOfferingLine('o', a1.id);
  assert.deepEqual(order.measurements.rooms[0].windows.map((win: Row) => win.offeringId), [a1.id, a1.id]);
  assert.equal(order.extraServices.length, 1);
  const line = order.extraServices[0];
  assert.deepEqual([line.offeringId, line.includedBy, line.unit, line.qty, line.unitPrice, line.price], [silicone.id, a1.id, 'lft', 56, 0, 0]);
  assert.equal(context.serviceOfferingInstallerRate(line), 1);

  order.measurements.rooms[0].windows.pop();
  assert.equal(context.syncProjectIncludedServices(order), true);
  assert.equal(line.qty, 28);
  line.qtyManual = true;
  line.qty = 30;
  context.syncProjectIncludedServices(order);
  assert.equal(line.qty, 30);

  order.serviceSchedules = [{ id: `line:${line.id}`, installationAt: '2026-10-08T10:00:00.000Z', installerIds: ['u1'] }];
  order.measurements.rooms[0].windows[0].offeringId = '';
  context.syncProjectIncludedServices(order);
  assert.equal(order.extraServices.length, 0);
  assert.deepEqual(order.serviceSchedules, []);
  assert.doesNotMatch(JSON.stringify(order.offeringIds), new RegExp(silicone.id));
});

test('a historical quick service materializes its packaged work with the same actual date and crew', () => {
  const { context, db, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft', pricePerSqft: 3.5, installerRatePerSqft: 1, materialCostPerUnit: 0.4 });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, includes: [silicone.id] });
  const parent: Row = { id: 'quick-a1', quickProjectLine: true, serviceType: 'protective_film', offeringId: a1.id, qty: 200, unit: 'sqft', startDate: '2026-01-10', endDate: '2026-01-12', installerIds: ['i1'] };
  const order: Row = { id: 'o', serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [parent], measurements: { rooms: [] } };
  db.orders.push(order);

  assert.equal(context.syncProjectIncludedServices(order), true);
  const component = order.extraServices.find((line: Row) => line.includedBy === a1.id);
  assert.deepEqual(
    JSON.parse(JSON.stringify([component.offeringId, component.qty, component.price, component.quickIncludedByLineId, component.startDate, component.endDate, component.installerIds])),
    [silicone.id, 0, 0, parent.id, '2026-01-10', '2026-01-12', ['i1']],
  );
  component.qty = 45;
  component.qtyManual = true;
  parent.qty = 240;
  parent.endDate = '2026-01-15';
  parent.installerIds = ['i2'];
  context.syncProjectIncludedServices(order);
  assert.deepEqual(JSON.parse(JSON.stringify([component.qty, component.endDate, component.installerIds])), [45, '2026-01-15', ['i2']]);
});

test('repeated historical package services keep separate components, dates and crews', () => {
  const { context, db, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft', pricePerSqft: 3.5, installerRatePerSqft: 1, materialCostPerUnit: 0.4 });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, includes: [silicone.id] });
  const first: Row = { id: 'quick-a1-first', quickProjectLine: true, serviceType: 'protective_film', offeringId: a1.id, qty: 120, unit: 'sqft', startDate: '2026-01-10', endDate: '2026-01-12', installerIds: ['i1'] };
  const second: Row = { id: 'quick-a1-second', quickProjectLine: true, serviceType: 'protective_film', offeringId: a1.id, qty: 80, unit: 'sqft', startDate: '2026-02-05', endDate: '2026-02-06', installerIds: ['i2'] };
  const order: Row = { id: 'o', quickEntry: true, serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [first, second], measurements: { rooms: [] } };
  db.orders.push(order);

  assert.equal(context.syncProjectIncludedServices(order), true);
  const components = order.extraServices.filter((line: Row) => line.includedBy === a1.id).sort((a: Row, b: Row) => a.quickIncludedByLineId.localeCompare(b.quickIncludedByLineId));
  assert.deepEqual(
    JSON.parse(JSON.stringify(components.map((line: Row) => [line.quickIncludedByLineId, line.qty, line.endDate, line.installerIds]))),
    [[first.id, 0, '2026-01-12', ['i1']], [second.id, 0, '2026-02-06', ['i2']]],
  );

  components[0].qty = 35;
  components[0].qtyManual = true;
  components[1].qty = 22;
  components[1].qtyManual = true;
  second.endDate = '2026-02-08';
  second.installerIds = ['i3'];
  context.syncProjectIncludedServices(order);
  assert.deepEqual(JSON.parse(JSON.stringify([components[0].qty, components[1].qty, components[1].endDate, components[1].installerIds])), [35, 22, '2026-02-08', ['i3']]);

  order.extraServices = order.extraServices.filter((line: Row) => line.id !== first.id);
  context.syncProjectIncludedServices(order);
  const remaining = order.extraServices.filter((line: Row) => line.includedBy === a1.id);
  assert.deepEqual(JSON.parse(JSON.stringify(remaining.map((line: Row) => line.quickIncludedByLineId))), [second.id]);
});

test('changing a historical parent service removes the previous package component', () => {
  const { context, db, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft' });
  const controller = add({ name: 'Контроллер', unit: 'piece' });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft', includes: [silicone.id] });
  const a2 = add({ name: 'A2 14 mil', unit: 'sqft', includes: [controller.id] });
  const parent: Row = { id: 'quick-parent', quickProjectLine: true, serviceType: 'protective_film', offeringId: a1.id, qty: 100, unit: 'sqft', startDate: '2026-01-10', installerIds: ['i1'] };
  const order: Row = { id: 'o', quickEntry: true, serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [parent], measurements: { rooms: [] } };
  db.orders.push(order);

  context.syncProjectIncludedServices(order);
  assert.deepEqual(order.extraServices.filter((line: Row) => line.includedBy).map((line: Row) => line.offeringId), [silicone.id]);

  parent.offeringId = a2.id;
  context.syncProjectIncludedServices(order);
  const components = order.extraServices.filter((line: Row) => line.includedBy);
  assert.deepEqual(JSON.parse(JSON.stringify(components.map((line: Row) => [line.offeringId, line.includedBy, line.quickIncludedByLineId]))), [[controller.id, a2.id, parent.id]]);
});

test('linear-foot work sold alone follows all windows and an included line cannot be deleted in the UI', () => {
  const { context, db, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft', pricePerSqft: 3.5 });
  const order: Row = { id: 'o', serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [], measurements: { rooms: [{ id: 'r', windows: [windowRow('w1')] }] } };
  db.orders.push(order);
  context.projectAddOfferingLine('o', silicone.id);
  assert.deepEqual([order.extraServices[0].qty, order.extraServices[0].price, order.extraServices[0].includedBy], [28, 98, undefined]);
  const remover = html.slice(html.indexOf('function projectEstimateDeleteService('), html.indexOf('function projectEstimateServiceQtyFromWindows('));
  assert.match(remover, /some\(s => s\.id === sid && s\.includedBy\)\) return/);
});

test('removing a component from the directory does not rewrite an existing project package', () => {
  const { context, db, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft', pricePerSqft: 3.5 });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, includes: [silicone.id] });
  const order: Row = { id: 'o', serviceType: 'protective_film', serviceTypes: ['protective_film'], extraServices: [], measurements: { rooms: [{ id: 'r', windows: [windowRow('w1', a1.id)] }] } };
  db.orders.push(order);
  context.syncProjectIncludedServices(order);
  a1.includes = [];
  context.syncProjectIncludedServices(order);
  assert.equal(order.extraServices.length, 1);
});

test('package editing is one level, size-free and does not trigger a full CRM render', () => {
  const { context, add } = load();
  const silicone = add({ name: 'Силикон', unit: 'lft' });
  const a1 = add({ name: 'A1 8 mil', unit: 'sqft' });
  const film = add({ name: 'Anti-graffiti', unit: 'sqft' });
  context.toggleServiceOfferingInclude(a1.id, silicone.id, true);
  assert.deepEqual([...a1.includes], [silicone.id]);
  context.toggleServiceOfferingInclude(a1.id, film.id, true);
  assert.deepEqual([...a1.includes], [silicone.id]);
  const handler = html.slice(html.indexOf('function toggleServiceOfferingInclude('), html.indexOf('function serviceOfferingIncludesEditorHtml('));
  assert.doesNotMatch(handler, /\brender\(\)/);
  assert.match(handler, /refreshServiceOfferingIncludesSummary/);
});

const directory = [
  { id: 'silicone', direction: 'protective', name: 'Силикон', unit: 'lft', pricePerSqft: 3.5, minPricePerUnit: 2 },
  { id: 'a1', direction: 'protective', name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, includes: ['silicone'] },
  { id: 'plain', direction: 'protective', name: '8 mil', unit: 'sqft', pricePerSqft: 12 },
];
const base = (): Row => ({
  settings: { serviceOfferings: structuredClone(directory), catalog: [] },
  users: [],
  orders: [{ id: 'o', serviceType: 'protective_film', extraServices: [], measurements: { rooms: [{ windows: [{ id: 'w', offeringId: 'a1', measureScope: 'protective_film' }] }] } }],
});
const includedLine = (fields: Row = {}): Row => ({ id: 'l', type: 'offering', offeringId: 'silicone', serviceType: 'protective_film', unit: 'lft', qty: 56, unitPrice: 0, price: 0, includedBy: 'a1', ...fields });

test('server accepts lft and enforces one-level size-free package definitions', () => {
  assert.equal(prepareServiceSolutions(base(), base(), true), null);
  const sized = base();
  sized.settings.serviceOfferings.find((item: Row) => item.id === 'a1').includes = ['plain'];
  assert.equal(prepareServiceSolutions(base(), sized, true), 'В состав услуги входят только услуги без размеров.');
  const nested = base();
  nested.settings.serviceOfferings.push({ id: 'kit', direction: 'protective', name: 'Kit', unit: 'fixed', includes: ['silicone'] });
  nested.settings.serviceOfferings.find((item: Row) => item.id === 'a1').includes = ['kit'];
  assert.equal(prepareServiceSolutions(base(), nested, true), 'Пакет внутри пакета не поддерживается.');
});

test('server keeps included work free only while its valid parent remains', () => {
  const next = base();
  next.orders[0].extraServices = [includedLine()];
  next.orders[0].offeringUnits = { silicone: 'lft' };
  assert.equal(prepareServiceSolutions(base(), next, false), null);
  assert.deepEqual([next.orders[0].extraServices[0].unitPrice, next.orders[0].extraServices[0].price], [0, 0]);

  const ordinary = base();
  delete ordinary.settings.serviceOfferings.find((item: Row) => item.id === 'silicone').minPricePerUnit;
  ordinary.orders[0].measurements.rooms[0].windows[0].offeringId = 'plain';
  ordinary.orders[0].extraServices = [includedLine()];
  const current = structuredClone(ordinary);
  assert.equal(prepareServiceSolutions(current, ordinary, false), null);
  assert.equal(ordinary.orders[0].extraServices[0].includedBy, undefined);
  assert.deepEqual([ordinary.orders[0].extraServices[0].unitPrice, ordinary.orders[0].extraServices[0].price], [3.5, 196]);
});

test('server requires package components when a historical quick project is closed', () => {
  const current = base();
  Object.assign(current.orders[0], { status: 'new', quickEntry: true, quickEntryDraft: true, quickProjectImportedCompleted: false, measurements: { rooms: [] } });
  const parent = { id: 'quick-a1', quickProjectLine: true, offeringId: 'a1', serviceType: 'protective_film', unit: 'sqft', qty: 200 };
  current.orders[0].extraServices = [parent];
  const missing = structuredClone(current);
  Object.assign(missing.orders[0], { status: 'completed', quickEntryDraft: false, quickProjectImportedCompleted: true });
  assert.equal(prepareServiceSolutions(current, missing, true), 'Пакетная услуга исторического проекта должна содержать все включённые работы.');

  const complete = structuredClone(missing);
  complete.orders[0].extraServices.push(includedLine({ quickIncludedByLineId: parent.id, startDate: '2026-01-10', endDate: '2026-01-12', installerIds: ['i1'] }));
  complete.users.push({ id: 'i1', role: 'installer' });
  complete.orders[0].serviceSchedules = [
    { id: `line:${parent.id}`, installationAt: '2026-01-10T12:00:00.000Z', installerIds: ['i1'] },
    { id: 'line:l', installationAt: '2026-01-10T12:00:00.000Z', installerIds: ['i1'] },
  ];
  assert.equal(prepareServiceSolutions(current, complete, true), null);

  const zeroQuantity = structuredClone(complete);
  zeroQuantity.orders[0].extraServices.find((line: Row) => line.includedBy).qty = 0;
  assert.equal(prepareServiceSolutions(current, zeroQuantity, true), 'Укажите фактическое количество каждой включённой работы исторического проекта.');
});

test('server requires one package component for every repeated historical parent row', () => {
  const current = base();
  Object.assign(current.orders[0], { status: 'new', quickEntry: true, quickEntryDraft: true, quickProjectImportedCompleted: false, measurements: { rooms: [] } });
  const first = { id: 'quick-a1-first', quickProjectLine: true, offeringId: 'a1', serviceType: 'protective_film', unit: 'sqft', qty: 120 };
  const second = { id: 'quick-a1-second', quickProjectLine: true, offeringId: 'a1', serviceType: 'protective_film', unit: 'sqft', qty: 80 };
  current.orders[0].extraServices = [first, second];
  const closing = structuredClone(current);
  Object.assign(closing.orders[0], { status: 'completed', quickEntryDraft: false, quickProjectImportedCompleted: true });
  closing.orders[0].extraServices.push(includedLine({ id: 'silicone-first', quickIncludedByLineId: first.id }));
  assert.equal(prepareServiceSolutions(current, closing, true), 'Пакетная услуга исторического проекта должна содержать все включённые работы.');
});

test('server restores an included line deleted or repointed without removing its parent', () => {
  const saved = base();
  saved.orders[0].extraServices = [includedLine()];
  saved.orders[0].offeringUnits = { silicone: 'lft' };

  const deleted = structuredClone(saved);
  deleted.orders[0].extraServices = [];
  assert.equal(prepareServiceSolutions(saved, deleted, false), null);
  assert.deepEqual([deleted.orders[0].extraServices[0].id, deleted.orders[0].extraServices[0].includedBy, deleted.orders[0].extraServices[0].price], ['l', 'a1', 0]);

  const repointed = structuredClone(saved);
  repointed.orders[0].extraServices[0].offeringId = 'plain';
  delete repointed.orders[0].extraServices[0].includedBy;
  assert.equal(prepareServiceSolutions(saved, repointed, false), null);
  assert.deepEqual([repointed.orders[0].extraServices[0].offeringId, repointed.orders[0].extraServices[0].includedBy], ['silicone', 'a1']);

  const parentRemoved = structuredClone(saved);
  parentRemoved.orders[0].measurements.rooms[0].windows[0].offeringId = 'plain';
  parentRemoved.orders[0].extraServices = [];
  assert.equal(prepareServiceSolutions(saved, parentRemoved, false), null);
  assert.deepEqual(parentRemoved.orders[0].extraServices, []);
});

test('server does not restore the component of one removed repeated historical parent', () => {
  const saved = base();
  Object.assign(saved.orders[0], { managerId: 'manager-a', status: 'new', quickEntry: true, quickEntryDraft: true, quickProjectImportedCompleted: false, measurements: { rooms: [] } });
  const first = { id: 'quick-a1-first', quickProjectLine: true, offeringId: 'a1', serviceType: 'protective_film', unit: 'sqft', qty: 120 };
  const second = { id: 'quick-a1-second', quickProjectLine: true, offeringId: 'a1', serviceType: 'protective_film', unit: 'sqft', qty: 80 };
  const firstChild = includedLine({ id: 'silicone-first', quickIncludedByLineId: first.id });
  const secondChild = includedLine({ id: 'silicone-second', quickIncludedByLineId: second.id });
  saved.orders[0].extraServices = [first, second, firstChild, secondChild];
  const next = structuredClone(saved);
  next.orders[0].extraServices = next.orders[0].extraServices.filter((line: Row) => ![first.id, firstChild.id].includes(line.id));

  assert.equal(prepareServiceSolutions(saved, next, false, ['manager-a']), null);
  assert.deepEqual(next.orders[0].extraServices.map((line: Row) => line.id).sort(), [second.id, secondChild.id].sort());
});

test('readiness exempts included lines and proposals show them without billing twice', () => {
  const readiness = html.slice(html.indexOf('function projectEstimateReadiness(o) {'), html.indexOf('function projectQuickLines(o) {'));
  assert.match(readiness, /!line\.includedBy && !\(Number\(line\.unitPrice\) > 0\)/);
  const proposalItems = html.slice(html.indexOf('function projectProposalItemsFromEstimate('), html.indexOf('function premiumCanonicalSnapshot('));
  assert.match(proposalItems, /const included = line\.kind === 'included'/);
  assert.match(proposalItems, /line_price: included \? 0 : premiumNum\(line\.price\)/);
  assert.match(html, /const billableItems = items\.filter\(item => premiumNum\(item\.line_price\) > 0\)/);
});

test('server: a service without linked films accepts any film of its direction; linked films restrict (Owner, 2026-10-24)', () => {
  const withFilm = (catalogId: string, filmIds?: string[]) => {
    const next = base();
    next.settings.catalog = [
      { id: 'p1', category: 'protective', model: 'A 8 mil' },
      { id: 'p2', category: 'protective', model: 'B 8 mil' },
      { id: 's1', category: 'solar', model: 'Select 15' },
    ];
    const offering = next.settings.serviceOfferings.find((item: Row) => item.id === 'a1');
    if (filmIds) offering.filmIds = filmIds; else delete offering.filmIds;
    next.orders[0].measurements.rooms[0].windows[0].catalogId = catalogId;
    const current = base();
    current.settings.catalog = next.settings.catalog;
    if (filmIds) current.settings.serviceOfferings.find((item: Row) => item.id === 'a1').filmIds = filmIds;
    else delete current.settings.serviceOfferings.find((item: Row) => item.id === 'a1').filmIds;
    return prepareServiceSolutions(current, next, true);
  };
  assert.equal(withFilm('p1'), null, 'no links: a protective film is fine');
  assert.equal(withFilm('p2', []), null, 'empty links behave the same');
  assert.match(String(withFilm('s1')), /Плёнка не подходит выбранной услуге/, 'another direction is refused');
  assert.equal(withFilm('p1', ['p1']), null);
  assert.match(String(withFilm('p2', ['p1'])), /Плёнка не подходит выбранной услуге/, 'linked films restrict');
});

// UI stage 1 (b2, 2026-12-06): add-ons stay separate KP lines from «Состав» to the client page and
// print; an add-on inside a package reads «Included», a plain $0 line stays a price.
test('a package add-on reads «Included» on the client KP; an ordinary zero is still $0', () => {
  assert.equal(itemIncludedLabel({ line_price: 0, dynamic_fields: { included_by: 'smart_pkg' } }, 'en'), 'Included');
  assert.equal(itemIncludedLabel({ line_price: 0, dynamic_fields: { included_by: 'smart_pkg' } }, 'ru'), 'В пакете');
  assert.equal(itemIncludedLabel({ line_price: 0, dynamic_fields: {} }, 'en'), null, 'a zero without a package is not «included»');
  assert.equal(itemIncludedLabel({ line_price: 25, dynamic_fields: { included_by: 'smart_pkg' } }, 'en'), null, 'a priced add-on shows its price');
  const builder = html.slice(html.indexOf('function projectProposalItemsFromEstimate('), html.indexOf('function premiumCanonicalSnapshot('));
  assert.match(builder, /line_price: included \? 0 : premiumNum\(line\.price\)/, 'the package add-on keeps $0 and its own line');
  assert.match(builder, /included_by: line\.includedBy \|\| null/);
  const view = readFileSync('src/components/client-proposal-view.tsx', 'utf8');
  assert.match(view, /return itemIncludedLabel\(item, language\) \?\? formatCurrency\(item\.line_price\);/);
  // The wizard «Состав» keeps add-ons as rows of their direction, the package one as «в пакете».
  const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
  assert.match(stages, /if \(line\.kind === 'included'\) return '<span>в пакете<\/span>';/);
});
