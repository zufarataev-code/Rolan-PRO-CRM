import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {PrismaClient} from '@prisma/client';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-23: light letters on a light surface, and dark letters on a dark one,
// must not remain anywhere in /crm. This crawl reads the painted pixels behind each
// text run, including gradients and photos, at 1280 and 390.

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const OUT = 'test-results/crm-contrast-crawl';

type Sample = {
  text: string;
  ratio: number;
  need: number;
  color: string;
  bg: string;
  tag: string;
};

const ROUTES = [
  '/crm',
  '/crm/leads',
  '/crm/projects',
  '/crm/control-center',
  '/crm/calls',
  '/crm/section/coldcalls',
  '/crm/section/proposals',
  '/crm/clients',
  '/crm/mail',
  '/crm/section/quickEntry',
  '/crm/calendar',
  '/crm/tasks',
  '/crm/section/installerOps',
  '/crm/inventory',
  '/crm/contractors',
  '/crm/section/servicePricing',
  '/crm/section/ratesCosts',
  '/crm/section/paymentsdue',
  '/crm/section/accounting',
  '/crm/bank',
  '/crm/section/payroll',
  '/crm/section/reports',
  '/crm/team',
  '/crm/section/academy',
  '/crm/section/referrals',
  '/crm/section/reviews',
  '/crm/section/settings',
  '/crm/agent',
];

