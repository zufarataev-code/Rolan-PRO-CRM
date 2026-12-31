import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-21: with the sizes hidden the client sees at once the general wiring scheme of one office and
// the total sq ft. The wall switch is a paid line of its own: without it in the КП neither the switch nor the
// voice control is drawn. An invented client opens the real page on a computer, on a phone, and as the PDF.
const OUT = 'test-results/smart-scheme';

const glass = (room: string, name: string, width: number, height: number, quantity: number) => ({
  room_name: room, window_id: `e2e-win-${name}`, window_name: name, width_in: width, height_in: height,
  width: Math.round(width * 25.4), height: Math.round(height * 25.4), quantity, sqft: Math.round((width * height * quantity) / 1.44) / 100,
  panels: [], smart: {control_mode: 'group', control: 'wifi', power_supply_model: null},
});
const WINDOWS = [glass('Office 1', 'A', 47, 101, 4), glass('Office 2', 'B', 47, 101, 4), glass('Conference room', 'C', 59, 110, 3), glass('Conference room', 'Door', 36, 97, 1)];
const SQFT = Math.round(WINDOWS.reduce((sum, item) => sum + item.sqft, 0) * 10) / 10;

// Like the other browser checks: the artifact zip cannot always be opened by the reviewers, so with this flag
// the picture is also printed into the job log as base64 lines.
async function shot(target: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await target.screenshot({path, type: 'jpeg', quality: 60});
  if (process.env.E2E_PRINT_SCREENSHOTS !== '1') return;
  const data = (await readFile(path)).toString('base64');
  console.log(`@@SHOT ${name} ${data.length}`);
  for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
}

