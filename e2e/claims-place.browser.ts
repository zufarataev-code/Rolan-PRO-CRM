import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: the claims bar on top of every project is in the way, a claim is added in its own section.
// A project without an open claim shows nothing; with one it shows a single line that leads to the claim. The
// section has «+ Рекламация» with a search by client, address and number. Made-up projects; a save is answered
// here and never reaches the database, and the workspace is restored after.
const OUT = 'test-results/claims-place';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CLEAN = 'claims-clean', CLAIMED = 'claims-open', DONE = 'claims-done';

function withFixtures(payload: any) {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const owner = payload.users.find((user: any) => user.role === 'owner').id;
  const client = (id: string, name: string, phone: string, address: string) => ({id, name, phone, email: `${id}@example.com`, source: 'google', createdAt: day(-60), address});
  const order = (id: string, number: string, clientId: string, address: string, extra: any = {}) => ({
    id, number, clientId, address, status: 'measurement_done', createdAt: day(-40), managerId: owner, serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [],
    timeline: [], comment: '', paid: 0, measurements: {rooms: [{id: 'r1', name: 'Гостиная', windows: [{id: `${id}-w1`, name: 'Окно 1', measureScope: 'solar_film', width: 1200, height: 1500, qty: 1, pricePerSqft: 14}]}]}, ...extra,
  });
  return {
    ...payload,
    clients: [...(payload.clients || []), client('claims-c1', 'Анна Тестова', '+13105550101', '100 Test Street, Los Angeles, CA 90017'), client('claims-c2', 'Борис Пример', '+13105550102', '200 Sample Avenue, Burbank, CA 91502'), client('claims-c3', 'Example Plaza', '+13105550103', '300 Demo Road, Pasadena, CA 91101')],
    orders: [...(payload.orders || []),
      order(CLEAN, 'R-TEST-101', 'claims-c1', '100 Test Street, Los Angeles, CA 90017'),
      order(CLAIMED, 'R-TEST-202', 'claims-c2', '200 Sample Avenue, Burbank, CA 91502', {complaints: [{id: 'claim-test-1', orderId: CLAIMED, clientId: 'claims-c2', description: 'Пузыри на двух окнах в гостиной', type: 'warranty', source: 'client_call', cause: 'bubbles', status: 'new', photos: [], videos: [], createdAt: day(-0.2), responsibleInstallerIds: [], audit: []}]}),
      order(DONE, 'R-TEST-303', 'claims-c3', '300 Demo Road, Pasadena, CA 91101', {status: 'completed', installationAt: day(-20), installationDoneAt: day(-20), actSignedAt: day(-19), complaints: [{id: 'claim-test-2', orderId: DONE, clientId: 'claims-c3', description: 'Отходит край плёнки у двери', type: 'warranty', source: 'inspection', cause: 'peeling', status: 'new', photos: [], videos: [], createdAt: day(-9), responsibleInstallerIds: [], audit: []}, {id: 'claim-test-3', orderId: DONE, clientId: 'claims-c3', description: 'Скол стекла в углу', type: 'paid', source: 'client_call', cause: 'chip', status: 'new', photos: [], videos: [], createdAt: day(-1), responsibleInstallerIds: [], audit: []}]})],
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
      // Sixteen project pages would each ask the public address services about made-up addresses. They then slow
      // this machine down for the checks that follow, so here they answer «nothing found» at once.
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
      const project = async (id: string, sign = '.order-clean-topbar') => {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        const frame = await crm();
        await frame.locator(sign).first().waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(800);
        return frame;
      };

      const clean = await project(CLEAN);
      assert.equal(await clean.locator('[data-claim-project]').count(), 0, `${look}: a project without claims still shows the claims bar`);
      assert.equal(await clean.getByRole('button', {name: '+ Рекламация'}).count(), 0, `${look}: «+ Рекламация» is still on the project`);
      await shot('1-project-without-claims');

      const claimed = await project(CLAIMED);
      const line = claimed.locator(`[data-claim-project="${CLAIMED}"]`);
      await line.waitFor({state: 'visible', timeout: 10_000});
      const box = await line.boundingBox();
      assert.ok(box && box.height >= 43 && box.height <= 60 && box.x >= 0 && box.x + box.width <= width + 1, `${look}: the claim is not one line ${JSON.stringify(box)}`);
      await shot('2-project-with-open-claim');

      const card = await project(DONE, '[data-history-overview]');
      assert.equal(await card.locator('[data-history-card]').count(), 0, `${look}: completed project opens the history editor automatically`);
      const historicClaim = card.locator(`[data-claim-project="${DONE}"]`);
      assert.equal(await historicClaim.count(), 1, `${look}: two claims must share one link on the completed project overview`);
      await historicClaim.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      const historicSpill = await historicClaim.evaluate((el: HTMLElement) => el.scrollWidth - el.clientWidth);
      assert.ok(historicSpill <= 1, `${look}: two claims do not fit the overview line, ${historicSpill}px over`);
      await shot('3-overview-with-open-claim');
      await card.locator('[data-edit-history]').click();
      await card.locator('[data-history-card]').waitFor({state: 'visible', timeout: 15_000});
      await card.locator(`[data-claim-project="${DONE}"]`).evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      const spill = await card.locator(`[data-claim-project="${DONE}"]`).evaluate((el: HTMLElement) => el.scrollWidth - el.clientWidth);
      assert.ok(spill <= 1, `${look}: two claims do not fit one line, ${spill}px over`);
      await shot('3-entry-card-with-open-claim');

      // A historical editor can open the same claim workflow without leaving the project.
      const historyClaim = card.locator('[data-hist-add-claim]');
      await historyClaim.waitFor({state: 'visible', timeout: 10_000});
      const before = await card.evaluate((id: string) => { const w = window as any; const o = w.getOrder(id); return {status: o.status, paid: o.paid, count: w.db.orders.length, claims: (o.complaints || []).length}; }, DONE);
      await historyClaim.click();
      await card.locator(`[data-claim-create="${DONE}"]`).waitFor({state: 'visible', timeout: 10_000});
      await card.getByRole('button', {name: 'Отмена', exact: true}).click();
      await historyClaim.waitFor({state: 'visible', timeout: 10_000});
      await historyClaim.click();
      await card.locator('#claim-description').fill('Историческая рекламация (тест)');
      await card.locator('[data-claim-create]').getByRole('button', {name: 'Сохранить', exact: true}).click();
      await historyClaim.waitFor({state: 'visible', timeout: 10_000});
      const after = await card.evaluate((id: string) => { const w = window as any; const o = w.getOrder(id); return {status: o.status, paid: o.paid, count: w.db.orders.length, claims: (o.complaints || []).length}; }, DONE);
      assert.deepEqual(after, {...before, claims: before.claims + 1}, `${look}: history claim must not make a new project or change payment/stage`);
      assert.ok(new URL(page.url()).pathname.startsWith(`/crm/projects/${DONE}`), `${look}: the same project remains open`);
      await shot('3b-entry-card-new-claim');

      // The line leads to its claim in the section, in the same shell.
      const source = await project(CLAIMED);
      await source.locator(`[data-claim-project="${CLAIMED}"]`).click();
      await page.waitForURL('**/crm/section/claims', {timeout: 20_000});
      const section = await crm();
      await section.locator('[data-claim-id="claim-test-1"]').waitFor({state: 'visible', timeout: 20_000});
      await page.waitForTimeout(1500);
      assert.equal(new URL(page.url()).pathname, '/crm/section/claims', `${look}: the section did not stay open`);
      await section.locator('[data-claims-list]').evaluate((el: HTMLElement) => el.scrollIntoView({block: 'start'}));
      await shot('4-section');

      // «+ Рекламация»: the project is found by address, the usual form opens and the claim lands in the list.
      await section.getByRole('button', {name: '+ Рекламация'}).click();
      const search = section.locator('#claim-pick-q');
      await search.waitFor({state: 'visible', timeout: 10_000});
      await search.pressSequentially('test');
      assert.ok(await section.locator('[data-claim-pick]').count() >= 1, `${look}: nothing is found`);
      await shot('5-choose-project');
      await search.fill('100 test street');
      assert.equal(await section.locator('[data-claim-pick]').count(), 1, `${look}: the address does not find one project`);
      await section.locator(`[data-claim-pick="${CLEAN}"]`).click();
      await section.locator(`[data-claim-create="${CLEAN}"]`).waitFor({state: 'visible', timeout: 10_000});
      await section.getByText('R-TEST-101 · Анна Тестова').first().waitFor({state: 'visible', timeout: 5_000});
      await section.locator('#claim-description').fill('Царапина на стекле');
      const photoButton = await section.locator('.claim-file-btn').evaluate((el: HTMLElement) => [getComputedStyle(el).webkitTextFillColor, getComputedStyle(el).backgroundColor]);
      assert.match(photoButton[0], /rgb\(247, 2\d\d, 2\d\d\)/, `${look}: dark letters on the dark photo button ${photoButton}`);
      await shot('6-new-claim');
      await section.locator('[data-claim-create]').getByRole('button', {name: 'Сохранить'}).click();
      await section.locator('[data-claims-list]').getByText('Царапина на стекле').waitFor({state: 'visible', timeout: 10_000});
      const wide = await section.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(wide <= 2, `${look}: the section scrolls sideways by ${wide}`);
      await context.close();
      console.log(`Claims in their own section: ${look} opened`);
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
