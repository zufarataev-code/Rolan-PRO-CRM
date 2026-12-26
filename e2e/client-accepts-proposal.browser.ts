import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26, with a picture of a project at «КП»: «когда КП на стадии у клиента, мы за него не можем принять —
// убери, только клиента; такая логика касалась, когда мы переносили проект задним числом». As the owner, with
// «Режим наладки» on, on a computer and a phone, in both themes: a funnel project whose KP is with the client shows
// «Ждём ответа клиента по КП» and no «Отметить КП принятым»; changing its stage to «КП принято» is refused in the
// CRM and by the server. A project entered after the fact keeps the manual step. The clients here are invented.
const OUT = 'test-results/client-accepts-proposal';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const FUNNEL = 'accept-funnel';
const BACKFILL = 'accept-backfill';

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
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const payload = structuredClone(original.payload) as any;
    const now = Date.now();
    payload.settings = {...(payload.settings || {}), testingMode: {on: true}};
    payload.clients = [
      {id: 'accept-client-1', name: 'Jan Caller (test)', phone: '+13105551801', email: '', createdAt: new Date(now).toISOString()},
      {id: 'accept-client-2', name: 'Old Oak Office (test)', phone: '+13105551802', email: '', createdAt: new Date(now).toISOString()},
    ];
    const project = (id: string, index: number, extra: object) => ({
      id, number: `QA-KP-${index}`, clientId: `accept-client-${index}`, status: 'proposal_sent', title: 'QA', address: '1 Test St, Los Angeles, CA',
      createdAt: new Date(now - index * 60_000).toISOString(), serviceType: 'solar_film', paid: 0, payments: [], installerIds: [], extraExpenses: [], timeline: [],
      measurements: {rooms: []}, extraServices: [{id: `${id}-line`, name: 'Плёнка', qty: 1, unitPrice: 2400, price: 2400}], ...extra,
    });
    payload.orders = [project(FUNNEL, 1, {}), project(BACKFILL, 2, {historyMode: true})];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const theme of ['light', 'emerald']) {
      for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
        const phone = viewport.width < 500;
        const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
        const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
        const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
        assert.equal(login.status(), 200, 'login failed');
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        const page = await context.newPage();
        const dialogs: string[] = [];
        page.on('dialog', (dialog: any) => { dialogs.push(dialog.message().replace(/\s+/g, ' ').slice(0, 200)); dialog.dismiss().catch(() => {}); });
        const open = async (id: string) => {
          // The CRM keeps polling, so the page never goes quiet: wait for the project itself.
          await page.goto(`${BASE}/legacy-crm?workspace=project&check=1#/order/${id}`, {waitUntil: 'domcontentloaded', timeout: 60_000});
          await page.reload({waitUntil: 'domcontentloaded', timeout: 60_000});
          await page.waitForFunction(`typeof db !== 'undefined' && db && (db.orders || []).some((o) => o.id === ${JSON.stringify(id)}) && document.readyState === 'complete' && !document.documentElement.hasAttribute('data-rp-boot')`, null, {timeout: 60_000});
          await page.waitForTimeout(1_500);
        };

        await open(FUNNEL);
        const waiting = page.getByText('Ждём ответа клиента по КП').first();
        await waiting.waitFor({state: 'visible', timeout: 30_000}).catch(() => failures.push(`funnel ${label}: no «Ждём ответа клиента по КП»`));
        const funnelText = (await page.locator('body').innerText()).replace(/\s+/g, ' ');
        if (funnelText.includes('Отметить КП принятым')) failures.push(`funnel ${label}: «Отметить КП принятым» is still shown`);
        if (funnelText.includes('Назначить монтаж')) failures.push(`funnel ${label}: «Назначить монтаж» before the client accepted`);
        await waiting.scrollIntoViewIfNeeded().catch(() => {});
        await page.waitForTimeout(400);
        await shot(page, `1-funnel-${label}`);

        // Moving the stage by hand: the CRM says only the client accepts, and the stage stays.
        // The CRM shows alert() as its own notice (crmNotice), not as a browser dialog: catch the text it was given.
        const moved = await page.evaluate((id: string) => {
          const w = window as any; const said: string[] = []; const own = w.alert;
          w.alert = (message: unknown) => { said.push(String(message)); return own?.(message); };
          try { const result = w.changeStatus(id, 'proposal_accepted'); return {result, status: w.getOrder(id).status, said}; } finally { w.alert = own; }
        }, FUNNEL);
        dialogs.push(...moved.said);
        await page.waitForTimeout(300);
        await shot(page, `3-refused-${label}`);
        // The notice stays in sessionStorage until it is closed: close it, so it does not follow onto the next project.
        await page.getByRole('button', {name: 'Понятно'}).first().click({timeout: 5_000}).catch(() => failures.push(`funnel ${label}: the notice has no «Понятно»`));
        report[`changeStatus ${label}`] = {moved, dialog: dialogs.at(-1)};
        if (moved.status !== 'proposal_sent') failures.push(`funnel ${label}: the stage moved to ${moved.status}`);
        if (!/принимает только сам клиент/.test(dialogs.at(-1) || '')) failures.push(`funnel ${label}: no message that only the client accepts (${dialogs.at(-1)})`);

        // A project entered after the fact opens its own entry card, without stages and with nothing sent to the client.
        await open(BACKFILL);
        const entry = page.locator('[data-history-card]').first();
        await entry.waitFor({state: 'visible', timeout: 30_000}).catch(() => failures.push(`backfill ${label}: no entry card`));
        const allowed = await page.evaluate((id: string) => (window as any).projectManualProposalAcceptAllowed((window as any).getOrder(id)), BACKFILL);
        if (allowed !== true) failures.push(`backfill ${label}: the manual step is not allowed`);
        await page.waitForTimeout(400);
        await shot(page, `2-backfill-${label}`);

        // The card on the board «Проекты» names the same next step.
        await page.goto(`${BASE}/crm/projects`, {waitUntil: 'domcontentloaded', timeout: 60_000});
        if (phone) await page.getByRole('tablist', {name: 'Этапы воронки'}).getByRole('tab', {name: /^КП/}).click({timeout: 30_000}).catch(() => failures.push(`board ${label}: no stage «КП»`));
        const card = page.locator('.rp-kanban-card', {hasText: 'QA-KP-1'}).filter({visible: true}).first();
        await card.waitFor({state: 'visible', timeout: 30_000}).catch(() => failures.push(`board ${label}: no card of the funnel project`));
        const cardText = await card.innerText({timeout: 5_000}).catch(() => '');
        report[`board ${label}`] = cardText.replace(/\s+/g, ' ');
        if (!cardText.includes('Ждём ответа клиента по КП')) failures.push(`board ${label}: the card says «${cardText.replace(/\s+/g, ' ')}»`);
        await shot(page, `4-board-${label}`);
        await context.close();
      }
    }

    // The server: a save that marks the funnel project accepted is refused, even in «Режим наладки»; the client's own signature passes.
    const context = await browser.newContext();
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
    assert.equal(login.status(), 200);
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    const state = async () => (await (await context.request.get(BASE + '/api/v1/legacy-crm/state')).json()).data;
    const put = async (change: (order: any) => void) => {
      const current = await state();
      const next = structuredClone(current.payload);
      change(next.orders.find((order: any) => order.id === FUNNEL));
      const response = await context.request.put(BASE + '/api/v1/legacy-crm/state', {data: {revision: current.revision, payload: next}});
      return {status: response.status(), body: await response.text()};
    };
    const refused = await put((order) => { order.status = 'proposal_accepted'; });
    report.server = refused;
    if (refused.status !== 400 || !refused.body.includes('client_must_accept_proposal')) failures.push(`server: ${refused.status} ${refused.body.slice(0, 200)}`);
    const signed = await put((order) => { order.status = 'proposal_accepted'; order.kpOnline = {signedAt: new Date().toISOString()}; });
    report.signed = {status: signed.status};
    if (signed.status !== 200) failures.push(`server, signed by the client: ${signed.status} ${signed.body.slice(0, 200)}`);
    await context.close();
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'only the client accepts a funnel KP');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
