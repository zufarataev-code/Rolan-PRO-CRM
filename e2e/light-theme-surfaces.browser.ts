import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

/*
 * Owner: in the light theme there is no dark screen, panel or modal.
 * This opens the main CRM windows in the light theme and fails when a large
 * box is dark, or when letters on that box fall under 4.5:1.
 *
 * Brand-green buttons and selected chips are filled controls, not panels.
 * A planted dark panel proves the check looks.
 */

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const OUT = 'test-results/light-theme-surfaces';
const P = 'light-surface-project';
const CLIENT = 'light-surface-client';
const HISTORY = 'light-surface-history';

const WINDOWS: Array<[string, string]> = [
  ['client contacts', `openClientContactProfile('${CLIENT}', '${P}')`],
  ['new client', 'openClientModal()'],
  ['payment', `openPaymentModal('${P}')`],
  ['sms', `openSmsComposer('${P}')`],
  ['windows and sizes', `openManagerMeasureModal('${P}')`],
  ['project tags', `openProjectTags('${P}')`],
  ['archive project', `openArchiveProjectModal('${P}')`],
  ['extra payment', `openInstallerAdjustment('${HISTORY}', 'light-surface-adjustment')`],
  ['proposal', `openProposalWizard('${P}')`],
];

const ROUTES = ['/crm/projects/' + P, '/crm/contractors', '/crm/team', '/crm/clients'];

const FIND = `(() => {
  const lum = (r, g, b) => {
    const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const parse = (value) => {
    const m = String(value).match(/[\\d.]+/g) || [];
    return {r: +m[0] || 0, g: +m[1] || 0, b: +m[2] || 0, a: m[3] === undefined ? 1 : +m[3]};
  };
  const skip = (el) => {
    if (el.matches('.crm-team-tabs button.is-on, .btn-primary, .rp-create, .bg-primary')) return true;
    if (el.matches('.crm-team-tabs button, .crm-contractors-hired')) return false;
    if (el.closest('.btn-primary, .rp-create, .bg-primary, [aria-pressed="true"]')) return true;
    if (el.matches('button, a.btn-primary, .btn-primary, .rp-create')) return true;
    if (el.classList.contains('modal-backdrop')) return true;
    return false;
  };
  const hits = [];
  for (const el of document.querySelectorAll('.modal-content, .card, .installer-adjust, .installer-adjust-modal, .installer-pay-breakdown, .crm-contractors-lead, .crm-contractors-hired, .crm-team-tabs button, .claim-dialog, .rp-intake-sheet, [data-slot="dialog-content"], [data-slot="sheet-content"]')) {
    if (!(el instanceof HTMLElement) || !el.checkVisibility({checkVisibilityCSS: true, checkOpacity: true})) continue;
    if (skip(el)) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 80 || box.height < 36) continue;
    const style = getComputedStyle(el);
    if (/url\\(/.test(style.backgroundImage) && !/gradient/.test(style.backgroundImage)) continue;
    const bg = parse(style.backgroundColor);
    if (bg.a < 0.55) continue;
    const L = lum(bg.r, bg.g, bg.b);
    if (L >= 0.28) continue;
    hits.push({
      name: el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 4).join('.') : ''),
      L: Math.round(L * 1000) / 1000,
      bg: style.backgroundColor,
      text: (el.innerText || '').replace(/\\s+/g, ' ').trim().slice(0, 60),
    });
  }
  const modal = document.querySelector('.modal-content.workspace-modal:has(#client-contact-phone)');
  let contrast = null;
  if (modal) {
    const input = modal.querySelector('#client-contact-phone');
    const title = modal.querySelector('h3');
    const sample = (el) => {
      if (!el) return null;
      const st = getComputedStyle(el);
      const fg = parse(st.color);
      let node = el;
      let bg = parse(st.backgroundColor);
      while (node && bg.a < 0.55) {
        node = node.parentElement;
        bg = node ? parse(getComputedStyle(node).backgroundColor) : {r: 255, g: 255, b: 255, a: 1};
      }
      const L1 = lum(fg.r, fg.g, fg.b);
      const L2 = lum(bg.r, bg.g, bg.b);
      return {ratio: Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100, color: st.color, bg: 'rgb(' + bg.r + ', ' + bg.g + ', ' + bg.b + ')'};
    };
    contrast = {title: sample(title), input: sample(input), modal: sample(modal)};
  }
  const tintOf = (el) => {
    if (!el) return null;
    const st = getComputedStyle(el);
    const bg = parse(st.backgroundColor);
    const border = parse(st.borderTopColor || st.borderLeftColor);
    const nearWhite = bg.a > 0.55 && bg.r >= 250 && bg.g >= 250 && bg.b >= 250;
    const chroma = Math.max(bg.r, bg.g, bg.b) - Math.min(bg.r, bg.g, bg.b);
    const borderChroma = Math.max(border.r, border.g, border.b) - Math.min(border.r, border.g, border.b);
    const tinted = !nearWhite && bg.a > 0.4;
    const accent = borderChroma >= 20 || chroma >= 8;
    return {ok: tinted || accent, bg: st.backgroundColor, border: st.borderTopColor, nearWhite};
  };
  const key = {};
  const contacts = document.querySelector('.modal-content.workspace-modal:has(#client-contact-phone)');
  if (contacts) {
    key.contacts = tintOf(contacts);
    key.contactsHeader = tintOf(contacts.querySelector(':scope > .flex'));
  }
  const adjust = document.querySelector('.installer-adjust, .installer-adjust-modal');
  if (adjust) key.adjust = tintOf(adjust);
  const lead = document.querySelector('.crm-contractors-lead');
  if (lead) key.contractors = tintOf(lead);
  const tab = document.querySelector('.crm-team-tabs button');
  if (tab) key.team = tintOf(tab);
  return {hits, contrast, key};
})()`;

