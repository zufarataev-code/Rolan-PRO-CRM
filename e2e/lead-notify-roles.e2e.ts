/**
 * New lead → the manager is notified, the measurer is not.
 * Disposable local database only (see ./guard.ts).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { PrismaClient } from "@prisma/client";

import { leadNoticeUserIds } from "../src/features/notifications/staff-routing";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const PASSWORD = process.env.E2E_SEED_PASSWORD ?? "ChangeMe123!";

assertSafeE2eTarget(BASE_URL);

const prisma = new PrismaClient();
const runTag = `LEADNOTE-${Date.now()}`;

type Session = { cookie: string; userId: string };

async function call(session: Session | null, method: string, path: string, body?: unknown) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: { "content-type": "application/json", ...(session ? { cookie: session.cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await response.json().catch(() => ({}))) as { data?: Record<string, unknown> };
  return { status: response.status, json };
}

async function login(email: string): Promise<Session> {
  const response = await fetch(`${BASE_URL}/api/v1/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  assert.equal(response.status, 200, `login ${email}`);
  const cookie = response.headers.get("set-cookie")?.split(";")[0];
  assert.ok(cookie);
  const me = await call({ cookie, userId: "" }, "GET", "/api/v1/auth/me");
  const userId = String((me.json.data as { user?: { user_id?: string } } | undefined)?.user?.user_id ?? "");
  assert.ok(userId);
  return { cookie, userId };
}

let manager: Session;
let measurer: Session;
let leadId = "";

before(async () => {
  await assertServerUsesTestDatabase(BASE_URL, prisma);
  manager = await login("manager@rolanpro.local");
  measurer = await login("consultant@rolanpro.local");
});

after(async () => {
  if (leadId) {
    await prisma.notification.deleteMany({ where: { entity_id: leadId } });
    await prisma.activityLog.deleteMany({ where: { entity_id: leadId } });
    await prisma.lead.deleteMany({ where: { lead_id: leadId } });
  }
  await prisma.$disconnect();
});

test("recipient selection keeps new leads with office roles only", async () => {
  const people = await prisma.user.findMany({
    where: { email: { in: ["owner@rolanpro.local", "manager@rolanpro.local", "consultant@rolanpro.local"] } },
    select: { user_id: true, email: true, notify_new_leads: true, active_cabinet: true, user_accesses: { select: { role: { select: { code: true } } } } },
  });
  const mapped = people.map((row) => ({
    userId: row.user_id,
    roles: row.user_accesses.map((access) => access.role.code),
    notifyNewLeads: row.notify_new_leads,
    activeCabinet: row.active_cabinet,
  }));
  const allowed = new Set(leadNoticeUserIds(mapped));
  const byEmail = Object.fromEntries(people.map((row) => [row.email, row.user_id]));
  assert.equal(allowed.has(byEmail["manager@rolanpro.local"]), true);
  assert.equal(allowed.has(byEmail["owner@rolanpro.local"]), true);
  assert.equal(allowed.has(byEmail["consultant@rolanpro.local"]), false);
});

test("a new lead notifies the manager and not the measurer", async () => {
  const created = await call(manager, "POST", "/api/v1/leads", {
    name: `Notify ${runTag}`,
    phone: "+13105550199",
    source: "manual",
    assigned_manager_id: manager.userId,
  });
  assert.equal(created.status, 200, JSON.stringify(created.json));
  leadId = String((created.json.data as { lead_id?: string } | undefined)?.lead_id ?? "");
  assert.ok(leadId);

  const managerNotes = await prisma.notification.findMany({ where: { entity_id: leadId, recipient_user_id: manager.userId } });
  const measurerNotes = await prisma.notification.findMany({ where: { entity_id: leadId, recipient_user_id: measurer.userId } });
  assert.ok(managerNotes.some((note) => note.title === "Новый лид" || note.type_key.startsWith("lead.")), "manager gets the new-lead notice");
  assert.equal(measurerNotes.length, 0, "measurer gets no lead notice");

  const measurerList = await call(measurer, "GET", "/notifications");
  assert.notEqual(measurerList.status, 500);
});
