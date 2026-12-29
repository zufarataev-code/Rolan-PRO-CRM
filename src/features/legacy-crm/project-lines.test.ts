import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { prepareServiceSolutions } from './service-solutions';

// Owner, 2026-10-08: the project is a container — one list of its lines
// (windows of a service, quantity services, included services, other work),
// each with its quantity, customer price, material, installer pay, specialist
// and date. The list reads the stored work; its prices add up to the revenue.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
type Row = Record<string, any>;
// Values built inside the vm context come from another realm: compare them as plain data.
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

function load() {
  const services = [
    { id: 'protective_film', catalogCategory: 'protective', title: 'Защитная' },
    { id: 'solar_film', catalogCategory: 'solar', title: 'Солнцезащитная' },
    { id: 'smart_film', catalogCategory: 'smart', title: 'Смарт' },
  ];
  const db: Row = {
    settings: {
      complexityCoefs: { standard: 1 },
      installerRates: { workTypes: { washing: 4 } },
      catalog: [{ id: 'f8', category: 'protective', brand: 'R', model: '8 mil', costPerSqft: 2, wastePct: 10, retailPerSqft: 12 }],
      serviceOfferings: [
        { id: 'a1', direction: 'protective', name: 'A1 8 mil', unit: 'sqft', pricePerSqft: 14, installerRatePerSqft: 3, includes: ['silicone'] },
        { id: 'solar-quick', direction: 'solar', name: 'Solar Prime', unit: 'sqft', pricePerSqft: 12, installerRatePerSqft: 2.5 },
        { id: 'smart-detailed', direction: 'smart', name: 'Smart 65', unit: 'sqft', pricePerSqft: 50, installerRatePerSqft: 5 },
        { id: 'silicone', direction: 'protective', name: 'Силикон', unit: 'lft', pricePerSqft: 3.5, installerRatePerSqft: 1, materialCostPerUnit: 0.4 },
        { id: 'zone', direction: 'smart', name: 'Подключение зоны', unit: 'zone', pricePerSqft: 100, installerRatePerSqft: 50, materialCostPerUnit: 12 },
      ],
    },
    orders: [] as Row[],
  };
  const users: Row = { i1: { id: 'i1', name: 'Тимур' }, i2: { id: 'i2', name: 'Рустам' } };
  const context: any = vm.createContext({
    db, console, Math, Number, Set, Map, String, Array, Object,
    ORDER_PRIMARY_SERVICES: services,
    primaryServiceInfo: (id: string) => services.find(item => item.id === id),
    canonicalCatalogCategory: (value: string) => value,
    canonicalServiceCodeForOrderService: () => '',
    currentUser: () => ({ role: 'owner' }),
    getUser: (id: string) => users[id],
    getCatalogItem: (id: string) => db.settings.catalog.find((item: Row) => item.id === id),
    catalogLabel: (item: Row) => [item?.brand, item?.model].filter(Boolean).join(' '),
    windowCatalog: (win: Row) => db.settings.catalog.find((item: Row) => item.id === win.catalogId),
    windowActualAreaSqft: (win: Row) => Number(win.sqft) || 0,
    warehouseCatalogCostPerSqft: () => 2,
    quickFilmAllowanceFactor: () => 1.25,
    quickLineFilmFactor: () => 1.25,
    filmRate: () => 2.5,
    filmCategory: () => 'other',
    installerServiceRateByCategory: (category: string) => ({ protective: 3, smart: 5 } as Row)[category] || 2.5,
    measureAllWindows: (o: Row) => (o.measurements?.rooms || []).flatMap((room: Row) => (room.windows || []).map((win: Row) => ({ room, win }))),
    projectQuickLines: (o: Row) => (o.extraServices || []).filter((line: Row) => line.quickProjectLine),
    fmtMoney: (value: number) => `$${Number(value).toFixed(2)}`,
    fmtMoneyCents: (value: number) => `$${Number(value).toFixed(2)}`,
    fmtDateTime: (value: string) => String(value).slice(0, 10),
    academyEsc: (value: unknown) => String(value ?? ''),
    alert: () => undefined, save: () => undefined, render: () => undefined, uid: () => 'id',
  });
  const quickModeStart = html.indexOf('function projectQuickLineIsActive(');
  vm.runInContext(html.slice(quickModeStart, html.indexOf('/** Editable top-level services', quickModeStart)), context);
  const start = html.indexOf('// ---------- УСЛУГИ ВНУТРИ НАПРАВЛЕНИЙ');
  vm.runInContext(html.slice(start, html.indexOf('function projectQuickLineCatalog(', start)), context);
  vm.runInContext(html.slice(html.indexOf('function windowRetailPrice('), html.indexOf('function orderInstallerPayout(o)')), context);
  return { c: context, db };
}

