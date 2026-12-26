import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-23: nothing on /crm may sit under the sticky top bar, and the bar itself stays opaque.
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const OUT = 'test-results/crm-topbar';

function luminance(color: string) {
  const [r, g, b] = (color.match(/[\d.]+/g) || []).slice(0, 3).map((part) => {
    const value = Number(part) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(ink: string, back: string) {
  const [high, low] = [luminance(ink), luminance(back)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

// The picture is also printed into the job log as base64 lines, like the other browser checks do.
async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 60});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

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
      // Below the desktop width refresh lives in the menu, and on a phone the menu opens from the dock.
      strays: Array.from(bar.querySelectorAll('.rp-reload-desk, .rp-menu-btn'))
        .filter((node) => node.getBoundingClientRect().width > 0)
        .map((node) => node.getAttribute('aria-label')),
      logos: Array.from(bar.querySelectorAll('.rp-logo-link img'))
        .filter((node) => node.getBoundingClientRect().width > 0)
        .map((node) => {
          const drawn = getComputedStyle(node).content;
          const file = /url\(/.test(drawn) ? drawn : (node as HTMLImageElement).currentSrc;
          const cell = getComputedStyle(node.closest('.rp-logo-link') as Element).backgroundColor;
          return {ink: /on-dark/.test(file) ? 'rgb(255, 255, 255)' : 'rgb(0, 77, 79)', back: /, 0\)$/.test(cell) ? bg : cell};
        }),
      words: Array.from(bar.querySelectorAll('.rp-menu-btn, .rp-office-weather, .rp-office time, .rp-office-left, .rp-search-toggle, .rp-user-photo'))
        .filter((node) => node.getBoundingClientRect().width > 0)
        .map((node) => {
          const style = getComputedStyle(node);
          const own = style.backgroundColor;
          return {name: String(node.className || node.tagName), ink: node.matches('.rp-menu-btn, .rp-search-toggle, .rp-user-photo') ? style.color : style.webkitTextFillColor, back: /, 0\)$/.test(own) ? bg : own};
        }),
    };
  });
  if (label.endsWith('390px')) await shot(page, `topbar-${label.replace(' ', '-')}`);
  assert.equal(result.error, undefined, `${label}: ${result.error}`);
  assert.equal(result.meter, false, `${label}: the stray workday line is still in the top bar`);
  assert.ok(result.alpha >= 0.99, `${label}: top bar is transparent (${result.bg})`);
  assert.ok(result.firstTop !== null, `${label}: no content below the top bar`);
  assert.ok(result.firstTop + 0.5 >= result.barBottom, `${label}: content top ${result.firstTop} is under the bar bottom ${result.barBottom}`);
  assert.ok(result.words.length > 0, `${label}: nothing to read in the top bar`);
  if (label.endsWith('390px')) {
    assert.deepEqual(result.strays, [], `${label}: a button hangs loose under the phone top bar`);
    assert.equal(result.logos.length, 1, `${label}: the phone top bar must show one logo`);
  }
  for (const logo of result.logos) {
    const ratio = contrast(logo.ink, logo.back);
    assert.ok(ratio >= 3, `${label}: the logo is ${logo.ink} on ${logo.back}, contrast ${ratio.toFixed(2)}`);
  }
  for (const word of result.words) {
    const ratio = contrast(word.ink, word.back);
    assert.ok(ratio >= 3, `${label}: "${word.name}" is ${word.ink} on ${word.back}, contrast ${ratio.toFixed(2)}`);
  }
  // The owner's period table is dark glass in both themes: its words must stay light on it, also under the cursor.
  const row = page.locator('.crm-owner-period-table tbody tr').first();
  if (await row.isVisible()) await row.hover();
  const desk = await page.evaluate(() => {
    const table = document.querySelector('.crm-owner-period-table');
    if (!table) return [];
    const plain = getComputedStyle(table).backgroundColor;
    return Array.from(table.querySelectorAll('tbody tr:first-child td:first-child, tfoot td:first-child, .crm-owner-period-cards b'))
      .filter((node) => node.getBoundingClientRect().width > 0)
      .map((node) => {
        const fill = getComputedStyle(node.closest('tr, li') || node).backgroundColor;
        const alpha = Number((fill.match(/[\d.]+/g) || [])[3] ?? 1);
        return {name: (node.textContent || '').trim(), ink: getComputedStyle(node).webkitTextFillColor, back: alpha < 0.5 ? plain : fill};
      });
  });
  if (label.startsWith('light')) await shot(page, `desk-${label.replace(' ', '-')}`);
  assert.ok(desk.length > 0, `${label}: the owner's period table has no words`);
  for (const word of desk) {
    const ratio = contrast(word.ink, word.back);
    assert.ok(ratio >= 3, `${label}: "${word.name}" is ${word.ink} on ${word.back}, contrast ${ratio.toFixed(2)}`);
  }
  assert.equal(result.windowScroll, 0, `${label}: the window scrolled instead of the page under the bar`);
  if (label.endsWith('390px')) await oneBarInSection(page, label);
}

// A working section inside /crm keeps the shell's bar only: the working CRM's own phone bar stays hidden there.
async function oneBarInSection(page: any, label: string) {
  await page.goto(BASE + '/crm/section/payroll', {waitUntil: 'domcontentloaded'});
  const handle = await page.waitForFunction(() => Array.from(document.querySelectorAll('iframe')).find((frame) => {
    const box = frame.getBoundingClientRect();
    if (!box.width || !box.height || getComputedStyle(frame).visibility === 'hidden') return false;
    try { return Boolean(frame.contentDocument?.querySelector('.app-shell .app-topbar')); } catch { return false; }
  }), undefined, {timeout: 60_000});
  const frame = await handle.asElement()?.contentFrame();
  assert.ok(frame, `${label}: the payroll section did not open`);
  const height = await frame.evaluate(() => document.querySelector('.app-shell .app-topbar')?.getBoundingClientRect().height ?? 0);
  await shot(page, `section-bar-${label.replace(' ', '-')}`);
  assert.equal(height, 0, `${label}: a second top bar of ${height}px is shown inside the section`);
}

async function main() {
  await mkdir(OUT, {recursive: true});
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const password = 'topbar-check-password';
  await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
  await prisma.$disconnect();

  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({headless: true});
  try {
    for (const [theme, viewport] of [
      ['emerald', {width: 1440, height: 900}], ['emerald', {width: 390, height: 844}],
      ['light', {width: 1440, height: 900}], ['light', {width: 390, height: 844}],
    ] as const) {
      const context = await browser.newContext({
        viewport,
        ...(viewport.width < 500 ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {}),
      });
      await context.addInitScript((value: string) => localStorage.setItem('rolanpro.crm.theme.v1', value), theme);
      const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
      assert.equal(login.ok(), true, 'owner login');
      const page = await context.newPage();
      await check(page, `${theme} ${viewport.width}px`);
      await context.close();
    }
  } finally {
    await browser.close();
  }
  console.log('Top bar stays opaque and page content stays below it at 1440 and 390 in both themes.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
