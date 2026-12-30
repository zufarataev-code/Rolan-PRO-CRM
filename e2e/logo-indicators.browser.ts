import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {PrismaClient} from '@prisma/client';
import {randomUUID} from 'node:crypto';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Guard: holiday logo snow stays animated, and indicator bars stay coloured, in both themes.
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const OUT = 'test-results/logo-indicators';

function grey(color: string) {
  const parts = (color.match(/[\d.]+/g) || []).slice(0, 3).map(Number);
  if (parts.length < 3) return true;
  const [r, g, b] = parts;
  return Math.max(r, g, b) - Math.min(r, g, b) < 18;
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const password = randomUUID();
  await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: hashPassword(password)}});
  const browser = await chromium.launch({headless: true, executablePath: process.env.E2E_CHROMIUM || undefined, args: ['--no-sandbox']});
  const failures: string[] = [];
  await mkdir(OUT, {recursive: true});
  try {
    for (const theme of ['light', 'emerald'] as const) {
      for (const width of [1440, 390]) {
        const phone = width < 500;
        const label = `${theme}-${width}`;
        const context = await browser.newContext({
          viewport: {width, height: phone ? 844 : 960},
          timezoneId: 'America/Los_Angeles',
          reducedMotion: 'no-preference',
          ...(phone ? {isMobile: true, hasTouch: true} : {}),
        });
        await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}'); localStorage.setItem('rp-holiday-logo', 'on');`);
        const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: {name: string; value: string}) => ({...cookie, secure: false})));
        const page = await context.newPage();
        // New Year snow is the holiday mark through 7 January in Los Angeles.
        await page.clock.setFixedTime(new Date('2026-12-30T20:00:00Z'));
        await page.goto(BASE + '/crm', {waitUntil: 'domcontentloaded', timeout: 60_000});
        await page.locator('.crm-m-tile-bar').first().waitFor({state: 'visible', timeout: 60_000});
        await page.waitForTimeout(800);
        const home = await page.evaluate(() => {
          const snow = [...document.querySelectorAll('.rp-living-logo__snow')].find((node) => {
            const box = node.getBoundingClientRect();
            return box.width > 0 && getComputedStyle(node).display !== 'none';
          });
          const flake = snow?.querySelector('.rp-living-logo__flake');
          const bars = [...document.querySelectorAll('.crm-m-tile-bar')].map((node) => getComputedStyle(node).backgroundColor);
          return {
            snow: Boolean(snow),
            animation: flake ? getComputedStyle(flake).animationName : '',
            duration: flake ? getComputedStyle(flake).animationDuration : '',
            bars,
          };
        });
        if (!home.snow) failures.push(`${label}: logo snow is missing`);
        if (home.animation !== 'rp-living-logo-snow') failures.push(`${label}: logo animation is ${home.animation || 'none'}`);
        if (!home.bars.length) failures.push(`${label}: home tiles have no indicator bars`);
        if (home.bars.some(grey)) failures.push(`${label}: a home indicator bar is grey (${home.bars.join(', ')})`);
        await page.screenshot({path: `${OUT}/home-${label}.png`});

        await page.goto(BASE + '/crm/leads', {waitUntil: 'domcontentloaded', timeout: 60_000});
        await page.locator('.crm-source-stage').first().waitFor({timeout: 45_000});
        const leadBars = await page.evaluate(() => [...document.querySelectorAll('.crm-source-stage')].map((node) => getComputedStyle(node, '::after').backgroundColor));
        if (!leadBars.length) failures.push(`${label}: leads have no source indicator bars`);
        if (leadBars.some(grey)) failures.push(`${label}: a leads indicator bar is grey (${leadBars.join(', ')})`);
        await context.close();
      }
    }

    // Reduced motion stops the fall and leaves the flakes still.
    const context = await browser.newContext({viewport: {width: 1440, height: 960}, reducedMotion: 'reduce', timezoneId: 'America/Los_Angeles'});
    await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', 'emerald');`);
    const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
    assert.equal(login.status(), 200);
    await context.addCookies((await context.cookies()).map((cookie: {name: string; value: string}) => ({...cookie, secure: false})));
    const page = await context.newPage();
    await page.clock.setFixedTime(new Date('2026-12-30T20:00:00Z'));
    await page.goto(BASE + '/crm', {waitUntil: 'domcontentloaded', timeout: 60_000});
    await page.locator('.crm-m-tile-bar').first().waitFor({state: 'visible', timeout: 60_000});
    const still = await page.evaluate(() => {
      const flake = document.querySelector('.rp-living-logo__flake');
      return flake ? getComputedStyle(flake).animationName : 'missing';
    });
    if (still !== 'none' && still !== 'missing') failures.push(`reduced motion still animates the logo (${still})`);
    await context.close();
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
  if (failures.length) throw new Error(`Logo and indicators:\n${failures.join('\n')}`);
  console.log('Logo animation and coloured indicator bars: both themes passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
