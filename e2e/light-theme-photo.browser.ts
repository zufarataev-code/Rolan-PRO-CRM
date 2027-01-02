import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';
import {PAY_CLIENT_ID, PAY_FILM, PAY_OFFERING, PAY_ROLL, payProject} from './manager-pay-data';

/*
 * Owner, 2026-12-26: «в светлой теме обзор тёмный, что за бред» and «убрал фон со светлой темы, а должен быть
 * мой вид окна, который был». In the light theme the project overview has light cards and the page shows the
 * sea-view photograph; the dark theme keeps its dark cards on the photograph. Pictures of the overview and the
 * main screen in both themes, on a computer and a phone.
 * LIGHT_PHOTO_CHECK=1 also fails the run when a card or the photograph is wrong.
 */
const OUT = 'test-results/light-theme-photo';
const CHECK = process.env.LIGHT_PHOTO_CHECK === '1';
const PROJECT = 'e2elight-overview';

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 70});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

/** Relative luminance of a computed colour, 0 (black) to 1 (white); null when it is see-through. */
const LUMINANCE = `(value) => {
  const m = (value.match(/[\\d.]+/g) || []).map(Number);
  if (m.length > 3 && m[3] < 0.5) return null;
  const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
}`;

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const installer = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.INSTALLER}}}}, orderBy: {email: 'asc'}});
  const password = randomUUID();
  await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
  const failures: string[] = [];
  const report: string[] = [];
  const browser = await chromium.launch({headless: true});
  await mkdir(OUT, {recursive: true});
  try {
    for (const theme of ['light', 'emerald'] as const) {
      for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
        const phone = viewport.width < 500;
        const label = `${theme}-${viewport.width}`;
        const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
        const login = await context.request.post(base + '/api/v1/auth/login', {data: {email: owner.email, password}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        if (theme === 'light' && !phone) {
          // One project with windows and a film, on the stage where the overview has a next step.
          const stateUrl = base + '/api/v1/legacy-crm/state';
          if ((await context.request.get(stateUrl)).status() === 404) {
            const init = await context.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}});
            assert.equal(init.status(), 200);
          }
          const state = (await (await context.request.get(stateUrl)).json()).data;
          const payload = state.payload;
          const card = (payload.users || []).find((item: any) => String(item.email || '').toLowerCase() === String(installer.email).toLowerCase());
          const owners = (payload.users || []).find((item: any) => String(item.email || '').toLowerCase() === String(owner.email).toLowerCase());
          const replace = (list: any[] | undefined, rows: any[]) => (list || []).filter(item => !rows.some(row => row.id === item.id)).concat(rows);
          payload.settings = payload.settings || {};
          payload.settings.catalog = replace(payload.settings.catalog, [PAY_FILM]);
          payload.settings.serviceOfferings = replace(payload.settings.serviceOfferings, [PAY_OFFERING]);
          payload.inventory = replace(payload.inventory, [PAY_ROLL]);
          payload.clients = replace(payload.clients, [{id: PAY_CLIENT_ID, name: 'QA Pay Client', phone: '+13105550822', email: 'qa-pay@example.com', createdAt: new Date().toISOString()}]);
          payload.orders = replace(payload.orders, [payProject({id: PROJECT, number: 'QA-LIGHT-1', status: 'measurement_done', qty: 6, managerId: owners?.id || '', installerId: card?.id || ''})]);
          const saved = await context.request.put(stateUrl, {data: state});
          assert.equal(saved.status(), 200, await saved.text());
        }
        const page = await context.newPage();
        page.on('dialog', (dialog: any) => dialog.dismiss().catch(() => {}));

        // 1. The project overview.
        await page.goto(`${base}/crm/projects/${PROJECT}`, {waitUntil: 'domcontentloaded'});
        let frame: any = null;
        for (let attempt = 0; attempt < 80 && !frame; attempt += 1) {
          for (const item of page.frames()) {
            if (item.url().includes('legacy-crm') && await item.locator('.project-ref-office .project-ref-card').first().isVisible().catch(() => false)) frame = item;
          }
          if (!frame) await page.waitForTimeout(500);
        }
        if (!frame) { failures.push(`${label}: the project overview did not open`); await shot(page, `overview-${label}-failure`); await context.close(); continue; }
        await page.waitForTimeout(1500);
        const look = await frame.evaluate(`(() => {
          const lum = ${LUMINANCE};
          const cards = [...document.querySelectorAll('.project-ref-office .project-ref-card')].map((el) => lum(getComputedStyle(el).backgroundColor));
          const body = getComputedStyle(document.body);
          return {cards, frameTheme: document.documentElement.dataset.rpCrmTheme || '', framePhoto: body.backgroundImage.match(/brand\\/([\\w-]+)\\./g) || []};
        })()`);
        const shell = await page.evaluate(`(() => {
          const root = document.querySelector('.rp-crm');
          return root ? (getComputedStyle(root, '::before').backgroundImage.match(/brand\\/([\\w-]+)\\./g) || []) : [];
        })()`);
        report.push(`${label}: ${JSON.stringify({...look, shellPhoto: shell})}`);
        if (CHECK) {
          if (look.cards.filter((value: number | null) => value !== null).length < 2) failures.push(`${label}: expected the client and project pulse panels`);
          const wrong = look.cards.filter((value: number | null) => value !== null && (theme === 'light' ? value < 0.75 : value > 0.2));
          if (wrong.length) failures.push(`${label}: ${wrong.length} overview cards are ${theme === 'light' ? 'dark in the light theme' : 'light in the dark theme'}: ${JSON.stringify(look.cards)}`);
          if (!look.framePhoto.some((name: string) => /panoramic|coastal|ocean/.test(name))) failures.push(`${label}: the working CRM shows no photograph: ${JSON.stringify(look.framePhoto)}`);
          if (!shell.some((name: string) => /bg-ocean/.test(name))) failures.push(`${label}: the shell shows no sea-view photograph: ${JSON.stringify(shell)}`);
        }
        await shot(page, `overview-${label}`);

        // 2. The main screen, where the shell's own photograph is the page.
        await page.goto(`${base}/crm`, {waitUntil: 'networkidle'});
        await page.waitForTimeout(1500);
        await shot(page, `home-${label}`);
        await context.close();
        console.log(`Light theme photograph: ${label} done`);
      }
    }
    console.log(report.join('\n'));
    assert.deepEqual(failures, []);
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
