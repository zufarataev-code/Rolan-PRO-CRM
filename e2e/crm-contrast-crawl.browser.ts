import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {mkdir, writeFile} from 'node:fs/promises';
import {PrismaClient} from '@prisma/client';
import sharp from 'sharp';
import {hashPassword} from '../src/lib/auth/password';
import {ROLE_CODES} from '../src/lib/auth/constants';
import {assertServerUsesTestDatabase} from './guard';

/*
 * Owner, 2026-12-23: light letters on a light surface, and dark letters on a dark one, must not
 * come back anywhere in /crm. The check reads the PAINTED pixels behind every text run (gradients,
 * photos and transparency included), in both themes, at 1280 and 390, down to the end of the page,
 * with the CRM windows and the film chips open.
 *
 * It must not pass without looking:
 *  - it brings its own projects, films and visits: an empty CI database has no project card to open;
 *  - a screen or a window that does not open, or where nothing was measured, is a failure;
 *  - in every run it plants light-on-light and dark-on-dark text in the shell, in the CRM frame and
 *    in an open window, and fails if it does not catch them.
 *
 * Local use: CONTRAST_CHROME=<path to Chrome>, CONTRAST_COMBOS=light-390,emerald-1280,
 * CONTRAST_ONLY=<part of a screen name>, CONTRAST_REPORT_ONLY=1, CONTRAST_SHOTS=1.
 */

const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
const OUT = process.env.CONTRAST_OUT || 'test-results/crm-contrast-crawl';
const SHOTS = process.env.CONTRAST_SHOTS === '1';
const ONLY = process.env.CONTRAST_ONLY || '';
const THEMES = ['light', 'emerald'] as const;
const WIDTHS = [1280, 390] as const;
const MAX_HEIGHT = 7000;
/** Fewer measured texts than this means that the screen did not draw. */
const MIN_TEXTS = 5;

const P = 'contrast-project';
const VISIT = 'contrast-visit';
const HISTORY = 'contrast-history';
const CLIENT = 'contrast-client';
const FILM = 'contrast-film-prime95';

const ROUTES = [
  '/crm', '/crm/leads', '/crm/projects', '/crm/money', '/crm/money?tab=accounts', '/crm/money?tab=operations', '/crm/analytics', '/crm/system', '/crm/control-center', '/crm/calls', '/crm/section/coldcalls',
  '/crm/section/proposals', '/crm/clients', '/crm/mail', '/crm/section/quickEntry', '/crm/calendar', '/crm/tasks', '/crm/section/claims',
  '/crm/section/installerOps', '/crm/inventory', '/crm/contractors', '/crm/section/servicePricing',
  '/crm/section/ratesCosts', '/crm/section/paymentsdue',
  '/crm/section/payroll', '/crm/team', '/crm/section/academy', '/crm/section/referrals',
  '/crm/section/reviews', '/crm/materials', '/crm/section/settings', '/crm/agent', `/crm/projects/${P}`, `/crm/projects/${P}/services`,
  `/crm/projects/${HISTORY}`, '/legacy-crm', '/field/measure',
];

/** What an installer opens on the phone. */
const INSTALLER_ROUTES = ['/crm', '/crm/calendar', '/crm/section/jobs', '/crm/section/tasks', '/crm/section/payroll', '/crm/section/analytics', '/crm/section/documents', '/crm/section/taxes', '/crm/section/academy', '/crm/section/gena', '/crm/section/profile', '/crm/section/notifications', '/crm/projects/contrast-closed'];
const MEASURER_ROUTES = ['/crm', '/crm/calendar', '/crm/section/tasks', '/crm/section/analytics', '/crm/section/payroll', '/crm/section/academy', '/crm/section/notifications', '/crm/agent', '/field/measure'];
/*
 * Owner, 2026-12-29: the installer's profile, «Работы» and the global search were dark in the light theme on a
 * computer, and the check never saw them: the field cabinets were looked at only on a phone, only for unreadable
 * letters, and not every section was opened. Now every section of both cabinets is opened, on a phone and a
 * computer, and in the light theme a dark panel fails the check even where its letters can be read. Since the same
 * day every section is an address of /crm; an old address must lead there and open no second cabinet.
 */
const OLD_FIELD_ROUTES = ['/legacy-crm', '/legacy-crm#/payroll', '/legacy-crm#/more'];

/** Dark grounds that a person sees in the light theme: panels, cards, fields, plates (Owner, 2026-12-19 and 29). */
const DARK_PANELS = `(() => {
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const rgba = (value) => { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = ([r, g, b]) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  const name = (el) => el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '');
  const out = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!(el instanceof HTMLElement) || !el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})) continue;
    // Photos, the map, the snow on the logo and the coloured marks inside the technical sheet are pictures, not panels.
    if (el.closest('#installer-map, .leaflet-container, video, canvas, img, .legacy-side-snow, .phone-logo-snow, .tech-sheet [style*="background"], .cut-continuous-start, .cut-continuous-end, .smart-room-title')) continue;
    // The dim behind a window is a scrim. The window itself is a panel and is checked.
    if (el.classList.contains('modal-backdrop')) continue;
    const box = el.getBoundingClientRect();
    // A large dark surface, not a small mark. Owner, 2026-12-29: the light theme fails on a dark panel.
    if (box.width < 48 || box.height < 28 || box.width * box.height < 4000) continue;
    const style = getComputedStyle(el);
    const ground = rgba(style.backgroundColor);
    if (ground[3] < 0.6) continue;
    const dark = lum(ground);
    // A brand-green button is the CRM's own (Owner, 2026-12-20); a black one is not.
    const control = Boolean(el.closest('button, a, [role="button"]'));
    if (dark >= (control ? 0.03 : 0.2)) continue;
    const x = Math.min(innerWidth - 1, Math.max(0, box.left + box.width / 2));
    const y = Math.min(innerHeight - 1, Math.max(0, box.top + Math.min(box.height / 2, 12)));
    const at = document.elementFromPoint(x, y);
    if (!at || !(at === el || el.contains(at))) continue;
    out.push(name(el) + ' ' + style.backgroundColor + ' ' + Math.round(box.width) + 'x' + Math.round(box.height));
  }
  return [...new Set(out)].slice(0, 8);
})()`;
const MANAGER_ROUTES = ['/crm', '/crm/projects', '/crm/calendar', '/legacy-crm'];

