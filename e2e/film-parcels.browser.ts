import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomBytes, randomUUID} from 'node:crypto';
import {runFilmParcelCycle} from '../src/features/film-parcels/service';
import {encryptGmailToken} from '../src/features/gmail/crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: the CRM takes the tracking numbers from the mail, ties a parcel to its project, follows the day and
// shows it to the manager, who must not see where the film comes from. The real round runs here over made-up letters
// (only Gmail's answers are replaced), then the owner's and the manager's screens are opened and saved as pictures.
const OUT = 'test-results/film-parcels';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const DAY = 86_400_000;
const NOW = Date.now();
const [ONE, TWO, THREE] = ['1Z999AA10123456784', '1Z12345E1512345676', '1Z999AA10123456793'];
const SECRET = /FILM FACTORY|FAR FILM|1Z999AA|1Z12345E|35-000021/i;
const la = (shift: number) => new Date(NOW + shift * DAY).toLocaleDateString('en-US', {timeZone: 'America/Los_Angeles', month: '2-digit', day: '2-digit', year: 'numeric'});

type Fake = {id: string; from: string; subject: string; text: string; at: number};
const abroad = (line: string, when: string, tracking: string) => `${line} From FAR FILM CO., LTD Get notifications for UPS packages coming to you. ${when} Track Your Package › UPS Worldwide Express Saver® ${tracking}`;
const letters: Fake[] = [
  // An American supplier: our project number stands in the UPS reference.
  {id: 'fp-1', from: 'UPS <pkginfo@ups.com>', subject: `UPS Ship Notification, Tracking Number ${ONE}`, at: NOW - 2 * DAY, text: `You have a package coming.\n\nScheduled Delivery Date: Tuesday, ${la(3)}\n\nShipment Details\n\nFrom: FILM FACTORY INC\n\nTracking Number: ${ONE}\n\nReference Number: R-QA-NONE\nReference Number: R-261201-901\n\n(C) 2026 United Parcel Service of America, Inc.`},
  // A factory abroad: its own letter names the project, UPS then moves the day past the installation.
  {id: 'fp-2', from: 'Lin <lin@far-film.test>', subject: 'Shipped', at: NOW - 3 * DAY, text: `Hello, the film for project 902 is on the way. Tracking number ${TWO}`},
  {id: 'fp-3', from: 'UPS <pkginfo@ups.com>', subject: 'Your Package Has Shipped', at: NOW - 2.5 * DAY, text: abroad('Your package is on the way!', `Estimated Delivery Tuesday ${la(3)} by 9:00 PM`, TWO)},
  {id: 'fp-4', from: 'UPS <pkginfo@ups.com>', subject: 'UPS Update: Package Delivery Date Rescheduled', at: NOW - DAY / 2, text: abroad('Your delivery has been rescheduled.', `Rescheduled Delivery Thursday ${la(6)} by 9:00 PM`, TWO)},
  // Nobody says what this one is for: the owner is asked.
  {id: 'fp-5', from: 'UPS <pkginfo@ups.com>', subject: 'Your Package Has Shipped', at: NOW - DAY, text: abroad('Your package is on the way!', `Estimated Delivery Friday ${la(4)} by 9:00 PM`, THREE)},
  {id: 'fp-6', from: 'UPS <pkginfo@ups.com>', subject: 'UPS Identity Verification', at: NOW - DAY, text: 'Nothing about a parcel here.'},
];
const resource = (letter: Fake) => ({id: letter.id, threadId: letter.id, labelIds: ['INBOX'], snippet: '', internalDate: String(letter.at), payload: {mimeType: 'text/plain',
  headers: [{name: 'From', value: letter.from}, {name: 'To', value: 'office@film-company.test'}, {name: 'Subject', value: letter.subject}], body: {data: Buffer.from(letter.text).toString('base64url')}}});