const protectiveWindow = (id: string, sqft: number) => ({ id, sqft, offeringId: 'a1', offeringName: 'A1 8 mil', pricePerSqft: 14, catalogId: 'f8', measureScope: 'protective_film' });

function project(): Row {
  return {
    id: 'o',
    serviceType: 'protective_film',
    measurements: { rooms: [{ id: 'r', windows: [protectiveWindow('w1', 10), protectiveWindow('w2', 20), { id: 'w3', sqft: 5, pricePerSqft: 8, measureScope: 'solar_film' }] }] },
    extraServices: [
      { id: 's', type: 'offering', offeringId: 'silicone', includedBy: 'a1', unit: 'lft', qty: 56, unitPrice: 0, price: 0, serviceType: 'protective_film', offeringName: 'Силикон' },
      { id: 'z', type: 'offering', offeringId: 'zone', unit: 'zone', qty: 3, unitPrice: 100, price: 300, serviceType: 'smart_film', offeringName: 'Подключение зоны' },
      { id: 'wash', type: 'washing', label: 'Мойка стёкол', qty: 2, price: 80 },
      // A quick line is only an estimate before measurement: with windows it is not part of the project.
      { id: 'q', quickProjectLine: true, unit: 'sqft', qty: 10, unitPrice: 10, price: 100, serviceType: 'solar_film' },
    ],
    serviceSchedules: [
      { id: 'offering:a1', installationAt: '2026-10-10T16:00:00Z', installerIds: ['i1'] },
      { id: 'line:s', installationAt: '2026-10-12T16:00:00Z', installerIds: ['i2'] },
    ],
  };
}

test('a project is one list of lines: windows of a service together, every other row on its own', () => {
  const { c } = load();
  const lines = c.projectLines(project());
  assert.deepEqual(plain(lines.map((line: Row) => [line.key, line.kind])), [
    ['offering:a1', 'windows'],
    ['direction:solar_film', 'windows'],
    ['line:s', 'included'],
    ['line:z', 'quantity'],
    ['line:wash', 'work'],
  ]);
  const [a1, solar, silicone, zone, wash] = lines;
  assert.deepEqual(plain([a1.qty, a1.price, a1.materialCost, a1.installerPay, a1.unitShort, a1.windows.length]), [30, 420, 66, 90, 'sq ft', 2]);
  assert.deepEqual(plain([solar.qty, solar.price, solar.installerPay]), [5, 40, 12.5]);
  assert.deepEqual(plain([silicone.qty, silicone.price, Math.round(silicone.materialCost * 100) / 100, silicone.installerPay, silicone.unitShort, silicone.includedBy]), [56, 0, 22.4, 56, 'lin ft', 'a1']);
  assert.deepEqual(plain([zone.qty, zone.price, zone.materialCost, zone.installerPay, zone.unitShort]), [3, 300, 36, 150, 'зона']);
  assert.deepEqual(plain([wash.qty, wash.price, wash.installerPay]), [2, 80, 8]);
  // Each line has its own specialist and date; a line nobody scheduled stays unassigned.
  assert.deepEqual(plain([a1.installerIds, a1.installationAt]), [['i1'], '2026-10-10T16:00:00Z']);
  assert.deepEqual(plain([silicone.installerIds, silicone.installationAt]), [['i2'], '2026-10-12T16:00:00Z']);
  assert.deepEqual(plain([zone.installerIds, zone.installationAt]), [[], '']);
});

