import assert from 'node:assert/strict';
import {mkdir, copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner home, 14-day cash outlook: team pay due in the next 14 days only.
// The owner's own unpaid accruals stay on a separate line unless the setting is on.
const OUT = 'test-results/owner-payroll-outlook';
const ART = '/opt/cursor/artifacts';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const TAG = 'e2e-outlook-';
const DAY = 86_400_000;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

function seed(payload: any) {
  const users = (payload.users || []).map((user: any) => {
    if (user.role === 'owner') return {...user, payConfig: {...(user.payConfig || {}), type: 'salary', monthlySalary: 9000}};
    if (user.role === 'installer' && user.active !== false) return {...user, payConfig: {...(user.payConfig || {}), type: 'fixed_per_job', fixedPerJob: 250}};
    return user;
  });
  const installer = users.find((user: any) => user.role === 'installer' && user.active !== false);
  assert.ok(installer, 'the test database has no installer');
  const client = {id: TAG + 'client', name: 'QA Outlook Client', phone: '+13105550188', email: 'qa-outlook@example.com', createdAt: ago(3)};
  const order = (key: string, days: number) => ({
    id: TAG + key, number: 'QA-OUT-' + key, clientId: client.id, status: 'completed', createdAt: ago(days),
    installationAt: ago(days), installationDoneAt: ago(days), actSignedAt: ago(days), paidAt: ago(days),
    installerIds: [installer.id], paid: 800, payments: [{id: TAG + key + '-p', amount: 800, date: ago(days), method: 'zelle'}],
    measurements: {rooms: []}, extraServices: [], extraExpenses: [], timeline: [],
  });
  return {
    ...payload,
    users,
    clients: [...(payload.clients || []).filter((row: any) => row.id !== client.id), client],
    orders: [...(payload.orders || []).filter((row: any) => !String(row.id || '').startsWith(TAG)), order('recent', 2), order('old', 40)],
    settings: {...(payload.settings || {}), businessRules: {...(payload.settings?.businessRules || {}), automations: {...(payload.settings?.businessRules?.automations || {}), ownerPayrollInOutlook: false}}},
  };
}

async function main() {
  await mkdir(OUT, {recursive: true});
  await mkdir(ART, {recursive: true});
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  assert.ok(original, 'no workspace in the test database');
  const password = randomUUID();
  const failures: string[] = [];
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: seed(structuredClone(original.payload as any)) as never, revision: {increment: 1}}});
    browser = await chromium.launch({headless: true});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, timezoneId: 'America/Los_Angeles'});
    await context.route('https://photon.komoot.io/**', (route: any) => route.abort());
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
    assert.equal(login.status(), 200);
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    const home = await (await context.request.get(BASE + '/api/v1/crm-ui/owner-home?period=week&shift=0')).json();
    const outlook = home.data?.payrollOutlook;
    if (!outlook) failures.push('owner home has no payroll outlook');
    else {
      if (outlook.includeOwner) failures.push('the default outlook includes the owner');
      if (!(outlook.ownerAccruals > 0)) failures.push('owner accruals are missing');
      if (!(outlook.teamOverdue > 0)) failures.push('old team debt is missing');
      if (!(outlook.due14 > 0)) failures.push('team pay due in 14 days is missing');
      if (outlook.due14 !== outlook.teamDue14) failures.push('the 14-day figure is not the team figure');
      if (home.data?.cashflow?.payroll !== outlook.due14) failures.push('cash outlook payroll is not the 14-day team figure');
      const expectedNet = Math.round(((home.data.cashflow.owed ?? 0) - outlook.due14 - (home.data.cashflow.materials ?? 0)) * 100) / 100;
      if (home.data?.cashflow?.net !== expectedNet) failures.push(`cash outlook net ${home.data?.cashflow?.net} is not ${expectedNet}`);
    }
    await context.close();

    for (const [theme, width] of [['emerald', 1280], ['emerald', 390], ['light', 1280], ['light', 390]] as const) {
      const phone = width < 500;
      const label = `${theme}-${width}`;
      const view = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await view.route('https://photon.komoot.io/**', (route: any) => route.abort());
      await view.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const signed = await view.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(signed.status(), 200);
      await view.addCookies((await view.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const page = await view.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${label}: ${error.message}`));
      await page.goto(BASE + '/crm', {waitUntil: 'domcontentloaded'});
      const card = page.getByRole('region', {name: 'Деньги на 14 дней'});
      await card.waitFor({state: 'visible', timeout: 45_000});
      await card.scrollIntoViewIfNeeded();
      const text = (await card.innerText()).replace(/\s+/g, ' ');
      if (!/Зарплата/.test(text)) failures.push(`${label}: no payroll tile`);
      if (!/Начисления владельца — выплаты не отмечены/.test(text)) failures.push(`${label}: owner accruals row missing`);
      if (!/Старые долги команде \(старше 14 дней\)/.test(text)) failures.push(`${label}: overdue team debt missing`);
      if (/Зарплата[\s\S]*\$76/.test(text)) failures.push(`${label}: outlook still shows the whole unpaid balance`);
      const file = `${OUT}/outlook-${label}.png`;
      await card.screenshot({path: file});
      await copyFile(file, `${ART}/owner_payroll_outlook_${label}.png`);
      await view.close();
    }

    const workspace = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
    const payload = structuredClone(workspace.payload as any);
    payload.settings.businessRules.automations.ownerPayrollInOutlook = true;
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: payload as never, revision: {increment: 1}}});
    const again = await browser.newContext({timezoneId: 'America/Los_Angeles'});
    const signed = await again.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
    assert.equal(signed.status(), 200);
    await again.addCookies((await again.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    const on = await (await again.request.get(BASE + '/api/v1/crm-ui/owner-home?period=week&shift=0')).json();
    if (!on.data?.payrollOutlook?.includeOwner) failures.push('setting ON did not include the owner');
    if (!(on.data?.payrollOutlook?.due14 > (outlook?.due14 ?? 0))) failures.push('setting ON did not raise the 14-day payroll');
    await again.close();

    assert.deepEqual(failures, []);
    console.log('Owner payroll outlook: 14-day team pay, overdue debt, owner row, setting: passed');
  } finally {
    await browser?.close();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as never, revision: original.revision}});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exit(1); });
