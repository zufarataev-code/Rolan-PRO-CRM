import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {openProjectPanel} from './project-page';

// Owner, 2026-12-26: inside a project the manager sees every size in one clear list and downloads it; the same sheet
// is attached for the client when needed. Signed in as a manager, on a computer and a phone, in both themes: the list
// opens from the project card, the Excel file downloads, and the client sheet is in English with no prices.
// The client and the windows here are invented.
const OUT = 'test-results/project-sizes';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ORDER = 'sizes-demo';
const WORK = 'sizes-work';
const mm = (inches: number) => Math.round(inches * 2540) / 100;
const MONEY = /\$|себестоимост|монтажник|силикон|cost|silicone/i;

// The picture is also printed into the job log as base64 lines, like the other browser checks do.
async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 70});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

function project(managerId: string | null) {
  const now = new Date().toISOString();
  const win = (id: string, name: string, width: number, height: number, extra = {}) => ({id, name, measureScope: 'solar_film', width: mm(width), height: mm(height), qty: 1, pricePerSqft: 14, filmType: 'Solar 20', ...extra});
  return {
    id: ORDER, number: 'QA-SIZES', clientId: 'sizes-client', status: 'measurement_done', title: 'QA', address: '1 Test St, Los Angeles, CA', createdAt: now, ...(managerId ? {managerId} : {}),
    serviceType: 'solar_film', paid: 0, payments: [], installerIds: [], extraExpenses: [], timeline: [], measurementAt: now, measurementDoneAt: now, kpHideSizes: true,
    extraServices: [{id: 'sizes-silicone', label: 'Силикон', smartRole: 'silicone', serviceType: 'solar_film', qty: 1, unitPrice: 90, price: 90}],
    measurements: {rooms: [
      {id: 'sizes-r1', name: 'Гостиная', windows: [win('sizes-w1', 'Окно у входа', 36, 72), win('sizes-w2', 'Окно 2', 36, 72)]},
      {id: 'sizes-r2', name: 'Спальня', windows: [win('sizes-w3', 'Окно 3', 24, 48, {qty: 2})]},
    ]},
  };
}

/** Film from a roll in one room and smart film, which the factory cuts, in another. */
function workProject(managerId: string | null) {
  const base = project(managerId);
  const smart = (id: string, name: string) => ({id, name, measureScope: 'smart_film', width: mm(42), height: mm(96), qty: 1, pricePerSqft: 40});
  return {...base, id: WORK, number: 'QA-WORK', measurements: {rooms: [
    {...base.measurements.rooms[0], id: 'work-r1', windows: base.measurements.rooms[0].windows.map(win => ({...win, id: `work-${win.id}`}))},
    {id: 'work-r2', name: 'Кабинет', windows: [smart('work-s1', 'Перегородка 1'), smart('work-s2', 'Перегородка 2')]},
  ]}};
}

