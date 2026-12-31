import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {randomUUID} from 'node:crypto';
import {PrismaClient} from '@prisma/client';
import {assertServerUsesTestDatabase} from './guard';

// Owner, 2026-12-28 (a house like Roger's): rooms with solar film, and the kitchen as a pick between smart film
// with its zone, wiring and block, and plain solar film. Clients open the КП on a phone, so the kitchen card
// and the two project totals are opened on the real page at 360 and 390 wide and on a computer: no price may
// stick out of its card or off the screen, and a $0 line the block's own name already says is not repeated.
// An invented client and invented prices only.
const OUT = 'test-results/kp-kitchen-choice';

async function shot(target: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await target.screenshot({path, type: 'jpeg', quality: 70});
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
  const smart = await db.serviceType.findUniqueOrThrow({where: {service_code: 'SMART_FILM'}});
  const solar = (await db.serviceType.findUnique({where: {service_code: 'SOLAR_FILM'}})) ?? smart;
  const status = await db.pipelineStatus.findFirstOrThrow();
  const client = await db.client.create({data: {name: 'Sample Client', email: 'sample@example.com'}});
  let dealId = '';
  let browser: any;
  try {
    dealId = (await db.deal.create({data: {title: 'Solar and smart film', client_id: client.client_id, pipeline_status_id: status.pipeline_status_id}})).deal_id;
    const kitchen = (option: string, extra: object = {}) => ({choice_group: 'line:kitchen', choice_option: `line:kitchen:${option}`, choice_label: 'Kitchen', ...extra});
    const line = (service: {service_type_id: string}, title: string, price: number, sort_order: number, extra: object = {}) =>
      ({service_type_id: service.service_type_id, title_en: title, title_ru: title, line_price: price, unit_label: 'service', sort_order, ...extra});
    const lines = [
      line(solar, 'Solar film — Prime Silver 15', 5363.7, 0, {item_kind: 'film', room_name: 'Living room, Bedrooms', quantity: 357.58, unit_label: 'sq ft', dynamic_fields: {promo_sqft: 357.58, promo_per_sqft: 12}}),
      line(smart, 'Smart film installation', 2757.95, 1, {item_kind: 'film', room_name: 'Kitchen', quantity: 42.43, unit_label: 'sq ft', dynamic_fields: kitchen('a', {choice_title: 'Smart Prime Imperial 85, ready to switch', promo_sqft: 42.43, promo_per_sqft: 45})}),
      line(smart, 'Zone connection', 100, 2, {dynamic_fields: kitchen('a', {smart_role: 'zone'})}),
      line(smart, 'Electrical installation', 1000, 3, {dynamic_fields: kitchen('a', {smart_role: 'electric'})}),
      line(smart, 'Smart power block with voice control and wall switch', 500, 4, {dynamic_fields: kitchen('a', {smart_role: 'block'})}),
      line(smart, 'Wall switch', 0, 5, {unit_label: 'piece', dynamic_fields: kitchen('a', {smart_role: 'switch'})}),
      line(smart, 'Voice control', 0, 6, {dynamic_fields: kitchen('a', {smart_role: 'voice'})}),
      line(solar, 'Solar film — Prime Silver 15', 636.45, 7, {item_kind: 'film', room_name: 'Kitchen', quantity: 42.43, unit_label: 'sq ft', client_selected: false, dynamic_fields: kitchen('b', {choice_title: 'Prime Silver 15, solar film', promo_sqft: 42.43, promo_per_sqft: 12})}),
    ];
    const total = lines.reduce((sum, item) => sum + ((item as {client_selected?: boolean}).client_selected === false ? 0 : item.line_price), 0);
    const token = `e2e-kp-kitchen-${tag}`;
    await db.proposal.create({data: {
      deal_id: dealId, client_id: client.client_id, created_by: owner.user_id, title: 'Solar and smart film', status: 'sent', access_token: token,
      hide_sizes: true, subtotal_amount: total, selected_total_amount: total, total_with_tax: total, sent_at: new Date(),
      expires_at: new Date(Date.now() + 30 * 86400000),
      promo_offer: {film: 'Prime Silver 15', base_per_sqft: 15, promo_per_sqft: 12, by_line: true, days: 7},
      proposal_items: {create: lines},
    }});

    browser = await chromium.launch({headless: true});
    await mkdir(OUT, {recursive: true});
    for (const viewport of [{width: 360, height: 780}, {width: 390, height: 844}, {width: 1440, height: 900}]) {
      const phone = viewport.width < 500;
      const label = `kitchen-${viewport.width}`;
      const context = await browser.newContext({viewport, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true, deviceScaleFactor: 2} : {})});
      await context.addInitScript('window.__name = window.__name || ((fn) => fn);');
      const page = await context.newPage();
      const errors: string[] = [];
      page.on('pageerror', (error: Error) => errors.push(error.message));
      await page.goto(`${base}/proposal/${token}`, {waitUntil: 'networkidle'});

      const room = page.locator('[data-choice-room="line:kitchen"]:visible').first();
      await room.scrollIntoViewIfNeeded();
      assert.equal(await room.locator('.spc-option').count(), 2, `${label}: two kitchen options`);
      const text = await room.innerText();
      assert.ok(text.includes('$4,357.95'), `${label}: the smart option total`);
      assert.ok(text.includes('$636.45'), `${label}: the solar option total`);
      // The block's own name says the switch and the voice control: no «Included: Wall switch, Voice control».
      assert.equal(await room.locator('[data-included-lines]').count(), 0, `${label}: the included line repeats the block`);

      // Every price and text of a card stays inside its card's padding, and every card inside the screen.
      // The text's own box is measured (a Range), not its element's: a shrunk span hides text that spills out.
      const outside = await room.evaluate((root: HTMLElement) => {
        const inner = document.documentElement.clientWidth;
        const out: string[] = [];
        for (const card of Array.from(root.querySelectorAll('.spc-option'))) {
          const box = card.getBoundingClientRect();
          if (box.left < -1 || box.right > inner + 1) out.push(`card ${box.left}..${box.right} of ${inner}`);
          const style = getComputedStyle(card);
          const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
          const right = box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
          for (const el of Array.from(card.querySelectorAll('.sps-price, .spc-sub span, .spc-body h3, .spc-diff'))) {
            const range = document.createRange();
            range.selectNodeContents(el);
            const part = range.getBoundingClientRect();
            if (part.width > 0 && (part.left < left - 1 || part.right > right + 1)) out.push(`${(el as HTMLElement).innerText} ${Math.round(part.left)}..${Math.round(part.right)} in ${Math.round(left)}..${Math.round(right)}`);
          }
        }
        return out;
      });
      assert.deepEqual(outside, [], `${label}: parts outside their card`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${label}: the page scrolls sideways`);
      await shot(room, `${label}-card`);

      const totals = page.locator('.pst:visible').first();
      if (await totals.count()) {
        await totals.scrollIntoViewIfNeeded();
        const sums = await totals.innerText();
        assert.ok(/Total Project with smart film/.test(sums) && /Total Project without smart film/.test(sums), `${label}: two project totals`);
        const spill = await totals.evaluate((root: HTMLElement) => {
          const out: string[] = [];
          for (const block of Array.from(root.querySelectorAll('.pst-sums, .pst-total'))) {
            const box = block.getBoundingClientRect();
            const style = getComputedStyle(block);
            const left = box.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
            const right = box.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
            for (const el of Array.from(block.querySelectorAll('b, s, strong, span'))) {
              const range = document.createRange();
              range.selectNodeContents(el);
              const part = range.getBoundingClientRect();
              if (part.width > 0 && (part.left < left - 1 || part.right > right + 1)) out.push(`${(el as HTMLElement).innerText} ${Math.round(part.left)}..${Math.round(part.right)} in ${Math.round(left)}..${Math.round(right)}`);
            }
          }
          return out;
        });
        assert.deepEqual(spill, [], `${label}: totals outside their block`);
        await shot(totals, `${label}-totals`);
      }
      assert.deepEqual(errors, [], `${label}: page errors`);
      await context.close();
    }
    console.log('Kitchen pick: phone 360 and 390, computer — prices inside their cards, OK');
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
