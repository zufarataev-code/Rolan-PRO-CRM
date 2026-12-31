import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26, about the projects board: light coloured cards without a glow around them, and solid neon
// strips inside, lit from end to end. Opens the board on a computer and a phone in both themes with made-up
// projects (the answer of one GET route only, nothing is written), saves the pictures, checks every strip and card
// by its pixels and measures every text of the cards against what really lies behind it.
const OUT = 'test-results/board-neon';

const FAIL = {label: 'Не дозвонился', color: '#64748b'}, HOT = {label: 'Горячий', color: '#dc2626'}, THINKS = {label: 'Думает', color: '#d97706'}, AGAIN = {label: 'Повторный', color: '#2563eb'};
type Sample = [client: string, sum: number, services: number, done: number, extra?: Record<string, unknown>];
/** The stages with the funnel's own ids, names and colours; the names of the clients are made up. */
const BOARD: {id: string; title: string; color: string; status: string; next: string; cards: Sample[]}[] = [
  {id: 'lead', title: 'Новые', color: '#2563eb', status: 'Новый', next: 'Добавить услуги проекта', cards: [
    ['Анна Тестова', 3000, 2, 0, {tags: [FAIL, HOT], next: 'Расчёт готов → КП'}], ['Борис Пример', 0, 0, 0, {missing: ['адрес']}], ['Test Office LLC', 0, 0, 0, {missing: ['адрес']}],
    ['Вера Образцова', 1450, 1, 0, {tags: [THINKS], missing: ['адрес']}]]},
  {id: 'consult', title: 'Консультация', color: '#0891b2', status: 'Консультация назначена', next: 'Отправить КП клиенту', cards: [
    ['Глеб Макетов', 2080, 1, 0, {missing: ['почта', 'адрес']}], ['Sample Studio', 0, 0, 0, {missing: ['почта'], next: 'Добавить услуги проекта'}]]},
  {id: 'measure', title: 'Замер', color: '#7c3aed', status: 'Замер выполнен', next: 'Расчёт готов → КП', cards: [
    ['Дина Пробная', 1120, 1, 0, {tags: [HOT], missing: ['адрес']}], ['Егор Черновик', 5400, 3, 1, {missing: ['адрес']}], ['Demo House', 1080, 1, 0], ['Жанна Тест', 240, 2, 0, {missing: ['адрес']}]]},
  {id: 'proposal', title: 'КП / согласование', color: '#d97706', status: 'КП отправлено', next: 'Отметить КП принятым', cards: [
    ['Захар Примеров', 3060, 3, 0, {missing: ['почта']}], ['Example Plaza', 22600, 5, 0], ['Ирина Макет', 2630, 4, 2, {missing: ['адрес']}], ['Кирилл Тестов', 690, 1, 0]]},
  {id: 'install', title: 'Монтаж', color: '#059669', status: 'Монтаж назначен', next: 'Монтаж назначен', cards: [
    ['Лев Пробный', 6050, 1, 0, {urgency: 'Просрочен монтаж', missing: ['адрес'], installationAt: '2026-11-19T16:00:00.000Z'}],
    ['Мария Образец', 5120, 2, 2, {status: 'Монтаж завершён', paid: 4460, debt: 660, installationAt: '2026-12-11T17:00:00.000Z', next: 'Подпись клиента под актом'}],
    ['Test Bakery', 2540, 2, 1, {installationAt: '2027-01-06T16:00:00.000Z', material: {stage: 'Плёнка в пути', eta: '4 янв.', progress: 60, late: false}}]]},
  {id: 'payment', title: 'Акт / оплата', color: '#dc2626', status: 'Акт подписан', next: 'Получить оплату', cards: [
    ['Нина Черновая', 1800, 2, 2, {paid: 900, debt: 900, installationAt: '2026-12-22T17:00:00.000Z'}]]},
  {id: 'done', title: 'Закрыто', color: '#334155', status: 'Завершён', next: 'Заказ под контролем', cards: [
    ['Demo Security Inc', 0, 2, 2, {tags: [AGAIN], installationAt: '2026-12-24T19:00:00.000Z'}], ['Олег Примерный', 950, 1, 1, {installationAt: '2026-12-23T17:00:00.000Z'}],
    ['Sample Aura', 5000, 4, 4, {withoutMeasure: true, installationAt: '2026-12-15T17:00:00.000Z'}]]},
];
const COLUMNS = BOARD.map(({id, title, color, status, next, cards}, at) => ({
  id, title, color, count: cards.length, sum: cards.reduce((sum, card) => sum + card[1], 0), hidden: 0,
  cards: cards.map(([client, sum, services, servicesDone, extra], n) => ({
    id: `qa-${id}-${n}`, number: `R-TEST-${at + 1}${n + 1}`, client, address: n % 2 ? `${100 + n} Test Street, Los Angeles` : '', status, sum, paid: 0, debt: 0, urgency: '', accent: null, next,
    installationAt: '', services, servicesDone, ...extra,
  })),
}));