// Texts of the work order with less than 4.5:1 against what is painted behind them.
const LOW_CONTRAST = `(() => {
  const rgb = value => (value.match(/[\\d.]+/g) || []).map(Number);
  const light = value => { const [r, g, b] = rgb(value).slice(0, 3).map(part => { part /= 255; return part <= .03928 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const paint = node => { const style = getComputedStyle(node); return [style.backgroundColor, ...(style.backgroundImage.match(/rgba?\\([^)]+\\)/g) || [])].filter(value => value.startsWith('rgb') && (rgb(value)[3] ?? 1) > .5); };
  const bad = [];
  for (const node of document.querySelectorAll('.work-order-modal *')) {
    if (![...node.childNodes].some(child => child.nodeType === 3 && child.textContent.trim()) || !node.getClientRects().length) continue;
    let back = node; while (back && !paint(back).length) back = back.parentElement;
    if (!back) continue;
    const ink = light(getComputedStyle(node).color);
    const ratio = Math.min(...paint(back).map(value => { const [high, low] = [ink, light(value)].sort((a, b) => b - a); return (high + .05) / (low + .05); }));
    if (ratio < 4.5) bad.push(node.textContent.trim().slice(0, 40) + ' ' + ratio.toFixed(2));
  }
  return bad;
})()`;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const manager = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.MANAGER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  try {
    const payload = structuredClone(original.payload) as any;
    // The manager opens only their own projects, so the sign-in is tied to the manager's card, as in the contrast check.
    const card = (payload.users || []).find((user: any) => user.role === 'manager');
    assert.ok(card, 'the test workspace has no manager card');
    await prisma.user.update({where: {user_id: manager.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    payload.clients = [{id: 'sizes-client', name: 'Orchid Studio', phone: '+13105551700', email: '', createdAt: new Date().toISOString()}];
    payload.orders = [project(card.id), workProject(card.id)];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const phone of [false, true]) for (const theme of ['light', 'emerald']) {
      const name = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: phone ? {width: 390, height: 844} : {width: 1440, height: 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', acceptDownloads: true, ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      // A phone would open its own share sheet for the file; here the plain download is checked.
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); navigator.canShare = undefined;`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: manager.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The check only looks: a save is answered here and never reaches the workspace.
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${name}: ${error.message}`));
      await page.goto(`${BASE}/legacy-crm?workspace=project&check=1#/order/${ORDER}`, {waitUntil: 'domcontentloaded'});
      // `db` starts as null. Reading `.orders` then throws, and waitForFunction stops instead of waiting.
      await page.waitForFunction('typeof db !== "undefined" && db && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")', undefined, {timeout: 30_000});
      await openProjectPanel(page, 'scope');
      const bar = page.locator('.project-sizes-bar').first();
      await bar.waitFor({state: 'visible', timeout: 20_000});
      await bar.scrollIntoViewIfNeeded();
      await page.waitForTimeout(800);
      await shot(page, `card-${name}`);

      await bar.getByRole('button', {name: /Все размеры/}).click();
      const list = page.locator('.project-sizes-modal');
      await list.waitFor({state: 'visible'});
      await page.waitForTimeout(500);
      const text = (await list.innerText()).replace(/\s+/g, ' ');
      report[`list ${name}`] = text;
      for (const part of ['Гостиная', 'Спальня', 'Окно у входа', 'Solar 20', '3 окна, 4 шт', '52.00 sq ft']) if (!text.includes(part)) failures.push(`${name}: the list has no «${part}»`);
      if (MONEY.test(text)) failures.push(`${name}: the list shows money or internal lines`);
      const box = await list.boundingBox();
      if (!box || box.x < 0 || box.y < 0 || box.x + box.width > (phone ? 390 : 1440) + 1 || box.y + box.height > (phone ? 844 : 900) + 1) failures.push(`${name}: the list does not fit the screen, ${JSON.stringify(box)}`);
      await shot(page, `list-${name}`);

      const [download] = await Promise.all([page.waitForEvent('download', {timeout: 15_000}), list.getByRole('button', {name: /Скачать/}).click()]);
      report[`file ${name}`] = download.suggestedFilename();
      if (!/QA-SIZES\.(xlsx|csv)$/.test(download.suggestedFilename())) failures.push(`${name}: the file is ${download.suggestedFilename()}`);

      await list.getByRole('button', {name: /Лист клиенту/}).click();
      const paper = page.frameLocator('#rp-print-overlay iframe');
      await paper.locator('h1').waitFor({state: 'visible'});
      await page.waitForTimeout(500);
      const sheet = await paper.locator('body').innerText();
      report[`client ${name}`] = sheet.replace(/\s+/g, ' ');
      if (/[А-Яа-яЁё]/.test(sheet)) failures.push(`${name}: the client sheet has Russian words`);
      if (MONEY.test(sheet)) failures.push(`${name}: the client sheet shows money or internal lines`);
      if (!sheet.includes('Living Room') || !sheet.includes('(424) 325-0512')) failures.push(`${name}: the client sheet is not complete`);
      const logoReady = await paper.locator('header img').evaluate(async (image: HTMLImageElement) => {
        if (!image.complete || image.naturalWidth === 0) {
          await new Promise<void>((resolve) => {
            const done = () => resolve();
            image.addEventListener('load', done, { once: true });
            image.addEventListener('error', done, { once: true });
            setTimeout(done, 8_000);
          });
        }
        return image.naturalWidth > 0;
      });
      if (!logoReady) failures.push(`${name}: no logo on the client sheet`);
      await shot(page, `client-${name}`);

      // The work order: factory sizes for smart film, a compact cut for the roll film only, readable in both themes.
      await page.evaluate(`document.getElementById('rp-print-overlay')?.remove(); closeModal(); openWorkOrder('${WORK}')`);
      const work = page.locator('.work-order-modal');
      await work.waitFor({state: 'visible'});
      await page.waitForTimeout(500);
      const order = (await work.innerText()).replace(/\s+/g, ' ');
      report[`work ${name}`] = order;
      for (const part of ['QA-WORK', 'заказ на завод', 'Перегородка 1', 'Итого: 2 окна, 2 шт · 56.00 sq ft', 'Раскрой плёнки из рулона']) if (!order.includes(part)) failures.push(`${name}: the work order has no «${part}»`);
      if (/\$|себестоимост/i.test(order)) failures.push(`${name}: the work order shows money`);
      const cut = await work.locator('.wo-cut').innerText();
      if (!cut.includes('Окно 2') || cut.includes('Перегородка')) failures.push(`${name}: the cut is not the roll film only`);
      const size = await work.locator('[data-scroll-key="work-order"]').evaluate((node: HTMLElement) => ({height: node.scrollHeight, over: node.scrollWidth - node.clientWidth}));
      report[`work size ${name}`] = size;
      if (size.over > 1) failures.push(`${name}: the work order scrolls sideways`);
      if (!phone && size.height > 1800) failures.push(`${name}: the work order is ${size.height}px long again`);
      const faint = await page.evaluate(LOW_CONTRAST) as string[];
      if (faint.length) failures.push(`${name}: hard to read in the work order: ${faint.slice(0, 5).join('; ')}`);
      await shot(page, `work-${name}`);
      await context.close();
    }
  } finally {
    await prisma.user.update({where: {user_id: manager.user_id}, data: {password_hash: manager.password_hash, must_change_password: manager.must_change_password, legacy_user_ids: manager.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'project sizes');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
