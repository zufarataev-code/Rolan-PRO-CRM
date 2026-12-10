import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { before, after, test } from "node:test";
import { PrismaClient } from "@prisma/client";
import { WEBSITE_SERVICE_SMS_TEXT, advertisingPhone, serviceSmsAdExclusion } from "../src/features/integrations/website-service-sms";
import { sendLeadFirstTouch } from "../src/features/sales/lead-first-touch";
import { websiteServiceSmsBlocked } from "../src/features/twilio/service";
import { setCustomerMatchMembershipDesiredState } from "../src/features/google-ads/customer-match";
import { processNextCustomerMatchUpload } from "../src/features/google-ads/customer-match-uploader";
import { enqueueLeadStage } from "../src/features/meta-capi/events";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const db = new PrismaClient();
const submission = `website-followups-${randomUUID()}`;
let leadId = "", businessLeadId = "";
async function signed(method: string, payload: unknown, signatureOverride?: string) {
  const raw = JSON.stringify(payload), timestamp = String(Math.floor(Date.now() / 1000));
  assert.ok(process.env.WEBSITE_LEAD_INGEST_SECRET);
  const signature = signatureOverride || createHmac("sha256", process.env.WEBSITE_LEAD_INGEST_SECRET).update(`${timestamp}.${raw}`).digest("hex");
  const response = await fetch(base + "/api/v1/integrations/website/leads", { method, headers: { "content-type": "application/json", "x-rolan-timestamp": timestamp, "x-rolan-signature": signature }, body: raw });
  return { status: response.status, body: await response.json() };
}
before(async () => { await assertServerUsesTestDatabase(base, db); });
after(async () => {
  for (const id of [leadId, businessLeadId].filter(Boolean)) {
    await db.activityLog.deleteMany({ where: { entity_id: id } });
    await db.acquisitionTouchpoint.deleteMany({ where: { lead_id: id } });
    await db.consentSnapshot.deleteMany({ where: { lead_id: id } });
    await db.lead.deleteMany({ where: { lead_id: id } });
  }
  await db.$disconnect();
});
test("signed ordered follow-ups preserve one lead, human notes, original acquisition/consent and business stage", async () => {
  const original = { submission_id: submission, name: "Website fixture", email: "initial@example.com", notes: "Initial quote details", attribution: { google_ads_customer_id: "1234567890", google_ads_campaign_id: "123", gclid: "offline-fixture-only", captured_at: "2026-10-29T12:00:00Z", consent: { ad_user_data: "UNKNOWN", ad_personalization: "UNKNOWN", source: "offline-fixture" } } };
  const created = await signed("POST", original);
  assert.equal(created.status, 200); leadId = created.body.lead_id;
  const status = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "CONTACTED" } });
  await db.lead.update({ where: { lead_id: leadId }, data: { first_name: "Old", last_name: "Person", notes: "Initial quote details\nHuman CRM note", pipeline_status_id: status.pipeline_status_id } });
  const before = await db.lead.findUniqueOrThrow({ where: { lead_id: leadId } });
  const points = await db.acquisitionTouchpoint.findMany({ where: { lead_id: leadId } });
  const consents = await db.consentSnapshot.findMany({ where: { lead_id: leadId } });
  const first = { submission_id: submission, event_id: randomUUID(), revision: 1, occurred_at: "2026-10-29T13:00:00+00:00", contact: { name: "Corrected fixture", email: "corrected@example.com" }, follow_up: { kind: "quote_updated", message: "Customer corrected email and selected Solar" } };
  const second = { ...first, event_id: randomUUID(), revision: 2, contact: {}, follow_up: { kind: "callback_requested", message: "Please call tomorrow; not a booked appointment" } };
  assert.equal((await signed("PATCH", first, "invalid")).status, 401);
  const missing = await signed("PATCH", { ...first, submission_id: submission + "-missing" });
  assert.equal(missing.body.error.code, "initial_submission_missing");
  assert.equal((await signed("PATCH", second)).body.error.code, "revision_gap");
  const concurrent = await Promise.all([signed("PATCH", first), signed("PATCH", first)]);
  assert.ok(concurrent.every(result => result.status === 200));
  assert.equal(concurrent.filter(result => result.body.applied).length, 1);
  assert.equal(concurrent.filter(result => result.body.duplicate).length, 1);
  assert.equal((await signed("PATCH", { ...first, follow_up: { ...first.follow_up, message: "changed replay" } })).body.error.code, "idempotency_conflict");
  assert.equal((await signed("PATCH", { ...first, event_id: randomUUID() })).body.error.code, "revision_conflict");
  const rival = { ...second, event_id: randomUUID(), follow_up: { kind: "callback_requested", message: "Competing customer change at the same revision" } };
  const raced = await Promise.all([signed("PATCH", second), signed("PATCH", rival)]);
  assert.equal(raced.filter(result => result.status === 200 && result.body.applied).length, 1);
  assert.equal(raced.filter(result => result.status === 409 && result.body.error.code === "revision_conflict").length, 1);
  const late = await signed("PATCH", first);
  assert.equal(late.body.current_revision, 2); assert.equal(late.body.duplicate, true); assert.equal(late.body.applied, false);
  assert.equal((await signed("POST", original)).body.duplicate, true);
  const after = await db.lead.findUniqueOrThrow({ where: { lead_id: leadId } });
  assert.equal(after.email, "corrected@example.com");
  assert.equal(after.name, "Corrected fixture");
  assert.equal(after.first_name, null); assert.equal(after.last_name, null);
  for (const key of ["notes", "pipeline_status_id", "assigned_manager_id", "source", "external_source", "external_submission_id"] as const) assert.equal(after[key], before[key]);
  assert.deepEqual(await db.acquisitionTouchpoint.findMany({ where: { lead_id: leadId } }), points);
  assert.deepEqual(await db.consentSnapshot.findMany({ where: { lead_id: leadId } }), consents);
  assert.equal(await db.lead.count({ where: { external_submission_id: { startsWith: submission } } }), 1);
  const receipts = await db.activityLog.findMany({ where: { entity_id: leadId, action_key: "integration.website.lead_update" } });
  assert.equal(receipts.length, 2);
  assert.equal(await db.conversionEvent.count({ where: { lead_id: leadId } }), 0);
  assert.equal(await db.consultation.count({ where: { lead_id: leadId } }), 0);
  assert.equal(await db.deal.count({ where: { lead_id: leadId } }), 0);
  assert.equal((receipts[0].metadata as any).before_image_source, "observed_before_update");

  const business = await signed("POST", { submission_id: submission + "-business", customer_type: "B2B", company_name: "Company fixture", first_name: "Old", last_name: "Representative", contact_title: "Owner", name: "Old Representative" });
  assert.equal(business.status, 200); businessLeadId = business.body.lead_id;
  assert.equal((await signed("PATCH", { ...first, submission_id: submission + "-business" })).body.error.code, "idempotency_conflict");
  const corrected = await signed("PATCH", { ...first, submission_id: submission + "-business", event_id: randomUUID(), contact: { name: " Corrected\n Representative ", email: "business@example.com" } });
  assert.equal(corrected.status, 200);
  const businessAfter = await db.lead.findUniqueOrThrow({ where: { lead_id: businessLeadId } });
  assert.equal(businessAfter.name, "Company fixture");
  assert.equal(businessAfter.company_name, "Company fixture");
  assert.equal(businessAfter.first_name, "Corrected");
  assert.equal(businessAfter.last_name, "Representative");
  assert.equal(businessAfter.contact_title, "Owner");
  assert.equal(businessAfter.email, "business@example.com");
});