function replaceGmail() {
  const real = globalThis.fetch;
  globalThis.fetch = async (input: any, init?: any) => {
    const url = new URL(typeof input === 'string' ? input : input.url ?? String(input));
    if (url.hostname !== 'gmail.googleapis.com') return real(input, init);
    assert.equal((init?.method || 'GET').toUpperCase(), 'GET', 'the round only reads Gmail');
    const path = url.pathname.replace('/gmail/v1/users/me', '');
    if (path === '/messages') { const ups = url.searchParams.get('q')!.startsWith('from:('); return Response.json({messages: letters.filter((item) => /@ups\.com/.test(item.from) === ups).map(({id}) => ({id}))}); }
    const letter = letters.find((item) => `/messages/${item.id}` === path);
    return letter ? Response.json(resource(letter)) : new Response('{}', {status: 404});
  };
  return () => { globalThis.fetch = real; };
}

const readable = ({selector, phone}: {selector: string; phone: boolean}) => {
  const parse = (value: string) => { const m = value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0]; return [m[0], m[1], m[2], m[3] ?? 1]; };
  const lum = (c: number[]) => c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const out: string[] = [];
  for (const el of Array.from(document.querySelectorAll(`${selector}, ${selector} *`)) as HTMLElement[]) {
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height || el.tagName === 'OPTION') continue;
    const text = Array.from(el.childNodes).filter((node) => node.nodeType === 3).map((node) => node.textContent?.trim()).join(' ').trim();
    if (phone && el.matches('button, select, input') && box.height < 43.5) out.push(`«${el.textContent?.trim().slice(0, 30)}» is ${Math.round(box.height)} px high`);
    if (text && (box.left < -1 || box.right > innerWidth + 1)) out.push(`«${text.slice(0, 30)}» leaves the screen`);
    if (!text) continue;
    const layers: number[][] = [];
    let picture = false;
    for (let node: HTMLElement | null = el; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.backgroundImage !== 'none' && node.tagName !== 'SELECT') { picture = true; break; }
      const colour = parse(style.backgroundColor);
      if (colour[3] > 0) layers.push(colour);
      if (colour[3] === 1) break;
    }
    if (picture || !layers.length || layers[layers.length - 1][3] !== 1) continue;
    const back = layers.reverse().reduce((base, top) => base.map((v, i) => i < 3 ? top[i] * top[3] + v * (1 - top[3]) : 1));
    const style = getComputedStyle(el);
    const a = lum(parse(style.webkitTextFillColor || style.color)), b = lum(back);
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5 && !(el as HTMLButtonElement).disabled) out.push(`«${text.slice(0, 30)}» has contrast ${ratio.toFixed(1)}`);
  }
  return out;
};

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const cards = ((original.payload as any).users || []) as any[];
  const person = async (code: string) => {
    const user = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: code as any}}}}, orderBy: {email: 'asc'}});
    return {user, card: cards.find((card) => card.role === code.toLowerCase())};
  };
  const people = {owner: await person(ROLE_CODES.OWNER), manager: await person(ROLE_CODES.MANAGER)};
  assert.ok(people.owner.card && people.manager.card, 'the test workspace has no owner or manager card');
  assert.equal(await prisma.gmailConnection.count(), 0, 'the test database must have no mailbox of its own');
  process.env.GMAIL_TOKEN_ENCRYPTION_KEY = randomBytes(32).toString('base64');
  const failures: string[] = [];
  const password = randomUUID();
  const restoreFetch = replaceGmail();
  let browser: any;
  const payloadNow = async () => (await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}})).payload as any;
  try {
    for (const {user, card} of Object.values(people)) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    const payload = structuredClone(original.payload) as any;
    const day = (n: number) => new Date(NOW + n * DAY).toISOString();
    const client = (id: string, name: string, n: number) => ({id, name, phone: `(310) 555-01${n}`, email: `${id}@example.com`, address: `${n} Test Street, Los Angeles, CA 90017`, createdAt: day(-20)});
    const order = (id: string, number: string, clientId: string, install: number) => ({id, number, clientId, address: '10 Test Street, Los Angeles, CA 90017', status: 'installation_scheduled', createdAt: day(-10), managerId: people.manager.card.id, serviceType: 'solar_film', serviceTypes: ['solar_film'],
      installerIds: [], installationAt: `${new Date(NOW + install * DAY).toLocaleDateString('en-CA', {timeZone: 'America/Los_Angeles'})}T10:00:00`, extraServices: [], extraExpenses: [], timeline: [], paid: 0, measurements: {rooms: []}});
    payload.clients = [...(payload.clients || []), client('fp-c1', 'Anna Example', 41), client('fp-c2', 'Boris Example', 42), client('fp-c3', 'Clara Example', 43)];
    payload.orders = [...(payload.orders || []), order('fp-o1', 'R-261201-901', 'fp-c1', 8), order('fp-o2', 'R-261201-902', 'fp-c2', 5), order('fp-o3', 'R-261201-903', 'fp-c3', 9)];
    // The demo manager's card is switched off in the test data; a late film goes to a manager who works.
    payload.users = payload.users.map((card: any) => card.id === people.manager.card.id ? {...card, active: true} : card);
    payload.vendors = [...(payload.vendors || []), {id: 'fp-v1', name: 'QA supplier', email: 'sales@far-film.test', active: true}];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});
    const token = encryptGmailToken('made-up-token');
    await prisma.gmailConnection.create({data: {email_address: 'office@film-company.test', access_token_encrypted: token, refresh_token_encrypted: token, token_expires_at: new Date(NOW + DAY), connected_by: people.owner.user.user_id}});

    // 1. The round: two parcels find their projects, the third is the owner's question.
    assert.deepEqual(await runFilmParcelCycle(), {letters: 6, asked: 0});
    const parcels = Object.fromEntries((await prisma.filmParcel.findMany()).map((item) => [item.tracking, item]));
    assert.deepEqual([parcels[ONE].place, parcels[ONE].legacy_order_ids], ['project', ['fp-o1']]);
    assert.deepEqual([parcels[TWO].place, parcels[TWO].legacy_order_ids, parcels[TWO].status], ['project', ['fp-o2'], 'delayed']);
    assert.ok(parcels[TWO].moved_from && parcels[TWO].moved_from < parcels[TWO].eta!);
    assert.equal(parcels[THREE].place, 'unsorted');
    let crm = await payloadNow();
    const added = (list: any[]) => list.filter((item) => item.kind === 'film_parcel');
    assert.equal(crm.orders.find((item: any) => item.id === 'fp-o1').filmDelivery.status, 'transit');
    const tasks = crm.tasks.filter((item: any) => item.source === 'film_late');
    assert.deepEqual(tasks.map((item: any) => [item.orderId, item.responsibleId, item.status]), [['fp-o2', people.manager.card.id, 'open']]);
    const asked = added(crm.notifications).filter((item) => !item.orderId);
    assert.ok(asked.length && asked.every((item) => crm.users.find((user: any) => user.id === item.userId).role === 'owner'), 'only the owner is asked');
    assert.doesNotMatch(JSON.stringify([crm.orders.filter((item: any) => /^fp-/.test(item.id)), tasks, added(crm.notifications)]), SECRET, 'the shared CRM data says where the film is from');
    assert.equal(await prisma.clientMessageQueue.count({where: {kind: 'film_late'}}), 0, 'the client letter is off until the owner turns it on');

    // 2. Nothing new: nothing changes. Then the owner's switch: one letter waits for the client, and only one.
    assert.deepEqual(await runFilmParcelCycle(), {letters: 0, asked: 0});
    assert.equal((await payloadNow()).tasks.filter((item: any) => item.source === 'film_late').length, 1);
    await prisma.filmParcel.update({where: {tracking: TWO}, data: {moved_at: new Date(NOW - DAY)}});
    crm = await payloadNow();
    crm.settings.filmDelivery = {clientLetter: true};
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: crm, revision: {increment: 1}}});
    await runFilmParcelCycle();
    const queued = await prisma.clientMessageQueue.findMany({where: {kind: 'film_late'}});
    await prisma.clientMessageQueue.deleteMany({where: {kind: 'film_late'}});
    assert.deepEqual(queued.map((item) => [item.channel, item.to_address, item.legacy_order_id]), [['email', 'fp-c2@example.com', 'fp-o2']]);
    assert.match(queued[0].body, /Hi Boris,[\s\S]*running late/);
    await runFilmParcelCycle();
    assert.equal(await prisma.clientMessageQueue.count({where: {kind: 'film_late'}}), 0, 'a second letter for the same installation day');
    crm = await payloadNow();
    crm.settings.filmDelivery = {clientLetter: false};
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: crm, revision: {increment: 1}}});
    console.log('Film parcels: the rounds passed');

    // The office mailbox is everybody's, a supplier's letter with its number too; only UPS's own letters are the owner's.
    const box = await prisma.gmailConnection.findFirstOrThrow();
    const stored = (id: string, sender_email: string, subject: string) => ({gmail_message_id: id, gmail_thread_id: id, gmail_connection_id: box.gmail_connection_id, direction: 'inbound', sender_email, recipient_emails: [box.email_address], subject, sent_at: new Date(NOW - DAY)});
    await prisma.gmailMessage.createMany({data: [stored('fp-2', 'lin@far-film.test', 'Shipped by the supplier'), stored('fp-3', 'pkginfo@ups.com', 'Your Package Has Shipped'), stored('fp-m1', 'fp-c1@example.com', 'Question of a client')]});

    // 3. The screens.
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const looks = (['owner', 'manager'] as const).flatMap((role) => ([['emerald', 1440], ['light', 1440], ['emerald', 390], ['light', 390]] as const).map(([theme, width]) => ({role, theme, width})));
    await Promise.all(looks.map(async ({role, theme, width}) => {
      const phone = width < 500;
      const look = `${role}-${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); } catch {}`);
      assert.equal((await context.request.post(BASE + '/api/v1/auth/login', {data: {email: people[role].user.email, password}})).status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route('**/api/**', (route: any) => {
        const request = route.request();
        if (request.method() === 'GET' || request.method() === 'HEAD') return route.continue();
        if (new URL(request.url()).pathname === '/api/v1/legacy-crm/state') return route.fulfill({json: {data: {revision: request.postDataJSON()?.revision, updated_at: new Date().toISOString()}}});
        return route.fulfill({status: 503, json: {errors: [{message: 'stopped by the check'}]}});
      });
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) => route.abort());
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
      const shot = async (name: string, fullPage = false) => {
        await page.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await page.screenshot({path, fullPage, type: 'jpeg', quality: 82});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const data = (await readFile(path)).toString('base64');
        console.log(`@@SHOT ${name}-${look} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${look} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const check = async (target: any, selector: string, where: string) => { for (const text of await target.evaluate(readable, {selector, phone})) failures.push(`${look}: ${where}: ${text}`); };

      // What the server itself sends.
      const [state, own, wait, mail] = await Promise.all(['legacy-crm/state', 'film-parcels', 'crm-ui/materials', 'integrations/gmail/messages'].map((path) => context.request.get(`${BASE}/api/v1/${path}`)));
      if (role === 'manager') {
        assert.equal(own.status(), 403, 'the parcels answer a manager');
        for (const [name, answer] of [['state', state], ['materials', wait]] as const) assert.doesNotMatch(await answer.text(), SECRET, `${name} tells a manager where the film is from`);
      } else assert.match(await own.text(), SECRET);
      const subjects = (await mail.json()).data.messages.map((message: any) => message.subject).sort();
      assert.deepEqual(subjects, ['Question of a client', 'Shipped by the supplier', ...(role === 'owner' ? ['Your Package Has Shipped'] : [])], `${look}: the mailbox`);
      // «Открыть письмо» asks for one letter by its id: it shows no more than the list.
      const one = async (id: string) => (await (await context.request.get(`${BASE}/api/v1/integrations/gmail/messages?id=${id}`)).json()).data.messages.length;
      assert.deepEqual([await one('fp-m1'), await one('fp-3')], [1, role === 'owner' ? 1 : 0], `${look}: one letter by its id`);

      await page.goto(`${BASE}/crm/materials`, {waitUntil: 'domcontentloaded'});
      await page.locator('[data-materials-wait] [data-film-delivery]').first().waitFor({state: 'visible', timeout: 30_000});
      if (role === 'owner') await page.locator('[data-parcel]').first().waitFor({state: 'visible', timeout: 30_000});
      assert.equal(await page.locator('[data-owner-parcels]').count(), role === 'owner' ? 1 : 0, `${look}: the owner's parcels`);
      assert.equal(await page.locator('[data-materials-wait] [data-film-delivery="bad"]').count(), 1, `${look}: the film that misses its installation`);
      if (role === 'owner') await check(page, '[data-owner-parcels]', 'the parcels');
      await check(page, '[data-materials-wait]', 'the list');
      await shot('1-waiting', true);
      if (role === 'owner') {
        await page.locator('[data-client-letter] summary').click();
        await check(page, '[data-client-letter]', 'the letter');
        await page.locator('[data-client-letter]').scrollIntoViewIfNeeded();
        await shot('2-letter');
      }

      // The board: the day stands on the project's card.
      await page.goto(`${BASE}/crm/projects`, {waitUntil: 'domcontentloaded'});
      const chip = page.locator('.rp-kanban-card [data-film-delivery]').first();
      if (await chip.waitFor({state: 'visible', timeout: 20_000}).then(() => true, () => false)) {
        await chip.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center', inline: 'center'}));
        await check(page, '.rp-kanban-card [data-film-delivery]', 'the board');
        // The day is what the manager looks for: a narrow column must not cut it off.
        const cut = await page.locator('.rp-kanban-card [data-film-delivery] .crm-pill').evaluateAll((pills: HTMLElement[]) => pills.filter((pill) => pill.getBoundingClientRect().right > pill.closest('.rp-kanban-card')!.getBoundingClientRect().right).length);
        assert.equal(cut, 0, `${look}: the film's day is cut off on the board`);
      } else console.log(`${look}: no film on the first view of the board`);
      await shot('5-board');

      for (const [id, tone] of [['fp-o1', 'plain'], ['fp-o2', 'bad']] as const) {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        let frame: any = null;
        for (let i = 0; i < 180 && !frame; i += 1) {
          for (const one of page.frames()) if (await one.evaluate(`Boolean(document.querySelector('[data-film-delivery-tone="${tone}"]')) && !document.documentElement.hasAttribute('data-rp-boot')`).catch(() => false)) frame = one;
          if (!frame) await page.waitForTimeout(250);
        }
        if (!frame) { await shot('stuck'); throw new Error(`${look}: the project ${id} shows no film`); }
        const block = frame.locator('[data-project-feed="film-delivery"]').first();
        await block.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
        await page.waitForTimeout(400);
        await check(frame, '[data-project-feed="film-delivery"]', 'the project');
        assert.equal(/Посылка и трек/.test(await block.innerText()), role === 'owner', `${look}: the way to the parcels`);
        await shot(tone === 'bad' ? '4-project-late' : '3-project');
      }
      await context.close();
    }));
    assert.deepEqual(failures, []);
    console.log('Film parcels: the screens passed');
  } finally {
    await browser?.close();
    restoreFetch();
    for (const {user} of Object.values(people)) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password, legacy_user_ids: user.legacy_user_ids}});
    await prisma.filmParcelLetter.deleteMany();
    await prisma.filmParcel.deleteMany();
    await prisma.gmailConnection.deleteMany();
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await prisma.$disconnect();
  }
}

main().then(() => process.exit(0)).catch((error) => { console.error(error); process.exit(1); });
