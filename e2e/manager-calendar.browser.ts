import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {laInstant, laWallClock} from '../src/features/client-hours/core';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {hashPassword} from '../src/lib/auth/password';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: «все менеджеры должны видеть задачи, замеры, монтажи, консультации… слоты же должны быть заняты
// свободно». A manager opens the calendar and sees the whole team's visits: who is busy, when and where. No sums of
// another manager's project, and that project does not open. Invented people; the test database is put back after.
const OUT = 'test-results/manager-calendar';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const MINE = 'team-mine', OTHER = 'team-other', INSTALL = 'team-install';
const COLLEAGUE = 'Олег Тестов';

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const byRole = (code: string) => prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: code as any}}}}, orderBy: {email: 'asc'}});
  const manager = await byRole(ROLE_CODES.MANAGER);
  const owner = await byRole(ROLE_CODES.OWNER);
  const consultant = await byRole(ROLE_CODES.CONSULTANT);
  const now = laWallClock(new Date());
  const at = (hour: number) => laInstant(now.y, now.m, now.d, hour);
  const failures: string[] = [];
  let browser: any;
  const booked: string[] = [];
  let consultationId = '';
  // Bookings that earlier checks left in these days: moved a year away for this check and put back after.
  const near = await prisma.consultation.findMany({where: {scheduled_start_at: {gte: laInstant(now.y, now.m, now.d - 8, 0), lt: laInstant(now.y, now.m, now.d + 9, 0)}}, select: {consultation_id: true, scheduled_start_at: true}});
  try {
    for (const row of near) await prisma.consultation.update({where: {consultation_id: row.consultation_id}, data: {scheduled_start_at: new Date(row.scheduled_start_at.getTime() + 365 * 86_400_000)}});
    const password = randomUUID();
    await prisma.user.update({where: {user_id: manager.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: ['team-m1']}});
    const payload = structuredClone(original.payload) as any;
    const card = (id: string, role: string, name: string) => ({id, role, name, phone: '', lang: 'ru', hourlyRate: 0, active: true});
    const order = (id: string, number: string, clientId: string, address: string, extra: any) => ({
      id, number, clientId, address, createdAt: new Date(Date.now() - 86_400_000).toISOString(), serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [],
      extraServices: [], extraExpenses: [], timeline: [], comment: '', paid: 0,
      measurements: {rooms: [{id: 'r1', name: 'Гостиная', windows: [{id: `${id}-w1`, name: 'Окно 1', measureScope: 'solar_film', width: 1200, height: 1500, qty: 1, pricePerSqft: 14}]}]}, ...extra});
    payload.settings = {...payload.settings, testingMode: {on: false}};
    payload.users = [...payload.users, card('team-m1', 'manager', 'Мария Тестова'), card('team-m2', 'manager', COLLEAGUE), card('team-z1', 'measurer', 'Тест Замерщик'), card('team-i1', 'installer', 'Тест Монтажник')];
    payload.clients = [
      {id: 'team-c1', name: 'Анна Тестова', phone: '+13105551901', createdAt: at(8).toISOString()},
      {id: 'team-c2', name: 'Борис Пример', phone: '+13105551902', createdAt: at(8).toISOString()},
      {id: 'team-c3', name: 'Example Plaza', phone: '+13105551903', createdAt: at(8).toISOString()}];
    payload.orders = [
      order(MINE, 'R-TEST-101', 'team-c1', '100 Test Street, Los Angeles, CA 90017', {managerId: 'team-m1', status: 'measurement_scheduled', measurerId: 'team-z1', measurementAt: at(9).toISOString()}),
      order(OTHER, 'R-TEST-202', 'team-c2', '200 Sample Avenue, Burbank, CA 91502', {managerId: 'team-m2', status: 'measurement_scheduled', measurerId: 'team-z1', measurementAt: at(11).toISOString()}),
      order(INSTALL, 'R-TEST-303', 'team-c3', '300 Demo Road, Pasadena, CA 91101', {managerId: 'team-m2', status: 'installation_scheduled', installerIds: ['team-i1'], installationAt: at(13).toISOString()})];
    // Dated tasks stand on the same calendar and have their own check (calendar-tasks.browser.ts). Only visits are counted here.
    payload.tasks = [];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
    // A consultation booked from a lead by the owner: before this change the manager did not get it at all.
    const consultation = await prisma.consultation.create({data: {
      title: 'Консультация · $900', status: 'scheduled', assigned_consultant_id: consultant.user_id, assigned_manager_id: owner.user_id, created_by: owner.user_id,
      location_address: '400 Example Lane, Glendale, CA 91203', scheduled_start_at: at(15), scheduled_end_at: at(16), manager_notes: 'Бюджет клиента $4,000\nService: Smart film · $25 per sq ft'}});
    consultationId = consultation.consultation_id;
    booked.push(consultationId);
    // His own booking. His login's name is not his card's name, and it must still be his, not another manager's.
    const own = await prisma.consultation.create({data: {
      title: 'Консультация', status: 'scheduled', assigned_consultant_id: consultant.user_id, assigned_manager_id: manager.user_id, created_by: manager.user_id,
      location_address: '500 Own Street, Los Angeles, CA 90020', scheduled_start_at: at(17), scheduled_end_at: at(18), manager_notes: 'Service: Solar film'}});
    booked.push(own.consultation_id);

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [theme, width] of [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]] as const) {
      const phone = width < 500;
      const look = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); localStorage.setItem('rp-crm-calendar-map', '0'); } catch { /* about:blank has no storage */ }`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: manager.email, password}});
      assert.equal(login.status(), 200, `${look}: login failed`);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) => route.abort());
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
      const shot = async (name: string) => {
        await page.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await page.screenshot({path, type: 'jpeg', quality: 82});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const data = (await readFile(path)).toString('base64');
        console.log(`@@SHOT ${name}-${look} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${look} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const open = async () => {
        await page.goto(`${BASE}/crm/calendar`, {waitUntil: 'domcontentloaded'});
        await page.locator('.crm-cal-event:visible').first().waitFor({state: 'visible', timeout: 45_000});
      };
      const cards = page.locator('.crm-cal-event:visible');
      const toDay = () => page.getByRole('button', {name: 'День', exact: true}).click();

      // «Было»: the same data and the same screen with the events the old rule kept, the manager's own.
      const CALENDAR = '**/api/v1/crm-ui/calendar**';
      await page.route(CALENDAR, async (route: any) => {
        const response = await route.fetch();
        const body = await response.json();
        const model = body.data ?? body;
        model.events = model.events.filter((event: any) => !event.colleague);
        await route.fulfill({response, json: body});
      });
      await open();
      assert.equal(await cards.count(), 2, `${look}: before, only the manager's own visits`);
      await shot('before-week');
      await toDay();
      await shot('before-day');
      await page.unroute(CALENDAR);

      // «Стало»: the server's own answer.
      const answer = page.waitForResponse((response: any) => response.url().includes('/api/v1/crm-ui/calendar'));
      await open();
      const body = await (await answer).json();
      const events = (body.data ?? body).events as any[];
      const foreign = events.filter((event) => event.colleague);
      assert.deepEqual(foreign.map((event) => event.kind).sort(), ['consultation', 'install', 'measure'], `${look}: the team's visits`);
      assert.ok(foreign.every((event) => !event.projectId), `${look}: another manager's project has a link`);
      assert.doesNotMatch(JSON.stringify(foreign), /\$/, `${look}: a price of another manager's project`);
      assert.equal(await cards.count(), 5, `${look}: the week shows every visit`);
      await shot('after-week');
      if (phone) {
        // A card that opens nothing leads to its day, where the people and the address are.
        await page.locator('div.crm-wk-card:visible').first().click();
      } else {
        await toDay();
      }
      const chip = page.locator('[data-colleague]:visible');
      await chip.first().waitFor({state: 'visible', timeout: 10_000});
      assert.equal(await chip.count(), 3, `${look}: each visit of another manager names him`);
      assert.equal(await page.locator('[data-colleague]:visible', {hasText: COLLEAGUE}).count(), 2);
      assert.equal(await page.locator('a.crm-cal-event:visible').count(), 1, `${look}: only his own project opens`);
      for (const text of ['Борис Пример', 'Example Plaza', '200 Sample Avenue', '300 Demo Road', '400 Example Lane', 'Тест Замерщик', 'Тест Монтажник']) {
        assert.ok(await page.getByText(text).filter({visible: true}).count() > 0, `${look}: «${text}» is not on the day`);
      }
      const dim = await chip.evaluateAll((chips: HTMLElement[]) => chips.map((el) => {
        const rgb = (value: string) => (value.match(/[\d.]+/g) || []).map(Number);
        const lum = (color: number[]) => color.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
        let node: HTMLElement | null = el, back: number[] | null = null;
        while (node && !back) { const c = rgb(getComputedStyle(node).backgroundColor); if (c.length === 3 || c[3] > 0.5) back = c; node = node.parentElement; }
        const a = lum(rgb(getComputedStyle(el.querySelector('span') || el).color)), b = lum(back || [255, 255, 255]);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
      }));
      assert.ok(dim.every((ratio: number) => ratio >= 4.5), `${look}: the manager's name is dim ${dim.join(', ')}`);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 2, `${look}: the calendar scrolls sideways by ${wide}`);
      await shot('after-day');

      // The list behind both calendars: the schedule of another manager's booking, never his notes.
      const list = await (await context.request.get(BASE + '/api/v1/consultations')).json();
      const row = JSON.stringify(list).includes(consultationId) ? JSON.stringify((list.data?.items ?? list.data ?? list.items).find((item: any) => item.consultation_id === consultationId)) : '';
      assert.ok(row, `${look}: the booking did not reach the manager`);
      assert.doesNotMatch(row, /\$|Бюджет/, `${look}: another manager's notes reached the browser`);
      await context.close();
      console.log(`Manager calendar: ${look} done`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    for (const id of booked) await prisma.consultation.delete({where: {consultation_id: id}});
    for (const row of near) await prisma.consultation.update({where: {consultation_id: row.consultation_id}, data: {scheduled_start_at: row.scheduled_start_at}});
    await prisma.user.update({where: {user_id: manager.user_id}, data: {password_hash: manager.password_hash, must_change_password: manager.must_change_password, legacy_user_ids: manager.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