test("signed acquisition carries only a complete consented click into one proposal qualification", async () => {
  const capturedAt = new Date(Date.now() - 60_000);
  const consent = { source: "rolan_marketing_consent", ad_user_data: "GRANTED", ad_personalization: "UNKNOWN", effective_at: capturedAt.toISOString(), policy_version: "rolan-privacy-v2" };
  for (const [fbclid, time, policy, expected] of [
    ["Original_Click-1", capturedAt.toISOString(), consent, true],
    ["Original_Click-1", null, consent, false],
    ["Bad click", capturedAt.toISOString(), consent, false],
    ["Original_Click-1", capturedAt.toISOString(), { ...consent, ad_user_data: "DENIED" }, false],
    ["Original_Click-1", capturedAt.toISOString(), { ...consent, source: "rolan_us_opt_out" }, false],
  ] as const) {
    const created = await signed("POST", { submission_id: randomUUID(), name: "Click fixture", email: "fixture@example.com", attribution: { fbclid, captured_at: time, consent: policy } });
    assert.equal(created.status, 200);
    const id: string = created.body.lead_id;
    try {
      const click = await db.acquisitionTouchpoint.findFirst({ where: { lead_id: id, meta_fbclid: { not: null } } });
      assert.equal(click?.meta_fbclid ?? null, expected ? fbclid : null);
      const occurredAt = new Date();
      const proposal = { leadId: id, stageCode: "PROPOSAL_SENT", occurredAt, eventId: randomUUID() };
      await Promise.all([1, 2].map(() => db.$transaction(tx => enqueueLeadStage(tx, proposal))));
      const events = await db.metaCapiOutbox.findMany({ where: { lead_id: id }, orderBy: { event_name: "asc" } });
      assert.deepEqual(events.map(row => row.event_name), ["ProposalSent", "QualifiedLead"]);
      for (const event of events) assert.equal((event.payload_snapshot as any)?.user_data.fbc, expected ? `fb.1.${capturedAt.getTime()}.${fbclid}` : undefined);
    } finally {
      await db.metaCapiOutbox.deleteMany({ where: { lead_id: id } });
      await db.acquisitionTouchpoint.deleteMany({ where: { lead_id: id } });
      await db.consentSnapshot.deleteMany({ where: { lead_id: id } });
      await db.lead.delete({ where: { lead_id: id } });
    }
  }
});

