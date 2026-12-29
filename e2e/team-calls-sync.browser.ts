import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";
import { assertServerUsesTestDatabase } from "./guard";

// Owner, 2026-12-28: «нужно все записи туда дублировать». «Звонки команды» shows the calls the CRM read
// from Zadarma's statistics, the «Обновить из Zadarma» button and one line on when they were last read.
// The CI server has no Zadarma keys, so the browser is told Zadarma is connected and the button's answer
// is played back; the calls themselves are real rows in the test database. Both themes, desktop and phone.
const OUT = "test-results/team-calls-sync";

async function shot(page: any, name: string) {
  const path = `${OUT}/${name}.jpg`;
  await page.screenshot({ path, type: "jpeg", quality: 70, fullPage: true });
  if (process.env.E2E_PRINT_SCREENSHOTS === "1") {
    const data = (await readFile(path)).toString("base64");
    console.log(`@@SHOT ${name} ${data.length}`);
    for (let index = 0; index * 8000 < data.length; index += 1) console.log(`@@B64 ${name} ${index} ${data.slice(index * 8000, (index + 1) * 8000)}`);
  }
}

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
  let browser: any;
  try {
    await assertServerUsesTestDatabase(base, prisma);
    const now = Date.now();
    const calls = [
      { pbx_call_id: "qa_sync_in_1", direction: "incoming", phone_number: "+13105550101", internal_number: "100", disposition: "answered", duration_seconds: 43, is_recorded: true, recording_id: "qa.1", minutesAgo: 30 },
      { pbx_call_id: "qa_sync_out_2", direction: "outgoing", phone_number: "+18185550102", internal_number: "101", disposition: "answered", duration_seconds: 185, is_recorded: true, recording_id: "qa.2", minutesAgo: 90 },
      { pbx_call_id: "qa_sync_in_3", direction: "incoming", phone_number: "+14245550103", internal_number: null, disposition: "no answer", duration_seconds: 0, is_recorded: false, recording_id: null, minutesAgo: 150 },
    ];
    for (const { minutesAgo, ...call } of calls) {
      const started_at = new Date(now - minutesAgo * 60_000);
      const ended_at = new Date(started_at.getTime() + call.duration_seconds * 1000);
      await prisma.zadarmaCall.upsert({
        where: { pbx_call_id: call.pbx_call_id },
        create: { ...call, started_at, ended_at, raw_payload: { source: "zadarma_statistics", legs: 1 } },
        update: { started_at, ended_at },
      });
    }
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@rolanpro.local" } });
    const { hashPassword } = await import("../src/lib/auth/password");
    const password = "QA team calls only local 2026";
    await prisma.user.update({ where: { user_id: owner.user_id }, data: { password_hash: hashPassword(password), must_change_password: false } });

    const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
    browser = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME_PATH ? { executablePath: process.env.E2E_CHROME_PATH } : {}) });
    await mkdir(OUT, { recursive: true });
    const lastRead = new Date(now - 4 * 60_000).toISOString();
    for (const theme of ["light", "emerald"]) {
      for (const width of [1280, 390]) {
        const phone = width < 500;
        const context = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: "America/Los_Angeles", ...(phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) });
        await context.addInitScript(`window.__name = window.__name || ((fn) => fn); localStorage.setItem('rolanpro.crm.theme.v1', '${theme}');`);
        const login = await context.request.post(base + "/api/v1/auth/login", { data: { email: owner.email, password } });
        assert.equal(login.status(), 200);
        await context.addCookies((await context.cookies()).map((cookie: any) => ({ ...cookie, secure: false })));
        if (theme === "light" && width === 1280) {
          // Without keys on the server the button's own route refuses instead of pretending.
          const refused = await context.request.post(base + "/api/v1/integrations/zadarma/sync");
          assert.equal(refused.status(), 409, await refused.text());
        }

        await context.route("**/api/v1/integrations/zadarma/team-calls**", async (route: any) => {
          const response = await route.fetch();
          const body = await response.json();
          body.data.zadarma = true;
          body.data.sync = { lastSuccessAt: lastRead, lastError: null, backfilledFrom: null, backfillDone: false };
          await route.fulfill({ response, json: body });
        });
        await context.route("**/api/v1/integrations/zadarma/sync", (route: any) => route.fulfill({ json: { data: { added: 2, updated: 0, skipped: 0 } } }));

        const page = await context.newPage();
        const errors: string[] = [];
        page.on("pageerror", (error: Error) => errors.push(error.message));
        await page.goto(base + "/crm/calls", { waitUntil: "networkidle" });
        assert.equal(await page.evaluate(() => document.documentElement.dataset.rpCrmTheme || "light"), theme, "the page shows another theme");
        const button = page.getByRole("button", { name: "Обновить из Zadarma" });
        await button.waitFor({ timeout: 20_000 });
        const line = page.locator("[data-zadarma-sync]");
        assert.match(await line.innerText(), /каждые 10 минут, последний раз .*старые звонки за 3 месяца подтягиваются по месяцу/);
        for (const phoneNumber of ["+13105550101", "+18185550102", "+14245550103"]) {
          await page.getByText(phoneNumber, { exact: false }).first().waitFor({ timeout: 20_000 });
        }
        const name = `${theme === "emerald" ? "dark" : theme}-${width}`;
        await shot(page, `${name}-calls`);
        await button.click();
        await page.getByText("Новых звонков из Zadarma: 2.").waitFor({ timeout: 20_000 });
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        assert.ok(wide <= 1, `${name}: the screen scrolls sideways by ${wide}px`);
        // The line keeps the muted text colour of the theme, not white on white or black on black.
        const colours = await line.evaluate((el: Element) => ({ fg: getComputedStyle(el).color, bg: getComputedStyle(document.body).backgroundColor }));
        assert.notEqual(colours.fg, colours.bg, `${name}: the line has the page's own background colour`);
        await shot(page, `${name}-after-pull`);
        assert.deepEqual(errors, [], `${name}: ${errors.join("; ")}`);
        await context.close();
        console.log(`PASS ${name}: calls from Zadarma's statistics, the button and the line`);
      }
    }
  } finally {
    await browser?.close();
    await prisma.zadarmaCall.deleteMany({ where: { pbx_call_id: { startsWith: "qa_sync_" } } }).catch(() => {});
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
