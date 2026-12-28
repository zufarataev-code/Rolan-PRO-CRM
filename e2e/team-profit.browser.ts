import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {PAY_CLIENT_ID, PAY_FILM, PAY_OFFERING, PAY_ROLL, payProject} from './manager-pay-data';

// Owner, 2026-12-28 (call): «менеджеры… должны видеть прибыльную часть… система сама должна высчитывать
// стоимость плёнки и стоимость монтажа». The КП window of the manager's own project shows the cost and the
// gross profit counted by the server; smart film the owner has not bought yet counts at the catalog's purchase
// price. Made-up projects; the browser's saves are answered here and the workspace is restored after.
const OUT = 'test-results/team-profit';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const SOLAR = 'e2eprofit-solar', SMART = 'e2eprofit-smart';
const SMART_FILM = {id: 'e2eprofit-smart-film', category: 'smart', brand: 'QA', model: 'Smart PDLC', retailPerSqft: 30, costPerSqft: 8, wastePct: 10};
const SMART_OFFERING = {id: 'e2eprofit-smart-offering', direction: 'smart', name: 'QA Монтаж смарт-плёнки', unit: 'sqft', pricePerSqft: 35, installerRatePerSqft: 6, active: true};

function smartProject(managerId: string, installerId: string) {
  const at = new Date().toISOString();
  return {
    id: SMART, number: 'QA-PROFIT-2', clientId: PAY_CLIENT_ID, managerId, installerIds: [installerId], status: 'measurement_done', createdAt: at,
    complexity: 'standard', serviceType: 'smart_film', serviceTypes: ['smart_film'],
    measurements: {rooms: [{id: `${SMART}-r`, name: 'Переговорная', windows: [{
      id: `${SMART}-w`, name: 'Окно', width: 1524, height: 3048, qty: 4, actualWidth: 1524, actualHeight: 3048, actualQty: 4, glassType: '', side: 'in',
      filmType: 'QA Smart PDLC', offeringId: SMART_OFFERING.id, measureScope: 'smart_film', catalogId: SMART_FILM.id,
    }]}]},
    extraServices: [], extraExpenses: [], timeline: [{at, key: 'orderCreated', by: null}],
  };
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const withRole = (code: string) => prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code}}}}, orderBy: {email: 'asc'}});
  const owner = await withRole(ROLE_CODES.OWNER);
  const manager = await withRole(ROLE_CODES.MANAGER);
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  assert.ok(original, 'the test workspace is missing');
  const cardOf = (email: string | null, role: string) => ((original.payload as any).users || []).find((user: any) => String(user.email || '').toLowerCase() === String(email).toLowerCase())
    || ((original.payload as any).users || []).find((user: any) => user.role === role);
  const managerCard = cardOf(manager.email, 'manager');
  const installerCard = ((original.payload as any).users || []).find((user: any) => user.role === 'installer');
  assert.ok(managerCard && installerCard, 'the test workspace has no manager or installer card');
  const failures: string[] = [];
  let browser: any;
  const write = async (purchase: boolean) => {
    const payload = structuredClone(original.payload) as any;
    const replace = (list: any[] | undefined, rows: any[]) => (list || []).filter(item => !rows.some(row => row.id === item.id)).concat(rows);
    payload.settings.catalog = replace(payload.settings.catalog, [PAY_FILM, SMART_FILM]);
    payload.settings.serviceOfferings = replace(payload.settings.serviceOfferings, [PAY_OFFERING, SMART_OFFERING]);
    payload.inventory = replace(payload.inventory, [PAY_ROLL]);
    payload.clients = replace(payload.clients, [{id: PAY_CLIENT_ID, name: 'QA Profit Client', phone: '+13105550823', email: 'qa-profit@example.com', createdAt: new Date().toISOString()}]);
    const smart: any = smartProject(managerCard.id, installerCard.id);
    if (purchase) smart.smartFilmPurchase = {amount: 2100, date: new Date().toISOString().slice(0, 10), updatedAt: new Date().toISOString()};
    payload.orders = replace(payload.orders, [
      payProject({managerId: managerCard.id, installerId: installerCard.id, id: SOLAR, number: 'QA-PROFIT-1', status: 'measurement_done', qty: 10}),
      smart,
    ]);
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
  };
  try {
    const password = randomUUID();
    for (const user of [owner, manager]) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [theme, width] of [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]] as const) {
      const phone = width < 500;
      const look = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const signIn = async (user: {email: string | null}) => {
        const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
        const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: user.email, password}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
          : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
        await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) =>
          route.fulfill({headers: {'access-control-allow-origin': '*'}, json: route.request().url().includes('photon') ? {features: []} : route.request().url().includes('nominatim') ? [] : {code: 'NoRoute', routes: []}}));
        const page = await context.newPage();
        page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
        page.on('dialog', (dialog: any) => { failures.push(`${look}: a message «${dialog.message()}»`); dialog.dismiss().catch(() => {}); });
        return {context, page};
      };
      const shot = async (page: any, name: string) => {
        await page.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await page.screenshot({path, type: 'jpeg', quality: 80});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const data = (await readFile(path)).toString('base64');
        console.log(`@@SHOT ${name}-${look} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${look} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const crm = async (page: any) => {
        await page.locator('.rp-crm-working-skeleton').first().waitFor({state: 'hidden', timeout: 45_000});
        for (let i = 0; i < 120; i += 1) {
          for (const frame of page.frames()) {
            if (frame !== page.mainFrame() && await frame.evaluate('typeof state !== "undefined" && typeof db !== "undefined" && Boolean(db.orders?.length) && Boolean(document.querySelector(".app-shell"))').catch(() => false)) return frame;
          }
          await page.waitForTimeout(250);
        }
        throw new Error(`${look}: the CRM frame did not draw`);
      };
      /** The КП window of a project, scrolled to its costs card. */
      const kp = async (page: any, id: string) => {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        const frame = await crm(page);
        await frame.locator('.order-clean-topbar').first().waitFor({state: 'visible', timeout: 20_000});
        await frame.evaluate((oid: string) => (window as any).openProposalWizard(oid), id);
        await frame.locator('.modal-content.rp-kpwin').first().waitFor({state: 'visible', timeout: 15_000});
        return frame;
      };
      const teamCard = async (frame: any, id: string) => {
        const card = frame.locator(`[data-kp-team-profit="${id}"][data-state="ready"]`).first();
        await card.waitFor({state: 'visible', timeout: 20_000});
        await card.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
        const text = (await card.innerText()).replace(/\s+/g, ' ');
        console.log(`${look} ${id}: ${text}`);
        if (/монтажник|бригад|Зарплата монтажа|ставк/i.test(text)) failures.push(`${look}: crew pay in the manager's card «${text}»`);
        const colors = await card.evaluate((el: HTMLElement) => [getComputedStyle(el).backgroundColor, getComputedStyle(el.querySelector('b') as Element).color]);
        if (theme === 'light' && !/rgb\(255, 255, 255\)/.test(colors[0])) failures.push(`${look}: the card is not white in the light theme ${colors}`);
        if (theme === 'emerald' && /rgb\(255, 255, 255\)/.test(colors[0])) failures.push(`${look}: a white card in the dark theme ${colors}`);
        return text;
      };

      await write(false);
      const staff = await signIn(manager);
      if (!phone) {
        const solar = await kp(staff.page, SOLAR);
        const text = await teamCard(solar, SOLAR);
        if (!/Себестоимость[\s\S]*Валовая прибыль[\s\S]*%/.test(text)) failures.push(`${look}: no cost and profit on the solar project «${text}»`);
        await shot(staff.page, '1-manager-solar');
      }
      const before = await kp(staff.page, SMART);
      const estimate = await teamCard(before, SMART);
      if (!/по цене закупки из каталога/.test(estimate)) failures.push(`${look}: no estimate note before the purchase «${estimate}»`);
      if (!/нет блока питания/.test(estimate)) failures.push(`${look}: no note that the project has no power block «${estimate}»`);
      await shot(staff.page, '2-manager-smart-before-purchase');
      if (!phone) {
        await write(true);
        const after = await kp(staff.page, SMART);
        const bought = await teamCard(after, SMART);
        if (/по цене закупки из каталога/.test(bought)) failures.push(`${look}: still the estimate after the purchase «${bought}»`);
        if (bought.includes('2,100') || bought.includes('2100')) failures.push(`${look}: the purchase sum reached the manager «${bought}»`);
        await shot(staff.page, '3-manager-smart-after-purchase');
        const boss = await signIn(owner);
        const own = await kp(boss.page, SMART);
        await own.locator('.modal-content.rp-kpwin').first().waitFor({state: 'visible'});
        if (await own.locator('[data-kp-team-profit]').count()) failures.push(`${look}: the owner got the manager's card in place of his own`);
        const ownCosts = own.locator('[data-kp-economics], [data-kp-auto-costs], .rp-kpwin-costs').first();
        await ownCosts.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
        await shot(boss.page, '4-owner-smart');
        await boss.context.close();
      }
      await staff.context.close();
      console.log(`Team profit: ${look} opened`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    for (const user of [owner, manager]) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
