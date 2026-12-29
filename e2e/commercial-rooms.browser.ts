import assert from 'node:assert/strict';
import {mkdir, copyFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner: a measurement starts with Резиденция / Коммерческое. A B2B client defaults to commercial.
// Commercial rooms: Офис 1, Офис 2, Фасадные окна. The owner edits both lists in Settings.
// Invented client and sizes. Phone 390, light theme.
const OUT = 'test-results/commercial-rooms';
const ARTIFACTS = '/opt/cursor/artifacts';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const ORDER = 'comm-rooms';

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.png`;
  await page.screenshot({path, type: 'png'});
  await copyFile(path, `${ARTIFACTS}/${name}.png`).catch(() => undefined);
}

async function waitLegacy(page: any) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const frame = page.frames().find((item: any) => item.url().includes('legacy-crm'));
    if (frame && await frame.evaluate('typeof db !== "undefined" && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false)) {
      return frame;
    }
    await page.waitForTimeout(500);
  }
  throw new Error('legacy CRM did not open');
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  const password = randomUUID();
  let browser: any;
  try {
    const payload = structuredClone(original.payload) as any;
    const card = (payload.users || []).find((user: any) => user.role === 'owner');
    assert.ok(card, 'the test workspace has no owner card');
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    payload.clients = [{id: 'comm-client', name: 'Acme Studio', companyName: 'Acme Studio', accountType: 'b2b', phone: '+13105551800', email: '', createdAt: new Date().toISOString()}];
    payload.orders = [{
      id: ORDER, number: 'QA-390', clientId: 'comm-client', managerId: card.id, status: 'measurement_scheduled',
      title: 'QA commercial', address: '1 Test St, Los Angeles, CA', createdAt: new Date().toISOString(),
      measurementAt: new Date().toISOString(), serviceType: 'solar_film', serviceTypes: ['solar_film'],
      paid: 0, payments: [], installerIds: [], extraExpenses: [], extraServices: [], timeline: [],
      measurements: {rooms: []},
    }];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    await mkdir(ARTIFACTS, {recursive: true}).catch(() => undefined);
    const context = await browser.newContext({viewport: {width: 390, height: 844}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', isMobile: true, hasTouch: true, deviceScaleFactor: 2});
    await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); } catch { /* about:blank has no storage */ }`);
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
    assert.equal(login.status(), 200, 'login failed');
    await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
    const page = await context.newPage();
    page.on('pageerror', (error: Error) => failures.push(error.message));

    await page.goto(`${BASE}/crm/projects/${ORDER}`, {waitUntil: 'domcontentloaded'});
    const frame = await waitLegacy(page);
    await page.waitForTimeout(1500);
    await frame.evaluate(`openManagerMeasureModal('${ORDER}')`);
    await frame.locator('.manager-measure-modal').waitFor({state: 'visible', timeout: 15_000});
    await page.waitForTimeout(600);

    const type = await frame.evaluate(`measurementPropertyType(getOrder('${ORDER}'))`);
    if (type !== 'commercial') failures.push(`B2B measurement defaulted to ${type}, not commercial`);
    await frame.locator('[data-property-type="commercial"]').waitFor({state: 'visible', timeout: 10_000});
    await shot(page, 'commercial_type_selector_light_390');

    const rooms = frame.locator('.mm-v2-rooms');
    await rooms.getByRole('button', {name: 'Офис', exact: true}).click();
    await page.waitForTimeout(400);
    await rooms.getByRole('button', {name: 'Офис', exact: true}).click();
    await page.waitForTimeout(400);
    await rooms.getByRole('button', {name: 'Фасадные окна', exact: true}).click();
    await frame.locator('.mm-v2 [data-facade-pick]').waitFor({state: 'visible', timeout: 8_000});
    await frame.locator('.mm-v2 [data-facade-pick]').getByRole('button', {name: 'Добавить фасад'}).click();
    await page.waitForTimeout(500);

    const names = await frame.evaluate(`(getOrder('${ORDER}').measurements.rooms || []).map(room => room.name)`) as string[];
    if (!names.includes('Офис 1')) failures.push(`missing Офис 1: ${names.join(', ')}`);
    if (!names.includes('Офис 2')) failures.push(`missing Офис 2: ${names.join(', ')}`);
    if (!names.includes('Фасадные окна')) failures.push(`missing Фасадные окна: ${names.join(', ')}`);
    await shot(page, 'commercial_room_picker_light_390');

    await frame.evaluate('closeModal()');
    await page.goto(`${BASE}/crm/section/settings`, {waitUntil: 'domcontentloaded'});
    const settings = await waitLegacy(page);
    await settings.evaluate(`state.view = 'settings'; state.settingsSection = 'room-presets'; render();`);
    await settings.locator('[data-room-preset-list="residential"]').waitFor({state: 'visible', timeout: 15_000});
    const lists = await settings.evaluate(`({
      residential: [...document.querySelectorAll('[data-room-preset-list="residential"] input')].map(input => input.value).join(' | '),
      commercial: [...document.querySelectorAll('[data-room-preset-list="commercial"] input')].map(input => input.value).join(' | '),
    })`) as {residential: string; commercial: string};
    if (!/Гостиная/.test(lists.residential) || !/Офис/.test(lists.commercial) || !/Фасадные окна/.test(lists.commercial)) {
      failures.push(`settings lists incomplete: ${lists.residential.slice(0, 80)} | ${lists.commercial.slice(0, 80)}`);
    }
    await settings.evaluate(`document.querySelector('[data-room-preset-list="commercial"]')?.scrollIntoView({block:'start'})`);
    await page.waitForTimeout(400);
    const settingsShot = `${OUT}/commercial_settings_list_light_390.png`;
    await settings.locator('[data-room-preset-list="commercial"]').screenshot({path: settingsShot});
    await copyFile(settingsShot, `${ARTIFACTS}/commercial_settings_list_light_390.png`).catch(() => undefined);
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}}).catch(() => undefined);
    if (browser) await browser.close();
    await prisma.$disconnect();
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    process.exit(1);
  }
  console.log('commercial rooms e2e passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
