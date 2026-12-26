import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26, about the full view of a project on a computer: «меня смущает компактность, не вмещаются все
// поля». Opens the full view of made-up projects at the owner's window size and on a laptop in both themes, counts
// what is on the first screen, checks that no control is lost, that nothing sticks out sideways, and measures every
// text against what really lies behind it. A save is answered here and never reaches the database.
const OUT = 'test-results/project-full-view';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const FILLED = 'full-view-filled', FRESH = 'full-view-fresh';

function withFixtures(payload: any) {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const owner = payload.users.find((user: any) => user.role === 'owner').id;
  const film = (payload.catalog || [])[0]?.id;
  const window = (id: string, name: string, width: number, height: number, qty = 1) => ({id, name, measureScope: 'solar_film', winType: 'single_hung', width, height, qty, pricePerSqft: 14, catalogId: film});
  const order = (id: string, number: string, clientId: string, address: string, extra: any = {}) => ({
    id, number, clientId, address, status: 'new', createdAt: day(-3), managerId: owner, serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [],
    timeline: [{at: day(-3), key: 'created', by: owner}], comment: '', paid: 0, measurements: {rooms: []}, ...extra,
  });
  return {
    ...payload,
    users: [...payload.users, ...[1, 2].map((n) => ({id: `full-view-i${n}`, name: `Монтажник Тестовый ${n}`, role: 'installer', active: true, phone: ''}))],
    clients: [...(payload.clients || []),
      {id: 'full-view-c1', name: 'Анна Тестова', phone: '+13105550101', email: 'anna@example.com', source: 'google', createdAt: day(-60), address: '100 Test Street, Los Angeles, CA 90017'},
      {id: 'full-view-c2', name: 'Борис Пример', phone: '+13105550102', email: '', source: 'google', createdAt: day(-3), address: '200 Sample Avenue, Burbank, CA 91502'}],
    orders: [...(payload.orders || []),
      order(FILLED, 'R-TEST-514', 'full-view-c1', '100 Test Street, Los Angeles, CA 90017', {
        status: 'measurement_done', measurementAt: day(-2), installerIds: ['full-view-i1', 'full-view-i2'], paid: 400,
        measurements: {rooms: [
          {id: 'r1', name: 'Гостиная', windows: [window('w1', 'Окно 1', 914, 1524, 2), window('w2', 'Окно 2', 1219, 1524), window('w3', 'Дверь', 813, 2032)]},
          {id: 'r2', name: 'Спальня', windows: [window('w4', 'Окно 1', 1219, 1219), window('w5', 'Окно 2', 610, 1219, 2)]}]},
        extraServices: [{id: 's1', type: 'washing', qty: 1, price: 80, cost: 20}, {id: 's2', type: 'removal', qty: 1, price: 150, cost: 40}],
        extraExpenses: [{id: 'e1', type: 'gas', label: 'Выезд на объект', amount: 35}, {id: 'e2', type: 'consumables', label: 'Лезвия и раствор', amount: 18}],
        timeline: [{at: day(-3), key: 'created', by: owner}, {at: day(-2.5), key: 'measurement_scheduled', by: owner}, {at: day(-2), key: 'measurement_done', by: owner, note: 'Пять окон, доступ свободный'}]}),
      order(FRESH, 'R-TEST-515', 'full-view-c2', '200 Sample Avenue, Burbank, CA 91502')],
  };
}

