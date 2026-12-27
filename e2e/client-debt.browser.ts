import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: the client has not approved, yet the CRM says we are waiting for the money. «Так не должно быть».
// On the phone, in both themes: «Ожидают оплаты», «Деньги» and the home page count only the projects where the client
// agreed, paid an advance, or the installation is scheduled or done. The clients and prices here are invented.
const OUT = 'test-results/client-debt';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const CLIENTS = ['Orchid Studio', 'Mark Weber', 'Laurel Dental', 'Anna Pine', 'Cedar Office', 'Tom Rivers', 'Willow Cafe', 'Nora Hill', 'Granite Gym', 'Birch Salon', 'Ivy Bakery', 'Paul Stone'];

const PROJECTS: {key: string; status: string; price: number; owes: number; extra?: object}[] = [
  {key: 'sent', status: 'proposal_sent', price: 24500, owes: 0},
  {key: 'new', status: 'new', price: 3800, owes: 0},
  {key: 'measured', status: 'measurement_done', price: 6100, owes: 0},
  {key: 'accepted', status: 'proposal_accepted', price: 5200, owes: 5200},
  {key: 'advance', status: 'measurement_done', price: 3000, owes: 2000, extra: {paid: 1000, payments: [{id: 'debt-pay', amount: 1000, method: 'zelle', date: new Date().toISOString()}]}},
  {key: 'scheduled', status: 'installation_scheduled', price: 4400, owes: 4400},
  {key: 'done', status: 'installation_done', price: 1900, owes: 1900},
  {key: 'cancelled', status: 'cancelled', price: 2700, owes: 0},
  // An old order brought over with its money in the project itself, not in the payments list.
  {key: 'oldpaid', status: 'completed', price: 7300, owes: 0, extra: {paid: 7300, _importSource: 'wiz'}},
  // Old TintWiz orders finished before December 2026 are paid before this CRM (Owner, 2026-12-26): not a debt, with or
  // without an advance on record, unless the owner marked that the client still owes.
  {key: 'oldnone', status: 'installation_done', price: 1350, owes: 0, extra: {_importSource: 'wiz', createdAt: '2026-11-02T18:00:00.000Z', installationAt: '2026-11-06T18:00:00.000Z'}},
  {key: 'oldadvance', status: 'installation_done', price: 2800, owes: 0, extra: {paid: 1400, _importSource: 'wiz', createdAt: '2026-08-02T18:00:00.000Z', installationAt: '2026-08-14T18:00:00.000Z'}},
  {key: 'oldowes', status: 'installation_done', price: 1650, owes: 1650, extra: {_importSource: 'wiz', createdAt: '2026-10-20T18:00:00.000Z', installationAt: '2026-10-27T18:00:00.000Z', oldOrderStillOwed: {at: '2026-12-26T18:00:00.000Z', by: 'qa'}}},
];
const OLD_PAID = PROJECTS.filter(item => item.key === 'oldnone' || item.key === 'oldadvance').map(item => item.key);

// The CRM writes thousands with a space: «$13 500» → «$13500».
const sums = (text: string) => text.replace(/(\d)[\s,](?=\d{3}(?!\d))/g, '$1');