test('the lines add up to the project revenue and the reference installer pay', () => {
  const { c } = load();
  const o = project();
  const lines = c.projectLines(o);
  const sum = (field: string) => lines.reduce((total: number, line: Row) => total + line[field], 0);
  assert.equal(sum('price'), c.orderRevenue(o));
  assert.equal(sum('price'), 840);
  assert.equal(sum('installerPay'), c.orderInstallerPayoutBreakdown(o).total);
  assert.equal(sum('materialCost') - 66, c.orderExtraServicesCost(o), 'quantity services carry their own material');

  // Before measurement the quick lines are the project.
  const draft: Row = { id: 'd', serviceType: 'solar_film', measurements: { rooms: [] }, extraServices: [
    { id: 'q', quickProjectLine: true, unit: 'sqft', qty: 10, unitPrice: 10, price: 100, serviceType: 'solar_film', catalogId: 'f8' },
    { id: 'z', type: 'offering', offeringId: 'zone', unit: 'zone', qty: 1, unitPrice: 100, price: 100, serviceType: 'smart_film' },
  ] };
  const draftLines = c.projectLines(draft);
  assert.deepEqual(plain(draftLines.map((line: Row) => line.kind)), ['quick', 'quantity']);
  assert.equal(draftLines.reduce((total: number, line: Row) => total + line.price, 0), c.orderRevenue(draft));
  assert.equal(draftLines.reduce((total: number, line: Row) => total + line.installerPay, 0), c.orderInstallerPayoutBreakdown(draft).total);
});

test('one project combines a quick Solar service with a detailed Smart service', () => {
  const { c } = load();
  const mixed: Row = {
    id: 'mixed',
    serviceType: 'smart_film',
    serviceTypes: ['solar_film', 'smart_film'],
    offeringIds: ['solar-quick', 'smart-detailed'],
    offeringMeasurementModes: { 'solar-quick': 'quick', 'smart-detailed': 'detailed' },
    measurements: {
      rooms: [{
        id: 'living-room',
        windows: [{
          id: 'smart-window', sqft: 20, offeringId: 'smart-detailed', offeringName: 'Smart 65',
          pricePerSqft: 50, catalogId: 'f8', measureScope: 'smart_film',
        }],
      }],
    },
    extraServices: [{
      id: 'solar-line', quickProjectLine: true, measurementMode: 'quick',
      offeringId: 'solar-quick', offeringName: 'Solar Prime', serviceType: 'solar_film',
      unit: 'sqft', qty: 100, unitPrice: 12, price: 1200, catalogId: 'f8',
    }],
  };

  assert.equal(c.projectQuickLineIsActive(mixed, mixed.extraServices[0]), true);
  assert.deepEqual(plain(c.projectLines(mixed).map((line: Row) => [line.kind, line.name, line.qty, line.price])), [
    ['windows', 'Smart 65', 20, 1000],
    ['quick', 'Solar Prime', 100, 1200],
  ]);
  assert.equal(c.orderRevenue(mixed), 2200, 'both service calculation modes enter one project total');
  assert.equal(c.projectLines(mixed).reduce((sum: number, line: Row) => sum + line.materialCost, 0), 294, 'detailed and quick material costs are both counted (no-size film: +25%, Owner 2026-11-30)');
  assert.equal(c.orderInstallerPayoutBreakdown(mixed).total, 350, 'Smart $5/sqft plus Solar $2.50/sqft');

  mixed.measurements.rooms[0].windows.push({
    id: 'solar-window', sqft: 10, offeringId: 'solar-quick', offeringName: 'Solar Prime',
    pricePerSqft: 12, catalogId: 'f8', measureScope: 'solar_film',
  });
  assert.equal(c.projectQuickLineIsActive(mixed, mixed.extraServices[0]), false, 'a detailed measurement replaces only the same service quick line');
});