type Rgb = [number, number, number];
function luminance([r, g, b]: Rgb) {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a: Rgb, b: Rgb) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** What the first screen holds. Strings: tsx adds helpers to functions. */
const COUNT = `(() => {
  const root = document.querySelector('.app-content') || document.body;
  const shown = (el) => el.checkVisibility() && el.getBoundingClientRect().width > 1 && el.getBoundingClientRect().height > 1;
  const inside = (el) => { const box = el.getBoundingClientRect(); return shown(el) && box.top >= 0 && box.left >= 0 && box.bottom <= innerHeight && box.right <= innerWidth; };
  const controls = [...root.querySelectorAll('input, select, textarea, button, a[href]')].filter(shown);
  const blocks = [...root.querySelectorAll('.card > h3, .card > .flex h3, .order-passport h2, .order-passport-side-title, .order-command-section-title')].filter(shown);
  const name = (el) => el.textContent.replace(/\\s+/g, ' ').trim();
  const wide = [...root.querySelectorAll('.card, .card *')].filter((el) => shown(el) && el.getBoundingClientRect().right > innerWidth + 1).map((el) => el.className || el.tagName);
  // A button whose words go over its edge, or over two lines where they are short.
  const broken = controls.filter((el) => el.matches('button, a') && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'hidden').map(name);
  const tall = [...root.children].reduce((bottom, el) => Math.max(bottom, el.getBoundingClientRect().bottom), 0);
  const scroller = [document.scrollingElement, ...document.querySelectorAll('main, .app-content, .app-shell')].reduce((most, el) => Math.max(most, el.scrollHeight), 0);
  return {width: innerWidth, height: innerHeight, controls: controls.length, controlsSeen: controls.filter(inside).length, blocks: blocks.map(name), blocksSeen: blocks.filter(inside).map(name), wide: [...new Set(wide)], broken, screens: Math.round(Math.max(tall, scroller) / innerHeight * 10) / 10};
})()`;
/** Blocks on the first screen without scrolling. Before 2026-12-26: 7, 7, 6 and 6. */
const BLOCKS_SEEN: Record<string, number> = {'filled-1920': 10, 'fresh-1920': 11, 'filled-1440': 7, 'fresh-1440': 9};
const TEXTS = `(() => {
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const plain = (value) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const root = document.querySelector('.app-content') || document.body, out = [];
  const off = (el) => el.closest('[disabled], .disabled') || !el.checkVisibility();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode.textContent.trim(), el = walker.currentNode.parentElement;
    if (!/[\\p{L}\\d]/u.test(text) || off(el) || el.closest('select, textarea, script, style')) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    // A line cut off by the edge of the scrolling area is not on the picture.
    const seen = (box) => { const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2); return hit && (hit.contains(el) || el.contains(hit)) && hit !== document.body && !hit.matches('.app-main, .app-shell'); };
    for (const box of range.getClientRects()) if (box.width > 2 && box.bottom < innerHeight && seen(box)) out.push({text: text.slice(0, 40), color: plain(getComputedStyle(el).webkitTextFillColor), x: box.left, y: box.top, w: box.width, h: box.height});
  }
  for (const el of root.querySelectorAll('input:not([type=checkbox]), select, textarea')) {
    if (off(el) || !el.value) continue;
    const box = el.getBoundingClientRect();
    if (box.bottom < innerHeight && box.width > 24) out.push({text: 'поле ' + String(el.value).slice(0, 30), color: plain(getComputedStyle(el).webkitTextFillColor), x: box.left + 6, y: box.top + box.height / 2 - 5, w: Math.max(4, box.width / 2 - 10), h: 10});
  }
  return out;
})()`;
const HIDE = `document.querySelectorAll('.app-content *').forEach((el) => { for (const name of ['color', '-webkit-text-fill-color']) el.style.setProperty(name, 'transparent', 'important'); el.style.setProperty('transition', 'none', 'important'); })`;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const ownerCard = ((original?.payload as any)?.users || []).find((user: any) => user.role === 'owner');
  assert.ok(original && ownerCard, 'the test workspace has no owner card');
  const failures: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [ownerCard.id]}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withFixtures(structuredClone(original.payload)), revision: {increment: 1}}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [theme, width, height] of [['light', 1920, 960], ['emerald', 1920, 960], ['light', 1440, 820], ['emerald', 1440, 820], ['light', 390, 844]] as const) {
      const phone = width < 500;
      const look = `${width}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width, height}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
      page.on('dialog', (dialog: any) => { failures.push(`${look}: a message «${dialog.message()}»`); dialog.dismiss().catch(() => {}); });

      const shot = async (name: string) => {
        await page.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await page.screenshot({path, type: 'jpeg', quality: 80});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const data = (await readFile(path)).toString('base64');
        console.log(`@@SHOT ${name}-${look} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${look} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const crm = async () => {
        await page.locator('.rp-crm-working-skeleton').first().waitFor({state: 'hidden', timeout: 45_000});
        for (let i = 0; i < 120; i += 1) {
          for (const frame of page.frames()) {
            if (frame !== page.mainFrame() && await frame.evaluate('typeof state !== "undefined" && typeof db !== "undefined" && Boolean(db.orders?.length) && Boolean(document.querySelector(".app-shell"))').catch(() => false)) return frame;
          }
          await page.waitForTimeout(250);
        }
        throw new Error(`${look}: the CRM frame did not draw`);
      };

      for (const id of phone ? [FILLED] : [FILLED, FRESH]) {
        const name = id === FILLED ? 'filled' : 'fresh';
        await page.setViewportSize({width, height});
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        const frame = await crm();
        await frame.locator('.order-clean-topbar').first().waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(800);
        if (!phone) await shot(`${name}-usual`);
        await frame.evaluate('state.orderClassicMode = true; render();');
        await frame.locator('.order-passport').first().waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(600);
        const quiet = await frame.evaluate(COUNT) as any;
        if (!phone) await shot(`${name}-full`);
        // The panel «Автосвязь» open, as on the owner's picture.
        await frame.evaluate(`toggleOrderCommunicationHub('${id}')`);
        await page.waitForTimeout(500);
        const seen = await frame.evaluate(COUNT) as any;
        await shot(`${name}-full-talk`);
        for (const [mode, now] of [['closed', quiet], ['open', seen]]) console.log(`@@SEEN ${name}-${look} panel ${mode}: ${now.width}x${now.height}, blocks ${now.blocksSeen.length}/${now.blocks.length}, controls ${now.controlsSeen}/${now.controls}, screens ${now.screens}, seen: ${now.blocksSeen.join(' | ')}`);
        // Nothing is lost: the same number of fields and buttons as before the page was made compact.
        // «Перезвонить» in the client block (#925) is the one that came after that.
        const all = phone ? 92 : id === FILLED ? 142 : 48;
        if (seen.controls !== all) failures.push(`${name}-${look}: ${seen.controls} fields and buttons, there were ${all}`);
        const least = phone ? 0 : BLOCKS_SEEN[`${name}-${width}`];
        if (quiet.blocksSeen.length < least) failures.push(`${name}-${look}: ${quiet.blocksSeen.length} blocks on one screen, expected ${least}`);
        if (seen.wide.length) failures.push(`${name}-${look}: goes over the right edge: ${seen.wide.slice(0, 5).join(', ')}`);
        if (phone) continue;
        if (seen.broken.length) failures.push(`${name}-${look}: words go over the edge of a button: ${seen.broken.join(' | ')}`);
        const hide = await frame.evaluate(`(() => { const button = [...document.querySelectorAll('button')].find((el) => el.textContent.trim() === 'Скрыть'); const range = document.createRange(); range.selectNodeContents(button); return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size; })()`);
        if (hide !== 1) failures.push(`${name}-${look}: «Скрыть» stands on ${hide} lines`);

        // A list so narrow that only its arrow is seen says nothing: the type of a service, the film of a window.
        const narrow = await frame.evaluate(`[...document.querySelectorAll('.order-full-view .card select')].filter((el) => el.checkVisibility() && el.offsetWidth < 86).map((el) => (el.selectedOptions[0]?.text || '') + ' ' + el.offsetWidth + 'px')`) as string[];
        if (narrow.length) failures.push(`${name}-${look}: lists too narrow to read: ${narrow.join(' | ')}`);

        // The whole page at once, to look at and to measure.
        await page.setViewportSize({width, height: 3600});
        await page.waitForTimeout(500);
        if (id === FILLED) await shot(`${name}-whole`);
        const texts = await frame.evaluate(TEXTS) as any[];
        await frame.evaluate(HIDE);
        await page.waitForTimeout(200);
        const home = await (await frame.frameElement()).boundingBox();
        const {data, info} = await sharp(await page.screenshot({type: 'png'})).removeAlpha().raw().toBuffer({resolveWithObject: true});
        const pixel = (x: number, y: number): Rgb => {
          const i = (Math.min(info.height - 1, Math.max(0, Math.round(y + home!.y))) * info.width + Math.min(info.width - 1, Math.max(0, Math.round(x + home!.x)))) * 3;
          return [data[i], data[i + 1], data[i + 2]];
        };
        const measured = texts.map((item) => {
          let worst = 99;
          for (let x = item.x; x <= item.x + item.w; x += 2) for (let y = item.y + 2; y < item.y + item.h - 2; y += 2) worst = Math.min(worst, ratio(item.color, pixel(x, y)));
          return {text: item.text, ratio: Math.round(worst * 100) / 100};
        }).sort((a, b) => a.ratio - b.ratio);
        console.log(`@@MEASURE ${name}-${look} texts=${measured.length} lowest: ${measured.slice(0, 12).map((item) => `${item.ratio} «${item.text}»`).join(' | ')}`);
        for (const item of measured) if (item.ratio < 4.5) failures.push(`${name}-${look}: «${item.text}» is ${item.ratio}:1`);
      }
      await context.close();
    }
    if (failures.length) throw new Error(`Full view of a project:\n${[...new Set(failures)].join('\n')}`);
    console.log('Full view of a project: all looks passed');
  } finally {
    await browser?.close();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password, legacy_user_ids: owner.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
