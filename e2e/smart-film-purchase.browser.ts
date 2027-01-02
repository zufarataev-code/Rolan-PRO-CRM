import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {closeDarkSection, dimTexts, openDarkSection} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-22: smart film is bought from the factory for each project. The owner enters the
// purchase as a row of the project's costs — the film and the sum — and the CRM divides it by the
// smart services' sq ft. This opens the real legacy CRM, enters it in the project's estimate
// («Прямые расходы проекта») and in the input card («Расходы»), and saves screenshots of both.
const OUT = 'test-results/smart-film-purchase';
// fmtMoneyCents drops «.00» on whole dollars, so $5.00 per sq ft reads «$5 за sq ft».
const FIVE_PER_SQFT = /\$5(\.00)?\s*за sq ft/;
const CLIENT_ID = 'e2e-smart-buy-client';
const LIVE_ID = 'e2e-smart-buy-live';
const HISTORY_ID = 'e2e-smart-buy-history';

async function shot(target: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  // The legacy CRM re-renders a block after a change, so an element screenshot can lose its node
  // mid-capture («Element is not attached to the DOM»). The locator is lazy: wait and take it again.
  for (let attempt = 1; ; attempt += 1) {
    try {
      if (typeof target.waitFor === 'function') await target.waitFor({state: 'visible', timeout: 10_000});
      await target.screenshot({path, type: 'jpeg', quality: 70});
      break;
    } catch (error) {
      if (attempt >= 4 || !/not attached|detached|not stable|not visible/i.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const failures: string[] = [];
  const report: string[] = [];
  let browser: any;
  try {
    const testPassword = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(testPassword)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const context = await browser.newContext({viewport: {width: 1440, height: 1000}, timezoneId: 'America/Los_Angeles'});
    await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
    const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password: testPassword}});
    assert.equal(login.status(), 200);
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));

    let response = await context.request.get(base + '/api/v1/legacy-crm/state');
    if (response.status() === 404) {
      const init = await context.request.put(base + '/api/v1/legacy-crm/state', {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}});
      assert.equal(init.status(), 200);
      response = await context.request.get(base + '/api/v1/legacy-crm/state');
    }
    assert.equal(response.status(), 200, await response.text());
    const state = (await response.json()).data;
    const now = new Date().toISOString();
    const ownerId = state.payload.users.find((u: any) => u.role === 'owner')?.id || null;
    state.payload.settings.catalog = [...(state.payload.settings.catalog || []).filter((f: any) => f.id !== 'e2e-smart95'),
      {id: 'e2e-smart95', category: 'smart', brand: 'Smart Prime', model: 'Imperial 95', costPerSqft: 0}];
    state.payload.settings.serviceOfferings = [...(state.payload.settings.serviceOfferings || []).filter((x: any) => x.id !== 'e2e-smart-install'),
      {id: 'e2e-smart-install', name: 'Smart film installation', direction: 'smart', pricePerSqft: 45, installerRatePerSqft: 5, filmIds: ['e2e-smart95'], active: true}];
    state.payload.clients = (state.payload.clients || []).filter((c: any) => c.id !== CLIENT_ID).concat({id: CLIENT_ID, name: 'QA Smart Client', phone: '+13105550188', email: 'qa-smart@example.com', source: 'google', createdAt: now, address: '1200 Wilshire Blvd, Los Angeles, CA 90017'});
    // The distance is already known: the public map lookup is not part of this check, and its late answer redraws the window.
    const live = {id: LIVE_ID, number: 'QA-SMART-1', clientId: CLIENT_ID, status: 'measurement_done', createdAt: now, managerId: ownerId, distanceKm: 32,
      serviceType: 'smart_film', serviceTypes: ['smart_film'], installerIds: [], extraServices: [], extraExpenses: [], timeline: [],
      measurements: {rooms: [{id: 'r1', name: 'Conference room', windows: [
        {id: 'w1', measureScope: 'smart_film', offeringId: 'e2e-smart-install', offeringName: 'Smart film installation', catalogId: 'e2e-smart95', width: 1219, height: 2438, qty: 2, pricePerSqft: 45},
      ]}]}};
    const historyProject = {id: HISTORY_ID, number: 'QA-SMART-H', clientId: CLIENT_ID, status: 'new', createdAt: now, managerId: ownerId, distanceKm: 32,
      quickEntry: true, quickEntryDraft: true, serviceType: 'smart_film', installerIds: [], extraExpenses: [], timeline: [], measurements: {rooms: []},
      extraServices: [{id: 'h1', quickProjectLine: true, label: 'Smart film installation', offeringId: 'e2e-smart-install', catalogId: 'e2e-smart95', unit: 'sqft', qty: 53, price: 2400}]};
    state.payload.orders = (state.payload.orders || []).filter((o: any) => ![LIVE_ID, HISTORY_ID].includes(o.id)).concat(live, historyProject);
    const saved = await context.request.put(base + '/api/v1/legacy-crm/state', {data: state});
    assert.equal(saved.status(), 200, await saved.text());

    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));

    // 1. The project's estimate: the purchase row in «Прямые расходы проекта» reads «Не внесена», then the owner enters it.
    await page.goto(`${base}/legacy-crm?workspace=project&check=1#/order/${LIVE_ID}`, {waitUntil: 'networkidle'});
    await page.reload({waitUntil: 'networkidle'});
    await page.waitForFunction(() => typeof (window as any).openProjectEstimateWorkspace === 'function');
    await page.evaluate((id: string) => (window as any).openProjectEstimateWorkspace(id), LIVE_ID);
    await page.locator('[data-estimate-page="costs"]').click();
    const row = () => page.locator('[data-workspace="project-estimate"] tr.smart-film-purchase').first();
    await row().waitFor({state: 'visible', timeout: 15_000});
    await row().scrollIntoViewIfNeeded();
    report.push(`estimate before: ${await row().getAttribute('data-smart-film-purchase')}`);
    if (await row().getAttribute('data-smart-film-purchase') !== 'missing') failures.push('estimate: a project with no purchase is not marked «не внесена»');
    const blocks = await page.locator('.smart-film-purchase').count();
    if (blocks !== 1) failures.push(`estimate: ${blocks} purchase places on the screen, not one`);
    await row().locator('input[type="number"]').fill('320');
    // The distance arriving while the owner is still typing the bill must not wipe it.
    await page.evaluate((id: string) => (window as any).projectDistanceRefresh(id), LIVE_ID);
    const typed = await row().locator('input[type="number"]').inputValue();
    if (typed !== '320') failures.push(`estimate: a late redraw left «${typed}» instead of the typed 320`);
    await row().locator('input[type="number"]').dispatchEvent('change');
    // The redraw that waited for the typed bill runs within a second after it is taken.
    await page.waitForTimeout(1_500);
    const entered = await row().getAttribute('data-smart-film-purchase');
    report.push(`estimate after: ${entered}`);
    if (entered !== 'entered') failures.push(`estimate: after 320 the row reads ${entered}`);
    const perSqft = (await row().locator('[data-smart-film-per-sqft]').textContent()) || '';
    report.push(`estimate per sq ft: ${perSqft}`);
    if (!FIVE_PER_SQFT.test(perSqft)) failures.push(`estimate: 320 over 64 sq ft reads «${perSqft}», not $5 за sq ft`);
    const costs = row().locator('xpath=ancestor::section[1]');
    await costs.scrollIntoViewIfNeeded();
    await shot(costs, 'raschet-proekta-rashody-1440');
    await page.locator('[data-estimate-page="services"]').click();
    const material = (await page.locator('[data-workspace="project-estimate"] tr[data-project-line] td[data-label="Материал"]').first().textContent()) || '';
    report.push(`estimate line material: ${material.trim()}`);
    if (!material.includes('320')) failures.push(`estimate: the smart service's material reads «${material.trim()}», not the purchase`);
    const cost = await page.evaluate((id: string) => (window as any).orderFilmCost((window as any).getOrder(id)), LIVE_ID);
    report.push(`film cost after purchase: ${cost}`);
    if (Math.abs(Number(cost) - 320) > 0.01) failures.push(`estimate: film cost is ${cost}, not the purchase 320`);
    await page.evaluate(() => (window as any).closeModal());

    // 2. The input card of a completed project: the same row in «Расходы», in that card's own fields.
    await page.goto(`${base}/legacy-crm?workspace=project&check=1#/order/${HISTORY_ID}`, {waitUntil: 'networkidle'});
    await page.reload({waitUntil: 'networkidle'});
    const hist = () => page.locator('.hist-expenses .smart-film-purchase').first();
    try {
      await hist().waitFor({state: 'visible', timeout: 15_000});
      await hist().scrollIntoViewIfNeeded();
      const histBlocks = await page.locator('.smart-film-purchase').count();
      if (histBlocks !== 1) failures.push(`history: ${histBlocks} purchase places on the screen, not one`);
      await hist().locator('input[type="number"]').fill('265');
      await hist().locator('input[type="number"]').dispatchEvent('change');
      await page.waitForTimeout(400);
      report.push(`history after: ${await hist().getAttribute('data-smart-film-purchase')}`);
      const histPer = (await hist().locator('[data-smart-film-per-sqft]').textContent()) || '';
      report.push(`history per sq ft: ${histPer}`);
      if (!FIVE_PER_SQFT.test(histPer)) failures.push(`history: 265 over 53 sq ft reads «${histPer}», not $5 за sq ft`);
      const section = page.locator('.hist-expenses').first();
      await section.scrollIntoViewIfNeeded();
      await shot(section, 'kartochka-vvoda-rashody-1440');
      await shot(page.locator('.hist-econ').first(), 'kartochka-vvoda-pribyl-1440');
    } catch (error) {
      failures.push(`history card: row not shown (${(error as Error).message.split('\n')[0]})`);
      await shot(page, 'history-page-1440');
    }

    // 3. The same estimate in the dark theme inside /crm: no light text on the window's light sheet.
    const dark = await openDarkSection(context, base, `/crm/projects/${LIVE_ID}`);
    await dark.frame.evaluate((id: string) => (window as any).openProjectEstimateWorkspace(id), LIVE_ID);
    await dark.frame.locator('[data-estimate-page="costs"]').click();
    const darkRow = dark.frame.locator('[data-workspace="project-estimate"] tr.smart-film-purchase').first();
    await darkRow.waitFor({state: 'visible', timeout: 15_000});
    await darkRow.scrollIntoViewIfNeeded();
    await shot(dark.page, 'raschet-proekta-temnaya-1440');
    const dim = await dimTexts(dark.frame, '.modal-content');
    report.push(`dark estimate under 4.5: ${JSON.stringify(dim)}`);
    const unreadable = dim.filter((item) => item.ratio < 3);
    if (unreadable.length) failures.push(`dark estimate: text cannot be read ${JSON.stringify(unreadable)}`);
    await closeDarkSection(dark.page);

    if (errors.length) failures.push(`page errors ${JSON.stringify(errors)}`);
    await context.close();
    console.log(report.join('\n'));
    assert.deepEqual(failures, []);
  } catch (error) {
    if (browser) for (const context of browser.contexts()) for (const page of context.pages()) {
      await page.screenshot({path: `${OUT}/failure.png`}).catch(() => {});
    }
    console.log(report.join('\n'));
    throw error;
  } finally {
    await browser?.close();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: 'primary'}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
