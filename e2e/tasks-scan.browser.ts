import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner: the tasks page blurs together over the photograph. Three review layouts
// (?tasksVariant=a|b|c) keep solid surfaces, coloured due headers and collapsed notes.
// Made-up tasks only; the list route is answered here and nothing is written.
const OUT = 'test-results/tasks-scan';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const NOW = new Date('2026-12-27T20:00:00Z');

const LONG = 'Заявка с сайта 7 дек. Клиент просит перезвонить после 16:00, окна на запад, кот, парковка во дворе. Нужно уточнить этаж, доступ на крышу и готовность предоплаты до выезда на замер.';

function task( partial: Record<string, unknown>) {
  return {
    team: [], mine: true, clientId: '', leadId: '', project: null, prospect: null, phone: '', call: false,
    notes: LONG, agent: false, done: false, doneAt: '', source: '', amount: null, directions: [],
    ...partial,
  };
}

function fixtures() {
  const open = [
    task({id: 't-over-1', title: 'Связаться с новым лидом: кухня и гостиная', dueKey: '2026-12-08', time: '08:00', responsible: 'Dani', client: 'Roujean Sabour', clientId: 'c-demo-1', leadId: 'lead-demo-1', phone: '+18185550101', call: true, amount: 4200, directions: ['solar'], project: {id: 'o-demo-1', label: 'R-261208-186', open: true}}),
    task({id: 't-over-2', title: 'Позвонить: защитная плёнка, предложить дату монтажа', dueKey: '2026-12-08', time: '09:20', responsible: 'Dani', client: 'Scott', clientId: 'c-demo-2', phone: '+12125550102', call: true, amount: 4775, directions: ['protective'], project: {id: 'o-demo-2', label: 'R-261218-480', open: true}}),
    task({id: 't-over-3', title: 'Написать письмо с КП и сроком монтажа', dueKey: '2026-12-10', time: '10:50', responsible: 'Dani', client: 'Kristina Vance', clientId: 'c-demo-3', amount: 3100, directions: ['smart'], project: {id: 'o-demo-3', label: 'R-261208-445', open: true}}),
    task({id: 't-today-1', title: 'Подтвердить замер на сегодня', dueKey: '2026-12-27', time: '11:00', responsible: 'Victor', client: 'Victor Patel', clientId: 'c-demo-4', phone: '+13105550104', amount: 2800, directions: ['solar'], project: {id: 'o-demo-4', label: 'R-261209-447', open: true}}),
    task({id: 't-today-2', title: 'Заказать плёнку под проект', dueKey: '2026-12-27', time: '14:00', responsible: 'Склад', client: 'Tasha Lee', clientId: 'c-demo-5', amount: 1519, directions: ['privacy'], project: {id: 'o-demo-5', label: 'R-261221-497', open: true}}),
    task({id: 't-later-1', title: 'Согласовать монтаж с бригадой', dueKey: '2026-12-28', time: '09:00', responsible: 'Dani', client: 'Amy', clientId: 'c-demo-6', phone: '+18185550106', amount: 4531, directions: ['solar', 'smart'], project: {id: 'o-demo-6', label: 'R-261130-186', open: true}}),
    task({id: 't-later-2', title: 'Разобрать рекламацию по краю плёнки', dueKey: '2026-12-30', time: '15:30', responsible: 'Dani', client: 'Evan Sypek', clientId: 'c-demo-7', amount: 1900, directions: ['decorative'], project: {id: 'o-demo-7', label: 'R-261221-110', open: true}}),
  ];
  return {user: {id: 'u_o1', name: 'Owner', role: 'owner', roleLabel: 'Владелец'}, open, done: [], doneTotal: 0};
}

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({path, type: 'png'});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const data = fixtures();
  const failures: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const looks: Array<[string, 'a' | 'b' | 'c', number, number]> = [];
    for (const variant of ['a', 'b', 'c'] as const) {
      looks.push(['light', variant, 1440, 900], ['emerald', variant, 1440, 900], ['light', variant, 390, 844], ['emerald', variant, 390, 844]);
    }
    for (const [theme, variant, width, height] of looks) {
      const phone = width < 500;
      const label = `${variant}-${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const check = (ok: boolean, problem: string) => { if (!ok) failures.push(`${label}: ${problem}`); };
      const context = await browser.newContext({viewport: {width, height}, deviceScaleFactor: phone ? 2 : 1, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route(/\/api\/v1\/crm-ui\/tasks(\?|$)/, async (route: any) => {
        if (route.request().method() !== 'GET') return route.continue();
        return route.fulfill({status: 200, contentType: 'application/json', body: JSON.stringify({data})});
      });
      const page = await context.newPage();
      await page.clock.setFixedTime(NOW);
      await page.goto(`${BASE}/crm/tasks?tasksVariant=${variant}`, {waitUntil: 'networkidle'});
      await page.locator('.crm-tasks-col').first().waitFor({state: 'visible', timeout: 20_000});
      await page.locator('.crm-tasks-title').locator('visible=true').first().waitFor({state: 'visible', timeout: 20_000});
      const board = page.locator(`[data-tasks-variant="${variant}"]`);
      check(await board.count() === 1, 'the chosen variant is on the page');
      check((await page.locator('.crm-tasks-col[data-bucket="overdue"] .crm-tasks-col-head').innerText()).includes('3') || (await page.locator('.crm-tasks-col[data-bucket="overdue"]').innerText()).includes('Просрочено'), 'the overdue header names the group');
      check(await page.getByText('Позже').count() > 0, 'the later group is named');
      await shot(page, label);
      const notes = page.locator('.crm-tasks-notes').locator('visible=true').first();
      if (await notes.count()) {
        check(await notes.evaluate((node: HTMLElement) => node.classList.contains('is-clip')), 'the long note starts collapsed');
        await page.getByRole('button', {name: 'Подробнее'}).locator('visible=true').first().click();
        check(!(await notes.evaluate((node: HTMLElement) => node.classList.contains('is-clip'))), 'Подробнее opens the note');
      }
      const surface = await page.locator('.crm-tasks-col').first().evaluate((node: HTMLElement) => {
        const style = getComputedStyle(node);
        return {bg: style.backgroundColor, image: style.backgroundImage, border: style.borderTopColor, color: style.color};
      });
      check(!/rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*0?\.\d+\s*\)/.test(surface.bg) || surface.image !== 'none', `the column surface is see-through (${surface.bg})`);
      if (theme === 'emerald') {
        check(surface.image.includes('linear-gradient') || surface.bg.includes('13, 65, 48') || surface.bg.includes('17, 88, 56'), `dark card is not the installer deep green (${surface.bg} / ${surface.image})`);
        check(await page.locator('.crm-tasks-kicker').first().isVisible(), 'dark header shows the small label with a dot');
      }
      if (phone) check(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the page scrolls sideways');
      if (!phone && variant === 'a') {
        const squeezed = await page.locator('.crm-tasks-table td').nth(1).evaluate((node: HTMLElement) => node.getBoundingClientRect().width);
        check(squeezed > 80, `the client column is squeezed to ${Math.round(squeezed)} px`);
        check(!(await page.locator('.crm-tasks-phone-cards').first().isVisible()), 'the phone cards of variant A stay hidden on a computer');
        const leadLink = page.locator('.crm-tasks-table a[href*="/crm/leads#show=lead-demo-1"]');
        check(await leadLink.count() > 0 && await leadLink.first().isVisible(), 'the desktop table keeps the lead link on a call task');
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Tasks scan screen:\n${failures.join('\n')}`);
  console.log('Tasks scan screen: all looks passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
