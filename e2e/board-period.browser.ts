import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {applyProjectBoardFilter, parseProjectFilter} from '../src/features/crm-shell/project-filter';
import {projectPeriodLabel} from '../src/features/crm-shell/project-period';
import type {CrmProjectsBoard} from '../src/features/crm-shell/types';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26, about the projects board: «я также тут просил фильтр, как в календаре». The board and «Список»
// have the standard period bar and one choice for both; a chosen period is told in words and is reset in one press.
// Opens the screen on a computer and a phone in both themes with made-up projects (the answer of one GET route only,
// nothing is written). Run with TZ=America/Los_Angeles, the time zone of the browser below.
const OUT = 'test-results/board-period';

/** Noon of a day of this month or of a month before it: the same picture on any date of the run. */
const at = (month: number, day: number) => {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth() + month, day, 12).toISOString();
};
type Sample = [client: string, sum: number, createdAt: string, installDays?: string[], extra?: Record<string, unknown>];
const STAGES: {id: string; title: string; color: string; status: string; next: string; cards: Sample[]}[] = [
  {id: 'lead', title: 'Новые', color: '#2563eb', status: 'Новый', next: 'Добавить услуги проекта', cards: [
    ['Анна Тестова', 3000, at(0, 4)], ['Борис Пример', 0, at(0, 12)], ['Test Office LLC', 1200, at(-1, 9)], ['Вера Образцова', 1450, at(-2, 20)]]},
  {id: 'consult', title: 'Консультация', color: '#0891b2', status: 'Консультация назначена', next: 'Отправить КП клиенту', cards: [
    ['Глеб Макетов', 2080, at(0, 8)], ['Sample Studio', 900, at(-1, 17)]]},
  {id: 'measure', title: 'Замер', color: '#7c3aed', status: 'Замер назначен', next: 'Провести замер', cards: [
    // Made two months ago, measured this month: its measurement keeps it in this month.
    ['Дина Пробная', 1120, at(-2, 3), [], {measurementAt: at(0, 15)}], ['Егор Черновик', 5400, at(-1, 21)], ['Demo House', 1080, at(0, 2)]]},
  {id: 'proposal', title: 'КП / согласование', color: '#d97706', status: 'КП отправлено', next: 'Ждём ответа клиента по КП', cards: [
    ['Захар Примеров', 3060, at(0, 10)], ['Example Plaza', 22600, at(-1, 5)], ['Ирина Макет', 2630, at(-3, 14)]]},
  {id: 'install', title: 'Монтаж', color: '#059669', status: 'Монтаж назначен', next: 'Монтаж назначен', cards: [
    // Made long ago, installed this month on two days: once in this month, not in the month it was made.
    ['Лев Пробный', 6050, at(-1, 2), [at(0, 11), at(0, 12)]], ['Test Bakery', 2540, at(0, 6), [at(0, 18)]], ['Мария Образец', 5120, at(-2, 8), [at(-1, 25)]]]},
  {id: 'payment', title: 'Акт / оплата', color: '#dc2626', status: 'Акт подписан', next: 'Получить оплату', cards: [
    ['Нина Черновая', 1800, at(-1, 1), [at(0, 3)]]]},
  {id: 'done', title: 'Закрыто', color: '#334155', status: 'Завершён', next: 'Заказ под контролем', cards: [
    ['Demo Security Inc', 4200, at(-2, 1), [at(-1, 13)]], ['Олег Примерный', 950, at(-3, 2), [at(-2, 7)]]]},
];
const COLUMNS = STAGES.map(({id, title, color, status, next, cards}, stage) => ({
  id, title, color, count: cards.length, sum: cards.reduce((sum, card) => sum + card[1], 0), hidden: 0,
  cards: cards.map(([client, sum, createdAt, installDays = [], extra], n) => ({
    id: `qa-${id}-${n}`, number: `R-TEST-${stage + 1}${n + 1}`, client, address: n % 2 ? `${100 + n} Test Street, Los Angeles` : '', status, sum, paid: 0, debt: 0, urgency: '', accent: null, next,
    installationAt: installDays[0] ?? '', installDays, measurementAt: '', createdAt, services: 1, servicesDone: id === 'done' || id === 'payment' ? 1 : 0, ...extra,
  })),
}));
/** Projects per stage, written by hand from the dates above. */
const EXPECTED = {all: [4, 2, 3, 3, 3, 1, 2], month: [2, 1, 2, 1, 2, 1, 0], before: [1, 1, 1, 1, 1, 0, 1]};
const total = (counts: number[]) => counts.reduce((sum, count) => sum + count, 0);

