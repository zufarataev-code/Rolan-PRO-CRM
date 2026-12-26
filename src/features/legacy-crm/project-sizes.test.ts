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
    getOrder: () => order, measureMmToInput: (mm: number) => Math.round(mm / MM * 100) / 100, alert: () => {}, currentUser: () => ({ role: 'manager' }),
    projectWindowsWord: () => 'окон', rpOpenPrintableDocument: (_: string, page: string) => { printed.push(page); },
    ...overrides.context as object,
  };
  context.window = context;
  vm.createContext(context);
  vm.runInContext(`${fold}\n${block}\n${CLIENT_ENGLISH_SCRIPT}`, context);
  return { order, printed, run: (code: string) => vm.runInContext(code, context) };
}

test('the project card has the list and the download next to what the project is made of', () => {
  const feed = stages.slice(stages.indexOf('function projectFeedHtml('), stages.indexOf('\n}\n', stages.indexOf('function projectFeedHtml(')));
  assert.ok(feed.indexOf('projectSizesBarHtml(o, windows)') > 0 && feed.indexOf('projectSizesBarHtml(o, windows)') < feed.indexOf('>Состав проекта</h3>'));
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
