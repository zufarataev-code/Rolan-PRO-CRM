import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {dimTexts} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner board «Менеджеры сейчас»: invented managers and leads only.
const OUT = 'test-results/manager-ops';
const ART = '/opt/cursor/artifacts';

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const password = randomUUID();
  const failures: string[] = [];
  const need = (ok: unknown, text: string) => { if (!ok) failures.push(text); };
  let browser: any;

  const signIn = async (email: string, phone: boolean, dark: boolean) => {
    const context = await browser.newContext({
      viewport: phone ? {width: 390, height: 844} : {width: 1440, height: 900},
      timezoneId: 'America/Los_Angeles', locale: 'ru-RU',
      ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {}),
    });
    await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
    await context.addInitScript((theme: string) => { localStorage.setItem('rolanpro.crm.theme.v1', theme); }, dark ? 'emerald' : 'light');
    const login = await context.request.post(base + '/api/v1/auth/login', {data: {email, password}});
    assert.equal(login.status(), 200, `login ${email}: ${await login.text()}`);
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    const page = await context.newPage();
    page.on('pageerror', (error: Error) => failures.push(`pageerror: ${String(error.stack || error.message).slice(0, 500)}`));
    return {context, page};
  };

  const shot = async (page: any, name: string) => {
    await page.waitForTimeout(400);
    const frame = page.frames().find((item: any) => item.url().includes('legacy-crm')) || page;
    const dim = (await dimTexts(frame, '#mops')).filter((item) => item.ratio < 4.5);
    need(!dim.length, `${name}: dim text ${JSON.stringify(dim.slice(0, 4))}`);
    const width = await page.evaluate('({scroll: document.documentElement.scrollWidth, inner: window.innerWidth})');
    need(width.scroll <= width.inner + 2, `${name}: wider than the screen ${JSON.stringify(width)}`);
    await mkdir(OUT, {recursive: true});
    await mkdir(ART, {recursive: true});
    await page.screenshot({path: `${OUT}/${name}.png`, fullPage: true});
    await page.screenshot({path: `${ART}/${name}.png`, fullPage: true});
  };

  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const status = await prisma.pipelineStatus.findUnique({where: {status_code: 'NEW_LEAD'}});
    assert.ok(status, 'NEW_LEAD status');
    const managerRole = await prisma.role.findUniqueOrThrow({where: {code: ROLE_CODES.MANAGER}});
    const people = [
      {email: 'anna.mops@example.test', name: 'Анна Тестова'},
      {email: 'boris.mops@example.test', name: 'Борис Пробный'},
    ];
    const ids: string[] = [];
    for (const person of people) {
      const user = await prisma.user.upsert({
        where: {email: person.email},
        update: {full_name: person.name, is_active: true, must_change_password: false, password_hash: hashPassword(password), last_login_at: new Date()},
        create: {email: person.email, full_name: person.name, is_active: true, must_change_password: false, password_hash: hashPassword(password), last_login_at: new Date()},
      });
      await prisma.userAccess.upsert({
        where: {user_id_role_id: {user_id: user.user_id, role_id: managerRole.role_id}},
        update: {is_active: true},
        create: {user_id: user.user_id, role_id: managerRole.role_id, is_active: true, is_primary: true},
      });
      ids.push(user.user_id);
    }
    await prisma.lead.create({
      data: {name: 'Лид без касания', assigned_manager_id: ids[0], pipeline_status_id: status.pipeline_status_id, phone: '8055550191'},
    });
    await prisma.lead.create({
      data: {name: 'Лид с контактом', assigned_manager_id: ids[1], pipeline_status_id: status.pipeline_status_id, phone: '8055550192', contact_tag: 'REACHED'},
    });

    browser = await chromium.launch({headless: true});

    for (const dark of [true, false]) {
      for (const phone of [false, true]) {
        const view = await signIn(owner.email, phone, dark);
        const label = `${dark ? 'dark' : 'light'}-${phone ? 'phone' : 'desktop'}`;
        const answer = await view.context.request.get(base + '/api/v1/manager-ops?unit=week');
        need(answer.status() === 200, `${label}: API ${answer.status()} ${await answer.text()}`);
        await view.page.goto(`${base}/crm/section/managerOps`, {waitUntil: 'domcontentloaded'});
        const frame = await (async () => {
          for (let i = 0; i < 40; i += 1) {
            const found = view.page.frames().find((item: any) => item.url().includes('legacy-crm'));
            if (found && await found.locator('#mops').count().catch(() => 0)) return found;
            await view.page.waitForTimeout(400);
          }
          return view.page;
        })();
        await frame.getByText('Анна Тестова').first().waitFor({timeout: 20_000}).catch(() => failures.push(`${label}: manager card missing`));
        await frame.locator('#mops').getByText(/Всё в порядке|Нужно внимание/).first().waitFor({timeout: 10_000}).catch(() => failures.push(`${label}: alert strip missing`));
        if (dark) {
          const paint = await frame.locator('#mops .mops-card, #mops .mops-tile').first().evaluate((node: HTMLElement) => {
            const style = getComputedStyle(node);
            return {bg: style.backgroundColor, border: style.borderTopColor, shadow: style.boxShadow, color: style.color};
          }).catch(() => null);
          need(paint && paint.bg !== 'rgba(0, 0, 0, 0)' && !/rgba\(\d+, \d+, \d+, 0\)/.test(paint.bg), `${label}: card is see-through ${JSON.stringify(paint)}`);
        }
        await shot(view.page, `managers-${label}`);
        if (phone) {
          await frame.getByText('21–27 дек').first().scrollIntoViewIfNeeded().catch(() => undefined);
          await shot(view.page, `managers-${label}-period`);
        }
        await frame.getByText('Анна Тестова').first().click().catch(() => failures.push(`${label}: cannot open manager`));
        await frame.getByText('Цифры за период').first().waitFor({timeout: 8_000}).catch(() => failures.push(`${label}: drill missing`));
        await shot(view.page, `managers-${label}-drill`);
        await view.context.close();
      }
    }

    const manager = await signIn(people[0].email, false, true);
    const denied = await manager.context.request.get(base + '/api/v1/manager-ops');
    need(denied.status() === 403, `manager API should be 403, got ${denied.status()}`);
    await manager.context.close();
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('manager-ops screens ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
