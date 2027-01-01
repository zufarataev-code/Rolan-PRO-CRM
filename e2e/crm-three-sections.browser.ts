import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {PAY_FILM, PAY_FILM_NO_STOCK, PAY_OFFERING, PAY_ROLL, payExpense, payProject} from './manager-pay-data';

// Owner, 2026-12-25: five sections about the same money became three («Главная», «Деньги», «Аналитика»),
// and every figure is the same wherever it is shown. A bank connected twice is counted once.
const OUT = 'test-results/crm-three-sections';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const TAG = 'e2e-three-';
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();
/** Plaid stores a calendar day. The money screens count that day in Los Angeles, so a UTC date after 4 PM is already tomorrow there. */
const losAngelesDay = (days: number) => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date(Date.now() - days * DAY));
// The CRM writes «$1 250,40».
const dollars = (text: string) => Number(text.replace(/[^\d,-]/g, '').replace(',', '.'));

function withProjects(payload: any) {
  const users = payload.users || [];
  const id = (role: string) => users.find((user: any) => user.role === role && user.active !== false)?.id;
  const people = {managerId: id('manager') || id('owner'), installerId: id('installer')};
  const paid = (rows: Array<[number, number, string]>) => ({
    paid: rows.reduce((sum, row) => sum + row[0], 0),
    payments: rows.map(([amount, days, method], index) => ({id: `p${index}`, amount, date: ago(days), method})),
  });
  const client = (key: string, name: string) => ({id: TAG + key, name, phone: '+13105550170', email: '', source: 'google', createdAt: ago(3), address: '1200 Wilshire Blvd, Los Angeles, CA 90017'});
  const order = (key: string, number: string, status: string, qty: number, extra: any) => ({
    ...payProject({id: TAG + key, number, ...people, status, qty, expenses: [payExpense(`${TAG}${key}-x`, 'Расходники', 40)]} as any), clientId: TAG + key, createdAt: ago(3),
    // The road is written down, so the background count does not change the petrol between two pictures.
    distanceKm: 60, distanceSource: 'manual', ...extra,
  });
  return {
    ...payload,
    settings: {...payload.settings, catalog: [...(payload.settings?.catalog || []), PAY_FILM, PAY_FILM_NO_STOCK], serviceOfferings: [...(payload.settings?.serviceOfferings || []), PAY_OFFERING]},
    inventory: [...(payload.inventory || []), PAY_ROLL],
    clients: [...(payload.clients || []), client('done', 'QA Harbor Office'), client('next', 'QA Sunset Loft'), client('closed', 'QA Palm Studio'), client('old', 'QA Old Client')],
    orders: [
      order('done', 'QA-THREE-1', 'installation_done', 8, {installationDoneAt: ago(0), installationAt: ago(0), ...paid([[1500, 0, 'zelle'], [500, 60, 'cash']])}),
      order('next', 'QA-THREE-2', 'installation_scheduled', 5, {installationAt: ago(-2), ...paid([[1200, 0, 'cash']])}),
      order('closed', 'QA-THREE-3', 'completed', 6, {installationDoneAt: ago(0), installationAt: ago(0), actSignedAt: ago(0), paidAt: ago(0), ...paid([[3600, 0, 'card']])}),
      order('old', 'QA-THREE-4', 'completed', 4, {createdAt: ago(300), installationDoneAt: ago(290), installationAt: ago(290), ...paid([[1000, 295, 'zelle']])}),
    ],
  };
}

