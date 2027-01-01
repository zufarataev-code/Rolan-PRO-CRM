import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import { CLIENT_ENGLISH_SCRIPT } from './client-english-script';
import { clientEnglish } from '@/features/proposals/client-english';

// Owner, 2026-12-26: inside a project the manager sees every size in one clear list and downloads it; the same
// sheet (what the project is made of, the sizes) is attached for the client only when it is needed.
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const block = stages.slice(stages.indexOf('function projectSizesRows('), stages.indexOf('function projectFeedHtml('));
const panes = html.slice(html.indexOf('function measureDefaultPanels('), html.indexOf('const MEASURE_GLASS_TYPES'));
const fold = html.slice(html.indexOf('const SMART_KP_ELECTRIC_ROLES'), html.indexOf('/** The KP items: the Smart block'));

const MM = 25.4;
function load(overrides: Record<string, unknown> = {}) {
  const film = { id: 'f1', title: 'Rolan PRO Solar 20' };
  const window = (id: string, name: string, w: number, h: number, extra = {}) => ({ id, name, width: w * MM, height: h * MM, qty: 1, catalogId: 'f1', pricePerSqft: 777, installerPay: 555, ...extra });
  const rooms = [
    { id: 'r1', name: 'Гостиная', windows: [window('a', 'Окно 1', 36, 72), window('b', 'Окно у входа', 24, 48, { qty: 2, note: 'собака во дворе' })] },
    { id: 'r2', name: 'Комната тёти Зины', windows: [window('c', 'Окно 3', 40, 40, { typical: true }), window('d', 'Окно 4', 0, 0), window('e', 'Окно 5', 60, 60, { offeringId: 'off' })] },
  ];
  const windows = rooms.flatMap(room => room.windows.map(win => ({ room, win })));
  const area = (win: { width: number; height: number; qty: number }) => (win.width / MM) * (win.height / MM) / 144 * win.qty;
  const order = { id: 'o1', number: 'R-1', clientId: 'c1', kpHideSizes: true, ...(overrides.order as object) };
  const lines = [
    { key: 'w', kind: 'windows', name: 'Solar Control', qty: 34, unitShort: 'sq ft', windows: windows.map(item => item.win), price: 9999, sources: [] },
    { key: 'p', kind: 'quantity', name: 'Установка блока питания', qty: 1, price: 200, sources: [{ smartRole: 'power' }] },
    { key: 's', kind: 'quantity', name: 'Силикон', qty: 1, price: 90, sources: [{ smartRole: 'silicone' }] },
  ];
  const printed: string[] = [];
  const context: Record<string, unknown> = {
    db: { orders: [order], settings: { inputUnits: 'inches' } }, console, Intl,
    measureAllWindows: () => windows, projectLines: () => lines, projectEstimateQuickLinesForBasis: () => [],
    projectLineMaterialNames: () => [film.title], projectProposalLineTitle: () => 'Solar Window Film — Rolan PRO Solar 20',
    getClient: () => ({ name: 'Test Client' }), orderAddress: () => '1 Test St', academyEsc: (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    windowActualAreaSqft: area, orderActualAreaSqft: () => windows.filter(item => !('offeringId' in item.win)).reduce((sum, item) => sum + area(item.win), 0),
    windowSizeEntered: (win: object) => !('typical' in win), windowCatalog: () => film, premiumCatalogTitleEn: () => film.title, catalogLabel: () => film.title,
    projectDirectionExcluded: (_: unknown, key: string) => key === 'off', projectDirectionKeyFromScope: (_: unknown, id: string) => id,
    getOrder: () => order, orderUserCanAccess: () => true, measureMmToInput: (mm: number) => Math.round(mm / MM * 100) / 100, alert: () => {}, currentUser: () => ({ role: 'manager' }),
    projectWindowsWord: () => 'окон', rpOpenPrintableDocument: (_: string, page: string) => { printed.push(page); },
    normalizeWinTypeKey: (type: string) => type || 'fixed', winTypeInfo: (type: string) => ({ panelMode: type === 'hung' ? 'hung' : 'single' }), uid: () => 'id',
    ...overrides.context as object,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(`${panes}\n${fold}\n${block}\n${CLIENT_ENGLISH_SCRIPT}`, context);
  return { order, printed, run: (code: string) => vm.runInContext(code, context) };
}

test('the project card has the list and the download next to what the project is made of', () => {
  const feed = stages.slice(stages.indexOf('function projectFeedHtml('), stages.indexOf('\n}\n', stages.indexOf('function projectFeedHtml(')));
  assert.match(feed, />Состав проекта<\/h3>[^\n]*?\$\{canManage \? \'\' : projectSizesBarHtml\(o, windows\)\}<\/div>\$\{renderProjectCardServices[^\n]*?sizes: canManage \? projectSizesBarHtml\(o, windows\) : \'\'/);
  assert.ok(stages.includes('<div class="project-v2-size-actions">${sizes}</div>'), "office V2 keeps size actions within services, directly below the lines");
  assert.match(block, /Все размеры/);
  assert.match(block, /Скачать Excel/);
});

test('the client sheet is in English, with the real logo and only the company number', () => {
  const { run, printed } = load();
  run("printProjectSizes('o1')");
  const page = printed[0];
  assert.doesNotMatch(page, /[А-Яа-яЁё]/);
  assert.match(page, /\/brand\/rolan-pro-logo-dark\.svg/);
  assert.deepEqual(page.match(/\(\d{3}\) \d{3}-\d{4}/g), ['(424) 325-0512']);
  assert.match(page, /Living Room/);
  assert.match(page, /Room 2/, 'a room name the dictionary does not know');
  assert.match(page, /to be measured/);
  assert.match(page, /Approximate size, to be confirmed on site/);
});

// Codex on PR 994: the factory cuts smart film to the measured glasses, not to the size of the whole window.
test('the measured glasses of a window are named beside it', () => {
  const { run } = load();
  const win = (extra: object) => run(`projectSizesPanes(${JSON.stringify({ id: 'z', width: 96 * MM, height: 84 * MM, qty: 1, ...extra })})`);
  const pane = (w: number, h: number) => ({ width: w * MM, height: h * MM });
  assert.equal(win({}), '');
  assert.equal(win({ actualPanels: [pane(40, 80), pane(50, 80)] }), 'стёкла: 40 × 80, 50 × 80');
  assert.equal(win({ qty: 2, panelsAuto: false, panels: [pane(47, 84), pane(47, 84)] }), 'стёкла в каждом окне: 2 шт 47 × 84');
  assert.equal(win({ winType: 'hung' }), '', 'panes nobody measured are not passed off as sizes');
});

test('a window with no name of its own takes the number of the client sheet', () => {
  const { run, printed } = load();
  run("measureAllWindows().at(-2).win.name = 'Окно 9'");
  run("printProjectSizes('o1')");
  assert.match(printed[0], /<td class="n">4<\/td><td>Window&nbsp;4<\/td>/);
  assert.doesNotMatch(printed[0], /Window(&nbsp;| )9</);
});

test('the total leaves out the windows of an excluded direction, like the rooms do', () => {
  const context: Record<string, unknown> = {
    projectLineDirectionInfo: ({ direction }: { direction: string }) => ({ key: direction }), offeringServiceType: () => '', serviceOffering: () => null,
    roomActualAreaSqft: (room: { windows: { sqft: number }[] }) => room.windows.reduce((sum, item) => sum + item.sqft, 0),
  };
  vm.createContext(context);
  const cut = (start: string, end: string) => stages.slice(stages.indexOf(start), stages.indexOf(end, stages.indexOf(start)));
  vm.runInContext(cut('function projectDirectionKeyFromScope(', 'function projectToggleDirectionIncluded(') + cut('function orderActualAreaSqft(', 'function orderExtraServicesCost('), context);
  const order = { excludedProjectDirections: ['smart_film'], measurements: { rooms: [{ windows: [{ measureScope: 'solar_film', sqft: 10 }, { measureScope: 'smart_film', sqft: 11 }] }] } };
  assert.equal((context.orderActualAreaSqft as (value: unknown) => number)(order), 10);
});

test('no prices, pay, notes or internal lines reach the sheet or the file', () => {
  const { run, printed } = load();
  run("printProjectSizes('o1')");
  const file = JSON.stringify(run("projectSizesSheet(db.orders[0])"));
  for (const text of [printed[0].slice(printed[0].indexOf('<body>')), file]) {
    assert.doesNotMatch(text, /\$|777|555|9999|силикон|silicone|блока питания|Power Supply/i);
  }
  assert.doesNotMatch(printed[0], /собака/);
  assert.match(printed[0], /Electrical Installation/);
  assert.match(file, /Электромонтаж/);
});

test('the sheet never goes to the client by itself', () => {
  assert.doesNotMatch(block, /fetch\(|save\(\)|sendEmail|mailto:/);
  assert.doesNotMatch(block, /o\.kpHideSizes\s*=[^=]/);
});

test('one dictionary: the CRM page translates like the client page', () => {
  const { run } = load();
  for (const text of ['Гостиная', 'Спальня 2', 'Окно у входа', 'Kitchen', 'Комната тёти Зины', '', 'constructor кухня']) {
    assert.equal(run(`rpClientEnglish(${JSON.stringify(text)}, 'Room 9')`), clientEnglish(text, 'Room 9'), text);
  }
});

// Owner, 2026-12-26 on the work order: «он очень большой, нужно сделать компактнее… для смарт плёнки раскрой не нужен,
// мы плёнку на заводе заказываем по размерам».
const between = (start: string, end: string) => html.slice(html.indexOf(start), html.indexOf(end, html.indexOf(start)));

test('smart film is never drawn as a roll cut, the roll films keep theirs', () => {
  const seen: any[] = [];
  const context: Record<string, unknown> = {
    windowCatalog: (win: any) => win.catalogId ? { id: win.catalogId, smart: win.catalogId === 'smart' } : null,
    catalogIsSmartFilm: (film: any) => film.smart, orderMeasureScope: () => 'solar_film',
    calcFilmPlan: (order: any) => { seen.push(order); return order; },
  };
  vm.createContext(context);
  vm.runInContext(between('function windowIsSmartFilm(', '/** Размеры без денежных полей'), context);
  const order = { id: 'o', measurements: { rooms: [{ id: 'r', windows: [{ id: 'roll', catalogId: 'solar' }, { id: 'factory', catalogId: 'smart' }, { id: 'no-film-yet', measureScope: 'smart_film' }] }] } };
  const plan = (context.rollFilmCutPlan as (value: unknown) => any)(order);
  assert.equal(JSON.stringify(plan.measurements.rooms[0].windows.map((win: any) => win.id)), '["roll"]');
  assert.equal(order.measurements.rooms[0].windows.length, 3, 'the project itself is not touched');
  const roll = { id: 'o2', measurements: { rooms: [{ id: 'r', windows: [{ id: 'roll', catalogId: 'solar' }] }] } };
  assert.equal((context.rollFilmCutPlan as (value: unknown) => any)(roll), roll, 'a project with no smart film uses the plan it always had');
  assert.match(between('function renderCutSheetHtml(', 'function openCutSheet('), /const plan = rollFilmCutPlan\(order\)/);
  assert.match(between('function renderWorkOrderCut(', 'function openWorkOrder('), /const plan = rollFilmCutPlan\(order\)/);
});

test('the warnings of a work order are one line per fact, with every window kept', () => {
  const rows = [['Гостиная', 'Окно 1'], ['Гостиная', 'Окно 2'], ['Кухня', 'Окно 1'], ['Кухня', 'Окно 2']].map(([room, name]) => ({ room, name }));
  const context: Record<string, unknown> = { projectSizesRows: () => rows };
  vm.createContext(context);
  vm.runInContext(between('function workOrderWarningGroups(', '/** Smart film is ordered'), context);
  const groups = (context.workOrderWarningGroups as (warnings: string[], order: object) => unknown)(
    ['Гостиная · Окно 1: укажите тип стекла', 'Гостиная · Окно 2: укажите тип стекла', 'Кухня · Окно 1: укажите тип стекла', 'Кухня · Окно 1: укажите сторону фасада'], {});
  assert.equal(JSON.stringify(groups), JSON.stringify([
    { fact: 'Укажите тип стекла', where: 'Гостиная (все окна); Кухня (Окно 1)' },
    { fact: 'Укажите сторону фасада', where: 'Кухня (Окно 1)' },
  ]));
});

test('the work order opens in the wide window, sizes above the cut, and prints with the same look', () => {
  const open = between('function openWorkOrder(', 'function printWorkOrder(');
  assert.match(open, /project-sizes-modal work-order-modal/);
  assert.doesNotMatch(open, /measure-head|bg-white|text-blue-700/, 'the old header was dark on dark');
  const body = between('function renderWorkOrderHtml(', '/** «Комната · Окно');
  assert.ok(body.indexOf('renderWorkOrderWindows(order, rows)') < body.indexOf('wo-block wo-cut'));
  assert.doesNotMatch(body, /cut-sheet|renderCutSheetHtml/);
  assert.match(between('function workOrderPrintCss(', '/** One look'), /workOrderBodyCss\(\)/);
});
