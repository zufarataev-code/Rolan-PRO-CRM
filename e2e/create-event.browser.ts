import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {laInstant, laWallClock} from '../src/features/client-hours/core';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: «в календаре должна быть функция создать событие… если по проекту, то нужно выбрать какой
// проект… если не имеет отношения к проекту, то выбрать цвет… и в рамках проекта можно создать тоже». Made-up
// projects in the test database; saves are real here, and the workspace is put back after every look.
const OUT = 'test-results/create-event';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const A = 'event-a', B = 'event-b', C = 'event-c';

function withFixtures(payload: any) {
  const now = laWallClock(new Date());
  const at = (day: number, hour: number) => {
    const date = new Date(Date.UTC(now.y, now.m - 1, now.d + day));
    return laInstant(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate(), hour).toISOString();
  };
  const owner = payload.users.find((user: any) => user.role === 'owner').id;
  const users = [...payload.users];
  if (!users.some((user: any) => user.role === 'measurer')) users.push({id: 'event-measurer', role: 'measurer', name: 'Тест Замерщик', phone: '', lang: 'ru', hourlyRate: 0, active: true});
  if (!users.some((user: any) => user.role === 'installer')) users.push({id: 'event-installer', role: 'installer', name: 'Тест Монтажник', phone: '', lang: 'ru', hourlyRate: 0, active: true});
  const measurer = users.find((user: any) => user.role === 'measurer').id;
  const installer = users.find((user: any) => user.role === 'installer').id;
  const client = (id: string, name: string, phone: string, address: string) => ({id, name, phone, email: `${id}@example.com`, source: 'google', createdAt: at(-60, 9), address});
  const order = (id: string, number: string, clientId: string, address: string, extra: any = {}) => ({
    id, number, clientId, address, createdAt: at(-20, 9), managerId: owner, serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [],
    timeline: [], comment: '', paid: 0, measurements: {rooms: [{id: 'r1', name: 'Гостиная', windows: [{id: `${id}-w1`, name: 'Окно 1', measureScope: 'solar_film', width: 1200, height: 1500, qty: 1, pricePerSqft: 14}]}]}, ...extra,
  });
  return {
    ...payload,
    users,
    clients: [...(payload.clients || []), client('event-c1', 'Анна Тестова', '+13105550101', '100 Test Street, Los Angeles, CA 90017'), client('event-c2', 'Борис Пример', '+13105550102', '200 Sample Avenue, Burbank, CA 91502'), client('event-c3', 'Example Plaza', '+13105550103', '300 Demo Road, Pasadena, CA 91101')],
    orders: [...(payload.orders || []),
      order(A, 'R-TEST-101', 'event-c1', '100 Test Street, Los Angeles, CA 90017', {status: 'measurement_scheduled', measurerId: measurer, measurementAt: at(0, 10)}),
      order(B, 'R-TEST-202', 'event-c2', '200 Sample Avenue, Burbank, CA 91502', {status: 'installation_scheduled', installerIds: [installer], installationAt: at(0, 13)}),
      order(C, 'R-TEST-303', 'event-c3', '300 Demo Road, Pasadena, CA 91101', {status: 'consultation_scheduled', measurerId: measurer, consultationAt: at(0, 9)})],
  };
}

