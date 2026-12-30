import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {jobToken} from '../src/features/contractor-jobs/token';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {openProjectPanel} from './project-page';

// Owner, 2026-12-27: the CRM must send a job notice to a hired contractor itself. The project shows who has not
// got one yet; the window is filled in, the exact SMS and the contractor's page are shown, and only a press sends.
// Made-up people and 555-01xx phones. The press is answered here in the browser, so no SMS can leave.
const OUT = 'test-results/contractor-job';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ORDER = 'contractor-job-order';
const STARTS = new Date(Date.now() + 2 * 86_400_000);
STARTS.setUTCHours(22, 30, 0, 0);

function withFixtures(payload: any) {
  const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
  const owner = payload.users.find((user: any) => user.role === 'owner').id;
  const smart = (id: string, name: string, side: string) => ({id, name, measureScope: 'smart_film', width: 1016, height: 1270, qty: 1, smart: {connectionPointSide: side, connectionPointDetail: '', blockPlacement: 'ceiling'}});
  return {
    ...payload,
    clients: [...(payload.clients || []), {id: 'job-c1', name: 'Анна Тестова', phone: '+13105550101', email: 'anna@example.com', source: 'google', createdAt: day(-20), address: '100 Test Street, Los Angeles, CA 90017'}],
    orders: [...(payload.orders || []), {
      id: ORDER, number: 'R-TEST-404', clientId: 'job-c1', address: '100 Test Street, Los Angeles, CA 90017', status: 'installation_scheduled', createdAt: day(-15), managerId: owner, serviceType: 'smart_film', serviceTypes: ['smart_film'],
      installerIds: [], extraServices: [], extraExpenses: [{id: 'job-x1', name: 'Илья Тестов', amount: 300, kind: 'hired'}], timeline: [], comment: '', paid: 0,
      serviceSchedules: [{id: 'job-s1', installationAt: STARTS.toISOString(), installerIds: [], hiredNames: ['Илья Тестов']}],
      measurements: {rooms: [
        {id: 'r1', name: 'Ванная', windows: [smart('jw1', 'Окно 1', 'top')]},
        {id: 'r2', name: 'Спальня', windows: [smart('jw2', 'Окно 1', 'bottom'), smart('jw3', 'Окно 2', 'bottom')]},
      ]},
    }],
  };
}

