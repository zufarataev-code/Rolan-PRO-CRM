import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {dimTexts} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: the window where the manager types the sizes himself opens on the whole screen, the next size is
// typed at once, and ten and more windows are seen together, each with its own small drawing.
// Checked on a computer and a phone, in both themes. The client, the address and the sizes here are invented.
const OUT = 'test-results/manager-sizes';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

type Size = [number, number, string?, number?];
const TEN: Record<string, Size[]> = {
  'Гостиная': [[36, 60], [36, 60], [72, 48, 'sliding_window'], [30, 30, 'picture']],
  'Кухня': [[36, 36], [48, 24, 'transom'], [36, 80, 'single_door']],
  'Главная спальня': [[60, 48, 'casement_double'], [24, 48], [72, 80, 'sliding_door']],
};
const MANY: Record<string, Size[]> = {
  ...TEN,
  'Кабинет': [[36, 54], [36, 54], [36, 54], [96, 60, 'panoramic']],
  'Столовая': [[72, 60, 'casement_double'], [30, 60], [30, 60], [36, 80, 'french_door_single']],
  'Ванная': [[24, 24, 'picture'], [24, 36]],
  'Лестница': [[36, 72, 'picture'], [36, 72, 'picture'], [48, 96, 'picture'], [48, 48, 'picture'], [60, 24, 'transom', 2], [30, 48]],
};

const mm = (inches: number) => Math.round(inches * 2540) / 100;
function order(id: string, number: string, rooms: Record<string, Size[]>) {
  return {
    id, number, clientId: 'sizes-client', status: 'measurement_scheduled', title: 'QA', address: '1 Test St, Los Angeles, CA',
    createdAt: new Date().toISOString(), serviceType: 'solar_film', paid: 0, payments: [], installerIds: [], extraExpenses: [], extraServices: [], timeline: [],
    measurements: {rooms: Object.entries(rooms).map(([name, sizes], room) => ({
      id: `${id}-room-${room}`, name, windows: sizes.map(([width, height, winType = 'single_hung', qty = 1], index) => ({
        id: `${id}-w-${room}-${index}`, name: `Окно ${index + 1}`, width: mm(width), height: mm(height), actualWidth: mm(width), actualHeight: mm(height),
        qty, winType, measureScope: 'solar_film', measurementSource: 'CUSTOMER', panels: [],
      })),
    }))},
  };
}

// The picture is also printed into the job log as base64 lines, like the other browser checks do.
async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 72});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