function withFixtures(payload: any) {
  const created = new Date().toISOString();
  const owner = (payload.users || []).find((user: any) => user.role === 'owner')?.id || null;
  const installer = (payload.users || []).find((user: any) => user.role === 'installer')?.id;
  const keep = (list: any[] | undefined, prefix: string) => (list || []).filter((item) => !String(item.id).startsWith(prefix));
  payload.clients = [...keep(payload.clients, 'light-surface-'), {
    id: CLIENT, name: 'Example Design LLC', companyName: 'Example Design LLC', accountType: 'b2b',
    contactName: 'Alex Example', firstName: 'Alex', lastName: 'Example', phone: '+13105550100',
    email: 'client@example.com', source: 'google', createdAt: created, address: '100 Example Street, Los Angeles, CA 90017',
    telegramUsername: '@exampleclient', smsConsent: true,
  }];
  payload.orders = [...keep(payload.orders, 'light-surface-'), {
    id: P, number: 'R-TEST-210', clientId: CLIENT, status: 'measurement_done', createdAt: created, managerId: owner,
    serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: [], extraServices: [], extraExpenses: [],
    timeline: [], address: '100 Example Street, Los Angeles, CA 90017', paid: 0,
    measurements: {rooms: [{id: 'r1', name: 'Lobby', windows: [{id: 'w1', name: 'Window 1', measureScope: 'solar_film', width: 1200, height: 1500, qty: 1, pricePerSqft: 14}]}]},
  }, {
    id: HISTORY, number: 'R-TEST-211', clientId: CLIENT, status: 'completed', createdAt: created, managerId: owner,
    serviceType: 'solar_film', serviceTypes: ['solar_film'], installerIds: installer ? [installer] : [], extraServices: [], extraExpenses: [],
    timeline: [], address: '100 Example Street, Los Angeles, CA 90017', paid: 100, installationDoneAt: created, actSignedAt: created,
    installerAdjustments: installer ? [{id: 'light-surface-adjustment', userId: installer, amount: 40, date: created.slice(0, 10), reason: 'Первый день', alreadyPaid: true}] : [],
  }];
  return payload;
}

async function crmFrame(page: any) {
  for (let i = 0; i < 80; i++) {
    for (const frame of page.frames()) {
      if (frame !== page.mainFrame() && await frame.evaluate('typeof state !== "undefined" && Boolean(document.querySelector(".app-shell"))').catch(() => false)) return frame;
    }
    await page.waitForTimeout(250);
  }
  throw new Error('the CRM frame did not draw');
}