test("signed service SMS proof is immutable, survives follow-up and protects only its number from matching", async () => {
  const sentinel = await (await fetch(base + "/api/v1/e2e/sentinel")).json();
  assert.equal(sentinel.data.externalSmsEnabled, false, "the signed HTTP fixture must use a server with outbound Twilio disabled");
  const source = { submission_id: randomUUID(), name: "Service fixture", phone: "+18055550137" };
  const accepted_at = new Date(Date.now() - 86400000).toISOString();
  const sms_consent = { version: "service-sms-v1", source_path: "/quote/", phone: source.phone, text: WEBSITE_SERVICE_SMS_TEXT, accepted_at };
  const ids = new Set<string>();
  try {
    for (const incoming of [undefined, { ...sms_consent, version: "unverified" }, { ...sms_consent, phone: "+18055550101" }]) {
      const old = { ...source, submission_id: randomUUID() };
      const res = await signed("POST", { ...old, sms_consent: incoming, notes: "SMS consent: yes" });
      assert.equal(res.status, 200);
      ids.add(res.body.lead_id);
      const replay = await signed("POST", { ...old, sms_consent });
      assert.equal(replay.body.duplicate, true);
      assert.equal(await db.websiteServiceSmsConsent.count({ where: { lead_id: res.body.lead_id } }), 0);
    }
    const consentedAt = new Date(Date.now() - 5000).toISOString();
    const attribution = { fbclid: "Paid_Click", captured_at: consentedAt, consent: { source: "rolan_marketing_consent",
      ad_user_data: "GRANTED", ad_personalization: "UNKNOWN", effective_at: consentedAt, policy_version: "rolan-privacy-v2" } };
    const created = await signed("POST", { ...source, email: "service@example.invalid", sms_consent, attribution });
    assert.equal(created.status, 200);
    const id = created.body.lead_id;
    ids.add(id);
    assert.equal((await signed("POST", { ...source, sms_consent })).body.duplicate, true);
    await db.$transaction(tx => enqueueLeadStage(tx, { leadId: id, stageCode: "PROPOSAL_SENT", occurredAt: new Date(), eventId: randomUUID() }));
    const event = await db.metaCapiOutbox.findFirstOrThrow({ where: { lead_id: id } });
    const user = (event.payload_snapshot as any).user_data;
    assert.match(user.fbc, /Paid_Click$/);
    assert.equal(user.em.length, 1);
    assert.equal(user.ph, undefined);
    assert.equal(JSON.stringify(event.payload_snapshot).includes("service-sms-v1"), false);
    const update = { submission_id: source.submission_id, event_id: randomUUID(), revision: 1, occurred_at: new Date().toISOString(), contact: { phone: "+18055550138" }, follow_up: { kind: "quote_updated", message: "Fixture phone change" } };
    assert.equal((await signed("PATCH", { ...update, sms_consent: { ...sms_consent, phone: "+18055550138" } })).status, 400);
    assert.equal((await signed("PATCH", update)).status, 200);
    const consent = await db.websiteServiceSmsConsent.findUniqueOrThrow({ where: { lead_id: id } });
    assert.equal(consent.phone, source.phone);
    assert.equal(consent.accepted_at.toISOString(), accepted_at);
    assert.equal(consent.text, WEBSITE_SERVICE_SMS_TEXT);
    assert.equal(await advertisingPhone(db, "(805) 555-0137"), null);
    assert.equal(await advertisingPhone(db, "+18055550138"), "+18055550138");
  } finally {
    for (const id of ids) {
      await db.metaCapiOutbox.deleteMany({ where: { lead_id: id } });
      await db.acquisitionTouchpoint.deleteMany({ where: { lead_id: id } });
      await db.consentSnapshot.deleteMany({ where: { lead_id: id } });
      await db.activityLog.deleteMany({ where: { entity_id: id } });
      await db.lead.delete({ where: { lead_id: id } });
    }
    const where = serviceSmsAdExclusion(source.phone);
    try { assert.equal(await advertisingPhone(db, source.phone), null, "removing the lead must not re-enable advertising use"); }
    finally { await db.serviceSmsAdExclusion.deleteMany({ where }); }
  }
});

