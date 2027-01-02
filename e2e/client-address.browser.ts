import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: in the client card the address is always a link that opens Google Maps, bold and in a visible
// place. Checked on the card in «Клиенты», the client's window, the project's client column and «Клиент и связь», with
// one address, with several and with none. Made-up clients; a save is answered here, the workspace is restored after.
const OUT = 'test-results/client-address';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const PROJECT = 'address-project';
const ONE = '100 Test Street, Los Angeles, CA 90017';
const MAPS = 'https://www.google.com/maps/search/?api=1&query=';

function withFixtures(payload: any) {
  const now = new Date().toISOString();
  const owner = payload.users.find((user: any) => user.role === 'owner').id;
  const client = (id: string, name: string, phone: string, extra: any) => ({id, name, phone, email: `${id}@example.com`, source: 'google', createdAt: now, ...extra});
  return {
    ...payload,
    clients: [...(payload.clients || []),
      client('address-c1', 'Анна Тестова', '+13105550111', {address: ONE}),
      client('address-c2', 'Example Plaza', '+13105550112', {primaryAddressId: 'a1', address: '300 Demo Road, Pasadena, CA 91101', addresses: [
        {id: 'a1', label: 'Офис', address: '300 Demo Road, Pasadena, CA 91101', isPrimary: true},
        {id: 'a2', label: 'Склад', address: '12 Sample Avenue, Burbank, CA 91502', unit: 'Suite 7'},
        {id: 'a3', label: 'Магазин', address: '45 Example Boulevard, Santa Monica, CA 90401'}]}),
      client('address-c3', 'Борис Безадресный', '+13105550113', {address: ''})],
    orders: [...(payload.orders || []), {
      id: PROJECT, number: 'R-TEST-404', clientId: 'address-c1', address: ONE, status: 'measurement_done', createdAt: now, managerId: owner, serviceType: 'solar_film', serviceTypes: ['solar_film'],
      installerIds: [], extraServices: [], extraExpenses: [], timeline: [], comment: '', paid: 0,
      measurements: {rooms: [{id: 'r1', name: 'Гостиная', windows: [{id: 'address-w1', name: 'Окно 1', measureScope: 'solar_film', width: 1200, height: 1500, qty: 1, pricePerSqft: 14}]}]}}],
  };
}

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
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withFixtures(structuredClone(original.payload)), revision: {increment: 1}}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [theme, width] of [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]] as const) {
      const phone = width < 500;
      const look = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      // The public address services answer «nothing found» at once, and Google Maps itself is not opened from CI.
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) =>
        route.fulfill({headers: {'access-control-allow-origin': '*'}, json: route.request().url().includes('photon') ? {features: []} : route.request().url().includes('nominatim') ? [] : {code: 'NoRoute', routes: []}}));
      await context.route(/^https:\/\/www\.google\.com\/maps\/search\//, (route: any) => route.fulfill({contentType: 'text/html', body: '<title>maps</title>'}));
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
      // Every address is a link to Google Maps, bold, wide enough for a thumb and inside the screen.
      const check = async (link: any, address: string, where: string) => {
        await link.waitFor({state: 'visible', timeout: 20_000});
        assert.equal(await link.getAttribute('href'), MAPS + encodeURIComponent(address), `${look}: ${where}: the link leads elsewhere`);
        const weight = await link.getByText(address, {exact: true}).evaluate((el: HTMLElement) => Number(getComputedStyle(el).fontWeight));
        assert.ok(weight >= 700, `${look}: ${where}: the address is not bold (${weight})`);
        const box = await link.boundingBox();
        assert.ok(box && box.height >= (phone ? 43.5 : 33) && box.x >= 0 && box.x + box.width <= width + 1, `${look}: ${where}: a poor tap target ${JSON.stringify(box)}`);
      };
      const opensMaps = async (link: any, address: string, where: string) => {
        const [popup] = await Promise.all([context.waitForEvent('page', {timeout: 15_000}), phone ? link.tap() : link.click()]);
        await popup.waitForURL(MAPS + encodeURIComponent(address), {waitUntil: 'domcontentloaded', timeout: 15_000});
        assert.equal(popup.url(), MAPS + encodeURIComponent(address), `${look}: ${where}: the tap opened ${popup.url()}`);
        await popup.close();
      };

      // 1. «Клиенты»: one address, several, none. A tap opens the map and not the client's window.
      await page.goto(`${BASE}/crm/clients`, {waitUntil: 'domcontentloaded'});
      const card = (name: string) => page.locator('[data-client-card]').filter({hasText: name}).first();
      await check(card('Анна Тестова').locator('[data-client-address]'), ONE, 'the client card');
      await opensMaps(card('Анна Тестова').locator('[data-client-address]'), ONE, 'the client card');
      assert.equal(new URL(page.url()).pathname, '/crm/clients', `${look}: the tap on the address left «Клиенты»`);
      const plaza = card('Example Plaza');
      assert.equal(await plaza.locator('[data-client-address]:visible').count(), 1, `${look}: the other addresses are not folded`);
      await plaza.locator('[data-client-addresses] summary').click();
      assert.equal(await plaza.locator('[data-client-address]:visible').count(), 3, `${look}: not every address is a link`);
      await check(plaza.locator('[data-client-address]').nth(1), '12 Sample Avenue Suite 7, Burbank, CA, 91502', 'the second address');
      const none = card('Борис Безадресный');
      await none.getByText('Адрес не указан').waitFor({state: 'visible', timeout: 5_000});
      assert.equal(await none.locator('[data-client-address]').count(), 0, `${look}: a client without an address has a map link`);
      await card('Анна Тестова').evaluate((el: HTMLElement) => el.scrollIntoView({block: 'start'}));
      await shot('1-clients');
      if (phone) { await plaza.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'})); await shot('2-several-addresses'); }

      // 2. The client's own window, opened by a tap on the card.
      await card('Example Plaza').getByRole('button', {name: 'Example Plaza'}).click();
      // The editor now opens over the client list without a route change.
      const section = page.frameLocator('.rp-crm-working-section.is-shown iframe[title="Действия с клиентом"]');
      const sheet = section.locator('.workspace-modal:has(#client-contact-phone)');
      await sheet.waitFor({state: 'visible', timeout: 20_000});
      assert.equal(new URL(page.url()).pathname, '/crm/clients', `${look}: opening a client left the list`);
      await check(sheet.locator('[data-client-address]').first(), '300 Demo Road, Pasadena, CA 91101', 'the client window');
      await opensMaps(sheet.locator('[data-client-address]').first(), '300 Demo Road, Pasadena, CA 91101', 'the client window');
      await shot('3-client-window');

      // 3. The project: the client column on top and «Клиент и связь».
      await page.goto(`${BASE}/crm/projects/${PROJECT}`, {waitUntil: 'domcontentloaded'});
      const project = await crm();
      await check(project.locator('.project-command-hero [data-client-address]'), ONE, 'the project header');
      await opensMaps(project.locator('.project-command-hero [data-client-address]'), ONE, 'the project header');
      await shot('4-project');
      await project.locator('.project-command-title .project-command-client').click();
      const passport = project.locator('.order-workspace-modal:has(.client-passport) [data-client-address]');
      await check(passport, ONE, '«Клиент и связь»');
      await shot('5-client-and-contact');
      const wide = await project.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 2, `${look}: the project scrolls sideways by ${wide}`);
      await context.close();
      console.log(`The client's address opens Google Maps: ${look} checked`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
