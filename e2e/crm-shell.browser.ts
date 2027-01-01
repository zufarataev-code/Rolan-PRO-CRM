import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {crmNavFor} from '../src/features/crm-shell/nav';
import {money} from '../src/features/crm-shell/format';

// #578 (Owner, 2026-11-21: «Да всю СРМ»): the owner and managers now land in the new
// /crm interface. This test signs in through the real login form, checks that it opens
// /crm, opens each new screen on a computer and a phone, and fails if a screen does not
// load, throws, or scrolls sideways on the phone. Screenshots go into the job log.
const OUT = 'test-results/crm-shell';

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 60});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

// Owner, 2026-11-28: «нет мобильной версии снова заезжать за экран». On a phone nothing may
// stick out past the right edge: not the new screens, not a working section shown in the
// frame, not the project's working card. Something cut off by a box that hides overflow
// counts too, because the person cannot reach it.
// The phone's own width, not window.innerWidth: on a phone a page wider than the screen
// widens the layout itself (innerWidth grows with it) and only the screenshot shows the cut.
async function sideways(target: any, phoneWidth: number) {
  return target.evaluate((limit: number) => {
    const inner = Math.min(limit, window.innerWidth);
    const offenders: string[] = [];
    if (window.innerWidth > limit + 1) offenders.push(`layout ${window.innerWidth}px wide on a ${limit}px phone`);
    const describe = (el: Element, box: DOMRect, why: string) => {
      const html = el as HTMLElement;
      const name = `${el.tagName.toLowerCase()}${html.id ? '#' + html.id : ''}.${String(html.className || '').split(/\s+/).filter(Boolean).slice(0, 3).join('.')}`;
      return `${why} ${name} w=${Math.round(box.width)} right=${Math.round(box.right)} «${(html.innerText || '').trim().replace(/\s+/g, ' ').slice(0, 40)}»`;
    };
    const shown = (el: Element) => {
      // The content of a closed «details» is laid out but not on screen.
      const closed = el.closest('details:not([open])');
      if (closed && !el.closest('summary')) return false;
      for (let node: Element | null = el; node; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
      }
      return true;
    };
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      const box = (el as HTMLElement).getBoundingClientRect();
      if (!box.width || !box.height || box.right <= inner + 1 || box.left >= inner) continue;
      // A closed side panel waits off screen on purpose.
      if (getComputedStyle(el).position === 'fixed') continue;
      let scrolls = false;
      let cut = false;
      for (let node = el.parentElement; node && node !== document.body; node = node.parentElement) {
        const style = getComputedStyle(node);
        if (getComputedStyle(node).position === 'fixed' && node.getBoundingClientRect().left >= inner) { scrolls = true; break; }
        if (['auto', 'scroll'].includes(style.overflowX) && node.getBoundingClientRect().right <= inner + 1) { scrolls = true; break; }
        if (['hidden', 'clip'].includes(style.overflowX) && node.getBoundingClientRect().right <= inner + 1) {
          // Only visible words or controls that end up out of reach count, not decoration.
          cut = el.children.length === 0 && Boolean((el as HTMLElement).innerText?.trim()) && node.getBoundingClientRect().right < box.right - 1;
          scrolls = !cut;
          break;
        }
      }
      // A table wider than the phone makes the person scroll it sideways: on a phone it is laid out as cards.
      if (scrolls && el.tagName === 'TABLE' && shown(el)) { offenders.push(describe(el, box, 'table')); if (offenders.length >= 8) break; continue; }
      if (scrolls || !shown(el)) continue;
      offenders.push(describe(el, box, cut ? 'cut' : 'wide'));
      if (offenders.length >= 8) break;
    }
    return {scroll: document.documentElement.scrollWidth, inner, offenders};
  }, phoneWidth);
}

