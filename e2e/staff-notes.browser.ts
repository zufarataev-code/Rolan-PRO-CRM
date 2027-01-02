import assert from "node:assert/strict";
import { mkdir, copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertServerUsesTestDatabase } from "./guard";

// Notes on a lead card stay visible after the lead becomes a project.
// Phone 390 and desktop 1280, light theme, made-up client only.
const OUT = "test-results/staff-notes";
const ART = process.env.E2E_ARTIFACTS_DIR || "/opt/cursor/artifacts";
const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
  const owner = await prisma.user.findFirstOrThrow({ where: { email: "owner@rolanpro.local" } });
  const password = randomUUID();
  await prisma.user.update({ where: { user_id: owner.user_id }, data: { must_change_password: false, password_hash: hashPassword(password) } });
  await mkdir(OUT, { recursive: true });
  await mkdir(ART, { recursive: true });
  const browser = await chromium.launch({ headless: true });
  const failures: string[] = [];
  try {
    for (const width of [390, 1280, 1920]) {
      const phone = width < 500;
      const context = await browser.newContext({
        viewport: { width, height: phone ? 844 : 800 },
        timezoneId: "America/Los_Angeles",
        ...(phone ? { isMobile: true, hasTouch: true } : {}),
      });
      await context.addInitScript(`localStorage.setItem('rolanpro.crm.theme.v1', 'light');`);
      const login = await context.request.post(BASE + "/api/v1/auth/login", { data: { email: owner.email, password } });
      assert.equal(login.status(), 200);
      await context.addCookies((await context.cookies()).map((cookie: { name: string; value: string }) => ({ ...cookie, secure: false })));
      const name = `QA Note ${width}`;
      const created = await context.request.post(BASE + "/api/v1/leads", {
        data: { name, phone: `+1555010${width}`, email: `qa-note-${width}@example.com`, source: "manual", notes: "Test request for solar film" },
      });
      assert.equal(created.status(), 200, await created.text());
      const leadId = ((await created.json()) as { data: { lead_id: string } }).data.lead_id;
      const page = await context.newPage();
      await page.goto(BASE + "/crm/leads#show=" + leadId, { waitUntil: "networkidle" });
      const card = page.locator(`[data-lead-notes="${leadId}"]`);
      await card.waitFor({ timeout: 30000 });
      if (phone) {
        await page.screenshot({ path: `${OUT}/lead-phone-before.png`, fullPage: false });
      }
      await card.getByLabel("Новая заметка").fill("Код ворот 4455, звонить после 15:00");
      if (phone) await page.screenshot({ path: `${OUT}/lead-phone-add.png`, fullPage: false });
      await card.getByRole("button", { name: "Сохранить" }).click();
      await card.getByText("Код ворот 4455").waitFor({ timeout: 15000 });
      await card.getByText("Закрепить").click();
      await card.getByText("Закреплена").waitFor({ timeout: 10000 });
      if (phone) {
        await page.screenshot({ path: `${OUT}/lead-card-phone.png`, fullPage: false });
        await copyFile(`${OUT}/lead-card-phone.png`, `${ART}/lead_card_phone_notes.png`);
        await copyFile(`${OUT}/lead-phone-add.png`, `${ART}/lead_add_note.png`);
      }
      const chip = page.locator(`[data-lead-notes="${leadId}"]`).locator("xpath=ancestor::*[contains(@class,'scroll-mt-20')]").getByText(/Заметки · /);
      if (!(await chip.count())) failures.push(`${width}: lead card has no notes chip`);

      await page.getByRole("button", { name: "Создать проект" }).first().click();
      await page.waitForURL(/\/crm\/(section\/leads|projects\/)/, { timeout: 60000 }).catch(() => undefined);
      const projectFrame = page.frameLocator("iframe").first();
      // The office project opens documents by default; the existing notes and history use separate tabs.
      const notesTab = projectFrame.getByRole("tab", {name:/Заметки/});
      await notesTab.first().waitFor({ timeout: 60000 });
      await notesTab.first().click();
      const projectNotes = projectFrame.locator("[data-project-notes]");
      await projectNotes.first().waitFor({ timeout: 60000 });
      await projectNotes.first().getByText("Код ворот 4455").waitFor({ timeout: 20000 });
      await projectNotes.first().getByText("из лида").waitFor({ timeout: 10000 });
      // A new unscheduled project must never show the extra-pay panel. The notes and progress are
      // visible separate blocks in the same iframe, even at the two-column desktop breakpoint.
      const progress = projectFrame.locator(".order-clean-progress--buttons");
      const stageBox = await progress.first().boundingBox();
      const notesBox = await projectNotes.first().boundingBox();
      assert.ok(stageBox && notesBox && notesBox.y >= stageBox.y + stageBox.height - 1, `${width}: notes must not overlap stage buttons`);
      const historyTab = projectFrame.getByRole("tab", {name:/История/});
      await historyTab.first().click();
      const history = projectFrame.locator("[data-project-history]");
      await history.first().waitFor({ timeout: 15000 });
      assert.equal(await projectFrame.locator("[data-installer-adjustments]").count(), 0);
      await notesTab.first().click();
      await projectNotes.first().waitFor({timeout:15000});

      if (!phone) {
        await page.screenshot({ path: `${OUT}/project-desktop-${width}.png`, fullPage: false });
        await copyFile(`${OUT}/project-desktop-${width}.png`, `${ART}/project_card_desktop_notes_${width}.png`);
      }
      await page.goto(BASE + "/crm/projects?view=kanban", { waitUntil: "networkidle" });
      const kanbanChip = page.locator("[data-notes-count]").locator("visible=true").first();
      await kanbanChip.waitFor({ timeout: 30000 });
      await kanbanChip.scrollIntoViewIfNeeded();
      if (!phone) {
        await page.screenshot({ path: `${OUT}/kanban-chip.png`, fullPage: false });
        await copyFile(`${OUT}/kanban-chip.png`, `${ART}/kanban_notes_chip.png`);
      } else {
        await page.screenshot({ path: `${OUT}/kanban-chip-phone.png`, fullPage: false });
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
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
