import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { LEGACY_PAGE_FILES, stitchLegacyPage } from './page-cache';

// Owner, 2026-12-11: «давай сделаем агента, который будет формировать чертежи на смарт плёнку для заказа
// на завод… а затем из CRM после внесения замеров сразу формировать такой чертёж для заказа в производство».
const stages = readFileSync('private/legacy/production-stages.js', 'utf8');
const html = readFileSync('private/legacy/rolanpro-crm-cloud.html', 'utf8');
const fieldWorkspace = readFileSync('src/features/legacy-crm/field-workspace.ts', 'utf8');
// The module is composed into the page as functions only; its constants live in the page.
const constants = ['SMART_FACTORY_ALLOWANCE_IN', 'SMART_FACTORY_SIDES']
  .map(name => new RegExp(`^const ${name} = [^\\n]*;$`, 'm').exec(html)![0]).join('\n');
const block = `${constants}\n${stages.slice(stages.indexOf('// SMART_FACTORY_ALLOWANCE_IN'))}`;

const inch = (v: number) => v * 25.4;
const win = (name: string, w: number, h: number, qty = 1, extra: Record<string, unknown> = {}) =>
  ({ name, width: inch(w), height: inch(h), qty, measureScope: 'smart_film', smart: { connectionPointSide: 'top', connectionPointConfirmed: true }, ...extra });

// The 7 smart panes Zufar sent on 2026-12-11 (W × H, inches).
function order() {
  return {
    id: 'o1', number: 'R-261211-001',
    measurements: { rooms: [
      { name: 'Kitchen – Top', windows: [win('Window', 19.5, 52)] },
      { name: 'Kitchen', windows: [win('Window', 25, 35, 2), { name: 'Sun', width: 900, height: 900, qty: 1, measureScope: 'solar_film' }] },
      { name: 'Living Room – Top', windows: [win('Window A', 15.5, 19.5, 2), win('Window B', 19.5, 40)] },
      { name: 'Closet', windows: [win('Window', 19.5, 52)] },
    ] },
  } as Record<string, any>;
}

function sandbox(extra: Record<string, unknown> = {}) {
  const saved: unknown[] = [];
  const ctx: Record<string, unknown> = {
    currentUser: () => ({ id: 'u1', role: 'measurer' }),
    save: () => saved.push(1),
    alert: () => {},
    renderOrderActionCard: (a: Record<string, string>) => `<card ${a.title}|${a.sub}|${a.onclick}>`,
    ...extra,
  };
  vm.createContext(ctx);
  vm.runInContext(block, ctx);
  return { ctx, saved, run: (code: string) => vm.runInContext(code, ctx) };
}

test('smart glass of the project becomes factory pieces: inches, one ID per room+size, solar glass left out', () => {
  const { ctx, run } = sandbox();
  ctx.o = order();
  const pieces = run('smartFactoryPieces(o)') as Array<Record<string, unknown>>;
  assert.deepEqual(JSON.parse(JSON.stringify(pieces.map(p => [p.id, p.w, p.h, p.qty, p.side]))), [
    ['P1', 19.5, 52, 1, 'top'], ['P2', 25, 35, 2, 'top'], ['P3', 15.5, 19.5, 2, 'top'], ['P4', 19.5, 40, 1, 'top'], ['P5', 19.5, 52, 1, 'top'],
  ]);
});

test('the drawing is kept on the project with a REV; a new REV only when the sizes change', () => {
  const { ctx, run } = sandbox();
  ctx.o = order();
  const first = run('smartFactoryDrawingRefresh(o, "measurement_done")') as Record<string, any>;
  assert.equal(first.rev, 1);
  assert.equal(first.allowanceIn, 0.5);
  assert.equal(first.generatedBy, 'u1');
  assert.equal(run('smartFactoryDrawingRefresh(o, "opened").rev'), 1);
  run('o.measurements.rooms[1].windows[0].actualWidth = 25.25 * 25.4');
  assert.equal(run('smartFactoryDrawingRefresh(o, "opened").rev'), 2);
  const totals = run('smartFactoryDrawingTotals(o.smartFactoryDrawing)') as Record<string, number>;
  assert.equal(totals.qty, 7);
});