// The picture is also printed into the job log as base64 lines, like the other browser checks do.
async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 70});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const payload = structuredClone(original.payload) as any;
    const now = Date.now();
    payload.clients = CLIENTS.map((name, index) => ({id: `debt-client-${index}`, name, phone: `+1310555${String(1700 + index)}`, email: '', createdAt: new Date(now).toISOString()}));
    payload.orders = PROJECTS.map((item, index) => ({
      id: `debt-${item.key}`, number: `QA-${String(index + 1).padStart(3, '0')}`, clientId: `debt-client-${index}`, status: item.status, title: 'QA', address: '1 Test St, Los Angeles, CA',
      createdAt: new Date(now - index * 60_000).toISOString(), serviceType: 'solar_film', paid: 0, payments: [], installerIds: [], extraExpenses: [], timeline: [], measurements: {rooms: []},
      extraServices: [{id: `debt-line-${item.key}`, name: 'Плёнка', qty: 1, unitPrice: item.price, price: item.price}],
      ...(item.status.startsWith('installation') || item.status === 'completed' ? {installationAt: new Date(now + (item.key === 'scheduled' ? 3 : -3) * 86_400_000).toISOString()} : {}),
      ...item.extra,
    }));
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const owed = PROJECTS.filter(item => item.owes > 0);
    const total = owed.reduce((sum, item) => sum + item.owes, 0);
    for (const theme of ['light', 'emerald']) {
      const context = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 2});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The pictures only look: a save is answered here and never reaches the workspace.
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      const section = async (path: string) => {
        const page = await context.newPage();
        await page.goto(BASE + path, {waitUntil: 'domcontentloaded'});
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const frame = page.frames().find((item: any) => item.url().includes('legacy-crm'));
          if (frame && await frame.evaluate('typeof db !== "undefined" && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false)) {
            await page.waitForTimeout(2_500);
            return {page, frame};
          }
          await page.waitForTimeout(500);
        }
        throw new Error(`${path} did not open`);
      };
      const name = theme === 'light' ? 'light' : 'dark';

      const due = await section('/crm/section/paymentsdue');
      const prices = await due.frame.evaluate('Object.fromEntries(db.orders.map(o => [o.id, [orderRevenue(o), orderDebt(o)]]))');
      // The old paid orders stand in their own closed block under the list: read apart from the debts.
      const oldBlock = await due.frame.evaluate(`(() => { const box = document.querySelector('[data-old-paid-orders]'); const text = box ? box.textContent : ''; if (box) box.style.display = 'none'; return {text, open: !!box?.open}; })()`) as {text: string; open: boolean};
      const text = (await due.frame.locator('body').innerText()).replace(/\s+/g, ' ');
      await due.frame.evaluate(`document.querySelector('[data-old-paid-orders]')?.style.removeProperty('display')`);
      const oldListed = PROJECTS.filter((_, index) => oldBlock.text.includes(CLIENTS[index])).map(item => item.key);
      report[`old paid ${name}`] = {oldListed, open: oldBlock.open};
      if (oldListed.join() !== OLD_PAID.join() || oldBlock.open) failures.push(`old paid orders ${name}: ${oldListed.join(', ') || 'none'}, open ${oldBlock.open}`);
      const listed = PROJECTS.filter((_, index) => text.includes(CLIENTS[index])).map(item => item.key);
      report[`paymentsdue ${name}`] = {listed, prices, heading: text.match(/Ожидают оплаты · [^Z]{0,40}/)?.[0]};
      if (listed.join() !== owed.map(item => item.key).join()) failures.push(`«Ожидают оплаты» ${name}: listed ${listed.join(', ')}`);
      if (!sums(text).includes(`· ${owed.length} · $${total} `)) failures.push(`«Ожидают оплаты» ${name}: the total is not ${owed.length} projects, $${total}`);
      const label = await due.frame.evaluate(`(() => {
        const cell = document.querySelector('td[data-mobile-label="Сумма"]');
        const rgb = (value) => (value.match(/[\\d.]+/g) || []).map(Number);
        const light = (value) => { const [r, g, b] = rgb(value).map((part) => { const x = part / 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
        // The nearest painted box: its plain colour, or every colour of its gradient.
        const paint = (box) => { const style = getComputedStyle(box); return [style.backgroundColor, ...(style.backgroundImage.match(/rgba?\\([^)]+\\)/g) || [])].filter((value) => (rgb(value)[3] ?? 1) > .5); };
        let box = cell;
        while (box && !paint(box).length) box = box.parentElement;
        const ink = light(getComputedStyle(cell, '::before').color);
        return Math.min(...(box ? paint(box) : ['rgb(255, 255, 255)']).map((value) => { const [high, low] = [ink, light(value)].sort((a, b) => b - a); return (high + .05) / (low + .05); }));
      })()`);
      report[`label contrast ${name}`] = label;
      if (!(Number(label) >= 4.5)) failures.push(`«Ожидают оплаты» ${name}: the names of the rows are hard to read, contrast ${label}`);
      await shot(due.page, `paymentsdue-${name}`);

      // The owner returns a client who still owes: the project moves to the debts, and its money is not touched.
      const block = due.frame.locator('[data-old-paid-orders]');
      await block.locator('summary').click();
      await block.scrollIntoViewIfNeeded();
      await due.page.waitForTimeout(500);
      await shot(due.page, `old-paid-${name}`);
      const wide = await due.frame.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth');
      if (Number(wide) > 1) failures.push(`old paid orders ${name}: the page is ${wide}px too wide`);
      const moneyOf = `(() => { const o = db.orders.find(item => item.id === 'debt-oldnone'); return JSON.stringify([o.paid, o.payments, o.paidAt, o.status, orderRevenue(o)]); })()`;
      const before = await due.frame.evaluate(moneyOf);
      await block.locator('div', {hasText: CLIENTS[9]}).getByRole('button', {name: 'Ещё должен'}).last().click();
      await due.page.waitForTimeout(800);
      const after = await due.frame.evaluate(`({debt: orderDebt(db.orders.find(item => item.id === 'debt-oldnone')), all: financialOrders().reduce((sum, o) => sum + orderDebt(o), 0)})`) as {debt: number; all: number};
      report[`returned ${name}`] = after;
      if (after.debt !== 1350 || after.all !== total + 1350) failures.push(`«Ещё должен» ${name}: ${JSON.stringify(after)}`);
      if (before !== await due.frame.evaluate(moneyOf)) failures.push(`«Ещё должен» ${name} changed the money of the project`);
      await due.page.close();

      const money = {page: await context.newPage()};
      await money.page.goto(BASE + '/crm/money', {waitUntil: 'domcontentloaded'});
      const tile = money.page.getByRole('region', {name: 'Нам должны', exact: true});
      await tile.first().waitFor({state: 'visible', timeout: 45_000});
      const shown = (await tile.first().innerText()).replace(/\s+/g, ' ');
      report[`accounting ${name}`] = shown;
      if (!sums(`${shown} `).includes(`$${total} `)) failures.push(`«Деньги» ${name}: ${shown}, not $${total}`);
      await tile.first().scrollIntoViewIfNeeded();
      await money.page.waitForTimeout(400);
      await shot(money.page, `accounting-${name}`);
      await money.page.close();

      const home = await context.newPage();
      await home.goto(BASE + '/crm', {waitUntil: 'domcontentloaded'});
      const debtors = home.getByRole('region', {name: 'Главные цифры', exact: true});
      await debtors.waitFor({state: 'visible', timeout: 45_000}).catch(() => failures.push(`home ${name}: no figures`));
      const homeText = (await debtors.innerText().catch(() => '')).replace(/\s+/g, ' ');
      report[`home ${name}`] = homeText;
      if (!sums(`${homeText} `).includes(`$${total} `)) failures.push(`home ${name}: «Клиенты должны» is not $${total}: ${homeText}`);
      if (await home.getByRole('region', {name: 'Срочно сегодня', exact: true}).count()) failures.push(`home ${name}: the owner home still shows the manager's urgent list`);
      const missed = await home.getByRole('region', {name: 'Упущено менеджерами', exact: true}).innerText().catch(() => '');
      if (missed.includes(CLIENTS[0])) failures.push(`home ${name}: a client who has not agreed is in «Упущено менеджерами»`);
      await debtors.scrollIntoViewIfNeeded().catch(() => {});
      await home.waitForTimeout(400);
      await shot(home, `home-${name}`);
      await context.close();
    }
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'client debt screens');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
