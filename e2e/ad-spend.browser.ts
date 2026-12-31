import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: ad spend matters in the analysis. He writes what Google and Facebook spent in a month and sees the
// price of a lead; profit, cash and payroll do not move, and a manager neither reads nor writes it. All figures here are invented.
const OUT = 'test-results/ad-spend';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const TAG = 'e2e-ad-';
const API = `${BASE}/api/v1/crm-ui/ad-spend`;
const MONTHS = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
const digits = (text: string) => Number(text.replace(/[^\d,-]/g, '').replace(',', '.'));

/** A picture for the artifact, and for the job log where the artifact cannot be downloaded. */
async function save(target: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await target.screenshot({path, type: 'jpeg', quality: 80});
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
  assert.ok(owner && manager, 'the test database needs an owner and a manager');
  const status = await prisma.pipelineStatus.findFirst({orderBy: {sort_order: 'asc'}});
  assert.ok(status, 'no lead status in the test database');
  const before = await prisma.adChannelSpend.findMany();
  const password = randomUUID();
  const failures: string[] = [];
  let browser: any;
  const signIn = async (user: any, width: number, theme: string) => {
    const phone = width < 500;
    const context = await browser.newContext({timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', viewport: {width, height: phone ? 844 : 900}, ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
    await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: user.email, password}});
    assert.equal(login.status(), 200, 'login failed');
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    return context;
  };
  try {
    await prisma.adChannelSpend.deleteMany();
    for (const user of [owner, manager]) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});

    const first = await signIn(owner, 1280, 'emerald');
    const json = async (context: any, path: string) => (await (await context.request.get(BASE + path)).json()).data;
    const report = (context: any) => json(context, '/api/v1/crm-ui/ad-spend');
    const base = await report(first);
    const month = base.month as string;
    const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 2, 1)).toISOString().slice(0, 7);
    const titleOf = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
    for (const [index, tag] of ['google_ads', 'google_ads', 'google_ads', 'google_ads', 'google_lead_form', 'meta', 'meta'].entries()) {
      await prisma.lead.create({data: {lead_code: `${TAG}${index}`, name: `QA ad lead ${index}`, source: 'website', source_tag: tag, pipeline_status_id: status.pipeline_status_id}});
    }
    const leads = {google: base.rows[0].leads + 5, facebook: base.rows[1].leads + 2};
    /** Everything the owner reads as money: it must be the same before and after the spend is written. */
    const cash = async () => {
      const [analytics, money] = await Promise.all([json(first, '/api/v1/crm-ui/analytics?period=month&shift=0'), json(first, '/api/v1/crm-ui/money?period=month&shift=0')]);
      return JSON.stringify({profit: analytics.profit, totals: analytics.totals, income: money.income, payroll: money.payroll, spentInCrm: money.spentInCrm, bank: money.bank, debt: money.debt});
    };
    const cashBefore = await cash();

    let written = false;
    for (const [theme, width] of [['emerald', 1280], ['emerald', 390], ['light', 1280], ['light', 390]] as const) {
      const label = `${theme}-${width}`;
      const context: any = written ? await signIn(owner, width, theme) : first;
      const page: any = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${label}: ${error.message}`));
      const card: any = page.getByRole('region', {name: 'Расход на рекламу', exact: true});
      // The section has one period filter, at the top, and the card follows it.
      const bar: any = page.locator('[data-rp-period]');
      const open = async () => {
        await page.goto(BASE + '/crm/analytics', {waitUntil: 'domcontentloaded'});
        await card.locator('[data-ad-spend]').waitFor({state: 'visible', timeout: 45_000});
        await bar.getByRole('button', {name: 'Месяц', exact: true}).click();
        await card.getByText('Расход считаем по месяцам').waitFor({state: 'detached', timeout: 20_000});
        await card.locator('[data-ad-month]', {hasText: titleOf(month)}).waitFor({state: 'visible', timeout: 20_000});
        await card.locator('[data-ad-spend]').waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(400);
      };
      const line = async (channel: string): Promise<string[]> => (await card.locator(`tr[data-channel="${channel}"] td`).allInnerTexts());
      const field = (name: string) => card.locator(`input[name="${name}"]`);
      const saved = async () => {
        await card.getByRole('button', {name: 'Сохранить', exact: true}).click();
        await card.locator('form').waitFor({state: 'detached', timeout: 20_000});
      };
      const fits = async (what: string) => {
        const wide = await card.evaluate((node: Element) => Array.from(node.querySelectorAll('*')).filter((el) => el.getBoundingClientRect().right > node.getBoundingClientRect().right + 1).slice(0, 5).map((el) => `${el.tagName}.${el.getAttribute('class')} ${(el.textContent || '').slice(0, 30)}`));
        if (wide.length) failures.push(`${label} ${what}: wider than its card: ${wide.join(' | ')}`);
        const broken = await card.evaluate((node: Element) => {
          const words: string[] = [];
          for (const cell of Array.from(node.querySelectorAll('th, td'))) {
            const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
            while (walker.nextNode()) {
              const text = walker.currentNode as Text;
              for (const match of text.data.matchAll(/\S+/g)) {
                const range = document.createRange();
                range.setStart(text, match.index);
                range.setEnd(text, match.index + match[0].length);
                if (new Set(Array.from(range.getClientRects()).map((rect) => Math.round(rect.top))).size > 1) words.push(match[0]);
              }
            }
          }
          return words;
        });
        if (broken.length) failures.push(`${label} ${what}: a word is broken in two: ${broken.join(' | ')}`);
      };
      await open();

      if (!written) {
        assert.deepEqual((await line('google')).map((text) => text.trim()), ['—', String(leads.google), '—']);
        await save(card, `empty-${label}`);
        await card.getByRole('button', {name: 'Внести', exact: true}).click();
        await field('total').fill('1 000');
        await field('smart').fill('900');
        await field('protective').fill('200');
        await card.getByRole('button', {name: 'Сохранить', exact: true}).click();
        await card.getByRole('alert').filter({hasText: 'больше, чем потрачено'}).waitFor({state: 'visible', timeout: 10_000});
        await field('total').fill('1 500,50');
        await field('smart').fill('600');
        await field('protective').fill('250,25');
        assert.match((await card.locator('[data-ad-rest]').innerText()).replace(/\s/g, ' '), /Остальное: \$650,25/);
        await saved();
        // The second channel opens by itself: the first one is written.
        await card.getByRole('button', {name: 'Изменить', exact: true}).click();
        assert.equal(await card.getByRole('tab', {name: 'Facebook'}).getAttribute('aria-selected'), 'true');
        await field('total').fill('$800');
        await field('smart').fill('500');
        await saved();
        written = true;
        await open();
      }

      // The page was loaded anew: this is what the server keeps.
      const [spent, count, price] = await line('google');
      if (digits(spent) !== 1501 && digits(spent) !== 1500) failures.push(`${label}: Google spent ${spent}, expected about 1500.50`);
      if (Number(count) !== leads.google) failures.push(`${label}: Google leads ${count}, expected ${leads.google}`);
      if (digits(price) !== Math.round(1500.5 / leads.google)) failures.push(`${label}: the price of a Google lead is ${price}`);
      const total = (await card.locator('[data-ad-spend] .is-total td').allInnerTexts()).map(digits);
      if (total[0] !== digits(spent) + digits((await line('facebook'))[0]) || total[1] !== leads.google + leads.facebook) failures.push(`${label}: the total does not add up: ${total.join(' ')}`);
      const directions = (await card.locator('[data-ad-directions] tbody tr').evaluateAll((rows: Element[]) => rows.map((row) => Array.from(row.querySelectorAll('td')).map((cell) => cell.textContent || '')))).map((row: string[]) => row.map(digits));
      for (const row of directions) if (row[0] + row[1] !== row[2]) failures.push(`${label}: a direction does not add up: ${row.join(' ')}`);
      if (directions.reduce((sum: number, row: number[]) => sum + row[2], 0) !== total[0]) failures.push(`${label}: the directions do not give the total`);
      await fits('table');
      await save(card, `card-${label}`);

      await card.getByRole('button', {name: 'Изменить', exact: true}).click();
      assert.equal(await field('total').inputValue(), '1500,50');
      const low = await card.locator('form :is(input, button)').evaluateAll((nodes: Element[]) => nodes.filter((node) => node.getBoundingClientRect().height < 40).map((node) => `${node.tagName} ${node.getAttribute('name') || node.textContent} ${node.getBoundingClientRect().height}`));
      if (low.length) failures.push(`${label}: too low to press: ${low.join(' | ')}`);
      await fits('form');
      await save(card, `form-${label}`);
      await card.getByRole('button', {name: 'Отмена', exact: true}).click();

      // Another month is empty and does not carry these figures over.
      await bar.getByRole('button', {name: 'Назад', exact: true}).click();
      await card.locator('[data-ad-month]', {hasText: titleOf(last)}).waitFor({state: 'visible', timeout: 20_000});
      await card.getByRole('button', {name: 'Внести', exact: true}).waitFor({state: 'visible', timeout: 20_000});
      if ((await line('google'))[0].trim() !== '—') failures.push(`${label}: last month shows the spend of this one`);

      await open();
      await page.setViewportSize({width, height: width < 500 ? 3200 : 1900});
      await page.waitForTimeout(400);
      await save(page, `page-${label}`);
      if (context !== first) await context.close();
    }

    // A month that is over is written the same way, has its own total, and leaves this month alone.
    const past = await first.newPage();
    const pastCard = past.getByRole('region', {name: 'Расход на рекламу', exact: true});
    await past.goto(BASE + '/crm/analytics', {waitUntil: 'domcontentloaded'});
    await pastCard.locator('[data-ad-spend]').waitFor({state: 'visible', timeout: 45_000});
    await past.locator('[data-rp-period]').getByRole('button', {name: 'Месяц', exact: true}).click();
    await past.locator('[data-rp-period]').getByRole('button', {name: 'Назад', exact: true}).click();
    await pastCard.locator('[data-ad-month]', {hasText: titleOf(last)}).waitFor({state: 'visible', timeout: 20_000});
    for (const [total, smart] of [['700,40', '300'], ['299,60', '100']]) {
      await pastCard.getByRole('button', {name: /^(Внести|Изменить)$/}).click();
      assert.equal(await pastCard.locator('input[name="through"]').inputValue(), '', 'a finished month is written whole');
      await pastCard.locator('input[name="total"]').fill(total);
      await pastCard.locator('input[name="smart"]').fill(smart);
      await pastCard.getByRole('button', {name: 'Сохранить', exact: true}).click();
      await pastCard.locator('form').waitFor({state: 'detached', timeout: 20_000});
    }
    assert.equal(digits(await pastCard.locator('[data-ad-spend] .is-total td').first().innerText()), 1000);
    await save(pastCard, 'past-emerald-1280');
    await past.close();
    const pastReport = await json(first, `/api/v1/crm-ui/ad-spend?from=${last}-01&to=${last}-28`);
    assert.deepEqual([pastReport.total.spend, pastReport.rows[0].spend.total, pastReport.rows[1].spend.total], [1000, 700.4, 299.6]);

    assert.equal(await cash(), cashBefore, 'profit, cash, the bank or payroll moved after the ad spend was written');
    const kept = await report(first);
    assert.equal(kept.rows[0].spend.total, 1500.5);
    assert.equal(kept.rows[0].spend.other, 650.25);

    const put = (context: any, data: unknown) => context.request.put(API, {data});
    assert.equal((await put(first, {channel: 'google', month, total: 100, smart: 90, protective: 20, through: null})).status(), 400);
    const other = await signIn(manager, 390, 'emerald');
    assert.equal((await other.request.get(API)).status(), 403, 'a manager reads the ad spend');
    assert.equal((await put(other, {channel: 'google', month, total: 1, smart: null, protective: null, through: null})).status(), 403, 'a manager writes the ad spend');
    const page = await other.newPage();
    await page.goto(BASE + '/crm/analytics', {waitUntil: 'domcontentloaded'});
    await page.getByText('Аналитику компании видит только владелец.').first().waitFor({state: 'visible', timeout: 45_000});
    assert.equal(await page.getByText('Расход на рекламу').count(), 0, 'a manager sees the block');
    await other.close();

    // A browser far ahead of Los Angeles still names the month the server writes to.
    const away = await first.newPage();
    await away.clock.setFixedTime(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 5, 12)));
    await away.goto(BASE + '/crm/analytics', {waitUntil: 'domcontentloaded'});
    const block = away.getByRole('region', {name: 'Расход на рекламу', exact: true});
    await block.locator('[data-ad-spend]').waitFor({state: 'visible', timeout: 45_000});
    // The section remembers the past month chosen above, as every section does: back to the running one.
    await away.locator('[data-rp-period]').getByRole('button', {name: 'Месяц', exact: true}).click();
    await block.locator('[data-ad-month]', {hasText: titleOf(month)}).waitFor({state: 'visible', timeout: 20_000});
    await away.close();
    const guest = await browser.newContext();
    assert.equal((await guest.request.get(API)).status(), 401);
    await guest.close();
    assert.equal((await report(first)).rows[0].spend.total, 1500.5, 'a refused write changed the record');

    // An empty sum takes the record away.
    assert.equal((await put(first, {channel: 'google', month, total: null, smart: null, protective: null, through: null})).status(), 200);
    assert.equal((await report(first)).rows[0].spend, null);

    for (const failure of failures) console.log(`@@FAIL ${failure}`);
    assert.deepEqual(failures, []);
    console.log('Ad spend by channel: written once, read back, money unchanged, closed to a manager: passed');
  } finally {
    await browser?.close();
    await prisma.lead.deleteMany({where: {lead_code: {startsWith: TAG}}});
    await prisma.adChannelSpend.deleteMany();
    if (before.length) await prisma.adChannelSpend.createMany({data: before});
    for (const user of [owner, manager]) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