test('the two sheets follow the standard: blanks glass + 0.5″, busbar edge, film to confirm, not sent', () => {
  const { ctx, run } = sandbox();
  ctx.o = order();
  run('smartFactoryDrawingRefresh(o)');
  const page = run('smartFactoryDrawingHtml(o)') as string;
  assert.match(page, /PDLC SMART FILM — PRODUCTION ORDER/);
  assert.match(page, /CUTTING DRAWING — ORDER BLANKS/);
  assert.match(page, />20 × 52\.5 </);
  assert.match(page, />25\.5 × 35\.5 </);
  assert.match(page, />16 × 20 </);
  assert.match(page, /PDLC — COLOUR TO CONFIRM/);
  assert.match(page, /TOP edge/);
  assert.match(page, /CONNECTION SIDE \(BUSBAR \+ WIRE\)/);
  assert.equal((page.match(/CONNECTION: TOP</g) || []).length, 5);
  assert.match(page, /FOR REVIEW — NOT SENT TO FACTORY/);
  assert.match(page, /37\.23 ft²/);
  // Only the real logo file of the brand.
  assert.match(page, /href="\/brand\/rolan-pro-logo-dark\.svg"/);
  assert.doesNotMatch(page, /rolanpro-logo-on-dark/);
});

test('an exact-size order prints no allowance', () => {
  const { ctx, run } = sandbox();
  ctx.o = { ...order(), smartFactoryAllowanceIn: 0 };
  run('smartFactoryDrawingRefresh(o)');
  const page = run('smartFactoryDrawingHtml(o)') as string;
  assert.match(page, /exact finished size/);
  assert.match(page, />19\.5 × 52 </);
});

test('a project without smart glass gets no card and no drawing', () => {
  const { ctx, run } = sandbox();
  ctx.o = { id: 'o2', measurements: { rooms: [{ name: 'Office', windows: [{ width: 900, height: 900, measureScope: 'solar_film' }] }] } };
  assert.equal(run('smartFactoryDrawingCardHtml(o)'), '');
  assert.equal(run('smartFactoryDrawingRefresh(o)'), null);
  ctx.o = order();
  assert.match(run('smartFactoryDrawingCardHtml(o)') as string, /Чертёж смарт-плёнки для завода\|7 шт\. по замеру.*openSmartFactoryDrawing\('o1'\)/);
});

test('wired into the working CRM: built at «Замер сдан», card in «КП и документы», kept on the measurer’s save', () => {
  const change = html.slice(html.indexOf('function changeStatus('), html.indexOf('function acceptMeasurementTask('));
  assert.match(change, /newStatus === 'measurement_done' && typeof smartFactoryDrawingRefresh === 'function'\) smartFactoryDrawingRefresh\(o, 'measurement_done'\);\n {2}save\(\);/);
  const center = html.slice(html.indexOf('function renderOrderCommandCenter('), html.indexOf('const moneyBody', html.indexOf('function renderOrderCommandCenter(')));
  assert.match(center, /smartFactoryDrawingCardHtml\(o\)/);
  assert.match(fieldWorkspace, /"smartFactoryDrawing",/);
});

// Owner, 2026-12-11: «И нам нужна сторона подключения» / «Везде верх».
test('connection side is required: a piece without a picked side is drawn TO CONFIRM and named on the card', () => {
  const { ctx, run } = sandbox();
  ctx.o = order();
  run('o.measurements.rooms[3].windows[0].smart = { connectionPointSide: "top" }');
  run('smartFactoryDrawingRefresh(o)');
  const page = run('smartFactoryDrawingHtml(o)') as string;
  assert.match(page, /TO CONFIRM \(1 of 5\)/);
  assert.match(page, /CONNECTION: TOP — TO CONFIRM</);
  assert.match(page, />TOP \?</);
  assert.match(run('smartFactoryDrawingCardHtml(o)') as string, /сторона подключения не указана у 1 поз\./);
});