function lum(r: number, g: number, b: number) {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function parseColor(value: string) {
  const m = (value.match(/[\d.]+/g) || []).map(Number);
  return {r: m[0] || 0, g: m[1] || 0, b: m[2] || 0, a: m.length > 3 ? m[3] : 1};
}

function ratioOf(fg: {r: number; g: number; b: number}, bg: {r: number; g: number; b: number}) {
  const L1 = lum(fg.r, fg.g, fg.b);
  const L2 = lum(bg.r, bg.g, bg.b);
  return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
}

const collectScript = `(() => {
  const nodes = [];
  const visit = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let el = root instanceof Element ? root : null;
    const consider = (node) => {
      if (!(node instanceof HTMLElement)) return;
      const text = [...node.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE).map((child) => child.textContent || '').join('').trim();
      if (!text) return;
      const style = getComputedStyle(node);
      if (style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0) return;
      if (node.checkVisibility && !node.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})) return;
      if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') return;
      const textNode = [...node.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && (child.textContent || '').trim());
      const range = document.createRange();
      if (textNode) range.selectNodeContents(textNode);
      const box = textNode ? range.getBoundingClientRect() : node.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return;
      if (box.bottom < 0 || box.top > innerHeight || box.right < 0 || box.left > innerWidth) return;
      const cx = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2));
      const cy = Math.min(innerHeight - 1, Math.max(0, box.top + box.height / 2));
      const hit = document.elementFromPoint(cx, cy);
      if (hit && hit !== node && !node.contains(hit) && !hit.contains(node)) return;
      const owns = (x, y) => {
        const at = document.elementFromPoint(x, y);
        return Boolean(at && (at === node || node.contains(at)));
      };
      const points = [[cx, cy], [box.left + 2, box.top + box.height / 2], [box.right - 2, box.top + box.height / 2]]
        .map(([x, y]) => [Math.round(x), Math.round(y)])
        .filter(([x, y]) => x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && owns(x, y));
      if (!points.length) return;
      const fill = style.webkitTextFillColor && style.webkitTextFillColor !== 'rgba(0, 0, 0, 0)' ? style.webkitTextFillColor : style.color;
      const size = parseFloat(style.fontSize) || 16;
      const weight = Number(style.fontWeight) || 400;
      const large = size >= 24 || (size >= 18.66 && weight >= 700);
      nodes.push({
        text: text.replace(/\\s+/g, ' ').slice(0, 48),
        color: fill,
        need: large ? 3 : 4.5,
        tag: node.tagName.toLowerCase() + (node.className && typeof node.className === 'string' ? '.' + node.className.trim().split(/\\s+/).slice(0, 2).join('.') : ''),
        points,
        label: text.replace(/\s+/g, ' ').slice(0, 48),
      });
    };
    consider(el);
    while (walker.nextNode()) consider(walker.currentNode);
  };
  visit(document.body);
  return nodes;
})()`;

async function audit(page: {
  evaluate: (script: string) => Promise<unknown>;
  addStyleTag: (opts: {content: string}) => Promise<unknown>;
  screenshot: (opts?: {type?: 'png'}) => Promise<Buffer>;
  frames: () => Array<{
    evaluate: (script: string) => Promise<unknown>;
    addStyleTag?: (opts: {content: string}) => Promise<unknown>;
    frameElement: () => Promise<{boundingBox: () => Promise<{x: number; y: number; width: number; height: number} | null>}>;
    url: () => string;
    getByRole: (role: string, opts: {name: RegExp}) => {count: () => Promise<number>; first: () => {click: () => Promise<unknown>}};
  }>;
  mainFrame: () => unknown;
  waitForTimeout: (ms: number) => Promise<void>;
}) {
  const hide = `html.rp-contrast-hide.rp-contrast-hide.rp-contrast-hide, html.rp-contrast-hide.rp-contrast-hide.rp-contrast-hide * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; }`;
  const samples: Sample[] = [];
  const frames = page.frames();
  const main = page.mainFrame();
  const collected: Array<{frame: (typeof frames)[number]; nodes: Array<Record<string, unknown>>}> = [];
  for (const frame of frames) {
    const nodes = await frame.evaluate(collectScript).catch(() => []) as Array<Record<string, unknown>>;
    collected.push({frame, nodes});
  }
  const hideInline = `(() => {
    const saved = [];
    for (const el of document.querySelectorAll('*')) {
      saved.push([el, el.style.getPropertyValue('color'), el.style.getPropertyPriority('color'), el.style.getPropertyValue('-webkit-text-fill-color'), el.style.getPropertyPriority('-webkit-text-fill-color'), el.style.getPropertyValue('transition'), el.style.getPropertyPriority('transition')]);
      // Outline buttons animate colour. A restore mid-transition reads as half-faded text.
      el.style.setProperty('transition', 'none', 'important');
      el.style.setProperty('color', 'transparent', 'important');
      el.style.setProperty('-webkit-text-fill-color', 'transparent', 'important');
    }
    window.__rpContrastSaved = saved;
  })()`;
  const showInline = `(() => {
    for (const row of window.__rpContrastSaved || []) {
      const [el, color, colorPri, fill, fillPri, transition, transitionPri] = row;
      if (color) el.style.setProperty('color', color, colorPri); else el.style.removeProperty('color');
      if (fill) el.style.setProperty('-webkit-text-fill-color', fill, fillPri); else el.style.removeProperty('-webkit-text-fill-color');
      if (transition) el.style.setProperty('transition', transition, transitionPri); else el.style.removeProperty('transition');
    }
  })()`;
  // page.frames() includes the main frame. Hiding it twice would save the already
  // transparent colour, and the restore would leave later audits unable to read text.
  await page.evaluate(hideInline);
  for (const frame of frames) {
    if (frame === main) continue;
    await frame.evaluate(hideInline).catch(() => {});
  }
  await page.waitForTimeout(50);
  const shot = await page.screenshot({type: 'png'});
  const raw = await sharp(shot).ensureAlpha().raw().toBuffer({resolveWithObject: true});
  await page.evaluate(showInline);
  for (const frame of frames) {
    if (frame === main) continue;
    await frame.evaluate(showInline).catch(() => {});
  }
  await page.waitForTimeout(50);
  const pixel = (x: number, y: number) => {
    const px = Math.max(0, Math.min(raw.info.width - 1, x));
    const py = Math.max(0, Math.min(raw.info.height - 1, y));
    const i = (py * raw.info.width + px) * raw.info.channels;
    return {r: raw.data[i], g: raw.data[i + 1], b: raw.data[i + 2]};
  };
  // Frame boxes are relative to that frame. Add the iframe's position on the page.
  // page.frames() does not keep the main frame first, so compare against mainFrame().
  for (const group of collected) {
    let ox = 0;
    let oy = 0;
    if (group.frame !== main) {
      const handle = await group.frame.frameElement().catch(() => null);
      const box = handle ? await handle.boundingBox() : null;
      ox = box?.x || 0;
      oy = box?.y || 0;
    }
    for (const node of group.nodes) {
      const fg = parseColor(String(node.color || ''));
      if (fg.a < 0.2) continue;
      const rawPoints = Array.isArray(node.points) ? node.points as Array<[number, number]> : [];
      if (!rawPoints.length) continue;
      const [sx, sy] = rawPoints[0];
      const stillThere = await group.frame.evaluate(`(() => {
        const hit = document.elementFromPoint(${Number(sx)}, ${Number(sy)});
        if (!hit) return false;
        const text = (hit.textContent || '').replace(/\\s+/g, ' ');
        return text.includes(${JSON.stringify(String(node.text || '').slice(0, 24))});
      })()`).catch(() => false);
      if (!stillThere) continue;
      const pagePoints: Array<[number, number]> = [];
      for (const [x, y] of rawPoints) {
        const px = Number(x) + ox;
        const py = Number(y) + oy;
        // The phone dock can cover the bottom of the control-center frame. A sample
        // there reads the dock, not the tile behind the number.
        if (group.frame !== main) {
          const box = await group.frame.frameElement().then((handle) => handle.boundingBox()).catch(() => null);
          if (!box || px < box.x || py < box.y || px > box.x + box.width || py > box.y + box.height) continue;
          const covered = await page.evaluate(`(() => {
            const hit = document.elementFromPoint(${Math.round(px)}, ${Math.round(py)});
            return !hit || hit.tagName !== 'IFRAME';
          })()`).catch(() => true);
          if (covered) continue;
        }
        pagePoints.push([px, py]);
      }
      if (!pagePoints.length) continue;
      const points = pagePoints.map(([x, y]) => pixel(x, y));
      const painted = (bg: {r: number; g: number; b: number}) => ({
        r: fg.r * fg.a + bg.r * (1 - fg.a),
        g: fg.g * fg.a + bg.g * (1 - fg.a),
        b: fg.b * fg.a + bg.b * (1 - fg.a),
      });
      // Worst background among the sampled points: the one closest in luminance to the text.
      let worst = points[0];
      let worstRatio = ratioOf(painted(worst), worst);
      for (const point of points.slice(1)) {
        const ratio = ratioOf(painted(point), point);
        if (ratio < worstRatio) {
          worst = point;
          worstRatio = ratio;
        }
      }
      const need = Number(node.need) || 4.5;
      if (worstRatio + 0.05 < need) {
        samples.push({
          text: String(node.text || ''),
          ratio: Math.round(worstRatio * 100) / 100,
          need,
          color: String(node.color || ''),
          bg: `rgb(${worst.r}, ${worst.g}, ${worst.b})`,
          tag: String(node.tag || ''),
        });
      }
    }
  }
  return samples;
}

async function login(context: {request: {post: (url: string, opts: {data: unknown}) => Promise<{ok: () => boolean; status: () => number}>}}, email: string, password: string) {
  const response = await context.request.post(BASE + '/api/v1/auth/login', {data: {email, password}});
  assert.equal(response.ok(), true, `login failed for ${email}: ${response.status()}`);
}

async function open(page: {
  goto: (url: string, opts: {waitUntil: 'domcontentloaded'; timeout: number}) => Promise<unknown>;
  waitForTimeout: (ms: number) => Promise<void>;
  locator: (selector: string) => {waitFor: (opts: {state: 'hidden' | 'visible'; timeout: number}) => Promise<unknown>; count: () => Promise<number>; first: () => {waitFor: (opts: {state: 'visible'; timeout: number}) => Promise<unknown>}};
  frames: () => Array<{url: () => string; waitForSelector: (selector: string, opts: {timeout: number}) => Promise<unknown>}>;
}, path: string) {
  await page.goto(BASE + path, {waitUntil: 'domcontentloaded', timeout: 45000});
  await page.locator('.rp-crm-working-skeleton').waitFor({state: 'hidden', timeout: 20000}).catch(() => {});
  if (await page.locator('iframe').count()) {
    await page.locator('iframe').first().waitFor({state: 'visible', timeout: 20000}).catch(() => {});
    for (const frame of page.frames()) {
      if (frame.url().includes('embed=1')) await frame.waitForSelector('.cc, .card, body', {timeout: 15000}).catch(() => {});
    }
    await page.waitForTimeout(1200);
  }
  await page.waitForTimeout(700);
}

/** #933 cards: large visit, compact group only when one project has several services that day. */
async function revealCalendarCards(page: {
  locator: (selector: string) => {
    count: () => Promise<number>;
    first: () => {click: () => Promise<unknown>; scrollIntoViewIfNeeded: () => Promise<unknown>};
    filter: (opts: {hasText: string}) => {first: () => {click: () => Promise<unknown>}};
  };
  waitForTimeout: (ms: number) => Promise<void>;
  getByRole: (role: string, opts: {name: string}) => {click: () => Promise<unknown>; count?: () => Promise<number>};
  evaluate: (fn: () => void) => Promise<unknown>;
}) {
  const hideMap = page.getByRole('button', {name: 'Скрыть карту'});
  if (!hideMap.count || await hideMap.count()) await hideMap.click().catch(() => {});
  for (let step = 0; step < 4; step++) {
    if (await page.locator('.crm-cal-event').count()) break;
    await page.getByRole('button', {name: 'Вперёд'}).click().catch(() => {});
    await page.waitForTimeout(500);
  }
  await page.evaluate(() => {
    const card = document.querySelector('.crm-cal-event');
    const day = card?.closest('[data-day]')?.querySelector('button');
    if (day instanceof HTMLElement) day.click();
    card?.scrollIntoView({block: 'center'});
  }).catch(() => {});
  await page.locator('.crm-cal-event').first().scrollIntoViewIfNeeded().catch(() => {});
  await page.waitForTimeout(300);
}

async function main() {
  const prisma = new PrismaClient();
  if (process.env.CONTRAST_SKIP_GUARD !== "1") await assertServerUsesTestDatabase(BASE, prisma);
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const installer = await prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.INSTALLER}}}}});
  const password = 'contrast-crawl-password';
  const ownerHash = owner.password_hash;
  const ownerMust = owner.must_change_password;
  await prisma.user.update({where: {user_id: owner.user_id}, data: {must_change_password: false, password_hash: await hashPassword(password)}});
  let installerHash: string | null = null;
  let installerMust = false;
  if (installer) {
    installerHash = installer.password_hash;
    installerMust = installer.must_change_password;
    await prisma.user.update({where: {user_id: installer.user_id}, data: {must_change_password: false, password_hash: await hashPassword(password)}});
  }
  const project = await prisma.$queryRawUnsafe<Array<{id: string}>>(`select payload->'orders'->0->>'id' as id from legacy_workspaces where workspace_id = 'primary'`).catch(() => []);
  await prisma.$disconnect();

  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch(process.env.CONTRAST_CHROME ? {executablePath: process.env.CONTRAST_CHROME} : {});
  const report: Record<string, {found: number; samples: Sample[]}> = {};
  await mkdir(OUT, {recursive: true});

  try {
    for (const width of [1280, 390]) {
      const context = await browser.newContext({viewport: {width, height: width === 390 ? 844 : 900}});
      await context.addInitScript(() => localStorage.setItem('rolanpro.crm.theme.v1', 'emerald'));
      await login(context, owner.email, password);
      const page = await context.newPage();
      const paths = [...ROUTES];
      if (project[0]?.id) {
        paths.push(`/crm/projects/${project[0].id}`);
        paths.push(`/crm/projects/${project[0].id}/services`);
      }
      for (const path of paths) {
        await open(page, path);
        if (path === '/crm/control-center') {
          const embed = page.frames().find((item: {url: () => string}) => item.url().includes('embed=1'));
          await embed?.evaluate(`(() => { const s = [...document.querySelectorAll('span')].find((el) => (el.textContent || '').trim() === 'Монтаж'); s && s.scrollIntoView({block: 'center'}); })()`).catch(() => {});
          await page.waitForTimeout(300);
        }
        if (path === '/crm/calendar') {
          await revealCalendarCards(page);
          const weekBad = await audit(page);
          report[`${width} /crm/calendar week`] = {found: weekBad.length, samples: weekBad.slice(0, 12)};
          if (weekBad.length) console.log(`${width} /crm/calendar week`, weekBad.length, weekBad.slice(0, 4));
          await page.getByRole('button', {name: 'День'}).click().catch(() => {});
          await page.waitForTimeout(400);
          const dayBad = await audit(page);
          report[`${width} /crm/calendar day`] = {found: dayBad.length, samples: dayBad.slice(0, 12)};
          if (dayBad.length) console.log(`${width} /crm/calendar day`, dayBad.length, dayBad.slice(0, 4));
          await page.getByRole('button', {name: 'Месяц'}).click().catch(() => {});
          await page.waitForTimeout(400);
          const monthBad = await audit(page);
          report[`${width} /crm/calendar month`] = {found: monthBad.length, samples: monthBad.slice(0, 12)};
          if (monthBad.length) console.log(`${width} /crm/calendar month`, monthBad.length, monthBad.slice(0, 4));
        }
        if (path.includes('/crm/projects/') && !path.endsWith('/services')) {
          const frame = page.frames().find((item: {url: () => string}) => item.url().includes('legacy-crm'));
          const edit = frame?.getByRole('button', {name: /Редактировать проект/});
          if (edit && await edit.count()) {
            await edit.first().click().catch(() => {});
            await page.waitForTimeout(700);
          }
        }
        const bad = await audit(page);
        const key = `${width} ${path}`;
        report[key] = {found: bad.length, samples: bad.slice(0, 12)};
        if (bad.length) console.log(key, bad.length, bad.slice(0, 4));
      }
      // Selected and hover states on the home filters and the first project editor chips.
      await open(page, '/crm');
      const chip = page.locator('button, [role=tab]').first();
      if (await chip.count()) {
        await chip.hover().catch(() => {});
        const hoverBad = await audit(page);
        report[`${width} /crm hover`] = {found: hoverBad.length, samples: hoverBad.slice(0, 8)};
      }
      await page.locator('.rp-user-summary').click().catch(() => {});
      await page.waitForTimeout(300);
      const menuBad = await audit(page);
      report[`${width} /crm user menu`] = {found: menuBad.length, samples: menuBad.slice(0, 8)};
      await context.close();
    }

    if (installer) {
      const context = await browser.newContext({viewport: {width: 390, height: 844}});
      await context.addInitScript(() => localStorage.setItem('rolanpro.crm.theme.v1', 'emerald'));
      await login(context, installer.email, password);
      const page = await context.newPage();
      for (const path of ['/crm', '/crm/calendar', '/legacy-crm']) {
        await open(page, path);
        if (path === '/crm/calendar') await revealCalendarCards(page);
        const bad = await audit(page);
        report[`390 installer ${path}`] = {found: bad.length, samples: bad.slice(0, 8)};
      }
      await context.close();
    }
  } finally {
    const restore = new PrismaClient();
    await restore.user.update({where: {user_id: owner.user_id}, data: {password_hash: ownerHash, must_change_password: ownerMust}});
    if (installer && installerHash) await restore.user.update({where: {user_id: installer.user_id}, data: {password_hash: installerHash, must_change_password: installerMust}});
    await restore.$disconnect();
    await browser.close();
  }

  await writeFile(`${OUT}/report.json`, JSON.stringify(report, null, 2));
  const total = Object.values(report).reduce((sum, row) => sum + row.found, 0);
  const lines = Object.entries(report).map(([route, row]) => `${route}: ${row.found}`);
  console.log(lines.join('\n'));
  console.log('contrast failures', total);
  if (process.env.CONTRAST_CRAWL_REPORT_ONLY === '1') return;
  assert.equal(total, 0, `contrast crawl found ${total} text runs under the WCAG threshold`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
