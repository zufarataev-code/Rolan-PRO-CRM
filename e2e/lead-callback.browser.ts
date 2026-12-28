import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26 («Перезвонить»): the lead card with the «Когда перезвонить?» choice open, a lead whose
// automatic messages wait for the agreed call, and the window «Пора перезвонить». Opens the leads screen on a
// computer and a phone in both themes with made-up leads (answers of the read routes only, nothing is written),
// saves the pictures and measures every text against the pixels behind it (no white on white).
const OUT = 'test-results/lead-callback';
const NOW = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const DAY = 86_400_000;

const lead = (id: string, name: string, phone: string, note: string, hoursAgo: number, extra: Record<string, unknown> = {}) => ({
  lead_id: id, name, phone, email: `${id}@example.com`, notes: note, created_at: iso(NOW - hoursAgo * 3_600_000),
  source: 'website', source_tag: 'meta', source_tag_detail: 'FB', contact_tag: null, converted: false, outcome_stage: null,
  first_name: name.split(' ')[0], last_name: name.split(' ')[1] ?? '', site_address: '31200 Agoura Rd, Westlake Village, CA 91361',
  pipeline_status: {status_code: 'NEW_LEAD', name_ru: 'Новая заявка', is_closed: false}, ...extra,
});

const ITEMS = [
  lead('qa-cb-open', 'Anna Lee', '+1 (818) 555-0100', 'Smart film for the conference room, 6 windows.', 30, {contact_tag: 'REACHED'}),
  lead('qa-cb-paused', 'David Moss', '+1 (805) 555-0142', 'Solar film for the living room, west side.', 80, {contact_tag: 'REACHED'}),
];

const PAUSED = {
  follow_up_id: 'qa-fu-1', at: iso(NOW + 7 * DAY), note: 'Сейчас на ремонте, просил набрать после праздников', status_then: 'Новая заявка · дозвонились',
  set_at: iso(NOW - 2 * 3_600_000), set_by: 'Danil', overdue: false,
};

const touches = (callback: typeof PAUSED | null) => ({
  chain: {enabled: true, mode: 'tasks'},
  state: callback
    ? {status: 'paused', reached: 4, total: 15, stop_reason: null, stop_reason_text: null, paused_until: callback.at, wait_reason: 'клиент просил перезвонить, автосообщения ждут', next: null}
    : {status: 'waiting', reached: 4, total: 15, stop_reason: null, stop_reason_text: null, paused_until: null, wait_reason: null, next: {n: 5, channel: 'sms', purpose: '', who: '', due_at: iso(NOW + DAY), send_at: iso(NOW + DAY)}},
  callback: callback ? {follow_up_id: callback.follow_up_id, at: callback.at, note: callback.note, set_at: callback.set_at} : null,
  touches: 5,
  events: [
    ...(callback ? [{at: callback.set_at, direction: 'system', channel: 'note', n: null, label: `Просил перезвонить — «${callback.note}»`, result: null}] : []),
    {at: iso(NOW - 3 * 3_600_000), direction: 'out', channel: 'call', n: null, label: 'Звонок менеджера', result: null},
    {at: iso(NOW - 26 * 3_600_000), direction: 'out', channel: 'sms', n: 4, label: 'SMS после пропущенного звонка', result: null},
    {at: iso(NOW - 28 * 3_600_000), direction: 'out', channel: 'call', n: null, label: 'Звонок менеджера', result: null},
    {at: iso(NOW - 30 * 3_600_000), direction: 'out', channel: 'email', n: 1, label: 'Письмо-автоответ', result: null},
    {at: iso(NOW - 30 * 3_600_000), direction: 'out', channel: 'sms', n: 1, label: 'Приветственное SMS', result: null},
  ],
});

const DUE = [{
  taskId: 'qa-task-1', title: '📞 Перезвонить: Maria Gomez', name: 'Maria Gomez', phone: '+1 (310) 555-0177', dueAt: iso(NOW - 5 * 60_000),
  clientSaid: 'Была в отъезде, просила позвонить в пятницу после обеда', statusThen: 'КП отправлено · R-261218-402', leadId: 'qa-cb-open', orderId: '', clientId: '', overdue: false,
}];

