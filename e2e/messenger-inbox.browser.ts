import assert from 'node:assert/strict';
import {createHash, randomUUID} from 'node:crypto';
import {mkdir, readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import sharp from 'sharp';
import {createFacebookMessengerSignature, FACEBOOK_MESSENGER_PROVIDER} from '../src/features/integrations/facebook-messenger-core';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: «чтобы можно было видеть переписку… когда все в одном окне», «нам нужно иметь возможность
// отправлять файлы». Messenger, WhatsApp and SMS in one list; a conversation read, answered and sent a photo in; the
// same in the client's dialog of a project and in the lead card. Invented people and 555-01xx numbers only. Nothing
// leaves for Facebook: this test plays the bot's Worker at FACEBOOK_MESSENGER_WORKER_URL.
const OUT = 'test-results/messenger-inbox';
const PAGE = 'e2e-page';
const ANNA = {id: 'e2e-anna', name: 'Anna Miller (test)', phone: '+13105550151'};
const TOM = {id: 'e2e-tom', name: 'Tom Baker (test)'};
const MARK = {id: 'e2e-mark', name: 'Mark Evans (test)', phone: '+13105550152'};
const OLIVIA = {name: 'Olivia Carter (test)', phone: '+13105550153'};

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 70});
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
  const workerUrl = new URL(process.env.FACEBOOK_MESSENGER_WORKER_URL || '');
  assert.equal(workerUrl.hostname, '127.0.0.1', 'the server under test must ask this test, never the live bot');
  const secret = process.env.FACEBOOK_MESSENGER_SHARED_SECRET || '';
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const failures: string[] = [];
  const report: string[] = [];
  const leadIds: string[] = [];
  let browser: any;
  let count = 0;

  const asked: any[] = [];
  let refuse = false;
  const worker = createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', async () => {
      const answer = (status: number, body: unknown) => { response.writeHead(status, {'content-type': 'application/json'}); response.end(JSON.stringify(body)); };
      const signed = request.headers['x-rolanpro-signature'] === createFacebookMessengerSignature(raw, String(request.headers['x-rolanpro-timestamp']), secret);
      if (!signed) return answer(401, {errors: [{code: 'invalid_signature'}]});
      const body = JSON.parse(raw);
      if (body.action === 'conversations') return answer(200, {data: {conversations: [], after: null}});
      if (refuse) return answer(400, {errors: [{code: 'window_closed', message: 'outside of allowed window'}]});
      // Meta fetches the file by its link without a CRM session: so does this test.
      const file = body.attachment ? await fetch(body.attachment.url) : null;
      asked.push({to: body.external_contact_id, text: body.text, type: body.attachment?.type, file: file && `${file.status} ${file.headers.get('content-type')}`});
      answer(200, {data: {message_id: `e2e-out-${++count}`}});
    });
  });

  const deliver = async (contact: {id: string; name: string}, messages: any[]) => {
    const body = JSON.stringify({conversations: [{platform: 'messenger', page_id: PAGE, external_contact_id: contact.id, contact_name: contact.name,
      messages: messages.map(m => ({external_message_id: `e2e-in-${++count}`, direction: 'in', author: 'client', status: 'sent', ...m, sent_at: new Date(Date.now() - m.ago * 60_000).toISOString()}))}]});
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const response = await fetch(`${base}/api/integrations/facebook-messenger/messages`, {method: 'POST', body, headers: {
      'content-type': 'application/json', 'x-rolanpro-timestamp': timestamp, 'x-rolanpro-signature': createFacebookMessengerSignature(body, timestamp, secret)}});
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).data.silent as any[];
  };
  const text = (channel: 'sms' | 'whatsapp', direction: 'in' | 'out', body: string, ago: number) => prisma.twilioMessage.create({data: {
    message_sid: `e2e-inbox-${++count}-${randomUUID().slice(0, 6)}`, direction, status: direction === 'in' ? 'received' : 'delivered',
    from_number: direction === 'in' ? OLIVIA.phone : '+13105550100', to_number: direction === 'in' ? '+13105550100' : OLIVIA.phone,
    body, raw_payload: {channel}, sent_at: new Date(Date.now() - ago * 60_000)}});
  const clear = async () => {
    await prisma.messengerContact.deleteMany({where: {page_id: PAGE}});
    await prisma.twilioMessage.deleteMany({where: {message_sid: {startsWith: 'e2e-inbox-'}}});
  };

  try {
    await new Promise<void>((resolve, reject) => { worker.once('error', reject); worker.listen(Number(workerUrl.port), '127.0.0.1', resolve); });
    await clear();
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const status = await prisma.pipelineStatus.findUniqueOrThrow({where: {status_code: 'NEW_LEAD'}});
    for (const person of [ANNA, MARK]) {
      const identity = createHash('sha256').update(`${FACEBOOK_MESSENGER_PROVIDER}:${PAGE}:${person.id}`).digest('hex');
      leadIds.push((await prisma.lead.create({data: {name: person.name, phone: person.phone, source: 'facebook', pipeline_status_id: status.pipeline_status_id, notes: `Messenger identity: ${identity}`}})).lead_id);
    }
    leadIds.push((await prisma.lead.create({data: {name: OLIVIA.name, phone: OLIVIA.phone, source: 'website', pipeline_status_id: status.pipeline_status_id}})).lead_id);
    const photo = await sharp(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#7fb4d8"/><stop offset="1" stop-color="#e9efe6"/></linearGradient></defs><rect width="800" height="600" fill="#b9a68c"/><rect x="90" y="60" width="620" height="440" fill="#f4f1ea"/><rect x="115" y="85" width="275" height="390" fill="url(#s)"/><rect x="410" y="85" width="275" height="390" fill="url(#s)"/></svg>')).jpeg().toBuffer();
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});

    for (const [theme, width] of [['emerald', 1440], ['emerald', 390], ['light', 1440], ['light', 390]] as const) {
      const phone = width < 500;
      const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const check = (ok: boolean, what: string) => { report.push(`${ok ? 'ok' : 'FAIL'} ${label}: ${what}`); if (!ok) failures.push(`${label}: ${what}`); };
      await clear();
      asked.length = 0;
      refuse = false;

      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      assert.equal((await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}})).status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));

      // What the client sent: a photo that is already in the CRM's storage.
      const place = (await (await context.request.post(base + '/api/v1/files/upload-url', {data: {file_name: 'window.jpg', content_type: 'image/jpeg', size_bytes: photo.length, scope: 'messenger'}})).json()).data;
      assert.equal((await context.request.put(new URL(place.upload_url, base).href, {data: photo, headers: {'content-type': 'image/jpeg'}})).status(), 200);
      await deliver(ANNA, [{text: 'Hi! How much is smart film for two windows? (test)', ago: 32}, {text: '', attachments: [{type: 'image'}], ago: 31}]);
      const annaRow = await prisma.messengerContact.findFirstOrThrow({where: {page_id: PAGE, external_contact_id: ANNA.id}});
      await prisma.messengerMessage.updateMany({where: {contact_id: annaRow.contact_id, body: ''}, data: {attachments: [{type: 'image', key: place.key}]}});
      await deliver(ANNA, [{direction: 'out', author: 'bot', text: 'Hi Anna! This is Gene from RolanPRO. Thanks for the photo. What are the sizes of the glass? (test)', ago: 30}, {text: 'About 40 by 60 inches each. Can you come on Saturday? (test)', ago: 6}]);
      await deliver(TOM, [{text: 'Do you do frosted film for a shower door? (test)', ago: 14}]);
      await deliver(MARK, [{text: 'Is it possible to add the patio door to my order? (test)', ago: 45}]);
      await text('whatsapp', 'in', 'Good morning, is the measurement still on for tomorrow? (test)', 22);
      await text('sms', 'in', 'My address is 12 Main St, Burbank (test)', 90);
      await text('sms', 'out', 'Thank you, Olivia! (test)', 80);
      check((await prisma.messengerContact.findFirstOrThrow({where: {external_contact_id: ANNA.id}})).lead_id === leadIds[0], 'the conversation finds its lead by itself');

      const stateUrl = base + '/api/v1/legacy-crm/state';
      let response = await context.request.get(stateUrl);
      if (response.status() === 404) {
        assert.equal((await context.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}})).status(), 200);
        response = await context.request.get(stateUrl);
      }
      const state = (await response.json()).data;
      const now = new Date().toISOString();
      const managerId = (state.payload.users || []).find((u: any) => u.role === 'owner')?.id || null;
      state.payload.clients = (state.payload.clients || []).filter((c: any) => c.id !== 'e2e-inbox-client').concat({id: 'e2e-inbox-client', name: MARK.name, phone: '(310) 555-0152', source: 'facebook', createdAt: now, address: '9 Main St, Burbank, CA 91502'});
      state.payload.orders = (state.payload.orders || []).filter((o: any) => o.id !== 'e2e-inbox-order').concat({id: 'e2e-inbox-order', number: 'R-261228-997', clientId: 'e2e-inbox-client', status: 'measurement_done', createdAt: now, managerId,
        serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [], timeline: [], statusTags: [], measurements: {rooms: []}});
      assert.equal((await context.request.put(stateUrl, {data: state})).status(), 200);

      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(e.message));
      page.on('dialog', (dialog: any) => dialog.accept());
      const fits = async (name: string) => {
        const size = await page.evaluate(() => {
          const box = document.querySelector('.modal-content')?.getBoundingClientRect();
          return {scroll: document.documentElement.scrollWidth, inner: window.innerWidth, left: box?.left ?? 0, right: box?.right ?? 0};
        });
        check(size.scroll <= size.inner + 1 && size.left >= -1 && size.right <= size.inner + 1, `${name} fits the width ${JSON.stringify(size)}`);
      };
      const inbox = async () => {
        await page.evaluate(async () => { const w = window as any; await w.fetchCanonicalLeads(); await w.syncTwilioMessages(); await w.syncMessengerThreads(); w.openInboundMessagesInbox(); });
        await page.locator('[data-inbound-inbox]').waitFor({state: 'visible', timeout: 10_000});
      };
      const rows = page.locator('[data-inbound-list] [data-conversation]');
      const row = (name: string) => rows.filter({hasText: name}).first();

      // 1. One list for all channels, one line for a person and a channel, newest first.
      await page.goto(`${base}/legacy-crm?workspace=project&check=1#/inbox`, {waitUntil: 'networkidle'});
      await inbox();
      const mine = (await rows.evaluateAll((list: any[]) => list.filter(el => el.textContent.includes('(test)')).map(el => el.dataset.conversation))) as string[];
      check(JSON.stringify(mine) === JSON.stringify(['messenger', 'messenger', 'whatsapp', 'messenger', 'sms']), `the list: ${mine.join(', ')}`);
      check(/Saturday/.test(await row(ANNA.name).textContent() || ''), 'the line shows the last words of the client');
      await fits('inbox');
      const filters = await page.locator('[data-inbound-inbox] [role="group"]').evaluate((el: any) => el.getBoundingClientRect().height);
      check(filters < 140, `the channel buttons take ${Math.round(filters)} px`);
      await shot(page, `1-inbox-${label}`);
      await page.locator('[data-inbound-inbox]').getByRole('button', {name: /WhatsApp/}).first().click();
      await page.locator('[data-inbound-inbox] button[aria-pressed="true"]', {hasText: 'WhatsApp'}).waitFor({state: 'visible', timeout: 10_000});
      const channels = await rows.evaluateAll((list: any[]) => [...new Set(list.map(el => el.dataset.conversation))]);
      check(JSON.stringify(channels) === '["whatsapp"]', `the WhatsApp filter leaves ${channels.join(', ')}`);
      await page.locator('[data-inbound-inbox]').getByRole('button', {name: /^Все/}).first().click();

      // 1a. «Кто писал? Лид»: the row and the open conversation name the lead or the project and open it with one press.
      const rowSays = async (name: string, words: RegExp, button: string) => {
        const line = row(name);
        check(words.test(await line.textContent() || '') && await line.getByRole('button', {name: button}).isVisible(), `the row of ${name} says ${words} and has «${button}»`);
      };
      await rowSays(ANNA.name, /Messenger · лид, проекта ещё нет/, 'Открыть лида');
      await rowSays(OLIVIA.name, /WhatsApp · лид, проекта ещё нет/, 'Открыть лида');
      await rowSays(MARK.name, /Messenger · проект R-261228-997/, 'Открыть проект');
      await rowSays(TOM.name, /Messenger · лида ещё нет/, 'Завести лида');
      // A writer who is not a lead yet: one press, the name is filled in, and the conversation comes back with its lead.
      await row(TOM.name).getByRole('button', {name: 'Открыть переписку и ответить'}).click();
      const tomHeader = page.locator('#messenger-thread-header');
      check(/лида ещё нет/i.test(await tomHeader.textContent() || ''), 'the conversation says that there is no lead yet');
      await tomHeader.getByRole('button', {name: 'Завести лида'}).click();
      const form = page.locator('form.workspace-modal', {hasText: 'Новый лид'});
      await form.waitFor({state: 'visible', timeout: 10_000});
      check(await form.locator('[name="name"]').inputValue() === TOM.name && await form.locator('[name="source"]').inputValue() === 'facebook', 'the lead form is filled from the conversation');
      await fits('lead form');
      await shot(page, `1a-new-lead-${label}`);
      await form.getByRole('button', {name: 'Сохранить лид'}).click();
      const opensLead = await tomHeader.getByRole('button', {name: 'Открыть лида'}).waitFor({state: 'visible', timeout: 15_000}).then(() => true, () => false);
      const tomRow = await prisma.messengerContact.findFirstOrThrow({where: {page_id: PAGE, external_contact_id: TOM.id}, include: {lead: true}});
      if (tomRow.lead_id) leadIds.push(tomRow.lead_id);
      check(opensLead && tomRow.lead?.name === TOM.name && /Messenger identity: [0-9a-f]{64}/.test(tomRow.lead?.notes || ''), 'the conversation has its lead');
      await fits('conversation with a new lead');
      await shot(page, `1b-lead-linked-${label}`);
      await inbox();
      await rowSays(TOM.name, /Messenger · лид, проекта ещё нет/, 'Открыть лида');
      // The hash would tie the next round's conversation to this lead.
      if (tomRow.lead_id) await prisma.lead.delete({where: {lead_id: tomRow.lead_id}});

      // 2. The conversation: the client's photo, the bot's answers, who answers now.
      await row(ANNA.name).getByRole('button', {name: 'Открыть переписку и ответить'}).click();
      const thread = page.locator('#messenger-thread');
      await thread.getByText('Saturday').waitFor({state: 'visible', timeout: 10_000});
      // A new lead, a letter or a call redraws the CRM behind the open window: the conversation stays in it.
      await page.evaluate("__lastRenderedHtml = ''; renderNow()");
      const kept = await thread.textContent() || '';
      check(kept.includes('Saturday') && !kept.includes('Загружаем'), 'a redraw of the CRM keeps the open conversation');
      const seen = await thread.locator('img').first().evaluate(async (img: any) => { img.loading = 'eager'; await img.decode().catch(() => {}); return img.naturalWidth; }).catch(() => 0);
      check(seen === 800, `the client's photo is shown (${seen})`);
      const below = await page.waitForFunction(() => { const el = document.getElementById('messenger-thread')!; return el.scrollHeight - el.scrollTop - el.clientHeight < 4; }, null, {timeout: 5_000}).then(() => true, () => false);
      check(below, 'the conversation stays at its last message when the photo loads');
      check(/Gene, бот/.test(await thread.textContent() || ''), 'the answers of Gene are marked');
      check(/Сейчас отвечает Gene/.test(await page.locator('#messenger-thread-state').textContent() || ''), 'the window says that Gene answers now');
      await fits('conversation');
      await shot(page, `2-conversation-${label}`);

      // 3. An answer with a photo: two messages for Facebook, the file opens without a CRM session, Gene goes silent.
      await page.locator('#messenger-thread-text').fill('Yes, Saturday at 10 works. Here is our recent job. (test)');
      await page.locator('[data-messenger-thread] [data-chat-pick="photo"]').setInputFiles({name: 'our-job.jpg', mimeType: 'image/jpeg', buffer: photo});
      check(/our-job\.jpg/.test(await page.locator('[data-messenger-thread] [data-messenger-files]').textContent() || ''), 'the chosen file is named before it goes');
      const send = async () => {
        await page.locator('#messenger-thread-send').click();
        await page.waitForFunction(() => /^(Отправлено|Не отправлено|Ушло)/.test(document.getElementById('messenger-thread-notice')?.textContent || ''), null, {timeout: 20_000});
        return await page.locator('#messenger-thread-notice').textContent() || '';
      };
      const sent = await send();
      check(sent === 'Отправлено', `the window says «${sent}»`);
      check(asked.length === 2 && asked.every(x => x.to === ANNA.id) && /Saturday at 10/.test(asked[0]?.text) && asked[1]?.type === 'image' && asked[1]?.file === '200 image/jpeg', `for Facebook: ${JSON.stringify(asked)}`);
      check(await thread.locator('img').count() === 2, 'the sent photo is in the conversation');
      check(/Gene молчит до/.test(await page.locator('#messenger-thread-state').textContent() || ''), 'the window says that Gene is silent');
      await fits('sent');
      await shot(page, `3-sent-${label}`);

      // 4. The client writes again: Gene is told to stay silent, the message comes into the open window.
      const silent = await deliver(ANNA, [{text: 'Great, see you then! (test)', ago: 0}]);
      check(silent[0]?.external_contact_id === ANNA.id, 'the bot is told to stay silent');
      await page.evaluate(() => (window as any).syncMessengerThreads());
      check(await thread.getByText('see you then').waitFor({state: 'visible', timeout: 10_000}).then(() => true, () => false), 'the new message comes by itself');

      // 5. Facebook refuses: the window says why and keeps the text.
      refuse = true;
      await page.locator('#messenger-thread-text').fill('One more thing (test)');
      const refused = await send();
      check(/^Не отправлено: .*24 часов/.test(refused), `refused: «${refused}»`);
      check(await page.locator('#messenger-thread-text').inputValue() === 'One more thing (test)', 'refused: the typed text is kept');
      refuse = false;

      // 6. A client with a project: Messenger stands in the project's dialog beside SMS and WhatsApp.
      await inbox();
      await row(MARK.name).getByRole('button', {name: 'Открыть весь диалог'}).click();
      const dialog = page.locator('.modal-content', {has: page.locator('#client-conversation-text')});
      check(await dialog.getByText('patio door').waitFor({state: 'visible', timeout: 10_000}).then(() => true, () => false), "the project's dialog shows Messenger");
      check(await page.locator('#client-conversation-messenger').isVisible(), "the project's dialog answers in Messenger");
      check(await dialog.getByRole('button', {name: 'Открыть проект'}).isVisible(), "the project's dialog opens the project");
      // A dropped file joins the channel that is open; the files of another tab wait there. Nothing goes by itself.
      const drop = (name: string) => page.evaluate((name: string) => {
        const data = new DataTransfer();
        data.items.add(new File([new Uint8Array(2000)], name, {type: 'application/pdf'}));
        document.querySelector('#client-conversation-text')!.dispatchEvent(new DragEvent('drop', {bubbles: true, cancelable: true, dataTransfer: data}));
      }, name);
      const files = async () => ({messenger: await dialog.locator('[data-messenger-files]').allTextContents().then((x: string[]) => x.join()), texts: await dialog.locator('#client-conversation-files').allTextContents().then((x: string[]) => x.join())});
      // The CRM draws on the next animation frame: the second one comes after that drawing.
      const tab = (name: string) => page.evaluate((name: string) => new Promise<void>(done => {
        (window as any).switchClientConversationChannel(name);
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }), name);
      await drop('plan.pdf');
      let chosen = await files();
      check(/plan\.pdf/.test(chosen.messenger) && chosen.texts === '', `a dropped file joins Messenger: ${JSON.stringify(chosen)}`);
      await tab('sms');
      await drop('offer.pdf');
      await dialog.locator('#client-conversation-files').getByText('offer.pdf').waitFor({state: 'visible', timeout: 5_000}).catch(() => {});
      chosen = await files();
      check(/offer\.pdf/.test(chosen.texts) && !/plan\.pdf/.test(chosen.texts) && chosen.messenger === '', `a dropped file joins SMS: ${JSON.stringify(chosen)}`);
      await tab('messenger');
      chosen = await files();
      check(/plan\.pdf/.test(chosen.messenger) && !/offer\.pdf/.test(chosen.messenger), `Messenger kept its file: ${JSON.stringify(chosen)}`);
      await tab('sms');
      check(/offer\.pdf/.test((await files()).texts), 'SMS kept its file');
      await tab('messenger');
      check(asked.length === 2, 'choosing files sends nothing');
      await fits("project's dialog");
      await shot(page, `4-project-dialog-${label}`);

      await dialog.getByRole('button', {name: 'Открыть проект'}).click();
      check(await page.waitForFunction(`state.view === 'orderDetails' && state.openOrderId === 'e2e-inbox-order' && !state.modal`, null, {timeout: 10_000}).then(() => true, () => false), 'one press opens the project');

      // 7. The lead card: the same conversation and an answer from there.
      await page.goto(`${base}/crm/leads`, {waitUntil: 'networkidle'});
      const card = page.locator('[data-slot="card"]', {hasText: ANNA.name}).getByTestId('lead-messages').first();
      await card.scrollIntoViewIfNeeded();
      await card.getByRole('button', {name: /Переписка/}).click();
      check(/see you then/.test(await card.textContent() || ''), 'the lead card shows the conversation');
      await card.locator('textarea').fill('Our measurer will call you before the visit. (test)');
      await card.locator('input[type="file"]').setInputFiles({name: 'visit.jpg', mimeType: 'image/jpeg', buffer: photo});
      await card.getByRole('button', {name: 'Отправить'}).click();
      await page.waitForFunction(() => /отправлено|Ушло/i.test(document.querySelector('[data-testid="lead-messages"] [role="status"]')?.textContent || ''), null, {timeout: 20_000}).catch(() => {});
      const cardSays = await card.getByRole('status').textContent() || '';
      check(cardSays === 'Отправлено', `the lead card says «${cardSays}»`);
      check(asked.length === 4 && asked[3]?.file === '200 image/jpeg', 'the lead card sends the text and the photo');
      check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'the lead card fits the width');
      await card.getByRole('status').scrollIntoViewIfNeeded();
      await shot(page, `5-lead-card-${label}`);

      check(errors.length === 0, `page errors: ${JSON.stringify(errors)}`);
      await context.close();
    }
    console.log(report.join('\n'));
    assert.deepEqual(failures, []);
  } catch (error) {
    if (browser) for (const context of browser.contexts()) for (const page of context.pages()) await shot(page, 'failure').catch(() => {});
    console.log(report.join('\n'));
    throw error;
  } finally {
    await browser?.close();
    worker.close();
    await clear();
    await prisma.lead.deleteMany({where: {lead_id: {in: leadIds}}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: 'primary'}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
