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
      await context.route("**/*", (route: any) => route.request().url().startsWith(base + "/") ? route.continue() : route.abort());
      const login = await context.request.post(base + "/api/v1/auth/login", { data: { email: owner.email, password } });
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: any) => ({ ...cookie, secure: false })));
      const page = await context.newPage();
      page.on("pageerror", (error: Error) => console.log("Page boot error", error.message));
      await page.goto(`${base}/crm/projects/${projectId}`, { waitUntil: "domcontentloaded" });
      const wrapper = page.locator(".rp-crm-working-section.is-shown");
      const side = page.locator(".rp-side-brand");
      const frame = await (await wrapper.locator("iframe").elementHandle()).contentFrame();
      await frame.waitForFunction((id: string) => typeof (window as any).openManagerMeasureModal === "function" && !!document.querySelector(".app-shell") && !!(window as any).getOrder(id), projectId, { timeout: 25000 }).catch(async (error: Error) => { console.log("fixture boot", await frame.evaluate((id: string) => ({href: location.href, fn: typeof (window as any).openManagerMeasureModal, get: typeof (window as any).getOrder, shell: !!document.querySelector(".app-shell"), text: document.body.innerText.slice(0, 220)}), projectId)); throw error; });
      await frame.waitForLoadState("load", {timeout: 45000});
      await page.waitForTimeout(700);
      if (desktop) await side.waitFor({ state: "visible" });
      const originalRect = await wrapper.boundingBox();
      await frame.evaluate((id: string) => (window as any).openManagerMeasureModal(id), projectId);
      const modal = frame.getByRole("dialog", { name: "Размеры от клиента" });
      await modal.waitFor({ state: "visible", timeout: 15000 });
      await page.locator(".rp-crm-working-section.is-shown.is-workspace-full").waitFor({ state: "visible", timeout: 8000 }).catch(async (error: Error) => { console.log("focus state", await wrapper.getAttribute("class"), await frame.evaluate(() => ({style: !!document.getElementById("rp-embedded-fullscreen-workflow"), embed: document.documentElement.dataset.rpEmbed, modal: document.querySelector(".manager-measure-modal")?.parentElement?.className, matching: !!document.querySelector(".modal-backdrop > :is(.manager-measure-modal, .measure-modal, .project-sizes-modal, .order-workspace-modal.order-workspace-modal-wide, .order-workspace-modal.rp-dirwin)"), rect: document.querySelector(".manager-measure-modal")?.getClientRects().length}))); throw error; });
      const expanded = await wrapper.boundingBox();
      if (desktop) {
        await side.waitFor({ state: "hidden", timeout: 5000 }).catch(async (error: Error) => { console.log("parent style", await page.evaluate(() => { const root = document.querySelector(".rp-crm"); const frame = document.querySelector(".rp-crm-working-section.is-shown"); const side = document.querySelector(".rp-side-brand"); return {root: root?.className, frame: frame?.className, direct: frame?.parentElement === root, matches: root?.matches(":has(> .rp-crm-working-section.is-shown.is-workspace-full)"), display: side && getComputedStyle(side).display, css: Array.from(document.styleSheets).flatMap(sheet => { try { return Array.from(sheet.cssRules).filter(r => r.cssText.includes("is-workspace-full")).map(r => r.cssText.slice(0, 800)); } catch { return []; } })}; })); throw error; });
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
        const types = modal.locator(".manager-add-type-grid").first();
        await types.scrollIntoViewIfNeeded();
        assert.equal(await types.evaluate((grid: HTMLElement) => {
          const rect = grid.getBoundingClientRect();
          return grid.scrollWidth <= grid.clientWidth + 1 && Array.from(grid.querySelectorAll("button")).every(button => button.getBoundingClientRect().right <= rect.right + 1);
        }), true, "window-type icon choices must wrap without hiding a card off-screen");
        console.log(`${viewport.width} desktop layout: ${JSON.stringify(report)}`);
      } else {
        assert.deepEqual(expanded, originalRect, "phone wrapper retains its existing layout");
      }
      // Every field remains editable/reachable via the actual work area's own scroll container.
      for (const label of ["Количество панелей", "Ширина", "Высота", "Площадь"]) {
        const field = modal.getByLabel(label, { exact: true }).first();
        await field.scrollIntoViewIfNeeded();
        assert.equal(await field.isVisible(), true, label);
        if (desktop) assert.equal(await field.evaluate((el: HTMLElement) => {
          const rect = el.getBoundingClientRect();
          const body = document.querySelector(".manager-measure-body")!.getBoundingClientRect();
          return rect.left >= body.left && rect.right <= body.right + 1 && rect.bottom <= body.bottom + 1 && rect.top >= body.top - 1;
        }), true, label + " fits in its own scroll area");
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
      const restored = await wrapper.boundingBox();
      assert.ok(restored && originalRect && Object.keys(restored).every(key => Math.abs(restored[key] - originalRect[key]) <= 3), "original work window geometry restored");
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