async function save(page: any, name: string) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({path, type: 'png'});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const text = (await sharp(await readFile(path)).jpeg({quality: 78}).toBuffer()).toString('base64');
    console.log(`@@SHOT ${name} ${text.length}`);
    for (let index = 0; index * 8000 < text.length; index += 1) console.log(`@@B64 ${name} ${index} ${text.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

type Rgb = [number, number, number];
const luminance = (color: Rgb) => {
  const [r, g, b] = color.map((c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: Rgb, b: Rgb) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);

/** Every text of the filter with its place and colour. A string: tsx adds helpers to functions. */
const TEXTS = `(() => {
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const plain = (value) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const texts = [], home = document.querySelector('[data-project-filter]');
  const walker = document.createTreeWalker(home, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const parent = walker.currentNode.parentElement, text = walker.currentNode.textContent.trim();
    if (!text || !parent.checkVisibility({visibilityProperty: true, opacityProperty: true})) continue;
    const range = document.createRange();
    range.selectNodeContents(walker.currentNode);
    for (const box of range.getClientRects()) if (box.width > 2) texts.push({text, color: plain(getComputedStyle(parent).webkitTextFillColor), x: box.left, y: box.top, w: box.width, h: box.height});
  }
  return texts;
})()`;

/** Marks of the cards («Консультация назначена») that run over the edge of their card. */
const OUTSIDE = `[...document.querySelectorAll('.rp-kanban-card')].flatMap((card) => {
  const edge = card.getBoundingClientRect();
  return [...card.querySelectorAll('.crm-pill')].filter((pill) => { const box = pill.getBoundingClientRect(); return box.width > 0 && (box.right > edge.right - 4 || pill.scrollWidth > pill.clientWidth + 1); }).map((pill) => pill.textContent);
})`;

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
    const looks: [string, number][] = [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]];
    await Promise.all(looks.map(async ([theme, width]) => {
      const phone = width < 500;
      const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const scale = phone ? 2 : 1;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, deviceScaleFactor: scale, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const asked: string[] = [];
      await context.route(/\/api\/v1\/crm-ui\/projects(\?|$)/, async (route: any) => {
        if (route.request().method() !== 'GET') return route.continue();
        const response = await route.fetch();
        const body = await response.json();
        const params = new URL(route.request().url()).searchParams;
        params.delete('tz');
        asked.push(params.toString());
        const board = {...body.data, columns: COLUMNS} as CrmProjectsBoard;
        return route.fulfill({response, json: {...body, data: applyProjectBoardFilter(board, parseProjectFilter(params))}});
      });
      const page = await context.newPage();
      const broken: string[] = [];
      page.on('pageerror', (error: Error) => broken.push(error.message));
      const check = async (what: string, run: () => Promise<void>) => {
        try { await run(); } catch (error) { failures.push(`${label} ${what}: ${String(error).split('\n').slice(0, 4).join(' ')}`); }
      };
      const bar = page.locator('[data-rp-period]');
      const press = (name: string) => bar.getByRole('button', {name, exact: true}).click({timeout: 6_000});
      const view = (name: string) => page.getByRole('tab', {name, exact: true}).first().click({timeout: 6_000});
      const reads = async (unit: string, offset: number, counts: number[]) => {
        await bar.locator('[data-period-label]', {hasText: projectPeriodLabel(unit, offset)}).waitFor({state: 'visible', timeout: 6_000});
        await bar.locator('[data-period-count]', {hasText: new RegExp(`^${total(counts)}$`)}).waitFor({state: 'visible', timeout: 6_000});
        assert.equal(await bar.count(), 1, 'one filter on the screen');
        assert.equal(await page.locator('[data-project-filter-active]').count(), unit === 'all' ? 0 : 1, 'the line that a filter is on');
      };
      /** The numbers in the stage heads (on a phone, in the stage chips) and the cards under them. */
      const stages = async (counts: number[]) => {
        const heads = phone
          ? page.getByRole('tablist', {name: 'Этапы воронки'}).getByRole('tab').locator('span')
          : page.locator('section.rp-kanban-col').filter({visible: true}).locator('xpath=./div[1]/b/following-sibling::span[1]');
        // The filter's own words follow the press at once, the stages wait for the answer of the server.
        let seen = '';
        for (const until = Date.now() + 6_000; Date.now() < until; await page.waitForTimeout(100)) {
          seen = (await heads.allInnerTexts()).join(' ');
          if (seen === counts.join(' ')) break;
        }
        assert.equal(seen, counts.join(' '), `the numbers of the stages: «${seen}», expected «${counts.join(' ')}»`);
        if (!phone) assert.equal(await page.locator('.rp-kanban-card').filter({visible: true}).count(), total(counts), 'the cards');
      };
      /** Every text of the filter against what really lies behind it. */
      const readable = async (what: string) => {
        const texts = await page.evaluate(TEXTS) as {text: string; color: Rgb; x: number; y: number; w: number; h: number}[];
        await page.evaluate(`document.querySelectorAll('[data-project-filter] *').forEach((el) => { for (const name of ['color', '-webkit-text-fill-color']) el.style.setProperty(name, 'transparent', 'important'); el.style.setProperty('transition', 'none', 'important'); })`);
        const {data, info} = await sharp(await page.screenshot({type: 'png'})).removeAlpha().raw().toBuffer({resolveWithObject: true});
        await page.evaluate(`document.querySelectorAll('[data-project-filter] *').forEach((el) => { for (const name of ['color', '-webkit-text-fill-color', 'transition']) el.style.removeProperty(name); })`);
        const pixel = (x: number, y: number): Rgb => { const i = (Math.min(info.height - 1, Math.round(y * scale)) * info.width + Math.min(info.width - 1, Math.round(x * scale))) * 3; return [data[i], data[i + 1], data[i + 2]]; };
        const measured = texts.filter((item) => item.y > 0 && item.y + item.h < info.height / scale).map((item) => {
          let worst = 99;
          for (let x = item.x; x <= item.x + item.w; x += 2) for (let y = item.y + 2; y < item.y + item.h - 2; y += 2) worst = Math.min(worst, ratio(item.color, pixel(x, y)));
          return {text: item.text, ratio: Math.round(worst * 100) / 100};
        }).sort((a, b) => a.ratio - b.ratio);
        console.log(`@@MEASURE ${label} ${what} texts=${measured.length} lowest: ${measured.slice(0, 4).map((item) => `${item.ratio} «${item.text}»`).join(' | ')}`);
        assert.ok(measured.length >= 7, 'the filter has its words');
        for (const item of measured) if (item.ratio < 4.5) failures.push(`${label} ${what}: «${item.text}» is ${item.ratio}:1`);
      };

      await page.goto(`${base}/crm/projects`, {waitUntil: 'networkidle'});
      await check('the board opens on «Всё» with every project', async () => {
        await page.locator('.rp-kanban-card').filter({visible: true}).first().waitFor({state: 'visible', timeout: 20_000});
        await reads('all', 0, EXPECTED.all);
        await stages(EXPECTED.all);
        assert.deepEqual(await page.evaluate(OUTSIDE), [], 'every mark stays inside its card');
        // How the board looked until this change: the same screen without the filter.
        await page.addStyleTag({content: '.qa-before [data-project-filter] { display: none !important; }'});
        await page.evaluate(`document.documentElement.classList.add('qa-before')`);
        await save(page, `${label}-1-before`);
        await page.evaluate(`document.documentElement.classList.remove('qa-before')`);
        await save(page, `${label}-2-all`);
        await readable('all');
      });
      await check('this month', async () => {
        await press('Месяц');
        await reads('month', 0, EXPECTED.month);
        await stages(EXPECTED.month);
        await save(page, `${label}-3-month`);
        await readable('month');
      });
      await check('the month before', async () => {
        await press('Назад');
        await reads('month', -1, EXPECTED.before);
        await stages(EXPECTED.before);
      });
      await check('«Список» shows the same month', async () => {
        await view('Список');
        await reads('month', -1, EXPECTED.before);
        const rows = phone ? page.locator('ul > li').filter({hasText: 'R-TEST-'}).filter({visible: true}) : page.locator('[data-project-list] tbody tr');
        assert.equal(await rows.count(), total(EXPECTED.before));
        await save(page, `${label}-4-list`);
        await readable('list');
      });
      await check('the choice is kept after leaving the screen, and a stage chosen on «Список» hides nothing on the board', async () => {
        await page.getByRole('group', {name: 'Этап', exact: true}).getByRole('button', {name: /^КП/}).click({timeout: 6_000});
        await page.locator('[data-project-filter-active]', {hasText: 'Этап: КП'}).waitFor({state: 'visible', timeout: 6_000});
        await page.goto(`${base}/crm/tasks`, {waitUntil: 'networkidle'});
        await page.goto(`${base}/crm/projects`, {waitUntil: 'networkidle'});
        await page.locator('[data-project-filter-active]', {hasText: 'Этап: КП'}).waitFor({state: 'visible', timeout: 10_000});
        await view('Доска');
        await reads('month', -1, EXPECTED.before);
        await stages(EXPECTED.before);
        assert.equal(asked.at(-1), 'unit=month&offset=-1');
      });
      await check('one press shows everything again', async () => {
        await page.locator('[data-project-filter-reset]').click({timeout: 6_000});
        await reads('all', 0, EXPECTED.all);
        await stages(EXPECTED.all);
      });
      await check('nothing runs off the screen', async () => assert.ok(await page.evaluate('document.documentElement.scrollWidth - innerWidth') <= 0));
      if (broken.length) failures.push(`${label}: page error ${broken[0]}`);
      await context.close();
    }));
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Period of the projects board:\n${failures.join('\n')}`);
  console.log('Period of the projects board: all looks passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
