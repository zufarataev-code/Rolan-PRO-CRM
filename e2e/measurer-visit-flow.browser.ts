import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28: a measurement in the calendar opens the client and the project, not the measurement window.
// «Я на объекте» comes first and works without «Выехал»; the measurement opens from its own button and always leads
// back to the project; the stage «Замер» opens a card with the sizes, or «Добавить размеры» when there are none.
// Owner, 2026-12-29: one cabinet. «Сегодня» is a list and nothing else, «Выехал на объект» stands inside the project
// and only on the day of the measure, one «неделя, месяц» switch, coloured icons below, the header under the clock.
// Invented clients. A save is answered here, nothing is sent to anyone, the workspace is restored after.
const OUT = 'test-results/measurer-visit-flow';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const FRESH = 'visit-fresh';
const SIZED = 'visit-sized';
const AHEAD = 'visit-ahead';
/** The clock and the battery of his iPhone take this much of the top, the home line this much of the bottom. */
const NOTCH = {top: 59, topMax: 59, bottom: 34, bottomMax: 34};
const ADDRESS = '100 Test Street, Los Angeles, CA 90017';
const mm = (inches: number) => Math.round(inches * 2540) / 100;
type Role = 'measurer' | 'owner' | 'manager';
const LOOKS: Array<[Role, 'light' | 'emerald', number]> = [
  ['measurer', 'light', 390], ['measurer', 'emerald', 390], ['measurer', 'light', 1440], ['measurer', 'emerald', 1440],
  ['owner', 'light', 390], ['owner', 'emerald', 1440], ['manager', 'emerald', 390], ['manager', 'light', 1440],
];

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const cards = ((original.payload as any).users || []) as any[];
  const codes: Record<Role, string> = {measurer: ROLE_CODES.CONSULTANT, owner: ROLE_CODES.OWNER, manager: ROLE_CODES.MANAGER};
  const people = {} as Record<Role, {user: any; card: any}>;
  for (const role of Object.keys(codes) as Role[]) {
    const user = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: codes[role] as any}}}}, orderBy: {email: 'asc'}});
    const card = cards.find((item) => item.role === role);
    assert.ok(card, `the test workspace has no ${role} card`);
    people[role] = {user, card};
  }
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  try {
    for (const {user, card} of Object.values(people)) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    const payload = structuredClone(original.payload) as any;
    // Today in Los Angeles, close to now, so the visit is neither late nor on another calendar day.
    const hour = Number(new Date().toLocaleString('en-US', {hour: '2-digit', hourCycle: 'h23', timeZone: 'America/Los_Angeles'}));
    const at = new Date(Date.now() + (hour === 23 ? 0 : 15) * 60_000).toISOString();
    const ahead = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const order = (id: string, number: string, clientId: string, extra: any) => ({
      id, number, clientId, address: ADDRESS, title: 'QA', status: 'measurement_scheduled', createdAt: new Date(Date.now() - 86_400_000).toISOString(),
      managerId: people.manager.card.id, measurerId: people.measurer.card.id, measurementAt: at, serviceType: 'solar_film', serviceTypes: ['solar_film'],
      offeringIds: ['visit-film'], offeringUnits: {'visit-film': 'sqft'}, installerIds: [], extraServices: [], extraExpenses: [], payments: [], timeline: [], paid: 0, measurements: {rooms: []}, ...extra});
    payload.settings = {...payload.settings, serviceOfferings: [...(payload.settings?.serviceOfferings || []), {id: 'visit-film', name: 'Солнцезащитная плёнка', unit: 'sqft', serviceType: 'solar_film', pricePerSqft: 20, active: true}]};
    payload.clients = [
      {id: 'visit-c1', name: 'Анна Тестова', phone: '+13105551801', email: 'anna@example.com', address: ADDRESS, createdAt: at},
      {id: 'visit-c2', name: 'Борис Пример', phone: '+13105551802', email: 'boris@example.com', address: ADDRESS, createdAt: at},
      {id: 'visit-c3', name: 'Вера Образцова', phone: '+13105551803', email: 'vera@example.com', address: ADDRESS, createdAt: at}];
    payload.orders = [
      order(FRESH, 'QA-201', 'visit-c1', {}),
      order(AHEAD, 'QA-203', 'visit-c3', {measurementAt: ahead}),
      // The sizes were marked «со слов клиента» yesterday and the visit was booked after that: it is still ahead.
      order(SIZED, 'QA-202', 'visit-c2', {measurementBy: 'client', measurementDoneAt: new Date(Date.now() - 86_000_000).toISOString(), timeline: [{key: 'measurement_scheduled', at: new Date(Date.now() - 3_600_000).toISOString(), by: people.owner.card.id}], measurements: {rooms: [{id: 'visit-room', name: 'Гостиная', windows: [
        {id: 'visit-w1', name: 'Окно 1', qty: 1, measureScope: 'solar_film', offeringId: 'visit-film', width: mm(36), height: mm(72), pricePerSqft: 20},
        {id: 'visit-w2', name: 'Окно 2', qty: 2, measureScope: 'solar_film', offeringId: 'visit-film', width: mm(48), height: mm(60), pricePerSqft: 20}]}]}})];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const [role, theme, width] of LOOKS) {
      const phone = width < 500;
      const look = `${role}-${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const iphone = phone && role === 'measurer';
      const context = await browser.newContext({viewport: iphone ? {width: 430, height: 932} : {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); } catch { /* about:blank has no storage */ }`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: people[role].user.email, password}});
      assert.equal(login.status(), 200, `${look}: login failed`);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // Nothing is written and nobody gets a message: saves are answered here, every other write is stopped and listed.
      const writes: string[] = [];
      await context.route('**/api/**', (route: any) => {
        const request = route.request();
        if (request.method() === 'GET' || request.method() === 'HEAD') return route.continue();
        const path = new URL(request.url()).pathname;
        if (path === '/api/v1/legacy-crm/state') return route.fulfill({json: {data: {revision: request.postDataJSON()?.revision, updated_at: new Date().toISOString()}}});
        // The office page reads its own mailbox in the background: that asks for incoming mail and writes to nobody.
        if (path === '/api/v1/integrations/gmail/sync') return route.fulfill({status: 503, json: {error: {message: 'stopped by the check'}}});
        writes.push(`${request.method()} ${path}`);
        return route.fulfill({status: 503, json: {error: {message: 'stopped by the check'}}});
      });
      await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) => route.abort());
      const page = await context.newPage();
      if (iphone) await (await context.newCDPSession(page)).send('Emulation.setSafeAreaInsetsOverride', {insets: NOTCH});
      page.on('pageerror', (error: Error) => failures.push(`${look}: page error ${error.message}`));
      page.on('dialog', (dialog: any) => { failures.push(`${look}: a message «${dialog.message()}»`); dialog.dismiss().catch(() => {}); });
      const need = (ok: unknown, text: string) => { if (!ok) failures.push(`${look}: ${text}`); };
      const shot = async (name: string) => {
        await page.waitForTimeout(500);
        const path = `${OUT}/${name}-${look}.jpg`;
        await page.screenshot({path, type: 'jpeg', quality: 80});
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        const data = (await readFile(path)).toString('base64');
        console.log(`@@SHOT ${name}-${look} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${look} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      // The project page: the same one inside the same shell for every role.
      const crm = async (id: string) => {
        for (let i = 0; i < 180; i += 1) {
          for (const frame of page.frames()) {
            const ready = `typeof db !== "undefined" && db && (db.orders || []).some(item => item.id === "${id}") && !document.documentElement.hasAttribute("data-rp-boot") && Boolean(document.querySelector(".project-command-hero"))`;
            if (await frame.evaluate(ready).catch(() => false)) return frame;
          }
          await page.waitForTimeout(250);
        }
        await shot('stuck');
        throw new Error(`the project ${id} did not open, the address is ${page.url()}`);
      };
      const readable = async (frame: any, selector: string, where: string) => {
        const bad = await frame.evaluate(({selector, phone}: any) => {
          const parse = (value: string) => { const m = value.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0]; return [m[0], m[1], m[2], m[3] ?? 1]; };
          const lum = (c: number[]) => c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
          const out: string[] = [];
          for (const el of Array.from(document.querySelectorAll(`${selector}, ${selector} *`)) as HTMLElement[]) {
            const box = el.getBoundingClientRect();
            if (!box.width || !box.height) continue;
            const text = Array.from(el.childNodes).filter((node) => node.nodeType === 3).map((node) => node.textContent?.trim()).join(' ').trim();
            if (phone && el.matches('button, a[href]') && box.height < 43.5) out.push(`«${el.textContent?.trim().slice(0, 30)}» is ${Math.round(box.height)} px high`);
            if (phone && (box.left < -1 || box.right > innerWidth + 1) && text) out.push(`«${text.slice(0, 30)}» leaves the screen`);
            if (!text) continue;
            const layers: number[][] = [];
            let picture = false;
            for (let node: HTMLElement | null = el; node; node = node.parentElement) {
              const style = getComputedStyle(node);
              if (style.backgroundImage !== 'none') { picture = true; break; }
              const colour = parse(style.backgroundColor);
              if (colour[3] > 0) layers.push(colour);
              if (colour[3] === 1) break;
            }
            if (picture || !layers.length || layers[layers.length - 1][3] !== 1) continue;
            const back = layers.reverse().reduce((base, top) => base.map((v, i) => i < 3 ? top[i] * top[3] + v * (1 - top[3]) : 1));
            const a = lum(parse(getComputedStyle(el).color)), b = lum(back);
            const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            if (ratio < 4.5 && !(el as HTMLButtonElement).disabled) out.push(`«${text.slice(0, 30)}» has contrast ${ratio.toFixed(1)}`);
          }
          return out;
        }, {selector, phone});
        for (const text of bad) failures.push(`${look}: ${where}: ${text}`);
      };
      const modules = (frame: any) => frame.locator('.manager-measure-modal');
      const stageOf = async (frame: any) => {
        const stage = frame.locator('.order-clean-stage-btn').filter({hasText: 'Замер'}).first();
        await stage.waitFor({state: 'visible', timeout: 15_000});
        await stage.scrollIntoViewIfNeeded();
        await stage.click();
      };
      try {
        // 1. The calendar: a tap on the measurement opens the project with the client on top.
        await page.goto(`${BASE}/crm/calendar`, {waitUntil: 'domcontentloaded'});
        await page.getByRole('button', {name: 'День', exact: true}).click({timeout: 45_000});
        const event = page.locator(`a[href*="${FRESH}"]:visible`).first();
        await event.waitFor({state: 'visible', timeout: 20_000});
        await shot('1-calendar');
        await event.click();
        const frame = await crm(FRESH);
        await page.waitForTimeout(600);
        need(await modules(frame).count() === 0, 'the calendar still opens the measurement window');
        const hero = frame.locator('.project-command-hero');
        need((await hero.innerText()).includes('Анна Тестова'), 'the project does not show the client');
        need(await hero.locator('a[href^="tel:"]').count() > 0, 'no call link in the project');
        need(await hero.locator('[data-client-address]').count() > 0, 'no map link in the project');
        need(await hero.getByText('WhatsApp').count() > 0, 'no way to write to the client in the project');
        await readable(frame, '.project-command-contacts', 'the client contacts');
        await readable(frame, '.order-clean-topbar .order-clean-heading', 'the client name over the project');
        // This line stands on a gradient, so its letters are compared with the theme: pale on dark, dark on pale.
        const share = await frame.evaluate(() => Array.from(document.querySelectorAll('.project-command-hero .order-clean-progress-summary, .project-command-hero .order-clean-progress-summary *')).map((el) => { const c = (getComputedStyle(el).color.match(/[\d.]+/g) || []).map(Number); return (c[0] + c[1] + c[2]) / 3; })) as number[];
        need(share.length > 0 && share.every((value) => theme === 'emerald' ? value > 190 : value < 110), `the share of work done does not suit the theme: ${share.map(Math.round).join(', ')}`);
        const act = (key: string) => frame.locator(`[data-visit-project-action="${key}"]`);
        if (role === 'manager') {
          need(await frame.locator('[data-measure-visit-project]').count() === 0, 'the office sees the measurer\'s own buttons');
          await shot('2-project');
        } else {
          // 2. «Я на объекте» without «Выехал», before the measurement.
          need(await act('arrive').isVisible(), 'no «Я на объекте»');
          need(/Выехал на объект/.test(await act('depart').innerText()), 'no «Выехал на объект» on the day of the measure');
          need(await act('measure').count() === 0, 'the measurement is offered before the arrival');
          await readable(frame, '[data-measure-visit-project]', 'before the arrival');
          await shot('2-project');
          await act('arrive').click();
          await act('measure').waitFor({state: 'visible', timeout: 10_000});
          const visit = await frame.evaluate(`(() => { const o = db.orders.find(item => item.id === '${FRESH}'); return {arrived: !!o.measureVisit?.startedAt, left: !!o.measureVisit?.enRouteAt, status: o.status}; })()`) as any;
          need(visit.arrived && !visit.left && visit.status === 'measurement_scheduled', `the arrival is wrong: ${JSON.stringify(visit)}`);
          need(await modules(frame).count() === 0, 'the arrival opened the measurement window by itself');
          need(await act('arrive').count() === 0, '«Я на объекте» stays after the arrival');
          await readable(frame, '[data-measure-visit-project]', 'after the arrival');
          need(!(await frame.locator('body').innerText()).includes('Ждём, когда замерщик примет'), 'the next step still waits for the measurer after the arrival');
          await shot('3-on-site');
          // 3. The measurement from its own button, and back to the same project.
          await act('measure').click();
          await modules(frame).waitFor({state: 'visible', timeout: 15_000});
          const back = frame.locator('[data-measure-back-project]');
          need(await back.isVisible(), 'no way back to the project from the measurement');
          await readable(frame, '.manager-measure-footer .measure-visit-chip', 'the visit line of the measurement');
          const line = await frame.evaluate(() => { const chip = document.querySelector('.manager-measure-footer .measure-visit-chip')?.getBoundingClientRect(); const foot = document.querySelector('.manager-measure-footer')?.getBoundingClientRect(); return chip && foot ? chip.width / foot.width : 1; });
          need(!phone || line > 0.85, `the visit line is squeezed to ${Math.round(line * 100)}% of the footer`);
          await shot('4-measurement');
          await back.click();
          await modules(frame).waitFor({state: 'detached', timeout: 10_000});
          need(await hero.isVisible() && await act('measure').isVisible(), 'the way back does not lead to the project');
        }
        // 4. The stage «Замер» without sizes: a card with «Добавить размеры», and only that button opens the window.
        await stageOf(frame);
        const empty = frame.locator('[data-measure-stage="empty"]');
        await empty.waitFor({state: 'visible', timeout: 10_000});
        need(await modules(frame).count() === 0, 'the stage still opens the measurement window');
        await readable(frame, '[data-measure-stage="empty"]', 'the empty stage card');
        await shot('5-stage-empty');
        if (role === 'manager') {
          // The film is still «определить на замере»: the office only books the visit (Owner, 2026-12-26).
          need(await empty.locator('[data-measure-stage-action="sizes"]').count() === 0, 'the office is asked for sizes the visit has to bring');
          need(await empty.locator('[data-measure-stage-action="book"]').isVisible(), 'the office cannot change the visit');
          await empty.locator('.project-sizes-close').click();
        } else {
          await empty.locator('[data-measure-stage-action="sizes"]').click();
          await modules(frame).waitFor({state: 'visible', timeout: 15_000});
          await frame.locator('[data-measure-back-project]').click();
          await modules(frame).waitFor({state: 'detached', timeout: 10_000});
        }
        // 5. The stage «Замер» with sizes: the sizes themselves.
        await page.goto('about:blank');
        await page.goto(`${BASE}/crm/projects/${SIZED}`, {waitUntil: 'domcontentloaded'});
        const sized = await crm(SIZED);
        await page.waitForTimeout(600);
        await stageOf(sized);
        const sizes = sized.locator('[data-measure-stage="sizes"]');
        await sizes.waitFor({state: 'visible', timeout: 10_000});
        const text = (await sizes.innerText()).replace(/\s+/g, ' ');
        need(/Окно 1/.test(text) && /36/.test(text) && /72/.test(text) && /48/.test(text), `the entered sizes are not shown: ${text.slice(0, 200)}`);
        need(await modules(sized).count() === 0, 'the stage with sizes opens the measurement window');
        need(role !== 'measurer' || !/\$/.test(text), 'the measurer sees money');
        await readable(sized, '[data-measure-stage="sizes"]', 'the stage card with sizes');
        await shot('6-stage-sizes');
        await sizes.locator('[data-measure-stage-action="sizes"]').click();
        await modules(sized).waitFor({state: 'visible', timeout: 15_000});
        const wide = await sized.evaluate(() => document.documentElement.scrollWidth - innerWidth);
        need(wide <= 2, `the page scrolls sideways by ${wide}`);
        await sized.locator('[data-measure-back-project]').click();
        await modules(sized).waitFor({state: 'detached', timeout: 10_000});
        need(await sized.locator('.project-command-hero').isVisible(), 'the way back from the sizes does not lead to the project');
        // 6. The measurer's one cabinet: the old address leads into it, «Сегодня» is only a list, the steps are in the project.
        if (role === 'measurer') {
          await page.goto('about:blank');
          await page.goto(`${BASE}/legacy-crm`, {waitUntil: 'domcontentloaded'});
          const view = async (selector: string, where: string) => {
            for (let i = 0; i < 180; i += 1) {
              for (const item of page.frames()) if (await item.locator(selector).first().isVisible().catch(() => false)) return item;
              await page.waitForTimeout(250);
            }
            throw new Error(`${where} did not open, the address is ${page.url()}: ${(await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 300)}`);
          };
          const day = await view('[data-measurer-today]', '«Сегодня»');
          need(new URL(page.url()).pathname === '/crm', `the old address stays open: ${page.url()}`);
          const list = day.locator('[data-measurer-today]');
          const [now, later = ''] = (await list.innerText()).split('Ближайшие замеры');
          need(now.includes('Анна Тестова') && now.includes('Борис Пример') && !now.includes('Вера'), `the measures of today are wrong: ${now.replace(/\s+/g, ' ').slice(0, 300)}`);
          need(later.includes('Вера Образцова'), 'the measure of another day is not listed ahead');
          need(await list.locator('.field-task-status').count() > 0, 'the measure card has no status pill');
          need(!(await list.innerText()).split('\n').some((line: string) => line.trim() === '-'), '«Сегодня» shows a dash instead of a name');
          await readable(day, '[data-measurer-today]', '«Сегодня»');
          await shot('7-measurer-day');
          // One shell from here on: a menu tap never loads the page again and never brings a second menu.
          await page.evaluate('window.sameShell = true');
          const oneShell = async (where: string) => {
            need(await page.evaluate('window.sameShell === true'), `${where}: the page was loaded again`);
            need(new URL(page.url()).pathname.startsWith('/crm'), `${where}: left the CRM for ${page.url()}`);
            for (const item of page.frames().filter((frame: { url(): string }) => frame !== page.mainFrame())) {
              need(!(await item.evaluate(() => [...document.querySelectorAll('.app-topbar, .mobile-primary-nav, .app-sidebar')].some((node) => (node as HTMLElement).getBoundingClientRect().height > 0)).catch(() => false)), `${where}: a second menu or header`);
            }
            if (iphone) {
              const top = await page.evaluate(() => Math.min(...[...document.querySelectorAll('.rp-crm-topbar img, .rp-crm-topbar button, .rp-crm-topbar a')].map((node) => node.getBoundingClientRect()).filter((box) => box.height > 0).map((box) => box.top)));
              need(top >= NOTCH.top, `${where}: the header starts at ${top}, under the clock`);
            }
          };
          await oneShell('«Сегодня»');
          await day.locator(`[data-measure-open="${AHEAD}"]`).click();
          const early = await crm(AHEAD);
          await page.waitForURL(`**/crm/projects/${AHEAD}`, {timeout: 15_000});
          const waits = early.locator('[data-visit-waits]');
          await waits.waitFor({state: 'visible', timeout: 15_000});
          need((await waits.innerText()).includes('100 Test Street') && /\d{1,2}:\d{2}/.test(await waits.innerText()), `no date, time and address before the day: ${await waits.innerText()}`);
          need(await early.locator('[data-visit-project-action]').count() === 0, 'the visit can be started before its day');
          await readable(early, '[data-measure-visit-project]', 'before the day of the measure');
          await oneShell('the project ahead');
          await shot('8-project-ahead');
          const sections: Array<[string, string, string]> = [['Календарь', 'calendar', ''], ['Статистика', 'analytics', '#app'], ['Зарплата', 'payroll', '#app'], ['Задачи', 'tasks', '#app']];
          const menu = phone ? page.locator('.rp-crm-dock') : page.locator('nav[aria-label="Разделы CRM"]:visible').first();
          if (phone) {
            const icons = await menu.locator('img').evaluateAll((nodes: any[]) => nodes.filter((node) => node.complete && node.naturalWidth > 0).map((node) => decodeURIComponent(node.currentSrc || node.src)));
            need(icons.length === 5 && icons.every((src: string) => src.includes('/brand/menu/')), `the icons below are not the coloured ones: ${icons.join(', ')}`);
          }
          for (const [label, name, inside] of sections) {
            await menu.getByRole('link', {name: label}).first().click();
            await page.waitForURL((url: URL) => url.pathname !== '/crm' && !url.pathname.includes(AHEAD), {timeout: 15_000});
            if (inside) {
              await page.waitForTimeout(2_500);
              await view(inside, `«${label}»`);
            } else {
              const week = page.getByRole('button', {name: 'Неделя', exact: true});
              await week.first().waitFor({state: 'visible', timeout: 45_000});
              await week.first().click();
              const map = page.getByRole('button', {name: 'Показать карту'}).filter({visible: true}).first();
              if (await map.count()) await map.click();
              await page.waitForTimeout(1_500);
              need(await page.locator('button:visible').filter({hasText: /недел/i}).count() === 1, `«неделя» stands ${await page.locator('button:visible').filter({hasText: /недел/i}).count()} times on the calendar`);
              need(await page.locator('button:visible').filter({hasText: /месяц/i}).count() === 1, '«месяц» is repeated on the calendar');
            }
            await oneShell(`«${label}»`);
            await shot(`9-${name}`);
          }
        }
      } catch (error) {
        failures.push(`${look}: ${String(error).split('\n').slice(0, 3).join(' ')}`);
        await shot('stopped').catch(() => {});
      }
      report[look] = {writes};
      need(!writes.some((line) => /visit|message|sms|whatsapp|mail|send/i.test(line)), `a message to the client was started: ${writes.join(', ')}`);
      await context.close();
      console.log(`The measurer's visit: ${look} checked`);
    }
  } finally {
    await browser?.close();
    for (const {user} of Object.values(people)) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password, legacy_user_ids: user.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'measurer visit flow');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