/** What of the window is really in sight: whole cards, the two fields, and whether anything sticks out sideways. */
const LAYOUT = `(() => {
  const root = document.querySelector('.manager-measure-modal');
  const seen = (node) => {
    const box = node.getBoundingClientRect();
    if (!box.width || box.left < -1 || box.top < -1 || box.right > innerWidth + 1 || box.bottom > innerHeight + 1) return false;
    const at = (x, y) => node.contains(document.elementFromPoint(x, y));
    return at(box.left + box.width / 2, box.top + 6) && at(box.left + box.width / 2, box.bottom - 6);
  };
  const cards = [...document.querySelectorAll('.mm-cs-win')];
  const wide = root ? [root, ...root.querySelectorAll('.mm-cs-head,.mm-cs-rooms,.mm-cs-entry,.mm-cs-windows,.mm-cs-foot')].filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => String(node.className)) : [];
  return {
    cards: cards.length, seen: cards.filter(seen).length,
    fields: ['mm-new-width', 'mm-new-height', 'mm-new-add'].filter((id) => { const node = document.getElementById(id); return node && seen(node); }).length,
    drawings: cards.filter((card) => card.querySelector('svg')).length,
    focus: document.activeElement ? document.activeElement.id : '', wide,
    box: root ? [root.getBoundingClientRect().width / innerWidth, root.getBoundingClientRect().height / innerHeight] : [],
  };
})()`;
/** The frame of the working CRM inside the new shell: does it cover the menu and the bars? */
const COVER = `(() => {
  const box = document.querySelector('.rp-crm-working-section.is-shown');
  if (!box) return null;
  const rect = box.getBoundingClientRect();
  const corners = [[4, 4], [innerWidth - 4, 4], [4, innerHeight - 4], [innerWidth - 4, innerHeight - 4]];
  return {full: box.hasAttribute('data-rp-full'), size: [rect.left, rect.top, rect.width, rect.height], covered: corners.every(([x, y]) => box.contains(document.elementFromPoint(x, y)))};
})()`;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const payload = structuredClone(original.payload) as any;
    payload.clients = [{id: 'sizes-client', name: 'Orchid Studio', phone: '+13105551700', email: '', createdAt: new Date().toISOString()}];
    payload.orders = [order('sizes-ten', 'QA-010', TEN), order('sizes-many', 'QA-024', MANY), order('sizes-empty', 'QA-000', {})];
    if (payload.settings) payload.settings.inputUnits = 'inches';
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const screens = [
      {device: 'desktop', viewport: {width: 1440, height: 900}},
      {device: 'phone', viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2},
    ];
    for (const {device, ...screen} of screens) for (const theme of ['light', 'emerald']) {
      const label = `${device}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({...screen, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce'});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The pictures only look: a save is answered here and never reaches the workspace.
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      const open = async (id: string) => {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const frame = page.frames().find((item: any) => item.url().includes('legacy-crm'));
          if (frame && await frame.evaluate('typeof db !== "undefined" && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false)) {
            await page.waitForTimeout(2_000);
            await frame.evaluate(`openManagerMeasureModal('${id}')`);
            await frame.locator('.manager-measure-modal').waitFor({state: 'visible', timeout: 15_000});
            await page.waitForTimeout(700);
            return frame;
          }
          await page.waitForTimeout(500);
        }
        throw new Error(`${id} did not open`);
      };

      const check = (ok: boolean, text: string, seen: unknown) => { if (!ok) failures.push(`${label}: ${text} ${JSON.stringify(seen)}`); };
      const desktop = device === 'desktop';

      const ten = await open('sizes-ten');
      await shot(page, `ten-${label}`);
      const look = await ten.evaluate(LAYOUT) as any;
      const cover = await page.evaluate(COVER) as any;
      const dim = await dimTexts(ten, '.manager-measure-modal');
      report[`ten ${label}`] = {look, cover, dim};
      check(cover?.full && cover.covered, 'the window covers the menu and the bars', cover);
      check(look.box[0] > 0.99 && look.box[1] > 0.99, 'the window takes the whole screen', look.box);
      check(look.cards === 10 && look.drawings === 10, 'ten windows, each with a drawing', look);
      check(look.fields === 3, 'the fields for the next window are in sight', look);
      check(!desktop || look.seen === 10, 'all ten windows are in sight without scrolling', look);
      check(!desktop || look.focus === 'mm-new-width', 'the cursor stands in the width', look.focus);
      check(!look.wide.length, 'nothing sticks out sideways', look.wide);
      check(!dim.some((item: any) => item.ratio < 4.5), 'every text reads', dim);

      // One window with all its fields: beside the list on a computer, over it on a phone.
      await ten.locator('.mm-cs-win-open').nth(4).click();
      await page.waitForTimeout(500);
      await shot(page, `edit-${label}`);
      const editDim = await dimTexts(ten, '.mm-cs-panel');
      report[`edit ${label}`] = editDim;
      check(!editDim.some((item: any) => item.ratio < 4.5), 'every text of one window reads', editDim);
      await ten.locator('.mm-cs-panel [id^="mm-width-"]').fill('40');
      await ten.locator('.mm-cs-panel [id^="mm-width-"]').blur();
      await page.waitForTimeout(400);
      const corrected = await ten.locator('.mm-cs-win-open b').nth(4).textContent();
      check(/^40\D/.test(corrected || ''), 'a corrected width is on the card', corrected);
      await ten.locator('.mm-cs-panel-head button').click();
      await page.waitForTimeout(300);
      check(await ten.locator('.mm-cs-panel').count() === 0, '«Готово» closes one window', '');
      await ten.evaluate('closeModal()');
      await page.waitForTimeout(400);
      const closed = await page.evaluate(COVER) as any;
      check(closed && !closed.full && !closed.covered, 'the menu is back after closing', closed);

      const many = await open('sizes-many');
      await many.locator('#mm-new-width').fill('48');
      await many.locator('#mm-new-height').fill('72');
      await shot(page, `many-${label}`);
      const all = await many.evaluate(LAYOUT) as any;
      report[`many ${label}`] = all;
      check(all.cards === 24 && all.fields === 3 && (!desktop || all.seen >= 20), 'a large project is seen at once', all);

      // Width, Enter, height, Enter: the window is in the list and the cursor is back in the width.
      const empty = await open('sizes-empty');
      if (!desktop) await empty.locator('#mm-new-width').focus();
      else await page.waitForTimeout(200);
      for (const [width, height] of [['36', '60'], ['48.5', '72']]) {
        await page.keyboard.type(width);
        await page.keyboard.press('Enter');
        await page.keyboard.type(height);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(400);
      }
      const typed = await empty.evaluate(`({text: [...document.querySelectorAll('.mm-cs-win-open b')].map((node) => node.textContent), focus: document.activeElement.id, left: document.getElementById('mm-new-width').value, rooms: getOrder('sizes-empty').measurements.rooms.length, sizes: getOrder('sizes-empty').measurements.rooms[0]?.windows.map((w) => [Math.round(w.width), Math.round(w.height), w.sizePlaceholder ? 1 : 0])})`) as any;
      report[`typed ${label}`] = typed;
      check(typed.text.length === 2 && typed.focus === 'mm-new-width' && typed.left === '' && typed.rooms === 1, 'two windows typed from the keyboard', typed);
      check(JSON.stringify(typed.sizes) === JSON.stringify([[914, 1524, 0], [1232, 1829, 0]]), 'the typed sizes are kept', typed.sizes);
      if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
      await context.close();
    }
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'manager sizes window');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
