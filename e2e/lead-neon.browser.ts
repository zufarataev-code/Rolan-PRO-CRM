import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {gotoQuiet} from './quiet';

// Owner, 2026-12-26, about «Аналитика лидов»: the funnel bars and the chart by week must be coloured and neon.
// Opens the leads screen on a computer and a phone in both themes with made-up leads (answers of the two list
// routes only, nothing is written), saves the pictures and measures every label and figure of the panel
// against the pixels that really lie behind it.
const OUT = 'test-results/lead-neon';

/** Leads by week from Monday 26 October 2026, and the confirmed sales among them. */
const WEEKS = [5, 12, 25, 31, 31, 14, 34, 32, 28];
const SALES = [0, 1, 2, 3, 2, 0, 5, 3, 1];
const FUNNEL = {contact: 28, consult: 56, measure: 14, proposal: 6, install: 5, paid: 4};

function fixtures() {
  const items: any[] = [];
  const links: Record<string, any> = {};
  WEEKS.forEach((count, week) => {
    for (let n = 0; n < count; n += 1) {
      // Noon in Los Angeles, spread over the working days of the week.
      const at = new Date(Date.UTC(2026, 9, 26 + week * 7 + (n % 5), 20)).toISOString();
      items.push({
        lead_id: `qa-neon-${week}-${n}`, name: `Test lead ${items.length + 1}`, phone: null, email: null, notes: null, created_at: at,
        source: 'website', source_tag: ['meta', 'website', 'google_ads', 'call'][items.length % 4], source_tag_detail: items.length % 4 ? null : 'FB',
        contact_tag: null, converted: false, outcome_stage: n < SALES[week] ? 'CLOSED_WON' : null,
        pipeline_status: {status_code: 'NEW_LEAD', name_ru: 'Новый', is_closed: false},
      });
    }
  });
  // A step of 7 meets every lead once, so projects lie in every week.
  const order = items.map((_, index) => items[(index * 7) % items.length]);
  let at = 0;
  const take = (count: number, each: (item: any, index: number) => void) => { for (let n = 0; n < count; n += 1, at += 1) each(order[at], n); };
  const project = (stage: string, extra = {}) => (item: any) => { links[item.lead_id] = {projectId: `qa-${item.lead_id}`, number: 'R-TEST', archived: false, stage, ordered: false, sum: 0, paid: 0, ...extra}; };
  take(FUNNEL.install, (item, n) => project('install', {ordered: true, sum: 2400, paid: n < FUNNEL.paid ? 1200 : 0})(item));
  take(FUNNEL.proposal, project('proposal'));
  take(FUNNEL.measure, project('measure'));
  take(FUNNEL.consult, project('consult'));
  take(FUNNEL.contact, (item) => { item.contact_tag = 'REACHED'; });
  return {items, links};
}