async function main() {
  const db = new PrismaClient();
  const base = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';
  await assertServerUsesTestDatabase(base, db);
  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const tag = randomUUID().slice(0, 8);
  const owner = await db.user.findUniqueOrThrow({where: {email: 'owner@rolanpro.local'}});
  const service = await db.serviceType.findUniqueOrThrow({where: {service_code: 'SMART_FILM'}});
  const status = await db.pipelineStatus.findFirstOrThrow();
  const client = await db.client.create({data: {name: 'Sample Client', email: 'sample@example.com'}});
  let dealId = '';
  let browser: any;
  try {
    dealId = (await db.deal.create({data: {title: 'Smart film', client_id: client.client_id, pipeline_status_id: status.pipeline_status_id}})).deal_id;
    const publish = async (withSwitch: boolean, hideSizes = true) => {
      const token = `e2e-smart-${hideSizes ? 'scheme' : 'drawing'}-${withSwitch ? 'switch' : 'remote'}-${tag}`;
      const line = (title: string, price: number, sort_order: number, extra: object = {}) =>
        ({service_type_id: service.service_type_id, title_en: title, title_ru: title, line_price: price, unit_label: 'service', sort_order, ...extra});
      const lines = [
        line('Smart Film — Smart Prime White', 15000, 0, {
          item_kind: 'film', room_name: 'Office 1, Office 2, Conference room', description_en: `12 openings · ${SQFT} sq ft`,
          quantity: SQFT, unit_label: 'sq ft', measurement_snapshot: {windows: WINDOWS}, dynamic_fields: {materials: ['Smart Prime White']},
        }),
        line('Electrical Installation', 5000, 1, {dynamic_fields: {smart_role: 'electric'}}),
        ...(withSwitch ? [line('Wall Switch', 120, 2, {unit_label: 'piece', dynamic_fields: {smart_role: 'switch'}})] : []),
      ];
      const total = lines.reduce((sum, item) => sum + item.line_price, 0);
      await db.proposal.create({data: {
        deal_id: dealId, client_id: client.client_id, created_by: owner.user_id, title: 'Smart film', status: 'sent', access_token: token,
        hide_sizes: hideSizes, subtotal_amount: total, selected_total_amount: total, total_with_tax: total, sent_at: new Date(),
        expires_at: new Date(Date.now() + 30 * 86400000), proposal_items: {create: lines},
      }});
      return token;
    };

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const withSwitch of [false, true]) {
      const name = withSwitch ? 'with-switch' : 'without-switch';
      const token = await publish(withSwitch);
      for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
        const phone = viewport.width < 500;
        const label = `${name}-${viewport.width}`;
        const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error: Error) => errors.push(error.message));
        await page.goto(`${base}/proposal/${token}`, {waitUntil: 'networkidle'});

        const source = await page.content();
        // Bare numbers also live in the picture's own coordinates, so a size is looked for as a pair, in mm, or by its field.
        for (const secret of [/47\D{0,8}101/, /59\D{0,8}110/, /\b(1194|2565|1499|2794)\b/, /e2e-win-/, /\d+ openings/i, /width_in|height_in/]) assert.ok(!secret.test(source), `${label}: ${secret} must not reach the client`);

        const scheme = page.locator('[data-smart-general-scheme]:visible').first();
        await scheme.scrollIntoViewIfNeeded();
        await page.waitForFunction(() => Array.from(document.querySelectorAll('.sgs-photo')).some(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0));
        const text = await scheme.innerText();
        assert.ok(text.includes(`${SQFT} sq ft`), `${label}: total sq ft`);
        assert.equal(await scheme.locator('.sgs-parts li').count(), withSwitch ? 5 : 3, `${label}: parts in the list`);
        assert.equal(await scheme.locator('.sgs-mark').count(), withSwitch ? 5 : 3, `${label}: marks on the picture`);
        assert.equal(await scheme.locator('[data-scheme-switch]').count(), withSwitch ? 1 : 0, `${label}: the switch on the picture`);
        assert.equal(/wall switch/i.test(text), withSwitch, `${label}: wall switch in the text`);
        assert.equal(/voice control|alexa/i.test(text), withSwitch, `${label}: voice in the text`);
        // Nothing of the scheme sticks out of the screen or of its own picture.
        const outside = await scheme.evaluate((root: HTMLElement) => {
          const inner = window.innerWidth;
          return Array.from(root.querySelectorAll('.sgs-mark, .sgs-parts li, .sgs-head, .sgs-volts, .sgs-ceiling')).filter(el => {
            const box = el.getBoundingClientRect();
            return box.width > 0 && (box.left < -1 || box.right > inner + 1);
          }).map(el => (el as HTMLElement).innerText);
        });
        assert.deepEqual(outside, [], `${label}: parts outside the screen`);
        await shot(scheme, `${label}`);

        const before = await scheme.locator('.sgs-photo').getAttribute('src');
        await scheme.getByRole('button', {name: 'Switch off'}).click();
        await scheme.getByRole('button', {name: 'Switch on'}).waitFor();
        assert.notEqual(await scheme.locator('.sgs-photo').getAttribute('src'), before, `${label}: the glass turns private`);
        await page.waitForTimeout(400);
        await shot(scheme, `${label}-off`);

        if (!phone) {
          await page.emulateMedia({media: 'print'});
          const sheet = page.locator('.spd-page', {has: page.locator('[data-smart-general-scheme]')}).first();
          await sheet.waitFor({state: 'visible'});
          assert.equal(await sheet.locator('[data-scheme-switch]').count(), withSwitch ? 1 : 0, `${label}: the switch in the PDF`);
          assert.equal(/wall switch|voice control/i.test(await sheet.innerText()), withSwitch, `${label}: the switch and voice in the PDF text`);
          await shot(sheet, `${label}-pdf-page`);
          await page.pdf({path: `${OUT}/${label}.pdf`, preferCSSPageSize: true, printBackground: true});
        }
        assert.deepEqual(errors, [], `${label}: page errors`);
        await context.close();
      }
    }
    // The detailed drawing (sizes open) follows the same rule: no switch line, no switch, no voice.
    for (const withSwitch of [false, true]) {
      const token = await publish(withSwitch, false);
      for (const viewport of [{width: 1440, height: 900}, {width: 390, height: 844}]) {
        const label = `drawing-${withSwitch ? 'with' : 'without'}-switch-${viewport.width}`;
        const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(viewport.width < 500 ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
        await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
        const page = await context.newPage();
        const errors: string[] = [];
        page.on('pageerror', (error: Error) => errors.push(error.message));
        await page.goto(`${base}/proposal/${token}`, {waitUntil: 'networkidle'});
        await page.locator('.sps-techcta button').click();
        const sheet = page.locator('.sps-sheet.is-open');
        const drawing = sheet.locator('.pss-drawing').first();
        await drawing.waitFor({state: 'visible'});
        const text = `${await sheet.locator('.pss-specs').innerText()} ${(await sheet.locator('.pss-drawing svg, .pss-schemes').allTextContents()).join(' ')}`;
        assert.ok(text.includes('101'), `${label}: the sizes are on the detailed drawing`);
        assert.equal(/wall switch|wi-fi|lutron|alexa|voice/i.test(text), withSwitch, `${label}: wall switch and voice`);
        assert.equal(await sheet.locator('.pss-schemes > div').count(), withSwitch ? 4 : 2, `${label}: schemes under the drawing`);
        await drawing.scrollIntoViewIfNeeded();
        await shot(drawing, label);
        const legend = sheet.locator('.pss-schemes');
        await legend.scrollIntoViewIfNeeded();
        await shot(legend, `${label}-legend`);
        assert.deepEqual(errors, [], `${label}: page errors`);
        await context.close();
      }
    }
    console.log('Smart scheme: computer, phone and PDF, with and without the wall switch, general and detailed — OK');
  } catch (error) {
    if (browser) {
      const page = browser.contexts()[0]?.pages()[0];
      if (page) await shot(page, 'failure').catch(() => {});
    }
    throw error;
  } finally {
    await browser?.close();
    if (dealId) await db.deal.delete({where: {deal_id: dealId}});
    await db.client.delete({where: {client_id: client.client_id}});
    await db.$disconnect();
  }
}

main().catch(error => { console.error(error); process.exit(1); });
