import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {gotoQuiet, reloadQuiet} from './quiet';

// Owner, 2026-12-28: «пришли новые лиды, и мы хотим написать новым лидам смс-ку… нету такой возможности». The first SMS
// to a lead nobody has written to, what the phone company says about it, a lead with no consent on record, and STOP.
// Invented people and 555-01xx numbers only. No SMS leaves: the CI server has no Twilio, the send is played by this test.
const OUT = 'test-results/lead-sms';
const SENDER = '+18335550100';
const EMMA = {name: 'Emma Wilson (test)', phone: '+13105550161'};
const LIAM = {name: 'Liam Harris (test)', phone: '+13105550162'};
const STOPPED = {name: 'Noah Clark (test)', phone: '+13105550163'};
const FIRST = 'Hi Emma, this is Danil from RolanPRO. Thank you for your request about window film. When is a good time to call you? (test)';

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
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const run = `e2e-lead-sms-${randomUUID().slice(0, 8)}`;
  const failures: string[] = [];
  const report: string[] = [];
  const leads: Record<string, string> = {};
  let browser: any;
  let count = 0;

  const text = async (person: {phone: string}, direction: 'in' | 'out', body: string, status: string) => {
    const sid = `${run}-${++count}`;
    await prisma.twilioMessage.create({data: {message_sid: sid, direction, status, body, raw_payload: {channel: 'sms'}, sent_at: new Date(),
      from_number: direction === 'in' ? person.phone : SENDER, to_number: direction === 'in' ? SENDER : person.phone}});
    return sid;
  };
  const clear = async () => {
    await prisma.twilioMessage.deleteMany({where: {message_sid: {startsWith: run}}});
    await prisma.clientMessageQueue.deleteMany({where: {dedupe_key: {startsWith: run}}});
  };

  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const status = await prisma.pipelineStatus.findUniqueOrThrow({where: {status_code: 'NEW_LEAD'}});
    for (const [person, notes] of [[STOPPED, 'SMS consent: yes'], [LIAM, 'SMS consent: yes'], [EMMA, 'Window film for two bedrooms']] as const) {
      leads[person.name] = (await prisma.lead.create({data: {name: person.name, phone: person.phone, notes, source: 'website', pipeline_status_id: status.pipeline_status_id}})).lead_id;
    }
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});

    for (const [theme, width] of [['light', 1440], ['light', 390], ['emerald', 1440], ['emerald', 390]] as const) {
      const phone = width < 500;
      const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
      const check = (ok: boolean, what: string) => { report.push(`${ok ? 'ok' : 'FAIL'} ${label}: ${what}`); if (!ok) failures.push(`${label}: ${what}`); };
      await clear();
      const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      assert.equal((await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}})).status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));

      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (e: Error) => errors.push(e.message));
      // Twilio is played here: the SMS is taken («queued»), or refused. Reading stays real, only the sender's number is added.
      const asked: any[] = [];
      let refuse = false;
      let lastSid = '';
      await page.route('**/api/v1/leads/*/messages', async (route: any) => {
        if (route.request().method() === 'POST') {
          const body = route.request().postDataJSON();
          asked.push({lead: new URL(route.request().url()).pathname.split('/')[4], ...body});
          if (refuse) return route.fulfill({status: 502, json: {errors: [{code: 'send_failed', message: 'сервис SMS не ответил'}]}});
          lastSid = await text(EMMA, 'out', body.text, 'queued');
          return route.fulfill({json: {data: {id: `msg_${lastSid}`, scheduled: false}}});
        }
        const response = await route.fetch();
        const body = await response.json();
        if (body.data?.sms) body.data.sms.sender = '+1 833 555-0100';
        return route.fulfill({response, json: body});
      });
      const cardOf = (name: string) => page.locator('[data-slot="card"]', {hasText: name}).first();
      const openLead = async (name: string) => {
        await gotoQuiet(page, `${base}/crm/leads#show=${leads[name]}`);
        await reloadQuiet(page);
        await cardOf(name).waitFor({state: 'visible', timeout: 15_000});
      };
      const fits = async (what: string) => check(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${what} fits the width`);

      // 1. A new lead nobody has written to: the button is in the card, one press opens the field.
      await openLead(EMMA.name);
      const emma = cardOf(EMMA.name);
      const button = emma.getByRole('button', {name: 'Написать SMS'});
      check(await button.isVisible(), 'the button is in the card');
      const size = await button.boundingBox();
      check(!phone || (size?.height ?? 0) >= 44, `the button is ${size?.height}px high`);
      await button.scrollIntoViewIfNeeded();
      await fits('the card');
      await shot(page, `1-button-${label}`);
      await button.click();
      const box = emma.getByTestId('lead-messages');
      const field = box.getByLabel('Сообщение клиенту в SMS');
      await field.waitFor({state: 'visible', timeout: 10_000});
      check(await field.evaluate((el: any) => el === document.activeElement), 'the field is ready to type');
      const said = await box.textContent() || '';
      check(/Сообщений пока нет/.test(said), 'the empty conversation says so');
      check(/нет записи, что клиент согласен на SMS/.test(said), 'no consent on record: the card warns');
      check(/833 555-0100/.test(said), "the card names the sender's number");
      await field.fill(FIRST);
      await fits('the open field');
      await shot(page, `2-field-${label}`);

      // 2. Taken by the phone company is not «delivered»; «delivered» comes by itself.
      const says = () => box.getByRole('status').textContent();
      const waitFor = (words: string) => page.waitForFunction(({id, words}: any) => {
        const card = [...document.querySelectorAll('[data-testid="lead-messages"]')].find((el: any) => el.textContent.includes(id));
        return card?.querySelector('[role="status"]')?.textContent?.includes(words);
      }, {id: '(test)', words}, {timeout: 15_000}).then(() => true, () => false);
      await box.getByRole('button', {name: 'Отправить'}).click();
      check(await waitFor('доставка ещё не подтверждена'), `right after sending: «${await says()}»`);
      check(asked.length === 1 && asked[0].lead === leads[EMMA.name] && asked[0].text === FIRST && asked[0].clientRef, `one request: ${JSON.stringify(asked)}`);
      check(await field.inputValue() === '', 'the field is empty again');
      await shot(page, `3-on-the-way-${label}`);
      await prisma.twilioMessage.update({where: {message_sid: lastSid}, data: {status: 'delivered'}});
      check(await waitFor('Доставлено'), `after the phone company confirmed: «${await says()}»`);
      check(await box.locator('[data-delivery="delivered"]').count() === 1, 'the message itself says «доставлено»');
      await shot(page, `4-delivered-${label}`);

      // 3. Not delivered: the reason in words. Refused at once: the typed text stays, the repeat is the same request.
      await field.fill('Second message (test)');
      await box.getByRole('button', {name: 'Отправить'}).click();
      await waitFor('доставка ещё не подтверждена');
      await prisma.twilioMessage.update({where: {message_sid: lastSid}, data: {status: 'undelivered', error_code: '30006'}});
      check(await waitFor('Не доставлено: это городской номер'), `not delivered: «${await says()}»`);
      await fits('the conversation');
      await shot(page, `5-not-delivered-${label}`);
      refuse = true;
      await field.fill('Third message (test)');
      for (let press = 0; press < 2; press += 1) {
        await box.getByRole('button', {name: 'Отправить'}).click();
        await waitFor('Не отправлено');
        await box.getByRole('button', {name: 'Отправить'}).waitFor({state: 'visible'});
      }
      check(await field.inputValue() === 'Third message (test)', 'refused: the typed text stays');
      check(asked.length === 4 && asked[2].clientRef === asked[3].clientRef && asked[1].clientRef !== asked[2].clientRef, 'a repeat of the same text is the same SMS for the server');

      // 4. A text that waits for client hours is shown as not sent; consent on record gives no warning.
      await prisma.clientMessageQueue.create({data: {dedupe_key: `${run}-queue-${count}`, channel: 'sms', to_address: LIAM.phone, body: 'Good morning, Liam! (test)', kind: 'manual_sms', status: 'queued', send_after: new Date(Date.now() + 20 * 3_600_000)}});
      await openLead(LIAM.name);
      await cardOf(LIAM.name).getByRole('button', {name: 'Написать SMS'}).click();
      const liam = cardOf(LIAM.name).getByTestId('lead-messages');
      await liam.locator('[data-delivery="scheduled"]').waitFor({state: 'visible', timeout: 10_000}).catch(() => {});
      const waits = await liam.textContent() || '';
      check(/ещё не отправлено, уйдёт/.test(waits) && !/нет записи, что клиент согласен/.test(waits), 'a waiting SMS is not shown as sent');

      // 5. STOP, said to the number we write from now: the field is closed and the server refuses too.
      await text(STOPPED, 'in', 'STOP', 'received');
      await openLead(STOPPED.name);
      await cardOf(STOPPED.name).getByRole('button', {name: 'Написать SMS'}).click();
      const stopped = cardOf(STOPPED.name).getByTestId('lead-messages');
      await stopped.getByText('Клиент отписался от SMS').waitFor({state: 'visible', timeout: 10_000}).catch(() => {});
      check(/Клиент отписался от SMS/.test(await stopped.textContent() || '') && await stopped.locator('textarea').isDisabled(), 'STOP: the field is closed and says why');
      await shot(page, `6-stop-${label}`);
      const post = (name: string) => context.request.post(`${base}/api/v1/leads/${leads[name]}/messages`, {data: {text: 'Hi (test)', clientRef: randomUUID()}});
      const refused = await post(STOPPED.name);
      check(refused.status() === 409 && (await refused.json()).errors[0].code === 'opted_out', `STOP: the server answers ${refused.status()}`);
      const off = await post(EMMA.name);
      check(off.status() === 503 && (await off.json()).errors[0].code === 'sms_off', `without Twilio the server answers ${off.status()} and sends nothing`);
      check(await prisma.twilioMessage.count({where: {to_number: STOPPED.phone}}) === 0, 'nothing went to the client who said STOP');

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
    await clear();
    await prisma.activityLog.deleteMany({where: {entity_type: 'lead', entity_id: {in: Object.values(leads)}}});
    await prisma.lead.deleteMany({where: {lead_id: {in: Object.values(leads)}}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