async function save(name: string, data: Buffer) {
  await sharp(data).jpeg({quality: 84}).toFile(`${OUT}/${name}.jpg`);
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

/** Every visible text inside the marked block, with its place and colour. A string: tsx adds helpers to functions. */
const COLLECT = `(() => {
  const panel = document.querySelector('[data-qa-shot]');
  const home = panel.getBoundingClientRect();
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const plain = (value) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); return [...canvas.getImageData(0, 0, 1, 1).data].slice(0, 3); };
  const texts = [];
  const walker = document.createTreeWalker(panel, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const text = node.textContent.replace(/\\s+/g, ' ').trim();
    if (!text || !node.parentElement.checkVisibility()) continue;
    if (node.parentElement.closest('textarea, input, details:not([open]) > :not(summary)')) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    // A text cut off by its box (a long stage name ending in «…») counts only where it is drawn.
    const clips = [];
    for (let el = node.parentElement; el && el !== panel.parentElement; el = el.parentElement) {
      const style = getComputedStyle(el);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') clips.push(el.getBoundingClientRect());
    }
    for (const raw of range.getClientRects()) {
      let left = raw.left, right = raw.right, top = raw.top, bottom = raw.bottom;
      for (const clip of clips) { left = Math.max(left, clip.left); right = Math.min(right, clip.right); top = Math.max(top, clip.top); bottom = Math.min(bottom, clip.bottom); }
      if (right - left < 2 || bottom - top < 4 || left < home.left || right > home.right) continue;
      texts.push({text: text.slice(0, 40), mine: Boolean(node.parentElement.closest('[data-testid^="lead-callback"], [data-testid="lead-touches"], [data-testid="callback-reminder"]')), color: plain(getComputedStyle(node.parentElement).webkitTextFillColor), x: left - home.left, y: top - home.top, w: right - left, h: bottom - top});
    }
  }
  return texts;
})()`;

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
      const scale = phone ? 2 : 1.5;
      // A tall window first, so each card fits whole (no fixed bars over it); the window shot uses a real screen.
      const context = await browser.newContext({viewport: {width, height: 2200}, deviceScaleFactor: scale, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); localStorage.removeItem('rolanpro.crm.callback-snooze.v1');`);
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
      const json = (data: unknown) => async (route: any) => {
        // Only reads are answered here; a save would go to the real server, so the shot never presses Save.
        if (route.request().method() !== 'GET') return route.fulfill({status: 405, json: {errors: [{message: 'screenshot only'}]}});
        return route.fulfill({status: 200, json: {data}});
      };
      await context.route(/\/api\/v1\/leads(\?|$)/, swap('items', ITEMS));
      await context.route(/\/api\/v1\/crm-ui\/lead-links(\?|$)/, swap('links', {}));
      await context.route(/\/api\/v1\/leads\/qa-cb-open\/callback/, json({callback: null}));
      await context.route(/\/api\/v1\/leads\/qa-cb-paused\/callback/, json({callback: PAUSED}));
      await context.route(/\/api\/v1\/leads\/qa-cb-open\/touches/, json(touches(null)));
      await context.route(/\/api\/v1\/leads\/qa-cb-paused\/touches/, json(touches(PAUSED)));
      await context.route(/\/api\/v1\/leads\/qa-cb-[a-z]+\/calls/, json({items: []}));
      let due: typeof DUE = [];
      await context.route(/\/api\/v1\/callbacks\/due/, (route: any) => json({items: due})(route));
      const page = await context.newPage();
      await page.goto(`${base}/crm/leads`, {waitUntil: 'networkidle'});

      const measure = async (name: string, target: any) => {
        await target.scrollIntoViewIfNeeded();
        await target.evaluate((node: HTMLElement) => { document.querySelectorAll('[data-qa-shot]').forEach((el) => el.removeAttribute('data-qa-shot')); node.setAttribute('data-qa-shot', '1'); });
        await page.waitForTimeout(400);
        await save(`${name}-${label}`, await target.screenshot({type: 'png'}));
        const texts = await page.evaluate(COLLECT) as any[];
        assert.ok(texts.length > 3, `${name} ${label}: only ${texts.length} texts`);
        // Inline and important: the only way above every layer of the theme rules (a style sheet loses to them).
        await page.evaluate(`document.querySelectorAll('[data-qa-shot], [data-qa-shot] *').forEach((el) => { el.dataset.qaStyle = el.getAttribute('style') ?? ''; for (const name of ['color', '-webkit-text-fill-color', 'caret-color']) el.style.setProperty(name, 'transparent', 'important'); el.style.setProperty('text-shadow', 'none', 'important'); el.style.setProperty('transition', 'none', 'important'); })`);
        await page.waitForTimeout(200);
        const {data, info} = await sharp(await target.screenshot({type: 'png'})).removeAlpha().raw().toBuffer({resolveWithObject: true});
        await page.evaluate(`document.querySelectorAll('[data-qa-style]').forEach((el) => { const old = el.dataset.qaStyle; if (old) el.setAttribute('style', old); else el.removeAttribute('style'); delete el.dataset.qaStyle; })`);
        const pixel = (x: number, y: number): Rgb => {
          const i = (Math.min(info.height - 1, Math.max(0, Math.round(y * scale))) * info.width + Math.min(info.width - 1, Math.max(0, Math.round(x * scale)))) * 3;
          return [data[i], data[i + 1], data[i + 2]];
        };
        const measured = texts.map((item) => {
          let worst = 99;
          for (let x = item.x + 1; x <= item.x + item.w - 1; x += 1) for (let y = item.y + 2; y < item.y + item.h - 2; y += 1) worst = Math.min(worst, ratio(item.color, pixel(x, y)));
          return {text: item.text, mine: item.mine as boolean, ratio: Math.round(worst * 100) / 100};
        }).sort((a, b) => a.ratio - b.ratio);
        console.log(`@@MEASURE ${name} ${label} texts=${measured.length} lowest: ${measured.slice(0, 5).map((item) => `${item.ratio} «${item.text}»`).join(' | ')}`);
        // The new blocks must pass; the rest of the card is the live CRM as it is (stage buttons, contacts) and is
        // only reported, so a border pixel beside a cut-off stage name does not stop this check.
        for (const item of measured) if (item.ratio < 4.5 && item.mine) failures.push(`${name} ${label}: «${item.text}» is ${item.ratio}:1`);
        const other = measured.filter((item) => item.ratio < 4.5 && !item.mine);
        if (other.length) console.log(`@@OTHER ${name} ${label}: ${other.map((item) => `${item.ratio} «${item.text}»`).join(' | ')}`);
      };

      // The tall window keeps the screen's fixed bars (bottom menu, «+ Лид», the mascot) over the cards: hide them
      // for the card pictures; the window picture below reloads the page on a real screen with them in place.
      await page.evaluate(`document.querySelectorAll('body *').forEach((el) => { const style = getComputedStyle(el); if ((style.position === 'fixed' || style.position === 'sticky') && !el.closest('[data-slot="card"]') && !el.querySelector('[data-slot="card"]')) el.style.setProperty('visibility', 'hidden', 'important'); })`);

      // 1. The choice open on a lead the manager just called.
      const openCard = page.locator('[data-slot="card"]', {hasText: 'Anna Lee'}).first();
      await openCard.getByRole('button', {name: 'Перезвонить'}).click();
      const form = openCard.getByTestId('lead-callback-form');
      await form.waitFor({state: 'visible', timeout: 20_000});
      await form.locator('textarea').fill('Сейчас на ремонте, просил набрать после праздников');
      await openCard.scrollIntoViewIfNeeded();
      await measure('выбор', openCard);

      // 2. A lead whose automatic messages wait for the agreed call.
      const pausedCard = page.locator('[data-slot="card"]', {hasText: 'David Moss'}).first();
      await pausedCard.scrollIntoViewIfNeeded();
      await pausedCard.getByTestId('lead-callback').waitFor({state: 'visible', timeout: 20_000});
      // The touches block loads once it is on screen.
      await pausedCard.getByTestId('lead-touches').getByText('История касаний', {exact: false}).click({timeout: 20_000});
      await measure('пауза', pausedCard);

      // 3. The window «Пора перезвонить», over the screen.
      due = DUE;
      await page.setViewportSize({width, height: phone ? 844 : 900});
      await page.reload({waitUntil: 'networkidle'});
      const reminder = page.getByTestId('callback-reminder');
      await reminder.waitFor({state: 'visible', timeout: 20_000});
      await save(`окно-экран-${label}`, await page.screenshot({type: 'png'}));
      await measure('окно', reminder);
      // A list the page refreshes by itself can still be on its way: let it go instead of failing the finished run.
      await context.unrouteAll({behavior: 'ignoreErrors'});
      await context.close();
    }));
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Call-back screens:\n${failures.join('\n')}`);
  console.log('Call-back screens: all looks passed');
}

main().catch((error) => { console.error(error); process.exit(1); });
