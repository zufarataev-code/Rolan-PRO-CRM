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
// typed at once, and ten and more windows are seen together. The same day: above, «окно, дверь, скайлайт», the type and
// the frame, «Добавить»; each window is one line with its width, height, film and «Эскиз»; the phone «пока не трогай».
// Checked on a large screen, a laptop and a phone, in both themes. The client, the address and the sizes here are invented.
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
function order(id: string, number: string, rooms: Record<string, Size[]>, extra: Record<string, unknown> = {}) {
  return {
    id, number, clientId: 'sizes-client', status: 'measurement_scheduled', title: 'QA', address: '1 Test St, Los Angeles, CA',
    createdAt: new Date().toISOString(), serviceType: 'solar_film', paid: 0, payments: [], installerIds: [], extraExpenses: [], extraServices: [], timeline: [],
    measurements: {rooms: Object.entries(rooms).map(([name, sizes], room) => ({
      id: `${id}-room-${room}`, name, windows: sizes.map(([width, height, winType = 'single_hung', qty = 1], index) => ({
        id: `${id}-w-${room}-${index}`, name: `Окно ${index + 1}`, width: mm(width), height: mm(height), actualWidth: mm(width), actualHeight: mm(height),
        qty, winType, measureScope: 'solar_film', measurementSource: 'CUSTOMER', panels: [],
      })),
    }))},
    ...extra,
  };
}
// The service names the film: «Magnetron» has no list of its own, the family comes from the catalog.
const MAGNETRON = {id: 'sizes-magnetron', name: 'Magnetron', direction: 'solar', pricePerSqft: 15, installerRatePerSqft: 3, filmIds: [], active: true};
const service = {offeringId: MAGNETRON.id, offeringIds: [MAGNETRON.id], filmPickedOnSite: true};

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
  const cards = [...document.querySelectorAll('.mm-cs-row:not(.mm-cs-row-head)')];
  const wide = root ? [root, ...root.querySelectorAll('.mm-cs-head,.mm-cs-entry,.mm-cs-table,.mm-cs-foot,.mm-cs-panel')].filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => String(node.className)) : [];
  return {
    cards: cards.length, seen: cards.filter(seen).length,
    fields: ['mm-new-width', 'mm-new-height', 'mm-new-add'].filter((id) => { const node = document.getElementById(id); return node && seen(node); }).length,
    drawings: root ? root.querySelectorAll('.mm-cs-body svg').length : 0,
    tall: root ? [...root.querySelectorAll('.mm-cs-entry input,.mm-cs-entry select,.mm-cs-row input,.mm-cs-row select')].filter((node) => node.getBoundingClientRect().height > 44).length : 0,
    scrolls: ((table) => !!table && table.scrollHeight > table.clientHeight + 1)(document.querySelector('.mm-cs-table')),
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
    payload.orders = [order('sizes-ten', 'QA-010', TEN, {measurementAt: new Date().toISOString()}), order('sizes-many', 'QA-026', MANY), order('sizes-empty', 'QA-000', {}),
      order('sizes-path', 'QA-003', {}, service), order('sizes-wait', 'QA-517', {}, {...service, filmPickedOnSite: false, filmChoicePending: true, status: 'new'})];
    payload.settings ||= {};
    payload.settings.serviceOfferings = [...(payload.settings.serviceOfferings || []), MAGNETRON];
    if (payload.settings) payload.settings.inputUnits = 'inches';
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const screens = [
      {device: 'desktop', viewport: {width: 1440, height: 900}},
      // A 1366 × 768 laptop, less the browser's own bars.
      {device: 'laptop', viewport: {width: 1366, height: 650}},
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
      // Outside map services answer «nothing found» here: dozens of project pages in a row must not load them.
      await context.route(/nominatim\.openstreetmap\.org|photon\.komoot\.io|router\.project-osrm\.org/, (route: any) => route.fulfill({json: route.request().url().includes('nominatim') ? [] : {features: [], routes: []}}));
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      const open = async (id: string, before = '') => {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const frame = page.frames().find((item: any) => item.url().includes('legacy-crm'));
          if (frame && await frame.evaluate('typeof db !== "undefined" && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot") && !document.getElementById("app").inert').catch(() => false)) {
            await page.waitForTimeout(2_000);
            await frame.evaluate(`${before} openManagerMeasureModal('${id}')`);
            await frame.locator('.manager-measure-modal').waitFor({state: 'visible', timeout: 15_000});
            await page.waitForTimeout(700);
            return frame;
          }
          await page.waitForTimeout(500);
        }
        throw new Error(`${id} did not open`);
      };

      const check = (ok: boolean, text: string, seen: unknown) => { if (!ok) failures.push(`${label}: ${text} ${JSON.stringify(seen)}`); };

      const measurer = "currentUser = ((user) => () => ({...user, role: 'measurer'}))(currentUser()); getOrder('sizes-ten').measurerId = currentUser().id;";
      const ten = await open('sizes-ten');
      if (device === 'phone') {
        await shot(page, `ten-${label}`);
        // The phone keeps the window it had.
        const old = await ten.evaluate(`({full: document.querySelectorAll('.mm-full,.mm-full-backdrop,.mm-client-sizes').length, header: document.querySelectorAll('.manager-measure-modal .manager-measure-header').length, rooms: document.querySelectorAll('.manager-room-tab').length})`) as any;
        const bars = await page.evaluate(COVER) as any;
        report[`ten ${label}`] = {old, bars};
        check(old.full === 0 && old.header === 1 && old.rooms === 3 && !bars?.full, 'the phone keeps the window it had', {old, bars});
        await open('sizes-many');
        await shot(page, `many-${label}`);
        // The measurer's phone keeps its own module with the steps and «Поля».
        const module = await open('sizes-ten', measurer);
        await shot(page, `survey-${label}`);
        const kept = await module.evaluate(`({full: document.querySelectorAll('.mm-full,.mm-client-sizes').length, header: document.querySelectorAll('.manager-measure-header').length, steps: document.querySelectorAll('.manager-measure-progress').length, fields: document.querySelectorAll('.mm-fields-bar').length})`) as any;
        check(kept.full === 0 && kept.header === 1 && kept.steps === 1 && kept.fields === 1, "the measurer's phone keeps the window it had", kept);
        if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
        await context.close();
        continue;
      }
      // The film: one of four kinds, the manufacturer, the film. Then a single line, and the place goes to the windows.
      const steps = () => ten.evaluate(`[...document.querySelectorAll('.mm-cs-setup .film-steps-group')].map((group) => [group.getAttribute('aria-label'), [...group.querySelectorAll('button')].map((node) => node.innerText.replace(/\\s+/g, ' ').trim())])`) as Promise<any>;
      const press = async (text: string) => {
        await ten.locator('.mm-cs-setup .film-steps button').filter({hasText: text}).first().click({timeout: 10_000});
        await page.waitForTimeout(300);
      };
      const kinds = await steps();
      check(JSON.stringify(kinds) === JSON.stringify([['Категория', ['Магнитронные', 'Керамические', 'Зеркальные', 'Другие']]]), 'the four kinds, each once', kinds);
      await press('Зеркальные');
      const makers = await steps();
      check(makers.length === 2 && makers[1][0] === 'Бренд' && makers[1][1][0] === 'Rolan PRO' && makers[1][1].includes('Madico'), 'the manufacturers that have mirror film', makers);
      await press('Rolan PRO');
      const mirrors = await steps();
      check(mirrors[2]?.[0] === 'Плёнка' && mirrors[2][1].length > 3 && mirrors[2][1].every((name: string) => /Prime Silver/.test(name) && !/Rolan PRO/.test(name)), 'the mirror films of Rolan PRO', mirrors);
      const pressed = await ten.evaluate(`[...document.querySelectorAll('.mm-cs-setup .film-steps button')].map((node) => [node.getAttribute('aria-pressed'), getComputedStyle(node).boxShadow.includes('0px 0px 0px 2px'), Math.round(node.getBoundingClientRect().height)])`) as any[];
      check(pressed.filter((item) => item[0] === 'true').length === 2 && pressed.every((item) => (item[0] === 'true') === item[1] && item[2] === pressed[0][2]), 'the chosen kind and brand are ringed, all buttons one height', pressed);
      await shot(page, `film-${label}`);
      const picking = await ten.evaluate(LAYOUT) as any;
      const pickingDim = await dimTexts(ten, '.mm-cs-head');
      check(picking.fields === 3 && !picking.wide.length, 'the size fields stay in sight while a film is picked', picking);
      check(!pickingDim.some((item: any) => item.ratio < 4.5), 'every text of the film steps reads', pickingDim);
      await press('Магнитронные');
      const magnetron = await steps();
      check(magnetron.length === 2 && magnetron[1][0] === 'Плёнка' && magnetron[1][1].length === 5, 'one manufacturer: straight to its films', magnetron);
      await press('SP 35');
      const chosen = await ten.evaluate(`({line: document.querySelector('.mm-cs-setup .film-chosen')?.innerText.replace(/\\s+/g, ' ').trim(), steps: document.querySelectorAll('.mm-cs-setup .film-steps').length, films: getOrder('sizes-ten').measurements.rooms.flatMap((room) => room.windows.map((w) => w.catalogId)), again: (document.querySelector('.manager-measure-modal').innerText.match(/Солнцезащитн/g) || []).length})`) as any;
      report[`film ${label}`] = {kinds, makers, mirrors, magnetron, chosen, picking};
      check(/^Магнитронные · Rolan PRO .*SP 35 Изменить$/.test(chosen.line || '') && chosen.steps === 0, 'the film is one line after the choice', chosen);
      check(new Set(chosen.films).size === 1 && !!chosen.films[0], 'the film is in all ten windows', chosen.films);
      check(chosen.again === 1, 'the direction is said once', chosen.again);
      await ten.locator('#mm-new-width').focus();
      await shot(page, `ten-${label}`);
      const look = await ten.evaluate(LAYOUT) as any;
      const cover = await page.evaluate(COVER) as any;
      const dim = await dimTexts(ten, '.manager-measure-modal');
      report[`ten ${label}`] = {look, cover, dim};
      check(cover?.full && cover.covered, 'the window covers the menu and the bars', cover);
      check(look.box[0] > 0.99 && look.box[1] > 0.99, 'the window takes the whole screen', look.box);
      check(look.cards === 10 && look.drawings === 0 && look.tall === 0, 'ten windows, one line each, no drawings and no tall fields', look);
      check(look.fields === 3, 'the fields for the next window are in sight', look);
      check(look.seen === 10 && !look.scrolls, 'all ten windows are in sight without scrolling', look);
      check(look.focus === 'mm-new-width', 'the cursor stands in the width', look.focus);
      check(!look.wide.length, 'nothing sticks out sideways', look.wide);
      check(!dim.some((item: any) => item.ratio < 4.5), 'every text reads', dim);

      const above = await ten.evaluate(`({kinds: [...document.querySelectorAll('.mm-cs-kinds button')].map((node) => node.innerText.trim()), type: document.querySelectorAll('#mm-new-type option').length, frame: document.querySelectorAll('#mm-new-frame option').length})`) as any;
      check(JSON.stringify(above.kinds.slice(0, 3)) === JSON.stringify(['Окно', 'Дверь', 'Скайлайт']) && above.type > 3 && above.frame > 1, 'above the sizes: window, door, skylight, the type and the frame', above);

      // «Эскиз» shows one drawing under its line; the work order draws them all.
      await ten.locator('.mm-cs-row:not(.mm-cs-row-head) button', {hasText: 'Эскиз'}).nth(2).click();
      await page.waitForTimeout(400);
      const sketch = await ten.evaluate(`({drawings: document.querySelectorAll('.mm-cs-body svg').length, order: (renderWorkOrderHtml(getOrder('sizes-ten')).match(/<svg/g) || []).length})`) as any;
      await shot(page, `sketch-${label}`);
      check(sketch.drawings === 1 && sketch.order >= 10, '«Эскиз» shows one drawing, the work order all ten', sketch);
      await ten.locator('.mm-cs-row:not(.mm-cs-row-head) button', {hasText: 'Эскиз'}).nth(2).click();
      await page.waitForTimeout(300);

      // A size is corrected in the line itself; the rest of one window opens beside the list.
      const width = ten.locator('.mm-cs-row [id^="mm-width-"]').nth(4);
      // A redraw from elsewhere while the number is being typed does not lose it.
      await width.click();
      await width.press('ControlOrMeta+a');
      await page.keyboard.type('4');
      await ten.evaluate("state._mmLastAdded = 'x'; refreshManagerMeasureModal('sizes-ten')");
      await page.waitForTimeout(300);
      await page.keyboard.press('End');
      await page.keyboard.type('0');
      await page.waitForTimeout(100);
      await ten.evaluate("state._mmLastAdded = ''; refreshManagerMeasureModal('sizes-ten')");
      await page.waitForTimeout(300);
      await width.blur();
      await page.waitForTimeout(400);
      const corrected = await ten.evaluate("Math.round(getOrder('sizes-ten').measurements.rooms[1].windows[0].width)");
      check(corrected === 1016, 'a width corrected in the line is kept', corrected);
      await ten.locator('.mm-cs-row:not(.mm-cs-row-head) button', {hasText: 'Ещё'}).nth(4).click();
      await page.waitForTimeout(500);
      await shot(page, `edit-${label}`);
      const editDim = await dimTexts(ten, '.mm-cs-panel');
      report[`edit ${label}`] = {editDim, above, sketch};
      check(await ten.locator('.mm-cs-panel').count() === 1, '«Ещё» opens the rest of one window', '');
      check(!editDim.some((item: any) => item.ratio < 4.5), 'every text of one window reads', editDim);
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
      check(all.cards === 26 && all.fields === 3 && all.seen >= 10 && all.scrolls && !all.wide.length, 'a large project: ten and more lines in sight, the rest by scrolling, the fields stay', all);

      // Width, Enter, height, Enter: the window is in the list and the cursor is back in the width. Ten times in a
      // row, and all ten with the fields for the eleventh are on one screen.
      const empty = await open('sizes-empty');
      for (const [width, height] of [['36', '60'], ['48 1/2', '72'], ['30', '30'], ['72', '48'], ['24', '36'], ['36', '80'], ['60', '48'], ['96', '60'], ['30', '54'], ['40', '40']]) {
        await page.keyboard.type(width);
        await page.keyboard.press('Enter');
        await page.keyboard.type(height);
        await page.keyboard.press('Enter');
      }
      await page.keyboard.type('48');
      await page.keyboard.press('Enter');
      await page.keyboard.type('84');
      await page.waitForTimeout(300);
      await shot(page, `typed-${label}`);
      const typed = await empty.evaluate(`({left: document.getElementById('mm-new-width').value, rooms: getOrder('sizes-empty').measurements.rooms.length, sizes: getOrder('sizes-empty').measurements.rooms[0]?.windows.map((w) => [Math.round(w.width), Math.round(w.height), w.sizePlaceholder ? 1 : 0])})`) as any;
      const after = await empty.evaluate(LAYOUT) as any;
      report[`typed ${label}`] = {typed, after};
      check(typed.rooms === 1 && typed.left === '48' && after.focus === 'mm-new-height', 'the next size is being typed', {typed, focus: after.focus});
      check(after.cards === 10 && after.seen === 10 && after.fields === 3, 'ten typed windows and the next fields are on one screen', after);
      check(JSON.stringify(typed.sizes?.slice(0, 2)) === JSON.stringify([[914, 1524, 0], [1232, 1829, 0]]), 'the typed sizes are kept', typed.sizes);
      // Typed without a pause: a redraw a frame late lost digits (96 became 6) and whole windows.
      const inches = () => empty.evaluate(`getOrder('sizes-empty').measurements.rooms.flatMap((room) => room.windows.map((w) => [w.width, w.height].map((side) => Math.round(side / 2.54) / 10).join('x')))`) as Promise<string[]>;
      const all10 = ['36x60', '48.5x72', '30x30', '72x48', '24x36', '36x80', '60x48', '96x60', '30x54', '40x40'];
      check(JSON.stringify(await inches()) === JSON.stringify(all10), 'ten sizes typed without a pause are there digit for digit', await inches());
      await page.keyboard.press('Enter');
      // A deleted window leaves the cursor in the width: the next size is typed at once.
      await empty.locator('.mm-cs-row-del').nth(5).click();
      await page.waitForTimeout(300);
      for (const key of ['50', 'Enter', '51', 'Enter']) await (key === 'Enter' ? page.keyboard.press(key) : page.keyboard.type(key));
      await page.waitForTimeout(300);
      check(JSON.stringify(await inches()) === JSON.stringify([...all10.filter((_, index) => index !== 5), '48x84', '50x51']), 'after a deletion the next size is typed at once', await inches());
      // The save badge or a new lead redraws the page between two digits: nothing typed is lost.
      const redraw = async () => { await empty.evaluate("__lastRenderedHtml = ''; renderNow()"); await page.waitForTimeout(60); };
      for (const [width, height] of [['96', '72'], ['72', '31']]) {
        for (const digits of [width, height]) { await page.keyboard.type(digits[0]); await redraw(); await page.keyboard.type(digits[1]); await redraw(); await page.keyboard.press('Enter'); }
      }
      await page.waitForTimeout(300);
      check(JSON.stringify((await inches()).slice(-2)) === JSON.stringify(['96x72', '72x31']), 'a redraw between two digits loses none', await inches());

      // The manager's own path, by the service Magnetron: three windows from the keyboard, a door, close, open again.
      const manager = "currentUser = ((user) => () => ({...user, role: 'manager'}))(currentUser()); for (const o of db.orders) o.managerId = currentUser().id;";
      const real = label === 'desktop-light'; // once with a real save, read back from the server
      if (real) await page.unroute('**/api/v1/legacy-crm/state').catch(() => undefined);
      if (real) await context.unroute('**/api/v1/legacy-crm/state');
      let path = await open('sizes-path', manager);
      const setup = await path.evaluate(`[...document.querySelectorAll('.mm-cs-setup .film-steps-group')].map((group) => [group.getAttribute('aria-label'), [...group.querySelectorAll('button')].map((node) => node.innerText.replace(/\\s+/g, ' ').trim())])`) as any;
      check(setup.length === 1 && setup[0][0] === 'Плёнка' && setup[0][1].length === 5 && setup[0][1].every((name: string) => /SP/.test(name)), 'the service Magnetron goes straight to its films', setup);
      const type = async (sizes: string[][]) => { for (const [w, h] of sizes) { await page.keyboard.type(w); await page.keyboard.press('Enter'); await page.keyboard.type(h); await page.keyboard.press('Enter'); await page.waitForTimeout(300); } };
      await type([['36', '60'], ['48', '72'], ['30', '30']]);
      await path.locator('.mm-cs-kinds button', {hasText: 'Дверь'}).click();
      await page.waitForTimeout(300);
      await path.locator('#mm-new-width').focus();
      await type([['36', '80']]);
      const rowFilms = await path.evaluate(`[...document.querySelector('.mm-cs-row [id^="mm-film-"]').options].map((option) => option.text)`) as string[];
      check(rowFilms.filter((name) => /SP/.test(name)).length === 5 && !rowFilms.some((name) => /Silver|Grand Span/.test(name)), 'the film list of a line follows the service', rowFilms);
      await path.locator('.mm-cs-setup .film-steps button', {hasText: 'SP 35'}).first().click();
      await page.waitForTimeout(400);
      const done = await path.evaluate(LAYOUT) as any;
      await shot(page, `path-${label}`);
      check(done.cards === 4 && done.seen === 4, 'three windows and a door', done);
      const KEPT = `getOrder('sizes-path').measurements.rooms.flatMap((room) => room.windows.map((w) => [Math.round(w.width), Math.round(w.height), w.objectKind, !!w.catalogId, w.offeringId, w.sizePlaceholder ? 1 : 0]))`;
      await path.locator('.mm-cs-actions button', {hasText: 'Закрыть'}).click();
      if (real) { await page.waitForTimeout(4_000); path = await open('sizes-path', manager); }
      else { await path.evaluate("openManagerMeasureModal('sizes-path')"); await page.waitForTimeout(500); }
      const kept = await path.evaluate(KEPT) as any[];
      const again = await path.evaluate(LAYOUT) as any;
      report[`path ${label}`] = {setup, rowFilms, done, kept, again};
      check(JSON.stringify(kept.map((item) => item.slice(0, 3))) === JSON.stringify([[914, 1524, 'window'], [1219, 1829, 'window'], [762, 762, 'window'], [914, 2032, 'door']]) && kept.every((item) => item[3] && item[4] === MAGNETRON.id && !item[5]), 'closed and opened again: the same four with film and service', kept);
      check(again.cards === 4, 'the four lines are back', again);

      // «Плёнку определит замер»: the same button opens the visit, without «Внести размеры сейчас».
      const visit = await (async () => {
        const frame = await open('sizes-path', manager);
        await frame.evaluate("closeModal(); openManagerMeasureModal('sizes-wait')");
        await page.waitForTimeout(500);
        return frame;
      })();
      const booking = `({text: document.querySelector('.modal-content')?.innerText || '', when: !!document.getElementById('msch-measurer'), sizes: document.querySelectorAll('.mm-client-sizes').length})`;
      const asked = await visit.evaluate(booking) as any;
      await shot(page, `visit-${label}`);
      check(asked.when && !asked.sizes && !/Внести размеры сейчас/.test(asked.text) && /Плёнка уже известна/.test(asked.text), 'film at the measurement: only the visit is offered', asked);
      await visit.locator('[data-film-on-measure] button').click();
      await page.waitForTimeout(500);
      check(await visit.locator('.mm-client-sizes').count() === 1, '«Плёнка уже известна» opens the sizes', '');

      // The measurer gets the same screen: the title, the exact sizes, the on-site fields on «Ещё» and the last button differ.
      const survey = await open('sizes-ten', measurer);
      await shot(page, `survey-${label}`);
      const FACE = `(() => { const root = document.querySelector('.manager-measure-modal'); return {
        face: root.dataset.measureFace, title: root.querySelector('.mm-cs-kicker')?.textContent, old: root.querySelectorAll('.manager-measure-header,.manager-room-tab,.manager-measure-progress,.mm-fields-bar').length,
        buttons: [...root.querySelectorAll('.mm-cs-foot > button')].map((node) => node.innerText.trim()), visit: [...root.querySelectorAll('.mm-cs-titlebar .mm-cs-visit > button')].map((node) => node.innerText.trim()), more: root.querySelector('.mm-cs-row [aria-expanded][title*="Осталось"]')?.innerText || '',
        rows: new Set([...root.querySelectorAll('.mm-cs-foot > button')].map((node) => Math.round(node.getBoundingClientRect().top + node.getBoundingClientRect().height / 2))).size,
        foot: root.querySelector('.mm-cs-foot').getBoundingClientRect().height,
      }; })()`;
      const face = await survey.evaluate(FACE) as any;
      const same = await survey.evaluate(LAYOUT) as any;
      const moduleCover = await page.evaluate(COVER) as any;
      check(face.face === 'survey' && face.title === 'Замер объекта' && face.old === 0 && face.more === 'Ещё · 4' && face.foot <= 64 && face.rows === 1
        && ['Подтвердить точные размеры (10)', 'Сдать замер'].every((text) => face.buttons.some((name: string) => name.includes(text))) && face.buttons.length === 2
        && ['Выехал на объект', 'начал замер'].every((text) => face.visit.some((name: string) => name.includes(text))), "the measurer's screen: its title and its buttons", face);
      check(same.cards === 10 && same.seen === 10 && same.drawings === 0 && !same.wide.length && same.box[0] > 0.99 && same.box[1] > 0.99 && moduleCover?.covered, 'the measurer sees all ten windows on the whole screen', {same, moduleCover});
      await survey.locator('.mm-cs-row').nth(1).getByText('Ещё', {exact: false}).click();
      await page.waitForTimeout(500);
      await shot(page, `survey-more-${label}`);
      const FIELDS = `(() => { const panel = document.querySelector('.mm-cs-panel'); const shown = (node) => !!node && node.getBoundingClientRect().height > 0; return {
        title: panel?.querySelector('b')?.textContent, glass: shown(panel?.querySelector('.manager-glass-chip')), selects: [...(panel?.querySelectorAll('.manager-window-technical select') || [])].filter(shown).length,
        removal: shown(panel?.querySelector('.manager-window-removal-check')), notes: shown(panel?.querySelector('.manager-window-notes textarea')), photo: [...(panel?.querySelectorAll('.manager-window-notes button') || [])].filter(shown).length,
        exact: /подтвердить точные/.test(panel?.innerText || ''), wide: !!panel && panel.scrollWidth > panel.clientWidth + 1,
      }; })()`;
      const fields = await survey.evaluate(FIELDS) as any;
      check(fields.glass && fields.selects === 3 && fields.removal && fields.notes && fields.photo === 2 && fields.exact && !fields.wide, 'the on-site fields of a window are on «Ещё»', fields);
      await survey.evaluate("getOrder('sizes-ten').measureVisit = {enRouteAt: new Date().toISOString()}; refreshManagerMeasureModal('sizes-ten')");
      await page.waitForTimeout(400);
      const surveyDim = [...await dimTexts(survey, '.mm-cs-panel'), ...(await dimTexts(survey, '.mm-cs-visit')).filter((item: any) => /chip/.test(item.where))];
      // Sizes already on the order keep the visit bar off this screen. The window itself still has to read.
      check(!surveyDim.some((item: any) => item.ratio < 4.5), "every text of the measurer's window and of the visit reads", surveyDim);
      await survey.locator('.mm-cs-panel .manager-window-technical select').nth(0).selectOption('S');
      await page.waitForTimeout(600);
      const left = await survey.locator('.mm-cs-row').nth(1).locator('[title*="Осталось"]').innerText();
      check(left === 'Ещё · 3', 'a filled field is counted at once', left);
      await survey.locator('.mm-cs-panel-head button', {hasText: 'Следующее'}).click();
      await page.waitForTimeout(400);
      const following = await survey.evaluate(FIELDS) as any;
      check(following.title !== fields.title && following.glass, '«Следующее» opens the next window', following);
      await survey.locator('.mm-cs-panel-head button', {hasText: 'Готово'}).click();
      await page.waitForTimeout(400);
      await survey.locator('.manager-measure-finish').click();
      await page.waitForTimeout(400);
      const refused = await survey.evaluate(`({text: document.getElementById('mm-finish-issues').innerText, open: !!document.querySelector('.mm-client-sizes')})`) as any;
      check(refused.open && /Чтобы сдать замер/.test(refused.text) && /тип стекла/.test(refused.text), 'an unfinished measurement says what is missing', refused);
      report[`survey ${label}`] = {face, same, moduleCover, fields, left, following: following.title, refused: refused.text.slice(0, 300)};
      if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
      await context.close();
      // The one real save is undone for the next screen.
      if (real) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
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