/** Chase once and BMO connected twice, the way it happened in December 2026. */
async function plantBank(prisma: PrismaClient) {
  // The screens read the banks of the environment written in the settings; without settings that is the sandbox.
  await prisma.plaidSettings.upsert({where: {settings_id: 'primary'}, create: {settings_id: 'primary', client_id: 'e2ethreesections', secret_encrypted: 'e2e', environment: 'production'}, update: {environment: 'production'}});
  const now = new Date();
  const connect = async (key: string, institution: string, name: string, mask: string, balance: number, rows: Array<[string, number, string, number]>) => {
    const connection = await prisma.bankConnection.create({data: {
      plaid_item_id: TAG + key, environment: 'production', institution_id: `ins_${institution}`, institution_name: institution, access_token_encrypted: 'e2e', status: 'active', last_synced_at: now,
    }});
    const account = await prisma.bankAccount.create({data: {
      connection_id: connection.connection_id, plaid_account_id: TAG + key, name, mask, type: 'depository', subtype: 'checking', current_balance: balance, available_balance: balance, iso_currency: 'USD', balance_updated_at: now,
    }});
    for (const [index, [label, amount, category, days]] of rows.entries()) {
      await prisma.bankTransaction.create({data: {
        plaid_transaction_id: `${TAG}${key}-${index}`, account_id: account.account_id, date: new Date(losAngelesDay(days)), name: label, amount, iso_currency: 'USD', category_code: category, review_status: 'confirmed',
      }});
    }
  };
  const ads: Array<[string, number, string, number]> = [['Google Ads', 210, 'ADVERTISING', 0], ['Shell', 48.2, 'FUEL', 0]];
  await connect('chase', 'Chase', 'Business Checking', '4410', 4100.5, [['Meta Ads', 120, 'ADVERTISING', 0]]);
  await connect('bmo-1', 'BMO', 'Business Checking', '7702', 900, ads);
  await connect('bmo-2', 'BMO', 'Business Checking', '7702', 900, ads);
}

/** A picture for the artifact, and for the job log where the artifact cannot be downloaded. */
async function save(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 75});
  if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
  const data = (await readFile(path)).toString('base64');
  console.log(`@@SHOT ${name} ${data.length}`);
  for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
}

