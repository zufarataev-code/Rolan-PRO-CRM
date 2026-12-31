import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/lib/auth/password";
import { assertServerUsesTestDatabase } from "./guard";

// The shared calendar shows dated tasks next to project visits. Without that,
// the owner and the managers open «Календарь» and see none of the day's tasks.
const OUT = "test-results/calendar-tasks";
const BASE = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
const ADDRESS = "100 Test Street, Los Angeles, CA 90017";

async function main() {
  const prisma = new PrismaClient();
  await assertServerUsesTestDatabase(BASE, prisma);
  const { chromium } = createRequire(process.cwd() + "/package.json")(process.env.E2E_PLAYWRIGHT_MODULE || "playwright");
  const original = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
  const cards = ((original.payload as { users?: Array<{ id: string; role: string }> }).users || []);
  const ownerUser = await prisma.user.findFirstOrThrow({ where: { email: "owner@rolanpro.local" } });
  const managerUser = await prisma.user.findFirstOrThrow({ where: { email: "manager@rolanpro.local" } });
  const ownerCard = cards.find((card) => card.role === "owner");
  const managerCard = cards.find((card) => card.id === "u_m1") || cards.find((card) => card.role === "manager");
  const otherManager = cards.find((card) => card.role === "manager" && card.id !== managerCard?.id);
  assert.ok(ownerCard && managerCard && otherManager, "the test workspace needs an owner and two managers");

  const password = randomUUID();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });
  const browser = await chromium.launch({ headless: true });
  await mkdir(OUT, { recursive: true });
  try {
    await prisma.user.update({ where: { user_id: ownerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [ownerCard.id] } });
    await prisma.user.update({ where: { user_id: managerUser.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [managerCard.id] } });

    const payload = structuredClone(original.payload) as any;
    payload.clients = [
      { id: "cal-c1", name: "Анна Тестова", phone: "+13105550101", email: "anna@example.com", address: ADDRESS, createdAt: new Date().toISOString() },
      { id: "cal-c2", name: "Чужой замер QA", phone: "+13105550102", email: "other-measure@example.com", address: ADDRESS, createdAt: new Date().toISOString() },
    ];
    payload.orders = [{
      id: "cal-visit", number: "QA-CAL-1", clientId: "cal-c1", address: ADDRESS, title: "QA", status: "measurement_scheduled",
      createdAt: new Date().toISOString(), managerId: managerCard.id, measurerId: cards.find((card) => card.role === "measurer")?.id || "",
      measurementAt: `${today}T20:00:00.000Z`, serviceType: "solar_film", serviceTypes: ["solar_film"], installerIds: [],
      extraServices: [], extraExpenses: [], payments: [], timeline: [], paid: 0, measurements: { rooms: [] },
    }, {
      id: "cal-install", number: "QA-CAL-2", clientId: "cal-c1", address: null, title: "QA", status: "installation_scheduled",
      createdAt: new Date().toISOString(), managerId: otherManager.id, installerIds: [cards.find((card) => card.role === "installer")?.id || ""],
      installationAt: `${today}T18:00:00.000Z`, serviceType: "solar_film", serviceTypes: ["solar_film"],
      extraServices: [], extraExpenses: [], payments: [], timeline: [], paid: 0, measurements: { rooms: [] },
    }, {
      id: "cal-other-measure", number: "QA-CAL-3", clientId: "cal-c2", address: ADDRESS, title: "QA", status: "measurement_scheduled",
      createdAt: new Date().toISOString(), managerId: otherManager.id, measurerId: cards.find((card) => card.role === "measurer")?.id || "",
      measurementAt: `${today}T21:00:00.000Z`, serviceType: "solar_film", serviceTypes: ["solar_film"], installerIds: [],
      extraServices: [], extraExpenses: [], payments: [], timeline: [], paid: 0, measurements: { rooms: [] },
    }];
    payload.tasks = [
      { id: "cal-own", title: "Задача менеджера QA", dueAt: `${today}T11:30`, teamIds: [managerCard.id], responsibleId: managerCard.id, clientId: "cal-c1", notes: "", status: "open", source: "calendar" },
      { id: "cal-shared", title: "Общая задача QA", dueAt: `${today}T14:00`, teamIds: [], responsibleId: "", clientId: null, notes: "", status: "open", source: "calendar" },
      { id: "cal-other", title: "Чужая задача QA", dueAt: `${today}T15:00`, teamIds: [otherManager.id], responsibleId: otherManager.id, clientId: null, notes: "", status: "open", source: "calendar" },
      { id: "cal-nodate", title: "Без даты QA", dueAt: "", teamIds: [], responsibleId: ownerCard.id, status: "open", source: "calendar" },
      { id: "cal-done", title: "Сделанная задача QA", dueAt: `${today}T09:00`, teamIds: [managerCard.id], responsibleId: managerCard.id, status: "done", doneAt: new Date().toISOString(), source: "calendar" },
      { id: "cal-own", title: "Задача менеджера QA", dueAt: `${today}T11:30`, teamIds: [managerCard.id], responsibleId: managerCard.id, clientId: "cal-c1", notes: "", status: "open", source: "calendar" },
      { id: "cal-missed", title: "Пропущенный звонок: QA", dueAt: `${today}T15:40:00.000Z`, teamIds: [], responsibleId: ownerCard.id, status: "open", zadarmaCallId: "qa-missed" },
      { id: "cal-auto", title: "Связаться с новым лидом QA", dueAt: `${today}T16:00`, teamIds: [], responsibleId: ownerCard.id, status: "open", source: "lead_auto_task" },
    ];
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload, revision: { increment: 1 } } });
    const stored = await prisma.legacyWorkspace.findUniqueOrThrow({ where: { workspace_id: "primary" } });
    const storedTasks = ((stored.payload as { tasks?: Array<{ id: string }> }).tasks || []).map((task) => task.id);
    assert.ok(storedTasks.includes("cal-missed") && storedTasks.includes("cal-auto"), "auto tasks stay in the workspace for «Задачи»");

    const consultantUser = await prisma.user.findFirstOrThrow({ where: { email: "consultant@rolanpro.local" } });
    const consultation = await prisma.consultation.create({
      data: {
        title: "Чужая консультация QA",
        assigned_consultant_id: consultantUser.user_id,
        assigned_manager_id: ownerUser.user_id,
        created_by: ownerUser.user_id,
        scheduled_start_at: new Date(`${today}T19:00:00.000-08:00`),
        scheduled_end_at: new Date(`${today}T20:00:00.000-08:00`),
        location_address: ADDRESS,
        status: "scheduled",
      },
    });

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
      await page.getByRole("button", { name: "День", exact: true }).click({ timeout: 45_000 });
      await page.getByText("Задача менеджера QA").first().waitFor({ timeout: 20_000 });
      await page.locator(".crm-cal-event").filter({ hasText: "Замер" }).first().waitFor({ timeout: 20_000 });
      const body = await page.locator("body").innerText();
      assert.match(body, /Задача менеджера QA/, `${role} ${width}: the manager's dated task is on the calendar`);
      assert.match(body, /Общая задача QA/, `${role} ${width}: the shared task is on the calendar`);
      assert.equal((body.match(/Задача менеджера QA/g) || []).length, 1, `${role} ${width}: the same task is not shown twice`);
      assert.doesNotMatch(body, /Без даты QA/, `${role} ${width}: a task without a date stays off the calendar`);
      assert.doesNotMatch(body, /Сделанная задача QA/, `${role} ${width}: a finished task stays off the calendar`);
      assert.doesNotMatch(body, /Пропущенный звонок/, `${role} ${width}: a missed-call task stays off the calendar`);
      assert.doesNotMatch(body, /Связаться с новым лидом QA/, `${role} ${width}: an automatic lead task stays off the calendar`);
      if (role === "owner") assert.match(body, /Чужая задача QA/, `owner ${width}: the owner sees every dated task`);
      else assert.doesNotMatch(body, /Чужая задача QA/, `manager ${width}: another manager's own task stays off`);
      assert.match(body, /Замер/, `${role} ${width}: the project visit stays on the calendar`);
      assert.match(body, /Монтаж/, `${role} ${width}: today's install stays on the calendar, including another manager's project`);
      assert.match(body, /Чужой замер QA/, `${role} ${width}: another employee's measurement is on the shared calendar`);
      const calendarApi = await context.request.get(`${BASE}/api/v1/crm-ui/calendar?from=${today}&to=${today}`);
      assert.equal(calendarApi.status(), 200, `${role} ${width}: calendar API`);
      const calendarBody = (await calendarApi.json()) as { data?: { events?: Array<{ consultationId?: string }> } };
      assert.ok(calendarBody.data?.events?.some((event) => event.consultationId === consultation.consultation_id), `${role} ${width}: another manager's lead consultation is on the shared calendar`);
      await page.screenshot({ path: `${OUT}/${role}-${width}.png`, fullPage: true });
      await context.close();
    };

    await look("owner", "owner@rolanpro.local", 390);
    await look("owner", "owner@rolanpro.local", 1280);
    await look("manager", "manager@rolanpro.local", 390);
    await look("manager", "manager@rolanpro.local", 1280);

    // A manager whose login is not linked to a staff card yet must still see the
    // shared calendar. The workspace read links the card; the calendar used to
    // keep the empty link from the session and answer that no card exists.
    const savedIds = managerUser.legacy_user_ids;
    await prisma.user.update({ where: { user_id: managerUser.user_id }, data: { legacy_user_ids: [] } });
    try {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        timezoneId: "America/Los_Angeles",
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      });
      await context.route("https://photon.komoot.io/**", (route: { abort: () => Promise<void> }) => route.abort());
      await context.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); localStorage.setItem('rp-crm-calendar-map', '0'); } catch {}`);
      const login = await context.request.post(`${BASE}/api/v1/auth/login`, { data: { email: "manager@rolanpro.local", password } });
      assert.equal(login.status(), 200, "unlinked manager login");
      await context.addCookies((await context.cookies()).map((cookie: Record<string, unknown>) => ({ ...cookie, secure: false })));
      const page = await context.newPage();
      await page.goto(`${BASE}/crm/calendar`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "День", exact: true }).click({ timeout: 45_000 });
      await page.locator(".crm-cal-event").filter({ hasText: "Замер" }).first().waitFor({ timeout: 20_000 });
      const body = await page.locator("body").innerText();
      assert.match(body, /Замер/, "unlinked manager: today's measurement is on the calendar");
      assert.match(body, /Монтаж/, "unlinked manager: today's install is on the calendar");
      assert.doesNotMatch(body, /не привязана карточка/, "unlinked manager: the calendar does not stop at a missing staff card");
      await page.screenshot({ path: `${OUT}/manager-unlinked-390.png`, fullPage: true });
      await context.close();
    } finally {
      await prisma.user.update({ where: { user_id: managerUser.user_id }, data: { legacy_user_ids: savedIds } });
    }

    // Odd role values still open the office calendar and show the owner's visits.
    const managerRole = await prisma.role.findFirstOrThrow({ where: { code: "MANAGER" } });
    try {
    for (const odd of ["sales", "office", "Менеджер", "SALES_LEAD"]) {
      const role = await prisma.role.upsert({
        where: { code: odd },
        update: { is_active: true },
        create: { code: odd, name_ru: odd, name_en: odd, is_active: true, is_system: false },
      });
      await prisma.userAccess.updateMany({ where: { user_id: managerUser.user_id, role_id: managerRole.role_id }, data: { is_active: false } });
      await prisma.userAccess.upsert({
        where: { user_id_role_id: { user_id: managerUser.user_id, role_id: role.role_id } },
        update: { is_active: true },
        create: { user_id: managerUser.user_id, role_id: role.role_id, is_active: true },
      });
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "America/Los_Angeles", isMobile: true, hasTouch: true });
      await context.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); localStorage.setItem('rp-crm-calendar-map', '0'); } catch {}`);
      const login = await context.request.post(`${BASE}/api/v1/auth/login`, { data: { email: "manager@rolanpro.local", password } });
      assert.equal(login.status(), 200, `manager login as ${odd}`);
      await context.addCookies((await context.cookies()).map((cookie: Record<string, unknown>) => ({ ...cookie, secure: false })));
      const page = await context.newPage();
      await page.goto(`${BASE}/crm/calendar`, { waitUntil: "domcontentloaded" });
      await page.getByRole("button", { name: "День", exact: true }).click({ timeout: 45_000 });
      await page.locator(".crm-cal-event").filter({ hasText: "Замер" }).first().waitFor({ timeout: 20_000 });
      const body = await page.locator("body").innerText();
      assert.match(body, /Замер/, `role ${odd}: the manager sees the measurement`);
      assert.match(body, /Монтаж/, `role ${odd}: the manager sees the install`);
      assert.match(body, /Чужой замер QA/, `role ${odd}: the manager sees another employee's measurement`);
      await context.close();
      await prisma.userAccess.updateMany({ where: { user_id: managerUser.user_id, role_id: role.role_id }, data: { is_active: false } });
    }
    } finally {
      await prisma.userAccess.updateMany({ where: { user_id: managerUser.user_id, role_id: managerRole.role_id }, data: { is_active: true } });
    }

    // A measurer sees his own measurement and not the installer's visit.
    const consultant = await prisma.user.findFirstOrThrow({ where: { email: "consultant@rolanpro.local" } });
    const measurerCard = cards.find((card) => card.role === "measurer");
    assert.ok(measurerCard, "the test workspace needs a measurer card");
    await prisma.user.update({ where: { user_id: consultant.user_id }, data: { must_change_password: false, password_hash: hashPassword(password), legacy_user_ids: [measurerCard.id] } });
    const measurerContext = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "America/Los_Angeles" });
    await measurerContext.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); localStorage.setItem('rp-crm-calendar-map', '0'); } catch {}`);
    const measurerLogin = await measurerContext.request.post(`${BASE}/api/v1/auth/login`, { data: { email: "consultant@rolanpro.local", password } });
    assert.equal(measurerLogin.status(), 200, "measurer login");
    await measurerContext.addCookies((await measurerContext.cookies()).map((cookie: Record<string, unknown>) => ({ ...cookie, secure: false })));
    const measurerPage = await measurerContext.newPage();
    await measurerPage.goto(`${BASE}/crm/calendar`, { waitUntil: "domcontentloaded" });
    await measurerPage.getByRole("button", { name: "День", exact: true }).click({ timeout: 45_000 });
    await measurerPage.locator(".crm-cal-event").filter({ hasText: "Замер" }).first().waitFor({ timeout: 20_000 });
    const measurerBody = await measurerPage.locator("body").innerText();
    assert.match(measurerBody, /Замер/, "measurer sees his own measurement");
    assert.equal(await measurerPage.locator(".crm-cal-event").filter({ hasText: "Монтаж" }).count(), 0, "measurer does not see the install");
    await measurerContext.close();

    // The login form must land a manager on the office CRM, then the calendar
    // shows another employee's measurement. A direct API login hid a redirect
    // that sent an unrecognised office role back to /login.
    const formContext = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: "America/Los_Angeles", isMobile: true, hasTouch: true });
    await formContext.addInitScript(`try { localStorage.setItem('rolanpro.crm.theme.v1', 'light'); localStorage.setItem('rp-crm-calendar-map', '0'); } catch {}`);
    const formPage = await formContext.newPage();
    await formPage.goto(`${BASE}/login`, { waitUntil: "networkidle" });
    await formPage.locator('input[type="email"]').fill("manager@rolanpro.local");
    await formPage.locator('input[autocomplete="current-password"]').fill(password);
    const [loginResponse] = await Promise.all([
      formPage.waitForResponse((response: { url: () => string; request: () => { method: () => string } }) => response.url().includes("/api/v1/auth/login") && response.request().method() === "POST", { timeout: 20_000 }),
      formPage.getByRole("button", { name: "Войти" }).click(),
    ]);
    assert.equal(loginResponse.status(), 200, "manager form login");
    await formPage.waitForURL(/\/crm/, { timeout: 30_000 });
    await formPage.goto(`${BASE}/crm/calendar`, { waitUntil: "domcontentloaded" });
    await formPage.getByRole("button", { name: "День", exact: true }).click({ timeout: 45_000 });
    await formPage.locator(".crm-cal-event").filter({ hasText: "Чужой замер QA" }).first().waitFor({ timeout: 20_000 });
    await formContext.close();
  } finally {
    await prisma.consultation.deleteMany({ where: { title: "Чужая консультация QA" } }).catch(() => undefined);
    await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: original.payload as object, revision: { increment: 1 } } });
    await browser.close();
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
