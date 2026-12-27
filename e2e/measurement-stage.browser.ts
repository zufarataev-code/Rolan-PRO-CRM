import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-26: a project with a booked measurement showed the stage «КП»; the proposal comes after the sizes.
// «Режим наладки» is on, as it is while the CRM is being tested. Two invented projects: one with a booked visit and a
// window nobody measured, one with its sizes entered. The project's page and the list name the same stage.
const OUT = 'test-results/measurement-stage';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const BOOKED = 'stage-booked';
const MEASURED = 'stage-measured';
const mm = (inches: number) => Math.round(inches * 2540) / 100;

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 80});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

function project(id: string, number: string, clientId: string, managerId: string, win: Record<string, unknown>) {
  const day = 86_400_000;
  return {
    id, number, clientId, managerId, status: 'measurement_scheduled', title: 'QA', address: '1 Test St, Los Angeles, CA', createdAt: new Date(Date.now() - 2 * day).toISOString(),
    measurementAt: new Date(Date.now() - day).toISOString(), serviceType: 'solar_film', serviceTypes: ['solar_film'], offeringIds: ['stage-film'], offeringUnits: {'stage-film': 'sqft'},
    paid: 0, payments: [], installerIds: [], extraExpenses: [], extraServices: [], timeline: [],
    measurements: {rooms: [{id: `${id}-room`, name: 'Гостиная', windows: [{id: `${id}-win`, name: 'Окно 1', qty: 1, measureScope: 'solar_film', offeringId: 'stage-film', pricePerSqft: 20, ...win}]}]},
  };
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const manager = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.MANAGER}}}}, orderBy: {email: 'asc'}});
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  const report: Record<string, unknown> = {};
  const password = randomUUID();
  let browser: any;
  try {
    const payload = structuredClone(original.payload) as any;
    const card = (payload.users || []).find((user: any) => user.role === 'manager');
    assert.ok(card, 'the test workspace has no manager card');
    await prisma.user.update({where: {user_id: manager.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card.id]}});
    payload.settings = {...payload.settings, testingMode: {on: true}, serviceOfferings: [...(payload.settings?.serviceOfferings || []), {id: 'stage-film', name: 'Солнцезащитная плёнка', unit: 'sqft', serviceType: 'solar_film', pricePerSqft: 20, active: true}]};
    payload.clients = [{id: 'stage-c1', name: 'Анна Тестова', phone: '+13105551701', email: '', createdAt: new Date().toISOString()}, {id: 'stage-c2', name: 'Борис Пример', phone: '+13105551702', email: '', createdAt: new Date().toISOString()}];
    payload.orders = [
      project(BOOKED, 'QA-101', 'stage-c1', card.id, {width: mm(40), height: mm(70), sizePlaceholder: {width: true, height: true}}),
      project(MEASURED, 'QA-102', 'stage-c2', card.id, {width: mm(36), height: mm(72)}),
    ];
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload, revision: {increment: 1}}});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const phone of [false, true]) {
      const name = phone ? 'phone' : 'desktop';
      const context = await browser.newContext({viewport: phone ? {width: 390, height: 844} : {width: 1440, height: 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript(`window.__name = window.__name || ((fn) => fn); try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); } catch { /* about:blank has no storage */ }`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: manager.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      // The check only looks: a save is answered here and never reaches the workspace.
      await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
        : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
      const page = await context.newPage();
      page.on('pageerror', (error: Error) => failures.push(`${name}: ${error.message}`));

      for (const [id, stage, next] of [[BOOKED, 'Замер', /замер/i], [MEASURED, 'КП', /Расчёт готов → КП/]] as Array<[string, string, RegExp]>) {
        await page.goto('about:blank');
        await page.goto(`${BASE}/legacy-crm?workspace=project&check=1#/order/${id}`, {waitUntil: 'domcontentloaded'});
        await page.waitForFunction('typeof db !== "undefined" && (db.orders || []).length > 0 && document.readyState === "complete" && !document.documentElement.hasAttribute("data-rp-boot")', undefined, {timeout: 30_000});
        const current = page.locator('.order-clean-stage-btn.current').first();
        await current.waitFor({state: 'visible', timeout: 20_000});
        await page.waitForTimeout(800);
        if (phone) await current.evaluate((node: HTMLElement) => node.scrollIntoView({block: 'center'}));
        const label = (await current.locator('.order-clean-stage-btn-label').innerText()).trim();
        const step = await page.evaluate(`(() => { const action = orderPrimaryNextAction(db.orders.find(item => item.id === '${id}')); return action ? action.title : ''; })()`) as string;
        report[`${id} ${name}`] = {label, step};
        if (label !== stage) failures.push(`${name} ${id}: the stage is «${label}», not «${stage}»`);
        if (!next.test(step) || (id === BOOKED && /КП/.test(step))) failures.push(`${name} ${id}: the next step is «${step}»`);
        await shot(page, `${id}-${name}`);
        if (id === BOOKED) {
          // Use the real project measurement modal with a second synthetic window. Writes remain intercepted above.
          await page.evaluate(`(() => {
            const o=getOrder('${id}'); const room=o.measurements.rooms[0];
            room.windows.push({...room.windows[0],id:'stage-booked-win-2',name:'Окно 2'});
            o.photos=[]; openManagerMeasureModal('${id}');
          })()`);
          const cards=page.locator('.manager-window-card:visible');
          await cards.first().waitFor({state:'visible'});
          assert.equal(await cards.count(),phone?1:2,'phone focuses one window, desktop retains all');
          if (phone) {
            const first=await cards.first().getAttribute('data-mm-window-id');
            assert.equal(first,'stage-booked-win');
            await page.getByRole('button',{name:'Следующее окно',exact:true}).click();
            await page.locator('.manager-window-card.mm-window-active[data-mm-window-id="stage-booked-win-2"]').waitFor({state:'visible'});
            assert.equal(await cards.first().getAttribute('data-mm-window-id'),'stage-booked-win-2');
            await page.getByRole('button',{name:'Предыдущее окно',exact:true}).click();
            await page.locator('.manager-window-card.mm-window-active[data-mm-window-id="stage-booked-win"]').waitFor({state:'visible'});
            // Exercise the actual input and fallback JPEG persistence with a synthetic image, never the real camera.
            await page.evaluate('crmStorageReady=async()=>false');
            const chooserPromise=page.waitForEvent('filechooser');
            await cards.first().getByRole('button',{name:/Снять фото/}).click();
            const chooser=await chooserPromise;
            assert.equal(await chooser.element().getAttribute('capture'),'environment');
            await chooser.setFiles({name:'test-window.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9qkAAAAASUVORK5CYII=','base64')});
            await page.waitForFunction(`getOrder('${id}').photos.length===1`);
            assert.equal(await page.evaluate(`getOrder('${id}').photos[0].windowId`),'stage-booked-win');
            await page.getByRole('button',{name:'Следующее окно',exact:true}).click();
            await page.locator('.manager-window-card.mm-window-active[data-mm-window-id="stage-booked-win-2"]').waitFor({state:'visible'});
            assert.equal(await cards.first().locator('.mm-photo-thumbs').count(),0,'photo never follows next card');
            await page.getByRole('button',{name:'Предыдущее окно',exact:true}).click();
            await page.locator('.manager-window-card.mm-window-active[data-mm-window-id="stage-booked-win"]').waitFor({state:'visible'});
            assert.equal(await cards.first().locator('.mm-photo-thumbs img').count(),1);
            await cards.first().locator('.mm-window-photos').scrollIntoViewIfNeeded();
            await shot(page,'measurement-window-camera-phone');
          }
          await page.evaluate('closeModal()');
        }
      }

      if (!phone) {
        await page.goto(BASE + '/crm/projects', {waitUntil: 'networkidle'});
        await page.getByRole('tab', {name: /Список/}).first().click();
        for (const [number, wrong] of [['QA-101', /КП/], ['QA-102', /замерщик/i]] as Array<[string, RegExp]>) {
          const row = page.locator('[data-project-list] table tbody tr', {hasText: number}).first();
          await row.waitFor({state: 'visible', timeout: 20_000});
          const text = (await row.innerText()).replace(/\s+/g, ' ');
          report[`list ${number}`] = text;
          if (wrong.test(text)) failures.push(`the list says «${text}» for ${number}`);
        }
        await shot(page, 'list-desktop');
      }
      await context.close();
    }
  } finally {
    await prisma.user.update({where: {user_id: manager.user_id}, data: {password_hash: manager.password_hash, must_change_password: manager.must_change_password, legacy_user_ids: manager.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: {increment: 1}}});
    await browser?.close();
    await prisma.$disconnect();
    await mkdir(OUT, {recursive: true});
    await writeFile(`${OUT}/report.json`, JSON.stringify({report, failures}, null, 2));
    console.log(JSON.stringify({report, failures}, null, 2));
  }
  assert.deepEqual(failures, [], 'measurement stage');
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