/** Letters of the window under 4.5:1 on the colour behind them. */
const DIM = `(root) => {
  const rgb = (value) => (value.match(/[\\d.]+/g) || []).map(Number);
  const lum = ([r, g, b]) => [r, g, b].map((v) => { const s = v / 255; return s <= .03928 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
  const out = [];
  for (const el of root.querySelectorAll('*')) {
    if (![...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())) continue;
    let at = el, bg = null;
    while (at && !bg) { const c = rgb(getComputedStyle(at).backgroundColor); if (c.length === 3 || c[3] > .5) bg = c; at = at.parentElement; }
    const a = lum(rgb(getComputedStyle(el).color)), b = lum(bg || [255, 255, 255]);
    const ratio = (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    if (ratio < 4.5) out.push(el.textContent.trim().slice(0, 40) + ' ' + ratio.toFixed(2));
  }
  return out;
}`;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  assert.ok(original && ((original.payload as any)?.users || []).some((user: any) => user.role === 'owner'), 'the test workspace has no owner card');
  const failures: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [theme, width] of [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]] as const) {
      const phone = width < 500;
      const look = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      await prisma.personalCalendarEvent.deleteMany({where: {user_id: owner.user_id}});
      await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withFixtures(structuredClone(original.payload)), revision: {increment: 1}}});
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); localStorage.setItem('rp-crm-calendar-map', '0');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) =>
        route.fulfill({headers: {'access-control-allow-origin': '*'}, json: route.request().url().includes('photon') ? {features: []} : route.request().url().includes('nominatim') ? [] : {code: 'NoRoute', routes: []}}));
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
      page.on('dialog', (dialog: any) => { failures.push(`${look}: a message «${dialog.message()}»`); dialog.dismiss().catch(() => {}); });

      const shot = async (name: string) => {
        await page.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await page.screenshot({path, type: 'jpeg', quality: 82});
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
      const calendar = async () => {
        await page.goto(`${BASE}/crm/calendar`, {waitUntil: 'domcontentloaded'});
        await page.locator('.crm-cal-event:visible').first().waitFor({state: 'visible', timeout: 45_000});
      };
      const own = (title: string) => page.locator('button.crm-cal-own:visible', {hasText: title});
      const win = page.locator('[data-create-event-window]');
      const checkWindow = async (step: string) => {
        assert.deepEqual(await win.evaluate(`(${DIM})(document.querySelector('[data-create-event-window]'))`), [], `${look}: dim letters, ${step}`);
        const fit = await win.evaluate((el: HTMLElement) => { const box = el.getBoundingClientRect(); return {side: el.scrollWidth - el.clientWidth, out: box.left < 0 || box.right > innerWidth + 1 || box.top < 0 || box.bottom > innerHeight + 1}; });
        assert.ok(fit.side <= 1 && !fit.out, `${look}: the window does not fit, ${step} ${JSON.stringify(fit)}`);
      };

      await calendar();
      const create = page.locator('[data-create-event]:visible');
      const button = await create.boundingBox();
      assert.ok(button && button.x >= 0 && button.x + button.width <= width && button.height >= (phone ? 44 : 36), `${look}: «Создать событие» does not fit ${JSON.stringify(button)}`);
      // The main button is filled with the green of its theme (DESIGN.md §2–3), and its plus is seen.
      const paint = await create.evaluate((el: HTMLElement) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color, getComputedStyle(el.querySelector('svg')!).color]);
      assert.deepEqual(paint, theme === 'light' ? ['rgb(0, 77, 79)', 'rgb(247, 248, 249)', 'rgb(247, 248, 249)'] : ['rgb(11, 107, 78)', 'rgb(247, 255, 251)', 'rgb(247, 255, 251)'], `${look}: the colour of «Создать событие»`);
      await shot('1-calendar-button');

      // By a project: nothing opens until the project and the type are chosen.
      await create.click();
      await win.waitFor({state: 'visible', timeout: 10_000});
      await win.locator('.rp-event-hits button').first().waitFor({state: 'visible', timeout: 20_000});
      await win.locator('.rp-event-main').click();
      await win.getByText('Выберите проект').waitFor({state: 'visible', timeout: 5_000});
      assert.equal(new URL(page.url()).pathname, '/crm/calendar', `${look}: an event by a project went on without a project`);
      await checkWindow('without a project');
      await shot('2-project-is-required');
      await win.locator('input[type="search"]').fill('анна тест');
      assert.equal(await win.locator('.rp-event-hits button').count(), 1, `${look}: the client does not find one project`);
      await win.locator('.rp-event-hits button').click();
      await win.locator(`[data-event-project="${A}"]`).waitFor({state: 'visible', timeout: 5_000});
      await win.locator('[data-event-type="extra"]').click();
      await checkWindow('project chosen');
      await shot('3-project-and-type');

      // Without a project: a name, a day, a time and a colour of its own.
      await win.getByRole('button', {name: 'Без проекта'}).click();
      await win.locator('.rp-event-main').click();
      await win.getByText('Напишите название события.').waitFor({state: 'visible', timeout: 5_000});
      await win.getByLabel('Название').fill('Заказ у завода');
      await win.locator('input[type="time"]').fill('15:30');
      await win.getByRole('button', {name: 'Розовый'}).click();
      await win.getByLabel('Заметка, если нужна').fill('Образцы плёнки');
      await checkWindow('own event');
      await shot('4-own-event');
      await win.locator('.rp-event-main').click();
      await win.waitFor({state: 'hidden', timeout: 15_000});
      await own('Заказ').first().waitFor({state: 'visible', timeout: 15_000});
      assert.equal(await own('Заказ').first().evaluate((el: HTMLElement) => el.style.getPropertyValue('--crm-cal')), '#ec4899', `${look}: the chosen colour is lost`);
      await own('Заказ').first().evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      await shot('5-own-event-in-calendar');

      // A tap opens it: change and delete.
      await own('Заказ').first().click();
      await win.waitFor({state: 'visible', timeout: 5_000});
      assert.equal(await win.getByLabel('Название').inputValue(), 'Заказ у завода');
      assert.equal(await win.locator('input[type="time"]').inputValue(), '15:30');
      await win.getByLabel('Название').fill('Обед в офисе');
      await checkWindow('change');
      await shot('6-change-own-event');
      await win.getByRole('button', {name: 'Сохранить'}).click();
      await own('Обед').first().waitFor({state: 'visible', timeout: 15_000});
      await own('Обед').first().click();
      await win.getByRole('button', {name: 'Удалить'}).click();
      await win.getByRole('button', {name: 'Точно удалить?'}).click();
      await own('Обед').first().waitFor({state: 'hidden', timeout: 15_000});
      assert.equal(await prisma.personalCalendarEvent.count({where: {user_id: owner.user_id}}), 0);

      // By a project, to the end: its own form opens over the project, and the visit stands in the calendar.
      await create.click();
      await win.locator('input[type="search"]').fill('R-TEST-101');
      await win.locator('.rp-event-hits button').first().click();
      await win.locator('[data-event-type="extra"]').click();
      await win.locator('.rp-event-main').click();
      await page.waitForURL(`**/crm/projects/${A}**`, {timeout: 20_000});
      const frame = await crm();
      const form = frame.locator('[data-extra-measure-form]');
      await form.waitFor({state: 'visible', timeout: 60_000});
      assert.match(await form.locator('#xsch-date').inputValue(), /^\d{4}-\d\d-\d\d$/, `${look}: the calendar's day is not in the form`);
      await form.locator('#xsch-time').fill('16:00');
      await form.locator('#xsch-note').fill('Два окна на втором этаже');
      await shot('7-extra-measure-form');
      await form.getByRole('button', {name: 'Сохранить'}).click();
      await form.waitFor({state: 'hidden', timeout: 10_000});
      for (let i = 0; ; i += 1) {
        const saved = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
        const order = (saved.payload as any).orders.find((item: any) => item.id === A);
        if (order.extraMeasurements?.length === 1) { assert.equal(order.status, 'measurement_scheduled', `${look}: the stage moved`); break; }
        assert.ok(i < 60, `${look}: the additional measurement did not reach the server`);
        await page.waitForTimeout(500);
      }

      // Inside the project: the same list of events.
      await frame.locator('[data-create-event]:visible').first().click();
      const list = frame.locator('[data-project-event-window]');
      await list.waitFor({state: 'visible', timeout: 10_000});
      for (const type of ['consultation', 'measure', 'extra', 'install', 'complaint']) assert.equal(await list.locator(`[data-event-type="${type}"]`).count(), 1, `${look}: ${type}`);
      await shot('8-project-events');
      await list.locator('[data-event-type="complaint"]').click();
      await frame.locator(`[data-claim-create="${A}"]`).waitFor({state: 'visible', timeout: 10_000});

      await calendar();
      const extra = page.locator('.crm-cal-event:visible', {hasText: /Доп\. ?за/});
      await extra.first().waitFor({state: 'visible', timeout: 15_000});
      await extra.first().evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      await shot('9-project-event-in-calendar');
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 2, `${look}: the calendar scrolls sideways by ${wide}`);
      await context.close();
      console.log(`Create an event: ${look} done`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    await prisma.personalCalendarEvent.deleteMany({where: {user_id: owner.user_id}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
