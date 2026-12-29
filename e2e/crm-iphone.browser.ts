import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// iPhone 13, WebKit. The projects list must be on the screen, and «Новый проект»
// must open the short form at once and save it. The test database is restored after.
const OUT = 'test-results/crm-iphone';

async function noSideScroll(page: { evaluate: (fn: () => boolean) => Promise<boolean> }, label: string, failures: string[]) {
  const wide = await page.evaluate(() => {
    const tooWide = (doc: Document) => doc.documentElement.scrollWidth > doc.documentElement.clientWidth + 1;
    const frames = Array.from(document.querySelectorAll('iframe')).flatMap((frame) => {
      try { return frame.contentDocument ? [frame.contentDocument] : []; } catch { return []; }
    });
    return [document, ...frames].some(tooWide);
  });
  if (wide) failures.push(`${label}: wider than the phone`);
}

async function mask(page: { evaluate: (fn: () => void) => Promise<void> }) {
  await page.evaluate(() => {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walk.nextNode();
    while (node) {
      const text = node.textContent || '';
      const next = text
        .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '•••@•••')
        .replace(/\+?\d[\d\s().-]{8,}\d/g, '••• ••• ••••');
      if (next !== text) node.textContent = next;
      node = walk.nextNode();
    }
  });
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, prisma);
  const playwright = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const {webkit, devices} = playwright;
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const manager = await prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.MANAGER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  const failures: string[] = [];
  let browser: any;
  try {
    const password = randomUUID();
    const managerPassword = randomUUID();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
    if (manager) await prisma.user.update({where: {user_id: manager.user_id}, data: {must_change_password: false, password_hash: hashPassword(managerPassword)}});
    browser = await webkit.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    // The CRM's own service worker takes over the page, and WebKit then sends the page's requests past the answers set
    // below, to the real map service. Its refusal is a page error here. This test does not check the worker.
    const context = await browser.newContext({...devices['iPhone 13'], serviceWorkers: 'block'});
    await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
    // The address services are outside the CRM: when one answers late or refuses, WebKit reports a page error "due to
    // access control checks". The test answers them here, at once.
    await context.route(/^https:\/\/(photon\.komoot\.io|nominatim\.openstreetmap\.org|router\.project-osrm\.org)\//, (route: any) =>
      route.fulfill({headers: {'access-control-allow-origin': '*'}, json: route.request().url().includes('photon') ? {features: []} : route.request().url().includes('nominatim') ? [] : {code: 'NoRoute', routes: []}}));
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error: Error) => errors.push(error.message));
    // A /crm screen starts fetching its menu links (Главная, Лиды, Проекты, Календарь...) in the background once it is
    // on screen. Leaving a screen while those are still loading makes WebKit cancel them, and the last one in line then
    // fails as "Fetch API cannot load /crm/calendar?_rsc=… due to access control checks" — an error from leaving, not
    // from the screen. A person reads a screen before tapping on; the test waits the same way before it moves on.
    const settle = () => page.waitForLoadState('networkidle', {timeout: 5_000}).catch(() => {});
    page.on('framenavigated', (frame: any) => {
      if (frame === page.mainFrame() && /\/legacy-crm/.test(frame.url())) failures.push(`left the shell for ${frame.url()}`);
    });

    await page.goto(base + '/login', {waitUntil: 'domcontentloaded'});
    await page.locator('input[type=email]').fill(owner.email);
    await page.locator('input[type=password]').fill(password);
    await page.locator('button[type=submit]').click();
    const signedIn = await page.waitForURL((url: URL) => !url.pathname.startsWith('/login'), {timeout: 8_000}).then(() => true).catch(() => false);
    if (!signedIn) {
      // next start marks the cookie Secure. WebKit on http://127.0.0.1 drops it; the same cookie is kept on the live https site.
      const login = await fetch(base + '/api/v1/auth/login', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email: owner.email, password})});
      const raw = (login.headers.getSetCookie?.() || []).find((item) => item.startsWith('rolanpro_session=')) || '';
      const token = raw.split(';')[0].slice('rolanpro_session='.length);
      if (!token) failures.push('login did not return a session');
      else await context.addCookies([{name: 'rolanpro_session', value: token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax'}]);
    }

    await page.goto(base + '/crm/projects', {waitUntil: 'domcontentloaded'});
    await page.getByRole('tab', {name: /Замер|Новые|Консультация/}).first().waitFor({state: 'visible', timeout: 20_000}).catch(() => failures.push('projects: no stage on the phone'));
    const board = await page.evaluate(() => {
      const column = document.querySelector('.rp-kanban-col');
      const parked = document.querySelector('.rp-crm-working-section');
      const box = column?.getBoundingClientRect();
      const frame = parked ? getComputedStyle(parked) : null;
      return {
        columnH: box ? Math.round(box.height) : 0,
        parked: parked ? frame?.display === 'none' || (parked as HTMLElement).hidden : true,
      };
    });
    if (board.columnH < 40) failures.push(`projects: the board is ${board.columnH}px tall`);
    if (!board.parked) failures.push('projects: the working CRM frame covers the list');
    await noSideScroll(page, 'projects', failures);
    await mask(page);
    await page.screenshot({path: `${OUT}/projects-iphone.png`});

    await page.getByRole('button', {name: 'Новый проект'}).click();
    const dialog = page.getByRole('dialog', {name: 'Новый проект'});
    const opened = await dialog.waitFor({state: 'visible', timeout: 3_000}).then(() => true).catch(() => false);
    if (!opened) failures.push(`create: the form was not visible within 3s (url ${page.url()})`);
    if (new URL(page.url()).pathname !== '/crm/projects') failures.push(`create: left /crm/projects for ${page.url()}`);
    const nested = await page.locator('iframe').evaluateAll((frames: Element[]) => frames.filter((frame) => {
      const box = frame.getBoundingClientRect();
      return box.width > 20 && box.height > 20 && getComputedStyle(frame).display !== 'none';
    }).length);
    if (nested) failures.push('create: a second shell is open in a frame');
    await mask(page);
    await page.screenshot({path: `${OUT}/create-iphone.png`});

    if (opened) {
      await dialog.getByText('Дополнительно').click();
      // Owner, 2026-12-17: «где нужно вносить дату, она работает криво». On the 390px phone a date
      // field is a finger high, 16px (no zoom on tap) and inside the screen.
      const dateField = await dialog.locator('input[name=birthday]').evaluate((input: HTMLElement) => {
        const box = input.getBoundingClientRect();
        return {height: box.height, right: box.right, font: parseFloat(getComputedStyle(input).fontSize), width: window.innerWidth};
      }).catch(() => null);
      if (!dateField) failures.push('create: the birthday date field is missing');
      else if (dateField.height < 43 || dateField.font < 16 || dateField.right > dateField.width + 1) failures.push(`create: date field on the phone is ${Math.round(dateField.height)}px high, ${dateField.font}px text, right edge ${Math.round(dateField.right)} of ${dateField.width}`);
      await dialog.locator('select[name=accountType]').selectOption('b2b');
      const company = await dialog.locator('input[name=companyName]').waitFor({state: 'visible', timeout: 1_000}).then(() => true).catch(() => false);
      if (!company) failures.push('create: B2B company field did not open');
      await dialog.locator('select[name=accountType]').selectOption('b2c');
      await dialog.locator('input[name=firstName]').fill('E2E');
      await dialog.locator('input[name=lastName]').fill('Phone');
      await dialog.locator('input[name=phone]').fill('4245550199');
      await dialog.locator('input[name=email]').fill('e2e-phone@example.com');
      await dialog.locator('input[name=addressStreet]').fill('1 Test Way');
      await dialog.locator('input[name=addressCity]').fill('Los Angeles');
      await dialog.locator('input[name=addressState]').fill('CA');
      await dialog.locator('input[name=addressZip]').fill('90001');
      await dialog.locator('select[name=source]').selectOption('direct');
      await dialog.locator('button[type=submit]').click();
      const saved = await page.waitForURL(/\/crm\/projects\/[^/]+(\/services)?$/, {timeout: 15_000}).then(() => true).catch(() => false);
      if (!saved) failures.push(`create: save did not open the project (${page.url()})`);
      else if (/\/legacy-crm/.test(page.url())) failures.push('create: save left for /legacy-crm');
      await page.getByText('Открываю раздел').waitFor({state: 'hidden', timeout: 20_000}).catch(() => {});
      await noSideScroll(page, 'project card', failures);
      await mask(page);
      await page.screenshot({path: `${OUT}/created-iphone.png`});
    }

    for (const [path, label] of [['/crm/leads', 'leads'], ['/crm/mail', 'mail']] as const) {
      await settle();
      await page.goto(base + path, {waitUntil: 'domcontentloaded'});
      // Let the screen's own requests finish: WebKit reports a request cut short by the next
      // navigation as a page error ("due to access control checks"), which is not a CRM fault.
      await page.waitForLoadState('networkidle', {timeout: 20_000}).catch(() => {});
      const tall = await page.evaluate(() => {
        const main = document.querySelector('.rp-main-brand');
        return main ? Math.round(main.getBoundingClientRect().height) : 0;
      });
      if (tall < 80) failures.push(`${label}: content is ${tall}px tall`);
      if (/\/legacy-crm/.test(page.url())) failures.push(`${label}: left the shell`);
      await noSideScroll(page, label, failures);
      await mask(page);
      await page.screenshot({path: `${OUT}/${label}-iphone.png`});
    }

    await settle();
    await page.goto(base + '/crm', {waitUntil: 'domcontentloaded'});
    const home = await page.locator('.crm-m-tile', {hasText: 'На счетах'}).first().waitFor({state: 'visible', timeout: 20_000}).then(() => true).catch(() => false);
    if (!home) failures.push('home: the figures of the owner are not on the phone');
    const homeBoard = await page.evaluate(() => {
      const main = document.querySelector('.rp-main-brand');
      return main ? Math.round(main.getBoundingClientRect().height) : 0;
    });
    if (homeBoard < 80) failures.push(`home: the content is ${homeBoard}px tall`);
    await noSideScroll(page, 'home', failures);
    await mask(page);
    await page.screenshot({path: `${OUT}/home-iphone.png`});
    await settle();

    const desk = await browser.newContext({viewport: {width: 1280, height: 800}});
    await desk.addInitScript('window.__name = window.__name || ((fn) => fn);');
    const deskPage = await desk.newPage();
    const deskLogin = await fetch(base + '/api/v1/auth/login', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email: owner.email, password})});
    const deskToken = ((deskLogin.headers.getSetCookie?.() || []).find((item) => item.startsWith('rolanpro_session=')) || '').split(';')[0].slice('rolanpro_session='.length);
    if (deskToken) await desk.addCookies([{name: 'rolanpro_session', value: deskToken, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax'}]);
    for (const [path, label, needle] of [['/crm', 'desk-home', 'На счетах'], ['/crm/projects', 'desk-projects', 'Новый проект'], ['/crm/leads', 'desk-leads', ''], ['/crm/mail', 'desk-mail', '']] as const) {
      await deskPage.goto(base + path, {waitUntil: 'domcontentloaded'});
      const tall = await deskPage.evaluate(() => Math.round((document.querySelector('.rp-main-brand')?.getBoundingClientRect().height) || 0));
      if (tall < 80) failures.push(`desktop ${label}: content is ${tall}px tall`);
      if (needle) {
        const seen = await deskPage.getByText(needle).first().waitFor({state: 'visible', timeout: 20_000}).then(() => true).catch(() => false);
        if (!seen) failures.push(`desktop ${label}: «${needle}» is missing`);
      }
      await mask(deskPage);
      await deskPage.screenshot({path: `${OUT}/${label}.png`});
    }
    await desk.close();

    if (!manager) failures.push('manager: no manager account in the test database');
    else {
      const phone = await browser.newContext({...devices['iPhone 13']});
      await phone.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const login = await fetch(base + '/api/v1/auth/login', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({email: manager.email, password: managerPassword})});
      const token = ((login.headers.getSetCookie?.() || []).find((item) => item.startsWith('rolanpro_session=')) || '').split(';')[0].slice('rolanpro_session='.length);
      if (!token) failures.push('manager: login failed');
      else {
        await phone.addCookies([{name: 'rolanpro_session', value: token, domain: '127.0.0.1', path: '/', httpOnly: true, sameSite: 'Lax'}]);
        const managerPage = await phone.newPage();
        await managerPage.goto(base + '/crm', {waitUntil: 'domcontentloaded'});
        const pulse = await managerPage.locator('.crm-m-tile', {hasText: 'На счетах'}).first().isVisible().catch(() => false);
        if (pulse) failures.push('manager: the bank balance is on the manager home');
        const tall = await managerPage.evaluate(() => Math.round((document.querySelector('.rp-main-brand')?.getBoundingClientRect().height) || 0));
        if (tall < 80) failures.push(`manager home: content is ${tall}px tall`);
        await managerPage.goto(base + '/crm/projects', {waitUntil: 'domcontentloaded'});
        await managerPage.getByRole('tab', {name: /Новые|Замер/}).first().waitFor({state: 'visible', timeout: 20_000}).catch(() => failures.push('manager projects: no stage'));
        await noSideScroll(managerPage, 'manager projects', failures);
        await mask(managerPage);
        await managerPage.screenshot({path: `${OUT}/manager-projects-iphone.png`});
      }
      await phone.close();
    }

    if (errors.length) failures.push(errors.join('; '));
    for (const failure of failures) console.log(`@@FAIL ${failure}`);
    assert.deepEqual(failures, []);
    console.log('iPhone WebKit: projects, owner home, and create project passed');
  } finally {
    await browser?.close();
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as never, revision: {increment: 1}}});
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password}});
    if (manager) await prisma.user.update({where: {user_id: manager.user_id}, data: {password_hash: manager.password_hash, must_change_password: manager.must_change_password}});
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
