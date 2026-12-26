import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {dimTexts} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: the window where the manager types the sizes himself opens on the whole screen, the next size is
// typed at once, and ten and more windows are seen together, each with its own small drawing.
// Checked on a computer and a phone, in both themes. The client, the address and the sizes here are invented.
const OUT = 'test-results/manager-sizes';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

type Size = [number, number, string?, number?];
const TEN: Record<string, Size[]> = {
  'Гостиная': [[36, 60], [36, 60], [72, 48, 'sliding_window'], [30, 30, 'picture']],
  'Кухня': [[36, 36], [48, 24, 'transom'], [36, 80, 'single_door']],
  'Главная спальня': [[60, 48, 'casement_double'], [24, 48], [72, 80, 'sliding_door']],
};
const MANY: Record<string, Size[]> = {
  ...TEN,
  'Кабинет': [[36, 54], [36, 54], [36, 54], [96, 60, 'panoramic']],
  'Столовая': [[72, 60, 'casement_double'], [30, 60], [30, 60], [36, 80, 'french_door_single']],
  'Ванная': [[24, 24, 'picture'], [24, 36]],
  'Лестница': [[36, 72, 'picture'], [36, 72, 'picture'], [48, 96, 'picture'], [48, 48, 'picture'], [60, 24, 'transom', 2], [30, 48]],
};

const mm = (inches: number) => Math.round(inches * 2540) / 100;
function order(id: string, number: string, rooms: Record<string, Size[]>) {
  return {
    id, number, clientId: 'sizes-client', status: 'measurement_scheduled', title: 'QA', address: '1 Test St, Los Angeles, CA',
    createdAt: new Date().toISOString(), serviceType: 'solar_film', paid: 0, payments: [], installerIds: [], extraExpenses: [], extraServices: [], timeline: [],
    measurements: {rooms: Object.entries(rooms).map(([name, sizes], room) => ({
      id: `${id}-room-${room}`, name, windows: sizes.map(([width, height, winType = 'single_hung', qty = 1], index) => ({
        id: `${id}-w-${room}-${index}`, name: `Окно ${index + 1}`, width: mm(width), height: mm(height), actualWidth: mm(width), actualHeight: mm(height),
        qty, winType, measureScope: 'solar_film', measurementSource: 'CUSTOMER', panels: [],
      })),
    }))},
  };
}

// The picture is also printed into the job log as base64 lines, like the other browser checks do.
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
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    const payload = structuredClone(original.payload) as any;
    payload.clients = [{id: 'sizes-client', name: 'Orchid Studio', phone: '+13105551700', email: '', createdAt: new Date().toISOString()}];
    payload.orders = [order('sizes-ten', 'QA-010', TEN), order('sizes-many', 'QA-024', MANY), order('sizes-empty', 'QA-000', {})];
    if (payload.settings) payload.settings.inputUnits = 'inches';
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    const screens = [
      {device: 'desktop', viewport: {width: 1440, height: 900}},
      {device: 'phone', viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true, deviceScaleFactor: 2},
    ];
    for (const {device, ...screen} of screens) for (const theme of ['light', 'emerald']) {
      const label = `${device}-${theme === 'light' ? 'light' : 'dark'}`;
      const context = await browser.newContext({...screen, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce'});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The pictures only look: a save is answered here and never reaches the workspace.
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      const open = async (id: string) => {
        await page.goto(`${BASE}/crm/projects/${id}`, {waitUntil: 'domcontentloaded'});
        for (let attempt = 0; attempt < 60; attempt += 1) {
          const frame = page.frames().find((item: any) => item.url().includes('legacy-crm'));
          if (frame && await frame.evaluate('typeof db !== "undefined" && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")').catch(() => false)) {
            await page.waitForTimeout(2_000);
            await frame.evaluate(`openManagerMeasureModal('${id}')`);
            await frame.locator('.manager-measure-modal').waitFor({state: 'visible', timeout: 15_000});
            await page.waitForTimeout(700);
            return frame;
          }
          await page.waitForTimeout(500);
        }
        throw new Error(`${id} did not open`);
      };

      const ten = await open('sizes-ten');
      await shot(page, `ten-${label}`);
      report[`dim ${label}`] = await dimTexts(ten, '.manager-measure-modal');
      await open('sizes-many');
      await shot(page, `many-${label}`);
      if (errors.length) failures.push(`${label}: page errors ${JSON.stringify(errors)}`);
      await context.close();
    }
  } finally {
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'manager sizes window');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