/** The working CRM inside the visible frame, once it has drawn its screen. */
async function visibleFrame(page: any) {
  const handle = await page.waitForFunction(() => Array.from(document.querySelectorAll('iframe')).find((frame) => {
    const box = frame.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(frame).visibility === 'hidden') return false;
    for (let node: Element | null = frame; node; node = node.parentElement) if (getComputedStyle(node).display === 'none') return false;
    try { return frame.contentDocument?.readyState === 'complete' && (frame.contentDocument?.body?.innerText || '').trim().length > 20; } catch { return false; }
  }) || null, null, {timeout: 30_000});
  const frame = await handle.asElement()?.contentFrame();
  await frame?.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(1200);
  return frame;
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const failures: string[] = [];
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  let seeded = false;
  let browser: any;
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const viewport of [{width: 1440, height: 900}, {width: 1180, height: 820}, {width: 390, height: 844}, {width: 375, height: 812}]) {
      const phone = viewport.width < 500;
      const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(`pageerror: ${e.message}`));
      const label = String(viewport.width);

      // Sign in the way a person does and record where the login form sends the owner.
      const navigations: string[] = [];
      page.on('framenavigated', (frame: any) => { if (frame === page.mainFrame()) navigations.push(new URL(frame.url()).pathname); });
      await page.goto(base + '/login', {waitUntil: 'networkidle'});
      await page.locator('input[type=email]').fill(owner.email);
      await page.locator('input[type=password]').fill(password);
      const sent = page.waitForRequest((request: any) => request.isNavigationRequest() && new URL(request.url()).pathname !== '/login', {timeout: 20_000});
      await page.locator('button[type=submit]').click();
      const target = new URL((await sent).url()).pathname;
      if (target !== '/crm') failures.push(`${label}: the login form sends the owner to ${target}, not /crm (navigations ${navigations.join(' > ')})`);
      await page.waitForLoadState('networkidle');
      if (new URL(page.url()).pathname !== '/crm') {
        // Production cookies are Secure; on this plain-HTTP CI server sign in again through the API.
        const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      }

      // The one-time «Добавить CRM на телефон?» offer follows the first sign-in; a person answers «Не сейчас».
      const installOffer = page.getByRole('dialog', {name: 'Установка Rolan PRO'});
      if (await installOffer.waitFor({state: 'visible', timeout: 5_000}).then(() => true, () => false)) {
        await installOffer.getByRole('button', {name: 'Не сейчас'}).click();
        await installOffer.waitFor({state: 'hidden'});
      }

      if (!seeded) {
        // Real projects have long names, addresses and e-mails; the empty CI workspace has none.
        let response = await context.request.get(base + '/api/v1/legacy-crm/state');
        if (response.status() === 404) {
          assert.equal((await context.request.put(base + '/api/v1/legacy-crm/state', {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}})).status(), 200);
          response = await context.request.get(base + '/api/v1/legacy-crm/state');
        }
        const state = (await response.json()).data;
        const now = new Date().toISOString();
        const owner = (state.payload.users || []).find((u: any) => u.role === 'owner')?.id || null;
        state.payload.clients = (state.payload.clients || []).filter((c: any) => c.id !== 'e2e-phone-client').concat({id: 'e2e-phone-client', name: 'Константин Александрович Великолепный-Широкоформатный', phone: '+13105550199', email: 'konstantin.aleksandrovich.velikolepny.office.manager@verylongcompanydomain-example.com', source: 'google', createdAt: now, address: '23456 Ventura Boulevard Building C Suite 1200, Woodland Hills, CA 91364-1234'});
        const win = (id: string, name: string) => ({id, name, width: 254, height: 254, qty: 1, pricePerSqft: 14});
        state.payload.orders = (state.payload.orders || []).filter((o: any) => o.id !== 'e2e-phone-order').concat({id: 'e2e-phone-order', number: 'R-261128-999', clientId: 'e2e-phone-client', status: 'measurement_done', createdAt: now, managerId: owner,
          serviceType: 'solar_film', serviceTypes: ['solar_film', 'privacy_film'], installerIds: [], extraServices: [], extraExpenses: [], timeline: [], statusTags: ['no_answer', 'hot'],
          comment: 'Клиент просит позвонить заранее за час до приезда, ворота с кодом, парковка только на улице напротив дома',
          measurements: {rooms: [{id: 'r1', name: 'Гостиная с панорамными окнами на втором этаже', windows: [win('w1', 'Большое панорамное окно слева от камина'), win('w2', 'Раздвижная дверь во двор')]}]}});
        assert.equal((await context.request.put(base + '/api/v1/legacy-crm/state', {data: state})).status(), 200);
        seeded = true;
      }
      const projects = await (await context.request.get(base + '/api/v1/crm-ui/projects')).json().catch(() => null);
      const cards = projects?.data?.columns?.flatMap?.((column: any) => column.cards || []) || [];
      const firstProject = (cards.find((card: any) => card.id === 'e2e-phone-order') || cards[0])?.id;
      if (!cards.some((card: any) => card.id === 'e2e-phone-order')) failures.push(`${label}: the long-named test project is not on the board`);
      const screens: Array<[string, string]> = [['home', '/crm'], ['money', '/crm/money'], ['analytics', '/crm/analytics'], ['projects', '/crm/projects'], ['leads', '/crm/leads'], ['calendar', '/crm/calendar'], ['clients', '/crm/clients'], ['tasks', '/crm/tasks'], ['inventory', '/crm/inventory']];
      if (firstProject) screens.push(['project', `/crm/projects/${encodeURIComponent(firstProject)}`]);
      for (const [name, path] of screens) {
        await page.goto(base + path, {waitUntil: 'networkidle'});
        if (name === 'project') {
          // Owner, 2026-12-14: the card stays inside /crm. One frame, the working card inside it, no jump to the old page.
          const projectUrl = new URL(page.url());
          if (projectUrl.origin !== new URL(base).origin || projectUrl.pathname !== `/crm/projects/${firstProject}`) {
            failures.push(`${name}@${label}: the project did not stay signed in on the same origin (${projectUrl.pathname}${projectUrl.search}${projectUrl.hash})`);
          }
          const frames = await page.locator('iframe[src*="/legacy-crm"]').count();
          if (frames !== 1) failures.push(`${name}@${label}: one working card frame is required, found ${frames}`);
          const frame = await visibleFrame(page).catch(() => null);
          const open = frame ? await frame.locator('.app-shell[data-view="orderDetails"]').first().waitFor({state: 'visible', timeout: 20_000}).then(() => true).catch(() => false) : false;
          const shells = frame ? await frame.locator('.order-clean-shell').count() : 0;
          if (!open || shells !== 1) failures.push(`${name}@${label}: one working card inside the shell is required`);
        } else {
          await page.locator('main h1, h1').first().waitFor({state: 'visible', timeout: 20_000}).catch(() => failures.push(`${name}@${label}: no heading`));
        }
        const broken = await page.getByText(/Не удалось|Ошибка загрузки/).count();
        if (broken) failures.push(`${name}@${label}: the screen shows a load error`);
        if (name === 'home') {
          const indicators = page.locator('[data-owner-sale-indicators]');
          await indicators.waitFor({state:'visible'});
          assert.equal(await indicators.locator('[data-sale-indicator]').count(), 5);
          const response = await context.request.get(base + '/api/v1/crm-ui/owner-home?part=period&period=week&shift=0');
          assert.ok(response.ok());
          const model = (await response.json()).data.periodPulse.salesLifecycle;
          await indicators.locator('[data-sale-indicator="sold"]').click();
          const details=page.locator('[data-sale-details]');
          await details.waitFor({state:'visible'});
          assert.equal(await details.locator('.crm-sale-projects li').count(),model.sold.count);
          const projectLink=details.locator('.crm-sale-project-link').first();
          if (model.sold.count) assert.ok((await projectLink.getAttribute('href'))?.startsWith('/crm/projects/'));
          await indicators.locator('[data-sale-indicator="inProgress"]').click();
          assert.equal(await details.locator('.crm-sale-projects li').count(),model.inProgress.count);
          await indicators.locator('[data-sale-indicator="inProgress"]').click();
          await details.waitFor({state:'hidden'});
          const carry = page.locator('[data-sale-carryover]');
          assert.equal(await carry.locator('[data-carryover-indicator]').count(), 3);
          await carry.locator('[data-carryover-indicator="carryoverNotStarted"]').click();
          await details.waitFor({state:'visible'});
          assert.equal(await details.locator('.crm-sale-projects li').count(),model.carryoverNotStarted.count);
          await carry.locator('[data-carryover-indicator="carryoverNotStarted"]').click();
          await details.waitFor({state:'hidden'});
          const queue = page.locator('[data-active-paid-review]');
          assert.equal(await queue.count(), model.activePaidReview.count > 0 ? 1 : 0);
          if (model.activePaidReview.count > 0) {
            await queue.click();
            assert.equal(await details.locator('.crm-sale-projects li').count(), model.activePaidReview.count);
            assert.ok((await details.innerText()).includes('Есть оплата · аванс требует сверки'));
            await queue.click();
            await details.waitFor({state:'hidden'});
          }
        }
        if (name === 'home' && viewport.width === 375) {
          const group = page.getByRole('group', {name: 'Период', exact: true});
          await group.waitFor({state: 'visible'});
          for (const [title, period] of [['Месяц','month'],['Квартал','quarter'],['Год','year'],['Сегодня','day'],['Неделя','week']]) {
            const [response] = await Promise.all([
              page.waitForResponse((res: any) => { const url = new URL(res.url()); return url.pathname === '/api/v1/crm-ui/owner-home' && url.searchParams.get('part') === 'period' && url.searchParams.get('period') === period; }),
              group.getByRole('button', {name: title, exact: true}).click(),
            ]);
            assert.ok(response.ok(), title);
            const model = (await response.json()).data;
            assert.equal(model.period, period);
            assert.equal(model.periodPulse.period, period);
            assert.equal('calendar' in model, false);
            assert.equal('districts' in model, false);
            await page.locator('[data-owner-period-table]').waitFor({state:'visible'});
            const metrics = page.locator(`[data-owner-period-metrics][data-period="${period}"][data-shift="0"]`);
            await metrics.waitFor({state:'visible'});
            const actualMetrics = await metrics.locator('.crm-m-tile-value').allTextContents();
            assert.deepEqual(actualMetrics, [
              money(model.periodPulse.totals.revenue), money(model.periodPulse.totals.received),
              money(model.periodPulse.totals.payrollToPay), String(model.periodPulse.totals.works),
            ], "visible figures must come from the exact selected period");
            assert.equal(await page.locator('[data-owner-current-metrics] .crm-m-tile-value').count(), 4);

            const ownsScroll = await page.locator('[data-owner-period-table] thead').evaluate((head:HTMLElement) =>
              head.offsetParent === head.closest('[data-owner-period-table]'));
            assert.ok(ownsScroll, "hidden financial header must stay inside its own scroll port");
            const periodLayout = await sideways(page, viewport.width);
            assert.ok(periodLayout.scroll <= periodLayout.inner && !periodLayout.offenders.length, JSON.stringify(periodLayout));
          }
        }
        if (phone) {
          // Folded blocks («Дозвон по источникам») must fit too once opened.
          await page.evaluate(() => document.querySelectorAll('main details, .rp-crm details').forEach((details) => ((details as HTMLDetailsElement).open = true)));
          const result = await sideways(page, viewport.width);
          if (result.scroll > result.inner || result.offenders.length) failures.push(`${name}@${label} scrolls sideways: ${JSON.stringify(result)}`);
        }
        if (await installOffer.count()) failures.push(`${name}@${label}: the one-time install offer came back after «Не сейчас»`);
        await shot(page, `${name}-${label}`);
      }
      if (!phone) {
        // Owner, 2026-12-17 (iPad landscape, «искривления»): in «Список» the heading row and every project row
        // grew to about 300 px because the next-step column was squeezed to one letter. Rows stay compact.
        await page.goto(base + '/crm/projects', {waitUntil: 'networkidle'});
        await page.getByRole('tab', {name: /Список/}).first().click();
        const table = page.locator('[data-project-list] table');
        if (!(await table.waitFor({state: 'visible', timeout: 20_000}).then(() => true, () => false))) failures.push(`projects-list@${label}: the list did not show`);
        else {
          const heights = await table.evaluate((node: HTMLTableElement) => ({
            head: Math.round(node.tHead?.getBoundingClientRect().height ?? 0),
            rows: Array.from(node.tBodies[0]?.rows ?? []).map((row) => Math.round(row.getBoundingClientRect().height)),
          }));
          if (!heights.rows.length) failures.push(`projects-list@${label}: no project rows`);
          if (heights.head > 60) failures.push(`projects-list@${label}: the heading row is ${heights.head} px tall`);
          const tall = heights.rows.filter((height: number) => height > 120);
          if (tall.length) failures.push(`projects-list@${label}: ${tall.length} rows taller than 120 px (${tall.slice(0, 5).join(', ')})`);
        }
        await shot(page, `projects-list-${label}`);
        await page.getByRole('tab', {name: /Доска/}).first().click();
      }
      // Unified communications: use only synthetic read fixtures, never an actual provider or an outbound API.
      const gmailStatus = '**/api/v1/integrations/gmail/status';
      const gmailMessages = '**/api/v1/integrations/gmail/messages';
      const gmailLabels = '**/api/v1/integrations/gmail/labels';
      const gmailRead = '**/api/v1/integrations/gmail/messages/synthetic-email';
      let readRequests = 0;
      const twilioMessages = '**/api/v1/integrations/twilio/messages';
      const mockRead = (data: unknown) => async (route: any) =>
        route.request().method() === 'GET' ? route.fulfill({json: {data}}) : route.abort();
      await page.route(gmailStatus, mockRead({connected: true, email_address: 'office@example.test', last_synced_at: null, sync_error: null}));
      await page.route(gmailMessages, mockRead({messages: [{
        id: 'synthetic-email', thread_id: 'synthetic-thread', direction: 'inbound',
        sender_email: 'customer@example.test', sender_name: 'Synthetic mail contact', recipient_emails: ['office@example.test'],
        subject: 'Synthetic consultation', snippet: 'Synthetic mail body', body: 'Synthetic mail body',
        is_unread: true, label_ids: ['INBOX', 'UNREAD'], sent_at: '2026-12-15T12:00:00Z', legacy_order_id: 'e2e-phone-order', attachments: [],
      }]}));
      await page.route(gmailLabels, mockRead({labels: []}));
      await page.route(gmailRead, async (route: any) => {
        if (route.request().method() !== 'PATCH' || route.request().postDataJSON()?.action !== 'read') return route.abort();
        readRequests++;
        return route.fulfill({json: {data: {message_id: 'synthetic-email', label_ids: ['INBOX'], is_unread: false}}});
      });
      await page.route(twilioMessages, mockRead({messages: [{
        id: 'synthetic-sms', at: '2026-12-15T13:00:00Z', orderId: null, clientId: null, channel: 'sms',
        direction: 'in', status: 'received', body: 'Synthetic SMS body', media: [],
        meta: {from: '+15550100000', to: '+15550100001'},
      }]}));
      try {
        await page.goto(base + '/crm/mail', {waitUntil: 'networkidle'});
        const hub = page.getByRole('region', {name: 'Общий список переписок'});
        await hub.getByRole('button', {name: /Synthetic mail contact/}).waitFor({state: 'visible', timeout: 20_000});
        await hub.getByRole('button', {name: /Synthetic SMS body/}).waitFor({state: 'visible', timeout: 20_000});
        await hub.getByRole('button', {name: 'SMS', exact: true}).click();
        assert.equal(await hub.getByRole('button', {name: /Synthetic mail contact/}).count(), 0);
        await hub.getByRole('button', {name: 'Все', exact: true}).click();
        await hub.getByRole('button', {name: /Synthetic mail contact/}).click();
        await hub.getByRole('link', {name: 'Открыть письмо'}).waitFor({state: 'visible'});
        if (phone) {
          const layout = await sideways(page, viewport.width);
          if (layout.scroll > layout.inner || layout.offenders.length) failures.push(`communications@${label}: ${JSON.stringify(layout)}`);
        }
        await shot(page, `communications-${label}`);
        assert.equal(readRequests, 0, 'Unified preview must not mark mail as read');
        const [readResponse] = await Promise.all([
          page.waitForResponse((response: any) => response.url().endsWith('/messages/synthetic-email') && response.request().method() === 'PATCH', {timeout: 20_000}),
          hub.getByRole('link', {name: 'Открыть письмо'}).click(),
        ]);
        assert.ok(readResponse.ok(), 'Opening full mail must mark it read successfully');
        assert.equal(readRequests, 1, 'Opening full mail must mark it read exactly once');
        const fullMailBody = page.locator('[data-mail-embedded="true"] [class*="messageBody"]').filter({hasText: 'Synthetic mail body'});
        await fullMailBody.waitFor({state: 'visible'});
        const bodyBackground = await fullMailBody.evaluate((element: Element) => getComputedStyle(element).backgroundColor);
        assert.equal(bodyBackground, 'rgba(0, 0, 0, 0)', 'Embedded email body must inherit the CRM panel background rather than the standalone dark chrome');
        const embedded = await page.evaluate(() => {
          const pane = document.querySelector<HTMLElement>('.rp-crm-content [data-mail-embedded="true"][data-mail-state="connected"]');
          const toolbar = document.querySelector<HTMLElement>('.rp-crm-content nav[aria-label="Разделы коммуникаций"]');
          const content = document.querySelector<HTMLElement>('.rp-crm-content');
          if (!pane || !toolbar || !content) return false;
          const box = pane.getBoundingClientRect();
          const frame = content.getBoundingClientRect();
          const tabs = toolbar.getBoundingClientRect();
          return getComputedStyle(pane).position === 'relative'
            && !pane.classList.contains('rp-glass-route')
            && box.width > 0 && box.height > 0
            && box.left >= frame.left - 1 && box.right <= frame.right + 1
            && box.top >= tabs.bottom - 1;
        });
        if (!embedded) failures.push(`mail@${label}: Gmail covers the CRM viewport instead of its section`);
        if (phone) {
          const layout = await sideways(page, viewport.width);
          if (layout.scroll > layout.inner || layout.offenders.length) failures.push(`mail@${label}: ${JSON.stringify(layout)}`);
        }
        await shot(page, `embedded-mail-${label}`);
      } finally {
        for (const pattern of [gmailStatus, gmailMessages, gmailLabels, gmailRead, twilioMessages]) await page.unroute(pattern);
      }
      if (phone) {
        // «Список» on a phone: one card per project, nothing wider than the screen.
        await page.goto(base + '/crm/projects', {waitUntil: 'networkidle'});
        await page.getByRole('tab', {name: /Список/}).click();
        const list = await sideways(page, viewport.width);
        if (list.scroll > list.inner || list.offenders.length) failures.push(`projects-list@${label} scrolls sideways: ${JSON.stringify(list)}`);
        await shot(page, `projects-list-${label}`);
        await page.getByRole('tab', {name: /Доска/}).click();
        // Every working section of the menu, shown inside the frame.
        const sections = crmNavFor('owner').flatMap((group) => group.items).filter((item) => item.section);
        for (const item of sections) {
          const name = `section-${item.section}`;
          await page.goto(base + item.href, {waitUntil: 'networkidle'});
          const frame = await visibleFrame(page).catch(() => null);
          if (!frame) { failures.push(`${name}@${label}: the working section did not show`); continue; }
          const outer = await sideways(page, viewport.width);
          const inside = await sideways(frame, viewport.width);
          if (outer.scroll > outer.inner || outer.offenders.length) failures.push(`${name}@${label} scrolls sideways: ${JSON.stringify(outer)}`);
          if (inside.scroll > inside.inner + 1 || inside.offenders.length) failures.push(`${name}@${label} inside the frame: ${JSON.stringify(inside)}`);
          await shot(page, `${name}-${label}`);
        }
        // The project's working card, where windows are measured and the project is run.
        if (firstProject) {
          await page.goto(base + `/crm/projects/${encodeURIComponent(firstProject)}`, {waitUntil: 'networkidle'});
          // One card inside the shell (Owner, 2026-12-14): the address stays /crm/projects/<id>.
          const frame = await visibleFrame(page).catch(() => null);
          const direct = frame ? await frame.locator('.app-shell[data-view="orderDetails"]').first().waitFor({state: 'visible', timeout: 20_000}).then(() => true).catch(() => false) : false;
          if (new URL(page.url()).pathname !== `/crm/projects/${firstProject}`) failures.push(`project-card@${label}: left the shell (${page.url()})`);
          if (!direct) failures.push(`project-card@${label}: the working card did not show in the shell`);
          else {
            const layout = await sideways(page, viewport.width);
            const inside = await sideways(frame, viewport.width);
            if (layout.scroll > layout.inner + 1 || layout.offenders.length) failures.push(`project-card@${label}: ${JSON.stringify(layout)}`);
            if (inside.scroll > inside.inner + 1 || inside.offenders.length) failures.push(`project-card@${label} inside the frame: ${JSON.stringify(inside)}`);
            await shot(page, `project-card-${label}`);
          }
        }
        // The agent opened from a new screen: its own address in the one working CRM, not a second copy in a panel.
        await page.goto(base + '/crm', {waitUntil: 'networkidle'});
        await page.evaluate(() => window.dispatchEvent(new Event('rp-crm-open-menu')));
        await page.getByRole('button', {name: 'Агент', exact: true}).click();
        await page.waitForURL(/\/crm\/agent\/?$/, {timeout: 30_000}).catch(() => failures.push(`agent@${label}: the mascot did not open /crm/agent`));
        const agent = await visibleFrame(page).catch(() => null);
        if (!agent) failures.push(`agent@${label}: the agent did not show`);
        else {
          if (!(await agent.locator('.ai-agent-panel').first().isVisible().catch(() => false))) failures.push(`agent@${label}: no agent panel in the working CRM`);
          const inside = await sideways(agent, viewport.width);
          if (inside.scroll > inside.inner + 1 || inside.offenders.length) failures.push(`agent@${label} inside the frame: ${JSON.stringify(inside)}`);
          await shot(page, `agent-${label}`);
        }
        const frames = await page.locator('iframe[src^="/legacy-crm"]').count();
        if (frames > 1) failures.push(`agent@${label}: ${frames} copies of the working CRM on the page`);
      }
      // The menu has a way out, and no button of the previous interface (Owner, 2026-12-07).
      if (phone) {
        await page.evaluate(() => window.dispatchEvent(new Event('rp-crm-open-menu')));
        await page.getByRole('button', {name: 'Выйти'}).first().waitFor({state: 'visible', timeout: 10_000}).catch(() => failures.push(`${label}: the phone menu did not open`));
      } else if (!(await page.getByRole('button', {name: 'Выйти'}).first().isVisible().catch(() => false))) await page.locator('header.rp-crm-topbar details > summary').click();
      if (await page.getByRole('link', {name: 'Прежний интерфейс'}).count()) failures.push(`${label}: the previous interface button is back`);
      if (!(await page.getByRole('button', {name: 'Выйти'}).first().isVisible())) failures.push(`${label}: no «Выйти»`);
      if (errors.length) failures.push(`${label}: ${errors.join('; ')}`);
      await context.close();
    }
    for (const failure of failures) console.log(`@@FAIL ${failure}`);
    assert.deepEqual(failures, []);
    console.log('New /crm interface is the landing page and its screens load on computer and phone: passed');
  } finally {
    await browser?.close();
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    else await prisma.legacyWorkspace.deleteMany({where: {workspace_id: 'primary'}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
