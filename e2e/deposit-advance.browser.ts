import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {runZelleMatch} from '../src/features/payments/zelle-match';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: a client's Zelle finds its project and moves it; the hand-typed advance stays only on projects
// brought over from the old system; cash can be written down. 2026-12-28, a hard rule: no advance and no payment is
// written before the client accepted the КП. Everything here is invented: the bank, the clients, the sums.
//
// 1. The client approves the КП and picks Zelle on the public page: people are told, nothing is paid.
// 2. The bank shows the money: the project takes the payment, moves on, and the server's КП is paid. Once.
// 3. Money of a client who has not approved is only shown to the owner; after his yes the owner can record it.
// 4. The server refuses an advance on a project whose client has not approved, the owner's too.
// 5. Pictures of the project card: phone and computer, light and dark.
const OUT = 'test-results/deposit-advance';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const DAY = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/Los_Angeles'}).format(new Date());
const FOUND = 'advance-found', ASKED = 'advance-asked', CASH = 'advance-cash', MOVED = 'advance-moved';
const PEOPLE: Record<string, string> = {[FOUND]: 'Nora Winslow', [ASKED]: 'Peter Langdon', [CASH]: 'Clara Hudson', [MOVED]: 'Oak Street Dental'};

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 72});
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
  const tag = randomUUID().slice(0, 8);
  const dealIds: string[] = [], clientIds: string[] = [];
  let connectionId = '';
  let browser: any;
  const stored = async () => (await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}})).payload as any;
  try {
    const payload = structuredClone(original.payload) as any;
    payload.users = payload.users || [];
    let boss = payload.users.find((user: any) => user.role === 'owner' && user.active !== false);
    if (!boss) payload.users.push(boss = {id: 'advance-owner', name: 'QA Owner', role: 'owner', email: owner.email, active: true});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [boss.id]}});

    // The server's side: two КП with an unpaid deposit of $1,000.
    const stage = await prisma.pipelineStatus.findFirstOrThrow({where: {status_code: 'CONTACTED'}});
    const service = await prisma.serviceType.findFirstOrThrow();
    const proposals: Record<string, {id: string; token: string; depositId: string}> = {};
    for (const key of [FOUND, ASKED]) {
      const client = await prisma.client.create({data: {name: PEOPLE[key]}});
      clientIds.push(client.client_id);
      const deal = await prisma.deal.create({data: {title: `QA ${key}`, client_id: client.client_id, pipeline_status_id: stage.pipeline_status_id, legacy_order_id: key}});
      dealIds.push(deal.deal_id);
      const token = `advance-${tag}-${key}`;
      const proposal = await prisma.proposal.create({data: {
        deal_id: deal.deal_id, client_id: client.client_id, created_by: owner.user_id, title: `QA ${key}`, access_token: token, status: 'sent', sent_at: new Date(),
        subtotal_amount: 2000, selected_total_amount: 2000,
        proposal_items: {create: [{service_type_id: service.service_type_id, title_ru: 'Плёнка', title_en: 'Film', line_price: 2000, quantity: 1}]},
        deposit: {create: {amount: 1000, status: 'pending'}},
      }, include: {deposit: true}});
      proposals[key] = {id: proposal.proposal_id, token, depositId: proposal.deposit!.deposit_id};
    }

    const now = Date.now();
    payload.clients = Object.entries(PEOPLE).map(([key, name], index) => ({id: `${key}-client`, name, phone: `+1310555${1800 + index}`, email: '', createdAt: new Date(now).toISOString()}));
    payload.orders = [[FOUND, 'proposal_sent'], [ASKED, 'proposal_sent'], [CASH, 'proposal_accepted'], [MOVED, 'measurement_done']].map(([id, status], index) => ({
      id, number: `QA-${901 + index}`, clientId: `${id}-client`, status, title: 'QA', address: '1 Test St, Los Angeles, CA', managerId: boss.id, createdAt: new Date(now - index * 60_000).toISOString(),
      serviceType: 'solar_film', serviceTypes: ['solar_film'], paid: 0, payments: [], installerIds: [], extraExpenses: [], timeline: [], measurements: {rooms: []},
      extraServices: [{id: `${id}-line`, name: 'Плёнка', qty: 1, unitPrice: 2000, price: 2000}],
      ...(id === MOVED ? {_imported: true} : {}),
    }));
    payload.proposals = [FOUND, ASKED, CASH].map((key, index) => ({
      id: `kp-${key}`, token: `kp-${key}`, number: `QA-${901 + index}-1`, orderId: key, canonicalProposalId: proposals[key]?.id, status: 'Sent', version: 1, taxPct: 0, discount: 0,
      createdAt: new Date(now).toISOString(), sentAt: new Date(now).toISOString(), expiresAt: new Date(now + 5 * 86_400_000).toISOString(),
      selections: {rooms: {}, windows: {}, products: {}, services: {}, paymentMode: 'pct50', customDeposit: null, signature: '', drawnSignature: '', agreements: {}},
    }));
    payload.notifications = [];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    // The client on his own page: approves, then says he will pay by Zelle.
    const open = {method: 'POST', headers: {'content-type': 'application/json'}};
    const approved = await fetch(`${BASE}/api/public/proposals/${proposals[FOUND].token}/agreement`, {...open, body: JSON.stringify({accepted_terms: true})});
    assert.ok(approved.ok, `approve: ${approved.status} ${await approved.clone().text()}`);
    const picked = await fetch(`${BASE}/api/public/proposals/${proposals[FOUND].token}/payments`, {...open, body: JSON.stringify({method: 'zelle'})});
    assert.ok(picked.ok, `zelle: ${picked.status} ${await picked.clone().text()}`);
    let told: any[] = [];
    for (let attempt = 0; attempt < 20 && !told.length; attempt += 1) {
      await new Promise(resolve => setTimeout(resolve, 500));
      told = ((await stored()).notifications || []).filter((row: any) => /Zelle/.test(`${row.title} ${row.body}`));
    }
    report.picked = told.map(row => `${row.title}: ${row.body}`);
    if (!told.length) failures.push('nobody was told that the client chose Zelle');
    if ((await stored()).orders.find((o: any) => o.id === FOUND).payments.length) failures.push('the choice of Zelle was counted as money');
    assert.deepEqual(await runZelleMatch(), {recorded: 0, asked: 0}, 'no money in the bank: nothing happens');

    // The money comes to a bank that is connected but invented.
    const connection = await prisma.bankConnection.create({data: {
      plaid_item_id: `advance-${tag}`, environment: 'sandbox', institution_name: 'QA Bank', access_token_encrypted: 'not-a-token', last_synced_at: new Date(),
      accounts: {create: [{plaid_account_id: `advance-${tag}`, name: 'QA Checking', mask: '0000', type: 'depository'}]},
    }, include: {accounts: true}});
    connectionId = connection.connection_id;
    for (const key of [FOUND, ASKED]) await prisma.bankTransaction.create({data: {
      plaid_transaction_id: `advance-${tag}-${key}`, account_id: connection.accounts[0].account_id, date: new Date(`${DAY}T00:00:00Z`),
      name: `Zelle payment from ${PEOPLE[key].toUpperCase()} QA${tag}`, amount: -1000, pending: false, category_code: 'TRANSFER',
    }});
    const first = await runZelleMatch();
    report.first = first;
    assert.deepEqual(first, {recorded: 1, asked: 1});
    const after = await stored();
    const found = after.orders.find((o: any) => o.id === FOUND), asked = after.orders.find((o: any) => o.id === ASKED);
    assert.deepEqual([found.status, found.depositReceived, found.payments.length, found.payments[0].amount, found.payments[0].method], ['proposal_accepted', true, 1, 1000, 'zelle']);
    assert.deepEqual([asked.status, Boolean(asked.depositReceived), asked.payments.length, asked.bankHint?.amount], ['proposal_sent', false, 0, 1000]);
    const deposits = Object.fromEntries((await prisma.deposit.findMany({where: {deposit_id: {in: [FOUND, ASKED].map(key => proposals[key].depositId)}}})).map(row => [row.deposit_id, row.status]));
    assert.deepEqual([deposits[proposals[FOUND].depositId], deposits[proposals[ASKED].depositId]], ['paid', 'pending']);
    const marked = await prisma.bankTransaction.findUniqueOrThrow({where: {plaid_transaction_id: `advance-${tag}-${FOUND}`}});
    assert.equal(marked.category_code, 'CLIENT_PAYMENT');
    assert.deepEqual(await runZelleMatch(), {recorded: 0, asked: 0}, 'the same money is never counted twice');
    assert.equal((await stored()).orders.find((o: any) => o.id === FOUND).payments.length, 1);

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const theme of ['light', 'emerald']) for (const phone of [true, false]) {
      const name = `${phone ? 'phone' : 'computer'}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {viewport: {width: 1440, height: 900}})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The pictures only look: a save is answered here and never reaches the workspace.
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      if (theme === 'light' && phone) {
        // A direct save past the screens: cash, a deposit mark and a waiver before the client's yes are all refused.
        const saveUrl = BASE + '/api/v1/legacy-crm/state';
        for (const add of [{payments: [{id: 'early-cash', amount: 1000, method: 'cash', date: DAY}]}, {depositReceived: true}, {depositWaivedAt: new Date().toISOString()}]) {
          const current = (await (await context.request.get(saveUrl)).json()).data;
          Object.assign(current.payload.orders.find((o: any) => o.id === ASKED), add);
          const response = await context.request.put(saveUrl, {data: {revision: current.revision, payload: current.payload}});
          const body = await response.text();
          report[`server ${Object.keys(add)[0]}`] = response.status();
          if (response.status() !== 400 || !body.includes('money_before_approval')) failures.push(`server ${JSON.stringify(add)}: ${response.status()} ${body.slice(0, 200)}`);
        }
      }
      const card = async (id: string) => {
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error: Error) => errors.push(String(error.stack || error).slice(0, 400)));
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        const states = new Map<string, string>();
        for (let attempt = 0; attempt < 80; attempt += 1) {
          for (const frame of page.frames()) {
            if (frame === page.mainFrame() || !frame.url().includes('/legacy-crm')) continue;
            const drawn = await frame.evaluate(`typeof db === "undefined" || !db ? "no data" : !(db.orders || []).length ? "no projects" : document.querySelector(".project-feed, .hist-page") ? "drawn" : "view " + state.view + ": " + document.body.innerText.slice(0, 200)`).catch((error: Error) => String(error).slice(0, 200));
            states.set(frame.url(), drawn);
            if (drawn !== 'drawn') continue;
            await page.waitForTimeout(2_500);
            return {page, frame};
          }
          await page.waitForTimeout(500);
        }
        await shot(page, `not-opened-${id}-${name}`);
        throw new Error(`${id} did not open: ${JSON.stringify([...states])} ${JSON.stringify(errors)}`);
      };
      const expectCard = async (frame: any, id: string, want: Record<string, boolean>) => {
        const seen = {
          typed: await frame.locator(`#running-deposit-${id}`).count() > 0,
          cash: await frame.getByText('Записать наличные', {exact: true}).count() > 0,
          question: await frame.locator('[data-project-feed="bank-hint"]').count() > 0,
          advance: await frame.locator('[data-project-feed="advance"]').count() > 0,
        };
        report[`${id} ${name}`] = seen;
        try { assert.deepEqual(seen, want); } catch { failures.push(`${id} ${name}: ${JSON.stringify(seen)}`); }
      };
      const show = async (page: any, target: any, file: string) => {
        await target.first().evaluate((node: Element) => node.scrollIntoView({block: 'center'})).catch(() => failures.push(`${file}: nothing to show`));
        await page.waitForTimeout(400);
        await shot(page, file);
      };

      const paid = await card(FOUND);
      await expectCard(paid.frame, FOUND, {typed: false, cash: false, question: false, advance: true});
      await show(paid.page, paid.frame.locator('[data-project-feed="advance"]'), `zelle-found-${name}`);
      await paid.page.close();

      const question = await card(ASKED);
      await expectCard(question.frame, ASKED, {typed: false, cash: false, question: true, advance: false});
      if (await question.frame.getByText('Да, записать', {exact: true}).count()) failures.push(`${name}: «Да, записать» before the client accepted the КП`);
      await show(question.page, question.frame.locator('[data-project-feed="bank-hint"]'), `zelle-early-${name}`);
      // The client accepts: now it is a question the owner can answer.
      await question.frame.evaluate(`(() => { const o = getOrder('${ASKED}'); o.status = 'proposal_accepted'; o.kpOnline = {...(o.kpOnline || {}), signedAt: new Date().toISOString()}; render(); })()`);
      await question.frame.getByText('Да, записать', {exact: true}).first().waitFor({state: 'visible', timeout: 10_000});
      await show(question.page, question.frame.locator('[data-project-feed="bank-hint"]'), `zelle-question-${name}`);
      // «Да, записать» asks the bank first and records what it shows now. The save itself is answered above.
      await question.frame.getByText('Да, записать', {exact: true}).first().click();
      const answered = `(() => { const o = getOrder('${ASKED}'); return [o.payments.length, o.payments[0]?.amount, !!o.payments[0]?.bankTransactionId, !!o.bankHint].join(); })()`;
      let yes = '';
      for (let attempt = 0; attempt < 40 && !yes.startsWith('1'); attempt += 1) { await question.page.waitForTimeout(250); yes = await question.frame.evaluate(answered); }
      if (yes !== '1,1000,true,false') failures.push(`${name}: «Да, записать» gave ${yes}`);
      await question.page.close();

      const cash = await card(CASH);
      await expectCard(cash.frame, CASH, {typed: false, cash: true, question: false, advance: false});
      const button = cash.frame.getByText('Записать наличные', {exact: true}).first();
      await show(cash.page, button, `cash-button-${name}`);
      await button.click();
      await cash.frame.locator('#pay-amount').waitFor({state: 'visible', timeout: 10_000});
      if (await cash.frame.locator('#pay-method').inputValue() !== 'cash') failures.push(`${name}: the cash window does not start with cash`);
      await cash.page.waitForTimeout(400);
      await shot(cash.page, `cash-window-${name}`);
      await cash.frame.locator('#pay-amount').fill('1000');
      await cash.frame.getByRole('button', {name: 'Отметить', exact: true}).click();
      await cash.frame.locator('[data-project-feed="advance"]').waitFor({state: 'attached', timeout: 10_000}).catch(() => failures.push(`${name}: the cash advance is not on the card`));
      const state = await cash.frame.evaluate(`(() => { const o = getOrder('${CASH}'); return [o.status, o.depositReceived, o.payments.length, o.payments[0]?.method, !!o.payments[0]?.recordedBy]; })()`);
      report[`cash ${name}`] = state;
      if (JSON.stringify(state) !== JSON.stringify(['proposal_accepted', true, 1, 'cash', true])) failures.push(`cash ${name}: ${JSON.stringify(state)}`);
      await show(cash.page, cash.frame.locator('[data-project-feed="advance"]'), `cash-recorded-${name}`);
      await cash.page.close();

      // A moved project opens its entry card, where the money is typed in «Оплата»; the full card keeps the typed row.
      const moved = await card(MOVED);
      await show(moved.page, moved.frame.locator('.hist-page .hist-sec', {hasText: 'Оплачено клиентом'}), `moved-entry-${name}`);
      await moved.frame.evaluate(`historyOpenFullCard('${MOVED}'); render();`);
      await moved.frame.locator('.project-feed').waitFor({state: 'attached', timeout: 10_000});
      await moved.page.waitForTimeout(1_000);
      await expectCard(moved.frame, MOVED, {typed: true, cash: false, question: false, advance: false});
      await show(moved.page, moved.frame.locator(`#running-deposit-${MOVED}`), `moved-full-${name}`);
      await context.close();
    }
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {legacy_user_ids: owner.legacy_user_ids}});
    if (connectionId) await prisma.bankConnection.delete({where: {connection_id: connectionId}});
    await prisma.project.deleteMany({where: {deal_id: {in: dealIds}}});
    await prisma.deal.deleteMany({where: {deal_id: {in: dealIds}}});
    await prisma.client.deleteMany({where: {client_id: {in: clientIds}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'deposit and advance screens');
}

main().then(() => process.exit(process.exitCode ?? 0)).catch((error) => { console.error(error); process.exit(1); });
