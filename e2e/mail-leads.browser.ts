import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {Prisma, PrismaClient} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {encryptGmailToken} from '../src/features/gmail/crypto';
import {runGmailLeadCycle} from '../src/features/gmail/mail-leads';
import {loadPrimaryGmailMessage} from '../src/features/gmail/service';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: a client's letter in the company mailbox becomes a new lead, and the task «Ответить на письмо»
// opens that very letter. The real round of the CRM runs here over made-up letters: only Gmail's own answers are
// replaced, the database, the screens and the buttons are the real ones. Then the lead, the task and the letter are
// opened on a computer and a phone in both themes, saved as pictures and measured (no white on white).
const OUT = 'test-results/mail-leads';
const NOW = Date.now();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const MAILBOX = 'office@film-company.test';
const RUN = randomUUID().slice(0, 8);
const id = (name: string) => `qa${RUN}${name}`;
const address = (name: string) => `${name}.${RUN}@example.com`;

type Fake = {id: string; threadId: string; from: string; subject: string; text: string; at: number; labels: string[]; extra?: Record<string, string>};
const inbox = ['INBOX', 'CATEGORY_PERSONAL'];
const ANNA = `Anna Lee <${address('anna.lee')}>`;
const letters: Fake[] = [
  // An October conversation: her letter, our answer, and a new letter in December.
  {id: id('a1'), threadId: id('ta'), from: ANNA, subject: 'Window film for our residents', text: 'Hello, do you install solar and privacy film?', at: NOW - 70 * DAY, labels: inbox},
  {id: id('a2'), threadId: id('ta'), from: `Office <${MAILBOX}>`, subject: 'Re: Window film for our residents', text: 'Hello Anna, yes, we do.', at: NOW - 69 * DAY, labels: ['SENT']},
  {id: id('a3'), threadId: id('ta'), from: ANNA, subject: 'Re: Window film for our residents', text: 'Hello, two apartments are free now, so your team can come and measure the windows this week. Which day works for you? My number is (818) 555-0142.\n\nOn Mon, Oct 19, 2026 at 9:12 AM Office <office@film-company.test> wrote:\n> Hello Anna, yes, we do.', at: NOW - 3 * HOUR, labels: inbox},
  {id: id('b1'), threadId: id('tb'), from: 'Tool Store <hello@store.test>', subject: 'Holiday sale on window tools', text: 'Everything is 30% off.', at: NOW - 4 * HOUR, labels: inbox, extra: {'List-Unsubscribe': '<mailto:stop@store.test>'}},
  // Already answered from Gmail: nothing to do.
  {id: id('c1'), threadId: id('tc'), from: `David Moss <${address('david.moss')}>`, subject: 'Quote for a storefront', text: 'Could you send a quote for our storefront windows?', at: NOW - 6 * HOUR, labels: inbox},
  {id: id('c2'), threadId: id('tc'), from: `Office <${MAILBOX}>`, subject: 'Re: Quote for a storefront', text: 'Sure, here it is.', at: NOW - 5 * HOUR, labels: ['SENT']},
  // A supplier from «Склад» writes by hand: not a client.
  {id: id('e1'), threadId: id('te'), from: `Film Factory <${address('film.factory')}>`, subject: 'Your rolls', text: 'The rolls leave on Friday.', at: NOW - 7 * HOUR, labels: inbox},
  // A client the CRM already has.
  {id: id('d1'), threadId: id('td'), from: `Maria Gomez <${address('maria.gomez')}>`, subject: 'One more window', text: 'Can you add one more window in the kitchen?', at: NOW - 2 * HOUR, labels: inbox},
];

const resource = (letter: Fake) => ({
  id: letter.id, threadId: letter.threadId, labelIds: letter.labels, snippet: letter.text.slice(0, 120), internalDate: String(letter.at),
  payload: {
    mimeType: 'text/plain',
    headers: Object.entries({From: letter.from, To: MAILBOX, Subject: letter.subject, ...letter.extra}).map(([name, value]) => ({name, value})),
    body: {data: Buffer.from(letter.text).toString('base64url')},
  },
});