test("sender-scoped SMS STOP persists across a new checkbox and only a later START clears it", async () => {
  const to = "+18055550142", from = "+18055550141";
  const senderBefore = process.env.TWILIO_FROM_NUMBER, serviceBefore = process.env.TWILIO_MESSAGING_SERVICE_SID;
  process.env.TWILIO_FROM_NUMBER = to;
  delete process.env.TWILIO_MESSAGING_SERVICE_SID;
  const sids: string[] = [];
  const add = async (body: string, offset: number, channel = "sms", to_number = to, optOutType?: string) => {
    const message_sid = "e2e-" + randomUUID();
    sids.push(message_sid);
    await db.twilioMessage.create({ data: { message_sid, direction: "in", status: "received", from_number: from, to_number, body,
      raw_payload: { channel, ...(optOutType ? { optOutType } : {}) }, sent_at: new Date(1700000000000 + offset) } });
  };
  try {
    assert.equal(await websiteServiceSmsBlocked(from), false);
    await add("\r\n STOP \t", 100);
    assert.equal(await websiteServiceSmsBlocked(from), true);
    await add("start", 200, "whatsapp");
    await add("start", 300, "sms", "+18055550143");
    await add("help", 350);
    assert.equal(await websiteServiceSmsBlocked(from), true);
    await add("UNSTOP", 400);
    assert.equal(await websiteServiceSmsBlocked(from), false);
    await add("custom stop", 500, "sms", to, "STOP");
    assert.equal(await websiteServiceSmsBlocked(from), true);
  } finally {
    await db.twilioMessage.deleteMany({ where: { message_sid: { in: sids } } });
    if (senderBefore === undefined) delete process.env.TWILIO_FROM_NUMBER; else process.env.TWILIO_FROM_NUMBER = senderBefore;
    if (serviceBefore === undefined) delete process.env.TWILIO_MESSAGING_SERVICE_SID; else process.env.TWILIO_MESSAGING_SERVICE_SID = serviceBefore;
  }
});