/** Letters against what is really behind them, for every visible piece of text inside the element. */
const paleText = (root: Element) => {
  const parse = (value: string) => (value.match(/[\d.]+/g) || []).map(Number);
  const light = ([r, g, b]: number[]) => { const c = [r, g, b].map(v => v / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const behind = (el: Element | null): number[] => { for (let node = el; node; node = node.parentElement) { const c = parse(getComputedStyle(node).backgroundColor); if (c.length === 3 || c[3] > 0.95) return c; } return [255, 255, 255]; };
  const bad: string[] = [];
  root.querySelectorAll('*').forEach(el => {
    if (el.closest('svg') || !(el as HTMLElement).offsetParent) return;
    const value = (el as HTMLInputElement).value;
    const own = [...el.childNodes].some(node => node.nodeType === 3 && node.textContent!.trim()) || (/INPUT|SELECT|TEXTAREA/.test(el.tagName) && value);
    if (!own) return;
    const style = getComputedStyle(el), ink = parse(style.webkitTextFillColor || style.color), ground = behind(el);
    const [hi, lo] = [light(ink), light(ground)].sort((a, b) => b - a), ratio = (hi + 0.05) / (lo + 0.05);
    if (ratio < 4.5) bad.push(`${el.tagName}.${el.className} «${(el.textContent || value || '').trim().slice(0, 40)}» ${ratio.toFixed(2)}`);
  });
  return bad;
};

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const ownerCard = ((original?.payload as any)?.users || []).find((user: any) => user.role === 'owner');
  assert.ok(original && ownerCard, 'the test workspace has no owner card');
  const failures: string[] = [];
  const contractorIds: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withFixtures(structuredClone(original.payload)), revision: {increment: 1}}});
    const electrician = await prisma.contractor.create({data: {name: 'Илья Тестов', trades: ['electrician'], phone: '(310) 555-0142'}});
    const other = await prisma.contractor.create({data: {name: 'Пётр Пример', trades: ['silicone'], phone: '(310) 555-0143'}});
    contractorIds.push(electrician.contractor_id, other.contractor_id);
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [theme, width] of [['light', 1440], ['emerald', 1440], ['light', 390], ['emerald', 390]] as const) {
      const phone = width < 500;
      const look = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      // Sixteen project pages would each ask the public address services about made-up addresses. They then slow
      // this machine down for the checks that follow, so here they answer «nothing found» at once.
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) =>
        route.fulfill({headers: {'access-control-allow-origin': '*'}, json: route.request().url().includes('photon') ? {features: []} : route.request().url().includes('nominatim') ? [] : {code: 'NoRoute', routes: []}}));
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
      page.on('dialog', (dialog: any) => { failures.push(`${look}: a message «${dialog.message()}»`); dialog.dismiss().catch(() => {}); });

      const shot = async (name: string, target: any = page, fullPage = false) => {
        await target.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await target.screenshot({path, fullPage, type: 'jpeg', quality: 82});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const data = (await readFile(path)).toString('base64');
        console.log(`@@SHOT ${name}-${look} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${look} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const crm = async () => {
        await page.locator('.rp-crm-working-skeleton').first().waitFor({state: 'hidden', timeout: 45_000});
        for (let i = 0; i < 120; i += 1) {
          for (const frame of page.frames()) {
            if (frame !== page.mainFrame() && await frame.evaluate('typeof state !== "undefined" && typeof db !== "undefined" && Boolean(db.orders?.length) && Boolean(document.querySelector(".app-shell"))').catch(() => false)) return frame;
          }
          await page.waitForTimeout(250);
        }
        throw new Error(`${look}: the CRM frame did not draw`);
      };
      const project = async (id: string, sign = '.order-clean-topbar') => {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        const frame = await crm();
        await frame.locator(sign).first().waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(800);
        return frame;
      };

      let presses = 0;
      await context.route('**/api/v1/contractor-jobs', (route: any) => {
        // The only door to the operator is closed in this browser: the press is counted and stored as sent.
        presses += 1;
        const {jobId, text, phone: to, draft} = route.request().postDataJSON();
        return store(jobId, text, to, draft).then((data: any) => route.fulfill({json: {data}}));
      });
      const store = async (jobId: string, text: string, to: string, draft: any) => {
        const sid = `SM-shot-${jobId}`;
        await prisma.twilioMessage.create({data: {message_sid: sid, direction: 'outbound', status: 'sent', from_number: '+18335550100', to_number: to, body: text}});
        await prisma.contractorJob.create({data: {job_id: jobId, contractor_id: draft.contractorId, contractor_name: 'Илья Тестов', phone: to, legacy_order_id: draft.orderId, starts_at: new Date(draft.startsAt), details: {address: draft.address, works: draft.works, note: draft.note, scheme: draft.scheme}, text, message_sid: sid, sent_at: new Date()}});
        return (await (await context.request.get(`${BASE}/api/v1/contractor-jobs?order=${draft.orderId}`)).json()).data;
      };
      const clearJobs = async () => {
        await prisma.contractorJob.deleteMany({where: {legacy_order_id: ORDER}});
        await prisma.twilioMessage.deleteMany({where: {message_sid: {startsWith: 'SM-shot-'}}});
      };
      const readable = async (target: any, where: string) => {
        const bad = await target.evaluate(paleText);
        if (bad.length) failures.push(`${look}: pale text in ${where}: ${bad.join('; ')}`);
        const wide = await target.evaluate((el: HTMLElement) => el.scrollWidth - el.clientWidth);
        if (wide > 1) failures.push(`${look}: ${where} is ${wide}px wider than its place`);
      };
      await clearJobs();

      const frame = await project(ORDER);
      await openProjectPanel(frame, 'docs');
      const none = frame.locator('[data-contractor-job="none"]');
      await none.waitFor({state: 'visible', timeout: 15_000});
      await none.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      await readable(frame.locator('.cjw-bar'), 'the bar before sending');
      await shot('1-project-not-sent');

      await none.click();
      const dialog = frame.locator('.cjw[role="dialog"]');
      await dialog.locator('[data-contractor-job-preview]:not([disabled])').waitFor({state: 'visible', timeout: 15_000});
      assert.equal(await dialog.getByLabel('Подрядчик', {exact: true}).first().inputValue(), electrician.contractor_id, `${look}: the hired person is not chosen`);
      assert.equal(await dialog.locator('input[type="time"]').inputValue(), STARTS.toLocaleTimeString('en-GB', {timeZone: 'America/Los_Angeles', hour: '2-digit', minute: '2-digit'}), `${look}: the planned hour is lost`);
      await readable(dialog, 'the window');
      const seen = async (button: string) => {
        const [box, frameBox] = [await dialog.locator(button).boundingBox(), await dialog.boundingBox()];
        assert.ok(box && frameBox && box.height >= 43 && box.y + box.height <= Math.min(frameBox.y + frameBox.height, phone ? 844 : 900), `${look}: ${button} is out of sight ${JSON.stringify([box, frameBox])}`);
      };
      await seen('[data-contractor-job-preview]');
      await shot('2-window');
      await dialog.getByLabel('Где монтажный бокс').nth(0).fill('в стене слева от двери');
      await dialog.getByLabel('Где монтажный бокс').nth(1).fill('в стене между окнами');
      await dialog.getByLabel('Край подключения: Окно 1').nth(0).selectOption('top');
      await dialog.getByLabel('Кабель: Окно 1').nth(0).fill('от бокса по потолку');
      await dialog.getByLabel('Кабель для всех окон').fill('от бокса вниз, вдоль плинтуса');
      await dialog.getByLabel('Кабель для всех окон').press('Tab');
      await page.waitForTimeout(600);
      await dialog.locator('.cjw-room').first().evaluate((el: HTMLElement) => el.scrollIntoView({block: 'start'}));
      await readable(dialog, 'the scheme');
      await shot('3-scheme');

      await dialog.locator('[data-contractor-job-preview]').click();
      const send = dialog.locator('[data-contractor-job-send]');
      await send.waitFor({state: 'visible', timeout: 15_000});
      assert.equal(presses, 0, `${look}: something was sent before the press`);
      const text = await dialog.locator('.cjw-sms').innerText();
      assert.match(text, /Илья Тестов|RolanPRO/);
      assert.match(text, /100 Test Street/);
      assert.doesNotMatch(await dialog.innerText(), /\$|ящик/i);
      await readable(dialog, 'the preview');
      await seen('[data-contractor-job-send]');
      // The test server has no operator, so the button is closed there; the press itself is answered above.
      assert.equal(await send.isDisabled(), true, `${look}: SMS can leave from the test server`);
      await frame.evaluate('state.contractorJob.window.preview.smsReady = true; contractorJobShow()');
      await page.waitForTimeout(400);
      await shot('4-preview-sms');
      await dialog.locator('.cjw-sheet').evaluate((el: HTMLElement) => el.scrollIntoView({block: 'start'}));
      await shot('5-preview-sheet');
      await send.click();
      await dialog.getByText('Отправлено, доставка ещё не подтверждена').waitFor({state: 'visible', timeout: 15_000});
      assert.equal(presses, 1);
      await readable(dialog, 'the answer');
      await shot('6-sent');

      // The contractor's own phone: no sign-in, the same sheet, «Подтверждаю».
      const [job] = await prisma.contractorJob.findMany({where: {legacy_order_id: ORDER}});
      const guest = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await guest.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const sheet = await guest.newPage();
      sheet.on('pageerror', (error: Error) => failures.push(`${look}: contractor page error ${error.message}`));
      await sheet.goto(`${BASE}/job/${jobToken(job.job_id)}`);
      await sheet.getByRole('button', {name: 'Подтверждаю, приеду'}).waitFor({state: 'visible', timeout: 15_000});
      assert.doesNotMatch(await sheet.locator('main').innerText(), /\$|ящик|555-0101/i);
      await readable(sheet.locator('main'), 'the contractor page');
      if (theme === 'light') await shot('7-contractor-page', sheet, true);
      await sheet.getByRole('button', {name: 'Подтверждаю, приеду'}).click();
      await sheet.getByText('Вы подтвердили, что приедете').waitFor({state: 'visible', timeout: 15_000});
      await guest.close();
      await prisma.twilioMessage.update({where: {message_sid: job.message_sid!}, data: {status: 'delivered'}});

      const after = await project(ORDER);
      await openProjectPanel(after, 'docs');
      const line = after.locator(`[data-contractor-job="${job.job_id}"]`);
      await line.waitFor({state: 'visible', timeout: 15_000});
      assert.match(await line.innerText(), /Доставлено[\s\S]*Приезд подтверждён/);
      await line.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      await readable(after.locator('.cjw-bar'), 'the bar after the answer');
      await shot('8-project-confirmed');

      await prisma.contractorJob.updateMany({where: {legacy_order_id: ORDER}, data: {confirmed_at: null, opened_at: null}});
      await prisma.twilioMessage.update({where: {message_sid: job.message_sid!}, data: {status: 'undelivered', error_code: '30003'}});
      const lost = await project(ORDER);
      await openProjectPanel(lost, 'docs');
      const failed = lost.locator(`[data-contractor-job="${job.job_id}"]`);
      await failed.getByText('Не доставлено').waitFor({state: 'visible', timeout: 15_000});
      await failed.evaluate((el: HTMLElement) => el.scrollIntoView({block: 'center'}));
      await readable(lost.locator('.cjw-bar'), 'the bar after a lost SMS');
      await shot('9-project-not-delivered');
      await clearJobs();
      await context.close();
      console.log(`Contractor job: ${look} opened`);
    }
    assert.deepEqual(failures, []);
  } finally {
    await browser?.close();
    await prisma.contractorJob.deleteMany({where: {legacy_order_id: ORDER}});
    await prisma.twilioMessage.deleteMany({where: {message_sid: {startsWith: 'SM-shot-'}}});
    await prisma.contractor.deleteMany({where: {contractor_id: {in: contractorIds}}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