/** Gmail's answers from the list above; every other address goes to the real network (the test server). */
function replaceGmail() {
  const real = globalThis.fetch;
  globalThis.fetch = async (input: any, init?: any) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    if (url.hostname !== 'gmail.googleapis.com') return real(input, init);
    const path = url.pathname.replace('/gmail/v1/users/me', '');
    assert.equal((init?.method || 'GET').toUpperCase(), 'GET', `the round only reads Gmail, but called ${path}`);
    if (path === '/messages') {
      assert.equal(url.searchParams.get('q'), 'in:inbox -from:me newer_than:7d');
      return Response.json({messages: letters.filter((item) => item.labels.includes('INBOX') && item.at > NOW - 7 * DAY).map((item) => ({id: item.id, threadId: item.threadId}))});
    }
    const [, kind, key] = path.split('/');
    if (kind === 'threads') return Response.json({id: key, messages: letters.filter((item) => item.threadId === key).map(resource)});
    const letter = kind === 'messages' ? letters.find((item) => item.id === key) : undefined;
    return letter ? Response.json(resource(letter)) : new Response('{}', {status: 404});
  };
  return () => { globalThis.fetch = real; };
}

/** One round with the mail switched to Mailflare: its answers are made up, a call to Google fails the check. */
async function mailflareRound(check: () => Promise<void>) {
  const settings: Record<string, string> = {
    CRM_MAIL_PROVIDER: 'mailflare', CRM_MAILFLARE_URL: 'https://mailflare.film-company.test', CRM_MAILFLARE_API_KEY: 'made-up', CRM_MAILFLARE_MAILBOX_ID: 'box-shared',
    CRM_MAILFLARE_FROM: MAILBOX, CRM_MAILFLARE_WEBHOOK_SECRET: 'made-up-secret-made-up-secret-1234',
    CRM_MAILFLARE_MAILBOXES: JSON.stringify([{id: 'box-own', address: 'manager@film-company.test', user_id: 'made-up-user'}]),
  };
  const row = (name: string, from: string, subject: string, textBody: string) => ({id: id(name), direction: 'inbound', fromAddr: from, toAddr: MAILBOX, subject, textBody, threadId: id(`t${name}`), read: false, status: 'received', createdAt: NOW - HOUR});
  const boxes: Record<string, unknown[]> = {
    'box-shared': [
      row('f1', `Nora Hill <${address('nora.hill')}>`, 'Privacy film', 'Hello, could you measure two bathroom windows?'),
      row('f2', 'Glass Weekly <hello@glass-weekly.test>', 'Window film news', 'Ten new films this month.\n\nUnsubscribe'),
    ],
    'box-own': [row('f3', `Own Client <${address('own.client')}>`, 'Friday', 'Can you come on Friday to measure the windows?')],
  };
  const before = Object.fromEntries(Object.keys(settings).map((key) => [key, process.env[key]]));
  const fetchBefore = globalThis.fetch;
  Object.assign(process.env, settings);
  globalThis.fetch = async (input: any, init?: any) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    assert.notEqual(url.hostname, 'gmail.googleapis.com', 'with Mailflare on, Google is not asked');
    if (url.hostname !== 'mailflare.film-company.test') return fetchBefore(input, init);
    assert.equal((init?.method || 'GET').toUpperCase(), 'GET', 'the round only reads the mail');
    return Response.json({messages: boxes[url.searchParams.get('mailboxId') || ''] || []});
  };
  try {
    await check();
  } finally {
    globalThis.fetch = fetchBefore;
    for (const [key, value] of Object.entries(before)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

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
      texts.push({text: text.slice(0, 40), mine: Boolean(node.parentElement.closest('[data-testid="lead-mail"], [data-testid="lead-not-client"], [data-testid="task-mail"]')), color: plain(getComputedStyle(node.parentElement).webkitTextFillColor), x: left - home.left, y: top - home.top, w: right - left, h: bottom - top});
    }
  }
  return texts;
})()`;

const HIDE_BARS = `document.querySelectorAll('body *').forEach((el) => { const style = getComputedStyle(el); if ((style.position === 'fixed' || style.position === 'sticky') && !el.closest('[data-slot="card"], article') && !el.querySelector('[data-slot="card"], article')) el.style.setProperty('visibility', 'hidden', 'important'); })`;

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  assert.equal(await prisma.gmailConnection.count(), 0, 'the test database must have no mailbox of its own');
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  process.env.GMAIL_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  const failures: string[] = [];
  const restoreFetch = replaceGmail();
  let browser: any;
  const tasksOf = async () => {
    const workspace = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
    return (((workspace.payload as any).tasks || []) as any[]).filter((task) => task.source === 'mail_reply_task');
  };
  const outcomes = async () => Object.fromEntries((await prisma.gmailMessage.findMany({where: {gmail_message_id: {startsWith: `qa${RUN}`}}})).map((item) => [item.gmail_message_id.slice(`qa${RUN}`.length), item.lead_outcome]));
  const leadsOf = (name: string) => prisma.lead.findMany({where: {email: address(name)}, include: {pipeline_status: true}});
  try {
    const payload = structuredClone(original.payload) as any;
    payload.clients = [...(payload.clients || []), {id: `c_${RUN}`, name: 'Maria Gomez', email: address('maria.gomez'), phone: '(310) 555-0177', createdAt: new Date(NOW - 30 * DAY).toISOString()}];
    payload.vendors = [...(payload.vendors || []), {id: `v_${RUN}`, name: 'Film Factory', email: address('film.factory'), active: true}];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
    const token = encryptGmailToken('made-up-token');
    await prisma.gmailConnection.create({data: {email_address: MAILBOX, access_token_encrypted: token, refresh_token_encrypted: token, token_expires_at: new Date(NOW + 3 * HOUR), connected_by: owner.user_id}});

    // 1. The first round: one lead, two tasks, the newsletter, the supplier and the answered letter stay out.
    const first = await runGmailLeadCycle();
    assert.deepEqual(first, {looked: 5, leads: 1, tasks: 2});
    assert.deepEqual(await outcomes(), {a3: 'lead', b1: 'bulk', c1: 'answered', d1: 'client_task', e1: 'supplier'});
    const [lead] = await leadsOf('anna.lee');
    assert.equal(lead.name, 'Anna Lee');
    assert.equal(lead.phone, '(818) 555-0142');
    assert.equal(lead.pipeline_status.status_code, 'NEW_LEAD');
    assert.equal(lead.external_submission_id, id('a3'), 'the new letter of an old conversation, not the October one');
    assert.match(lead.notes || '', /two apartments are free now/);
    assert.doesNotMatch(lead.notes || '', /yes, we do/, 'the quoted old answer is cut off');
    let tasks = await tasksOf();
    assert.equal(tasks.length, 2);
    const task = tasks.find((item) => item.leadId === lead.lead_id);
    assert.equal(task.mailMessageId, id('a3'));
    assert.equal(tasks.find((item) => item.clientId === `c_${RUN}`).mailMessageId, id('d1'));
    assert.equal((await leadsOf('david.moss')).length + (await leadsOf('maria.gomez')).length, 0);

    // 2. The same letters again: nothing is added.
    assert.deepEqual(await runGmailLeadCycle(), {looked: 0, leads: 0, tasks: 0});
    assert.equal((await tasksOf()).length, 2);

    // 3. A newer letter of the same person: the open task moves to it, no second lead.
    letters.push({id: id('a4'), threadId: id('ta2'), from: ANNA, subject: 'Available units', text: 'One more apartment is ready: three units in total, 14 windows. Could you come on Wednesday morning?', at: NOW - HOUR, labels: inbox});
    assert.deepEqual(await runGmailLeadCycle(), {looked: 1, leads: 0, tasks: 1});
    assert.equal((await leadsOf('anna.lee')).length, 1);
    tasks = await tasksOf();
    assert.equal(tasks.length, 2);
    assert.equal(tasks.find((item) => item.leadId === lead.lead_id).mailMessageId, id('a4'));
    console.log('Mail to leads: the rounds passed');

    // The screens.
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const open = async (theme: string, width: number, height: number) => {
      const phone = width < 500;
      const context = await browser.newContext({viewport: {width, height}, deviceScaleFactor: phone ? 2 : 1.5, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The server has no key to the made-up mailbox: the labels are empty, and «прочитано» is answered here.
      await context.route(/\/integrations\/gmail\/labels/, (route: any) => route.fulfill({status: 200, json: {data: {labels: []}}}));
      return context;
    };
    const looks: [string, number][] = [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]];
    await Promise.all(looks.map(async ([theme, width]) => {
      const phone = width < 500;
      const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const scale = phone ? 2 : 1.5;
      const context = await open(theme, width, 2200);
      const page = await context.newPage();
      const measure = async (name: string, target: any) => {
        await target.scrollIntoViewIfNeeded();
        await target.evaluate((node: HTMLElement) => { document.querySelectorAll('[data-qa-shot]').forEach((el) => el.removeAttribute('data-qa-shot')); node.setAttribute('data-qa-shot', '1'); });
        await page.waitForTimeout(400);
        await save(`${name}-${label}`, await target.screenshot({type: 'png'}));
        const texts = await page.evaluate(COLLECT) as any[];
        assert.ok(texts.length > 2, `${name} ${label}: only ${texts.length} texts`);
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
      // Fixed bars would lie over the tall cards.
      const hideBars = () => page.evaluate(HIDE_BARS);
      const tapSize = async (name: string, target: any) => {
        const box = await target.boundingBox();
        if (phone && (!box || box.height < 43.5)) failures.push(`${name} ${label}: ${Math.round(box?.height ?? 0)}px high, needs 44`);
      };

      await page.goto(`${base}/crm/leads#show=${lead.lead_id}`, {waitUntil: 'networkidle'});
      await hideBars();
      const card = page.locator('[data-slot="card"]', {hasText: address('anna.lee')}).first();
      await card.getByTestId('lead-mail').waitFor({state: 'visible', timeout: 20_000});
      assert.equal(await card.getByTestId('lead-mail').getAttribute('href'), `/crm/mail?message=${id('a3')}`);
      await tapSize('«Открыть письмо»', card.getByTestId('lead-mail'));
      await tapSize('«Не клиент»', card.getByTestId('lead-not-client'));
      await measure('лид', card);

      await page.goto(`${base}/crm/tasks`, {waitUntil: 'networkidle'});
      await hideBars();
      const row = page.locator('article', {hasText: 'Ответить на письмо: Anna Lee'}).first();
      await row.getByTestId('task-mail').waitFor({state: 'visible', timeout: 20_000});
      await tapSize('«Открыть письмо» в задаче', row.getByTestId('task-mail'));
      await measure('задача', row);

      // The press on the task opens that very letter.
      await page.setViewportSize({width, height: phone ? 844 : 900});
      await page.goto(`${base}/crm/tasks`, {waitUntil: 'networkidle'});
      // The task itself in the middle of the screen, not under the bars.
      await page.locator('article', {hasText: 'Ответить на письмо: Anna Lee'}).first().evaluate((node: HTMLElement) => node.scrollIntoView({block: 'center'}));
      await page.waitForTimeout(300);
      await save(`задачи-экран-${label}`, await page.screenshot({type: 'png'}));
      await page.locator('article', {hasText: 'Ответить на письмо: Anna Lee'}).first().getByTestId('task-mail').click();
      await page.waitForURL(/\/crm\/mail\?message=/, {timeout: 20_000});
      const body = page.locator('article', {hasText: 'Could you come on Wednesday morning?'}).first();
      await body.waitFor({state: 'visible', timeout: 20_000});
      await page.waitForTimeout(500);
      await save(`письмо-${label}`, await page.screenshot({type: 'png'}));
      // The open folder was white on near-white in the light theme: dark letters in light, light letters in dark.
      const ink = await page.locator('button[aria-label="Входящие"][aria-pressed="true"]').evaluate((node: HTMLElement) => getComputedStyle(node).color) as string;
      const level = (ink.match(/[\d.]+/g) ?? []).slice(0, 3).reduce((sum, part) => sum + Number(part), 0) / 3;
      if (label.endsWith('light') ? level > 110 : level < 170) failures.push(`«Входящие» ${label}: ${ink} is lost on its row`);
      await context.unrouteAll({behavior: 'ignoreErrors'});
      await context.close();
    }));

    // 4. A letter that is not in the CRM any more says so instead of an empty screen.
    const context = await open('light', 1440, 900);
    const page = await context.newPage();
    await page.goto(`${base}/crm/mail?message=${id('zz')}`, {waitUntil: 'networkidle'});
    await page.getByText('Письмо не найдено', {exact: false}).waitFor({state: 'visible', timeout: 20_000});

    // 5. «Не клиент»: the lead leaves, its task closes, and the sender's next letter adds nothing.
    await page.goto(`${base}/crm/leads#show=${lead.lead_id}`, {waitUntil: 'networkidle'});
    await page.locator('[data-slot="card"]', {hasText: address('anna.lee')}).first().getByTestId('lead-not-client').click();
    const until = Date.now() + 20_000;
    while (Date.now() < until && (await tasksOf()).find((item) => item.leadId === lead.lead_id)?.status !== 'done') await page.waitForTimeout(300);
    assert.equal((await tasksOf()).find((item) => item.leadId === lead.lead_id)?.status, 'done', 'the task closes with the lead');
    assert.equal((await leadsOf('anna.lee'))[0].pipeline_status.status_code, 'SPAM');
    letters.push({id: id('a5'), threadId: id('ta3'), from: ANNA, subject: 'Hello again', text: 'Are you there?', at: NOW - 60_000, labels: inbox});
    assert.deepEqual(await runGmailLeadCycle(), {looked: 1, leads: 0, tasks: 0});
    assert.equal((await outcomes()).a5, 'not_a_client');
    assert.equal((await leadsOf('anna.lee')).length, 1);
    await context.close();

    // After the move of the work mail to Mailflare: letters come from there, Google is not asked, and only the
    // shared mailbox makes leads. A manager's own mailbox stays theirs.
    await mailflareRound(async () => {
      assert.deepEqual(await runGmailLeadCycle(), {looked: 2, leads: 1, tasks: 1});
      const [fromShared] = await leadsOf('nora.hill');
      assert.equal(fromShared.external_submission_id, `mf_${id('f1')}`);
      assert.equal((await tasksOf()).find((item) => item.leadId === fromShared.lead_id).mailMessageId, `mf_${id('f1')}`);
      assert.equal((await leadsOf('own.client')).length, 0, 'a letter in a manager\'s own mailbox is not a lead for the team');
      const mailing = await prisma.gmailMessage.findUniqueOrThrow({where: {gmail_message_id: `mf_${id('f2')}`}});
      assert.equal(mailing.lead_outcome, 'bulk');
      assert.equal((await loadPrimaryGmailMessage(`mf_${id('f1')}`))?.gmail_message_id, `mf_${id('f1')}`);
      assert.equal(await loadPrimaryGmailMessage(`mf_${id('none')}`), null);
    });
    console.log('Mail to leads: the Mailflare round passed');
  } finally {
    restoreFetch();
    await browser?.close();
    const made = (await prisma.lead.findMany({where: {external_source: 'gmail', OR: [{external_submission_id: {startsWith: `qa${RUN}`}}, {external_submission_id: {startsWith: `mf_qa${RUN}`}}]}, select: {lead_id: true}})).map((item) => item.lead_id);
    await prisma.notification.deleteMany({where: {entity_id: {in: made}}});
    await prisma.lead.deleteMany({where: {lead_id: {in: made}}});
    await prisma.gmailMessage.deleteMany({where: {OR: [{gmail_message_id: {startsWith: `qa${RUN}`}}, {gmail_message_id: {startsWith: `mf_qa${RUN}`}}]}});
    await prisma.gmailConnection.deleteMany({where: {email_address: MAILBOX}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as Prisma.InputJsonValue, revision: {increment: 1}}});
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Mail to leads:\n${failures.join('\n')}`);
  console.log('Mail to leads: all looks passed');
}

main().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
