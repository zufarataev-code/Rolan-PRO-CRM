import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {clientSendAtLabel, isClientSendWindow, nextClientSendAt} from '../src/features/client-hours/core';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-23: a client's SMS could be read in the CRM, but the dialog could not be continued.
// A lead with no project, a client whose message has no project, a client who answered STOP and a text that waits
// for client hours. Invented people and 555-01xx numbers only. No SMS leaves: the send request is answered by this
// test, and the only one that reaches the server is the STOP case, which must be refused before Twilio.
const OUT = 'test-results/sms-reply';
const COMPANY = '+13105550100';
const LEAD_PHONE = '+13105550141';
const CLIENT_PHONE = '+13105550142';
const STOP_PHONE = '+13105550143';
const LEAD = 'Olivia Carter (test)';

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 60});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const run = randomUUID().slice(0, 8);
  const failures: string[] = [];
  const report: string[] = [];
  let leadId = '';
  let count = 0;
  let browser: any;

  const message = (direction: 'in' | 'out', other: string, body: string, minutesAgo: number, orderId: string | null = null) => prisma.twilioMessage.create({data: {
    message_sid: `e2e-sms-${run}-${++count}`, direction, status: direction === 'in' ? 'received' : 'delivered',
    from_number: direction === 'in' ? other : COMPANY,
    // The CI server has no Twilio number of its own, so the STOP row is addressed to an empty one.
    to_number: direction === 'out' ? other : other === STOP_PHONE ? '' : COMPANY,
    body, legacy_order_id: orderId, raw_payload: {channel: 'sms'}, sent_at: new Date(Date.now() - minutesAgo * 60_000),
  }});
  const clear = async () => {
    await prisma.twilioMessage.deleteMany({where: {message_sid: {startsWith: `e2e-sms-${run}-`}}});
    await prisma.clientMessageQueue.deleteMany({where: {dedupe_key: {startsWith: `e2e-sms-${run}-`}}});
  };

  try {
    const testPassword = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(testPassword)}});
    const status = await prisma.pipelineStatus.findUniqueOrThrow({where: {status_code: 'NEW_LEAD'}});
    leadId = (await prisma.lead.create({data: {name: LEAD, source: 'website', phone: LEAD_PHONE, pipeline_status_id: status.pipeline_status_id}})).lead_id;
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});

    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const phone = viewport.width < 500;
      const label = phone ? 'phone' : 'desktop';
      await clear();
      await message('in', LEAD_PHONE, 'Hi, can you come tomorrow to measure two windows? (test)', 180);
      await message('in', CLIENT_PHONE, 'Do you also do the patio door? (test)', 200);
      await message('in', STOP_PHONE, 'STOP', 220);

      const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password: testPassword}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const stateUrl = base + '/api/v1/legacy-crm/state';
      let response = await context.request.get(stateUrl);
      if (response.status() === 404) {
        assert.equal((await context.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}})).status(), 200);
        response = await context.request.get(stateUrl);
      }
      const state = (await response.json()).data;
      const now = new Date().toISOString();
      const managerId = (state.payload.users || []).find((u: any) => u.role === 'owner')?.id || null;
      state.payload.clients = (state.payload.clients || []).filter((c: any) => c.id !== 'e2e-sms-client').concat({id: 'e2e-sms-client', name: 'Mark Evans (test)', phone: '(310) 555-0142', source: 'google', createdAt: now, address: '9 Main St, Burbank, CA 91502'});
      state.payload.orders = (state.payload.orders || []).filter((o: any) => o.id !== 'e2e-sms-order').concat({id: 'e2e-sms-order', number: 'R-261223-998', clientId: 'e2e-sms-client', status: 'measurement_done', createdAt: now, managerId,
        serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [], timeline: [], statusTags: [], measurements: {rooms: []}});
      assert.equal((await context.request.put(stateUrl, {data: state})).status(), 200);

      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
      page.on('dialog', (dialog: any) => dialog.accept());
      const posts: any[] = [];
      let outcome: 'sent' | 'scheduled' = 'sent';
      let later = '';
      await page.route('**/api/v1/integrations/twilio/messages', async (route: any) => {
        if (route.request().method() !== 'POST') return route.continue();
        const body = route.request().postDataJSON();
        posts.push(body);
        if (body.to === STOP_PHONE) return route.continue();
        if (outcome === 'sent') {
          const row = await message('out', body.to, body.body, 0, body.orderId);
          return route.fulfill({json: {data: {sid: row.message_sid, status: 'queued', to: body.to}}});
        }
        // The next 8:00 of client hours, whatever the time of the run.
        const at = new Date();
        const sendAfter = nextClientSendAt(isClientSendWindow(at) ? new Date(at.getTime() + 10 * 3_600_000) : at);
        later = clientSendAtLabel(sendAfter, at);
        const row = await prisma.clientMessageQueue.create({data: {dedupe_key: `e2e-sms-${run}-${++count}`, channel: 'sms', to_address: body.to, body: body.body, kind: 'manual_sms', legacy_order_id: body.orderId, send_after: sendAfter}});
        return route.fulfill({json: {data: {scheduled: true, queue_id: row.client_message_queue_id, send_at: sendAfter.toISOString(), send_at_label: later, to: body.to}}});
      });
      const check = (ok: boolean, text: string) => { report.push(`${ok ? 'ok' : 'FAIL'} ${label}: ${text}`); if (!ok) failures.push(`${label}: ${text}`); };
      const sideways = async (name: string) => {
        const size = await page.evaluate(() => {
          const modal = document.querySelector('.modal-content');
          const box = modal?.getBoundingClientRect();
          return {scroll: document.documentElement.scrollWidth, inner: window.innerWidth, left: box?.left ?? 0, right: box?.right ?? 0};
        });
        check(size.scroll <= size.inner + 1 && size.left >= -1 && size.right <= size.inner + 1, `${name} fits the width ${JSON.stringify(size)}`);
      };
      const inbox = async () => {
        await page.evaluate(async () => { const w = window as any; await w.fetchCanonicalLeads(); await w.syncTwilioMessages(); w.openInboundMessagesInbox(); });
        await page.locator('[data-inbound-inbox]').waitFor({state: 'visible', timeout: 10_000});
      };
      const row = (text: string) => page.locator('[data-inbound-inbox] .card', {hasText: text}).first();
      const thread = page.locator('[data-phone-thread="sms"]');
      const say = async (text: string) => {
        await page.locator('#whatsapp-phone-thread-text').fill(text);
        await page.locator('#whatsapp-phone-thread-send').click();
        await page.waitForFunction(() => {
          const notice = document.getElementById('whatsapp-phone-thread-notice');
          const button = document.getElementById('whatsapp-phone-thread-send') as HTMLButtonElement | null;
          return !!notice?.textContent && !button?.disabled;
        }, null, {timeout: 10_000});
        return (await page.locator('#whatsapp-phone-thread-notice').textContent()) || '';
      };

      // 1. The inbox: the lead is named and can be answered.
      await page.goto(`${base}/legacy-crm?workspace=project&check=1#/inbox`, {waitUntil: 'networkidle'});
      await inbox();
      const leadRow = row('two windows');
      check(/Olivia Carter/.test(await leadRow.textContent() || ''), 'the inbox names the lead');
      check(/лид, проекта ещё нет/.test(await leadRow.textContent() || ''), 'the inbox says the lead has no project');
      await sideways('inbox');
      await shot(page, `1-inbox-${label}`);

      // 2. The dialog of the lead, with a reply field and a link to the lead.
      await leadRow.getByRole('button', {name: 'Открыть переписку и ответить'}).click();
      await thread.waitFor({state: 'visible', timeout: 10_000});
      const header = await page.locator('#whatsapp-phone-thread-header').textContent() || '';
      check(/SMS · лид без проекта/.test(header) && header.includes(LEAD), `the dialog is headed by the lead: ${header.replace(/\s+/g, ' ')}`);
      check(await thread.getByRole('button', {name: 'Открыть лида'}).isVisible(), 'the dialog links to the lead');
      check(await page.locator('#whatsapp-phone-thread-text').isVisible() && await page.locator('#whatsapp-phone-thread-send').isVisible(), 'the reply field and the button are on the screen');
      await sideways('dialog');
      await shot(page, `2-lead-dialog-${label}`);

      // 3. Sent: the text is in the dialog and the window says so.
      const sent = await say('Yes, tomorrow works. What time is good for you? (test)');
      check(sent === 'Отправлено', `the window says «${sent}»`);
      check(posts.length === 1 && posts[0].to === LEAD_PHONE, `one request to the lead's number: ${JSON.stringify(posts.map(p => p.to))}`);
      check(/tomorrow works/.test(await page.locator('#whatsapp-phone-thread').textContent() || ''), 'the answer is in the dialog');
      await page.evaluate("__lastRenderedHtml = ''; renderNow()");
      check(/tomorrow works/.test(await page.locator('#whatsapp-phone-thread').textContent() || ''), 'a redraw of the CRM keeps the answer in the dialog');
      await shot(page, `3-sent-${label}`);

      // 4. After hours: «not sent yet» in the notice and on the message itself.
      outcome = 'scheduled';
      const waits = await say('Our measurer will call you in the morning. (test)');
      check(/^Пока не отправлено\./.test(waits) && later !== '' && waits.includes(later), `the window says «${waits}»`);
      const bubble = await page.locator('#whatsapp-phone-thread .bg-amber-50').last().textContent().catch(() => '') || '';
      check(bubble.includes(`ещё не отправлено, уйдёт ${later}`) && /in the morning/.test(bubble), `the waiting text is marked: ${bubble.replace(/\s+/g, ' ')}`);
      await sideways('waiting text');
      await shot(page, `4-scheduled-${label}`);

      // 5. The client answered STOP: the server refuses, the text stays in the field.
      await inbox();
      await row('STOP').getByRole('button', {name: 'Открыть переписку и ответить'}).click();
      await thread.waitFor({state: 'visible', timeout: 10_000});
      const refused = await say('Hello again (test)');
      check(/^Не отправлено: .*отписался/.test(refused), `STOP: «${refused}»`);
      check(await page.locator('#whatsapp-phone-thread-text').inputValue() === 'Hello again (test)', 'STOP: the typed text is kept');
      await shot(page, `5-stop-${label}`);

      // 6. A client with a project: the message had no project, the project's dialog opens and shows it.
      await inbox();
      await row('patio door').getByRole('button', {name: 'Открыть весь диалог'}).click();
      await page.locator('#client-conversation-text').waitFor({state: 'visible', timeout: 10_000});
      const dialog = page.locator('.modal-content', {has: page.locator('#client-conversation-text')});
      check(/patio door/.test(await dialog.textContent() || ''), "the project's dialog shows the message that had no project");
      await sideways("project's dialog");
      await shot(page, `6-project-dialog-${label}`);

      check(errors.length === 0, `page errors: ${JSON.stringify(errors)}`);
      await context.close();
    }
    console.log(report.join('\n'));
    assert.deepEqual(failures, []);
  } catch (error) {
    if (browser) for (const context of browser.contexts()) for (const page of context.pages()) {
      await page.screenshot({path: `${OUT}/failure.png`}).catch(() => {});
    }
    console.log(report.join('\n'));
    throw error;
  } finally {
    await browser?.close();
    await clear();
    if (leadId) await prisma.lead.deleteMany({where: {lead_id: leadId}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: 'primary'}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
