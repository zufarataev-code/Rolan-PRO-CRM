import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {Prisma, PrismaClient} from '@prisma/client';
import {hashPassword} from '../src/lib/auth/password';
import {assertServerUsesTestDatabase} from './guard';

// Owner: «Склад непонятный, нужна таблица и понятная навигация». The warehouse opens as tables
// with named tabs, separate receipt / write-off / request buttons, and demo stock only.
const OUT = 'test-results/warehouse-table';
const BASE = process.env.E2E_BASE_URL || 'http://127.0.0.1:3000';

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({path, type: 'jpeg', quality: 70, fullPage: true});
  if (process.env.E2E_PRINT_SCREENSHOTS === '1') {
    const data = (await readFile(path)).toString('base64');
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const ws = await prisma.legacyWorkspace.findUniqueOrThrow({where: {workspace_id: 'primary'}});
  const source = ws.payload as Record<string, any>;
  const catalog = Array.isArray(source.settings?.catalog) ? source.settings.catalog : [];
  const film = catalog[0] || {id: 'qa-wh-film', brand: 'Rolan PRO', model: 'House 35', sku: 'RP-HOUSE-35', category: 'solar', rollWidthsIn: [60, 72]};
  film.brand = film.brand || 'Rolan PRO';
  film.sku = film.sku || 'RP-HOUSE-35';
  film.rollWidthsIn = film.rollWidthsIn?.length ? film.rollWidthsIn : [60, 72];
  const film2 = catalog[1] || {id: 'qa-wh-film-2', brand: 'Madico', model: 'Sunscape', sku: 'MD-5', category: 'solar'};
  await prisma.legacyWorkspace.update({
    where: {workspace_id: 'primary'},
    data: {
      payload: {
        ...source,
        settings: {...source.settings, catalog: catalog.length ? catalog : [film, film2]},
        inventory: [
          {id: 'qa-roll-1', catalogId: film.id, rollCode: 'RP-ROLL-QA1', widthMm: 1524, originalLengthM: 30, remainingLengthM: 18, costTotal: 720, location: 'Полка A'},
          {id: 'qa-roll-2', catalogId: film2.id, rollCode: 'MD-ROLL-QA2', widthMm: 1524, originalLengthM: 30, remainingLengthM: 2, costTotal: 540, location: 'Полка B'},
        ],
        supplies: [
          {id: 'qa-sup-1', name: 'Ракель QA', unit: 'pcs', qty: 1, minQty: 4, costPerUnit: 8, location: 'Ящик 1'},
          {id: 'qa-sup-2', name: 'Нож QA', unit: 'pcs', qty: 0, minQty: 2, costPerUnit: 3, location: 'Ящик 2'},
        ],
        tools: [{id: 'qa-tool-1', name: 'Термофен QA', invNumber: 'QA-7', condition: 'good', holderId: null}],
        purchaseRequests: [
          {id: 'qa-pur-1', number: 'PUR-QA-0001', kind: 'film', itemId: film2.id, itemNameSnapshot: film2.model || 'Плёнка QA', qty: 30, unit: 'м', vendorId: null, responsibleId: null, status: 'requested', createdAt: '2026-12-20T18:00:00.000Z'},
        ],
        inventoryMovements: [
          {id: 'qa-mov-1', at: '2026-12-21T18:00:00.000Z', catalogId: film.id, itemId: 'qa-roll-1', itemName: film.model || 'Плёнка QA', direction: 'receipt', qty: 18, unit: 'м'},
        ],
      } as Prisma.InputJsonValue,
      revision: {increment: 1},
    },
  });

  const owner = await prisma.user.findUniqueOrThrow({where: {email: 'owner@rolanpro.local'}});
  const password = 'QA Warehouse table only local';
  await prisma.user.update({where: {user_id: owner.user_id}, data: {password_hash: hashPassword(password), must_change_password: false, legacy_user_ids: ['u_o1']}});

  const {chromium} = createRequire(process.cwd() + '/package.json')(process.env.E2E_PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({headless: true, ...(process.env.E2E_CHROME_PATH ? {executablePath: process.env.E2E_CHROME_PATH} : {})});
  await mkdir(OUT, {recursive: true});
  try {
    for (const theme of ['light', 'emerald'] as const) {
      for (const width of [1280, 390]) {
        const phone = width < 500;
        const label = `${phone ? 'phone' : 'desktop'}-${theme === 'light' ? 'light' : 'dark'}`;
        const context = await browser.newContext({viewport: {width, height: phone ? 844 : 900}, timezoneId: 'America/Los_Angeles', ...(phone ? {isMobile: true, hasTouch: true} : {})});
        await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
        const login = await context.request.post(BASE + '/api/v1/auth/login', {data: {email: owner.email, password}});
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({...cookie, secure: false})));
        const page = await context.newPage();
        await page.goto(BASE + '/crm/inventory', {waitUntil: 'networkidle'});
        await page.getByRole('navigation', {name: 'Где вы на складе'}).waitFor({timeout: 20000});
        await page.getByRole('link', {name: 'Приход', exact: true}).waitFor();
        await page.getByRole('link', {name: 'Списание', exact: true}).waitFor();
        await page.getByRole('link', {name: 'Заявка', exact: true}).waitFor();
        await page.getByRole('tab', {name: /Обзор/}).waitFor();
        assert.equal(await page.getByRole('tab', {name: /Обзор/}).getAttribute('aria-selected'), 'true');
        if (!phone) {
          const table = page.locator('table.wh-stock').first();
          await table.waitFor();
          await table.getByText('Статус', {exact: true}).waitFor();
          await table.getByText('Свободно', {exact: true}).waitFor();
          await table.getByText('Стоимость', {exact: true}).waitFor();
          const status = table.locator('.wh-status').first();
          await status.waitFor();
          const box = await status.boundingBox();
          assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1, `status is off the ${width}px screen: ${JSON.stringify(box)}`);
          assert.match(await status.innerText(), /В наличии|Мало|Нет/);
        } else await page.locator('.wh-stack .wh-row').first().waitFor();
        await shot(page, `overview-${label}`);

        await page.getByRole('button', {name: /Заканчивается/}).click();
        await page.getByRole('navigation', {name: 'Где вы на складе'}).getByText('заканчивается').waitFor();
        await shot(page, `low-${label}`);

        await page.getByRole('tab', {name: /Плёнка/}).click();
        await page.getByRole('navigation', {name: 'Где вы на складе'}).getByText('Плёнка').waitFor();
        await shot(page, `film-${label}`);

        await page.getByRole('tab', {name: /Закупки/}).click();
        await page.getByText('PUR-QA-0001').locator('visible=true').first().waitFor();
        await shot(page, `purchases-${label}`);

        await page.getByRole('tab', {name: /Движения/}).click();
        await page.locator('[data-rp-period], [data-period-label]').first().waitFor({timeout: 10000}).catch(() => {});
        await shot(page, `movements-${label}`);

        await page.goto(BASE + '/crm/inventory', {waitUntil: 'networkidle'});
        await page.getByRole('link', {name: 'Приход', exact: true}).click();
        await page.waitForURL(/\/crm\/section\/inventory\?wh=receipt/);
        const frame = page.frameLocator('iframe[src*="/legacy-crm"]').first();
        await frame.getByText('Принять рулон').first().waitFor({timeout: 25000});
        await shot(page, `receipt-${label}`);
        await context.close();
      }
    }
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