test("verified website welcome honors STOP and existing settings, confirms the program once using intercepted Twilio", async () => {
  const phone = "+18055550147", sender = "+18055550148";
  const leadId = randomUUID(), sid = "e2e-" + randomUUID(), inbound = "e2e-" + randomUUID();
  const originalFetch = globalThis.fetch;
  const config: Record<string, string> = { TWILIO_ACCOUNT_SID: "AC_fixture", TWILIO_AUTH_TOKEN: "fixture", TWILIO_FROM_NUMBER: sender, TWILIO_MESSAGING_SERVICE_SID: "", LEAD_WELCOME_SMS_ENABLED: "true" };
  const originalConfig = Object.fromEntries(Object.keys(config).map(key => [key, process.env[key]]));
  Object.assign(process.env, config);
  const outgoing: URLSearchParams[] = [];
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), "https://api.twilio.com/2010-04-01/Accounts/AC_fixture/Messages.json");
    const form = new URLSearchParams(String(init?.body));
    outgoing.push(form);
    return Response.json({ sid, status: "queued", from: sender, to: phone });
  };
  const call = (consent: boolean) => sendLeadFirstTouch({ leadId, name: "Fixture", phone, channel: "website", websiteServiceReceipt: consent, smsConsent: consent });
  try {
    await call(false);
    assert.equal(outgoing.length, 0);
    await db.twilioMessage.create({ data: { message_sid: inbound, direction: "in", status: "received", from_number: phone, to_number: sender, body: "STOP", raw_payload: { channel: "sms" } } });
    assert.equal((await call(true)).status, "opted_out");
    assert.equal(outgoing.length, 0);
    await db.twilioMessage.delete({ where: { message_sid: inbound } });
    assert.equal((await call(true)).status, "sent");
    assert.equal((await call(true)).status, "already_sent");
    assert.equal(outgoing.length, 1);
    assert.equal(outgoing[0].get("To"), phone);
    assert.equal(outgoing[0].get("From"), sender);
    const body = outgoing[0].get("Body")!;
    for (const required of ["Rolan Pro", "request", "frequency varies", "rates may apply", "STOP", "HELP"]) assert.ok(body.includes(required));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalConfig)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await db.twilioMessage.deleteMany({ where: { message_sid: { in: [sid, inbound] } } });
    await db.activityLog.deleteMany({ where: { entity_id: leadId } });
    await db.notification.deleteMany({ where: { entity_id: leadId } });
  }
});

test("queued Customer Match ADD is rebuilt with eligible email when its phone becomes service-only", async () => {
  const key = { setting_key: "default" }, phone = "+18055550149";
  const fields = { upload_enabled: true, validate_only: true, customer_match_enabled: true, customer_match_terms_accepted: true, customer_match_user_list_id: true, conversion_owner_customer_id: true } as const;
  const original = await db.googleAdsIntegrationSetting.findUnique({ where: key, select: fields });
  const settings = { upload_enabled: true, validate_only: true, customer_match_enabled: true, customer_match_terms_accepted: true, customer_match_user_list_id: "10001", conversion_owner_customer_id: "1000000001" };
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw Error("No Google request is permitted in this fixture"); };
  let leadId: string | undefined;
  try {
    await db.googleAdsIntegrationSetting.upsert({ where: key, create: { ...key, ...settings }, update: settings });
    const stage = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "NEW_LEAD" } });
    const lead = await db.lead.create({ data: { name: "Audience fixture", email: "service@example.invalid", phone, pipeline_status_id: stage.pipeline_status_id } });
    leadId = lead.lead_id;
    await db.consentSnapshot.create({ data: { lead_id: leadId, ad_user_data: "GRANTED", ad_personalization: "GRANTED", audience_marketing_eligible: true } });
    const { membership } = await db.$transaction(tx => setCustomerMatchMembershipDesiredState(tx, { subjectType: "lead", subjectId: lead.lead_id, desiredState: "ACTIVE" }));
    await db.serviceSmsAdExclusion.create({ data: serviceSmsAdExclusion(phone) });
    assert.equal((await processNextCustomerMatchUpload()).status, "suppressed");
    const jobs = await db.customerMatchOutbox.findMany({ where: { customer_match_membership_id: membership.customer_match_membership_id } });
    assert.equal(jobs.length, 2);
    const replacement = jobs.find(job => job.processing_status === "queued");
    assert.ok(replacement);
    assert.deepEqual(Object.keys((replacement.identifier_snapshot as any[])[0]), ["emailAddress"]);
    assert.equal((replacement.identifier_snapshot as any[]).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
    if (leadId) {
      await db.customerMatchMembership.deleteMany({ where: { subject_id: leadId } });
      await db.consentSnapshot.deleteMany({ where: { lead_id: leadId } });
      await db.lead.delete({ where: { lead_id: leadId } });
    }
    await db.serviceSmsAdExclusion.deleteMany({ where: serviceSmsAdExclusion(phone) });
    if (original) await db.googleAdsIntegrationSetting.update({ where: key, data: original });
    else await db.googleAdsIntegrationSetting.deleteMany({ where: key });
  }
});
