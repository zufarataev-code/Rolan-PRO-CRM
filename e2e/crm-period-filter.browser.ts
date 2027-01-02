import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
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
    created_at: day(status === 'draft' ? offset : offset - 1), sent_at: status === 'draft' ? null : day(offset), client_viewed_at: status === 'viewed' ? day(offset) : null, ...extra,
  };
}

const PROPOSALS = [
  proposal(1, 'James Wilson', 'viewed', 0), proposal(2, 'Ann Lee', 'sent', 0), proposal(3, 'Maria Lopez', 'draft', 0),
  proposal(4, 'Tom Baker', 'viewed', -1), proposal(5, 'Chris Young', 'approved', -8, {agreement_status: 'signed', deposit: {status: 'pending', amount: 900}}),
  proposal(6, 'Olga Stone', 'viewed', -9), proposal(7, 'Peter Hall', 'draft', -33), proposal(8, 'Nina Fox', 'approved', -40, {agreement_status: 'signed'}),
  proposal(9, 'Sam Reed', 'viewed', -400),
];

async function save(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 60});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

// Every other section with a period, by its address. `bars` is how many filters the screen has.
/** A made-up hired painter, so the works window of «Подрядчики» has someone to open. */
const CONTRACTOR = 'QA Test Painter';

const SECTIONS: {name: string; path: string; bars: number; prepare?: (page: any) => Promise<unknown>}[] = [
  {name: 'projects', path: '/crm/projects', bars: 1, prepare: (page) => page.getByRole('tab', {name: /Список/}).first().click()},
  {name: 'leads', path: '/crm/leads', bars: 1},
  {name: 'team-calls', path: '/crm/calls', bars: 1},
  {name: 'contractor', path: '/crm/contractors', bars: 1, prepare: (page) => page.locator('article', {hasText: CONTRACTOR}).first().getByRole('button', {name: 'Работы', exact: true}).click()},
  {name: 'tasks', path: '/crm/tasks', bars: 1},
  {name: 'clients', path: '/crm/clients', bars: 1},
  {name: 'stock', path: '/crm/inventory', bars: 1, prepare: (page) => page.getByRole('button', {name: /Движения/}).or(page.getByRole('tab', {name: /Движения/})).first().click()},
  {name: 'cold-calls', path: '/crm/section/coldcalls', bars: 1, prepare: (page) => page.frameLocator('iframe[src*="/legacy-crm"]').first().getByRole('button', {name: /Статистика/}).click()},
  // With nothing owed the section says so and has no filter: one made-up debt stays in this page's memory only.
  {name: 'payments-due', path: '/crm/section/paymentsdue', bars: 1, prepare: async (page) => {
    const frame = page.frames().find((item: any) => /legacy-crm/.test(item.url()));
    await frame.waitForFunction('typeof financialOrders === "function" && typeof render === "function" && Boolean(document.querySelector(".app-shell"))');
    await frame.evaluate(`(() => {
      const debt = {id: 'qa-debt', number: 'R-TEST-1', status: 'installation_done', clientId: null, createdAt: new Date().toISOString(), payments: []};
      const revenue = orderRevenue, orders = financialOrders;
      window.orderRevenue = (order, ...rest) => order === debt ? 1200 : revenue(order, ...rest);
      window.financialOrders = (...args) => [...orders(...args), debt];
      render();
    })()`);
  }},
  {name: 'money', path: '/crm/money', bars: 1},
  {name: 'operations', path: '/crm/section/accounting', bars: 1},
  {name: 'payroll', path: '/crm/section/payroll', bars: 1},
  {name: 'analytics', path: '/crm/analytics', bars: 1},
];
const UNITS: [string, string][] = [['День', 'day'], ['Неделя', 'week'], ['Месяц', 'month'], ['Год', 'year']];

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
    if (!(await prisma.contractor.count({where: {name: CONTRACTOR}}))) await prisma.contractor.create({data: {name: CONTRACTOR, trades: ['painter']}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const looks: [string, number][] = [['light', 390], ['emerald', 390], ['light', 1280], ['emerald', 1280]];
    await Promise.all(looks.map(async ([theme, width]) => {
      {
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
        const shot = (name: string) => save(page, `${name}-${label}`);
        const expect = async (what: string, run: () => Promise<void>) => {
          try { await run(); } catch (error) { failures.push(`${label} ${what}: ${String(error).split('\n').slice(0, 3).join(' ')}`); }
        };

        // Every rendered variant uses the same rectangular skin, not merely the
        // same colours. A CSS override in a single section must fail the gate.
        const square = async (bar: any) => {
          const result = await bar.evaluate((node: HTMLElement) => Array.from(node.querySelectorAll(
            ".rp-period-label, .rp-period-step, .rp-period-arrow, .rp-period-range i, .rp-period-today, .rp-period-units, .rp-period-units button"
          )).map(el => ({ part: el.className || el.tagName, radius: getComputedStyle(el).borderRadius, height: Math.round(el.getBoundingClientRect().height) })));
          assert.ok(result.length >= 5);
          for (const part of result) {
            assert.equal(part.radius, "0px", `${part.part} must have the common square corners`);
            if (["rp-period-step", "rp-period-units", "rp-period-today"].includes(part.part)) assert.equal(part.height, 40, `${part.part} height`);
          }
        };
        await page.goto(`${base}/crm/section/proposals`, {waitUntil: 'networkidle'});
        const frame = page.frameLocator('iframe[src*="/legacy-crm"]').first();
        await expect('the registry opens', () => frame.getByRole('heading', {name: 'Реестр КП'}).waitFor({state: 'visible', timeout: 20_000}));
        await page.waitForTimeout(800);
        await shot('proposals');
        // The list opens as cards on a phone, not as a table cut off at the screen's edge.
        if (phone) await expect('the registry opens as cards', () => frame.locator('table[data-rolanpro-mobile-proposals="1"]').first().waitFor({state: 'visible', timeout: 5_000}));

        const bar = frame.locator('[data-rp-period]').first();
        const range = bar.locator('[data-period-label]');
        await expect('square proposal period', () => square(bar));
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

        // The other sections: every unit, one step back and «Сегодня» in the phone's dark and the desktop's light look.
        if (phone === (theme === 'emerald')) for (const section of SECTIONS) {
          const broken: string[] = [];
          const note = (error: Error) => broken.push(error.message);
          page.on('pageerror', note);
          await expect(section.name, async () => {
            await page.goto(base + section.path, {waitUntil: 'networkidle', timeout: 45_000});
            const legacy = section.path.startsWith('/crm/section/');
            const place = legacy ? page.frameLocator('iframe[src*="/legacy-crm"]').first() : page;
            if (section.prepare) await section.prepare(page);
            const all = place.locator('[data-rp-period]');
            await all.first().waitFor({state: 'visible', timeout: 20_000});
            await page.waitForTimeout(600);
            assert.equal(await all.count(), section.bars, 'how many filters');
            await all.first().scrollIntoViewIfNeeded();
            await shot(section.name);
            for (let index = 0; index < section.bars; index += 1) {
              const one = all.nth(index);
              await square(one);
              const shows = (unit: string, offset: number) => one.locator('[data-period-label]', {hasText: projectPeriodLabel(unit, offset)}).waitFor({state: 'visible', timeout: 6_000})
                .catch(async () => { throw new Error(`${unit} ${offset}: «${await one.locator('[data-period-label]').innerText()}», not «${projectPeriodLabel(unit, offset)}»`); });
              for (const [title, unit] of UNITS) {
                await one.getByRole('button', {name: title, exact: true}).click({timeout: 6_000});
                await shows(unit, 0);
                await one.getByRole('button', {name: 'Назад', exact: true}).click({timeout: 6_000});
                await shows(unit, -1);
                await one.getByRole('button', {name: 'Сегодня', exact: true}).click({timeout: 6_000});
                await shows('day', 0);
                assert.equal(await one.getByRole('button', {name: 'День', exact: true}).getAttribute('aria-pressed'), 'true');
              }
              await one.getByRole('button', {name: 'Всё', exact: true}).click({timeout: 6_000});
              await shows('all', 0);
            }
            const box = await all.first().boundingBox();
            assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `the filter runs off the screen: ${JSON.stringify(box)}`);
            assert.equal(await place.locator('select:has(option[value="this_month"]), select:has(option[value="custom"])').count(), 0, 'an old period list is still there');
          });
          page.off('pageerror', note);
          if (broken.length) failures.push(`${label} ${section.name}: page error ${broken[0]}`);
        }
        // The calendar shares the control, but retains only the three calendar modes.
        await expect('calendar common period bar', async () => {
          await page.goto(base + '/crm/calendar', {waitUntil: 'networkidle', timeout: 45_000});
          const one = page.locator('[data-rp-period]');
          await one.waitFor({state: 'visible', timeout: 20_000});
          assert.equal(await one.count(), 1);
          await square(one);
          assert.equal(await one.getByRole('button', {name: 'Год', exact: true}).count(), 0);
          assert.equal(await one.getByRole('button', {name: 'Всё', exact: true}).count(), 0);
          const shows = async (unit: string, offset: number) => {
            await one.locator('[data-period-label]', {hasText: projectPeriodLabel(unit, offset)}).waitFor({state: 'visible', timeout: 6_000});
            const count = await one.locator('[data-period-count]').innerText();
            assert.match(count.trim(), /^\d+$/);
          };
          for (const [title, unit] of UNITS.filter(([, unit]) => unit !== 'year')) {
            await one.getByRole('button', {name: 'Сегодня', exact: true}).click();
            await shows('day', 0);
            await one.getByRole('button', {name: title, exact: true}).click();
            await shows(unit, 0);
            await one.getByRole('button', {name: 'Назад', exact: true}).click();
            await shows(unit, -1);
            await one.getByRole('button', {name: 'Вперёд', exact: true}).click();
            await shows(unit, 0);
            await one.getByRole('button', {name: 'Сегодня', exact: true}).click();
            await shows('day', 0);
            assert.equal(await one.getByRole('button', {name: 'День', exact: true}).getAttribute('aria-pressed'), 'true');
          }
          const box = await one.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `calendar filter overflows: ${JSON.stringify(box)}`);
          await shot('calendar-period');
        });
        // The four screens shown in the owner's screenshots must really use one skin,
        // including the project skin's higher-priority theme layers.
        await expect('same visible period controls on calendar, leads, board and calls', async () => {
          const skin = async () => {
            const bar = page.locator('[data-rp-period]');
            await bar.waitFor({state: 'visible', timeout: 20_000});
            await bar.getByRole('button', {name: 'Неделя', exact: true}).click();
            await bar.getByRole('button', {name: 'Сегодня', exact: true}).waitFor({state: 'visible', timeout: 6_000});
            await square(bar);
            return bar.evaluate((node: HTMLElement) => {
              const parts = ['.rp-period-arrow', '.rp-period-units button[aria-pressed=true]', '.rp-period-units button[aria-pressed=false]', '.rp-period-today'];
              const controls = parts.map((sel) => {
                const item = node.querySelector(sel)!;
                const css = getComputedStyle(item);
                return [css.backgroundColor, css.color, css.webkitTextFillColor, css.borderRadius, css.fontSize, Math.round(item.getBoundingClientRect().height)];
              });
              const start = node.getBoundingClientRect().left;
              const alignment = ['.rp-period-step', '.rp-period-today'].map((sel) => Math.round(node.querySelector(sel)!.getBoundingClientRect().left - start));
              return { controls, alignment };
            });
          };
          const calendarSkin = await skin();
          for (const [name, path] of [['leads', '/crm/leads'], ['board', '/crm/projects'], ['calls', '/crm/calls']]) {
            await page.goto(base + path, {waitUntil: 'networkidle', timeout: 45_000});
            if (name === 'board') await page.getByRole('tab', {name: 'Доска', exact: true}).click();
            const actualSkin = await skin();
            assert.deepEqual(actualSkin, calendarSkin, `${name} period style differs from calendar: actual=${JSON.stringify(actualSkin)} expected=${JSON.stringify(calendarSkin)}`);
            const date = page.locator('[data-rp-period] [data-period-label]');
            await date.waitFor({state: 'visible', timeout: 6_000});
            await shot(`shared-${name}`);
          }
        });
        await context.close();
      }
    }));
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Period bar:\n${failures.join('\n')}`);
  console.log('Period bar: all screens passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
