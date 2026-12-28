import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26, about «Новые лиды»: the analytics filled the whole screen and no lead was visible. On a computer
// the list must start in the upper half without scrolling. Opens the screen the size of his Mac window and of a phone,
// in both themes, with one made-up week of leads (answers of the two list routes only, nothing is written).
const OUT = 'test-results/lead-compact';
/** Saturday of the made-up week 21–27 December 2026, noon in Los Angeles. */
const NOW = new Date('2026-12-26T20:00:00Z');

/** What stands in the list: how many leads per day, source, call mark and stage, close to a real week. */
const spread = (counts: [string | null, number][]) => counts.flatMap(([value, count]) => Array<string | null>(count).fill(value));
const DAYS = spread([['21', 8], ['22', 8], ['23', 8], ['24', 4]]);
const SOURCES = spread([['meta:FB', 9], ['meta:IG', 7], ['google_ads', 8], ['website', 1], ['call', 3]]);
const MARKS = spread([['REACHED', 10], ['NOT_REACHED', 10], ['WRONG_PHONE', 1], [null, 7]]);
const STAGES = spread([['NEW_LEAD', 6], ['CONTACTING', 9], ['CONTACTED', 2], ['QUALIFIED', 3], ['PROJECT_CREATED', 2], ['PROPOSAL_SENT', 3], ['CLOSED_LOST', 3]]);
const PROJECTS: [string, object][] = [['consult', {}], ['consult', {}], ['proposal', {}], ['install', {ordered: true, sum: 6057, paid: 3000}], ['install', {ordered: true, sum: 2400}]];

function fixtures() {
  const items: any[] = [];
  const links: Record<string, any> = {};
  DAYS.forEach((day, index) => {
    // Steps of 5, 9 and 11 meet every one of the 28 leads once: the sources, marks and stages mix.
    const [source, detail] = String(SOURCES[(index * 5) % 28]).split(':');
    const stage = STAGES[(index * 9) % 28]!;
    items.push({
      lead_id: `qa-compact-${index}`, name: `Test client ${index + 1}`, phone: `+1 (555) 010-01${String(index).padStart(2, '0')}`, email: `client${index + 1}@example.com`,
      notes: 'Solar film for the living room windows', created_at: `2026-12-${day}T${17 + (index % 6)}:15:00Z`, source: 'website', source_tag: source, source_tag_detail: detail ?? null,
      contact_tag: MARKS[(index * 11) % 28], converted: false, outcome_stage: index === 0 ? 'CLOSED_WON' : null,
      pipeline_status: {status_code: stage, name_ru: stage, is_closed: stage === 'CLOSED_LOST'},
    });
  });
  PROJECTS.forEach(([stage, extra], index) => { links[`qa-compact-${index * 5}`] = {projectId: `qa-${index}`, number: `R-TEST-${index + 1}`, archived: false, stage, ordered: false, sum: 0, paid: 0, ...extra}; });
  return {items, links};
}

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
    // 993 px is what the browser bar leaves of a 1920 × 1080 screen.
    const looks: [string, number, number][] = [['light', 1920, 993], ['emerald', 1920, 993], ['light', 1280, 800], ['light', 390, 844], ['emerald', 390, 844]];
    await Promise.all(looks.map(async ([theme, width, height]) => {
      const phone = width < 500;
      const label = `${phone ? 'phone' : width === 1920 ? 'desktop' : 'laptop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const check = (ok: boolean, problem: string) => { if (!ok) failures.push(`${label}: ${problem}`); };
      const context = await browser.newContext({viewport: {width, height}, deviceScaleFactor: phone ? 2 : 1, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      // Only what the person chose earlier: the theme and the week.
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); localStorage.setItem('rp-crm-period:leads', 'week:0');`);
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const swap = (field: string, value: unknown) => async (route: any) => {
        if (route.request().method() !== 'GET') return route.continue();
        // Five looks open the screen together. One dropped connection must not fail the finished check.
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
      await page.clock.setFixedTime(NOW);
      const panel = page.locator('details', {hasText: 'Аналитика лидов'}).first();
      const isOpen = () => panel.evaluate((node: HTMLDetailsElement) => node.open);
      const lead = page.getByText(/^Test client \d+$/).first();
      const load = async () => {
        await page.goto(`${base}/crm/leads`, {waitUntil: 'networkidle'});
        await lead.waitFor({state: 'attached', timeout: 20_000});
        await page.waitForTimeout(600);
      };
      const save = async (state: string) => {
        const name = `compact-${label}-${state}`;
        await page.screenshot({path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 80});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const text = (await readFile(`${OUT}/${name}.jpg`)).toString('base64');
        for (let index = 0; index * 8000 < text.length; index += 1) console.log(`@@B64 ${name} ${index} ${text.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const listTop = async () => Math.round((await lead.boundingBox())!.y);

      await load();
      await save('first');
      const top = await listTop();
      console.log(`@@LIST ${label} the first lead's name stands at ${top} of ${height} px, analytics ${await isOpen() ? 'open' : 'closed'}`);
      check(!(await isOpen()), 'the analytics must be closed until the person opens it');
      if (!phone) check(top < height / 2, `the first lead stands at ${top} px, below the upper half (${height / 2})`);
      if (!(await isOpen())) {
        const strip = (await panel.innerText()).replace(/\s+/g, ' ');
        for (const word of ['28', 'Заказы по этапу', 'Подтв. продажи', 'Сумма заказов', 'Оплачено']) check(strip.includes(word), `the closed strip lacks «${word}»`);
        await panel.locator('summary').first().click();
      }
      await panel.getByText('По дням', {exact: false}).waitFor({state: 'visible', timeout: 10_000});
      await page.waitForTimeout(300);
      await save('open');
      console.log(`@@LIST ${label} with the analytics open: ${await listTop()} px`);
      const funnel = (await page.getByRole('list', {name: 'Воронка лидов'}).boundingBox())!;
      const chart = (await page.getByRole('list', {name: 'Лиды по дням'}).boundingBox())!;
      if (!phone) check(chart.x >= funnel.x + funnel.width && chart.y < funnel.y + funnel.height, 'the funnel and the chart by day must stand side by side');
      check(await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), 'the page scrolls sideways');
      // The choice is remembered, both ways.
      await load();
      check(await isOpen(), 'an opened analytics must stay open after a reload');
      if (await isOpen()) await panel.locator('summary').first().click();
      await load();
      check(!(await isOpen()), 'a closed analytics must stay closed after a reload');
      // A list the page refreshes by itself can still be on its way: let it go instead of failing the finished run.
      await context.unrouteAll({behavior: 'ignoreErrors'});
      await context.close();
    }));
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  await writeFile(`${OUT}/result.txt`, failures.join('\n') || 'passed');
  if (failures.length) throw new Error(`Compact leads screen:\n${failures.join('\n')}`);
  console.log('Compact leads screen: all looks passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