test('project card exposes quick and detailed calculation per film service', () => {
  const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
  assert.match(stages, /function projectServiceMeasurementModeHtml\(o, offering, directionKey, edit\)/);
  assert.match(stages, /class="project-service-fact mode"><small>Расчёт<\/small>/, 'способ расчёта виден в основной карточке');
  assert.match(stages, /Материал: <b>/, 'материал виден без открытия модального окна');
  assert.match(stages, /<small>Исполнитель<\/small>/);
  assert.match(stages, /<small>Дата<\/small>/);
  assert.match(stages, /project-card-service-measurement[^`]*projectServiceMeasurementModeHtml\(o, sizedOffering/, 'редактор расчёта открывается прямо в карточке');
  assert.doesNotMatch(stages, /projectSetServiceMeasurementMode\('\$\{o\.id\}'.*'quick'/, 'новую услугу нельзя перевести на быструю площадь');
  assert.doesNotMatch(stages, /Сначала выберите способ расчёта/, 'выбирать способ расчёта больше не нужно');
  assert.match(stages, /▦ Комнаты и окна/);
  assert.match(stages, /projectServiceMeasurementMode\(o, offering\) \|\| 'detailed'/, 'по умолчанию — комнаты и окна');
  assert.match(stages, /Подробно · комнаты и окна/);
  assert.match(stages, /Общая площадь, sq ft/);
  assert.match(stages, /Цена \/ sq ft/);
  assert.match(html, /function projectSetServiceMeasurementMode\(oid, offeringId, mode\)/);
  assert.match(html, /measuredSameService = measureAllWindows\(o\)\.filter\(\(\{ win \}\) => win\.offeringId === offeringId\)/);
  assert.match(html, /room\.windows = \(room\.windows \|\| \[\]\)\.filter\(win => win\.offeringId !== offeringId\)/);
  assert.match(html, /const totalScopeArea = measuredArea \+ quickArea/);
  assert.match(html, /Все услуги входят в один итог проекта и одно КП/);
  assert.match(html, /@media \(max-width: 640px\)[\s\S]*\.rp-dirwin-steps \{ display:grid !important;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(html, /@media \(max-width: 640px\)[\s\S]*\.rp-service-mode-switch \{ grid-template-columns:1fr; \}/);
  assert.match(html, /@media \(max-width: 640px\)[\s\S]*\.rp-service-quick-grid \{ grid-template-columns:minmax\(0,1fr\); \}/);
});

test('the approved estimate snapshots every service line that later forms the proposal', () => {
  const { c } = load();
  const lines = plain(c.projectEstimateLineSnapshots(project(), { economics: true }));
  assert.deepEqual(lines.map((line: Row) => line.key), [
    'offering:a1', 'direction:solar_film', 'line:s', 'line:z', 'line:wash',
  ]);
  assert.deepEqual(lines[0].materialNames, ['R 8 mil']);
  assert.equal(lines[0].measurements.length, 2);
  assert.equal(lines[0].clientPrice, 420);
  assert.equal(lines[0].materialCost, 66);
  assert.equal(lines[0].installerPay, 90);
  assert.equal(lines[0].directMargin, 264);
  assert.equal(lines[2].clientPrice, 0, 'an included service remains visible but is not billed twice');

  const manager = plain(c.projectEstimateLineSnapshots(project()));
  assert.equal('materialCost' in manager[0], false, 'internal economics stay hidden from a manager snapshot');
  assert.equal('installerPay' in manager[0], false);
});

test('the project card table shows money by role; the crew rows carry no prices', () => {
  const { c } = load();
  const o = project();
  const owner = c.projectLinesTableHtml(o, { money: true, economics: true });
  assert.match(owner, /<th class="money">Материал<\/th><th class="money">Специалисту<\/th><th class="money">Прямая маржа<\/th>/);
  assert.match(owner, /Итого по услугам<\/td><td><\/td><td class="money">\$840\.00<\/td>/);
  assert.match(owner, /входит в «A1 8 mil»/);
  assert.match(owner, /в пакете · \$0/);
  assert.match(owner, /Защитная · 2 окна/);
  assert.match(owner, /входят в себестоимость проекта/);
  const noWindows = project();
  noWindows.measurements.rooms = [];
  assert.match(c.projectLinesTableHtml(noWindows, { money: true, economics: true }), /входят в себестоимость проекта/);
  assert.deepEqual([1, 2, 5, 11, 22, 25].map(n => c.projectWindowsWord(n)), ['окно', 'окна', 'окон', 'окон', 'окна', 'окон']);
  const manager = c.projectLinesTableHtml(o, { money: true, economics: false });
  assert.match(manager, /\$420\.00/);
  assert.doesNotMatch(manager, /Материал|Специалисту/);
  const field = c.projectLinesTableHtml(o, { money: false, economics: false });
  assert.doesNotMatch(field, /\$/);
  assert.match(field, /Тимур/);
  const crew = c.projectLineScopeRows(o);
  assert.doesNotMatch(crew, /\$/);
  assert.match(crew, /Рустам · 2026-10-12/);
  assert.match(crew, /Подключение зоны[\s\S]*не назначен · дата не назначена/);
});

test('the project card shows its services inline; work documents open for any line', () => {
  const card = html.slice(html.indexOf('function renderOrderCleanDetails('), html.indexOf('function renderOrderCleanDetails(') + 40000);
  assert.doesNotMatch(card, /key: 'services', icon: '🧩'/, 'no separate tile: the services are on the card itself');
  assert.match(card, /\$\{renderProjectCommandHeader\(o, c, primary/);
  // One feed in work order (Owner's mock-up, 2026-10-24); the services section is the services list itself.
  assert.match(card, /\$\{projectFeedHtml\(o, c, u, \{ canManage, canSeeMoney, canSeeInternalEconomics, primary, measureAction, recentTimeline \}\)\}/);
  assert.match(card, /class="order-workspace-grid project-workspace-templates"/);
  assert.doesNotMatch(card, /Следующий правильный шаг|Все разделы проекта/);
  assert.match(card, /const hasWorkScope = hasMeasurements \|\| lines\.length > 0;/);
});

test('proposals no longer offer add-ons priced in code; old selections keep their totals', () => {
  assert.doesNotMatch(html, /PREMIUM_EXTRA_SERVICES/);
  const defaults = html.slice(html.indexOf('function premiumDefaultSelections('), html.indexOf('function premiumHydrateProposal('));
  assert.doesNotMatch(defaults, /LEGACY_PROPOSAL_EXTRAS/);
  const hydrate = html.slice(html.indexOf('function premiumHydrateProposal('), html.indexOf('function ensurePremiumProposal('));
  assert.doesNotMatch(hydrate, /LEGACY_PROPOSAL_EXTRAS/);
  const toggle = html.slice(html.indexOf('function premiumToggleService('), html.indexOf('function premiumSetPaymentMode('));
  assert.match(toggle, /if \(prop\.selections\.services\?\.\[serviceId\] === true\) prop\.selections\.services\[serviceId\] = false;/);
  assert.match(html, /\$\{premiumLegacyExtrasSelected\(prop\)\.length \? `<div class="pp-panel">/);
  // The totals still count an add-on a proposal already selected.
  assert.match(html, /const flatAndArea = LEGACY_PROPOSAL_EXTRAS\n\s+\.filter\(s => prop\.selections\.services\?\.\[s\.id\] && s\.unit !== 'percent'\)/);
});

test('the price for removing old film is the owner\'s setting', () => {
  const sync = html.slice(html.indexOf('function removalPricePerSqft() {'), html.indexOf('// Legacy m² helpers'));
  const db: Row = { settings: {} };
  const c: any = vm.createContext({ db, Number, Math, orderRemovalAreaSqft: (o: Row) => o.area });
  vm.runInContext(sync, c);
  const o: Row = { area: 10, extraServices: [] };
  c.syncOrderWindowRemovalService(o);
  assert.deepEqual([o.extraServices[0].unitPrice, o.extraServices[0].price], [2.5, 25]);
  db.settings.removalPricePerSqft = 3;
  const fresh: Row = { area: 10, extraServices: [] };
  c.syncOrderWindowRemovalService(fresh);
  assert.deepEqual([fresh.extraServices[0].unitPrice, fresh.extraServices[0].price], [3, 30]);
  c.syncOrderWindowRemovalService(o);
  assert.equal(o.extraServices[0].unitPrice, 2.5, 'a saved line keeps its price');
  assert.match(html, /function updateRemovalPrice\(value\)/, 'the legacy price remains readable for existing projects');
  const servicesHome = html.slice(html.indexOf('function renderServiceOfferingsSection()'), html.indexOf('function updateRemovalPrice('));
  assert.doesNotMatch(servicesHome, /updateRemovalPrice/, 'the four-direction home no longer exposes a separate legacy setting');

  const current: Row = { settings: { serviceOfferings: [] }, orders: [] };
  const manager: Row = structuredClone(current);
  manager.settings.removalPricePerSqft = 1;
  // P0, 2026-12-06 (A): a manager's save is not refused for the directory; the price is not taken.
  assert.equal(prepareServiceSolutions(current, manager, false), null);
  assert.equal('removalPricePerSqft' in manager.settings, false, 'a manager does not seed the removal price');
  const owner: Row = structuredClone(current);
  owner.settings.removalPricePerSqft = 3.25;
  assert.equal(prepareServiceSolutions(current, owner, true), null);
  owner.settings.removalPricePerSqft = -1;
  assert.match(prepareServiceSolutions(current, owner, true)!, /положительным/);
  // A manager's save that keeps the owner's price passes.
  const saved: Row = { settings: { serviceOfferings: [], removalPricePerSqft: 3 }, orders: [] };
  assert.equal(prepareServiceSolutions(saved, structuredClone(saved), false), null);
  const changed: Row = structuredClone(saved);
  changed.settings.removalPricePerSqft = 1;
  assert.equal(prepareServiceSolutions(saved, changed, false), null);
  assert.equal(changed.settings.removalPricePerSqft, 3, 'the stored removal price wins over a manager\'s');
});

test('the proposal shows the project services by name next to measured rooms', () => {
  const { c } = load();
  const panel = html.slice(html.indexOf('function premiumProjectServicesPanel(order) {'), html.indexOf('function premiumLegacyExtrasSelected('));
  vm.runInContext(panel, c);
  c.premiumEsc = c.academyEsc;
  const o = project();
  const out = c.premiumProjectServicesPanel(o);
  assert.match(out, /Подключение зоны<\/b><br><small>Смарт · 3 зона × \$100\.00<\/small><\/span><strong>\$300\.00/);
  assert.match(out, /Силикон<\/b><br><small>Защитная · 56 lin ft · included with A1 8 mil<\/small><\/span><strong>Included/);
  assert.match(out, /Мойка стёкол[\s\S]*\$80\.00/);
  assert.doesNotMatch(out, /A1 8 mil<\/b>/, 'window film stays in the rooms');
  // Rooms, or the preliminary quick lines, and then the services — in every scope.
  assert.match(html, /\$\{\(\(order\.measurements\?\.rooms \|\| \[\]\)\.length \? \(order\.measurements\.rooms \|\| \[\]\)\.map\(\(r, i\) => premiumRenderRoom\(prop, order, r, i, calc\)\)\.join\(''\) : projectQuickLines\(order\)\.length \? /);
  assert.match(html, /: ''\) \+ premiumProjectServicesPanel\(order\) \|\| `/);
  const empty: Row = { id: 'e', measurements: { rooms: [] }, extraServices: [] };
  assert.equal(c.premiumProjectServicesPanel(empty), '');
});

// Owner, 2026-12-29: «Нажал кнопку, открыл, увидел, что входит туда, какие услуги добавлены». Before the КП the manager
// opens «Заказ-наряд»: a service added after the sizes must be there under its own name, with its film and its area.
test('before the КП the work order names every service of the project, its film and its area', () => {
  const { c } = load();
  const o = project();
  o.extraServices.push({ id: 'auto_window_removal', type: 'removal', autoWindowRemoval: true, label: 'Film Removal', serviceType: 'solar_film', unit: 'sqft', qty: 455.31, unitPrice: 5, price: 2276.55 });
  const removal = c.projectLines(o).find((line: Row) => line.sources[0]?.autoWindowRemoval);
  assert.equal(removal.name, 'Film Removal', 'the saved line itself is not changed');
  assert.equal(c.projectLineTitle(removal), 'Снятие старой плёнки');
  assert.doesNotMatch(c.projectLineNote(removal), /Солнцезащитная/, 'the direction only lends its price');

  const crew = c.projectLineScopeRows(o);
  assert.match(crew, /Снятие старой плёнки[\s\S]*455\.31 sq ft/);
  assert.doesNotMatch(crew, /Film Removal|\$|2276|5\.00/);
  assert.match(crew, /A1 8 mil<\/b><span[^>]*data-line-film>R 8 mil<\/span>/, 'the film stands beside its service');
  assert.match(c.projectServicesTitle(o), /^A1 8 mil \+ .*Снятие старой плёнки/);
  assert.match(c.projectLinesTableHtml(o, { money: true, economics: false }), /Снятие старой плёнки/);

  const bare = project();
  bare.measurements.rooms.forEach((room: Row) => room.windows.forEach((win: Row) => { delete win.catalogId; }));
  assert.match(c.projectLineScopeRows(bare), /wo-missing">плёнка не выбрана/);
});

test('the work order keeps the notes of the team and drops the form of the advertisement', () => {
  const from = html.indexOf('function workOrderSiteNotes(');
  const context: any = vm.createContext({ String });
  vm.runInContext(html.slice(from, html.indexOf('function renderWorkOrderHtml(', from)), context);
  const clean = (text: string) => context.workOrderSiteNotes(text);
  const lead = ['Meta instant form quote request', 'what_do_you_need?: solar', 'Campaign: Test campaign', 'Ad set: Test set', 'Ad: Test ad', 'Form: 1234567890'].join('\n');
  assert.equal(clean(`${lead}\nСобака во дворе, звонить заранее.\nВорота с кодом.`), 'Собака во дворе, звонить заранее.\nВорота с кодом.');
  assert.equal(clean(lead), '');
  assert.equal(clean(lead.replace(/\n/g, ' ')), '', 'a note saved in one line');
  assert.equal(clean('Facebook Messenger inquiry\nMessenger identity: abc\nService: Solar\nMessage: Two big windows upstairs\nAd: Test (ad 1)'), 'Клиент пишет: Two big windows upstairs');
  const inquiry = 'Facebook Messenger inquiry\nMessenger identity: abc\nService: Solar\nProperty: home\nCity / Area: Encino\nAddress: 1 Test St';
  const team = 'Address: use the rear service entrance; gate code 1234\nService: ring twice';
  assert.equal(clean(`${inquiry}\nMessage: Two windows\n\nupstairs\nPreferred callback time: evening\nAd: Test (ad 1)\n${team}`), `Клиент пишет: Two windows\n\nupstairs\n${team}`, 'the team wrote under the imported block');
  assert.equal(clean(`${inquiry}\n${team}`), team, 'no message and no ad in the block');
  assert.equal(clean(`${inquiry}\n\n${team}`), team);
  assert.equal(clean(`${team}\n\n${inquiry}\nMessage: Hi`), `${team}\n\nКлиент пишет: Hi`, 'the team wrote above it');
  assert.equal(clean(`${lead}\nForm: sign at the gate\nAd: none`), 'Form: sign at the gate\nAd: none');
  assert.equal(clean('Address: enter from the yard\nService: ring twice'), 'Address: enter from the yard\nService: ring twice', 'a note of the team is never cut');
  assert.equal(clean(''), '');
});
