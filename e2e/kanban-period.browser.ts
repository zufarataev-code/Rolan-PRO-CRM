import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { Prisma, PrismaClient } from "@prisma/client";
import sharp from "sharp";
import { assertServerUsesTestDatabase } from "./guard";

const OUT = "test-results/kanban-period";
/** The picture as a file and, on request, in the log. */
async function save(page: any, name: string) {
  await mkdir(OUT, { recursive: true });
  const text = (await sharp(await page.screenshot({ path: `${OUT}/${name}.png`, type: "png" })).jpeg({ quality: 80 }).toBuffer()).toString("base64");
  if (process.env.E2E_PRINT_SCREENSHOTS !== "1") return;
  console.log(`@@SHOT ${name} ${text.length}`);
  for (let index = 0; index * 8000 < text.length; index += 1) console.log(`@@B64 ${name} ${index} ${text.slice(index * 8000, (index + 1) * 8000)}`);
}

const zone = "America/Los_Angeles";
const today = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const shift = (days: number) => new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10);
const row = (n: number, status: string, dates: Record<string, string>) => ({
  id: "qa-kanban-" + n, number: "KB-TEST-" + n, clientId: "qa-kanban-client", status,
  createdAt: shift(-70), measurements: { rooms: [] }, extraServices: [{ id: "qa-service-" + n, name: "Fixture service", price: n * 100 }],
  ...dates,
});

async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
  let browser: any;
  try {
    await assertServerUsesTestDatabase(base, prisma);
    const ws = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
    const source = ws.payload as Record<string, unknown>;
    await prisma.legacyWorkspace.update({
      where: { workspace_id: "primary" },
      data: { payload: {
        ...source,
        clients: [{ id: "qa-kanban-client", name: "Kanban test" }],
        orders: [
          ...Array.from({ length: 32 }, (_, i) => row(i + 10, "completed", { createdAt: shift(-70) })),
          row(1, "new", { createdAt: today }),
          row(2, "installation_scheduled", { measurementAt: today, installationAt: today }),
          row(3, "proposal_sent", { createdAt: shift(-1) }),
        ],
      } as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@rolanpro.local" } });
    const { hashPassword } = await import("../src/lib/auth/password");
    const password = "QA Kanban only local 2026";
    await prisma.user.update({ where: { user_id: owner.user_id }, data: { password_hash: hashPassword(password), must_change_password: false, legacy_user_ids: ["u_o1"] } });

    const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
    browser = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME_PATH ? { executablePath: process.env.E2E_CHROME_PATH } : {}) });
    for (const width of [1280, 390]) {
      // Device time zone deliberately differs from the board's LA reporting zone.
      const context = await browser.newContext({ viewport: { width, height: 850 }, timezoneId: "Asia/Tokyo", isMobile: width < 500, hasTouch: width < 500 });
      // The dark look on the computer and the light one on the phone.
      await context.addInitScript(`localStorage.setItem("rolanpro.crm.theme.v1", "${width < 500 ? "light" : "emerald"}");`);
      const login = await context.request.post(base + "/api/v1/auth/login", { data: { email: owner.email, password } });
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({ ...cookie, secure: false })));
      const api = async (query: string) => {
        const res = await context.request.get(base + "/api/v1/crm-ui/projects?" + query);
        assert.equal(res.status(), 200, await res.text());
        return (await res.json()).data;
      };
      const full = await api("view=kanban&kanbanUnit=all");
      assert.equal(full.columns.length, 7);
      assert.equal(full.columns.find((x: any) => x.id === "done").count, 32);
      const day = await api("view=kanban&kanbanUnit=day&stages=proposal&tags=unknown&bez=1&tz=Asia%2FTokyo");
      const localDay = await api("view=kanban&kanbanUnit=day&tz=America%2FLos_Angeles");
      assert.deepEqual(day.columns, localDay.columns);
      assert.deepEqual(day.columns.flatMap((x: any) => x.cards.map((y: any) => y.id)), ["qa-kanban-1", "qa-kanban-2"]);
      assert.equal(day.columns.find((x: any) => x.id === "install").count, 1);
      assert.equal(day.columns.find((x: any) => x.id === "install").sum, 200);
      for (const column of day.columns) assert.equal(column.sum, column.cards.reduce((sum: number, card: any) => sum + card.sum, 0));

      const page = await context.newPage();
      await page.goto(base + "/crm/projects?unit=day&offset=-1&stages=proposal");
      const boardBar = page.getByRole("group", { name: /Создание, замер или монтаж/ });
      const count = async (n: number) => boardBar.locator("[data-period-count]", { hasText: new RegExp("^" + n + "$") }).waitFor({ timeout: 20000 });
      await count(35);
      assert.equal(await boardBar.getByRole("button", { name: "Год", exact: true }).count(), 1);
      assert.equal(await boardBar.getByRole("button", { name: "Назад" }).isDisabled(), true);
      const box = await boardBar.boundingBox();
      assert.ok(box && box.x >= 0 && box.x + box.width <= width + 1);
      await boardBar.getByRole("button", { name: "День", exact: true }).click();
      await count(2);
      const listQuery = new URL(page.url()).search;
      await boardBar.getByRole("button", { name: "Назад" }).click();
      await count(1);
      await boardBar.getByRole("button", { name: "Вперёд" }).click();
      await count(2);
      assert.equal(new URL(page.url()).search, listQuery);
      await page.getByRole("tab", { name: "Список", exact: true }).click();
      await page.getByRole("button", { name: /^КП/ }).waitFor({ timeout: 20000 });
      assert.equal(await boardBar.count(), 0);
      await page.getByRole("tab", { name: "Доска", exact: true }).click();
      await count(2);
      await boardBar.getByRole("button", { name: "Неделя", exact: true }).click();
      await boardBar.getByRole("button", { name: "Назад" }).click();
      await count((await api("view=kanban&kanbanUnit=week&kanbanOffset=-1")).filter.periodCounts.week);
      await boardBar.getByRole("button", { name: "Месяц", exact: true }).click();
      await count((await api("view=kanban&kanbanUnit=month")).filter.periodCounts.month);
      await boardBar.getByRole("button", { name: "Год", exact: true }).click();
      await count((await api("view=kanban&kanbanUnit=year")).filter.periodCounts.year);
      await save(page, `kanban-year-${width}`);
      await boardBar.getByRole("button", { name: "Назад" }).click();
      await count((await api("view=kanban&kanbanUnit=year&kanbanOffset=-1")).filter.periodCounts.year);
      await boardBar.getByRole("button", { name: "Всё", exact: true }).click();
      await count(35);
      assert.equal(await boardBar.getByRole("button", { name: "Вперёд" }).isDisabled(), true);
      await page.reload();
      await count(35);
      await context.close();
      console.log(`PASS ${width}px: API totals, date steps, all reset, saved view and list isolation`);
    }
  } finally {
    await browser?.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
