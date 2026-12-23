import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-23: nothing on /crm may sit under the sticky top bar, and the bar itself stays opaque.
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

async function check(page: any, label: string) {
  await page.goto(BASE + '/crm', {waitUntil: 'domcontentloaded'});
  await page.locator('header.rp-crm-topbar').waitFor({timeout: 30_000});
  await page.locator('.crm-owner-period-table, .crm-owner-period-cards').first().waitFor({timeout: 30_000});
  await page.evaluate(() => {
    const main = document.querySelector('.rp-main-brand');
    if (main) main.scrollTop = Math.min(640, Math.max(0, main.scrollHeight - main.clientHeight));
    window.scrollTo(0, 640);
  });
  await page.waitForTimeout(200);
  const result = await page.evaluate(() => {
    const bar = document.querySelector('header.rp-crm-topbar');
    const main = document.querySelector('.rp-main-brand');
    if (!bar || !main) return {error: 'top bar or page is missing'};
    const barBox = bar.getBoundingClientRect();
    const bg = getComputedStyle(bar).backgroundColor;
    const parts = (bg.match(/rgba?\(([^)]+)\)/)?.[1] || '').split(',').map((part) => part.trim());
    const alpha = parts.length === 4 ? Number(parts[3]) : 1;
    const port = main.getBoundingClientRect();
    const nodes = Array.from(main.querySelectorAll('h1, h2, h3, table, tr, li, a, button, p, .crm-owner-tile'));
    const visible = nodes
      .map((node) => {
        const box = node.getBoundingClientRect();
        const top = Math.max(box.top, port.top);
        const bottom = Math.min(box.bottom, port.bottom);
        return {top, height: bottom - top, text: (node.textContent || '').trim().slice(0, 40)};
      })
      .filter((item) => item.height > 1)
      .sort((a, b) => a.top - b.top);
    const first = visible[0] ?? null;
    return {
      alpha: Number.isFinite(alpha) ? alpha : 1,
      bg,
      barBottom: barBox.bottom,
      firstTop: first?.top ?? null,
      firstText: first?.text ?? null,
      meter: Boolean(document.querySelector('.rp-office-meter')),
      windowScroll: window.scrollY,
    };
  });
  assert.equal(result.error, undefined, `${label}: ${result.error}`);
  assert.equal(result.meter, false, `${label}: the stray workday line is still in the top bar`);
  assert.ok(result.alpha >= 0.99, `${label}: top bar is transparent (${result.bg})`);
  assert.ok(result.firstTop !== null, `${label}: no content below the top bar`);
  assert.ok(result.firstTop + 0.5 >= result.barBottom, `${label}: content top ${result.firstTop} is under the bar bottom ${result.barBottom}`);
  assert.equal(result.windowScroll, 0, `${label}: the window scrolled instead of the page under the bar`);
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const password = 'topbar-check-password';
  await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
  await prisma.$disconnect();

  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({headless: true});
  try {
    for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
      const context = await browser.newContext({
        viewport,
        ...(viewport.width < 500 ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {}),
      });
      await context.addInitScript(() => localStorage.setItem('rolanpro.crm.theme.v1', 'emerald'));
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.ok(), true, 'owner login');
      const page = await context.newPage();
      await check(page, `${viewport.width}px`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log('Top bar stays opaque and page content stays below it at 1440 and 390.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
