import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-29 (phone, PWA): a submitted measurement opens the TZ sheet, and the sheet
// used to fill the screen with no way back. The document stays in the CRM; «← Назад» returns
// to the cabinet. Invented client. Nothing is sent.
const OUT = 'test-results/field-doc-back';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ORDER = 'field-doc-order';
const ADDRESS = '100 Test Street, Los Angeles, CA 90017';
const mm = (inches: number) => Math.round(inches * 2540) / 100;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const cards = ((original.payload as any).users || []) as any[];
  const measurerUser = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.CONSULTANT}}}}, orderBy: {email: 'asc'}});
  const measurerCard = cards.find((item) => item.role === 'measurer');
  assert.ok(measurerCard, 'the test workspace has no measurer card');
  const installerUser = await prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.INSTALLER}}}}, orderBy: {email: 'asc'}});
  const installerCard = cards.find((item) => item.role === 'installer');
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  const restoreUsers = [{user: measurerUser, card: measurerCard}, installerUser && installerCard ? {user: installerUser, card: installerCard} : null].filter(Boolean) as Array<{user: any; card: any}>;
  try {
    for (const {user, card} of restoreUsers) {
      await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    }
    const payload = structuredClone(original.payload) as any;
    const at = new Date(Date.now() - 3_600_000).toISOString();
    payload.settings = {...payload.settings, serviceOfferings: [...(payload.settings?.serviceOfferings || []), {id: 'field-doc-film', name: 'Солнцезащитная плёнка', unit: 'sqft', serviceType: 'solar_film', pricePerSqft: 20, active: true}]};
    payload.clients = [{id: 'field-doc-c1', name: 'Анна Тестова', phone: '+13105551801', email: 'anna@example.com', address: ADDRESS, createdAt: at}];
    payload.orders = [{
      id: ORDER, number: 'QA-DOC', clientId: 'field-doc-c1', address: ADDRESS, title: 'QA', status: 'measurement_done',
      createdAt: at, managerId: cards.find((item) => item.role === 'manager')?.id, measurerId: measurerCard.id,
      installerIds: installerCard ? [installerCard.id] : [], measurementAt: at, measurementDoneAt: at, measurementHandedInAt: at,
      serviceType: 'solar_film', serviceTypes: ['solar_film'], offeringIds: ['field-doc-film'], offeringUnits: {'field-doc-film': 'sqft'},
      extraServices: [], extraExpenses: [], payments: [], timeline: [{key: 'measurement_done', at, by: measurerCard.id}], paid: 0,
      measurements: {rooms: [{id: 'field-doc-room', name: 'Гостиная', windows: [
        {id: 'field-doc-w1', name: 'Окно 1', qty: 1, measureScope: 'solar_film', offeringId: 'field-doc-film', width: mm(36), height: mm(72), pricePerSqft: 20},
      ]}]},
    }];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const looks: Array<{role: 'measurer' | 'installer'; user: any; standalone: boolean; theme: 'light' | 'emerald'}> = [
      {role: 'measurer', user: measurerUser, standalone: false, theme: 'light'},
      {role: 'measurer', user: measurerUser, standalone: true, theme: 'light'},
      {role: 'measurer', user: measurerUser, standalone: false, theme: 'emerald'},
    ];
    if (installerUser && installerCard) looks.push({role: 'installer', user: installerUser, standalone: false, theme: 'light'});

    for (const look of looks) {
      const name = `${look.role}-${look.standalone ? 'pwa' : 'phone'}-${look.theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 2});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', '${look.theme}'); } catch {}`);
      if (look.standalone) {
        await context.addInitScript(`(() => {
          const original = window.matchMedia.bind(window);
          window.matchMedia = (query) => {
            if (String(query).includes('display-mode: standalone') || String(query).includes('display-mode: fullscreen')) {
              return { matches: true, media: query, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent() { return false; }, onchange: null };
            }
            return original(query);
          };
          try { Object.defineProperty(window.navigator, 'standalone', { configurable: true, get: () => true }); } catch {}
        })();`);
      }
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: look.user.email, password}});
      assert.equal(login.status(), 200, `${name}: login failed`);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      await context.route('**/api/**', (route: any) => {
        const request = route.request();
        if (request.method() === 'GET' || request.method() === 'HEAD') return route.continue();
        const path = new URL(request.url()).pathname;
        if (path === '/api/v1/legacy-crm/state') return route.fulfill({json: {data: {revision: request.postDataJSON()?.revision, updated_at: new Date().toISOString()}}});
        return route.fulfill({status: 503, json: {error: {message: 'stopped by the check'}}});
      });
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${name}: page error ${error.message}`));
      const shot = async (label: string) => {
        await page.waitForTimeout(400);
        await page.screenshot({path: `${OUT}/${label}-${name}.png`, fullPage: false});
      };
      const crm = async () => {
        for (let i = 0; i < 180; i += 1) {
          for (const frame of page.frames()) {
            const ready = await frame.evaluate(`typeof db !== "undefined" && db && (db.orders || []).some(item => item.id === "${ORDER}") && !document.documentElement.hasAttribute("data-rp-boot")`).catch(() => false);
            if (ready) return frame;
          }
          await page.waitForTimeout(250);
        }
        await shot('stuck');
        throw new Error(`${name}: the cabinet did not open, ${page.url()}`);
      };
      try {
        await page.goto(`${BASE}/legacy-crm#/order/${ORDER}`, {waitUntil: 'domcontentloaded'});
        const frame = await crm();
        await frame.locator('.project-command-hero, .order-clean-shell, .app-shell').first().waitFor({state: 'visible', timeout: 20_000});
        const cabinetText = await frame.locator('body').innerText();
        if (!/QA-DOC|Анна Тестова|Сегодня|Замер/.test(cabinetText)) failures.push(`${name}: the submitted measurement did not open`);
        await shot('1-cabinet');
        await frame.evaluate(`openTechnicalSheet('${ORDER}')`);
        const back = frame.getByRole('button', {name: '← Назад'}).first();
        await back.waitFor({state: 'visible', timeout: 10_000});
        const sheet = await frame.locator('body').innerText();
        if (!/ТЗ-лист/.test(sheet)) failures.push(`${name}: the TZ sheet did not open`);
        const contrastOf = (el: HTMLElement) => {
          const parse = (value: string) => (value.match(/[\d.]+/g) || []).map(Number);
          const lum = (c: number[]) => c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          const ink = lum(parse(getComputedStyle(el).color));
          let groundEl: HTMLElement | null = el;
          let ground = parse(getComputedStyle(el).backgroundColor);
          while (groundEl && (ground[3] ?? 1) < 0.9) {
            groundEl = groundEl.parentElement;
            if (!groundEl) break;
            ground = parse(getComputedStyle(groundEl).backgroundColor);
          }
          const g = lum(ground);
          return (Math.max(ink, g) + 0.05) / (Math.min(ink, g) + 0.05);
        };
        const contrast = await back.evaluate(contrastOf);
        if (contrast < 4.5) failures.push(`${name}: «← Назад» contrast is ${contrast.toFixed(1)}`);
        const titleContrast = await frame.locator('.rp-doc-bar h3, .rp-print-bar b').first().evaluate((el: HTMLElement) => {
          const parse = (value: string) => (value.match(/[\d.]+/g) || []).map(Number);
          const lum = (c: number[]) => c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          const ink = lum(parse(getComputedStyle(el).color));
          let groundEl: HTMLElement | null = el;
          let ground = parse(getComputedStyle(el).backgroundColor);
          while (groundEl && (ground[3] ?? 1) < 0.9) {
            groundEl = groundEl.parentElement;
            if (!groundEl) break;
            ground = parse(getComputedStyle(groundEl).backgroundColor);
          }
          const g = lum(ground);
          return {ratio: (Math.max(ink, g) + 0.05) / (Math.min(ink, g) + 0.05), text: el.textContent || ''};
        });
        if (!/ТЗ-лист/.test(titleContrast.text) || titleContrast.ratio < 4.5) failures.push(`${name}: the document title is hard to read (${titleContrast.ratio.toFixed(1)})`);
        const box = await back.boundingBox();
        if (!box || box.y < 0 || box.height < 40) failures.push(`${name}: «← Назад» is hidden or too small`);
        if (box && box.width > 180) failures.push(`${name}: «← Назад» is a full-width slab (${Math.round(box.width)} px)`);
        const surface = await frame.evaluate((theme: string) => {
          const sheet = document.querySelector('.modal-content:has(.tech-sheet), .tech-sheet') as HTMLElement | null;
          const bar = document.querySelector('.rp-doc-bar') as HTMLElement | null;
          const parse = (value: string) => (value.match(/[\d.]+/g) || []).map(Number);
          const lum = (el: HTMLElement | null) => {
            if (!el) return -1;
            const c = parse(getComputedStyle(el).backgroundColor);
            return c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          };
          const label = document.querySelector('.tech-sheet svg text') as SVGTextElement | null;
          const labelFill = label ? getComputedStyle(label).fill : '';
          return {sheet: lum(sheet), bar: lum(bar), labelFill, theme};
        }, look.theme);
        if (look.theme === 'light' && (surface.sheet < 0.7 || surface.bar < 0.7)) failures.push(`${name}: light theme still shows a dark document (${JSON.stringify(surface)})`);
        if (look.theme === 'emerald' && surface.sheet > 0.4) failures.push(`${name}: dark theme lost the dark document (${JSON.stringify(surface)})`);
        if (surface.labelFill && !/rgb\(\s*0,\s*0,\s*0\s*\)|#000/.test(surface.labelFill)) failures.push(`${name}: window dimension labels are ${surface.labelFill}`);
        const pagesBefore = page.context().pages().length;
        if (pagesBefore !== 1) failures.push(`${name}: the document opened another window`);
        await shot('2-document');
        await back.click();
        await back.waitFor({state: 'hidden', timeout: 10_000}).catch(() => {});
        await frame.waitForTimeout(400);
        const after = await frame.locator('body').innerText();
        if (/ТЗ-лист монтажа/.test(after) && await frame.getByRole('button', {name: '← Назад'}).count()) failures.push(`${name}: «← Назад» did not leave the TZ sheet`);
        if (!/QA-DOC|Анна Тестова|Сегодня|Замер/.test(after)) failures.push(`${name}: after Назад the cabinet is gone`);
        if (page.url().includes('about:blank') || /application\/pdf/.test(page.url())) failures.push(`${name}: the phone left the CRM`);
        await shot('3-returned');
        report[name] = {url: page.url(), standalone: look.standalone};
      } catch (error) {
        failures.push(`${name}: ${String(error).split('\n').slice(0, 3).join(' ')}`);
        await shot('stopped').catch(() => {});
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    for (const {user} of restoreUsers) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password, legacy_user_ids: user.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'field document back');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
