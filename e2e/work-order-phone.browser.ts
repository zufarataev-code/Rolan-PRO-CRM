import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-29: the work order on a 390 px phone is the approved sheet, light, readable, and not cut off.
const OUT = 'test-results/work-order-phone';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ORDER = 'wo-phone';
const mm = (inches: number) => Math.round(inches * 2540) / 100;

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
  const password = randomUUID();
  let browser: any;
  try {
    const payload = structuredClone(original.payload) as any;
    const card = (payload.users || []).find((user: any) => user.role === 'manager');
    const installer = (payload.users || []).find((user: any) => user.role === 'installer');
    assert.ok(card && installer, 'manager and installer cards');
    await prisma.user.update({where: {user_id: manager.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    payload.clients = [{id: 'wo-client', name: 'Анна Тест', phone: '+13105550199', email: '', createdAt: new Date().toISOString()}];
    payload.orders = [{
      id: ORDER, number: 'R-2612-014', clientId: 'wo-client', status: 'installation_scheduled', title: 'QA',
      address: '100 Test Street, Los Angeles, CA', createdAt: new Date().toISOString(), managerId: card.id,
      serviceType: 'solar_film', paid: 0, payments: [], installerIds: [installer.id], extraExpenses: [], timeline: [],
      installationAt: '2026-12-30T17:00:00.000Z', notes: 'Собака, вход через гараж',
      extraServices: [],
      measurements: {rooms: [{id: 'wo-r1', name: 'Гостиная', windows: [
        {id: 'wo-w1', name: 'Окно 1', measureScope: 'solar_film', width: mm(36), height: mm(72), qty: 1, winType: 'single_hung', glassType: 'double', orientation: 'S', side: 'in', access: 'ground'},
        {id: 'wo-w2', name: 'Окно 2', measureScope: 'solar_film', width: mm(36), height: mm(60), qty: 1, winType: 'single_hung'},
      ]}]},
    }];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const context = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 2});
    await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', 'light');`);
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: manager.email, password}});
    assert.equal(login.status(), 200, 'login failed');
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
      : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
    const page = await context.newPage();
    page.on('pageerror', (error: Error) => failures.push(error.message));
    await page.goto(`${BASE}/legacy-crm?workspace=project&check=1#/order/${ORDER}`, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction('typeof db !== "undefined" && db && (db.orders || []).length > 0 && document.readyState === "complete"', undefined, {timeout: 30_000});
    await page.evaluate(`openWorkOrder('${ORDER}')`);
    const work = page.locator('.work-order-modal');
    await work.waitFor({state: 'visible'});
    await page.waitForTimeout(600);
    const text = (await work.innerText()).replace(/\s+/g, ' ');
    for (const part of ['ЗАКАЗ-НАРЯД', 'R-2612-014', 'ВЫЕЗД', 'КУДА ЕХАТЬ', '100 Test Street', 'ОСОБЕННОСТИ ОБЪЕКТА', 'Собака', 'ОБЪЁМ:', 'Гостиная', 'Окно 2', 'Скачать PDF', 'Распечатать', 'Отправить монтажникам']) {
      if (!text.includes(part) && !(await work.getByRole('button', {name: part}).count())) failures.push(`missing ${part}`);
    }
    if (/\+13105550199/.test(text) === false && !text.includes('555')) failures.push('client phone missing');
    const overflow = await page.evaluate(`(() => {
      const root = document.querySelector('.work-order-modal');
      const bad = [];
      for (const node of root.querySelectorAll('*')) {
        if (node.scrollWidth - node.clientWidth > 1) bad.push((node.className || node.tagName) + ' ' + (node.scrollWidth - node.clientWidth));
      }
      return {page: document.documentElement.scrollWidth - 390, bad: bad.slice(0, 8)};
    })()`) as {page: number; bad: string[]};
    if (overflow.page > 1) failures.push(`page overflows by ${overflow.page}`);
    if (overflow.bad.length) failures.push(`cut off: ${overflow.bad.join('; ')}`);
    const faint = await page.evaluate(LOW_CONTRAST) as string[];
    if (faint.length) failures.push(`contrast: ${faint.slice(0, 6).join('; ')}`);
    await page.screenshot({path: `${OUT}/top-390-light.png`, fullPage: false});
    await work.locator('.wo-window').first().evaluate((node: HTMLElement) => node.scrollIntoView({block: 'center'}));
    await page.screenshot({path: `${OUT}/window-390-light.png`, fullPage: false});
    await work.locator('.project-sizes-head').scrollIntoViewIfNeeded();
    await page.screenshot({path: `${OUT}/send-390-light.png`, fullPage: false});
    const sendBox = await work.getByRole('button', {name: 'Отправить монтажникам'}).boundingBox();
    if (!sendBox || sendBox.width < 120 || sendBox.x < 0 || sendBox.x + sendBox.width > 391) failures.push(`send button does not fit: ${JSON.stringify(sendBox)}`);
    const pdf = await page.evaluate(`workOrderDocumentHtml(getOrder('${ORDER}'))`) as string;
    await page.setContent(pdf);
    await page.setViewportSize({width: 816, height: 1056});
    await page.screenshot({path: `${OUT}/pdf-page-1.png`, fullPage: false});
    await context.close();

    const measurerUser = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.CONSULTANT}}}}, orderBy: {email: 'asc'}});
    const measurerCard = (payload.users || []).find((user: any) => user.role === 'measurer');
    assert.ok(measurerCard, 'measurer card');
    const measurerPassword = randomUUID();
    const measurerBefore = {password_hash: measurerUser.password_hash, must_change_password: measurerUser.must_change_password, legacy_user_ids: measurerUser.legacy_user_ids};
    await prisma.user.update({where: {user_id: measurerUser.user_id}, data: {must_change_password: false, password_hash: hashPassword(measurerPassword), legacy_user_ids: [measurerCard.id]}});
    payload.orders[0].measurerId = measurerCard.id;
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
    const measurerContext = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true});
    await measurerContext.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', 'light');`);
    const measurerLogin = await measurerContext.request.post(BASE + '/api/v1/auth/login', {data: {email: measurerUser.email, password: measurerPassword}});
    assert.equal(measurerLogin.status(), 200, 'measurer login failed');
    await measurerContext.addCookies((await measurerContext.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    await measurerContext.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
      : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
    const measurerPage = await measurerContext.newPage();
    measurerPage.on('pageerror', (error: Error) => failures.push(`measurer: ${error.message}`));
    await measurerPage.goto(`${BASE}/legacy-crm#/order/${ORDER}`, {waitUntil: 'domcontentloaded'});
    await measurerPage.waitForFunction('typeof db !== "undefined" && db && (db.orders || []).length > 0 && document.readyState === "complete"', undefined, {timeout: 30_000});
    const cardButton = measurerPage.locator('[data-project-work-order]');
    await cardButton.waitFor({state: 'visible', timeout: 20_000});
    await cardButton.click();
    const measurerWork = measurerPage.locator('.work-order-modal');
    await measurerWork.waitFor({state: 'visible'});
    await measurerPage.waitForTimeout(500);
    const measurerText = (await measurerWork.innerText()).replace(/\s+/g, ' ');
    for (const part of ['ЗАКАЗ-НАРЯД', 'R-2612-014', 'ВЫЕЗД', 'КУДА ЕХАТЬ', 'Скачать PDF']) if (!measurerText.includes(part) && !(await measurerWork.getByRole('button', {name: part}).count())) failures.push(`measurer missing ${part}`);
    if (await measurerWork.getByRole('button', {name: 'Отправить монтажникам'}).count()) failures.push('measurer sees the send button');
    const fit = await measurerPage.evaluate(`(() => ({
      page: document.documentElement.scrollWidth - window.innerWidth,
      scale: window.visualViewport ? window.visualViewport.scale : 1,
      modal: document.querySelector('.work-order-modal')?.getBoundingClientRect().width || 0,
      inner: window.innerWidth,
    }))()`) as {page: number; scale: number; modal: number; inner: number};
    if (fit.page > 1) failures.push(`measurer page overflows by ${fit.page}`);
    if (fit.scale > 1.01) failures.push(`measurer page zoomed to ${fit.scale}`);
    if (fit.modal > fit.inner + 1) failures.push(`measurer modal is ${fit.modal}px on a ${fit.inner}px screen`);
    await measurerPage.screenshot({path: `${OUT}/measurer-390-light.png`, fullPage: false});
    const [download] = await Promise.all([
      measurerPage.waitForEvent('download', {timeout: 20_000}),
      measurerWork.getByRole('button', {name: 'Скачать PDF'}).click(),
    ]);
    if (!/\.pdf$/i.test(download.suggestedFilename())) failures.push(`measurer pdf name ${download.suggestedFilename()}`);
    await measurerContext.close();
    await prisma.user.update({where: {user_id: measurerUser.user_id}, data: measurerBefore});

    for (const role of [{code: ROLE_CODES.INSTALLER, card: 'installer'}, {code: ROLE_CODES.OWNER, card: 'owner'}] as const) {
      const user = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: role.code}}}}, orderBy: {email: 'asc'}});
      const card = (payload.users || []).find((item: any) => item.role === role.card);
      assert.ok(card, `${role.card} card`);
      const before = {password_hash: user.password_hash, must_change_password: user.must_change_password, legacy_user_ids: user.legacy_user_ids};
      const rolePassword = randomUUID();
      await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(rolePassword), legacy_user_ids: [card.id]}});
      if (role.card === 'installer') payload.orders[0].installerIds = [card.id];
      await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
      const roleContext = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 2});
      try {
        await roleContext.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', 'light');`);
        const roleLogin = await roleContext.request.post(BASE + '/api/v1/auth/login', {data: {email: user.email, password: rolePassword}});
        assert.equal(roleLogin.status(), 200, `${role.card} login failed`);
        await roleContext.addCookies((await roleContext.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        await roleContext.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
          : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
        const rolePage = await roleContext.newPage();
        rolePage.on('pageerror', (error: Error) => failures.push(`${role.card}: ${error.message}`));
        const office = role.card === 'owner';
        await rolePage.goto(office ? `${BASE}/crm/projects/${ORDER}` : `${BASE}/legacy-crm#/order/${ORDER}`, {waitUntil: 'domcontentloaded'});
        let host: any = rolePage;
        if (office) {
          for (let i = 0; i < 80 && host === rolePage; i += 1) {
            for (const frame of rolePage.frames()) {
              if (await frame.evaluate(`typeof db !== "undefined" && db && (db.orders || []).some(item => item.id === "${ORDER}")`).catch(() => false)) host = frame;
            }
            if (host === rolePage) await rolePage.waitForTimeout(250);
          }
          if (host === rolePage) throw new Error('owner project card did not open');
        } else {
          await rolePage.waitForFunction('typeof db !== "undefined" && db && (db.orders || []).length > 0 && document.readyState === "complete"', undefined, {timeout: 30_000});
        }
        const open = host.locator('[data-project-work-order], button:has-text("Заказ-наряд")').first();
        await open.waitFor({state: 'visible', timeout: 20_000});
        await open.click();
        const sheet = host.locator('.work-order-modal');
        await sheet.waitFor({state: 'visible'});
        const wide = await rolePage.evaluate(`document.documentElement.scrollWidth - window.innerWidth`) as number;
        if (wide > 1) failures.push(`${role.card} page overflows by ${wide}`);
        if (!(await sheet.getByRole('button', {name: 'Скачать PDF'}).count())) failures.push(`${role.card} missing PDF`);
      } finally {
        await roleContext.close();
        await prisma.user.update({where: {user_id: user.user_id}, data: before});
      }
    }
  } finally {
    await prisma.user.update({where: {user_id: manager.user_id}, data: {password_hash: manager.password_hash, must_change_password: manager.must_change_password, legacy_user_ids: manager.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await writeFile(`${OUT}/failures.json`, JSON.stringify(failures, null, 2));
  }
  assert.deepEqual(failures, [], 'work order phone');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
