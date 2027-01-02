import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Phone measurement: quantity can be typed, a saved window stays in flow, photos retry, submit never sticks.
const OUT = 'test-results/measure-qty-submit';
const ART = process.env.E2E_ARTIFACTS_DIR || '/opt/cursor/artifacts';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const OID = 'qty-phone';
const mm = (inches: number) => Math.round(inches * 2540) / 100;

async function shot(page: any, name: string) {
  await mkdir(OUT, {recursive: true});
  await mkdir(ART, {recursive: true});
  const path = `${OUT}/${name}.png`;
  await page.screenshot({path, type: 'png'});
  await writeFile(`${ART}/${name}.png`, await readFile(path));
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const password = randomUUID();
  const failures: string[] = [];
  const check = (ok: unknown, text: string, detail?: unknown) => { if (!ok) failures.push(`${text}${detail ? ` ${JSON.stringify(detail)}` : ''}`); };
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const payload = structuredClone(original.payload) as any;
    payload.settings = {...payload.settings, testingMode: {on: true}, inputUnits: 'inches', serviceOfferings: [...(payload.settings?.serviceOfferings || []), {id: 'qty-film', name: 'Солнцезащитная плёнка', unit: 'sqft', serviceType: 'solar_film', pricePerSqft: 20, active: true}]};
    payload.clients = [{id: 'qty-c1', name: 'Анна Тестова', phone: '+13105551901', email: 'anna@example.com', address: '1 Test St, Los Angeles, CA', createdAt: new Date().toISOString()}];
    payload.orders = [{
      id: OID, number: 'QA-390', clientId: 'qty-c1', status: 'measurement_scheduled', title: 'QA', address: '1 Test St, Los Angeles, CA',
      createdAt: new Date().toISOString(), measurementAt: new Date().toISOString(), serviceType: 'solar_film', serviceTypes: ['solar_film'],
      offeringIds: ['qty-film'], offeringUnits: {'qty-film': 'sqft'}, paid: 0, payments: [], installerIds: [], extraExpenses: [], extraServices: [], timeline: [],
      measurements: {rooms: [{id: 'qty-room', name: 'Гостиная', windows: [{
        id: 'qty-w1', name: 'Окно 1', qty: 1, width: mm(36), height: mm(60), actualWidth: mm(36), actualHeight: mm(60),
        winType: 'single_hung', measureScope: 'solar_film', offeringId: 'qty-film', catalogId: null, measurementSource: 'CUSTOMER', panels: [],
      }]}]},
    }];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    const context = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', isMobile: true, hasTouch: true, deviceScaleFactor: 2});
    await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); } catch {}`);
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
    assert.equal(login.status(), 200, 'login failed');
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));

    let saveMode: 'ok' | 'fail' | 'slow' = 'ok';
    let saveFailsLeft = 0;
    await context.route('**/api/v1/legacy-crm/state', async (route: any) => {
      if (route.request().method() === 'GET') return route.continue();
      if (saveMode === 'slow') await new Promise((resolve) => setTimeout(resolve, 2500));
      if (saveMode === 'fail' && saveFailsLeft > 0) {
        saveFailsLeft -= 1;
        return route.fulfill({status: 500, json: {errors: [{message: 'сервер недоступен'}]}});
      }
      return route.fulfill({json: {data: {revision: (route.request().postDataJSON()?.revision || 1) + 1, updated_at: new Date().toISOString()}}});
    });
    let photoMode: 'ok' | 'fail' = 'ok';
    let photoFailsLeft = 0;
    await context.route('**/api/v1/files/**', async (route: any) => {
      const url = route.request().url();
      if (url.includes('/config')) return route.fulfill({json: {data: {enabled: true}}});
      if (url.includes('/upload-url')) {
        if (photoMode === 'fail' && photoFailsLeft > 0) {
          photoFailsLeft -= 1;
          return route.fulfill({status: 500, json: {errors: [{message: 'хранилище не ответило'}]}});
        }
        return route.fulfill({json: {data: {key: 'crm/test.jpg', upload_url: BASE + '/e2e-upload', view_url: '/api/v1/files/view?key=crm/test.jpg'}}});
      }
      return route.continue();
    });
    await context.route('**/e2e-upload', (route: any) => route.fulfill({status: 200, body: ''}));

    const page = await context.newPage();
    page.on('pageerror', (error: Error) => failures.push(error.message));
    page.on('dialog', (dialog: any) => dialog.dismiss().catch(() => {}));
    await page.goto(`${BASE}/legacy-crm?workspace=project&check=1#/order/${OID}`, {waitUntil: 'domcontentloaded'});
    await page.waitForFunction('typeof db !== "undefined" && db && (db.orders || []).length > 0 && !document.documentElement.hasAttribute("data-rp-boot")', undefined, {timeout: 30_000});
    const frame = page.frames().find((item: { [key: string]: unknown }) => item !== page.mainFrame()) || page;
    await frame.evaluate(`document.documentElement.setAttribute('data-rp-crm-theme','light'); openManagerMeasureModal('${OID}', {force: true})`);
    await frame.waitForSelector('#mm-v2-qty', {timeout: 15_000});

    const qty = frame.locator('.mm-v2 #mm-v2-qty');
    check(await qty.getAttribute('readonly') == null && await qty.getAttribute('disabled') == null, 'quantity is not locked');
    await qty.click();
    await qty.fill('');
    await qty.type('12');
    await qty.blur();
    await frame.waitForTimeout(400);
    check(await frame.evaluate(`windowQtyOf(getOrder('${OID}').measurements.rooms[0].windows[0])`) === 12, 'typed 12 is saved');
    await shot(page, 'measure_qty_12_light_390');

    await qty.click();
    await qty.fill('');
    await qty.type('0');
    await qty.blur();
    await frame.waitForTimeout(400);
    const zero = await frame.evaluate(`({qty: windowQtyOf(getOrder('${OID}').measurements.rooms[0].windows[0]), area: windowActualAreaSqft(getOrder('${OID}').measurements.rooms[0].windows[0]), text: document.querySelector('.mm-v2')?.innerText || ''})`);
    check(zero.qty === 0 && zero.area === 0, 'typed 0 is saved and area is 0', zero);
    await shot(page, 'measure_qty_0_light_390');

    await qty.click();
    await qty.fill('1');
    await qty.blur();
    await frame.locator('.mm-v2 #mm-width-qty-w1').fill('36');
    await frame.locator('.mm-v2 #mm-height-qty-w1').fill('60');
    await frame.locator('.mm-v2 #mm-height-qty-w1').dispatchEvent('change');
    await frame.waitForTimeout(900);
    const saved = await frame.evaluate(`(() => {
      const lum = (rgb) => { const m = (rgb.match(/[\\d.]+/g) || []).map(Number); const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]); };
      const ratio = (el) => { const s = getComputedStyle(el); let node = el, bg = s.backgroundColor; while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) { node = node.parentElement; bg = node ? getComputedStyle(node).backgroundColor : 'rgb(255,255,255)'; } const a = lum(s.color), b = lum(bg); return Math.round(((Math.max(a,b)+0.05)/(Math.min(a,b)+0.05))*100)/100; };
      const card = document.querySelector('.mm-v2-saved');
      const title = card?.querySelector('b');
      const line = card?.querySelector('span');
      const done = document.querySelector('.mm-v2-saved-actions .done');
      const chips = document.querySelector('.mm-v2-chips');
      const chip = chips?.querySelector('.mm-v2-chip');
      const stage = document.querySelector('.mm-v2-card');
      const box = (el) => el ? el.getBoundingClientRect() : null;
      const overlap = (a, b) => a && b && a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
      const chipBox = box(chip), chipsBox = box(chips);
      return {
        saved: !!card, more: !!document.querySelector('.mm-v2-saved-actions .more'), done: !!done, add: !!document.querySelector('.mm-v2-sticky-add'),
        title: title?.innerText || '', titleRatio: title ? ratio(title) : 0, lineRatio: line ? ratio(line) : 0, doneRatio: done ? ratio(done) : 0,
        doneBorder: done ? getComputedStyle(done).borderTopWidth : '0',
        chipsClipped: !chipBox || !chipsBox || chipBox.top < chipsBox.top - 1 || chipBox.bottom > chipsBox.bottom + 1 || chipBox.height < 24,
        overlapsChips: overlap(box(card), chipsBox), overlapsCard: overlap(box(card), box(stage)),
        underTop: card ? box(card).top < 8 : true,
        chipText: chip?.innerText || '',
      };
    })()`);
    check(saved.saved && saved.more && saved.done && saved.add, 'after save the window stays in flow', saved);
    check(saved.titleRatio >= 4.5 && saved.lineRatio >= 4.5 && saved.doneRatio >= 4.5 && parseFloat(saved.doneBorder) >= 2, 'after-save text and Готово are readable', saved);
    check(!saved.overlapsChips && !saved.overlapsCard && !saved.chipsClipped && !saved.underTop, 'after-save card pushes content and does not cover chips', saved);
    const drawing = await frame.evaluate(`(() => { const svg = document.querySelector('.mm-v2-card .mm-v2-draw'); const card = document.querySelector('.mm-v2-saved'); const title = card?.querySelector('b'); const head = document.querySelector('.manager-measure-modal .modal-header, .manager-measure-modal .manager-measure-head, .manager-measure-modal'); const body = document.querySelector('.manager-measure-body'); if (!svg || !card || !title || !body) return {ok:false}; const a = svg.getBoundingClientRect(), b = card.getBoundingClientRect(), t = title.getBoundingClientRect(), bodyBox = body.getBoundingClientRect(); return {ok: a.height > 40 && a.top >= b.bottom - 1 && t.top >= bodyBox.top - 1 && t.bottom <= bodyBox.bottom && /сохранено/.test(title.innerText), drawTop: a.top, savedBottom: b.bottom, titleTop: t.top, bodyTop: bodyBox.top, scroll: body.scrollTop, title: title.innerText}; })()`);
    check(drawing.ok, 'saved title and window drawing stay fully visible', drawing);
    await shot(page, 'measure_after_save_light_390');

    if (await frame.locator('#crm-notice-ok').count()) await frame.locator('#crm-notice-ok').click();
    await frame.locator('.mm-v2-saved-actions .more').click();
    await frame.waitForTimeout(400);
    const secondId = await frame.evaluate(`getOrder('${OID}').measurements.rooms[0].windows[1]?.id`);
    check(!!secondId, 'second window opened');
    await frame.locator(`.mm-v2 #mm-width-${secondId}`).fill('30');
    await frame.locator(`.mm-v2 #mm-height-${secondId}`).fill('48');
    await frame.locator(`.mm-v2 #mm-height-${secondId}`).dispatchEvent('change');
    await frame.waitForTimeout(500);
    check(await frame.evaluate(`getOrder('${OID}').measurements.rooms[0].windows.length`) === 2, 'second window saved');

    const jpeg = Buffer.from(await page.evaluate(`(() => { const c = document.createElement('canvas'); c.width = 32; c.height = 32; const x = c.getContext('2d'); x.fillStyle = '#14805a'; x.fillRect(0, 0, 32, 32); return c.toDataURL('image/jpeg', 0.8).split(',')[1]; })()`), 'base64');
    photoMode = 'ok';
    const chooser = page.waitForEvent('filechooser');
    await frame.locator('.mm-v2 .mm-v2-photo').click();
    await (await chooser).setFiles({name: 'window.jpg', mimeType: 'image/jpeg', buffer: jpeg});
    await frame.waitForFunction(`(getOrder('${OID}').photos || []).length >= 1`, undefined, {timeout: 15_000}).catch(() => {});
    const photoOk = await frame.evaluate(`({n: (getOrder('${OID}').photos || []).length, queue: state._mmPhotoQueue, text: document.querySelector('.mm-v2')?.innerText || ''})`);
    check(photoOk.n >= 1, 'photo upload succeeded', photoOk);
    await shot(page, 'measure_photo_ok_light_390');

    photoMode = 'fail';
    photoFailsLeft = 2;
    const chooser2 = page.waitForEvent('filechooser');
    await frame.locator('.mm-v2 .mm-v2-photo').click();
    await (await chooser2).setFiles({name: 'window2.jpg', mimeType: 'image/jpeg', buffer: jpeg});
    try {
      await frame.waitForSelector('.mm-v2-photo-status.err', {timeout: 12_000});
    } catch (error) {
      const dump = await frame.evaluate(`({text: document.querySelector('.mm-v2')?.innerText || '', queue: state._mmPhotoQueue, photos: (getOrder('${OID}').photos || []).length})`);
      await shot(page, 'measure_photo_error_missing_light_390');
      throw new Error(`photo error UI missing ${JSON.stringify(dump)}`);
    }
    await shot(page, 'measure_photo_error_light_390');
    photoMode = 'ok';
    await frame.locator('.mm-v2-photo-status.err button', {hasText: 'Повторить'}).click();
    await frame.waitForTimeout(1200);
    check(await frame.evaluate(`(getOrder('${OID}').photos || []).length`) >= 2, 'photo retry succeeded');
    await shot(page, 'measure_photo_retry_light_390');

    saveMode = 'slow';
    await frame.locator('.mm-v2-kp').click();
    await frame.waitForTimeout(400);
    const sending = await frame.evaluate(`document.querySelector('.mm-v2-submit')?.innerText || document.body.innerText`);
    check(/Отправляется/.test(sending), 'submit shows sending', sending);
    await frame.waitForTimeout(2800);
    saveMode = 'ok';

    // Reset to an open measurement for the error/retry path.
    await frame.evaluate(`{ const o = getOrder('${OID}'); o.status = 'measurement_scheduled'; delete o.measurementDoneAt; state._mmSubmit = null; refreshManagerMeasureModal('${OID}'); }`);
    saveMode = 'fail';
    saveFailsLeft = 20;
    await frame.locator('.mm-v2-kp').click();
    await frame.waitForSelector('.mm-v2-submit .retry', {timeout: 25_000});
    const err = await frame.locator('.mm-v2-submit').innerText();
    check(/Ошибка/.test(err) && /Повторить/.test(err), 'submit error offers retry', err);
    await shot(page, 'measure_submit_error_light_390');
    saveMode = 'ok';
    await frame.locator('.mm-v2-submit .retry').click();
    await frame.waitForTimeout(1500);
    const done = await frame.evaluate(`({status: getOrder('${OID}').status, text: document.querySelector('.mm-v2-submit')?.innerText || document.body.innerText})`);
    check(done.status === 'measurement_done' || /Сдано/.test(done.text), 'retry submits the measurement', done);
    await shot(page, 'measure_submit_done_light_390');
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('measure qty submit ok');
}

main().catch((error) => { console.error(error); process.exit(1); });
