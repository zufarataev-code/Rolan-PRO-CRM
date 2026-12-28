import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: photos could not be sent from the client's dialog on a computer. Files are now dragged into the
// dialog, pasted or picked, shown before they go, and sent one per message, by SMS and by WhatsApp («ну, то есть смс и WhatsApp»).
// An invented client and a 555-01xx number. Nothing leaves: the send request, the storage and the Twilio status are
// answered by this test. The iPhone photo is converted by the real server.
const OUT = 'test-results/chat-files';
const PHONE = '+13105550142';
const MB = 1024 * 1024;

type TestFile = {name: string; type: string; size?: number; base64?: string; paint?: boolean};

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
  const heic = (await readFile('src/features/team/fixtures/iphone.heic')).toString('base64');
  const failures: string[] = [];
  const report: string[] = [];
  const trace: string[] = [];
  let browser: any;

  try {
    const testPassword = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(testPassword)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});

    for (const [label, theme] of [['desktop', 'light'], ['phone', 'emerald']]) {
      const phone = label === 'phone';
      const viewport = phone ? {width: 390, height: 844} : {width: 1440, height: 900};
      const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      await context.addInitScript(() => (window as any).navigation?.addEventListener('navigate', (event: any) => console.log(`@@NAV ${event.navigationType} ${event.destination?.url} ${new Error().stack}`)));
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
      state.payload.clients = (state.payload.clients || []).filter((c: any) => c.id !== 'e2e-files-client').concat({id: 'e2e-files-client', name: 'Mark Evans (test)', phone: '(310) 555-0142', source: 'google', createdAt: now, address: '9 Main St, Burbank, CA 91502'});
      state.payload.orders = (state.payload.orders || []).filter((o: any) => o.id !== 'e2e-files-order').concat({id: 'e2e-files-order', number: 'R-261228-998', clientId: 'e2e-files-client', status: 'measurement_done', createdAt: now, managerId,
        serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [], timeline: [], statusTags: [], measurements: {rooms: []}});
      assert.equal((await context.request.put(stateUrl, {data: state})).status(), 200);

      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
      page.on('dialog', (dialog: any) => { trace.push(`@@DIALOG ${dialog.message()}`); return dialog.accept(); });
      // Who moves the page away, if anything does: printed only when the run fails.
      page.on('console', (message: any) => { if (message.text().startsWith('@@NAV')) trace.push(message.text().slice(0, 900)); });
      page.on('framenavigated', (frame: any) => { if (frame === page.mainFrame()) trace.push(`@@URL ${frame.url()}`); });
      page.on('response', (answer: any) => { if (answer.status() >= 400) trace.push(`@@HTTP ${answer.status()} ${answer.request().method()} ${answer.url()}`); });
      const posts: any[] = [];
      const uploads: any[] = [];
      let attempts = 0;
      let refuseAttempt = 0;
      let loseAnswer = false;
      let toServer = 0;
      await page.route('**/api/v1/integrations/twilio/status', (route: any) => route.fulfill({json: {data: {connected: true, smsConnected: true, whatsappConnected: true}}}));
      await page.route('**/api/v1/integrations/twilio/messages', async (route: any) => {
        if (route.request().method() !== 'POST') return route.continue();
        attempts += 1;
        const sent = route.request().postDataJSON();
        // The message went and was recorded, but the answer never came back.
        if (loseAnswer) {
          loseAnswer = false;
          toServer = 1;
          await prisma.twilioMessage.create({data: {message_sid: `e2e-files-lost-${label}`, direction: 'out', status: 'queued', from_number: '+13105550100', to_number: PHONE, body: sent.body, legacy_order_id: 'e2e-files-order', raw_payload: {channel: 'whatsapp', media: sent.media, client_ref: sent.clientRef}}});
          return route.abort('connectionreset');
        }
        // The second try is answered by the real server, which finds that message and calls nobody.
        if (toServer) { toServer = 0; return route.continue(); }
        if (attempts === refuseAttempt) return route.fulfill({status: 502, json: {errors: [{message: 'тестовый отказ'}]}});
        posts.push(route.request().postDataJSON());
        return route.fulfill({json: {data: {sid: `e2e-files-${attempts}`, status: 'queued', to: PHONE}}});
      });
      await page.route('**/api/v1/files/upload-url', (route: any) => {
        uploads.push(route.request().postDataJSON());
        return route.fulfill({json: {data: {key: `whatsapp/e2e/${label}/${uploads.length}`, upload_url: '/e2e-storage', view_url: '/e2e-storage'}}});
      });
      await page.route('**/e2e-storage', (route: any) => route.fulfill({status: 200, body: ''}));

      const check = (ok: boolean, text: string) => { report.push(`${ok ? 'ok' : 'FAIL'} ${label}: ${text}`); if (!ok) failures.push(`${label}: ${text}`); };
      // A real DataTransfer, the way the browser hands over dragged and pasted files.
      const give = (kind: 'dragover' | 'drop' | 'paste', files: TestFile[]) => page.evaluate(async ({kind, files}: any) => {
        const data = new DataTransfer();
        for (const file of files) {
          let body: BlobPart = new Uint8Array(file.size || 0);
          if (file.base64) body = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
          if (file.paint) {
            const canvas = document.createElement('canvas');
            canvas.width = 1200; canvas.height = 900;
            const paint = canvas.getContext('2d')!;
            paint.fillStyle = '#7fb7a5'; paint.fillRect(0, 0, 1200, 900);
            paint.fillStyle = '#e8d9b0'; paint.fillRect(200, 150, 500, 600);
            body = await new Promise<Blob>((done) => canvas.toBlob((blob) => done(blob!), file.type));
          }
          data.items.add(new File([body], file.name, {type: file.type}));
        }
        const options = {bubbles: true, cancelable: true};
        const event = kind === 'paste' ? new ClipboardEvent('paste', {...options, clipboardData: data}) : new DragEvent(kind, {...options, dataTransfer: data});
        document.querySelector('#client-conversation-text')!.dispatchEvent(event);
        return event.defaultPrevented;
      }, {kind, files});
      const names = async () => (await page.locator('#client-conversation-files .chat-file-name b').allTextContents()).join(', ');
      const notice = async () => (await page.locator('#client-conversation-notice').textContent()) || '';
      const waitFor = (count: number) => page.waitForFunction((count: number) => {
        const box = document.getElementById('client-conversation-files');
        return box?.querySelectorAll('.chat-file').length === count && !box.textContent?.includes('готовлю');
      }, count, {timeout: 30_000});
      const waitNotice = (text: string) => page.waitForFunction((text: string) => document.getElementById('client-conversation-notice')?.textContent?.includes(text), text, {timeout: 15_000});
      const send = page.locator('#client-conversation-send');

      await page.goto(`${base}/legacy-crm?workspace=project&check=1#/inbox`, {waitUntil: 'networkidle'});
      await page.evaluate(async () => { const w = window as any; await w.refreshTwilioStatus(); w.openClientConversation('e2e-files-order'); });
      await page.locator('#client-conversation-text').waitFor({state: 'visible', timeout: 10_000});

      // 1. A photo dragged into the dialog, which opens on SMS: it waits in the dialog, nothing is sent.
      const photo: TestFile = {name: 'window.jpg', type: 'image/jpeg', paint: true};
      check(await give('dragover', [photo]) && await page.locator('#chat-drop').isVisible(), 'the dialog shows where to drop');
      await shot(page, `1-drop-${label}`);
      await give('drop', [photo]);
      await waitFor(1);
      check(await page.locator('#chat-drop').count() === 0, 'the drop area is gone');
      check((await send.textContent())?.includes('SMS') && await notice() === '', `the dialog stays on SMS: «${await notice()}»`);

      // 2. By SMS: a small PDF goes with a warning, over the carriers' limit it is refused; one file per message.
      await give('drop', [{name: 'small.pdf', type: 'application/pdf', size: 300_000}, {name: 'heavy.pdf', type: 'application/pdf', size: 700_000}]);
      await waitNotice('heavy.pdf:');
      await waitFor(2);
      check(/heavy\.pdf: по SMS проходит PDF до 580 КБ/.test(await notice()), `SMS refuses a heavy PDF: ${await notice()}`);
      await shot(page, `2-sms-${label}`);
      await page.locator('#client-conversation-text').fill('The photo by SMS (test)');
      await send.click();
      await waitNotice('Отправлено файлов: 2');
      check(posts.length === 2 && posts.every((p) => p.channel === 'sms' && p.media.length === 1 && p.to === PHONE && p.orderId === 'e2e-files-order') && posts[0].body === 'The photo by SMS (test)' && posts[1].body === '', `sent by SMS: ${JSON.stringify(posts)}`);
      check(await names() === '', 'the tray is empty after an SMS');
      posts.length = 0;

      // 3. In WhatsApp. Pasted: a photo from an iPhone (converted on the server), a PDF and a video. They survive a redraw.
      await page.evaluate(() => (window as any).switchClientConversationChannel('whatsapp'));
      await give('drop', [photo]);
      await waitFor(1);
      await give('paste', [{name: 'IMG_1.HEIC', type: '', base64: heic}, {name: 'offer.pdf', type: 'application/pdf', size: 300_000}, {name: 'clip.mp4', type: 'video/mp4', size: 900_000}]);
      await waitFor(4);
      check(await names() === 'window.jpg, IMG_1.jpg, offer.pdf, clip.mp4', `the tray: ${await names()}`);
      await page.evaluate(() => (window as any).render());
      await page.waitForTimeout(300);
      check((await names()).split(', ').length === 4, 'the files stay after a redraw');
      check(posts.length === 0, 'nothing is sent before «Отправить»');
      await page.locator('#client-conversation-text').fill('Two photos and the offer (test)');
      const size = await page.evaluate(() => ({scroll: document.documentElement.scrollWidth, inner: window.innerWidth, over: Math.max(...[...document.querySelectorAll('.modal-content')].map((e) => e.scrollWidth - e.clientWidth))}));
      check(size.scroll <= size.inner + 1 && size.over <= 1, `the dialog fits the width ${JSON.stringify(size)}`);
      await shot(page, `3-tray-${label}`);

      // 4. What WhatsApp does not take is refused with the reason, the rest stays.
      await give('drop', [{name: 'IMG_7.MOV', type: 'video/quicktime', size: 1000}, {name: 'big.pdf', type: 'application/pdf', size: 17 * MB}, {name: 'big.mp4', type: 'video/mp4', size: 17 * MB}, {name: 'list.docx', type: '', size: 900}, {name: 'broken.heic', type: 'image/heic', size: 50}]);
      await waitNotice('broken.heic:');
      const refused = await notice();
      check(/IMG_7\.MOV: .*MP4/.test(refused) && /big\.pdf: .*16 МБ/.test(refused) && /big\.mp4: .*16 МБ/.test(refused) && /list\.docx: /.test(refused), `reasons: ${refused.replace(/\n/g, ' | ')}`);
      await waitFor(4);
      await shot(page, `4-refused-${label}`);

      // 5. One file per message, the text on the first photo. The third is refused by the server and stays.
      refuseAttempt = attempts + 3;
      await send.click();
      await waitNotice('Он остался здесь');
      check(posts.length === 2 && posts.every((p) => p.media.length === 1 && p.channel === 'whatsapp' && p.to === PHONE && p.orderId === 'e2e-files-order'), `one file per message: ${JSON.stringify(posts)}`);
      check(posts[0]?.body === 'Two photos and the offer (test)' && posts[1]?.body === '', 'the text goes once, with the first photo');
      check(await names() === 'offer.pdf, clip.mp4', `what was not sent stays: ${await names()}`);
      await shot(page, `5-partial-${label}`);
      const stored = uploads.length;
      await send.click();
      await waitNotice('Отправлено файлов: 2');
      check(posts.length === 4 && uploads.length === stored + 1, 'the second try reuses the stored file');
      check(uploads.every((u) => ['image/jpeg', 'application/pdf', 'video/mp4'].includes(u.content_type)), `stored types: ${uploads.map((u) => u.content_type).join(', ')}`);
      check(await names() === '', 'the tray is empty after sending');

      // 6. Both buttons pick files; a file can be taken away.
      await page.locator('[data-chat-pick="photo"]').setInputFiles({name: 'one.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')});
      await waitFor(1);
      await page.locator('[data-chat-pick="file"]').setInputFiles({name: 'plan.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(2000)});
      await waitFor(2);
      check(await names() === 'one.png, plan.pdf', `picked with the buttons: ${await names()}`);
      await page.locator('.chat-file button').first().click();
      check(await names() === 'plan.pdf', 'a file is taken away');
      check(posts.length === 4, 'picking sends nothing');

      // 7. The file went, the answer was lost: the second try does not send it again.
      const before = posts.length;
      loseAnswer = true;
      await send.click();
      await waitNotice('Он остался здесь');
      check(await names() === 'plan.pdf', 'after a lost answer the file is still here');
      await send.click();
      await waitNotice('Отправлено файлов: 1');
      const recorded = await prisma.twilioMessage.count({where: {to_number: PHONE, raw_payload: {path: ['client_ref'], string_starts_with: `whatsapp/e2e/${label}/`}}});
      const queued = await prisma.clientMessageQueue.count({where: {legacy_order_id: 'e2e-files-order'}});
      check(recorded === 1 && queued === 0 && posts.length === before, `sent once: ${recorded} recorded, ${queued} queued, ${posts.length - before} more`);

      check(errors.length === 0, `page errors: ${JSON.stringify(errors)}`);
      await context.close();
    }
    console.log(report.join('\n'));
    assert.deepEqual(failures, []);
  } catch (error) {
    if (browser) for (const context of browser.contexts()) for (const page of context.pages()) {
      await page.screenshot({path: `${OUT}/failure.png`}).catch(() => {});
    }
    console.log(report.concat(trace).join('\n'));
    throw error;
  } finally {
    await browser?.close();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.twilioMessage.deleteMany({where: {message_sid: {startsWith: 'e2e-files-lost-'}}});
    await prisma.clientMessageQueue.deleteMany({where: {legacy_order_id: 'e2e-files-order'}});
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: 'primary'}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
