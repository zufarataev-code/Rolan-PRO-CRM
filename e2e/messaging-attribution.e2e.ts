import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { POST as messenger } from "../app/api/integrations/facebook-messenger/leads/route";
import { POST as book } from "../app/api/integrations/facebook-messenger/bookings/route";
import { POST as cloud } from "../app/api/webhooks/whatsapp/route";
import { POST as twilio } from "../app/api/webhooks/twilio/inbound/route";
import { createFacebookMessengerSignature } from "../src/features/integrations/facebook-messenger-core";
import { prisma } from "../src/lib/db";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const prefix = randomUUID();
const secret = "offline-signature-test-secret-123456";
const at = new Date(Date.now() - 86400000);
const ids: string[] = [];
const twilioSids: string[] = [];
const from = "+12025550181", wa = "+12025550182";

before(async () => {
  await assertServerUsesTestDatabase(base, prisma);
  Object.assign(process.env, {
    FACEBOOK_MESSENGER_DEFAULT_CONSULTANT_EMAIL: "consultant@rolanpro.local",
    FACEBOOK_MESSENGER_ACTOR_EMAIL: "owner@rolanpro.local", FACEBOOK_MESSENGER_SHARED_SECRET: secret,
    WHATSAPP_CLOUD_VERIFY_TOKEN: "offline", WHATSAPP_CLOUD_APP_SECRET: secret, WHATSAPP_CLOUD_PHONE_NUMBER_ID: "222", WHATSAPP_CLOUD_ACCOUNT_ID: "111",
    LEAD_WELCOME_SMS_ENABLED: "false", WHATSAPP_BOT_ENABLED: "false",
  });
});

after(async () => {
  try {
    await prisma.$transaction([
      prisma.notification.deleteMany({ where: { entity_id: { in: ids } } }),
      prisma.activityLog.deleteMany({ where: { entity_id: { in: ids } } }),
      prisma.consultation.deleteMany({ where: { lead_id: { in: ids } } }),
      prisma.calendarEvent.deleteMany({ where: { lead_id: { in: ids } } }),
      prisma.consentSnapshot.deleteMany({ where: { lead_id: { in: ids } } }),
      prisma.acquisitionTouchpoint.deleteMany({ where: { lead_id: { in: ids } } }),
      prisma.lead.deleteMany({ where: { lead_id: { in: ids } } }),
      prisma.twilioMessage.deleteMany({ where: { message_sid: { in: twilioSids } } }),
    ]);
  } finally {
    await prisma.$disconnect();
  }
});

async function sendMessenger(phone: string, event: string, form = false, assist = false) {
  const body = JSON.stringify({
    name: "Offline test", phone, external_event_id: prefix + event, external_contact_id: prefix + phone, page_id: "100",
    ad_id: "120255924957540230", ad_source: "ADS", ad_observed_at: at.toISOString(), form_summary: form, ad_assist: assist,
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const res = await messenger(new Request(base + "/api/integrations/facebook-messenger/leads", {
    method: "POST", body, headers: { "content-type": "application/json", "x-rolanpro-timestamp": timestamp,
      "x-rolanpro-signature": createFacebookMessengerSignature(body, timestamp, secret) },
  }));
  assert.equal(res.status, 200);
  return (await res.json()).data;
}

async function sendCloud(phone: string, event: string, paid: boolean, expectedStatus = 200) {
  const body = JSON.stringify({ object: "whatsapp_business_account", entry: [{ id: "111", changes: [{
    field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "222" },
      messages: [{ from: phone.slice(1), id: "wamid." + prefix + event, type: "text", text: { body: "Test" },
        timestamp: String(Math.floor(at.getTime() / 1000)),
        referral: paid ? { source_type: "ad", source_id: "120256011952040230" } : undefined }] },
  }] }] });
  const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");
  const res = await cloud(new Request(base + "/api/webhooks/whatsapp", {
    method: "POST", body, headers: { "x-hub-signature-256": signature },
  }));
  assert.equal(res.status, expectedStatus);
}

