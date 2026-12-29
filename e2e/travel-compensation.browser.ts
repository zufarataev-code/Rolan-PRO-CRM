import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-22: the road compensation is typed on the project for each installer and is its
// own line «Компенсация за дорогу» in «Зарплата» and in the installer's own pay. This opens the
// real legacy CRM, checks the three places and saves screenshots.
const OUT = 'test-results/travel-compensation';
const CLIENT_ID = 'e2e-road-client';
const ORDER_ID = 'e2e-road-project';
let A = '';
let B = '';
let installerEmail = '';

async function overflowOf(page: any, scope?: string) {
  return page.evaluate((selector: string | undefined) => {
    const inner = window.innerWidth;
    const clipped = (el: Element | null): boolean => {
      for (let node = el?.parentElement; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (['auto', 'scroll', 'hidden', 'clip'].includes(style.overflowX) && node.getBoundingClientRect().right <= inner + 1) return true;
      }
      return false;
    };
    const root = selector ? document.querySelector(selector) : document.body;
    const offenders: string[] = [];
    for (const el of Array.from((root || document.body).querySelectorAll('*'))) {
      const box = (el as HTMLElement).getBoundingClientRect();
      if (!box.width || !box.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (box.right > inner + 1 && !clipped(el)) { offenders.push(`${el.tagName.toLowerCase()}.${String((el as HTMLElement).className || '').split(/\s+/)[0]} right=${Math.round(box.right)}`); if (offenders.length >= 8) break; }
    }
    return {scroll: document.documentElement.scrollWidth, inner, offenders};
  }, scope);
}

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 60});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

