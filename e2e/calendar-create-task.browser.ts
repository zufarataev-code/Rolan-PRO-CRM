import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertServerUsesTestDatabase } from "./guard";

// The calendar creates a task into the same «Задачи» store: one linked to a
// project, one outside a project. Both stay visible for the owner and a manager.
const OUT = "test-results/calendar-create-task";
const ARTIFACTS = "/opt/cursor/artifacts";
const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const ADDRESS = "100 Test Street, Los Angeles, CA 90017";

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  const cards = ((original.payload as { users?: Array<{ id: string; role: string; active?: boolean }> }).users || []);
  const ownerUser = await prisma.user.findFirstOrThrow({ where: { email: "owner@rolanpro.local" } });
  const managerUser = await prisma.user.findFirstOrThrow({ where: { email: "manager@rolanpro.local" } });
  const live = cards.filter((card) => card.active !== false);
  const ownerCard = live.find((card) => card.role === "owner") || cards.find((card) => card.role === "owner");
  const managerCard = live.find((card) => card.id === "u_m1") || live.find((card) => card.role === "manager") || cards.find((card) => card.role === "manager");
  assert.ok(ownerCard && managerCard, "the test workspace needs an owner and a manager");

  const password = randomUUID();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const browser = await chromium.launch({ headless: true });
  await mkdir(OUT, { recursive: true });
  await mkdir(ARTIFACTS, { recursive: true });
  try {
    await prisma.user.update({ where: { user_id: ownerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [ownerCard.id] } });
    await prisma.user.update({ where: { user_id: managerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [managerCard.id] } });

    const payload = structuredClone(original.payload) as any;
    payload.clients = [
      { id: "cal-create-c1", name: "Анна Тестова", phone: "+13105550101", email: "anna@example.com", address: ADDRESS, createdAt: new Date().toISOString() },
    ];
    payload.orders = [{
      id: "cal-create-o1", number: "QA-TASK-1", clientId: "cal-create-c1", address: ADDRESS, title: "QA", status: "measurement_scheduled",
      createdAt: new Date().toISOString(), managerId: managerCard.id, measurerId: cards.find((card) => card.role === "measurer")?.id || "",
      measurementAt: `${today}T20:00:00.000Z`, serviceType: "solar_film", serviceTypes: ["solar_film"], installerIds: [],
      extraServices: [], extraExpenses: [], payments: [], timeline: [], paid: 0, measurements: { rooms: [] },
    }];
    payload.tasks = [];
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload, revision: { increment: 1 } } });

    const look = async (role: "owner" | "manager", email: string, width: number) => {
      const context = await browser.newContext({
        viewport: { width, height: width < 500 ? 844 : 900 },
        timezoneId: "America/Los_Angeles",
        reducedMotion: "reduce",
        ...(width < 500 ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}),
      });
      await context.route("https://photon.komoot.io/**", (route: { abort: () => Promise<void> }) => route.abort());
      await context.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); localStorage.setItem('rp-crm-calendar-map', '0'); } catch {}`);
      const login = await context.request.post(`${BASE}/api/v1/auth/login`, { data: { email, password } });
      assert.equal(login.status(), 200, `${role} login`);
      await context.addCookies((await context.cookies()).map((cookie: Record<string, unknown>) => ({ ...cookie, secure: false })));
      const page = await context.newPage();
      await page.goto(`${BASE}/crm/calendar`, { waitUntil: "domcontentloaded" });
      const create = page.getByRole("button", { name: "Создать задачу" });
      await create.waitFor({ timeout: 45_000 });
      const box = await create.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= (width < 500 ? 844 : 900), `${role} ${width}: the create button stays on the screen`);
      if (role === "owner" && width === 390) {
        await page.screenshot({ path: `${OUT}/calendar-button-390.png`, fullPage: true });
        await page.screenshot({ path: `${ARTIFACTS}/calendar_create_button_light_390.png`, fullPage: true });
      }

      const linkedTitle = `Задача проекта ${role} ${width}`;
      await create.click();
      await page.getByRole("heading", { name: "Создать задачу" }).waitFor({ timeout: 15_000 });
      await page.getByLabel("Найти проект").fill("QA-TASK-1");
      await page.getByRole("button", { name: /QA-TASK-1/ }).click();
      await page.getByLabel("Что сделать").fill(linkedTitle);
      await page.getByLabel("Дата", { exact: true }).fill(today);
      if (role === "owner" && width === 390) {
        await page.screenshot({ path: `${OUT}/form-390.png`, fullPage: true });
        await page.screenshot({ path: `${ARTIFACTS}/calendar_create_form_light_390.png`, fullPage: true });
      }
      const responsible = await page.getByLabel("Ответственный").inputValue();
      assert.ok(responsible, `${role} ${width}: the form names a responsible person`);
      await page.getByRole("button", { name: "Сохранить задачу" }).click();
      try {
        await page.getByRole("heading", { name: "Создать задачу" }).waitFor({ state: "hidden", timeout: 20_000 });
      } catch (error) {
        const alert = await page.locator("[role=alert]").allTextContents();
        throw new Error(`${role} ${width}: the task form stayed open (${alert.join(" ") || "no message"})`, { cause: error });
      }
      await page.getByRole("button", { name: "День", exact: true }).click();
      await page.locator(".crm-cal-event").filter({ hasText: linkedTitle, visible: true }).first().waitFor({ timeout: 20_000 });

      const plainTitle = `Задача вне проекта ${role} ${width}`;
      await create.click();
      await page.getByRole("heading", { name: "Создать задачу" }).waitFor({ timeout: 15_000 });
      await page.getByRole("button", { name: "Вне проекта", exact: true }).click();
      await page.getByLabel("Что сделать").fill(plainTitle);
      await page.getByLabel("Дата", { exact: true }).fill(today);
      if (role === "owner") {
        await page.getByLabel("Кому видна задача").selectOption("selected");
        await page.locator('[aria-label="Сотрудники, которым видна задача"] input[type=checkbox]').filter({visible:true}).first().waitFor();
        const name = (await page.getByLabel("Ответственный").locator(`option[value="${managerCard.id}"]`).textContent())?.trim();
        assert.ok(name);
        await page.getByRole("checkbox",{name, exact:true}).check();
      }
      await page.getByRole("button", { name: "Сохранить задачу" }).click();
      try {
        await page.getByRole("heading", { name: "Создать задачу" }).waitFor({ state: "hidden", timeout: 20_000 });
      } catch (error) {
        const alert = await page.locator("[role=alert]").allTextContents();
        throw new Error(`${role} ${width}: the task form stayed open (${alert.join(" ") || "no message"})`, { cause: error });
      }
      await page.locator(".crm-cal-event").filter({ hasText: plainTitle, visible: true }).first().waitFor({ timeout: 20_000 });
      if (role === "owner" && width === 390) {
        await page.screenshot({ path: `${OUT}/calendar-after-390.png`, fullPage: true });
        await page.screenshot({ path: `${ARTIFACTS}/calendar_create_after_light_390.png`, fullPage: true });
      }

      await page.goto(`${BASE}/crm/tasks`, { waitUntil: "domcontentloaded" });
      await page.getByText(linkedTitle).first().waitFor({ timeout: 20_000 });
      await page.getByText(plainTitle).first().waitFor({ timeout: 20_000 });
      const body = await page.locator("body").innerText();
      assert.match(body, new RegExp(linkedTitle), `${role} ${width}: the project task is in «Задачи»`);
      assert.match(body, new RegExp(plainTitle), `${role} ${width}: the task outside a project is in «Задачи»`);
      assert.match(body, /QA-TASK-1/, `${role} ${width}: the linked task names its project`);
      if (role === "manager") {
        const response = await context.request.get(`${BASE}/api/v1/crm-ui/calendar?from=${today}&to=${today}`);
        assert.equal(response.status(),200);
        const events = (await response.json()).data.events;
        assert.ok(events.some((e: any)=>e.title==="Задача вне проекта owner 390"), "selected manager sees the owner-assigned shared task");
        assert.ok(!events.some((e: any)=>e.title==="Задача проекта owner 390"), "owner-only task never reaches the manager calendar");
        const stored = await prisma.legacyWorkspace.findUniqueOrThrow({where:{workspace_id:"primary"}});
        const privateTask = (stored.payload as any).tasks.find((t:any)=>t.title==="Задача проекта owner 390");
        assert.ok(privateTask);
        const denied = await context.request.get(`${BASE}/api/v1/crm-ui/tasks?form=1&id=${privateTask.id}`);
        assert.equal(denied.status(),404, "direct form URL does not disclose hidden task");
        const blocked = await context.request.patch(`${BASE}/api/v1/crm-ui/tasks`,{data:{id:privateTask.id,title:"Forged",outsideProject:true,visibility:"team"}});
        assert.equal(blocked.status(),404);
      }
      await context.close();
    };

    await look("owner", "owner@rolanpro.local", 390);
    await look("owner", "owner@rolanpro.local", 1280);
    await look("manager", "manager@rolanpro.local", 390);
    await look("manager", "manager@rolanpro.local", 1280);
  } finally {
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: original.payload as object, revision: { increment: 1 } } });
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
