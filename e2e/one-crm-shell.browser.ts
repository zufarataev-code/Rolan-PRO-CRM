import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { ROLE_CODES } from "../src/lib/auth/constants";
import { crmNavFor } from "../src/features/crm-shell/nav";
import { assertServerUsesTestDatabase } from "./guard";

// Every menu item of the owner, the manager, the installer and the measurer opens inside the same /crm shell:
// one top bar, and the address stays on /crm.
const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const PASSWORD = "OneShell-Check-2026";

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
  const people = [
    { role: "owner" as const, email: "owner@rolanpro.local", code: ROLE_CODES.OWNER },
    { role: "manager" as const, email: "manager@rolanpro.local", code: ROLE_CODES.MANAGER },
    { role: "installer" as const, email: "installer@rolanpro.local", code: ROLE_CODES.INSTALLER },
    { role: "measurer" as const, email: "consultant@rolanpro.local", code: ROLE_CODES.CONSULTANT },
  ];
  for (const person of people) {
    const user = await prisma.user.findFirst({ where: { email: person.email } });
    assert.ok(user, `missing ${person.email}`);
    await prisma.user.update({ where: { user_id: user.user_id }, data: { is_active: true, must_change_password: false, password_hash: hashPassword(PASSWORD) } });
  }

  const browser = await chromium.launch({ headless: true });
  const failures: string[] = [];
  try {
    for (const person of people) {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId: "America/Los_Angeles" });
      const login = await context.request.post(BASE + "/api/v1/auth/login", { data: { email: person.email, password: PASSWORD } });
      assert.equal(login.status(), 200, `login ${person.email}`);
      await context.addCookies((await context.cookies()).map((cookie: { name: string; value: string }) => ({ ...cookie, secure: false })));
      const page = await context.newPage();
      await page.goto(BASE + "/crm", { waitUntil: "domcontentloaded", timeout: 45_000 });
      await page.locator("header.rp-crm-topbar").first().waitFor({ state: "visible", timeout: 45_000 });
      const homeBar = await page.locator("header.rp-crm-topbar").first().evaluate((node: { className: string }) => node.className);
      const hrefs = crmNavFor(person.role).flatMap((group) => group.items.map((item) => item.href));
      if (!hrefs.includes("/crm") && person.role !== "owner" && person.role !== "manager") hrefs.unshift("/crm");
      if (person.role === "installer" || person.role === "measurer") {
        for (const need of ["/crm", "/crm/calendar", "/crm/section/payroll"]) {
          if (!hrefs.includes(need)) failures.push(`${person.role} menu is missing ${need}`);
        }
      }
      for (const href of [...new Set(hrefs)]) {
        if (!href.startsWith("/crm")) {
          failures.push(`${person.role} menu leaves the shell: ${href}`);
          continue;
        }
        await page.goto(BASE + href, { waitUntil: "domcontentloaded", timeout: 45_000 });
        await page.locator("header.rp-crm-topbar").first().waitFor({ state: "visible", timeout: 45_000 }).catch(() => undefined);
        const path = new URL(page.url()).pathname;
        if (!path.startsWith("/crm")) failures.push(`${person.role} ${href} landed on ${path}`);
        const bars = await page.locator("header.rp-crm-topbar").count();
        if (bars !== 1) failures.push(`${person.role} ${href} shows ${bars} shell top bars`);
        const look = await page.locator("header.rp-crm-topbar").first().evaluate((node: { className: string }) => node.className).catch(() => "");
        if (look !== homeBar) failures.push(`${person.role} ${href} top bar differs from /crm`);
        const legacy = await page.locator("body > .app-shell .app-topbar").count();
        if (legacy) failures.push(`${person.role} ${href} shows the old working top bar`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
    await prisma.$disconnect();
  }
  if (failures.length) {
    console.error(failures.join("\n"));
    process.exit(1);
  }
  console.log("one shell: owner, manager, installer and measurer menus stay in /crm");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