function laYmd(date: Date) {
  return new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'}).format(date);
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
    let seeded = false;
    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const phone = viewport.width < 500;
      const label = `${viewport.width}`;
      const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password: testPassword}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      if (!seeded) {
        let response = await context.request.get(base + '/api/v1/legacy-crm/state');
        if (response.status() === 404) {
          const init = await context.request.put(base + '/api/v1/legacy-crm/state', {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}});
          assert.equal(init.status(), 200);
          response = await context.request.get(base + '/api/v1/legacy-crm/state');
        }
        assert.equal(response.status(), 200, await response.text());
        const state = (await response.json()).data;
        // Installed yesterday, so the project is in this week's or last week's payroll; the page opens that week.
        const done = new Date(Date.now() - 86400000);
        const now = done.toISOString();
        state.payload.settings.catalog = [...(state.payload.settings.catalog || []).filter((f: any) => f.id !== 'e2e-road-solar'),
          {id: 'e2e-road-solar', category: 'solar', brand: 'QA', model: 'Solar 20', retailPerSqft: 12, costPerSqft: 3}];
        // The installers the test database already has (the server keeps the team from its own table).
        const installers = (state.payload.users || []).filter((u: any) => u.role === 'installer' && u.active !== false);
        assert.ok(installers.length, 'the test database has no installer');
        A = installers[0].id;
        B = (installers[1] || installers[0]).id;
        installerEmail = String(installers[0].email || '').toLowerCase();
        state.payload.clients = (state.payload.clients || []).filter((c: any) => c.id !== CLIENT_ID).concat({id: CLIENT_ID, name: 'QA Road Client', phone: '+13105550142', email: 'qa-road@example.com', createdAt: now});
        state.payload.orders = (state.payload.orders || []).filter((o: any) => o.id !== ORDER_ID).concat({
          id: ORDER_ID, number: 'QA-ROAD-1', clientId: CLIENT_ID, status: 'completed', createdAt: now, paidAt: now, actSignedAt: now,
          installationAt: now, installationDoneAt: now, paid: 1500, depositReceived: true, complexity: 'standard',
          installerIds: A === B ? [A] : [A, B], extraExpenses: [], travelCompensation: A === B ? {[A]: 100} : {[A]: 100, [B]: 120},
          measurements: {rooms: [{id: 'r1', name: 'Импорт', windows: [{id: 'w1', name: 'Импорт', width: 2000, height: 2000, qty: 1, actualWidth: 2000, actualHeight: 2000, actualQty: 1, side: 'in', filmType: 'QA — Solar 20', catalogId: 'e2e-road-solar'}]}]},
          extraServices: [{id: 'l1', type: 'custom', label: 'Услуга по проекту (импорт Wiz)', qty: 1, price: 1500, cost: 0}],
          timeline: [{at: now, key: 'orderCreated', by: null}], notes: 'QA road compensation.', _imported: true, _importSource: 'wiz', _wizCode: 'road-1', _wizPrice: 1500,
        });
        const saved = await context.request.put(base + '/api/v1/legacy-crm/state', {data: state});
        assert.equal(saved.status(), 200, await saved.text());
        seeded = true;
      }
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
      page.on('dialog', (dialog: any) => dialog.dismiss());
      const check = async (name: string, scope?: string) => {
        const result = await overflowOf(page, scope);
        report.push(`${name}@${label}: ${JSON.stringify(result)}`);
        if (phone && (result.scroll > result.inner || result.offenders.length)) failures.push(`${name}@${label} scrolls sideways: ${JSON.stringify(result)}`);
      };

      // 1. The project's entry card: the owner types a sum for each installer.
      await page.goto(`${base}/legacy-crm?workspace=project&check=1#/order/${ORDER_ID}`, {waitUntil: 'networkidle'});
      await page.reload({waitUntil: 'networkidle'});
      await page.locator('[data-history-card]').waitFor({state: 'visible', timeout: 15_000});
      const section = page.locator('[data-travel-compensation]');
      await section.waitFor({state: 'visible', timeout: 5_000});
      await section.scrollIntoViewIfNeeded();
      const fields = await section.locator('input[type=number]').evaluateAll((inputs: HTMLInputElement[]) => inputs.map(input => input.value));
      report.push(`card@${label}: ${JSON.stringify(fields)}`);
      if (JSON.stringify(fields) !== JSON.stringify(A === B ? ['100'] : ['100', '120'])) failures.push(`card@${label}: the sums are not in the card: ${JSON.stringify(fields)}`);
      await check('card');
      await shot(page, `kartochka-kompensaciya-${label}`);
      const econ = page.locator('[data-hist-economics]');
      if (await econ.count()) {
        await econ.scrollIntoViewIfNeeded();
        const text = (await econ.innerText()).replace(/\s+/g, ' ');
        if (!/Компенсация за дорогу/.test(text)) failures.push(`profit@${label}: no road line: ${text.slice(0, 300)}`);
        await shot(page, `pribyl-kompensaciya-${label}`);
      }

      // 2. «Зарплата», the week of the installation: its own line «Компенсация за дорогу».
      await page.goto(`${base}/legacy-crm?workspace=project&check=1#/section/payroll`, {waitUntil: 'networkidle'});
      await page.reload({waitUntil: 'networkidle'});
      await page.waitForFunction(() => typeof (window as any).renderPayroll === 'function');
      const doneDay = laYmd(new Date(Date.now() - 86400000));
      const thisMonday = await page.evaluate(() => (window as any).payrollPeriodBounds('week', 0).startYmd);
      // On Monday the installation day is last week's Sunday, so open that payroll week.
      if (doneDay < thisMonday) await page.evaluate(() => (window as any).crmPeriodSet('payroll', 'week', -1));
      await page.waitForTimeout(300);
      const line = page.locator('.payroll-statement-line', {hasText: 'Компенсация за дорогу'}).first();
      if (!(await line.count())) failures.push(`payroll@${label}: no «Компенсация за дорогу» line`);
      else { await line.scrollIntoViewIfNeeded(); await check('payroll'); }
      await shot(page, `zarplata-kompensaciya-${label}`);

      // 3. The installer's own pay page shows the same road line.
      const installer = await prisma.user.findFirst({where: {OR: [{legacy_user_ids: {has: A}}, ...(installerEmail ? [{email: installerEmail}] : [])]}});
      assert.ok(installer, `no account for installer ${A}`);
      const installerPassword = randomUUID();
      await prisma.user.update({where: {user_id: installer.user_id}, data: {must_change_password: false, password_hash: hashPassword(installerPassword)}});
      const own = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      try {
        const ownLogin = await own.request.post(base + '/api/v1/auth/login', {data: {email: installer.email, password: installerPassword}});
        assert.equal(ownLogin.status(), 200, 'installer login failed');
        await own.addCookies((await own.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        const ownPage = await own.newPage();
        await ownPage.goto(`${base}/crm/section/payroll`, {waitUntil: 'domcontentloaded'});
        const ownFrame = ownPage.frameLocator('iframe[title="Зарплата"]');
        // His own pay names the road line «Дорога». The owner's «Зарплата» says «Компенсация за дорогу».
        const ownLine = ownFrame.getByText('Дорога', {exact: true}).first();
        await ownLine.waitFor({state: 'visible', timeout: 20_000}).catch(() => {});
        if (await ownLine.count()) await ownLine.scrollIntoViewIfNeeded();
        const cabinet = (await ownFrame.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
        report.push(`cabinet@${label}: ${cabinet.slice(0, 240)}`);
        if (!/Дорога/.test(cabinet) || !/\$100\.00/.test(cabinet)) failures.push(`cabinet@${label}: no road line: ${cabinet.slice(0, 240)}`);
        await shot(ownPage, `kabinet-montazhnika-kompensaciya-${label}`);
      } finally {
        await own.close();
        await prisma.user.update({where: {user_id: installer.user_id}, data: {password_hash: installer.password_hash, must_change_password: installer.must_change_password}});
      }
      if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
      await context.close();
      console.log(`Road compensation: ${label}px checked`);
    }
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
