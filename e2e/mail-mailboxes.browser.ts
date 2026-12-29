import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: each manager writes to clients from their own address, both see the shared info@ with the
// site leads, and the owner sees every box. Opens «Почта» as the owner and as a manager (what the mailboxes
// route answers for each), on a computer and a phone in both themes, with the mail routes answered here:
// nothing is sent or written. The addresses and clients are made up; the real addresses are a server setting.
const OUT = 'test-results/mail-mailboxes';
const INFO = 'info@rolan-pro.com';
const DANIL = 'daniel@rolan-pro.com';
const MISHA = 'michael@rolan-pro.com';

const OWNER_BOXES = [
  {address: INFO, label: 'Общий ящик', shared: true, own: false, unread: 3},
  {address: DANIL, label: 'Данил', shared: false, own: false, unread: 1},
  {address: MISHA, label: 'Миша', shared: false, own: false, unread: 2},
];
const MANAGER_BOXES = [
  {address: INFO, label: 'Общий ящик', shared: true, own: false, unread: 3},
  {address: DANIL, label: 'Данил', shared: false, own: true, unread: 1},
];

function letter(n: number, mailbox: string, from: string, name: string, subject: string, snippet: string, unread = false, hoursAgo = n * 3) {
  return {
    id: `mf_qa_${n}`, thread_id: `mf_qa_t${n}`, direction: 'inbound', sender_email: from, sender_name: name,
    recipient_emails: [mailbox], cc_emails: [], subject, snippet, body: snippet, is_unread: unread,
    label_ids: unread ? ['INBOX', 'UNREAD'] : ['INBOX'], sent_at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
    legacy_client_id: null, legacy_order_id: null, attachments: null, mailbox,
  };
}

const LETTERS = [
  letter(1, INFO, 'lead@example.com', 'New lead — Rolan Pro', 'Smart film for a conference room', 'Name: Test Client A. Phone hidden. 3 windows, office in Encino.', true, 1),
  letter(2, DANIL, 'client.b@example.com', 'Test Client B', 'Re: Proposal for the living room', 'Thank you, we looked at both films. Can you come on Friday?', true, 2),
  letter(3, MISHA, 'client.c@example.com', 'Test Client C', 'Re: Measurement time', 'Tuesday at 10 works for us.', true, 3),
  letter(4, INFO, 'lead@example.com', 'New lead — Rolan Pro', 'Privacy film, bathroom window', 'Name: Test Client D. One window, Westlake Village.', true, 5),
  letter(5, DANIL, 'client.e@example.com', 'Test Client E', 'Invoice question', 'Is the advance by Zelle fine?', false, 8),
  letter(6, MISHA, 'client.f@example.com', 'Test Client F', 'Re: Security film A2', 'Please send the warranty sheet too.', true, 20),
  letter(7, INFO, 'supplier@example.com', 'Film supplier', 'Order shipped', 'Your rolls left the warehouse today.', true, 30),
];

async function save(name: string, data: Buffer) {
  await sharp(data).jpeg({quality: 80}).toFile(`${OUT}/${name}.jpg`);
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const text = (await readFile(`${OUT}/${name}.jpg`)).toString('base64');
    console.log(`@@SHOT ${name} ${text.length}`);
    for (let index = 0; index * 8000 < text.length; index += 1) console.log(`@@B64 ${name} ${index} ${text.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const failures: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const looks: [string, string, number][] = [
      ['owner', 'light', 1440], ['owner', 'emerald', 1440], ['manager', 'light', 1440], ['manager', 'emerald', 1440],
      ['manager', 'light', 390], ['manager', 'emerald', 390],
    ];
    for (const [who, theme, width] of looks) {
      const phone = width < 500;
      const label = `${who}-${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, deviceScaleFactor: phone ? 2 : 1.25, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true} : {})});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const boxes = who === 'owner' ? OWNER_BOXES : MANAGER_BOXES;
      const seen = new Set(boxes.map(box => box.address));
      const answers: Record<string, unknown> = {
        status: {connected: true, email_address: INFO, last_synced_at: new Date().toISOString(), sync_error: null},
        sync: {synced: 0},
        labels: {labels: []},
        messages: {messages: LETTERS.filter(item => seen.has(item.mailbox))},
        mailboxes: {mailboxes: boxes, default_from: who === 'owner' ? INFO : DANIL},
      };
      await context.route(/\/api\/v1\/integrations\/gmail\/(status|sync|labels|messages|mailboxes)(\?|$)/, async (route: any) => {
        const name = new URL(route.request().url()).pathname.split('/').pop()!;
        if (name === 'messages' && route.request().method() !== 'GET') return route.fulfill({status: 409, json: {data: null, errors: [{message: 'not sent in this check'}]}});
        return route.fulfill({json: {data: answers[name], meta: {}, errors: []}});
      });
      const page = await context.newPage();
      await page.goto(`${base}/crm/mail?view=mail`, {waitUntil: 'networkidle'});
      const nav = page.getByRole('navigation', {name: 'Почтовые ящики'});
      try {
        await nav.waitFor({state: 'visible', timeout: 20_000});
        const buttons = await nav.getByRole('button').allInnerTexts();
        assert.equal(buttons.length, boxes.length + 1, `${label}: «Ящики» shows ${buttons.length} buttons`);
        if (who === 'manager') assert.ok(!buttons.join(' ').includes('michael@'), `${label}: a manager must not see the other manager's box`);
        await page.waitForTimeout(500);
        await save(`${label}-list`, await page.screenshot({type: 'png'}));
        if (!phone) {
          await nav.getByRole('button', {name: /daniel@/}).click();
          await page.waitForTimeout(300);
          await save(`${label}-daniel`, await page.screenshot({type: 'png'}));
        }
        await page.getByRole('button', {name: 'Написать письмо'}).first().click();
        const from = page.getByRole('combobox', {name: 'От кого'});
        await from.waitFor({state: 'visible', timeout: 10_000});
        const options = await from.locator('option').allInnerTexts();
        assert.equal(options.length, boxes.length, `${label}: «От кого» offers ${options.length} boxes`);
        if (!phone) assert.equal(await from.inputValue(), DANIL, `${label}: a letter from the daniel@ view starts from daniel@`);
        await page.waitForTimeout(300);
        await save(`${label}-compose`, await page.screenshot({type: 'png'}));
      } catch (error) {
        failures.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
        await save(`${label}-failed`, await page.screenshot({type: 'png'})).catch(() => undefined);
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('mail mailboxes: owner sees every box, a manager the shared one and their own, «От кого» follows the box');
}

void main();