async function save(name: string, data: Buffer) {
  await sharp(data).png().toFile(`${OUT}/${name}.png`);
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const text = (await sharp(await readFile(`${OUT}/${name}.png`)).jpeg({quality: 80}).toBuffer()).toString('base64');
    console.log(`@@SHOT ${name} ${text.length}`);
    for (let index = 0; index * 8000 < text.length; index += 1) console.log(`@@B64 ${name} ${index} ${text.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

type Rgb = [number, number, number];
function luminance([r, g, b]: Rgb) {
  const f = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(a: Rgb, b: Rgb) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
const far = (a: Rgb, b: Rgb) => Math.max(...a.map((part, i) => Math.abs(part - b[i])));

/** Every text of the visible cards with its place and colour, and every strip. A string: tsx adds helpers to functions. */
const COLLECT = `(() => {
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const plain = (value) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const texts = [], strips = [], cards = [];
  for (const card of document.querySelectorAll('.rp-kanban-card')) {
    if (!card.checkVisibility()) continue;
    const home = card.getBoundingClientRect(), look = getComputedStyle(card);
    cards.push({x: home.left, y: home.top, w: home.width, h: home.height, shadow: look.boxShadow, border: look.borderTopWidth, fill: look.backgroundImage, counter: /\\d+\\/\\d+/.test(card.textContent)});
    const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent.trim();
      if (!text) continue;
      const range = document.createRange();
      range.selectNodeContents(walker.currentNode);
      for (const box of range.getClientRects()) {
        // A long name is cut with an ellipsis: what lies outside the card is not on the screen.
        const right = Math.min(box.right, home.right - 2);
        if (right - box.left > 2) texts.push({text: text.slice(0, 40), color: plain(getComputedStyle(walker.currentNode.parentElement).webkitTextFillColor), x: box.left, y: box.top, w: right - box.left, h: box.height});
      }
    }
    const strip = card.querySelector('.crm-neon-solid');
    if (strip) {
      const box = strip.getBoundingClientRect(), own = getComputedStyle(strip);
      strips.push({x: box.left, y: box.top, w: box.width, h: box.height, color: plain(own.backgroundColor), image: own.backgroundImage, shadow: own.boxShadow, edge: home.right - box.right});
    }
  }
  return {texts, strips, cards, sideways: document.documentElement.scrollWidth - innerWidth};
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
    browser = await chromium.launch({headless: true, executablePath: process.env.E2E_CHROMIUM || undefined, args: ['--no-sandbox']});
    await mkdir(OUT, {recursive: true});
    const looks: [string, number][] = [['light', 1680], ['emerald', 1680], ['light', 390], ['emerald', 390]];
    await Promise.all(looks.map(async ([theme, width]) => {
      const phone = width < 500;
      const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const scale = 2;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 960}, deviceScaleFactor: scale, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route(/\/api\/v1\/crm-ui\/projects(\?|$)/, async (route: any) => {
        if (route.request().method() !== 'GET') return route.continue();
        // Four looks open the screen together. One dropped connection must not fail the finished check.
        const response = await route.fetch().catch(async (error: unknown) => {
          if (!String(error).includes('ECONNRESET')) throw error;
          return route.fetch();
        });
        const body = await response.json();
        return route.fulfill({response, json: {...body, data: {...body.data, columns: COLUMNS}}});
      });
      const page = await context.newPage();
      await page.goto(`${base}/crm/projects`, {waitUntil: 'networkidle'});
      await page.locator('.rp-kanban-card').filter({visible: true}).first().waitFor({state: 'visible', timeout: 20_000}).catch(async (error: Error) => {
        throw new Error(`${label}: no cards on ${page.url()}: ${(await page.locator('main').innerText().catch(() => '')).slice(0, 300)} (${error.message.split('\n')[0]})`);
      });
      const stages = phone ? BOARD.map((column) => column.id) : ['board'];
      for (const stage of stages) {
        if (phone) await page.getByRole('tablist', {name: 'Этапы воронки'}).getByRole('tab').nth(stages.indexOf(stage)).click();
        await page.locator('.rp-kanban-card').filter({visible: true}).first().waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(400);
        const name = phone ? `${label}-${stage}` : label;
        await save(name, await page.screenshot({type: 'png'}));

        // The columns are narrower on a usual laptop: every mark still stays inside its card.
        for (const wide of phone ? [width] : [1440, width]) {
          await page.setViewportSize({width: wide, height: phone ? 844 : 960});
          await page.waitForTimeout(200);
          const outside = await page.evaluate(OUTSIDE) as string[];
          if (outside.length) failures.push(`${name}: at ${wide}px a mark runs out of its card: ${outside.join(', ')}`);
        }

        // Tall enough for every card, so that neither the top bar nor the phone dock lies over one.
        await page.setViewportSize({width, height: 2400});
        await page.waitForTimeout(300);
        const {texts, strips, cards, sideways} = await page.evaluate(COLLECT) as {texts: any[]; strips: any[]; cards: any[]; sideways: number};
        // Inline and important: the only way above every layer of the theme rules.
        await page.evaluate(`document.querySelectorAll('.rp-kanban-card, .rp-kanban-card *').forEach((el) => { for (const name of ['color', '-webkit-text-fill-color']) el.style.setProperty(name, 'transparent', 'important'); el.style.setProperty('transition', 'none', 'important'); })`);
        await page.waitForTimeout(150);
        const {data, info} = await sharp(await page.screenshot({type: 'png'})).removeAlpha().raw().toBuffer({resolveWithObject: true});
        const pixel = (x: number, y: number): Rgb => {
          const i = (Math.min(info.height - 1, Math.max(0, Math.round(y * scale))) * info.width + Math.min(info.width - 1, Math.max(0, Math.round(x * scale)))) * 3;
          return [data[i], data[i + 1], data[i + 2]];
        };
        const measured = texts.map((item) => {
          let worst = 99;
          for (let x = item.x; x <= item.x + item.w; x += 1) for (let y = item.y + 2; y < item.y + item.h - 2; y += 1) worst = Math.min(worst, ratio(item.color, pixel(x, y)));
          return {text: item.text, ratio: Math.round(worst * 100) / 100};
        }).sort((a, b) => a.ratio - b.ratio);
        console.log(`@@MEASURE ${name} cards=${cards.length} strips=${strips.length} texts=${measured.length} lowest: ${measured.slice(0, 5).map((item) => `${item.ratio} «${item.text}»`).join(' | ')}`);
        for (const item of measured) if (item.ratio < 4.5) failures.push(`${name}: «${item.text}» is ${item.ratio}:1`);

        const expected = BOARD.filter((column) => !phone || column.id === stage);
        if (cards.length !== expected.reduce((sum, column) => sum + column.cards.length, 0)) failures.push(`${name}: ${cards.length} cards on the screen`);
        if (strips.length !== cards.filter((card) => card.counter).length) failures.push(`${name}: a card with a counter has no strip`);
        if (new Set(strips.map((strip) => String(strip.color))).size !== expected.length) failures.push(`${name}: the stages do not have strips of their own colours`);
        for (const strip of strips) {
          const along = [0.04, 0.25, 0.5, 0.75, 0.96].flatMap((part) => [0.25, 0.5, 0.75].map((down) => pixel(strip.x + strip.w * part, strip.y + strip.h * down)));
          if (strip.w < 60 || along.some((seen) => far(seen, strip.color) > 6)) failures.push(`${name}: a strip is not one solid colour from end to end`);
          if (strip.shadow === 'none' || strip.image !== 'none') failures.push(`${name}: a strip has no glow, or a gradient in it`);
        }
        for (const card of cards) {
          if (card.shadow !== 'none' || card.border !== '1px') failures.push(`${name}: a card has a glow or a thick border around it`);
          const inside = pixel(card.x + card.w - 5, card.y + card.h / 2);
          if (Math.max(...inside) - Math.min(...inside) < 6) failures.push(`${name}: a card has no colour of its stage (${inside})`);
        }
        if (sideways > 0) failures.push(`${name}: the page scrolls sideways by ${sideways}px`);
        await page.setViewportSize({width, height: phone ? 844 : 960});
        if (phone) await page.evaluate(`document.querySelectorAll('.rp-kanban-card, .rp-kanban-card *').forEach((el) => { for (const name of ['color', '-webkit-text-fill-color', 'transition']) el.style.removeProperty(name); })`);
      }
      // A list the page refreshes by itself can still be on its way: let it go instead of failing the finished run.
      await context.unrouteAll({behavior: 'ignoreErrors'});
      await context.close();
    }));
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Projects board:\n${[...new Set(failures)].join('\n')}`);
  console.log('Projects board: all looks passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