test("a failed Cloud intake emits a safe diagnostic, rolls back and accepts a retry", async t => {
  const log = t.mock.method(console, "error", () => {});
  const phone = "+12025550189";
  const actor = process.env.FACEBOOK_MESSENGER_ACTOR_EMAIL;
  delete process.env.FACEBOOK_MESSENGER_ACTOR_EMAIL;
  try {
    await sendCloud(phone, "retry", false, 503);
  } finally {
    process.env.FACEBOOK_MESSENGER_ACTOR_EMAIL = actor;
  }
  assert.deepEqual(log.mock.calls.map(call => call.arguments), [["whatsapp_cloud_ingest_failed"]]);
  assert.equal(await prisma.lead.count({ where: { phone } }), 0);
  await sendCloud(phone, "retry", false);
  ids.push((await prisma.lead.findFirstOrThrow({ where: { phone } })).lead_id);
});

test("signed retries, later messages and explicitly linked active/archived projects count once", async t => {
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  const replies = await Promise.all([sendMessenger(from, "first"), sendMessenger(from, "first")]);
  ids.push(replies[0].lead_id);
  assert.equal(replies.filter(r => r.idempotent_replay).length, 1);
  assert.equal((await sendMessenger(from, "later")).created, false);
  await Promise.all([sendCloud(wa, "wa", true), sendCloud(wa, "wa", true)]);
  await sendCloud(wa, "later", false);
  const contact = await prisma.lead.findFirstOrThrow({ where: { phone: wa } });
  ids.push(contact.lead_id);
  assert.equal(await prisma.activityLog.count({ where: { entity_id: contact.lead_id, action_key: "lead.whatsapp_inbound" } }), 2);
  await sendCloud(from, "assist", true);
  const rows = await prisma.acquisitionTouchpoint.findMany({ where: { lead_id: { in: ids } } });
  assert.equal(rows.length, 2);
  assert.equal(rows.find(row => row.lead_id === replies[0].lead_id)?.captured_at.toISOString(), at.toISOString());
  assert.equal(await prisma.consentSnapshot.count({ where: { lead_id: { in: ids }, audience_marketing_eligible: false } }), 2);
  const order = { id: prefix, canonicalLeadId: replies[0].lead_id };
  const payload = { orders: [order, { id: "phone-only", phone: wa }, { id: "linked-by-deal" }], archivedOrders: [order] };
  await assert.rejects(prisma.$transaction(async tx => {
    await tx.legacyWorkspace.upsert({ where: { workspace_id: "primary" }, create: { payload }, update: { payload } });
    const client = await tx.client.create({ data: { name: "Offline" } });
    const status = await tx.projectStatus.findFirstOrThrow();
    const deal = await tx.deal.create({ data: { title: "Offline", lead_id: contact.lead_id,
      pipeline_status_id: contact.pipeline_status_id, legacy_order_id: "linked-by-deal" } });
    await tx.project.create({ data: { title: "Offline", deal_id: deal.deal_id,
      client_id: client.client_id, project_status_id: status.project_status_id } });
    const report = await tx.$queryRawUnsafe<Array<{ channel: string; direct_leads: number; linked_projects: number }>>(
      readFileSync("analytics/messaging-attribution.sql", "utf8"));
    assert.deepEqual(report.map(r => [r.channel, r.direct_leads, r.linked_projects]), [["messenger", 1, 1], ["whatsapp", 1, 1]]);
    throw new Error("rollback test projects");
  }), /rollback test projects/);
  assert.equal(network.mock.callCount(), 0);
});

