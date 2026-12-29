import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {loadAgain} from './fresh-load';

// Owner, 2026-12-23: «из раздела "Выполненные проекты" через строку поиска найти данный контакт, чтобы он
// подгрузился… "Итог проекта" не пишется… умный поиск адреса… "Нету такого адреса"… компактный». One search over
// the CRM and the TintWiz archive, the archive row loads into the card, the total is typed, the payment method and
// its confirmation are picked, a new backdated project opens with an empty address. Test data only; the database
// and the archive are restored after.
const OUT = 'test-results/history-quick-entry';
const ARCHIVE_ID = 'tintwiz-history';

async function overflowOf(page: any) {
  return page.evaluate(() => ({scroll: document.documentElement.scrollWidth, inner: window.innerWidth}));
}

// The card redraws when the background distance count arrives, so a node can go away while it is being scrolled to
// («Element is not attached to the DOM»). The locator is lazy: take the new node and scroll again.
async function intoView(target: any) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await target.scrollIntoViewIfNeeded({timeout: 10_000});
      return;
    } catch (error) {
      if (attempt >= 4 || !/not attached|detached/i.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
    }
  }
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

function archiveEntry(n: number, name: string, address: string, sqft: string, sum: string) {
  return {
    client: {id: `wiz-c-${n}`, name, phone: `(310) 555-01${String(n).padStart(2, '0')}`, email: `qa-${n}@example.com`, address, type: 'residential', _wizContactCode: `qa-${n}`},
    order: {
      id: `wiz-o-${n}`, number: `PO-QA-${n}`, address, status: 'completed', _importSource: 'wiz', _wizCode: `qa-${n}`,
      measurements: {rooms: []}, extraServices: [],
      _tintWizHistory: {shareCode: `QA${n}`, internalCode: `qa-${n}`, po: `PO-QA-${n}`, projectStatus: 'Paid in Full', invoiceStatus: 'Paid',
        quoteReference: `QA-Q${n} · $${sum}`, invoiceReference: `QA-I${n} · $${sum}`, sourceCreatedAt: '2026-10-01', sourceInstallAt: '2026-10-05', sourceAreaSqft: sqft, sourceNote: 'Solar film (test data)'},
    },
  };
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const archive = await prisma.legacyWorkspace.findUnique({where: {workspace_id: ARCHIVE_ID}});
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const failures: string[] = [];
  const report: string[] = [];
  let browser: any;
  try {
    const testPassword = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(testPassword)}});
    const entries = [archiveEntry(1, 'James Wilson (test)', '1450 Ocean Ave, Santa Monica, CA 90401', '214', '5,000.00'), archiveEntry(2, 'Ann Lee (test)', '9 Main St, Burbank, CA 91502', '120', '1,800.00')];
    await prisma.legacyWorkspace.upsert({where: {workspace_id: ARCHIVE_ID}, create: {workspace_id: ARCHIVE_ID, payload: {entries} as any, revision: 1}, update: {payload: {entries} as any}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const phone = viewport.width < 500;
      const label = phone ? 'phone' : 'desktop';
      const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password: testPassword}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      let response = await context.request.get(base + '/api/v1/legacy-crm/state');
      if (response.status() === 404) {
        const init = await context.request.put(base + '/api/v1/legacy-crm/state', {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}});
        assert.equal(init.status(), 200);
      }
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
      page.on('dialog', (dialog: any) => { report.push(`dialog@${label}: ${dialog.message().replace(/\s+/g, ' ').slice(0, 160)}`); dialog.accept(); });
      const sideways = async (name: string) => {
        const result = await overflowOf(page);
        report.push(`${name}@${label}: ${JSON.stringify(result)}`);
        if (phone && result.scroll > result.inner + 1) failures.push(`${name}@${label} scrolls sideways: ${JSON.stringify(result)}`);
      };

      // 1. The section: one search line on top, «+ Новый проект задним числом».
      await page.goto(`${base}/legacy-crm?workspace=project&check=1#/section/quickEntry`, {waitUntil: 'networkidle'});
      await loadAgain(page);
      await page.locator('[data-hist-search]').waitFor({state: 'visible', timeout: 15_000});
      await page.getByRole('button', {name: '+ Новый проект задним числом'}).first().waitFor({state: 'visible', timeout: 10_000}).catch(async () => {
        const seen = await page.evaluate(() => [...document.querySelectorAll('button')].filter(b => /Новый проект задним числом/.test(b.textContent || '')).map(b => ({display: getComputedStyle(b).display, hidden: !!b.closest('[aria-hidden="true"],[inert]'), rect: b.getBoundingClientRect().width})));
        failures.push(`section@${label}: no «+ Новый проект задним числом» ${JSON.stringify(seen)}`);
      });
      await sideways('section');
      await shot(page, `1-section-${label}`);

      // 2. One search finds the archive row by name.
      await page.locator('#hist-search-q').fill('Wilson');
      const found = page.locator('[data-hist-found="archive"]', {hasText: 'James Wilson (test)'});
      await found.first().waitFor({state: 'visible', timeout: 10_000}).catch(() => failures.push(`search@${label}: the archive row did not come`));
      await sideways('search');
      await shot(page, `2-search-${label}`);

      // 3. The row loads into the card: client, address, date, sq ft, sum; the archive note asks for the direction.
      await found.first().click();
      const card = page.locator('[data-history-card]');
      await card.waitFor({state: 'visible', timeout: 10_000});
      const loaded = await page.evaluate(() => {
        const w = window as any; const o = w.getOrder(w.quickEntryState().openId); const c = w.getClient(o.clientId);
        return {client: c?.name, phone: c?.phone, address: o.address, revenue: w.orderRevenue(o), lines: w.projectHistoricalEntryLines(o).map((l: any) => ({qty: l.qty, price: l.price})), archive: o.historyArchive?.shareCode};
      });
      report.push(`loaded@${label}: ${JSON.stringify(loaded)}`);
      if (loaded.client !== 'James Wilson (test)' || loaded.address !== '1450 Ocean Ave, Santa Monica, CA 90401' || loaded.revenue !== 5000 || loaded.archive !== 'QA1') failures.push(`load@${label}: ${JSON.stringify(loaded)}`);
      if (!(await page.locator('[data-hist-archive-notice]').count())) failures.push(`load@${label}: no archive note`);
      if (await card.getByText('Плёнка заказана').count()) failures.push(`card@${label}: «Плёнка заказана» is still there`);
      await intoView(card);
      await sideways('card');
      await shot(page, `3-card-top-${label}`);

      // 4. The total is typed; the services move with it.
      const total = card.locator('.hist-total input');
      if (await total.isDisabled()) failures.push(`total@${label}: the total is locked`);
      await total.fill('6000');
      await total.dispatchEvent('change');
      await page.waitForTimeout(400);
      const revenue = await page.evaluate(() => { const w = window as any; return w.orderRevenue(w.getOrder(w.quickEntryState().openId)); });
      report.push(`total@${label}: ${revenue}`);
      if (Math.abs(revenue - 6000) > 0.01) failures.push(`total@${label}: revenue ${revenue}, expected 6000`);

      // 5. Payment: method chips and «Подтверждаю оплату».
      const pay = card.locator('[data-hist-pay-method]');
      await intoView(pay);
      await pay.getByRole('button', {name: 'Zelle'}).click();
      await page.waitForTimeout(200);
      await card.locator('[data-hist-pay-confirm] input').check();
      await page.waitForTimeout(300);
      const paid = await page.evaluate(() => { const w = window as any; const o = w.getOrder(w.quickEntryState().openId); return {method: o.historyPaymentMethod, confirmed: !!o.historyPaymentConfirmedAt}; });
      report.push(`payment@${label}: ${JSON.stringify(paid)}`);
      if (paid.method !== 'zelle' || !paid.confirmed) failures.push(`payment@${label}: ${JSON.stringify(paid)}`);
      // A confirmation over $0 and no date gets a visible note, and the box stays free (marks, not blocks).
      const zeroNote = await card.locator('[data-hist-pay-warn]').count();
      report.push(`zero-payment-note@${label}: ${zeroNote}`);
      if (!zeroNote) failures.push(`payment@${label}: no note for a confirmed $0 payment`);
      await card.locator('label.hist-f', {hasText: 'Оплачено клиентом'}).locator('input').fill('6000');
      await page.keyboard.press('Tab');
      await page.waitForTimeout(300);
      await card.locator('label.hist-f', {hasText: 'Дата оплаты'}).locator('input').fill('2026-10-05');
      await page.keyboard.press('Tab');
      await page.waitForTimeout(300);
      const after = await page.evaluate(() => { const w = window as any; const o = w.getOrder(w.quickEntryState().openId); return {paid: w.historyDraftPaid(o), date: w.historyDraftPaidDate(o), note: !!document.querySelector('[data-hist-pay-warn]')}; });
      report.push(`paid@${label}: ${JSON.stringify(after)}`);
      if (after.paid !== 6000 || after.date !== '2026-10-05' || after.note) failures.push(`paid@${label}: ${JSON.stringify(after)}`);
      await intoView(card.locator('[data-hist-pay-method]'));
      await sideways('payment');
      await shot(page, `4-card-payment-${label}`);

      // 6. A new backdated project opens with an empty address; the address field never dead-ends.
      await intoView(page.locator('#hist-search-q'));
      await page.getByRole('button', {name: '+ Новый проект задним числом'}).click();
      await page.waitForTimeout(400);
      const addressInput = page.locator('[data-hist-address] input.addr-search-input');
      await addressInput.waitFor({state: 'visible', timeout: 10_000});
      const empty = await addressInput.inputValue();
      if (empty !== '') failures.push(`new@${label}: the address opens with «${empty}»`);
      await intoView(addressInput);
      await addressInput.pressSequentially('1450 Ocean', {delay: 40});
      const box = page.locator('[data-hist-address] .addr-suggest-box');
      await page.waitForFunction(() => { const b = document.querySelector('[data-hist-address] .addr-suggest-box'); return !!b && !b.classList.contains('hidden') && !/Ищу адрес/.test(b.textContent || ''); }, null, {timeout: 15_000}).catch(() => {});
      const boxText = (await box.textContent().catch(() => '')) || '';
      report.push(`address@${label}: ${boxText.replace(/\s+/g, ' ').slice(0, 200)}`);
      if (/Адрес не найден/.test(boxText)) failures.push(`address@${label}: dead-end message`);
      await shot(page, `5-new-address-${label}`);

      if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
      await context.close();
      console.log(`Quick entry card: ${label} checked`);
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
    if (archive) await prisma.legacyWorkspace.update({where: {workspace_id: ARCHIVE_ID}, data: {payload: archive.payload as any, revision: archive.revision}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: ARCHIVE_ID}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
