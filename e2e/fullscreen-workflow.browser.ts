import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { Prisma, PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertServerUsesTestDatabase } from "./guard";

const projectId = "qa-fullscreen-project";
const windowId = "qa-fullscreen-window";
async function main() {
  const prisma = new PrismaClient();
  const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
  await assertServerUsesTestDatabase(base, prisma);
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: "owner@rolanpro.local" } });
  let browser: any;
  try {
    const payload = structuredClone(original.payload) as Record<string, any>;
    const catalogId = "qa-fullscreen-film";
    const offeringId = "qa-fullscreen-service";
    payload.settings.catalog = [...(payload.settings.catalog || []), { id: catalogId, category: "solar", brand: "QA", model: "Solar 20" }];
    payload.settings.serviceOfferings = [...(payload.settings.serviceOfferings || []), { id: offeringId, name: "QA Solar", direction: "solar", pricePerSqft: 14, installerRatePerSqft: 3, filmIds: [catalogId], active: true }];
    payload.clients = [{ id: "qa-fullscreen-client", name: "QA Layout", email: "qa-layout@example.com", address: "Test Address" }];
    payload.orders = [{
      id: projectId, number: "QA-FULLSCREEN", status: "measurement_scheduled", clientId: "qa-fullscreen-client",
      createdAt: new Date().toISOString(), serviceType: "solar_film", serviceTypes: ["solar_film"],
      offeringId, offeringIds: [offeringId], managerId: "u_o1", timeline: [], extraServices: [], extraExpenses: [], installerIds: [],
      measurements: { rooms: [{ id: "qa-room", name: "Living room", windows: [{
        id: windowId, name: "QA Window", measureScope: "solar_film", offeringId, catalogId, width: 1000, height: 1500, qty: 1,
      }] }] },
    }];
    const password = "QA-only-fullscreen-local";
    await prisma.user.update({ where: { user_id: owner.user_id }, data: { password_hash: hashPassword(password), must_change_password: false, legacy_user_ids: ["u_o1"] } });
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } } });
    const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
    browser = await chromium.launch({ headless: true, ...(process.env.E2E_CHROME_PATH ? { executablePath: process.env.E2E_CHROME_PATH } : {}) });
    for (const viewport of [{ width: 1920, height: 936 }, { width: 1280, height: 800 }, { width: 390, height: 844 }]) {
      const desktop = viewport.width >= 1024;
      const context = await browser.newContext({ viewport, timezoneId: "America/Los_Angeles", ...(desktop ? {} : { isMobile: true, hasTouch: true }) });
      const login = await context.request.post(base + "/api/v1/auth/login", { data: { email: owner.email, password } });
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({ ...cookie, secure: false })));
      const page = await context.newPage();
      await page.goto(`${base}/crm/projects/${projectId}/services`, { waitUntil: "domcontentloaded" });
      const wrapper = page.locator(".rp-crm-working-section.is-shown");
      const side = page.locator(".rp-side-brand");
      const frame = await (await wrapper.locator("iframe").elementHandle()).contentFrame();
      await frame.waitForFunction((id: string) => typeof (window as any).openManagerMeasureModal === "function" && !!(window as any).getOrder(id), projectId, { timeout: 45000 });
      if (desktop) await side.waitFor({ state: "visible" });
      const originalRect = await wrapper.boundingBox();
      await frame.evaluate((id: string) => (window as any).openManagerMeasureModal(id), projectId);
      const modal = frame.getByRole("dialog", { name: "Размеры от клиента" });
      await modal.waitFor({ state: "visible", timeout: 15000 });
      await page.locator(".rp-crm-working-section.is-shown.is-workspace-full").waitFor({ state: "visible" });
      const expanded = await wrapper.boundingBox();
      if (desktop) {
        await side.waitFor({ state: "hidden" });
        assert.ok(expanded && expanded.x <= 1 && expanded.y <= 1 && expanded.width >= viewport.width - 1 && expanded.height >= viewport.height - 1, JSON.stringify(expanded));
        const report = await modal.evaluate((node: HTMLElement) => {
          const body = node.querySelector<HTMLElement>(".manager-measure-body")!;
          const header = node.querySelector<HTMLElement>(".manager-measure-header")!;
          const footer = node.querySelector<HTMLElement>(".manager-measure-footer")!;
          const rect = node.getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, body: body.clientHeight, header: header.clientHeight, footer: footer.getBoundingClientRect().bottom, horizontal: body.scrollWidth - body.clientWidth };
        });
        assert.ok(report.width >= viewport.width - 1 && report.height >= viewport.height - 1 && report.x <= 1 && report.y <= 1, JSON.stringify(report));
        assert.ok(report.body > viewport.height * .55, JSON.stringify(report));
        assert.ok(report.header <= 250 && report.footer <= viewport.height + 1 && report.horizontal <= 1, JSON.stringify(report));
        console.log(`${viewport.width} desktop layout: ${JSON.stringify(report)}`);
      } else {
        assert.deepEqual(expanded, originalRect, "phone wrapper retains its existing layout");
      }
      // Every field remains editable/reachable via the actual work area's own scroll container.
      for (const label of ["Количество панелей", "Ширина", "Высота", "Площадь"]) {
        const field = modal.getByLabel(label, { exact: true }).first();
        await field.scrollIntoViewIfNeeded();
        assert.equal(await field.isVisible(), true, label);
      }
      // A compact child workflow must not expand full screen.
      await modal.locator("[data-add-scope]").click();
      const small = frame.locator(".modal-content.workspace-modal").first();
      await small.waitFor({ state: "visible" });
      await page.locator(".rp-crm-working-section.is-workspace-full").waitFor({ state: "hidden" });
      if (desktop) {
        await side.waitFor({ state: "visible" });
        const rect = await small.boundingBox();
        assert.ok(rect && rect.width < viewport.width / 1.4, JSON.stringify(rect));
      }
      await small.getByRole("button", { name: "Назад" }).click();
      await modal.waitFor({ state: "visible" });
      if (desktop) await side.waitFor({ state: "hidden" });
      await modal.getByRole("button", { name: "Закрыть", exact: true }).click();
      await modal.waitFor({ state: "hidden" });
      if (desktop) await side.waitFor({ state: "visible" });
      assert.deepEqual(await wrapper.boundingBox(), originalRect, "original work window geometry restored");
      await context.close();
      console.log(`PASS ${viewport.width}px: sizes fields, full workspace, compact child and restore`);
    }
  } finally {
    await browser?.close();
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: original.payload as Prisma.InputJsonValue, revision: original.revision } });
    await prisma.user.update({ where: { user_id: owner.user_id }, data: { password_hash: owner.password_hash, must_change_password: owner.must_change_password, legacy_user_ids: owner.legacy_user_ids } });
    await prisma.$disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