test('measurement form asks for the side: empty choice until picked, save stops without it, manager pick confirms', () => {
  assert.match(html, /<label>Сторона подключения \(шина \+ провод\) \*<\/label><select id="ms-connection-point" required><option value="" \$\{smart\.connectionPointConfirmed \? '' : 'selected'\}>— выберите сторону —/);
  assert.match(html, /connectionPointConfirmed: !!document\.getElementById\('ms-connection-point'\)\?\.value,/);
  const saveFn = html.slice(html.indexOf('function measureStudioSaveWindow('), html.indexOf('order.serviceTypes', html.indexOf('function measureStudioSaveWindow(')));
  assert.match(saveFn, /if \(data\.smart && !data\.smart\.connectionPointConfirmed\) \{ alert\('Укажите сторону подключения/);
  assert.match(html, /connectionPointConfirmed: current\.connectionPointConfirmed === true,/);
  assert.match(html, /win\.smart\.busbarSide = win\.smart\.connectionPointSide; win\.smart\.connectionPointConfirmed = true;/);
});

test('the page a browser receives has the drawing functions and their constants', () => {
  const files = Object.fromEntries(LEGACY_PAGE_FILES.map(file => [file, readFileSync(`private/legacy/${file}`, 'utf8')])) as Record<(typeof LEGACY_PAGE_FILES)[number], string>;
  const page = stitchLegacyPage(files).html;
  for (const name of ['smartFactoryPieces', 'smartFactoryDrawingRefresh', 'smartFactoryDrawingHtml', 'openSmartFactoryDrawing', 'smartFactoryDrawingCardHtml']) {
    assert.equal(page.split(`\nfunction ${name}(`).length - 1, 1, name);
  }
  assert.equal(page.split('const SMART_FACTORY_ALLOWANCE_IN = ').length - 1, 1);
  assert.equal(page.split('const SMART_FACTORY_SIDES = ').length - 1, 1);
});

// Owner, 2026-12-11: «ты забыл… блок питания, также пульт и выключатель» — the drawing lists the control kit.
test('sheet 3 lists the control kit per room: Rolan Control sized by load + 20 %, remote and wall switch from the measurement', () => {
  const { ctx, run } = sandbox();
  ctx.o = order();
  run(`o.measurements.rooms[2].windows.forEach(w => { w.smart.controllerType = 'Remote control'; w.smart.controlOptions = ['wall_switch']; })`);
  const drawing = run('smartFactoryDrawingRefresh(o)') as Record<string, any>;
  const kit = JSON.parse(JSON.stringify(drawing.kit));
  assert.deepEqual(kit.map((z: any) => [z.room, z.ids.join(','), z.qty, z.model]), [
    ['Kitchen – Top', 'P1', 1, 'Rolan Control 50W'],
    ['Kitchen', 'P2', 2, 'Rolan Control 50W'],
    ['Living Room – Top', 'P3,P4', 3, 'Rolan Control 50W'],
    ['Closet', 'P5', 1, 'Rolan Control 50W'],
  ]);
  assert.equal(kit[1].requiredW, Math.ceil(25 * 35 * 2 * 0.00064516 * 6 * 1.2));
  const page = run('smartFactoryDrawingHtml(o)') as string;
  assert.match(page, /CONTROL KIT &amp; POWER — PER ZONE/);
  assert.match(page, /Sheet 3\/3/);
  assert.match(page, /4 power supplies/);
  assert.match(page, /Remote control \(RF\)/);
  assert.match(page, /Wall switch/);
  assert.match(page, /1 per zone with wall switch/);
  // A larger room gets a bigger driver; a driver the measurer picked wins.
  run(`o.measurements.rooms[3].windows[0].width = 25.4 * 120; o.measurements.rooms[3].windows[0].height = 25.4 * 96`);
  assert.equal(run('smartFactoryDrawingRefresh(o).kit[3].model'), 'Rolan Control 100W');
  run(`o.measurements.rooms[0].windows[0].smart.powerSupplyModel = 'Rolan Control 200W'`);
  assert.equal(run('smartFactoryDrawingRefresh(o).kit[0].model'), 'Rolan Control 200W');
});

test('a project without remotes or switches in the measurement marks them TO CONFIRM', () => {
  const { ctx, run } = sandbox();
  ctx.o = order();
  run('smartFactoryDrawingRefresh(o)');
  const page = run('smartFactoryDrawingHtml(o)') as string;
  assert.equal((page.match(/not in measurement — TO CONFIRM/g) || []).length, 2);
});