/** Windows of the working CRM, opened by the same functions as its buttons. */
const WINDOWS: Array<[string, string]> = [
  ['project editor', `openProjectEditor('${P}')`],
  ['add service', `openServiceCashier('${P}')`],
  ['film direction', `openProjectDirectionWindow('${P}', 'smart')`],
  ['project services', `openManagerProjectServicesModal('${P}')`],
  ['windows and sizes', `openManagerMeasureModal('${P}')`],
  ['apply film', `openApplyFilmModal('${P}', 'project')`],
  ['project tags', `openProjectTags('${P}')`],
  ['payment', `openPaymentModal('${P}')`],
  ['proposal', `openProposalWizard('${P}')`],
  ['invoice', `openProjectInvoice('${P}')`],
  ['install', `openInstallWindow('${VISIT}')`],
  ['crew', `openAssignTeam('${VISIT}')`],
  ['work planner', `openWorkPlanner('${VISIT}')`],
  ['stage picker', `openKanbanStagePicker('${P}')`],
  ['archive project', `openArchiveProjectModal('${P}')`],
  ['sms', `openSmsComposer('${P}')`],
  ['new project', 'openOrderModal()'],
  ['new client', 'openClientModal()'],
  ['new lead', 'openManualLeadModal()'],
  ['calculator', 'openQuickCalculator()'],
  ['new film', 'openNewCatalogItemModal()'],
  ['new roll', `openAddRollModal('${FILM}')`],
  ['purchase', 'openPurchaseRequestModal()'],
  ['vendor', 'openVendorModal()'],
  ['new employee', 'openTeamMemberForm()'],
  ['employee card', `openEmployeeCard(db.users.find((user) => user.role !== 'owner').id, 'year', 0)`],
  ['cold company', 'openColdProspectModal()'],
  ['service price', `openServiceOfferingEditor('smart')`],
  ['extra payment', `openInstallerAdjustment('${HISTORY}', 'contrast-adjustment')`],
  ['new claim', `claimOpenCreate('${HISTORY}')`],
  ['claim project picker', `claimOpenPicker(); setTimeout(() => { document.getElementById('claim-pick-q').value = 'QA-CONTRAST'; claimPickInput('QA-CONTRAST'); }, 200)`],
];

type Bad = {text: string; ratio: number; need: number; color: string; bg: string; tag: string; box: string};
type Role = 'owner' | 'manager' | 'installer' | 'measurer';
type Row = {measured: number; found: number; samples: Bad[]};

