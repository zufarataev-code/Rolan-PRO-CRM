/**
 * End-to-end gate: lead → deal → consultation → surveyor measurement.
 *
 * Runs against a live CRM server backed by a real PostgreSQL database that was
 * built from migrations and seeded (see `.github/workflows/ci.yml`, job
 * `clean-build-e2e`). It drives the same HTTP API the product uses, as a real
 * manager and a real surveyor, and checks what each of them is allowed to see.
 *
 *   E2E_ALLOW_WRITES=1 E2E_BASE_URL=http://localhost:3000 pnpm test:e2e
 *
 * It creates records, so it refuses to run unless the app and database are
 * local and E2E_ALLOW_WRITES=1 is set (see ./guard.ts).
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

import { Prisma, PrismaClient } from "@prisma/client";

import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const BASE_URL = process.env.E2E_BASE_URL ?? "http://localhost:3000";
const PASSWORD = process.env.E2E_SEED_PASSWORD ?? "ChangeMe123!";
const MANAGER_EMAIL = "manager@rolanpro.local";
const SURVEYOR_EMAIL = "consultant@rolanpro.local";

assertSafeE2eTarget(BASE_URL);

const prisma = new PrismaClient();
const runTag = `E2E-${Date.now()}`;

type Session = { cookie: string; userId: string };
type Json = Record<string, unknown>;

async function call(session: Session | null, method: string, path: string, body?: unknown) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(session ? { cookie: session.cookie } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await response.text();
  let json: Json = {};
  try {
    json = text ? (JSON.parse(text) as Json) : {};
  } catch {
    json = { raw: text.slice(0, 300) };
  }
  return { status: response.status, json, headers: response.headers };
}

function data<T = Json>(json: Json): T {
  return (json.data ?? json) as T;
}

async function login(email: string): Promise<Session> {
  const response = await call(null, "POST", "/api/v1/auth/login", { email, password: PASSWORD });
  assert.equal(response.status, 200, `login ${email}: ${JSON.stringify(response.json)}`);
  const setCookie = response.headers.get("set-cookie");
  assert.ok(setCookie, `login ${email}: no session cookie`);
  const cookie = setCookie.split(";")[0];

  const me = await call({ cookie, userId: "" }, "GET", "/api/v1/auth/me");
  assert.equal(me.status, 200, `me ${email}: ${JSON.stringify(me.json)}`);
  const user = (data<{ user?: { user_id?: string } }>(me.json).user ?? {}) as { user_id?: string };
  assert.ok(user.user_id, `me ${email}: no user_id in ${JSON.stringify(me.json)}`);
  return { cookie, userId: user.user_id };
}

let manager: Session;
let surveyor: Session;
let surveyedConsultationId: string | undefined;

test("manager lead stages are audited, concurrent-safe and cannot forge a sale", async () => {
  const original = await prisma.googleAdsIntegrationSetting.findUnique({ where: { setting_key: "default" } });
  await prisma.googleAdsIntegrationSetting.upsert({
    where: { setting_key: "default" },
    update: { qualification_rules: { pipeline_status_code: "QUALIFIED" } },
    create: { setting_key: "default", qualification_rules: { pipeline_status_code: "QUALIFIED" } },
  });
  try {
    const created = await call(manager, "POST", "/api/v1/leads", { name: `Stage-${runTag}`, source: "manual" });
    assert.equal(created.status, 200);
    const id = data<{ lead_id: string }>(created.json).lead_id;
    const path = `/api/v1/leads/${id}`;
    const patch = (code: string, previous: string, reason?: string) => call(manager, "PATCH", path, { pipeline_status_code: code, expected_status_codes: [previous], stage_reason: reason });
    assert.equal((await call(surveyor, "PATCH", path, { pipeline_status_code: "QUALIFIED", expected_status_codes: ["NEW_LEAD"] })).status, 403);
    assert.equal((await patch("CLOSED_WON", "NEW_LEAD")).status, 400);
    assert.equal((await patch("CONSULTATION_SCHEDULED", "NEW_LEAD")).status, 400);
    assert.equal((await patch("CONTACTING", "NEW_LEAD")).status, 200);
    assert.equal((await patch("CONTACTED", "CONTACTING")).status, 200);
    const concurrent = await Promise.all([patch("QUALIFIED", "CONTACTED"), patch("QUALIFIED", "CONTACTED")]);
    assert.deepEqual(concurrent.map(item => item.status).sort(), [200, 409]);
    assert.equal(await prisma.conversionEvent.count({ where: { lead_id: id, event_type: "qualified_lead" } }), 1);
    assert.equal((await patch("DISQUALIFIED", "QUALIFIED")).status, 400);
    assert.equal((await patch("DISQUALIFIED", "QUALIFIED", "Outside service area")).status, 200);
    assert.equal((await patch("NEW_LEAD", "QUALIFIED")).status, 409);
    type Receipt = { status_label: string; event_name: string; processing_status: string; updated_at: string };
    const inbox = data<{ items: Array<{ lead_id: string; outcome_stage: string | null; delivery: { facebook: Receipt[]; google: Receipt[] }; pipeline_status: { status_code: string }; stage_history: Array<{ reason?: string }> }> }>((await call(manager, "GET", "/api/v1/leads")).json);
    const row = inbox.items.find(item => item.lead_id === id);
    assert.equal(row?.pipeline_status.status_code, "DISQUALIFIED");
    assert.equal(row.outcome_stage, null, "Google qualification must not count as a sale");
    assert.ok(!("conversion_events" in row || "meta_capi_outboxes" in row));
    assert.ok(row.delivery.facebook.some(receipt => receipt.event_name === "DisqualifiedLead" && receipt.processing_status === "suppressed"));
    assert.ok(row.delivery.facebook.some(receipt => receipt.status_label.includes("Источник лида не поддерживается")));
    assert.ok(row.delivery.google.some(receipt => receipt.event_name === "qualified_lead"));
    for (const receipt of [...row.delivery.facebook, ...row.delivery.google]) {
      assert.deepEqual(Object.keys(receipt).sort(), ["event_name", "processing_status", "status_label", "updated_at"]);
      assert.ok(Number.isFinite(Date.parse(receipt.updated_at)));
    }
    assert.ok(row?.stage_history.some(item => item.reason === "Outside service area"));
    assert.equal((await patch("NEW_LEAD", "DISQUALIFIED")).status, 200);
    assert.equal((await patch("QUALIFIED", "NEW_LEAD")).status, 200);
    assert.equal(await prisma.conversionEvent.count({ where: { lead_id: id, event_type: "qualified_lead" } }), 1);
    assert.equal(await prisma.conversionEvent.count({ where: { lead_id: id, event_type: "converted_lead" } }), 0);
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } });
    try {
      assert.equal((await patch("CONTACTED", "QUALIFIED")).status, 200);
      const stale = await call(manager, "POST", `${path}/claim`, { action: "claim" });
      assert.equal(stale.status, 409);
      assert.match(JSON.stringify(stale.json), /lead_conversion_confirmation_required/);
      // 2026-12-19: a project starts from a phone-only lead; the card is asked for at the measurement instead.
      const empty = await call(manager, "POST", `${path}/claim`, { action: "claim", confirmed_by_manager: true });
      assert.equal(empty.status, 200, "an unfilled lead card does not stop «Создать проект»");
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "release" })).status, 200);
      assert.equal((await call(manager, "PATCH", path, { email: "not-an-email" })).status, 400);
      const card = await call(manager, "PATCH", path, { first_name: "Anna", last_name: "Card", email: "anna.card@example.com", site_address: "123 Main St, Agoura Hills, CA 91301" });
      assert.equal(card.status, 200);
      const filled = await prisma.lead.findUniqueOrThrow({ where: { lead_id: id } });
      assert.equal(filled.name, "Anna Card");
      assert.equal(filled.site_address, "123 Main St, Agoura Hills, CA 91301");
      const claims = await Promise.all([1, 2].map(() => call(manager, "POST", `${path}/claim`, { action: "claim", confirmed_by_manager: true })));
      assert.deepEqual(claims.map(item => item.status).sort(), [200, 409], "two tabs of the same manager cannot both reserve a lead");
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "claim", confirmed_by_manager: true })).status, 409, "a fresh reservation cannot be reacquired by its owner");
      assert.equal((await patch("CONTACTING", "CONTACTED")).status, 200, "the claimant can still edit the lead stage");
      assert.equal((await patch("CONTACTED", "CONTACTING")).status, 200);
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "release" })).status, 200);
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "claim", confirmed_by_manager: true })).status, 200, "a failed save can release and retry");
      await prisma.lead.update({ where: { lead_id: id }, data: { claimed_at: new Date(Date.now() - 11 * 60 * 1000) } });
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "claim", confirmed_by_manager: true })).status, 200, "an abandoned reservation can be recovered");
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "complete" })).status, 409, "a stage label cannot substitute for a saved project");
      const originalPayload = (workspace?.payload ?? {}) as Record<string, any>;
      for (const key of ["orders", "archivedOrders"]) {
        const payload = structuredClone(originalPayload);
        payload[key] = [...(Array.isArray(payload[key]) ? payload[key] : []), { id: `existing-${id}`, canonicalLeadId: id }];
        await prisma.legacyWorkspace.upsert({ where: { workspace_id: "primary" }, update: { payload }, create: { workspace_id: "primary", payload } });
        const claim = await call(manager, "POST", `${path}/claim`, { action: "claim", confirmed_by_manager: true });
        assert.equal(claim.status, 409, `existing ${key} project must block a duplicate`);
        assert.match(JSON.stringify(claim.json), /lead_project_exists/);
      }
      assert.equal((await call(manager, "POST", `${path}/claim`, { action: "complete" })).status, 200, "the existing claimant can finish after the project is saved");
      assert.equal(await prisma.conversionEvent.count({ where: { lead_id: id, event_type: "converted_lead" } }), 0);
    } finally {
      if (workspace) await prisma.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: workspace.payload as Prisma.InputJsonValue, revision: { increment: 1 } } });
      else await prisma.legacyWorkspace.deleteMany({ where: { workspace_id: "primary" } });
    }
  } finally {
    if (original) await prisma.googleAdsIntegrationSetting.update({ where: { setting_key: "default" }, data: { qualification_rules: original.qualification_rules ?? Prisma.DbNull } });
    else await prisma.googleAdsIntegrationSetting.delete({ where: { setting_key: "default" } });
  }
});

before(async () => {
  await assertServerUsesTestDatabase(BASE_URL, prisma);
  // Seeded demo accounts start with a forced password change; the gate tests
  // the sales workflow, not onboarding, so it clears that flag on the test DB.
  await prisma.user.updateMany({
    where: { email: { in: [MANAGER_EMAIL, SURVEYOR_EMAIL] } },
    data: { must_change_password: false },
  });
  manager = await login(MANAGER_EMAIL);
  surveyor = await login(SURVEYOR_EMAIL);
});

after(async () => {
  await prisma.$disconnect();
});

test("a project moves from lead to verified measurement in one system", async () => {
  // 1. Manager captures a lead.
  const lead = await call(manager, "POST", "/api/v1/leads", {
    name: `${runTag} Hillside Residence`,
    phone: "+1 805 555 0100",
    email: `${runTag.toLowerCase()}@example.com`,
    source: "google_ads",
  });
  assert.equal(lead.status, 200, `create lead: ${JSON.stringify(lead.json)}`);
  const leadId = data<{ lead_id: string }>(lead.json).lead_id;
  assert.ok(leadId);

  // 2. Manager opens a deal for that lead.
  const deal = await call(manager, "POST", "/api/v1/deals", {
    title: `${runTag} Smart + safety film`,
    lead_id: leadId,
    estimated_value: 12000,
  });
  assert.equal(deal.status, 200, `create deal: ${JSON.stringify(deal.json)}`);
  const dealId = data<{ deal_id: string }>(deal.json).deal_id;
  assert.ok(dealId);

  // 3. Manager books a site survey for the surveyor.
  const start = new Date(Date.now() + 24 * 3600 * 1000);
  const consultation = await call(manager, "POST", "/api/v1/consultations", {
    title: `${runTag} Site survey`,
    assigned_consultant_id: surveyor.userId,
    lead_id: leadId,
    deal_id: dealId,
    location_address: "1 Test Way, Westlake Village, CA",
    scheduled_start_at: start.toISOString(),
    scheduled_end_at: new Date(start.getTime() + 3600 * 1000).toISOString(),
  });
  assert.equal(consultation.status, 200, `create consultation: ${JSON.stringify(consultation.json)}`);
  const consultationId = data<{ consultation_id: string }>(consultation.json).consultation_id;
  assert.ok(consultationId);
  surveyedConsultationId = consultationId;

  // 4. Surveyor records two windows; the server computes square footage.
  const windows = [
    { room_name: "Living room", window_id: "W1", width: 72, height: 96, quantity: 2 },
    { room_name: "Office", window_id: "W2", width: 48, height: 60, quantity: 1 },
  ];
  for (const window of windows) {
    const added = await call(surveyor, "POST", `/api/v1/consultations/${consultationId}/measurements`, window);
    assert.equal(added.status, 200, `add measurement ${window.window_id}: ${JSON.stringify(added.json)}`);
  }

  // 5. Manager sees exactly the surveyor's measurements with server-computed area.
  const managerView = await call(manager, "GET", `/api/v1/consultations/${consultationId}`);
  assert.equal(managerView.status, 200, `manager view: ${JSON.stringify(managerView.json)}`);
  const body = JSON.stringify(managerView.json);
  const measurements = findMeasurements(managerView.json);
  assert.equal(measurements.length, 2, `expected 2 measurements, got ${measurements.length}: ${body.slice(0, 600)}`);
  const byWindow = Object.fromEntries(measurements.map((m) => [m.window_id, m]));
  assert.equal(Number(byWindow.W1.sqft), 48, "W1: 72×96 in = 48 sq ft, computed by the server");
  assert.equal(Number(byWindow.W1.quantity), 2);
  assert.equal(Number(byWindow.W2.sqft), 20, "W2: 48×60 in = 20 sq ft, computed by the server");

  // 6. One customer record: the lead was not duplicated along the way.
  const leadsWithTag = await prisma.lead.count({ where: { name: { startsWith: runTag } } });
  assert.equal(leadsWithTag, 1, "exactly one lead for this customer");
  const dealsForLead = await prisma.deal.count({ where: { lead_id: leadId } });
  assert.equal(dealsForLead, 1, "exactly one deal for this lead");
});

test("the surveyor cannot create sales records and sees no financial data", async () => {
  const denied = await call(surveyor, "POST", "/api/v1/leads", { name: `${runTag} should be rejected` });
  assert.ok([401, 403].includes(denied.status), `surveyor created a lead: ${denied.status}`);

  assert.ok(surveyedConsultationId, "the lifecycle test must run first");
  const views = {
    list: await call(surveyor, "GET", "/api/v1/consultations"),
    detail: await call(surveyor, "GET", `/api/v1/consultations/${surveyedConsultationId}`),
  };
  for (const [name, view] of Object.entries(views)) {
    assert.equal(view.status, 200, `surveyor ${name}: ${JSON.stringify(view.json)}`);
    const leaked = findFinancialKeys(view.json);
    assert.deepEqual(leaked, [], `surveyor ${name} exposes financial fields: ${leaked.join(", ")}`);
  }

  // The manager still sees the deal value on the same record.
  const managerDetail = await call(manager, "GET", `/api/v1/consultations/${surveyedConsultationId}`);
  assert.ok(findFinancialKeys(managerDetail.json).includes("estimated_value"), "manager must see the deal value");
});

// Field roles must never receive selling prices, deal values, costs or margins.
const FINANCIAL_KEY = /^(estimated_value|currency|price|unit_price|.*_price|total|.*_total|amount|.*_amount|cost|.*_cost|margin|.*_margin|profit|commission|payout)$/;

function findFinancialKeys(json: unknown): string[] {
  const found = new Set<string>();
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
        if (FINANCIAL_KEY.test(key) && child !== null && child !== undefined) found.add(key);
        visit(child);
      }
    }
  };
  visit(json);
  return [...found].sort();
}

function findMeasurements(json: unknown): Array<Record<string, unknown>> {
  const found: Array<Record<string, unknown>> = [];
  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      if (Array.isArray(record.measurements)) {
        for (const item of record.measurements) {
          if (item && typeof item === "object") found.push(item as Record<string, unknown>);
        }
        return;
      }
      Object.values(record).forEach(visit);
    }
  };
  visit(json);
  return found;
}
