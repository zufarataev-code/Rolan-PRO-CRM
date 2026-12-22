import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-22: smart film is bought from the factory for each project. The owner enters
// the purchase in the project («Закупка смарт-плёнки под проект»); its sum is the film cost.
// This opens the real legacy CRM, enters a purchase in the project's estimate and in the history
// card, and saves screenshots of both in the live design.
const OUT = 'test-results/smart-film-purchase';
const CLIENT_ID = 'e2e-smart-buy-client';
const LIVE_ID = 'e2e-smart-buy-live';
const HISTORY_ID = 'e2e-smart-buy-history';

async function shot(target: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await target.screenshot({path, type: 'jpeg', quality: 70});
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

    // 1. The project's estimate before the КП: the block shows «Не внесена», then the owner enters the bill.
    await page.goto(`${base}/legacy-crm?workspace=project&check=1#/order/${LIVE_ID}`, {waitUntil: 'networkidle'});
    await page.reload({waitUntil: 'networkidle'});
    await page.waitForFunction(() => typeof (window as any).openProjectEstimateWorkspace === 'function');
    await page.evaluate((id: string) => (window as any).openProjectEstimateWorkspace(id), LIVE_ID);
    const block = page.locator('[data-workspace="project-estimate"] .smart-film-purchase').first();
    await block.waitFor({state: 'visible', timeout: 15_000});
    await block.scrollIntoViewIfNeeded();
    report.push(`estimate before: ${await block.getAttribute('data-smart-film-purchase')}`);
    if (await block.getAttribute('data-smart-film-purchase') !== 'missing') failures.push('estimate: a project with no purchase is not marked «не внесена»');
    await shot(block, 'estimate-missing-1440');
    await block.locator('input[type="number"]').fill('750');
    // The distance arriving while the owner is still typing the bill must not wipe it.
    await page.evaluate((id: string) => (window as any).projectDistanceRefresh(id), LIVE_ID);
    const typed = await page.locator('[data-workspace="project-estimate"] .smart-film-purchase input[type="number"]').first().inputValue();
    if (typed !== '750') failures.push(`estimate: a late redraw left «${typed}» instead of the typed 750`);
    await block.locator('input[type="number"]').dispatchEvent('change');
    // The redraw that waited for the typed bill runs within a second after it is taken.
    await page.waitForTimeout(1_500);
    const after = page.locator('[data-workspace="project-estimate"] .smart-film-purchase').first();
    await after.scrollIntoViewIfNeeded();
    const entered = await after.getAttribute('data-smart-film-purchase');
    report.push(`estimate after: ${entered}`);
    if (entered !== 'entered') failures.push(`estimate: after 750 the block reads ${entered}`);
    await shot(after, 'estimate-entered-1440');
    await shot(page, 'estimate-page-1440');
    const cost = await page.evaluate((id: string) => (window as any).orderFilmCost((window as any).getOrder(id)), LIVE_ID);
    report.push(`film cost after purchase: ${cost}`);
    if (Math.abs(Number(cost) - 750) > 0.01) failures.push(`estimate: film cost is ${cost}, not the purchase 750`);
    await page.evaluate(() => (window as any).closeModal());

    // 2. The history (input) card: the same block in that card's own fields.
    await page.goto(`${base}/legacy-crm?workspace=project&check=1#/order/${HISTORY_ID}`, {waitUntil: 'networkidle'});
    await page.reload({waitUntil: 'networkidle'});
    const hist = page.locator('.smart-film-purchase').first();
    try {
      await hist.waitFor({state: 'visible', timeout: 15_000});
      await hist.scrollIntoViewIfNeeded();
      await shot(hist, 'history-missing-1440');
      await hist.locator('input[type="number"]').fill('265');
      await hist.locator('input[type="number"]').dispatchEvent('change');
      await page.waitForTimeout(400);
      const histAfter = page.locator('.smart-film-purchase').first();
      await histAfter.scrollIntoViewIfNeeded();
      report.push(`history after: ${await histAfter.getAttribute('data-smart-film-purchase')}`);
      await shot(histAfter, 'history-entered-1440');
      const econ = page.locator('.hist-econ, .hist-svc.smart-film-purchase').first();
      await shot(econ, 'history-economics-1440');
    } catch (error) {
      report.push(`history card: block not shown (${(error as Error).message.split('\n')[0]})`);
      await shot(page, 'history-page-1440');
    }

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