function luminance(r: number, g: number, b: number) {
  const f = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
type Rgb = {r: number; g: number; b: number};
function ratioOf(a: Rgb, b: Rgb) {
  const x = luminance(a.r, a.g, a.b);
  const y = luminance(b.r, b.g, b.b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Every readable text of one document: own text, field values, placeholders, SVG labels. */
const COLLECT = `(() => {
  const canvas = document.createElement('canvas').getContext('2d', {willReadFrequently: true});
  const cache = new Map();
  // Chrome also reports oklab() and color(): let it paint the colour and read plain RGBA back.
  const rgba = (value) => {
    if (cache.has(value)) return cache.get(value);
    const plain = /^rgba?\\(([^)]+)\\)$/.exec(value);
    let out;
    if (plain) { const m = plain[1].split(/[ ,/]+/).filter(Boolean).map(Number); out = [m[0], m[1], m[2], m[3] === undefined ? 1 : m[3]]; }
    else { canvas.clearRect(0, 0, 1, 1); canvas.fillStyle = value; canvas.fillRect(0, 0, 1, 1); const d = canvas.getImageData(0, 0, 1, 1).data; out = [d[0], d[1], d[2], d[3] / 255]; }
    cache.set(value, out);
    return out;
  };
  const seenOpacity = new Map();
  const opacity = (el) => {
    if (!el) return 1;
    if (!seenOpacity.has(el)) seenOpacity.set(el, Number(getComputedStyle(el).opacity) * opacity(el.parentElement));
    return seenOpacity.get(el);
  };
  const nodes = [];
  const kept = [];
  const name = (el) => el ? el.tagName.toLowerCase() + (typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : '') : 'the photo';
  // The box that gives the colour under the text: the place to fix when a check fails.
  const painted = (el) => {
    for (let at = el; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (style.backgroundImage !== 'none' || rgba(style.backgroundColor)[3] > 0.5) return at;
    }
    return null;
  };
  const clip = (value) => value.replace(/\\s+/g, ' ').trim().slice(0, 48);
  const add = (el, text, color, box, sampleField) => {
    if (!/[\\p{L}\\p{N}]/u.test(text) || box.width < 2 || box.height < 2) return;
    if (!el.checkVisibility({checkOpacity: true, checkVisibilityCSS: true})) return;
    const style = getComputedStyle(el);
    if (style.clip === 'rect(0px, 0px, 0px, 0px)' || style.clipPath === 'inset(50%)') return;
    const mid = box.top + box.height / 2;
    const inset = (side) => parseFloat(style['border' + side + 'Width']) + parseFloat(style['padding' + side]);
    const xs = sampleField ? [box.left + inset('Left') + 3, box.left + inset('Left') + 14] : [box.left + box.width / 2, box.left + 2, box.right - 2];
    const points = xs.map((x) => [Math.round(x), Math.round(mid)]).filter(([x, y]) => {
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false;
      const at = document.elementFromPoint(x, y);
      return Boolean(at && (at === el || el.contains(at) || (at.contains(el) && getComputedStyle(el).pointerEvents === 'none')));
    });
    if (!points.length) return;
    const alpha = opacity(el);
    const ink = rgba(color);
    if (ink[3] === 0) return;
    const size = parseFloat(style.fontSize) || 16;
    const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
    const off = el.closest('button:disabled, input:disabled, select:disabled, textarea:disabled, [aria-disabled="true"]');
    kept.push(el);
    nodes.push({text: clip(text), color, ink: [ink[0], ink[1], ink[2], ink[3] * alpha], need: large || off ? 3 : 4.5, points,
      tag: name(el), box: name(painted(el))});
  };
  for (const el of document.body.querySelectorAll('*')) {
    if (el instanceof SVGTextContentElement) { add(el, el.textContent || '', getComputedStyle(el).fill, el.getBoundingClientRect()); continue; }
    if (!(el instanceof HTMLElement) || ['SCRIPT', 'STYLE', 'OPTION', 'NOSCRIPT', 'IFRAME'].includes(el.tagName)) continue;
    const field = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
    if (field) {
      if (/^(checkbox|radio|range|color|file|hidden)$/.test(el.type)) continue;
      const value = el instanceof HTMLSelectElement ? (el.selectedOptions[0]?.textContent || '') : el.value;
      const box = el.getBoundingClientRect();
      if (value.trim()) add(el, value, getComputedStyle(el).webkitTextFillColor, box, true);
      else if (el.placeholder) add(el, el.placeholder, getComputedStyle(el, '::placeholder').webkitTextFillColor, box, true);
      continue;
    }
    const child = [...el.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && (node.textContent || '').trim());
    if (!child) continue;
    const range = document.createRange();
    range.selectNodeContents(child);
    // The first painted line: the middle of a wrapped box can be empty space.
    const line = [...range.getClientRects()].find((box) => box.width >= 2 && box.height >= 2);
    if (line) add(el, child.textContent || '', getComputedStyle(el).webkitTextFillColor, line);
  }
  window.__rpKept = kept;
  return nodes;
})()`;

/** Text goes transparent so that the screenshot shows what lies behind it. Inline !important beats every layer. */
const HIDE = `(() => {
  const sheet = document.createElement('style');
  sheet.id = 'rp-contrast-hide';
  // The fade above the phone dock only covers what is scrolled under the dock.
  sheet.textContent = '.rp-crm:not(#_#_#_#_)::after{display:none!important}:not(#_#_#_#_)::placeholder{color:transparent!important;-webkit-text-fill-color:transparent!important}*,*::before,*::after{transition:none!important;animation-play-state:paused!important;caret-color:transparent!important;text-shadow:none!important}:not(#_#_#_#_)::before,:not(#_#_#_#_)::after{color:transparent!important;-webkit-text-fill-color:transparent!important}';
  document.head.append(sheet);
  window.__rpSaved = [...document.querySelectorAll('body, body *')].filter((el) => el.style).map((el) => {
    const old = el.getAttribute('style');
    el.style.setProperty('transition', 'none', 'important');
    for (const name of ['color', '-webkit-text-fill-color', ...(el instanceof SVGTextContentElement ? ['fill'] : [])]) el.style.setProperty(name, 'transparent', 'important');
    return [el, old];
  });
})()`;
const SHOW = `(() => {
  // The style attribute comes back letter for letter: rules such as [style*="#EEF2F8"] read it.
  // Colours come back while transitions are still off: a half-faded button must not be read next time.
  const put = (el, value) => value === null ? el.removeAttribute('style') : el.setAttribute('style', value);
  for (const [el, old] of window.__rpSaved || []) { put(el, old); el.style.setProperty('transition', 'none', 'important'); }
  document.body.offsetWidth;
  for (const [el, old] of window.__rpSaved || []) put(el, old);
  window.__rpSaved = null;
  document.getElementById('rp-contrast-hide')?.remove();
  return window.__rpKept.map((el) => el.isConnected);
})()`;

/** Frames that the person sees, with their place on the page. */
async function visibleFrames(page: any) {
  const out: Array<{frame: any; x: number; y: number; main: boolean}> = [{frame: page.mainFrame(), x: 0, y: 0, main: true}];
  for (const frame of page.frames()) {
    if (frame === page.mainFrame() || !frame.url().startsWith(BASE)) continue;
    const handle = await frame.frameElement().catch(() => null);
    if (!handle || !(await handle.isVisible().catch(() => false))) continue;
    const box = await handle.boundingBox();
    if (box && box.width > 10 && box.height > 10) out.push({frame, x: box.x, y: box.y, main: false});
  }
  return out;
}

/** A page that moved between reading the texts and the picture gives false colours: look again until it stands still. */
async function audit(page: any): Promise<{measured: number; bad: Bad[]}> {
  for (let i = 0; i < 6; i++) {
    const result = await look(page);
    if (result) return result;
    await page.waitForTimeout(300);
  }
  const frames = await visibleFrames(page);
  const empty = [];
  for (const item of frames) {
    if (item.main) continue;
    const nodes = await item.frame.evaluate(COLLECT).catch(() => []);
    if (!nodes.length) empty.push(item.frame.url());
  }
  if (empty.length) throw new Error(`a frame on the screen is empty: ${empty.join(', ')}`);
  throw new Error('the page does not stand still');
}

async function look(page: any): Promise<{measured: number; bad: Bad[]} | null> {
  const frames = await visibleFrames(page);
  const groups: Array<{x: number; y: number; main: boolean; nodes: any[]; frame: any}> = [];
  for (const item of frames) groups.push({...item, nodes: await item.frame.evaluate(COLLECT)});
  for (const {frame} of groups) await frame.evaluate(HIDE);
  let moved = false;
  let raw: {data: Buffer; info: {width: number; height: number; channels: number}};
  try {
    raw = await sharp(await page.screenshot({type: 'png'})).ensureAlpha().raw().toBuffer({resolveWithObject: true});
  } finally {
    for (const group of groups) {
      const alive: boolean[] = await group.frame.evaluate(SHOW);
      if (alive.includes(false)) moved = true;
    }
  }
  if (moved) return null;
  // An empty frame inside a drawn shell is not a checked screen. A tall resize can redraw the frame: look again.
  if (groups.some((group) => !group.main && !group.nodes.length)) return null;
  const places = (nodes: any[]) => nodes.map((node) => node.text + node.points.join(';')).join('|');
  for (const group of groups) if (places(group.nodes) !== places(await group.frame.evaluate(COLLECT))) return null;
  const bad: Bad[] = [];
  let measured = 0;
  for (const group of groups) {
    // The phone dock and the top bar can lie over the frame: such a pixel is not what the text stands on.
    const clear: boolean[][] = group.main ? [] : await page.evaluate(([list, dx, dy]: [number[][][], number, number]) =>
      list.map((points) => points.map(([x, y]) => [-4, 0, 4].every((step) => [x + dx + step, y + dy + step].every((at, i) => at < 0 || at >= (i ? innerHeight : innerWidth)) || document.elementFromPoint(x + dx + step, y + dy + step)?.tagName !== 'BUTTON' && document.elementFromPoint(x + dx, y + dy)?.tagName === 'IFRAME'))),
    [group.nodes.map((node) => node.points), group.x, group.y]);
    group.nodes.forEach((node, index) => {
      const [r, g, b, a] = node.ink as number[];
      let worst: {ratio: number; bg: Rgb} | null = null;
      (node.points as Array<[number, number]>).forEach(([px, py], at) => {
        const x = Math.round(px + group.x);
        const y = Math.round(py + group.y);
        if (x < 0 || y < 0 || x >= raw.info.width || y >= raw.info.height || (!group.main && !clear[index][at])) return;
        const i = (y * raw.info.width + x) * raw.info.channels;
        const bg = {r: raw.data[i], g: raw.data[i + 1], b: raw.data[i + 2]};
        const ratio = ratioOf({r: r * a + bg.r * (1 - a), g: g * a + bg.g * (1 - a), b: b * a + bg.b * (1 - a)}, bg);
        if (!worst || ratio < worst.ratio) worst = {ratio, bg};
      });
      if (!worst) return;
      measured += 1;
      const {ratio, bg} = worst as {ratio: number; bg: Rgb};
      if (ratio + 0.05 < node.need) bad.push({text: node.text, ratio: Math.round(ratio * 100) / 100, need: node.need, color: node.color, bg: `rgb(${bg.r}, ${bg.g}, ${bg.b})`, tag: node.tag, box: node.box});
    });
  }
  return {measured, bad};
}

/** Plants unreadable text and one readable line. A check that does not see them proves nothing. */
async function selfTest(page: any, frame: any, selector: string, where: string, failures: string[]) {
  let seen: string[] = [];
  // A redraw of the page can wipe the planted text, so an empty answer is asked again.
  for (let attempt = 0; attempt < 3 && !seen.length; attempt++) {
    await frame.evaluate(`(() => {
      const root = [...document.querySelectorAll(${JSON.stringify(selector)})].pop();
      const box = document.createElement('div');
      box.id = 'rp-contrast-canary';
      box.style.cssText = 'position:fixed;left:8px;top:120px;z-index:2147483647;display:grid';
      for (const [text, ink, fill] of [['canary light on light', '#f7fffb', '#d7f3e8'], ['canary dark on dark', '#08372c', '#0f3d30'], ['canary readable', '#08372c', '#ffffff']]) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = text;
        chip.style.cssText = 'padding:4px 10px;font-size:14px;border:0;box-shadow:none';
        chip.style.setProperty('color', ink, 'important');
        chip.style.setProperty('-webkit-text-fill-color', ink, 'important');
        chip.style.setProperty('background', fill, 'important');
        box.append(chip);
      }
      root.append(box);
    })()`);
    seen = (await audit(page)).bad.map((item) => item.text).filter((text) => text.startsWith('canary')).sort();
    await frame.evaluate(`document.getElementById('rp-contrast-canary')?.remove()`);
  }
  if (seen.join('|') !== 'canary dark on dark|canary light on light') failures.push(`self-test in ${where}: planted unreadable text was not reported exactly (saw: ${seen.join(', ') || 'nothing'})`);
}

/** The state that the check needs, on top of what the database already has. */
function withFixtures(payload: any) {
  const now = Date.now();
  const day = (n: number, hour = 18) => { const d = new Date(now + n * 86_400_000); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
  const created = new Date(now).toISOString();
  const users = payload.users || [];
  const owner = users.find((user: any) => user.role === 'owner')?.id || null;
  const installer = users.find((user: any) => user.role === 'installer')?.id;
  const measurer = users.find((user: any) => user.role === 'measurer')?.id;
  const crew = installer ? [installer] : [];
  const film = (id: string, category: string, filmCategory: string, brand: string, model: string) => ({id, category, filmCategory, brand, model, active: true});
  const window = (id: string, scope: string, offeringId: string, offeringName: string, catalogId: string, pricePerSqft: number) =>
    ({id, name: `Окно ${id}`, measureScope: scope, offeringId, offeringName, catalogId, width: 1200, height: 1500, qty: 1, pricePerSqft});
  const smart = (id: string) => window(id, 'smart_film', 'contrast-smart', 'Smart Prime', FILM, 60);
  const solar = (id: string) => window(id, 'solar_film', 'contrast-solar', 'Solar Control', 'contrast-film-solar', 14);
  const order = (id: string, number: string, status: string, extra: any = {}) => ({
    id, number, clientId: CLIENT, status, createdAt: created, managerId: owner, serviceType: 'smart_film', serviceTypes: ['smart_film', 'solar_film'],
    installerIds: [], extraServices: [], extraExpenses: [], timeline: [], statusTags: ['no_answer', 'hot'], address: '1200 Wilshire Blvd, Los Angeles, CA 90017',
    comment: 'Позвонить за час до приезда', paid: 500, projectFilmByScope: {smart_film: FILM},
    measurements: {rooms: [{id: 'r1', name: 'Гостиная', windows: [smart('w1'), smart('w2')]}, {id: 'r2', name: 'Спальня', windows: [solar('w3')]}]}, ...extra,
  });
  const keep = (list: any[] | undefined) => (list || []).filter((item) => !String(item.id).startsWith('contrast-'));
  payload.settings ||= {};
  payload.settings.catalog = [...keep(payload.settings.catalog),
    film(FILM, 'smart', 'Smart Prime Imperial', 'Rolan PRO', 'Smart Prime Imperial 95'), film('contrast-film-prime80', 'smart', 'Smart Prime Imperial', 'Rolan PRO', 'Smart Prime Imperial 80'),
    film('contrast-film-other', 'smart', 'Smart Standard', 'QA', 'Smart Standard 70'), film('contrast-film-solar', 'solar', 'Ceramic', 'Rolan PRO', 'Solar 20')];
  payload.settings.lastFilmByCategory = {...payload.settings.lastFilmByCategory, 'Smart Prime Imperial': FILM};
  payload.settings.serviceOfferings = [...keep(payload.settings.serviceOfferings),
    {id: 'contrast-smart', name: 'Smart Prime', direction: 'smart', pricePerSqft: 60, installerRatePerSqft: 5, filmIds: [FILM, 'contrast-film-prime80', 'contrast-film-other'], active: true},
    {id: 'contrast-solar', name: 'Solar Control', direction: 'solar', pricePerSqft: 14, installerRatePerSqft: 2.5, filmIds: ['contrast-film-solar'], active: true}];
  payload.inventory = [...keep(payload.inventory), {id: 'contrast-roll', catalogId: FILM, lotNumber: 'QA-95', widthMm: 1524, originalLengthM: 75, remainingLengthM: 75, costTotal: 9000, dateReceived: created}];
  payload.clients = [...keep(payload.clients), {id: CLIENT, name: 'Contrast Test Client', phone: '+13105550188', email: 'contrast@example.com', source: 'google', createdAt: created, address: '1200 Wilshire Blvd, Los Angeles, CA 90017'}];
  // An open claim: the one line in the project and in the entry card, and the card in the section.
  const claim = (id: string, orderId: string) => ({complaints: [{id, orderId, clientId: CLIENT, description: 'Пузыри на двух окнах в гостиной', type: 'warranty', source: 'client_call', cause: 'bubbles', status: 'new', photos: [], videos: [], createdAt: created, responsibleInstallerIds: [], audit: []}]});
  payload.orders = [...keep(payload.orders),
    order(P, 'QA-CONTRAST-1', 'measurement_done', claim('contrast-claim-1', P)),
    order(VISIT, 'QA-CONTRAST-2', 'installation_scheduled', {installationAt: day(1), installerIds: crew}),
    order('contrast-visit-2', 'QA-CONTRAST-3', 'installation_scheduled', {installationAt: day(2), installerIds: crew, serviceTypes: ['smart_film']}),
    // A consultation and a measurement on the same day: the calendar shows them as rows inside one project card.
    order('contrast-measure', 'QA-CONTRAST-4', 'measurement_scheduled', {consultationAt: day(1, 19), measurementAt: day(1, 20), measurerId: measurer, measurements: {rooms: []}}),
    order('contrast-new', 'QA-CONTRAST-5', 'new', {measurements: {rooms: []}}),
    order(HISTORY, 'QA-CONTRAST-6', 'completed', {...claim('contrast-claim-2', HISTORY), quickEntryDraft: true, installationAt: day(-20), installationDoneAt: day(-20), actSignedAt: day(-19), installerIds: crew,
      installerAdjustments: installer ? [{id: 'contrast-adjustment', userId: installer, amount: 40, date: day(-20).slice(0, 10), reason: 'Первый день, демонтаж', alreadyPaid: true}] : []}),
    order('contrast-waiting', 'QA-CONTRAST-7', 'installation_done', {installationAt: day(-1), installationDoneAt: day(-1), installerIds: crew}),
    order('contrast-closed', 'QA-CONTRAST-8', 'completed', {installationAt: day(-3), installationDoneAt: day(-3), actSignedAt: day(-2), installerIds: crew})];
  return payload;
}

/** The working CRM inside the frame that the person sees. */
async function crmFrame(page: any) {
  for (let i = 0; i < 60; i++) {
    for (const {frame, main} of await visibleFrames(page)) {
      if (!main && await frame.evaluate('typeof state !== "undefined" && typeof db !== "undefined" && Boolean(document.querySelector(".app-shell"))').catch(() => false)) return frame;
    }
    await page.waitForTimeout(250);
  }
  throw new Error('the CRM frame did not draw');
}

async function settle(page: any) {
  // Quiet = the visible text has stopped changing.
  let last = '';
  for (let i = 0; i < 24; i++) {
    const parts = await Promise.all((await visibleFrames(page)).map(({frame}) => frame.evaluate(`document.body.innerText.length + ':' + document.querySelectorAll('*').length + ':' + /Загружаю|Загрузка/.test(document.body.innerText) + ':' + document.readyState`).catch(() => 'moving')));
    const now = parts.join('|');
    if (now === last && !/true|loading|moving/.test(now)) return;
    last = now;
    await page.waitForTimeout(250);
  }
}

async function runCombo(browser: any, theme: string, width: number, role: Role, account: {email: string; password: string}, report: Record<string, Row>, failures: string[]) {
  const phone = width < 500;
  const height = phone ? 844 : 900;
  const combo = `${theme} ${width}${role === 'owner' ? '' : ` ${role}`}`;
  const context = await browser.newContext({viewport: {width, height}, timezoneId: 'America/Los_Angeles', reducedMotion: 'reduce'});
  await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
  const login = await context.request.post(BASE + '/api/v1/auth/login', {data: account});
  assert.equal(login.status(), 200, 'login failed');
  await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
  // Four browsers look at one workspace: a save is answered here and never reaches it.
  await context.route('**/api/v1/legacy-crm/state', (route: any) => route.request().method() === 'GET' ? route.continue()
    : route.fulfill({json: {data: {revision: route.request().postDataJSON()?.revision, updated_at: new Date().toISOString()}}}));
  const page = await context.newPage();
  page.on('dialog', (dialog: any) => dialog.dismiss().catch(() => {}));

  const check = async (name: string) => {
    const key = `${combo} ${name}`;
    if (SHOTS) await page.screenshot({path: `${OUT}/${key.replace(/[^\p{L}\p{N}]+/gu, '-')}.jpg`, type: 'jpeg', quality: 70});
    // The window is made tall enough to hold the whole screen: what is below the first view counts too.
    const need = await Promise.all((await visibleFrames(page)).map(({frame, y}) => frame.evaluate(`(() => {
      let h = document.documentElement.scrollHeight;
      for (const el of document.querySelectorAll('body *')) if (el.scrollHeight > el.clientHeight + 4 && el.clientHeight > 60 && el.clientWidth > innerWidth / 4 && /auto|scroll/.test(getComputedStyle(el).overflowY)) h = Math.max(h, el.scrollHeight + Math.max(0, el.getBoundingClientRect().top) + 160);
      return h;
    })()`).then((h: number) => h + y).catch(() => 0)));
    const tall = Math.min(MAX_HEIGHT, Math.ceil(Math.max(...need)) + 160);
    if (tall > height + 170) {
      await page.setViewportSize({width, height: tall});
      await settle(page);
    }
    let result: {measured: number; bad: Bad[]};
    try {
      const shown = await Promise.all((await visibleFrames(page)).map(({frame}) => frame.evaluate(`document.documentElement.dataset.rpCrmTheme || 'light'`)));
      if (!shown.every((name) => name === theme)) throw new Error('a frame shows another theme');
      result = await audit(page);
      if (theme === 'light') {
        const dark = (await Promise.all((await visibleFrames(page)).map(({frame}) => frame.evaluate(DARK_PANELS).catch(() => [])))).flat();
        if (dark.length) failures.push(`${key}: dark panels in the light theme: ${dark.join('; ')}`);
      }
    } finally {
      if (tall > height + 170) await page.setViewportSize({width, height});
    }
    const {measured, bad} = result;
    const seen = new Map(bad.map((item) => [item.tag + item.text, item]));
    if (await page.getByText(/Данные не загрузились/).count()) failures.push(`${key}: the screen shows a load error`);
    report[key] = {measured, found: seen.size, samples: [...seen.values()]};
    if (measured < MIN_TEXTS) failures.push(`${key}: only ${measured} texts were measured, the screen did not draw`);
    if (phone) {
      const spill = await Promise.all((await visibleFrames(page)).map(({frame}) => frame.evaluate(`(() => {
        const limit = innerWidth + 2;
        if (document.documentElement.scrollWidth > innerWidth + 2) return 'page ' + document.documentElement.scrollWidth;
        const scrolls = (el) => {
          for (let at = el; at && at !== document.body; at = at.parentElement) {
            const overflow = getComputedStyle(at).overflowX;
            if ((overflow === 'auto' || overflow === 'scroll') && at.scrollWidth > at.clientWidth + 2 && at.getBoundingClientRect().right <= limit) return true;
          }
          return false;
        };
        for (const el of document.querySelectorAll('body *')) {
          if (!(el instanceof HTMLElement) || !el.checkVisibility({checkVisibilityCSS: true})) continue;
          const box = el.getBoundingClientRect();
          if (box.width < 2 || box.height < 2) continue;
          if (box.right > limit && !scrolls(el)) return (el.className && String(el.className).slice(0, 40)) + ' ' + Math.round(box.right);
        }
        // The week on a phone shows all seven day columns of cards at once (Owner, 2026-12-20 and 26): the week
        // fits the screen, nothing in it scrolls sideways, and each of the seven day columns is at least 30px wide.
        if (location.pathname.startsWith('/crm/calendar')) {
          const week = document.querySelector('.crm-wk');
          if (week instanceof HTMLElement && week.checkVisibility({checkVisibilityCSS: true})) {
            if (week.getBoundingClientRect().right > limit || week.scrollWidth > week.clientWidth + 2) return 'crm-wk ' + Math.round(week.getBoundingClientRect().right);
            const columns = [...week.querySelectorAll('.crm-wk-col')];
            if (columns.length !== 7) return 'crm-wk columns ' + columns.length;
            const narrow = columns.find((el) => el.getBoundingClientRect().width < 30);
            if (narrow) return 'crm-wk column ' + Math.round(narrow.getBoundingClientRect().width);
            // The owner asked for the kind tiles' words whole on a phone's week (Dec 26): «Консультации», «Рекламации».
            const cut = [...document.querySelectorAll('.crm-cal-week .crm-cal-kinds .crm-overview-stage-name')].find((name) => name.scrollWidth > name.clientWidth + 0.5);
            if (cut) return 'crm-cal-kinds cut ' + cut.textContent;
          }
        }
        const kinds = document.querySelector('.crm-cal-kinds');
        if (kinds && getComputedStyle(kinds).overflowX !== 'visible' && kinds.scrollWidth > kinds.clientWidth + 2) return 'calendar chips scroll';
        return '';
      })()`).catch(() => '')));
      const cut = spill.find(Boolean);
      if (cut) failures.push(`${key}: wider than the 390px screen (${cut})`);
    }
  };
  const wanted = (name: string) => !ONLY || ONLY.split(',').some((part) => name.includes(part));
  const step = async (name: string, action: () => Promise<unknown>, still?: () => Promise<unknown>) => {
    if (!wanted(name)) return;
    // A busy CI machine can miss one answer: the second try decides. Unreadable text is never retried.
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await action();
        await settle(page);
        await check(name);
        await still?.();
        return;
      } catch (error) {
        if (attempt === 2) failures.push(`${combo} ${name}: ${String(error).split('\n')[0]}`);
      }
    }
  };
  const open = async (path: string) => {
    await page.goto(BASE + path, {waitUntil: 'domcontentloaded', timeout: 45_000});
    if (path.includes('#')) await page.reload({waitUntil: 'domcontentloaded', timeout: 45_000});
    await page.locator('.rp-crm-working-skeleton').first().waitFor({state: 'hidden', timeout: 45_000});
    if (path === '/crm/control-center') await page.locator('.rp-cc .cc-card').first().waitFor({state: 'visible', timeout: 45_000});
    if (path === '/crm/system') await page.frameLocator('iframe[title="Сервисы и агенты"]').locator('.cc h1').waitFor({state: 'visible', timeout: 45_000});
    if (path === '/crm/money?tab=operations' || path.startsWith('/crm/section/') || path.startsWith('/crm/projects/')) await crmFrame(page);
    if (path === '/field/measure') await page.locator('[data-slot="item"], [data-slot="empty"]').first().waitFor({state: 'visible', timeout: 45_000});
    if (path === '/crm/money?tab=accounts') await page.getByText('Загружаю…', {exact: true}).waitFor({state: 'hidden', timeout: 45_000});
  };

  if (role === 'installer' || role === 'measurer' || role === 'manager') {
    const routes = role === 'measurer' ? MEASURER_ROUTES : role === 'manager' ? MANAGER_ROUTES : INSTALLER_ROUTES;
    for (const path of routes) await step(path, async () => {
      await open(path);
      if (role !== 'manager' && path !== '/field/measure') {
        await page.locator('.rp-crm-topbar').first().waitFor({state: 'visible', timeout: 45_000});
        if (new URL(page.url()).pathname !== path) throw new Error(`the cabinet left ${path} for ${page.url()}`);
        if (path !== '/crm/calendar' && path !== '/crm/agent') await (await crmFrame(page)).locator('.app-content > *').first().waitFor({state: 'visible', timeout: 45_000});
        if (path === '/crm/agent') await (await crmFrame(page)).locator('.ai-agent-panel').first().waitFor({state: 'visible', timeout: 45_000});
      }
      if (role === 'installer' && path === '/crm') await (await crmFrame(page)).locator('#iday').first().waitFor({state: 'visible', timeout: 45_000});
      if (role === 'installer' && path.startsWith('/crm/projects/')) await (await crmFrame(page)).locator('.order-action-card').first().waitFor({state: 'visible', timeout: 45_000});
      if (role === 'installer' && path === '/crm/section/payroll') await (await crmFrame(page)).getByText('К выплате').first().waitFor({state: 'visible', timeout: 45_000});
      if (path === '/field/measure') await page.locator('[data-slot="item"], [data-slot="empty"]').first().waitFor({state: 'visible', timeout: 45_000});
      if (role === 'manager' && path === '/crm') await page.locator('.crm-week-card, .rp-crm').first().waitFor({state: 'attached', timeout: 45_000});
    });
    if (role === 'installer' || role === 'measurer') {
      // The check must see a dark panel: one is planted, and it has to be reported.
      if (theme === 'light' && wanted('dark panel self-test')) {
        await open('/crm');
        const frame = await crmFrame(page);
        await frame.evaluate(`(() => { const box = document.createElement('div'); box.id = 'rp-dark-canary'; box.style.cssText = 'position:fixed;left:40%;top:40%;width:160px;height:80px;z-index:2147483647;background:#0d2821'; document.body.append(box); })()`);
        const seen = await frame.evaluate(DARK_PANELS);
        await frame.evaluate(`document.getElementById('rp-dark-canary')?.remove()`);
        if (!seen.some((item: string) => item.startsWith('div '))) failures.push(`self-test in ${combo}: a planted dark panel was not reported (saw: ${seen.join(', ') || 'nothing'})`);
      }
      for (const path of OLD_FIELD_ROUTES) await step(`old address ${path}`, async () => {
        await page.goto(`${BASE}${path}`, {waitUntil: 'domcontentloaded', timeout: 60_000});
        await page.waitForURL((url: URL) => url.pathname.startsWith('/crm'), {timeout: 45_000});
        await (await crmFrame(page)).locator('.app-content > *').first().waitFor({state: 'visible', timeout: 45_000});
      });
      // The menu under the photo, and on a phone the whole «Меню», stand over the page: their letters are read too.
      await step('/crm menu under the photo', async () => {
        await open('/crm');
        await page.locator('.rp-crm-topbar details > summary').filter({visible: true}).last().click({timeout: 45_000});
        await page.locator('.rp-user-menu').first().waitFor({state: 'visible', timeout: 45_000});
      });
      // The search in the header on a computer, empty and in focus: its hint must be readable and its box light.
      if (!phone) await step('/crm search in focus', async () => {
        await open('/crm');
        await page.locator('.rp-crm-topbar input[type="search"]').first().focus({timeout: 45_000});
      });
      if (phone) await step('/crm open menu', async () => {
        await open('/crm');
        await page.locator('.rp-crm-dock button').last().click({timeout: 45_000});
        await page.locator('nav[aria-label="Разделы CRM"] a').filter({visible: true}).first().waitFor({state: 'visible', timeout: 45_000});
      });
    }
    await context.close();
    return;
  }

  for (const path of ROUTES) {
    await step(path, async () => {
      await open(path);
      // Home draws its panels one after another: the check waits for the visits it has planted.
      if (path === '/crm') await page.locator('.is-installs .crm-m-row').first().waitFor({state: 'attached', timeout: 45_000});
      if (path === '/crm/money' || path === '/crm/analytics') await page.locator('.crm-m-sum').first().waitFor({state: 'visible', timeout: 45_000});
    });
    if (path === '/crm' && wanted(path)) {
      await selfTest(page, page.mainFrame(), '.rp-crm', `${combo} shell`, failures);
      await step('/crm user menu', () => page.locator('.rp-user-summary').click());
      await page.keyboard.press('Escape');
    }
    if (path === '/crm') await step('week of installs', async () => {
      if (!(await page.locator('.is-installs .crm-m-row').count())) await open('/crm');
      await page.locator('.is-installs .crm-m-row').first().scrollIntoViewIfNeeded({timeout: 45_000});
    });
    if (path === '/crm/projects') await step('/crm/projects list', () => page.getByRole('tab', {name: /Список/}).first().click());
    if (path === '/crm/calendar') {
      await step('/crm/calendar day', () => page.getByRole('button', {name: 'День', exact: true}).click());
      await step('/crm/calendar week', () => page.getByRole('button', {name: 'Неделя', exact: true}).click());
      await step('/crm/calendar month', () => page.getByRole('button', {name: 'Месяц', exact: true}).click());
    }
  }

  // The project card being edited: the film block, its category, brand and film chips, the chosen film.
  await step('film chips', async () => {
    await open(`/crm/projects/${P}`);
    const frame = await crmFrame(page);
    const chosen = frame.locator('.film-brand-picker .btn-primary', {hasText: 'последняя'}).first();
    // The first server answer can redraw the card and close the editor: open it again until it stays.
    for (let i = 0; i < 5; i++) {
      await frame.evaluate(`projectEditStart('${P}')`);
      // The film list is folded behind «Поменять»: open every one before the chips are measured.
      await frame.locator('[data-film-change]').first().waitFor({state: 'visible', timeout: 15_000}).catch(() => {});
      for (let n = 0; n < 6 && await frame.locator('[data-film-change][aria-expanded="false"]').count(); n++) {
        await frame.locator('[data-film-change][aria-expanded="false"]').first().click();
      }
      await chosen.waitFor({state: 'visible', timeout: 15_000}).catch(() => {});
      await settle(page);
      if (await chosen.isVisible()) break;
    }
    await frame.evaluate(`[...document.querySelectorAll('.film-brand-picker .btn-primary')].find((chip) => chip.innerText.includes('последняя')).scrollIntoView({block: 'center'})`);
  }, async () => {
    // The CRM can redraw the card: the chips must still be there after the measuring.
    const chips = await (await crmFrame(page)).locator('.film-brand-picker .btn-primary').allInnerTexts();
    for (const label of ['Smart Prime Imperial', 'Rolan PRO', '1230 sq ft · последняя']) assert.ok(chips.some((chip: string) => chip.includes(label)), `«${label}» is not a selected chip (${chips.join(' | ')})`);
  });
  if (wanted('film chips')) await selfTest(page, await crmFrame(page), 'body', `${combo} CRM frame`, failures);

  await step('new project sheet', async () => {
    await open('/crm');
    await page.locator('.rp-create').first().click({timeout: 45_000});
    await page.locator('.rp-intake-sheet').waitFor({state: 'visible', timeout: 10_000});
  });

  let first = true;
  for (const [name, call] of WINDOWS) {
    const label = `window: ${name}`;
    // On the phone a project is created in the sheet above, not in the old window.
    if (!wanted(label) || (phone && name === 'new project')) continue;
    await step(label, async () => {
      if (first) await open(`/crm/projects/${P}`);
      const frame = await crmFrame(page);
      await frame.evaluate(`state.modal = null; render(); ${call}; undefined`);
      await frame.locator('.modal-content').first().waitFor({state: 'visible', timeout: 8_000});
    });
    if (first && (await (await crmFrame(page)).locator('.modal-content').count())) await selfTest(page, await crmFrame(page), '.modal-content', `${combo} window`, failures);
    first = false;
  }
  await context.close();
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const owner = await prisma.user.findFirstOrThrow({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.OWNER}}}}});
  const original = await prisma.legacyWorkspace.findUnique({where: {workspace_id: 'primary'}});
  assert.ok(original, 'the test workspace is missing');
  // Without this link the calendar and the board answer with an error instead of the projects.
  const ownerCard = ((original.payload as any).users || []).find((user: any) => user.role === 'owner');
  assert.ok(ownerCard, 'the test workspace has no owner card');
  const installer = await prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.INSTALLER}}}}});
  const installerCard = ((original.payload as any).users || []).find((user: any) => user.role === 'installer');
  assert.ok(installer && installerCard, 'the test workspace has no installer');
  const measurer = await prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.CONSULTANT}}}}});
  const measurerCard = ((original.payload as any).users || []).find((user: any) => user.role === 'measurer');
  assert.ok(measurer && measurerCard, 'the test workspace has no measurer');
  const manager = await prisma.user.findFirst({where: {is_active: true, user_accesses: {some: {role: {code: ROLE_CODES.MANAGER}}}}});
  const managerCard = ((original.payload as any).users || []).find((user: any) => user.role === 'manager');
  assert.ok(manager && managerCard, 'the test workspace has no manager');
  const people = [[owner, ownerCard.id], [manager, managerCard.id], [installer, installerCard.id], [measurer, measurerCard.id]] as const;
  const password = randomUUID();
  const report: Record<string, Row> = {};
  const failures: string[] = [];
  let browser: any;
  try {
    for (const [user, card] of people) await prisma.user.update({where: {user_id: user.user_id}, data: {must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [card]}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: withFixtures(structuredClone(original.payload)), revision: {increment: 1}}});
    await mkdir(OUT, {recursive: true});
    const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
    browser = await chromium.launch(process.env.CONTRAST_CHROME ? {executablePath: process.env.CONTRAST_CHROME} : {});
    const combos = THEMES.flatMap((theme) => [...WIDTHS.map((width) => [theme, width, 'owner'] as const), ...WIDTHS.map((width) => [theme, width, 'manager'] as const), ...WIDTHS.map((width) => [theme, width, 'installer'] as const), ...WIDTHS.map((width) => [theme, width, 'measurer'] as const)])
      .filter(([theme, width, role]) => !process.env.CONTRAST_COMBOS || process.env.CONTRAST_COMBOS.split(',').includes(`${theme}-${width}${role === 'owner' ? '' : `-${role}`}`));
    assert.ok(combos.length, 'no theme and width to check');
    await Promise.all(combos.map(([theme, width, role]) => runCombo(browser, theme, width, role, {email: role === 'owner' ? owner.email : role === 'manager' ? manager.email : role === 'measurer' ? measurer.email : installer.email, password}, report, failures)
      .catch((error) => { failures.push(`${theme} ${width} ${role}: ${String(error).split('\n')[0]}`); })));
  } finally {
    await browser?.close();
    for (const [user] of people) await prisma.user.update({where: {user_id: user.user_id}, data: {password_hash: user.password_hash, must_change_password: user.must_change_password, legacy_user_ids: user.legacy_user_ids}});
    await prisma.legacyWorkspace.update({where: {workspace_id: 'primary'}, data: {payload: original.payload as any, revision: original.revision}});
    await prisma.$disconnect();
  }

  await writeFile(`${OUT}/report.json`, JSON.stringify({failures, report}, null, 2));
  let total = 0;
  let measured = 0;
  for (const [name, row] of Object.entries(report)) {
    total += row.found;
    measured += row.measured;
    console.log(`${row.found ? 'FAIL' : 'ok  '} ${name}: ${row.found} of ${row.measured}`);
    for (const item of row.samples.slice(0, 6)) console.log(`       ${item.ratio}:1 (needs ${item.need}) «${item.text}» ${item.color} on ${item.bg} ${item.tag} in ${item.box}`);
  }
  for (const item of failures) console.log(`FAIL ${item}`);
  console.log(`contrast: ${Object.keys(report).length} screens, ${measured} texts, ${total} unreadable, ${failures.length} not checked`);
  if (process.env.CONTRAST_REPORT_ONLY === '1') return;
  assert.deepEqual(failures, [], 'some screens were not checked');
  assert.equal(total, 0, `${total} texts are unreadable (under 4.5:1, or 3:1 for large text)`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
