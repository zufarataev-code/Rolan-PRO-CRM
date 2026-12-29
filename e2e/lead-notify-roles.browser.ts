/**
 * Measurer bell has no lead events; owner Settings shows the new-lead checkbox.
 * Light theme, invented data, disposable local database.
 */
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { ROLE_CODES } from "../src/lib/auth/constants";
import { assertServerUsesTestDatabase } from "./guard";

const OUT = "test-results/lead-notify-roles";
const ARTIFACTS = "/opt/cursor/artifacts";
const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  const cards = ((original.payload as { users?: Array<{ id: string; role: string }> }).users || []);
  const ownerUser = await prisma.user.findFirstOrThrow({ where: { is_active: true, user_accesses: { some: { role: { code: ROLE_CODES.OWNER } } } } });
  const measurerUser = await prisma.user.findFirstOrThrow({ where: { is_active: true, email: "consultant@rolanpro.local" } });
  const managerUser = await prisma.user.findFirstOrThrow({ where: { is_active: true, email: "manager@rolanpro.local" } });
  const ownerCard = cards.find((card) => card.role === "owner");
  const measurerCard = cards.find((card) => card.role === "measurer");
  const managerCard = cards.find((card) => card.role === "manager");
  assert.ok(ownerCard && measurerCard && managerCard);
  const password = randomUUID();
  const previous = {
    owner: { hash: ownerUser.password_hash, must: ownerUser.must_change_password, ids: ownerUser.legacy_user_ids },
    measurer: { hash: measurerUser.password_hash, must: measurerUser.must_change_password, ids: measurerUser.legacy_user_ids },
    manager: { hash: managerUser.password_hash, must: managerUser.must_change_password, ids: managerUser.legacy_user_ids },
  };
  await prisma.user.update({ where: { user_id: ownerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [ownerCard.id] } });
  await prisma.user.update({ where: { user_id: measurerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [measurerCard.id], notify_new_leads: false, active_cabinet: "measurer" } });
  await prisma.user.update({ where: { user_id: managerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [managerCard.id] } });

  const payload = structuredClone(original.payload) as Record<string, unknown>;
  payload.notifications = [
    ...(Array.isArray(payload.notifications) ? payload.notifications : []),
    { id: "n_lead_measurer", userId: measurerCard.id, title: "Новый лид", body: "Тестовый лид · сайт", readAt: null, createdAt: new Date().toISOString() },
    { id: "n_visit_measurer", userId: measurerCard.id, title: "Вам назначен замер", body: "QA-visit · завтра", readAt: null, createdAt: new Date().toISOString() },
    { id: "n_lead_manager", userId: managerCard.id, title: "Новый лид", body: "Тестовый лид · сайт", readAt: null, createdAt: new Date().toISOString() },
  ];
  await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: payload as object, revision: { increment: 1 } } });

  await mkdir(OUT, { recursive: true });
  await mkdir(ARTIFACTS, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  try {
    const measurerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "America/Los_Angeles" });
    await measurerCtx.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); } catch {}`);
    const loginMeasurer = await measurerCtx.request.post(BASE + "/api/v1/auth/login", { data: { email: "consultant@rolanpro.local", password } });
    assert.equal(loginMeasurer.status(), 200);
    await measurerCtx.addCookies((await measurerCtx.cookies()).map((cookie: { name: string; value: string }) => ({ ...cookie, secure: false })));
    const measurerPage = await measurerCtx.newPage();
    await measurerPage.goto(BASE + "/legacy-crm", { waitUntil: "networkidle", timeout: 60_000 });
    await measurerPage.waitForTimeout(1500);
    const bell = measurerPage.locator('button[aria-label^="Уведомления"]');
    await bell.click();
    await measurerPage.waitForTimeout(800);
    const measurerText = await measurerPage.locator("body").innerText();
    assert.match(measurerText, /Вам назначен замер/);
    assert.doesNotMatch(measurerText, /Новый лид/);
    assert.match(await bell.getAttribute("aria-label") || "", /1 новых|Уведомления/);
    await measurerPage.screenshot({ path: `${OUT}/measurer-bell-light.png`, fullPage: true });
    await measurerPage.screenshot({ path: `${ARTIFACTS}/measurer_bell_light.png`, fullPage: true });

    const ownerCtx = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: "America/Los_Angeles" });
    await ownerCtx.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); } catch {}`);
    const loginOwner = await ownerCtx.request.post(BASE + "/api/v1/auth/login", { data: { email: "owner@rolanpro.local", password } });
    assert.equal(loginOwner.status(), 200);
    await ownerCtx.addCookies((await ownerCtx.cookies()).map((cookie: { name: string; value: string }) => ({ ...cookie, secure: false })));
    const ownerPage = await ownerCtx.newPage();
    await ownerPage.goto(BASE + "/crm/section/settings", { waitUntil: "networkidle", timeout: 60_000 });
    await ownerPage.waitForTimeout(1500);
    const settingsFrame = ownerPage.frameLocator("iframe").first();
    const hub = (await settingsFrame.getByText("Уведомления сотрудникам").count())
      ? settingsFrame.getByText("Уведомления сотрудникам")
      : ownerPage.getByText("Уведомления сотрудникам");
    await hub.click();
    await ownerPage.waitForTimeout(1500);
    const settingsText = `${await ownerPage.locator("body").innerText()}\n${await settingsFrame.locator("body").innerText().catch(() => "")}`;
    assert.match(settingsText, /Получать уведомления о новых лидах/);
    await ownerPage.screenshot({ path: `${OUT}/settings-lead-checkbox-light.png`, fullPage: true });
    await ownerPage.screenshot({ path: `${ARTIFACTS}/settings_lead_checkbox_light.png`, fullPage: true });
  } finally {
    await browser.close();
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: original.payload as object, revision: { increment: 1 } } });
    await prisma.user.update({ where: { user_id: ownerUser.user_id }, data: { password_hash: previous.owner.hash, must_change_password: previous.owner.must, legacy_user_ids: previous.owner.ids } });
    await prisma.user.update({ where: { user_id: measurerUser.user_id }, data: { password_hash: previous.measurer.hash, must_change_password: previous.measurer.must, legacy_user_ids: previous.measurer.ids } });
    await prisma.user.update({ where: { user_id: managerUser.user_id }, data: { password_hash: previous.manager.hash, must_change_password: previous.manager.must, legacy_user_ids: previous.manager.ids } });
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
