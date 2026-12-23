import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-23: installer Academy titles were light text on pale mint cards.
// At 390px every installer screen keeps text at 4.5:1, and content stays below the top bar.

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

const contrastScript = `(() => {
  const lum = (rgb) => {
    const m = (rgb.match(/[\\d.]+/g) || []).map(Number);
    const f = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(m[0]) + 0.7152 * f(m[1]) + 0.0722 * f(m[2]);
  };
  const parse = (value) => {
    const m = (value.match(/[\\d.]+/g) || []).map(Number);
    return {r: m[0] || 0, g: m[1] || 0, b: m[2] || 0, a: m.length > 3 ? m[3] : 1};
  };
  const painted = (el) => {
    const style = getComputedStyle(el);
    let node = el;
    let bg = parse(style.backgroundColor);
    while (node && bg.a < 0.95) {
      node = node.parentElement;
      if (!node) break;
      const next = parse(getComputedStyle(node).backgroundColor);
      const a = bg.a + next.a * (1 - bg.a);
      bg = {
        r: a ? (bg.r * bg.a + next.r * next.a * (1 - bg.a)) / a : next.r,
        g: a ? (bg.g * bg.a + next.g * next.a * (1 - bg.a)) / a : next.g,
        b: a ? (bg.b * bg.a + next.b * next.a * (1 - bg.a)) / a : next.b,
        a,
      };
    }
    const ink = parse(style.color);
    const L1 = lum('rgb(' + ink.r + ',' + ink.g + ',' + ink.b + ')');
    const L2 = lum('rgb(' + bg.r + ',' + bg.g + ',' + bg.b + ')');
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    return {text: (el.innerText || el.textContent || '').trim().slice(0, 48), ratio: Math.round(ratio * 100) / 100, color: style.color, bg: 'rgb(' + Math.round(bg.r) + ', ' + Math.round(bg.g) + ', ' + Math.round(bg.b) + ')'};
  };
  const bad = [];
  const root = document.querySelector('.app-shell') || document.body;
  for (const el of Array.from(root.querySelectorAll('h1, h2, h3, p, span, small, b, strong, label, button, legend, li'))) {
    const text = (el.innerText || '').trim();
    if (!text || text.length > 180) continue;
    const box = el.getBoundingClientRect();
    if (box.width < 2 || box.height < 2) continue;
    const style = getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) continue;
    const row = painted(el);
    if (row.ratio < 4.5) bad.push(row);
    if (bad.length >= 12) break;
  }
  const bar = document.querySelector('.app-topbar');
  const content = document.querySelector('.app-content');
  const under = bar && content ? content.getBoundingClientRect().top + 1 < bar.getBoundingClientRect().bottom : false;
  return {bad, under};
})()`;

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const installer = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.INSTALLER}}}}});
  const password = 'installer-contrast-password';
  await prisma.user.update({where: {user_id: installer.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
  await prisma.$disconnect();

  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch();
  const context = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  const page = await context.newPage();
  await page.goto(BASE + '/login');
  await page.locator('input[type=email]').fill(installer.email);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', {name: 'Войти'}).click();
  await page.waitForURL(/legacy-crm|crm/, {timeout: 30_000});
  await page.goto(BASE + '/legacy-crm', {waitUntil: 'domcontentloaded'});
  await page.waitForFunction('typeof selectAppView === "function"', null, {timeout: 30_000});

  const screens = [
    ['today', 'dashboard'],
    ['works', 'installations'],
    ['week', 'analytics'],
    ['more', 'installerMore'],
    ['academy', 'academy'],
    ['profile', 'installerProfile'],
  ];
  for (const [label, view] of screens) {
    await page.evaluate(`selectAppView(${JSON.stringify(view)})`);
    await page.waitForTimeout(400);
    const result = await page.evaluate(contrastScript) as {bad: unknown[]; under: boolean};
    assert.equal(result.under, false, `${label}: content sits under the top bar`);
    assert.deepEqual(result.bad, [], `${label}: text is under 4.5:1`);
  }
  await page.evaluate('selectAppView("academy")');
  await page.getByRole('button', {name: /Подготовка к выезду/}).click();
  await page.waitForTimeout(300);
  const moduleResult = await page.evaluate(contrastScript) as {bad: unknown[]; under: boolean};
  assert.deepEqual(moduleResult.bad, [], 'academy module text is under 4.5:1');
  await browser.close();
  console.log('Installer screens at 390px keep text at 4.5:1 and below the top bar: passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
