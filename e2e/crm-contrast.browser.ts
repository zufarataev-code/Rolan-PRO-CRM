import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-22: dark text on a dark panel, and light text on a light tile, must not return.
// This walks painted text on the payroll page and in the employee modal and fails under 4.5:1.

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

const contrastScript = `(() => {
  const lum = (rgb) => {
    const m = (rgb.match(/[\\d.]+/g) || []).map(Number);
    const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
  };
  const painted = (el) => {
    const style = getComputedStyle(el);
    let node = el;
    let bg = style.backgroundColor;
    while (node && (bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent')) {
      node = node.parentElement;
      bg = node ? getComputedStyle(node).backgroundColor : 'rgb(255, 255, 255)';
    }
    const L1 = lum(style.color);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    return {text: (el.textContent || '').trim().slice(0, 48), ratio: Math.round(ratio * 100) / 100, color: style.color, bg};
  };
  const root = document.querySelector('[data-employee-card]') || document.body;
  const bad = [];
  for (const el of Array.from(root.querySelectorAll('th, td, h3, h4, .emp-tile small, .emp-tile span, .emp-tile b, .text-gray-500'))) {
    if (!(el.textContent || '').trim()) continue;
    const box = el.getBoundingClientRect();
    if (!box.width || !box.height) continue;
    const row = painted(el);
    if (row.ratio < 4.5) bad.push(row);
    if (bad.length >= 8) break;
  }
  return bad;
})()`;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const password = 'contrast-check-password';
  await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: await hashPassword(password)}});
  await prisma.$disconnect();

  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch();
  const context = await browser.newContext({viewport: {width: 1280, height: 800}});
  await context.addInitScript(() => localStorage.setItem('rolanpro.crm.theme.v1', 'emerald'));
  const page = await context.newPage();
  await page.goto(BASE + '/login');
  await page.locator('input[type=email]').fill(owner.email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', {name: 'Войти'}).click();
  await page.waitForURL(/\/crm/, {timeout: 30_000});
  await page.goto(BASE + '/crm/section/payroll', {waitUntil: 'domcontentloaded'});
  const frame = await (async () => {
    for (let i = 0; i < 40; i++) {
      const found = page.frames().find((item: {url: () => string}) => item.url().includes('legacy-crm'));
      if (found && await found.evaluate('typeof openEmployeeCard === "function" && typeof db !== "undefined" && Array.isArray(db.users)').catch(() => false)) return found;
      await page.waitForTimeout(400);
    }
    throw new Error('payroll frame did not load');
  })();
  await frame.locator('[data-payroll-earnings]').waitFor({state: 'attached', timeout: 15_000});
  // The CRM's functions exist before the payroll view and its theme have painted: the first read of the
  // labels then gets the bare utility grey (#6B7280) with no theme ink, on main as on any branch. Read the
  // colours once the payroll view is on screen and the workspace theme's variables are on the page.
  await frame.waitForFunction(`(() => {
    if (!document.querySelector('#app > .app-shell.view-payroll')) return false;
    return getComputedStyle(document.body).getPropertyValue('--lg-ground').trim() !== '';
  })()`, null, {timeout: 15_000, polling: 'raf'});
  const pageBad = await frame.evaluate(contrastScript);
  assert.deepEqual(pageBad, [], 'payroll page text is under 4.5:1');
  const userId = await frame.evaluate('((typeof db !== "undefined" && db.users) || []).find((user) => user.role !== "owner")?.id');
  assert.ok(userId, 'no employee to open');
  await frame.evaluate(`openEmployeeCard(${JSON.stringify(userId)}, 'year', 0)`);
  await frame.locator('[data-employee-card]').waitFor({state: 'attached', timeout: 15_000});
  await page.waitForTimeout(500);
  const modalBad = await frame.evaluate(contrastScript);
  assert.deepEqual(modalBad, [], 'payroll employee modal text is under 4.5:1');
  await frame.evaluate('typeof closeModal === "function" && closeModal()');
  for (const path of ['/crm', '/crm/projects', '/crm/calendar', '/crm/section/projects']) {
    await page.goto(BASE + path, {waitUntil: 'domcontentloaded'});
    await page.waitForTimeout(800);
    const shellBad = await page.evaluate(contrastScript);
    assert.deepEqual(shellBad, [], `${path} text is under 4.5:1`);
    const legacy = page.frames().find((item: {url: () => string}) => item.url().includes('legacy-crm'));
    if (legacy) {
      const legacyBad = await legacy.evaluate(contrastScript).catch(() => []);
      assert.deepEqual(legacyBad, [], `${path} legacy text is under 4.5:1`);
    }
  }
  await browser.close();
  console.log('Payroll page and employee modal keep text at 4.5:1: passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
