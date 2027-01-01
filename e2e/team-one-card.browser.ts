import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {closeDarkSection, dimTexts, openDarkSection} from './dark-theme-text';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-25: «у меня в разделе «Команда» я специалист и монтажник под одной почтой, это неправильно …
// как мне зайти туда, переключиться между ролями». One person is one card with both roles; each role opens as its
// cabinet from there; and the person moves between the roles after signing in.
const OUT = 'test-results/team-one-card';
const EMAIL = 'qa-two-roles@example.com';
const NAME = 'QA Две Роли';

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}, orderBy: {email: 'asc'}});
  const failures: string[] = [];
  const report: string[] = [];
  const need = (ok: unknown, text: string) => { if (!ok) failures.push(text); };
  let browser: any;
  let userId = '';
  try {
    const password = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const phone = viewport.width < 500;
      const label = `${viewport.width}`;
      const errors: string[] = [];
      const signIn = async (email: string | null) => {
        const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
        const login = await context.request.post(base + '/api/v1/auth/login', {data: {email, password}});
        assert.equal(login.status(), 200, `login@${label}`);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        context.on('page', (page: any) => {
          page.on('pageerror', (error: Error) => errors.push(error.message));
          page.on('dialog', (dialog: any) => { failures.push(`dialog@${label}: ${dialog.message()}`); dialog.dismiss(); });
        });
        return context;
      };
      const shot = async (target: any, name: string) => {
        const data = (await target.screenshot({path: `${OUT}/${name}-${label}.jpg`, type: 'jpeg', quality: 70})).toString('base64');
        if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
        console.log(`@@SHOT ${name}-${label} ${data.length}`);
        for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name}-${label} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
      };
      const boss = await signIn(owner.email);
      const stateUrl = base + '/api/v1/legacy-crm/state';
      // Office preview uses the same shell as the employee's normal sign-in. The selected
      // role and read-only boundary still come from the server, never from browser styling.
      const manager = await prisma.user.findFirstOrThrow({where: {is_active:true, user_accesses:{some:{role:{code:ROLE_CODES.MANAGER}},none:{role:{code:ROLE_CODES.OWNER}}}}});
      const startPreview = await boss.request.post(base+'/api/v1/team/preview',{data:{userId:manager.user_id,role:ROLE_CODES.MANAGER}});
      assert.equal(startPreview.status(),200);
      assert.equal((await startPreview.json()).data.redirectTo,'/crm');
      const previewPage = await boss.newPage();
      await previewPage.goto(base+'/crm',{waitUntil:'domcontentloaded'});
      await previewPage.locator('.rp-crm[data-rp-crm-role="manager"]').waitFor({state:'visible'});
      await previewPage.locator('[data-crm-preview-banner]').waitFor({state:'visible'});
      assert.equal(await previewPage.locator('[data-crm-preview-banner]').count(),1);
      // The app is served over HTTP on the CI loopback. Playwright's standalone request
      // client omits a Secure preview cookie there, even though Chromium shows it on
      // loopback. Exercise the write through the actual preview browser, with a valid
      // current payload. A validation/revision error is not proof of read-only access.
      const write = await previewPage.evaluate(async () => {
        const path = '/api/v1/legacy-crm/state';
        const read = await fetch(path, {cache:'no-store'});
        const state = (await read.json()).data;
        const response = await fetch(path, {method:'PUT',headers:{'Content-Type':'application/json'},
          body: JSON.stringify({revision:state?.revision ?? 0,payload:state?.payload ?? {users:[],clients:[],orders:[],settings:{}}})});
        return {status:response.status,body:await response.text()};
      });
      assert.equal(write.status,403,write.body);
      await previewPage.getByRole('button',{name:'Выйти из просмотра',exact:true}).click();
      await previewPage.waitForURL((url:URL)=>url.pathname==='/crm/team',{timeout:20000});
      await previewPage.locator('.rp-crm[data-rp-crm-role="owner"]').waitFor({state:'visible'});
      assert.equal(await previewPage.locator('[data-crm-preview-banner]').count(),0);
      await previewPage.close();
      if ((await boss.request.get(stateUrl)).status() === 404) {
        assert.equal((await boss.request.put(stateUrl, {data: {revision: 0, payload: {users: [], clients: [], orders: [], settings: {}}}})).status(), 200);
      }
      if (!userId) {
        const existing = await prisma.user.findFirst({where: {email: EMAIL}});
        if (existing) await prisma.user.update({where: {user_id: existing.user_id}, data: {is_active: true}});
        else {
          const created = await boss.request.post(base + '/api/v1/team', {data: {email: EMAIL, fullName: NAME, roles: ['CONSULTANT', 'INSTALLER'], password: `Temp-${password}-Aa1`}});
          assert.equal(created.status(), 200, await created.text());
        }
        userId = (await prisma.user.findFirstOrThrow({where: {email: EMAIL}})).user_id;
        await prisma.user.update({where: {user_id: userId}, data: {must_change_password: false, password_hash: hashPassword(password)}});
      }
      // Work and pay recorded on both role cards.
      const state = (await (await boss.request.get(stateUrl)).json()).data;
      const cards = state.payload.users.filter((card: any) => String(card.email || '').toLowerCase() === EMAIL && card.active !== false);
      const measurer = cards.find((card: any) => card.role === 'measurer'), installer = cards.find((card: any) => card.role === 'installer');
      assert.ok(measurer && installer && cards.length === 2, 'the server still keeps one card per role');
      measurer.payConfig = {type: 'fixed_per_job', fixedPerJob: 70};
      // Not 2.5: that is a built-in rate, which a one-time clean-up of a new database clears.
      installer.payConfig = {type: 'per_sqft', ratePerSqft: 2.75};
      installer.phone = '+13105550177';
      if (!(state.payload.clients || []).some((client: any) => client.id === 'e2e2r-client')) state.payload.clients = [...(state.payload.clients || []), {id: 'e2e2r-client', name: 'QA Two Roles Client', phone: '+13105550178', email: '', createdAt: new Date().toISOString()}];
      const order = (id: string, status: string, extra: object) => ({id, number: id.toUpperCase(), clientId: 'e2e2r-client', status, title: 'QA', address: '1 Test St, Los Angeles, CA', createdAt: new Date().toISOString(), installerIds: [], areas: [], payments: [], expenses: [], comments: [], photos: [], files: [], history: [], checklist: [], ...extra});
      state.payload.orders = (state.payload.orders || []).filter((item: any) => !String(item.id).startsWith('e2e2r-')).concat([
        order('e2e2r-1', 'measurement_scheduled', {measurerId: measurer.id}),
        order('e2e2r-2', 'installation_scheduled', {measurerId: measurer.id, installerIds: [installer.id]}),
      ]);
      const saved = await boss.request.put(stateUrl, {data: state});
      assert.equal(saved.status(), 200, await saved.text());

      // 1. «Команда»: one tile, both roles, dark and light.
      const {page, frame} = await openDarkSection(boss, base, '/crm/team');
      const tile = frame.locator('[data-team-person]').filter({hasText: NAME});
      await tile.first().waitFor({state: 'visible', timeout: 20_000});
      need(await tile.count() === 1, `team@${label}: ${await tile.count()} tiles for one person`);
      const text = (await tile.first().innerText()).replace(/\s+/g, ' ');
      report.push(`tile@${label}: ${text}`);
      need(/Замерщик \+ Специалист по установке/i.test(text) && text.includes('+13105550177') && text.includes('$70/заказ') && text.includes('$2.75/sqft'), `team@${label}: roles, phone or pay are missing`);
      need(/Также в этой роли: [^\n]*QA Две Роли/.test((await frame.locator('body').innerText()).replace(/\s+/g, ' ')), `team@${label}: the installers' group does not name the person`);
      const wide = await frame.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      need(wide <= 1, `team@${label} scrolls sideways by ${wide}`);
      const dim = (await dimTexts(frame, `[data-team-person="${measurer.id}"]`));
      report.push(`dim@${label}: ${JSON.stringify(dim)}`);
      dim.filter(item => item.ratio < 3).forEach(item => failures.push(`team@${label} dark: unreadable «${item.text}» ${item.ratio}`));
      await tile.first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await shot(page, 'team-dark');
      await shot(tile.first(), 'tile-dark');
      await frame.evaluate((id: string) => (window as any).openTeamMemberEdit(id), measurer.id);
      await frame.locator('#tm-edit-roles').waitFor({state: 'visible', timeout: 10_000});
      need(await frame.locator('#tm-edit-role').count() === 0, `edit@${label}: a single-role choice for a person with two roles`);
      await page.waitForTimeout(800);
      await shot(page, 'edit-dark');
      await frame.evaluate(() => (window as any).closeModal());

      // 2. Both field roles open the same shell, with exactly one visible navigation and working frame.
      const working = async (target: any, expected?: string) => {
        for(let attempt=0;attempt<80;attempt+=1) {
          const frame = target.frames().find((x:any)=>x!==target.mainFrame() && x.url().includes('/legacy-crm'));
          const current = frame && await frame.evaluate('typeof currentUser === "function" ? currentUser()?.role : null').catch(()=>null);
          if(current && (!expected || current===expected)) return frame;
          await target.waitForTimeout(250);
        }
        throw new Error(`field frame not ready: ${expected || ''} ${target.url()}`);
      };
      const role = async (target:any,expected:string) => {
        await target.locator(`.rp-crm[data-rp-crm-role="${expected}"]`).waitFor({state:'visible',timeout:20000});
        const frame=await working(target,expected);
        assert.equal(await target.locator('.rp-crm').count(),1);
        assert.equal(await frame.locator('.app-sidebar:visible,.mobile-primary-nav:visible,.app-topbar:visible').count(),0);
        return frame;
      };
      await tile.first().locator('[data-team-role="installer"]').getByRole('button', {name: /Открыть кабинет/}).click();
      await page.waitForURL((url: URL) => url.pathname === '/crm', {timeout: 20_000});
      await role(page,'installer');
      await shot(page, 'cabinet-installer');
      const readable = async (target: any, step: string) => {
        const frame=await working(target);
        for (const [surface,scope] of [[frame,'.app-content'],[target,'header.rp-crm-topbar'],[target,phone?'.rp-crm-dock':'.rp-side-brand']]) {
          const found=await dimTexts(surface,scope as string);
          report.push(`${step}@${label} ${scope}: ${JSON.stringify(found)}`);
          found.filter(item=>item.ratio<3).forEach(item=>failures.push(`${step}@${label}: unreadable «${item.text}» ${item.ratio} ${item.where}`));
        }
      };
      const banner=page.locator('[data-crm-preview-banner]');
      assert.equal(await banner.count(),1);
      need(await banner.getByRole('button',{name:'Выйти из просмотра'}).isVisible(), `preview@${label}: exit unavailable`);
      await readable(page, 'cabinet installer dark');
      const turn = async (target:any,title:RegExp,expected:string) => {
        await target.locator('.rp-user-summary').click();
        await target.locator('.rp-user-menu button').filter({hasText:title}).first().click({timeout:20000});
        await role(target,expected);
      };
      await turn(page, /Кабинет:.*Замерщик/i,'measurer');
      await shot(page,'cabinet-measurer');
      await readable(page,'cabinet measurer dark');
      await page.getByRole('button',{name:'Выйти из просмотра',exact:true}).click();
      await page.waitForURL((url:URL)=>url.pathname==='/crm/team',{timeout:20000});
      await closeDarkSection(page);

      // The light theme of the same screen.
      const light = await boss.newPage();
      await light.goto(`${base}/crm/team`, {waitUntil: 'networkidle'});
      const lightTile = light.frameLocator('iframe').locator('[data-team-person]').filter({hasText: NAME}).first();
      await lightTile.waitFor({state: 'visible', timeout: 30_000});
      await lightTile.scrollIntoViewIfNeeded();
      await light.waitForTimeout(500);
      await shot(light, 'team-light');
      await boss.close();

      // 3. Own sign-in, role switch and reload; old URL is only a compatibility redirect.
      const staff = await signIn(EMAIL);
      const own = await staff.newPage();
      await own.goto(`${base}/legacy-crm`,{waitUntil:'domcontentloaded'});
      await own.waitForURL((url:URL)=>url.pathname==='/crm',{timeout:20000});
      let frameOwn=await working(own);
      const first=await frameOwn.evaluate('currentUser().role');
      need(first==='installer'||first==='measurer', `sign-in@${label}: opened as ${first}`);
      await role(own,first);
      await shot(own,'signed-in');
      await readable(own,`signed in ${first}`);
      const switched=first==='installer'?'measurer':'installer';
      await turn(own,first==='installer'?/Кабинет:.*Замерщик/i:/Кабинет:.*Специалист по установке/i,switched);
      await shot(own,'signed-in-switched');
      await readable(own,'switched');
      await own.reload({waitUntil:'domcontentloaded'});
      await role(own,switched);
      // The common menu reaches work, payroll, profile, the combined documents/taxes, and tasks.
      if(switched==='installer') {
        for(const path of ['/crm/section/jobs','/crm/section/payroll','/crm/section/documents','/crm/section/profile','/crm/section/tasks']) {
          await own.goto(base+path,{waitUntil:'domcontentloaded'});
          const inner=await role(own,'installer');
          assert.ok(await inner.locator('.app-content').isVisible());
          assert.ok(own.url().includes(path));
        }
      }
      assert.equal((await staff.request.get(base+'/api/v1/crm-ui/overview')).status(),403);
      assert.equal((await staff.request.get(base+'/api/v1/crm-ui/money')).status(),403);
      await staff.close();

      const after = (await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}})).payload as any;
      const orders = after.orders.filter((item: any) => String(item.id).startsWith('e2e2r-'));
      need(orders.length === 2 && orders.every((item: any) => item.measurerId === measurer.id) && orders[1].installerIds[0] === installer.id, `data@${label}: the assignments changed`);
      errors.forEach(error => failures.push(`pageerror@${label}: ${error}`));
    }
  } finally {
    console.log(report.join('\n'));
    if (browser) await browser.close();
    // Leave the team as other suites expect it.
    if (userId) await prisma.user.update({where: {user_id: userId}, data: {is_active: false}}).catch(() => {});
    const workspace = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
    const payload = workspace?.payload as any;
    if (payload?.orders) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: {...payload, orders: payload.orders.filter((item: any) => !String(item.id).startsWith('e2e2r-')), clients: (payload.clients || []).filter((item: any) => item.id !== 'e2e2r-client')}}});
    await prisma.$disconnect();
  }
  assert.deepEqual(failures, []);
  console.log('one card per person: ok');
}

main().catch((error) => { console.error(error); process.exit(1); });