async function scan(page: any, label: string, failures: string[]) {
  const frames = page.frames();
  const hits: any[] = [];
  let contrast: any = null;
  for (const frame of frames) {
    const found = await frame.evaluate(FIND).catch(() => ({hits: [], contrast: null, key: {}}));
    hits.push(...found.hits);
    if (found.contrast) contrast = found.contrast;
    if (found.key) {
      for (const [name, row] of Object.entries(found.key) as Array<[string, any]>) {
        if (row && !row.ok) failures.push(`${label}: ${name} is a plain white block (${row.bg}, border ${row.border})`);
      }
    }
  }
  if (hits.length) failures.push(`${label}: dark surface ${hits.map((hit) => hit.name + ' ' + hit.bg).join('; ')}`);
  if (contrast) {
    for (const [part, row] of Object.entries(contrast) as Array<[string, any]>) {
      if (row && row.ratio < 4.5) failures.push(`${label}: ${part} contrast ${row.ratio}:1 ${row.color} on ${row.bg}`);
    }
  }
  return {hits, contrast};
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  assert.ok(original, 'the test workspace is missing');
  const ownerCard = ((original.payload as any).users || []).find((user: any) => user.role === 'owner');
  assert.ok(ownerCard, 'the test workspace has no owner card');
  const password = 'light-surface-password';
  const failures: string[] = [];
  let browser: any;
  try {
    await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: await hashPassword(password), legacy_user_ids: [ownerCard.id]}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withFixtures(structuredClone(original.payload)), revision: {increment: 1}}});
    await mkdir(OUT, {recursive: true});
    const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
    browser = await chromium.launch();
    for (const width of [1440, 390] as const) {
      const context = await browser.newContext({viewport: {width, height: width < 500 ? 844 : 900}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce'});
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', 'light');`);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.status(), 200, 'login failed');
      await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
      const page = await context.newPage();
      for (const route of ROUTES) {
        await page.goto(BASE + route, {waitUntil: 'domcontentloaded', timeout: 60_000});
        await page.waitForTimeout(1500);
        await scan(page, `${width} ${route}`, failures);
        await page.screenshot({path: `${OUT}/${width}-${route.replace(/[^\w]+/g, '-')}.png`});
      }
      await page.goto(BASE + '/crm/projects/' + P, {waitUntil: 'domcontentloaded', timeout: 60_000});
      const frame = await crmFrame(page);
      // The owner opens contacts from the project header, not only by calling the function.
      const contactsButton = frame.locator('.client-channel-link.contacts, [data-project-client-card]').first();
      if (await contactsButton.count()) {
        await contactsButton.click({timeout: 8_000});
        await frame.locator('#client-contact-phone').waitFor({state: 'visible', timeout: 8_000});
        await scan(page, `${width} project header contacts`, failures);
        const headerPhoto = await frame.locator('.modal-content.workspace-modal:has(#client-contact-phone) > .flex').first().evaluate((el: HTMLElement) => getComputedStyle(el).backgroundImage);
        if (headerPhoto.includes('url(')) failures.push(`${width} project header contacts: the light theme still paints a photo header`);
        await frame.evaluate(`closeModal()`);
      }
      // Self-test: a planted dark panel must be reported.
      await page.evaluate(`(() => {
        const box = document.createElement('div');
        box.className = 'card';
        box.id = 'light-surface-canary';
        box.textContent = 'canary dark panel';
        box.style.cssText = 'position:fixed;left:12px;top:120px;z-index:2147483647;width:220px;height:80px;background:#0b2c28;color:#f7fffb';
        document.body.append(box);
      })()`);
      await frame.evaluate(`(() => {
        const box = document.createElement('div');
        box.className = 'card';
        box.id = 'light-surface-canary';
        box.textContent = 'canary dark panel';
        box.style.cssText = 'position:fixed;left:12px;top:120px;z-index:2147483647;width:220px;height:80px;background:#0b2c28;color:#f7fffb';
        document.body.append(box);
      })()`);
      const planted = await scan(page, `${width} canary`, []);
      await page.evaluate(`document.getElementById('light-surface-canary')?.remove()`);
      await frame.evaluate(`document.getElementById('light-surface-canary')?.remove()`);
      if (!planted.hits.some((hit: any) => /canary dark panel/.test(hit.text) || (hit.bg === 'rgb(11, 44, 40)' && /card/.test(hit.name)))) failures.push(`${width}: the check did not see a planted dark panel`);
      await page.evaluate(`(() => {
        const box = document.createElement('div');
        box.className = 'crm-contractors-lead';
        box.id = 'light-tint-canary';
        box.textContent = 'canary plain white';
        box.style.cssText = 'position:fixed;left:12px;top:220px;z-index:2147483647;width:220px;height:48px;background:#ffffff;border:1px solid #ffffff;color:#002e32';
        document.body.append(box);
      })()`);
      const whitePlant: string[] = [];
      await scan(page, `${width} white-canary`, whitePlant);
      await page.evaluate(`document.getElementById('light-tint-canary')?.remove()`);
      if (!whitePlant.some((item) => /plain white block/.test(item))) failures.push(`${width}: the check did not see a planted plain white card`);

      for (const [name, call] of WINDOWS) {
        if (width < 500 && name === 'proposal') continue;
        try {
          await frame.evaluate(`state.modal = null; render(); ${call}; undefined`);
          await frame.locator('.modal-content').first().waitFor({state: 'visible', timeout: 8_000});
          await page.waitForTimeout(400);
          await scan(page, `${width} window: ${name}`, failures);
          if (name === 'client contacts') await page.screenshot({path: `${OUT}/contacts-${width}.png`});
        } catch (error) {
          failures.push(`${width} window: ${name} did not open (${String(error).split('\\n')[0]})`);
        }
      }
      await context.close();
    }
  } finally {
    await browser?.close();
    await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: owner.password_hash, must_change_password: owner.must_change_password, legacy_user_ids: owner.legacy_user_ids}});
    if (original) await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }
  await writeFile(`${OUT}/failures.json`, JSON.stringify(failures, null, 2));
  for (const item of failures) console.log('FAIL', item);
  assert.deepEqual(failures, [], 'light theme still has a dark surface or low contrast');
  console.log('light theme surfaces: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