async function main() {
  await mkdir(OUT, {recursive: true});
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const person = (code: string) => prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: code as never}}}}});
  const owner = await person(ROLE_CODES.OWNER);
  const manager = await person(ROLE_CODES.MANAGER);
  assert.ok(owner, 'no owner in the test database');
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  assert.ok(original, 'no workspace in the test database');
  const password = randomUUID();
  const failures: string[] = [];
  const profits = new Set<string>();
  const plaid = await prisma.plaidSettings.findUnique({where: {settings_id: 'primary'}});
  let browser: any;
  const signIn = async (user: any, options: any, theme: string) => {
    const context = await browser.newContext({timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...options});
    await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: user.email, password}});
    assert.equal(login.status(), 200, 'login failed');
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    return context;
  };
  try {
    for (const user of [owner, manager]) {
      if (user) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    }
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withProjects(structuredClone(original.payload as any)) as never, revision: {increment: 1}}});
    await plantBank(prisma);
    browser = await chromium.launch({headless: true});

    for (const [theme, width] of [['emerald', 1280], ['emerald', 390], ['light', 1280], ['light', 390]] as const) {
      const phone = width < 500;
      const height = phone ? 844 : 900;
      const label = `${theme}-${width}`;
      const context = await signIn(owner, {viewport: {width, height}, ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})}, theme);
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${label}: ${error.message}`));
      const open = async (path: string, ready: string) => {
        await page.goto(BASE + path, {waitUntil: 'domcontentloaded'});
        await page.locator(ready).first().waitFor({state: 'visible', timeout: 45_000});
        await page.waitForTimeout(500);
      };
      /** The whole screen in one picture: the page scrolls inside the shell, so the window is made tall enough. */
      const shot = async (name: string) => {
        const need = await page.evaluate(() => Math.max(...Array.from(document.querySelectorAll('.rp-main-brand, main')).map((node) => node.scrollHeight + Math.max(0, node.getBoundingClientRect().top)), 0));
        await page.setViewportSize({width, height: Math.min(6000, Math.max(height, Math.ceil(need) + (phone ? 90 : 20)))});
        await page.waitForTimeout(300);
        const wide = await page.evaluate(() => {
          const scrolls = (el: Element) => { for (let node = el.parentElement; node; node = node.parentElement) if (/auto|scroll/.test(getComputedStyle(node).overflowX)) return true; return false; };
          return Array.from(document.querySelectorAll('.crm-m-page *, .rp-crm h1'))
            .filter((el) => el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().right > window.innerWidth + 1 && !(/crm-m-seg/.test(el.parentElement?.className || '') && scrolls(el)))
            .slice(0, 5).map((el) => `${el.tagName}.${el.getAttribute('class')} ${(el.textContent || '').slice(0, 30)}`);
        });
        if (wide.length) failures.push(`${name}-${label}: wider than the screen: ${wide.join(' | ')}`);
        await save(page, `${name}-${label}`);
        await page.setViewportSize({width, height});
      };
      const tile = async (title: string) => dollars(await page.locator('.crm-m-tile', {hasText: title}).first().locator('.crm-m-tile-value').innerText());
      const sum = async (name: string) => dollars(await page.getByRole('region', {name, exact: true}).locator('.crm-m-sum').first().innerText());

      await open('/crm', '.crm-m-tile');
      const home = {bank: await tile('На счетах'), owed: await tile('Клиенты должны'), income: await tile('Получено от клиентов'), payroll: await tile('Зарплата к выплате')};
      await shot('home');

      await open('/crm/money', '.crm-m-sum');
      const money = {owed: await sum('Нам должны'), income: await sum('Пришло'), payroll: await sum('Зарплата к выплате'), spent: await sum('Ушло')};
      const accounts = await page.getByRole('region', {name: 'Счета', exact: true}).locator('.crm-m-tile-value').allInnerTexts();
      await shot('money');
      const banked = accounts.reduce((total: number, text: string) => total + dollars(text), 0);
      if (accounts.length !== 2) failures.push(`${label}: BMO connected twice shows ${accounts.length} accounts, expected 2`);
      if (Math.abs(banked - 5000.5) > 0.01) failures.push(`${label}: the accounts add up to ${banked}, expected 5000.50`);
      if (Math.abs(home.bank - banked) > 1) failures.push(`${label}: «На счетах» ${home.bank} is not the sum of the accounts ${banked}`);
      if (Math.abs(money.spent - 378.2) > 1) failures.push(`${label}: «Ушло» is ${money.spent}, the second BMO copy must not add up`);
      if (!(home.owed > 0) || home.owed !== money.owed) failures.push(`${label}: clients owe ${home.owed} on «Главная» and ${money.owed} in «Деньги»`);
      if (home.income !== 6300 || home.income !== money.income) failures.push(`${label}: came in ${home.income} on «Главная» and ${money.income} in «Деньги», expected 6300`);
      if (home.payroll !== money.payroll) failures.push(`${label}: payroll ${home.payroll} on «Главная» and ${money.payroll} in «Деньги»`);
      if (await page.getByRole('region', {name: 'Срочно сегодня'}).getByText('QA Old Client').count()) failures.push(`${label}: the main screen asks to remind the client of an old closed project`);

      await open('/crm/money?tab=accounts', '.crm-m-seg');
      await page.getByText('подключён второй раз').first().waitFor({state: 'visible', timeout: 20_000}).catch(() => failures.push(`${label}: the second BMO is not explained`));
      if (await page.locator('h1:visible').count() !== 1) failures.push(`${label}: «Счета и карты» shows more than one heading`);
      await shot('money-accounts');

      await open('/crm/money?tab=operations', '.crm-m-seg');
      const frame = await page.waitForFunction(() => Array.from(document.querySelectorAll('iframe')).some((node) => {
        const box = node.getBoundingClientRect();
        try { return box.width > 0 && box.height > 300 && box.top > 0 && node.contentDocument?.querySelector('.app-shell[data-view="accounting"]') !== null; } catch { return false; }
      }), undefined, {timeout: 60_000}).then(() => true, () => false);
      if (!frame) failures.push(`${label}: «Операции» did not open under the tabs`);
      await page.waitForTimeout(800);
      const operations = await page.evaluate(() => Array.from(document.querySelectorAll('iframe')).map((node) => { try { return node.contentDocument?.querySelector('.app-shell[data-view="accounting"]')?.textContent || ''; } catch { return ''; } }).join(' '));
      const due = operations.match(/зарплата к выплате\s+(\S*\$[\d\s\u00a0\u202f.,]+)/i);
      if (!due || Math.abs(dollars(due[1]) - money.payroll) > 1) failures.push(`${label}: «Операции» says payroll ${due?.[1] || 'nothing'}, «Обзор» says ${money.payroll}`);
      await save(page, `money-operations-${label}`);

      // New operation: a connected account is an entry to its real bank chronology,
      // not a second manually entered payment. The repeated BMO is not selectable.
      if (label === 'emerald-1280' || label === 'light-390') {
        let embedded: any;
        for (const candidate of page.frames()) {
          if (candidate !== page.mainFrame() && await candidate.locator('.app-shell[data-view="accounting"]').count().catch(() => 0)) { embedded = candidate; break; }
        }
        assert.ok(embedded, `${label}: operations frame missing`);
        const beforeBankChoice = await prisma.legacyWorkspace.findUniqueOrThrow({where:{workspace_id:'primary'}});
        await embedded.getByRole('button', {name: '+ Операция', exact: true}).first().click();
        const picker = embedded.locator('#fin-bank-account');
        await picker.locator('option', {hasText:'BMO'}).first().waitFor({state:'attached',timeout:15000});
        assert.equal(await picker.locator('option', {hasText:'BMO'}).count(),1, `${label}: the bank appears twice in the operation picker`);
        const bmoId = await picker.locator('option', {hasText:'BMO'}).getAttribute('value');
        assert.ok(bmoId);
        await picker.selectOption(bmoId);
        assert.ok(!(await embedded.locator('#fin-manual-save').isEnabled()), `${label}: the bank choice allows a duplicate manual save`);
        await embedded.getByRole('button', {name:'Открыть операции',exact:true}).click();
        await page.waitForURL((url: URL) => url.searchParams.get('tab')==='accounts' && url.searchParams.get('account')===bmoId, {timeout:20000});
        await page.getByText('Google Ads',{exact:true}).first().waitFor({state:'visible',timeout:20000});
        assert.equal(await page.getByText('Meta Ads',{exact:true}).count(),0,`${label}: the other account's operation leaked into BMO`);
        const afterBankChoice = await prisma.legacyWorkspace.findUniqueOrThrow({where:{workspace_id:'primary'}});
        assert.deepEqual((afterBankChoice.payload as any).finance?.transactions ?? [],(beforeBankChoice.payload as any).finance?.transactions ?? [],`${label}: selecting a bank created a manual transaction`);
      }

      await open('/crm/analytics', '.crm-m-sum, .crm-m-tile');
      await page.locator('[data-profit-table]').waitFor({state: 'visible', timeout: 20_000});
      const cells = (await page.locator('[data-profit-table] tbody td').allInnerTexts()).map((text: string) => dollars(text.split('·')[0]));
      const left = cells.pop() ?? NaN;
      const [earned, ...costs] = cells.map((value: number) => Math.abs(value));
      if (earned - costs.reduce((total: number, value: number) => total + value, 0) !== left) failures.push(`${label}: the lines of «Прибыль» do not add up to ${left}: ${cells.join(' ')}`);
      if (dollars(await page.locator('.crm-m-top-sum .crm-m-sum').first().innerText()) !== left) failures.push(`${label}: «Осталось компании» at the top is not ${left}`);
      profits.add([...cells, left].join(' '));
      await shot('analytics');
      await open('/crm/system', 'iframe[title="Сервисы и агенты"]');
      await page.waitForTimeout(1500);
      await save(page, `system-${label}`);
      await open('/crm/projects', '[data-project-list], .crm-board, h1');
      await shot('projects');

      if (label === 'emerald-1280') {
        await open('/crm/analytics', '.crm-m-tile, .crm-m-sum');
        await page.getByRole('link', {name: /Маржа ниже нормы/}).click();
        const lists = await page.waitForFunction(() => Array.from(document.querySelectorAll('iframe')).some((node) => {
          try { const list = node.contentDocument?.querySelector('[data-low-margin-report]'); return Boolean(list && list.getBoundingClientRect().height > 0); } catch { return false; }
        }), undefined, {timeout: 60_000}).then(() => true, () => false);
        if (!lists) failures.push(`${label}: «Аналитика» does not open the lists of low margin and discounts`);
        for (const [from, to] of [
          ['/crm/bank', '/crm/money?tab=accounts'],
          ['/crm/section/accounting', '/crm/money?tab=operations'], ['/crm/section/reports', '/crm/analytics'],
        ]) {
          await page.goto(BASE + from, {waitUntil: 'domcontentloaded'});
          const landed = await page.waitForURL((url: URL) => url.pathname + url.search === to, {timeout: 20_000}).then(() => true, () => false);
          if (!landed) failures.push(`${from} opens ${new URL(page.url()).pathname}${new URL(page.url()).search}, expected ${to}`);
        }
        // «Центр управления»: the outside services only, no board and no money figures.
        await open('/crm/control-center', '.rp-cc .cc-card');
        if (!(await page.getByRole('button', {name: 'Подключить: Cloudflare'}).count())) failures.push(`${label}: «Центр управления» has no place for the Cloudflare key`);
      }
      await context.close();
    }

    if (profits.size !== 1) failures.push(`the same week has different profit on different screens: ${[...profits].join(' | ')}`);
    if (!manager) failures.push('no manager in the test database');
    else {
      const context = await signIn(manager, {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2}, 'emerald');
      const page = await context.newPage();
      await page.goto(BASE + '/crm', {waitUntil: 'domcontentloaded'});
      await page.locator('.crm-m-tile').first().waitFor({state: 'visible', timeout: 45_000});
      await page.waitForTimeout(500);
      await save(page, `manager-home`);
      for (const hidden of ['На счетах', 'Зарплата к выплате']) if (await page.getByText(hidden).count()) failures.push(`a manager sees «${hidden}»`);
      for (const path of ['money', 'analytics']) {
        const status = (await context.request.get(`${BASE}/api/v1/crm-ui/${path}?period=week&shift=0`)).status();
        if (status !== 403) failures.push(`a manager gets ${status} from ${path}, expected 403`);
      }
      const overview = await (await context.request.get(`${BASE}/api/v1/crm-ui/overview?period=week&shift=0`)).json();
      for (const key of ['bank', 'payrollDue']) if (overview.data?.[key] != null) failures.push(`the manager's home carries the owner's «${key}»`);
      await context.close();
    }

    for (const failure of failures) console.log(`@@FAIL ${failure}`);
    assert.deepEqual(failures, []);
    console.log('Three sections: the same figures everywhere, one BMO, old addresses lead to the new screens: passed');
  } finally {
    await browser?.close();
    await prisma.bankConnection.deleteMany({where: {plaid_item_id: {startsWith: TAG}}});
    if (plaid) await prisma.plaidSettings.update({where: {settings_id: 'primary'}, data: {environment: plaid.environment}});
    else await prisma.plaidSettings.deleteMany({where: {client_id: 'e2ethreesections'}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as never, revision: {increment: 1}}});
    for (const user of [owner, manager]) {
      if (user) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password}});
    }
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
