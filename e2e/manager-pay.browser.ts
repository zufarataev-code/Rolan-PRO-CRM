import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {closeDarkSection, dimTexts, openDarkSection} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';
import {PAY_CLIENT_ID, PAY_FILM, PAY_FILM_NO_STOCK, PAY_OFFERING, PAY_ROLL, payExpense, payProject} from './manager-pay-data';

// Owner, 2026-12-22: the manager's plan is counted in sales, the percent only from closed projects;
// rework that is not his fault does not lower it; projects under 20% and big discounts are shown to the owner.
const OUT = 'test-results/manager-pay';
const OTHER_ID = 'e2epay-second-manager';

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

/** The visible screen, or one block of it when a locator is given. */
async function shot(page: any, name: string, block?: any) {
  const path = `${OUT}/${name}.jpg`;
  // The CRM redraws a block when a background sync arrives, so its node can go away mid-capture
  // («Element is not attached to the DOM»). The locator is lazy: wait for it and take it again.
  for (let attempt = 1; ; attempt += 1) {
    try {
      if (block) await block.waitFor({state: 'visible', timeout: 10_000});
      await (block || page).screenshot({path, type: 'jpeg', quality: 60});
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
  const withRole = (code: string) => prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code}}}}, orderBy: {email: 'asc'}});
  const owner = await withRole(ROLE_CODES.OWNER);
  const manager = await withRole(ROLE_CODES.MANAGER);
  const installer = await withRole(ROLE_CODES.INSTALLER);
  const failures: string[] = [];
  const report: string[] = [];
  let browser: any;
  try {
    const testPassword = randomUUID();
    for (const user of [owner, manager]) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(testPassword)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const phone = viewport.width < 500;
      const label = `${viewport.width}`;
      const errors: string[] = [];
      const signIn = async (user: {email: string | null}) => {
        const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
        const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: user.email, password: testPassword}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        const page = await context.newPage();
        page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
        page.on('dialog', (dialog: any) => { report.push(`dialog@${label}: ${dialog.message().replace(/\s+/g, ' ').slice(0, 160)}`); dialog.accept(); });
        return {context, page};
      };
      const open = async (page: any, hash: string) => {
        await page.goto(`${base}/legacy-crm?workspace=project&check=1${hash}`, {waitUntil: 'networkidle'});
        await page.reload({waitUntil: 'networkidle'});
      };
      const check = async (page: any, name: string, scope?: string) => {
        const result = await overflowOf(page, scope);
        report.push(`${name}@${label}: ${JSON.stringify(result)}`);
        if (phone && (result.scroll > result.inner || result.offenders.length)) failures.push(`${name}@${label} scrolls sideways: ${JSON.stringify(result)}`);
      };

      const boss = await signIn(owner);
      const stateUrl = base + '/api/v1/legacy-crm/state';
      if ((await boss.context.request.get(stateUrl)).status() === 404) {
        const init = await boss.context.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}});
        assert.equal(init.status(), 200);
      }
      const response = await boss.context.request.get(stateUrl);
      assert.equal(response.status(), 200, await response.text());
      const state = (await response.json()).data;
      const payload = state.payload;
      const cardOf = (user: {email: string | null}) => payload.users.find((item: any) => String(item.email || '').toLowerCase() === String(user.email).toLowerCase());
      const managerCard = cardOf(manager), installerCard = cardOf(installer);
      assert.ok(managerCard && installerCard, 'the team is linked to the legacy cards');
      const now = new Date();
      // Same civil month as the manager's browser and business payroll. At UTC
      // midnight on Jan 1 it is still Dec 31 in Los Angeles: UTC would seed
      // future terms, hide the present plan and make the genuine assertions time out.
      const month = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'}).format(now).slice(0, 7);
      const closedAt = now.toISOString();
      const ids = {rework: `e2epay-${label}-1`, thin: `e2epay-${label}-2`, held: `e2epay-${label}-3`, active: `e2epay-${label}-4`, other: `e2epay-${label}-5`};
      const team = {managerId: managerCard.id, installerId: installerCard.id};
      managerCard.payConfig = {type: 'commission', commissionPct: 5, commissionBase: 'gross', baseSalary: 2000, profitTerms: [{since: month, baseSalary: 1500, pct: 5, metPct: 7, plan: 50000, teamOf: OTHER_ID, teamPct: 1}]};
      // The second manager: his own terms, and 1% of his closed projects for the first one.
      payload.users = payload.users.filter((item: any) => item.id !== OTHER_ID).concat([{id: OTHER_ID, name: 'QA Второй менеджер', role: 'manager', active: true, phone: '', email: '',
        payConfig: {type: 'commission', commissionPct: 5, commissionBase: 'gross', baseSalary: 0, profitTerms: [{since: month, baseSalary: 1234, pct: 5, metPct: 7, plan: 31234}]}}]);
      const replace = (list: any[] | undefined, rows: any[]) => (list || []).filter(item => !rows.some(row => row.id === item.id)).concat(rows);
      payload.settings.catalog = replace(payload.settings.catalog, [PAY_FILM, PAY_FILM_NO_STOCK]);
      payload.settings.serviceOfferings = replace(payload.settings.serviceOfferings, [PAY_OFFERING]);
      payload.inventory = replace(payload.inventory, [PAY_ROLL]);
      payload.clients = replace(payload.clients, [{id: PAY_CLIENT_ID, name: 'QA Pay Client', phone: '+13105550822', email: 'qa-pay@example.com', createdAt: closedAt}]);
      payload.orders = (payload.orders || []).filter((o: any) => !String(o.id).startsWith('e2epay-')).concat([
        payProject({...team, id: ids.rework, number: 'QA-PAY-1', status: 'completed', qty: 30, closedAt, expenses: [payExpense(`${ids.rework}-e`, 'Переделка двух окон', 600, 'installer')]}),
        payProject({...team, id: ids.thin, number: 'QA-PAY-2', status: 'completed', qty: 12, closedAt, price: 4.5}),
        payProject({...team, id: ids.held, number: 'QA-PAY-3', status: 'completed', qty: 8, closedAt, noFilm: true}),
        payProject({...team, id: ids.active, number: 'QA-PAY-4', status: 'installation_scheduled', qty: 10, price: 11, expenses: [payExpense(`${ids.active}-e`, 'Переделка одного окна', 200)]}),
        payProject({...team, managerId: OTHER_ID, id: ids.other, number: 'QA-PAY-5', status: 'completed', qty: 10, closedAt}),
      ]);
      const saved = await boss.context.request.put(stateUrl, {data: state});
      assert.equal(saved.status(), 200, await saved.text());

      // 1. The manager: sales plan, what waits for the owner, projects in progress, his terms.
      const staff = await signIn(manager);
      await open(staff.page, '#/section/payroll');
      const pay = staff.page.locator('[data-manager-pay]').first();
      await staff.page.locator('[data-manager-plan]').first().waitFor({state: 'visible', timeout: 20_000});
      const text = (await pay.innerText()).replace(/\s+/g, ' ');
      report.push(`manager@${label}: ${text}`);
      for (const [name, pattern] of [['plan', /План продаж на /], ['held', /Ждут проверки расходов у владельца: QA-PAY-3/], ['active', /В работе: 1/], ['terms', /Мои условия/], ['example', /Примеры за месяц/],
        ['the other manager\'s percent', /Заказы другого менеджера \(QA Второй менеджер\): ещё 1%/], ['its sum', /с заказов другого менеджера \$/]] as const) {
        if (!pattern.test(text)) failures.push(`manager@${label}: no ${name}`);
      }
      const hidden = await staff.page.evaluate(() => ['[data-low-margin-report]', '[data-discount-report]', '[data-project-discount]', '[data-profit-terms]'].filter(selector => document.querySelector(selector)));
      if (hidden.length) failures.push(`manager@${label} sees the owner's blocks: ${hidden.join(', ')}`);
      if (/монтажник[а-я]*[^.]{0,30}\$/i.test(text)) failures.push(`manager@${label}: installer pay on his screen`);
      if (!(await staff.page.locator('body').innerText()).includes('1% от прибыли заказа QA-PAY-5')) failures.push(`manager@${label}: no line for the other manager's project`);
      await check(staff.page, 'manager-pay');
      await pay.scrollIntoViewIfNeeded();
      await shot(staff.page, `manager-pay-${label}`, pay);
      const ownStatement = staff.page.locator('.payroll-week-statement').first();
      await ownStatement.waitFor({state: 'visible', timeout: 10_000});
      const statementText = (await ownStatement.innerText()).replace(/\s+/g, ' ');
      report.push(`statement@${label}: ${statementText}`);
      if (/Силикон|ожидает закрытия/.test(statementText)) failures.push(`statement@${label}: crew details in the manager's lines`);
      await shot(staff.page, `statement-${label}`, ownStatement);
      await open(staff.page, '#/section/reports');
      const reportBlocks = await staff.page.locator('[data-low-margin-report], [data-discount-report]').count();
      if (reportBlocks) failures.push(`manager@${label} sees the owner's lists in reports`);
      await open(staff.page, `#/order/${ids.active}`);
      const chips = await staff.page.locator('[data-project-discount]').count();
      if (chips) failures.push(`manager@${label} sees the discount mark`);
      // The other manager's terms do not reach his browser, and his own save does not erase them.
      const seen = await staff.context.request.get(stateUrl);
      assert.equal(seen.status(), 200, await seen.text());
      const own = (await seen.json()).data;
      const otherPay = own.payload.users.find((item: any) => item.id === OTHER_ID)?.payConfig;
      // 1234 and 31234 as whole numbers: a random user id can hold these digits too. The place found is printed.
      const sent = JSON.stringify([own.payload.users, own.payload.opex]).replace(/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}/gi, 'uuid');
      const leak = sent.match(/.{0,60}(?<![0-9a-z])3?1234(?![0-9a-z]).{0,40}/i)?.[0];
      if (!otherPay || otherPay.profitTerms || leak) failures.push(`manager@${label} receives the other manager's terms: ${JSON.stringify(otherPay)} ${leak || ''}`);
      const back = await staff.context.request.put(stateUrl, {data: own});
      assert.equal(back.status(), 200, await back.text());
      const kept = (await (await boss.context.request.get(stateUrl)).json()).data.payload.users.find((item: any) => item.id === OTHER_ID)?.payConfig?.profitTerms?.[0];
      if (kept?.baseSalary !== 1234 || kept?.plan !== 31234) failures.push(`manager@${label}: his save changed the other manager's terms: ${JSON.stringify(kept)}`);
      await staff.context.close();

      // 2. The owner: the terms in the employee card.
      const page = boss.page;
      await open(page, '#/section/payroll');
      await page.evaluate((id: string) => (window as any).openUserPayConfig(id), managerCard.id);
      const form = page.locator('[data-profit-terms]');
      await form.waitFor({state: 'visible', timeout: 10_000});
      const team1 = await page.evaluate(() => ['pc-profitTeamOf', 'pc-profitTeamPct'].map(id => (document.getElementById(id) as HTMLInputElement | null)?.value));
      if (team1[0] !== OTHER_ID || team1[1] !== '1') failures.push(`terms-form@${label}: the other manager's percent is not shown: ${team1.join('/')}`);
      await form.scrollIntoViewIfNeeded();
      await check(page, 'terms-form', '.modal-content');
      await shot(page, `terms-form-${label}`);
      // An empty plan is asked about, not saved.
      const planField = page.locator('#pc-profitPlan');
      await planField.fill('');
      await page.evaluate((id: string) => (window as any).saveUserPayConfig(id), managerCard.id);
      if (!(await form.isVisible())) failures.push(`terms-form@${label}: saved without a plan`);
      await page.locator('#crm-notice-ok').click();
      await page.evaluate(() => (window as any).closeModal());

      // 3. «Чья ошибка» beside a rework expense, and the discount mark on the project.
      await open(page, `#/order/${ids.active}`);
      // The overview follows the theme (light cards in the light one): the discount mark and the total beside it must be readable.
      await page.locator('.project-service-footer [data-project-total] [data-project-discount]').waitFor({state: 'visible', timeout: 10_000});
      const dimTotal = await dimTexts(page, '.project-service-footer [data-project-total]');
      report.push(`project-total@${label}: ${JSON.stringify(dimTotal)}`, `project-overview@${label}: ${JSON.stringify(await dimTexts(page, '.order-clean-shell'))}`);
      for (const item of dimTotal.filter(text => text.ratio < 3)) failures.push(`project-total@${label}: «${item.text}» ${item.ink} on ${item.ground}, ${item.ratio}:1`);
      await page.locator('.project-service-footer [data-project-total]').scrollIntoViewIfNeeded();
      await shot(page, `project-total-${label}`, page.locator('.project-service-footer [data-project-total]'));
      await open(page, `#/order/${ids.active}`);
      await page.evaluate((id: string) => (window as any).openProjectEstimateWorkspace(id), ids.active);
      await page.locator('[data-estimate-page="costs"]').click();
      const fault = page.locator('.modal-content [data-expense-fault] select').first();
      await fault.waitFor({state: 'visible', timeout: 10_000});
      await fault.selectOption('installer');
      await page.waitForTimeout(400);
      const mark = await page.evaluate((id: string) => (window as any).getOrder(id).extraExpenses[0].fault || '', ids.active);
      if (mark !== 'installer') failures.push(`fault@${label}: not saved, got «${mark}»`);
      const faultAgain = page.locator('.modal-content [data-expense-fault] select').first();
      await faultAgain.waitFor({state: 'visible', timeout: 10_000});
      if (await faultAgain.inputValue() !== 'installer') failures.push(`fault@${label}: form lost the saved selection`);
      await faultAgain.scrollIntoViewIfNeeded();
      await check(page, 'expense-fault', '.modal-content');
      await shot(page, `expense-fault-${label}`);
      await page.evaluate(() => (window as any).closeModal());

      // 4. The owner's lists: low margin, projects without costs, discounts.
      await open(page, '#/section/reports');
      const low = page.locator('[data-low-margin-report]'), discount = page.locator('[data-discount-report]');
      await low.waitFor({state: 'visible', timeout: 10_000});
      const lowText = (await low.innerText()).replace(/\s+/g, ' '), discountText = (await discount.innerText()).replace(/\s+/g, ' ');
      report.push(`low@${label}: ${lowText}`, `discount@${label}: ${discountText}`);
      if (!lowText.includes('QA-PAY-2')) failures.push(`low@${label}: the thin project is missing`);
      if (!/Расходы не внесены.*QA-PAY-3/.test(lowText)) failures.push(`low@${label}: the project without costs is missing`);
      if (!discountText.includes('QA-PAY-2') || !discountText.includes('QA-PAY-4')) failures.push(`discount@${label}: a discounted project is missing`);
      await check(page, 'owner-lists');
      await low.scrollIntoViewIfNeeded();
      await shot(page, `low-margin-${label}`, low);
      await shot(page, `discounts-${label}`, discount);

      // 5. The terms form in the dark theme inside /crm.
      const dark = await openDarkSection(boss.context, base, '/crm/section/payroll');
      const statement = dark.frame.locator('.payroll-week-statement').first();
      await statement.waitFor({state: 'visible', timeout: 15_000});
      await statement.scrollIntoViewIfNeeded();
      await shot(dark.page, `statement-dark-${label}`);
      const dimStatement = await dimTexts(dark.frame, '.payroll-week-statement');
      report.push(`statement-dark@${label} under 4.5: ${JSON.stringify(dimStatement)}`);
      const lostStatement = dimStatement.filter((item) => item.ratio < 3);
      if (lostStatement.length) failures.push(`statement-dark@${label}: text cannot be read ${JSON.stringify(lostStatement)}`);
      await dark.frame.evaluate((id: string) => (window as any).openUserPayConfig(id), managerCard.id);
      const darkForm = dark.frame.locator('[data-profit-terms]');
      await darkForm.waitFor({state: 'visible', timeout: 15_000});
      await darkForm.scrollIntoViewIfNeeded();
      await shot(dark.page, `terms-form-dark-${label}`);
      const dim = await dimTexts(dark.frame, '.modal-content');
      report.push(`terms-form-dark@${label} under 4.5: ${JSON.stringify(dim)}`);
      const unreadable = dim.filter((item) => item.ratio < 3);
      if (unreadable.length) failures.push(`terms-form-dark@${label}: text cannot be read ${JSON.stringify(unreadable)}`);
      await closeDarkSection(dark.page);

      if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
      await boss.context.close();
      console.log(`Manager pay: ${label}px checked`);
    }
    console.log(report.join('\n'));
    assert.deepEqual(failures, []);
  } catch (error) {
    if (browser) for (const context of browser.contexts()) for (const page of context.pages()) await shot(page, 'failure').catch(() => {});
    console.log(report.join('\n'), failures.join('\n'));
    throw error;
  } finally {
    await browser?.close();
    for (const user of [owner, manager]) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password}});
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: 'primary'}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