test("form overlap, organic chat and CallRail assists never create paid touchpoints", async () => {
  const status = await prisma.pipelineStatus.findUniqueOrThrow({ where: { status_code: "NEW_LEAD" } });
  for (const [phone, source] of [["+12025550183", "callrail"], ["+12025550184", "meta_lead_ads"]]) {
    const lead = await prisma.lead.create({ data: { name: "Offline", source, phone, external_source: source,
      external_submission_id: prefix, pipeline_status_id: status.pipeline_status_id } });
    ids.push(lead.lead_id);
    const result = await sendMessenger(phone, source, source === "meta_lead_ads");
    assert.equal(result.lead_id, lead.lead_id);
    assert.equal(result.source, source);
    await sendCloud(phone, source, true);
    assert.equal(await prisma.acquisitionTouchpoint.count({ where: { lead_id: lead.lead_id } }), 0);
  }
  const form = await sendMessenger("+12025550185", "summary", true);
  ids.push(form.lead_id);
  const assist = await sendMessenger("+12025550180", "late-ad", false, true);
  ids.push(assist.lead_id);
  assert.equal(await prisma.activityLog.count({ where: { entity_id: assist.lead_id,
    action_key: "integration.facebook_messenger.lead", metadata: { path: ["referral", "assist"], equals: true } } }), 1);
  const phone = "+12025550186";
  await sendCloud(phone, "organic", false);
  await sendCloud(phone, "second-ad", true);
  const organic = await prisma.lead.findFirstOrThrow({ where: { phone } });
  ids.push(organic.lead_id);
  assert.equal(await prisma.acquisitionTouchpoint.count({ where: { lead_id: { in: [form.lead_id, organic.lead_id, assist.lead_id] } } }), 0);
});

test("booking-first referral reaches the same report without a prior lead webhook", async t => {
  delete process.env.TWILIO_ACCOUNT_SID;
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("offline"); });
  const start = Date.now() + 100 * 86400000;
  const body = JSON.stringify({
    external_event_id: prefix + "booking", external_contact_id: prefix + "contact", page_id: "100",
    name: "Offline", phone: "+12025550188", ad_id: "123456", ad_source: "ADS", ad_observed_at: at.toISOString(),
    scheduled_start_at: new Date(start), scheduled_end_at: new Date(start + 3600000),
  });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const res = await book(new Request(base + "/api/integrations/facebook-messenger/bookings", {
    method: "POST", body, headers: { "content-type": "application/json", "x-rolanpro-timestamp": timestamp,
      "x-rolanpro-signature": createFacebookMessengerSignature(body, timestamp, secret) },
  }));
  const result = await res.json();
  assert.equal(res.status, 200, JSON.stringify(result.errors));
  ids.push(result.data.lead_id, result.data.consultation_id);
  assert.equal(result.data.reused_lead, false);
  assert.equal(network.mock.callCount(), 0);
  const report = await prisma.$queryRawUnsafe<Array<{ ad_id: string; direct_leads: number }>>(
    readFileSync("analytics/messaging-attribution.sql", "utf8"));
  assert.equal(report.find(row => row.ad_id === "123456")?.direct_leads, 1);
});

test("signed Twilio WhatsApp delivery stores referral only at the bound number", async () => {
  const path = "/api/webhooks/twilio/inbound";
  Object.assign(process.env, { TWILIO_WEBHOOK_BASE_URL: base, TWILIO_ACCOUNT_SID: "ACtest",
    TWILIO_AUTH_TOKEN: secret, TWILIO_WHATSAPP_FROM: "+12025550190" });
  for (const [phone, To, AccountSid, expected] of [
    ["+12025550187", "whatsapp:+12025550190", "ACtest", ["22222"]],
    ["+12025550191", "whatsapp:+12025550192", "ACtest", []],
    ["+12025550193", "whatsapp:+12025550190", "ACother", []],
  ] as const) {
    const MessageSid = "SM" + randomUUID().replaceAll("-", "");
    twilioSids.push(MessageSid);
    const fields = { From: "whatsapp:" + phone, To, MessageSid, Body: "Test", AccountSid,
      ReferralSourceType: "ad", ReferralSourceId: "22222" };
    const data = base + path + Object.entries(fields).sort().map(([key, value]) => key + value).join("");
    const signature = createHmac("sha1", secret).update(data).digest("base64");
    const res = await twilio(new Request(base + path, { method: "POST", body: new URLSearchParams(fields),
      headers: { "x-twilio-signature": signature } }));
    assert.equal(res.status, 200);
    const lead = await prisma.lead.findFirstOrThrow({ where: { phone }, include: { acquisition_touchpoints: true } });
    ids.push(lead.lead_id);
    assert.deepEqual(lead.acquisition_touchpoints.map(row => row.utm_content), expected);
  }
});
