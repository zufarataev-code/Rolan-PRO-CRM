import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {projectPeriodLabel} from '../src/features/crm-shell/project-period';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: «должен быть стандарт день неделя месяц год все, через стрелки, и такая логика на всех
// уровнях кроме воронки». Every list has the same period bar: ‹ range ›, День / Неделя / Месяц / Год / Всё.
// Screens open at the phone and the desktop width in both themes; made-up proposals only, nothing is written.
// Run with TZ=America/Los_Angeles, the time zone of the browser below: the labels are compared with the model.
const OUT = 'test-results/crm-period-filter';

const day = (offset: number, hour = 12) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, hour).toISOString();
};

function proposal(n: number, name: string, status: string, offset: number, extra: Record<string, unknown> = {}) {
  return {
    proposal_id: `qa-proposal-${n}`, proposal_code: `PRC-9${String(n).padStart(2, '0')}`, title: `Test proposal ${n}`, status,
    client: {name: `${name} (test)`, email: `qa-${n}@example.com`}, selected_total_amount: 1000 + n * 350,
    created_at: day(offset - 1), sent_at: status === 'draft' ? null : day(offset), client_viewed_at: status === 'viewed' ? day(offset) : null, ...extra,
  };
}

const PROPOSALS = [
  proposal(1, 'James Wilson', 'viewed', 0), proposal(2, 'Ann Lee', 'sent', 0), proposal(3, 'Maria Lopez', 'draft', 0),
  proposal(4, 'Tom Baker', 'viewed', -1), proposal(5, 'Chris Young', 'approved', -8, {agreement_status: 'signed', deposit: {status: 'pending', amount: 900}}),
  proposal(6, 'Olga Stone', 'viewed', -9), proposal(7, 'Peter Hall', 'draft', -33), proposal(8, 'Nina Fox', 'approved', -40, {agreement_status: 'signed'}),
  proposal(9, 'Sam Reed', 'viewed', -400),
];

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const failures: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const theme of ['light', 'emerald']) {
      for (const width of [390, 1280]) {
        const phone = width < 500;
        const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
        const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
        const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        await context.route('**/api/v1/proposals', (route: any) => route.request().method() === 'GET' ? route.fulfill({json: {data: {proposals: PROPOSALS}}}) : route.continue());
        const page = await context.newPage();
        page.on('dialog', (dialog: any) => dialog.dismiss().catch(() => {}));
        const shot = (name: string) => page.screenshot({path: `${OUT}/${name}-${label}.png`});
        const expect = async (what: string, run: () => Promise<void>) => {
          try { await run(); } catch (error) { failures.push(`${label} ${what}: ${String(error).split('\n').slice(0, 3).join(' ')}`); }
        };

        await page.goto(`${base}/crm/section/proposals`, {waitUntil: 'networkidle'});
        const frame = page.frameLocator('iframe[src*="/legacy-crm"]').first();
        await expect('the registry opens', () => frame.getByRole('heading', {name: 'Реестр КП'}).waitFor({state: 'visible', timeout: 20_000}));
        await page.waitForTimeout(800);
        await shot('proposals');

        const bar = frame.locator('[data-rp-period]').first();
        const range = bar.locator('[data-period-label]');
        const press = (name: string) => bar.getByRole('button', {name, exact: true}).click({timeout: 5_000});
        const reads = async (unit: string, offset: number, count: number) => {
          await frame.locator('[data-period-label]', {hasText: projectPeriodLabel(unit, offset)}).first().waitFor({state: 'visible', timeout: 5_000});
          assert.equal((await bar.locator('[data-period-count]').innerText()).trim(), String(count));
        };
        await expect('all time', () => reads('all', 0, 9));
        await expect('day', async () => { await press('День'); await reads('day', 0, 3); });
        await expect('the day before', async () => { await press('Назад'); await reads('day', -1, 1); });
        await expect('back to today', async () => { await press('Сегодня'); await reads('day', 0, 3); });
        await expect('month', async () => {
          await press('Месяц');
          await frame.locator('[data-period-label]', {hasText: projectPeriodLabel('month')}).first().waitFor({state: 'visible', timeout: 5_000});
          await shot('proposals-month');
          await press('Назад');
          await frame.locator('[data-period-label]', {hasText: projectPeriodLabel('month', -1)}).first().waitFor({state: 'visible', timeout: 5_000});
          await shot('proposals-month-before');
        });
        await expect('the choice is kept', async () => {
          await page.reload({waitUntil: 'networkidle'});
          await frame.locator('[data-period-label]', {hasText: projectPeriodLabel('month', -1)}).first().waitFor({state: 'visible', timeout: 15_000});
        });
        await expect('the bar fits', async () => {
          const box = await bar.boundingBox();
          assert.ok(box && box.width <= width, `bar ${JSON.stringify(box)}`);
          assert.ok(!phone || box!.height <= 130, `the bar is ${box!.height}px high on a phone`);
        });
        await expect('no old period buttons', async () => assert.equal(await frame.getByRole('button', {name: /Прошлая неделя|Прошлый месяц|Вчера/}).count(), 0));
        await context.close();
      }
    }
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Period bar:\n${failures.join('\n')}`);
  console.log('Period bar: all screens passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