async function save(name: string, data: Buffer) {
  await sharp(data).jpeg({quality: 82}).toFile(`${OUT}/${name}.jpg`);
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const text = (await readFile(`${OUT}/${name}.jpg`)).toString('base64');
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

/** Every text of the panel with its place and colour, and every bar with its place. A string: tsx adds helpers to functions. */
const COLLECT = `(() => {
  const panel = document.querySelector('[data-qa-panel]');
  const home = panel.getBoundingClientRect();
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const plain = (value) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const texts = [];
  const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent.replace(/\\s+/g, ' ').trim();
    if (!text || !node.parentElement.checkVisibility()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      // The chart scrolls sideways on a phone: what lies outside the panel is not on the screen.
      if (box.width < 2 || box.left < home.left || box.right > home.right) continue;
      texts.push({text: text.slice(0, 40), color: plain(getComputedStyle(node.parentElement).webkitTextFillColor), x: box.left - home.left, y: box.top - home.top, w: box.width, h: box.height});
    }
  }
  // The thin bars of the strip repeat the funnel below; the colours are counted once.
  const bars = [...panel.querySelectorAll('[aria-hidden="true"] > span')].filter((bar) => !bar.closest('summary')).map((bar) => {
    const box = bar.getBoundingClientRect(), track = bar.parentElement.getBoundingClientRect();
    return {x: box.left - home.left, y: box.top - home.top, w: box.width, h: box.height, shadow: getComputedStyle(bar).boxShadow, clipped: getComputedStyle(bar.parentElement).overflow !== 'visible',
      track: {x: track.left - home.left, y: track.top - home.top, w: track.width, h: track.height}, color: getComputedStyle(bar).getPropertyValue('--crm-neon').trim(), chart: track.height > track.width};
  });
  return {texts, bars};
})()`;

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const {items, links} = fixtures();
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
      const scale = phone ? 2 : 1.5;
      // Tall enough for the whole panel, so that neither the top bar nor the phone dock lies over it.
      const context = await browser.newContext({viewport: {width, height: 2200}, deviceScaleFactor: scale, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const swap = (field: string, value: unknown) => async (route: any) => {
        if (route.request().method() !== 'GET') return route.continue();
        // Four looks open the screen together. One dropped connection must not fail the finished check.
        const response = await route.fetch().catch(async (error: unknown) => {
          if (!String(error).includes('ECONNRESET')) throw error;
          return route.fetch();
        });
        const body = await response.json();
        return route.fulfill({response, json: {...body, data: {...body.data, [field]: value}}});
      };
      await context.route(/\/api\/v1\/leads(\?|$)/, swap('items', items));
      await context.route(/\/api\/v1\/crm-ui\/lead-links(\?|$)/, swap('links', links));
      const page = await context.newPage();
      await gotoQuiet(page, `${base}/crm/leads`);
      const panel = page.locator('details', {hasText: 'Аналитика лидов'}).first();
      // Closed until the person opens it (e2e/lead-compact.browser.ts checks that).
      await panel.locator('summary').first().click({timeout: 20_000});
      await panel.getByText('По неделям', {exact: false}).waitFor({state: 'visible', timeout: 20_000});
      await panel.evaluate((node: HTMLElement) => node.setAttribute('data-qa-panel', '1'));
      await page.waitForTimeout(800);
      await save(`leads-${label}`, await panel.screenshot({type: 'png'}));

      const {texts, bars} = await page.evaluate(COLLECT) as {texts: any[]; bars: any[]};
      assert.ok(texts.length > 60, `${label}: only ${texts.length} texts found`);
      // Inline and important: the only way above every layer of the theme rules.
      await page.evaluate(`document.querySelectorAll('[data-qa-panel], [data-qa-panel] *').forEach((el) => { for (const name of ['color', '-webkit-text-fill-color']) el.style.setProperty(name, 'transparent', 'important'); el.style.setProperty('text-shadow', 'none', 'important'); el.style.setProperty('transition', 'none', 'important'); })`);
      await page.waitForTimeout(200);
      const {data, info} = await sharp(await panel.screenshot({type: 'png'})).removeAlpha().raw().toBuffer({resolveWithObject: true});
      const pixel = (x: number, y: number): Rgb => {
        const i = (Math.min(info.height - 1, Math.max(0, Math.round(y * scale))) * info.width + Math.min(info.width - 1, Math.max(0, Math.round(x * scale)))) * 3;
        return [data[i], data[i + 1], data[i + 2]];
      };
      // The worst pixel under each text, the glow of a bar beside it included.
      const measured = texts.map((item) => {
        let worst = 99;
        for (let x = item.x; x <= item.x + item.w; x += 1) for (let y = item.y + 1; y < item.y + item.h - 1; y += 1) worst = Math.min(worst, ratio(item.color, pixel(x, y)));
        return {text: item.text, ratio: Math.round(worst * 100) / 100};
      }).sort((a, b) => a.ratio - b.ratio);
      console.log(`@@MEASURE ${label} texts=${measured.length} lowest: ${measured.slice(0, 6).map((item) => `${item.ratio} «${item.text}»`).join(' | ')}`);
      for (const item of measured) if (item.ratio < 4.5) failures.push(`${label}: «${item.text}» is ${item.ratio}:1`);

      const drawn = bars.filter((bar) => bar.w > 1 && bar.h > 1 && bar.x >= 0 && bar.x + bar.w <= info.width / scale);
      for (const bar of drawn) {
        const own = pixel(bar.x + Math.min(bar.w / 2, bar.w - 1), bar.y + bar.h / 2);
        const empty = bar.chart ? pixel(bar.track.x + bar.track.w / 2, bar.track.y + 2) : pixel(bar.track.x + bar.track.w - 6, bar.track.y + bar.track.h / 2);
        bar.against = Math.round(ratio(own, empty) * 100) / 100;
        const under = bars[bars.indexOf(bar) - 1];
        if (bar.chart && under?.chart && under.track.x === bar.track.x && under.h > bar.h + 12) {
          bar.onLeads = Math.round(ratio(own, pixel(bar.x + bar.w / 2, under.y + 4)) * 100) / 100;
          if (bar.onLeads < 2) failures.push(`${label}: a sales bar is only ${bar.onLeads}:1 against the leads under it`);
        }
      }
      console.log(`@@SALES ${label} on leads: ${drawn.filter((bar) => bar.onLeads).map((bar) => bar.onLeads).join(' ')}`);
      console.log(`@@BARS ${label} ${drawn.map((bar) => `${bar.chart ? 'chart' : 'funnel'} ${bar.color || 'plain'} ${bar.against}`).join(' | ')}`);
      const funnel = drawn.filter((bar) => !bar.chart);
      if (funnel.length !== 7) failures.push(`${label}: ${funnel.length} funnel bars`);
      if (new Set(funnel.map((bar) => bar.color)).size !== 7) failures.push(`${label}: the funnel steps do not have seven colours of their own`);
      if (new Set(drawn.filter((bar) => bar.chart).map((bar) => bar.color)).size !== 2) failures.push(`${label}: leads and confirmed sales are not two colours in the chart`);
      if (drawn.some((bar) => bar.shadow === 'none' || bar.clipped)) failures.push(`${label}: a bar has no visible glow`);
      // A list the page refreshes by itself can still be on its way: let it go instead of failing the finished run.
      await context.unrouteAll({behavior: 'ignoreErrors'});
      await context.close();
    }));
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Lead analytics bars:\n${failures.join('\n')}`);
  console.log('Lead analytics bars: all looks passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
