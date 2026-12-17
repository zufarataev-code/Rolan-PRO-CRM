/** Disposable local/CI data only. No CallRail or Google requests are made. */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, test } from "node:test";
import { Prisma, PrismaClient } from "@prisma/client";
import { assertSafeE2eTarget, assertServerUsesTestDatabase } from "./guard";
import { reconcileLegacyGoogleAdsOutcomes } from "../src/features/google-ads/legacy-outcomes";
import { onProposalSent } from "../src/features/core/events";
import { closeSaleIfReady } from "../src/features/sales/close-sale";
import { prisma as runtimeDb } from "../src/lib/db";
import { reconcileResidentialPhones, residentialReport } from "../src/features/google-ads/residential-delivery";
import { RESIDENTIAL as R } from "../src/features/google-ads/residential-phone";
import { processNextConversionUpload } from "../src/features/google-ads/data-manager";

const base = process.env.E2E_BASE_URL || "http://127.0.0.1:3000";
assertSafeE2eTarget(base);
const db = new PrismaClient();
const company = process.env.CALLRAIL_COMPANY_ID!;
const key = process.env.CALLRAIL_WEBHOOK_SIGNING_KEY!;
const tag = String(Date.now());
const ids: string[] = [];
const dealIds: string[] = [];
const clientIds: string[] = [];
let cookie = "";
let originalWorkspace: Prisma.JsonValue | null = null;
let originalSettings: any = null;
let snapshotReady = false;
function fixture(id: string, phone = "+12025550123") {
  return { id: `${tag}-${id}`, company_id: company, direction: "inbound", start_time: new Date().toISOString(), duration: 75, answered: true, customer_phone_number: phone, customer_name: "Offline CallRail fixture", source_name: "Google Ads", gclid: `offline-${tag}` };
}
async function send(body: unknown, signature?: string) {
  const raw = JSON.stringify(body);
  const response = await fetch(base + "/api/webhooks/callrail", { method: "POST", headers: { "content-type": "application/json", signature: signature ?? createHmac("sha1", key).update(raw).digest("base64") }, body: raw });
  return { status: response.status, body: await response.json() };
}
before(async () => {
  await assertServerUsesTestDatabase(base, db);
  assert.ok(company && key, "CallRail fixture configuration must be present on both test process and server");
  await db.user.updateMany({ where: { email: "owner@rolanpro.local" }, data: { must_change_password: false } });
  originalWorkspace = (await db.legacyWorkspace.findUnique({ where: { workspace_id: "primary" } }))?.payload ?? null;
  originalSettings = await db.googleAdsIntegrationSetting.findUnique({ where: { setting_key: "default" } });
  const login = await fetch(base + "/api/v1/auth/login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "owner@rolanpro.local", password: process.env.E2E_SEED_PASSWORD || "ChangeMe123!" }) });
  assert.equal(login.status, 200);
  cookie = login.headers.get("set-cookie")!.split(";")[0];
  snapshotReady = true;
});
after(async () => {
  try {
  if (!snapshotReady) return;
  await db.conversionUploadOutbox.deleteMany({ where: { conversion_event: { lead_id: { in: ids } } } });
  await db.conversionEvent.deleteMany({ where: { lead_id: { in: ids } } });
  await db.activityLog.deleteMany({ where: { entity_id: { in: [...ids, ...dealIds] } } });
  await db.followUp.deleteMany({ where: { deal_id: { in: dealIds } } });
  await db.deal.deleteMany({ where: { deal_id: { in: dealIds } } });
  await db.client.deleteMany({ where: { client_id: { in: clientIds } } });
  await db.acquisitionTouchpoint.deleteMany({ where: { lead_id: { in: ids } } });
  await db.consentSnapshot.deleteMany({ where: { lead_id: { in: ids } } });
  await db.lead.deleteMany({ where: { lead_id: { in: ids } } });
  if (originalWorkspace) await db.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: originalWorkspace as Prisma.InputJsonValue, revision: { increment: 1 } } });
  else await db.legacyWorkspace.deleteMany({ where: { workspace_id: "primary" } });
  if (originalSettings) {
    const { setting_key: _key, created_at: _created, updated_at: _updated, qualification_rules, audience_rules, ...settings } = originalSettings;
    await db.googleAdsIntegrationSetting.update({ where: { setting_key: "default" }, data: { ...settings, qualification_rules: qualification_rules ?? Prisma.DbNull, audience_rules: audience_rules ?? Prisma.DbNull } });
  } else await db.googleAdsIntegrationSetting.deleteMany({ where: { setting_key: "default" } });
  } finally {
    await db.$disconnect();
    await runtimeDb.$disconnect();
  }
});
test("signed calls deduplicate concurrently, preserve original source, and create no qualification", async () => {
  const settings = { conversion_owner_customer_id: "900000002", qualified_lead_action_id: "100", converted_lead_action_id: "101", qualification_rules: { pipeline_status_code: "PROPOSAL_SENT" }, upload_enabled: false, validate_only: true };
  await db.googleAdsIntegrationSetting.upsert({ where: { setting_key: "default" }, create: { setting_key: "default", ...settings }, update: settings });
  const firstCall = fixture("first");
  const call = { ...firstCall, id: undefined, call_id: firstCall.id, answered: null, duration: 64, call_type: "missed", spam: true };
  assert.equal((await send(call, "invalid")).status, 401);
  assert.equal((await send({ ...call, company_id: "another" })).status, 403);
  assert.equal((await send({ ...call, direction: "outbound" })).body.ignored, true);
  const results = await Promise.all([send(call), send(call)]);
  for (const result of results) assert.equal(result.status, 200);
  const leadId = results[0].body.lead_id;
  ids.push(leadId);
  const aliasRepeat = await send({ ...call, call_id: undefined, resource_id: firstCall.id });
  assert.equal(aliasRepeat.body.lead_id, leadId);
  assert.equal(aliasRepeat.body.duplicate, true);
  const missed = await db.lead.findUniqueOrThrow({ where: { lead_id: leadId }, include: { pipeline_status: true } });
  assert.equal(missed.pipeline_status.status_code, "NEW_LEAD");
  assert.match(missed.notes!, /CallRail пометил как спам/);
  const receipt = await db.activityLog.findFirstOrThrow({ where: { entity_id: leadId, action_key: "integration.callrail.call" } });
  assert.equal((receipt.metadata as Record<string, unknown>).answered, null);
  const enriched = await fetch(base + "/api/v1/leads/" + leadId, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ name: "Enriched offline caller", email: "caller@example.invalid" }) });
  assert.equal(enriched.status, 200);
  assert.equal(await db.conversionEvent.count({ where: { lead_id: leadId } }), 0, "contact enrichment alone is not qualification");
  assert.equal(results[1].body.lead_id, leadId);
  assert.equal(results.filter(item => item.body.duplicate).length, 1);
  const second = await send(fixture("repeat"));
  assert.equal(second.body.lead_id, leadId);
  assert.equal(second.body.created, false);
  assert.equal(await db.activityLog.count({ where: { entity_id: leadId, action_key: "integration.callrail.call" } }), 2);
  assert.equal(await db.acquisitionTouchpoint.count({ where: { lead_id: leadId } }), 1);
  assert.equal((await db.consentSnapshot.findFirst({ where: { lead_id: leadId } }))?.ad_user_data, "UNKNOWN");
  assert.equal(await db.conversionEvent.count({ where: { lead_id: leadId } }), 0);
  const contacted = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "CONTACTED" } });
  const initialProject = { id: `callrail-${tag}`, canonicalLeadId: leadId };
  await db.legacyWorkspace.upsert({ where: { workspace_id: "primary" }, create: { workspace_id: "primary", payload: { orders: [initialProject] }, revision: 1 }, update: { payload: { orders: [initialProject] }, revision: { increment: 1 } } });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal(await db.conversionEvent.count({ where: { lead_id: leadId } }), 0, "an enriched linked project without a sent proposal remains unqualified");
  await db.lead.update({ where: { lead_id: leadId }, data: { pipeline_status_id: contacted.pipeline_status_id } });
  assert.equal((await send(fixture("handled-repeat"))).body.lead_id, leadId, "handled callers retain their original project and attribution");
  const status = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "NEW_LEAD" } });
  const existing = await db.lead.create({ data: { name: "Existing website fixture", phone: "(202) 555-0199", source: "website", notes: "Preserve staff notes", pipeline_status_id: status.pipeline_status_id } });
  ids.push(existing.lead_id);
  const reused = await send(fixture("website", "+12025550199"));
  assert.equal(reused.body.lead_id, existing.lead_id);
  const unchanged = await db.lead.findUniqueOrThrow({ where: { lead_id: existing.lead_id } });
  assert.equal(unchanged.source, "website");
  assert.equal(unchanged.notes, existing.notes);
  assert.equal(await db.acquisitionTouchpoint.count({ where: { lead_id: existing.lead_id } }), 0);
  assert.equal(await db.consentSnapshot.count({ where: { lead_id: existing.lead_id } }), 0);
  const shared = await db.lead.create({ data: { name: "Shared phone fixture", phone: "+12025550199", source: "website", pipeline_status_id: status.pipeline_status_id } });
  ids.push(shared.lead_id);
  const review = await send(fixture("shared", "+12025550199"));
  ids.push(review.body.lead_id);
  assert.notEqual(review.body.lead_id, existing.lead_id);
  assert.notEqual(review.body.lead_id, shared.lead_id);
  assert.equal((await send(fixture("shared-repeat", "+12025550199"))).body.lead_id, review.body.lead_id);
  assert.match((await db.lead.findUniqueOrThrow({ where: { lead_id: review.body.lead_id } })).notes!, /Общий номер/);
  assert.equal(await db.acquisitionTouchpoint.count({ where: { lead_id: review.body.lead_id } }), 0, "unresolved shared identity cannot claim a new ad click");
  const lost = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "CLOSED_LOST" } });
  await db.lead.update({ where: { lead_id: review.body.lead_id }, data: { pipeline_status_id: lost.pipeline_status_id } });
  const nextReview = await send(fixture("resolved-review", "+12025550199"));
  ids.push(nextReview.body.lead_id);
  assert.notEqual(nextReview.body.lead_id, review.body.lead_id, "dismissed review does not swallow future calls");
  const dismissed = await db.lead.create({ data: { name: "Dismissed fixture", phone: "+12025550188", source: "website", pipeline_status_id: status.pipeline_status_id } });
  ids.push(dismissed.lead_id);
  const dismissedResponse = await fetch(base + "/api/v1/leads/" + dismissed.lead_id, { method: "PATCH", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ pipeline_status_code: "CLOSED_LOST", expected_status_codes: ["NEW_LEAD"], stage_reason: "Fixture enquiry no longer needed" }) });
  assert.equal(dismissedResponse.status, 200);
  assert.equal((await db.lead.findUniqueOrThrow({ where: { lead_id: dismissed.lead_id }, include: { pipeline_status: true } })).pipeline_status.status_code, "CLOSED_LOST");
  const renewed = await send(fixture("renewed-enquiry", "+12025550188"));
  ids.push(renewed.body.lead_id);
  assert.notEqual(renewed.body.lead_id, dismissed.lead_id, "a dismissed enquiry without a project leaves a fresh call visible");
  const list = await fetch(base + "/api/v1/leads", { headers: { cookie } });
  const items = (await list.json()).data.items;
  assert.equal(items.find((lead: any) => lead.lead_id === leadId).callrail_calls.length, 3);
  assert.equal(items.find((lead: any) => lead.lead_id === leadId).source, "callrail");
  const at = new Date().toISOString();
  const order = { id: `callrail-${tag}`, canonicalLeadId: leadId, timeline: [{ key: "proposal_sent", at }], depositReceived: false, paid: 0, projectEstimateSnapshot: { revenue: 1000 } };
  await db.legacyWorkspace.upsert({ where: { workspace_id: "primary" }, create: { workspace_id: "primary", payload: { orders: [order] }, revision: 1 }, update: { payload: { orders: [order] }, revision: { increment: 1 } } });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  const qualified = await db.conversionEvent.findFirstOrThrow({ where: { lead_id: leadId, event_type: "qualified_lead" } });
  assert.equal(qualified.event_source, "PHONE");
  order.depositReceived = true; order.paid = 100; order.timeline.push({ key: "accepted_by_payment", at });
  await db.legacyWorkspace.update({ where: { workspace_id: "primary" }, data: { payload: { orders: [order] }, revision: { increment: 1 } } });
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  assert.equal((await reconcileLegacyGoogleAdsOutcomes()).failed, 0);
  const events = await db.conversionEvent.findMany({ where: { lead_id: leadId } });
  assert.equal(events.length, 2);
  assert.ok(events.every(event => event.event_source === "PHONE" && event.attribution_touchpoint_id === qualified.attribution_touchpoint_id));
  assert.equal(await db.conversionUploadOutbox.count({ where: { conversion_event_id: { in: events.map(event => event.conversion_event_id) } } }), 2);
  // The real proposal/payment producers run before the legacy reconciler in the
  // active UI. Their first immutable events must already have PHONE as source.
  const nativeCall = await send(fixture("native-producers", "+12025550177"));
  ids.push(nativeCall.body.lead_id);
  const owner = await db.user.findUniqueOrThrow({ where: { email: "owner@rolanpro.local" } });
  const point = await db.acquisitionTouchpoint.findFirstOrThrow({ where: { lead_id: nativeCall.body.lead_id } });
  const client = await db.client.create({ data: { name: "Offline CallRail native fixture" } });
  clientIds.push(client.client_id);
  const deal = await db.deal.create({ data: { title: "Offline CallRail native fixture", lead_id: nativeCall.body.lead_id, client_id: client.client_id, attribution_touchpoint_id: point.acquisition_touchpoint_id, pipeline_status_id: status.pipeline_status_id, legacy_order_id: `native-callrail-${tag}` } });
  dealIds.push(deal.deal_id);
  const proposal = await db.proposal.create({ data: { deal_id: deal.deal_id, client_id: client.client_id, created_by: owner.user_id, title: "Offline fixture", access_token: `offline-callrail-${tag}`, selected_total_amount: 1000 } });
  await db.$transaction(tx => onProposalSent(tx, { actorUserId: owner.user_id, proposalId: proposal.proposal_id, dealId: deal.deal_id, leadId: nativeCall.body.lead_id }));
  assert.equal((await db.conversionEvent.findFirstOrThrow({ where: { lead_id: nativeCall.body.lead_id, event_type: "qualified_lead" } })).event_source, "PHONE");
  await db.agreement.create({ data: { proposal_id: proposal.proposal_id, status: "signed", signed_at: new Date(), accepted_terms: true } });
  await db.deposit.create({ data: { proposal_id: proposal.proposal_id, status: "paid", paid_at: new Date(), amount: 100 } });
  const closed = await closeSaleIfReady({ proposalId: proposal.proposal_id, actorUserId: owner.user_id });
  assert.ok(closed);
  assert.equal(closed.ready, true);
  const replayed = await closeSaleIfReady({ proposalId: proposal.proposal_id, actorUserId: owner.user_id });
  assert.ok(replayed);
  assert.equal(replayed.ready, true);
  const synchronous = await db.conversionEvent.findMany({ where: { lead_id: nativeCall.body.lead_id } });
  assert.equal(synchronous.length, 2);
  assert.ok(synchronous.every(event => event.event_source === "PHONE" && event.attribution_touchpoint_id === point.acquisition_touchpoint_id));
});

test("missed calls, callback retries and office confirmation count the original inquiry once", async () => {
  const endpoint = base + "/api/v1/integrations/callrail/recovery";
  assert.equal((await fetch(endpoint)).status, 401);
  async function report() {
    const response = await fetch(endpoint, { headers: { cookie } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control") ?? "", /no-store/);
    const { data } = await response.json();
    assert.doesNotMatch(JSON.stringify(data), /offline-|1202555|gclid|call_key|lead_id/);
    return data;
  }
  async function mark(leadId: string, contact_tag: string | null) {
    const res = await fetch(base + "/api/v1/leads/" + leadId, { method: "PATCH",
      headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ contact_tag }) });
    assert.equal(res.status, 200);
  }
  const before = await report();
  const missed = { ...fixture("missed", "+12025550163"), start_time: new Date(Date.now() - 600000).toISOString(),
    first_call: true, tracker_id: "534634234", call_type: "missed", duration: 12, answered: false };
  const callback = { ...fixture("callback", missed.customer_phone_number), direction: "outbound", call_type: "outbound",
    start_time: new Date(Date.now() - 180000).toISOString(), answered: true, voicemail: false, gclid: "ignore-outbound" };
  const first = await send(missed);
  assert.equal(first.body.created, true);
  const id = first.body.lead_id;
  ids.push(id);
  const original = await db.lead.findUniqueOrThrow({ where: { lead_id: id }, include: { consent_snapshots: true, acquisition_touchpoints: true } });
  assert.equal((await send(callback, "invalid")).status, 401);
  assert.equal((await send({ ...callback, company_id: "other" })).status, 403);
  assert.equal((await send({ ...callback, customer_phone_number: "withheld" })).body.ignored, true);
  assert.equal((await send({ ...callback, start_time: missed.start_time })).body.ignored, true);
  assert.equal((await send({ ...callback, id: tag + "-voicemail", voicemail: true })).body.lead_id, id);
  assert.equal((await send({ ...callback, id: tag + "-failed", answered: false })).body.lead_id, id);
  const concurrent = await Promise.all([send(callback), send(callback)]);
  assert.equal(concurrent.filter(r => r.body.duplicate === true).length, 1);
  assert.ok(concurrent.every(r => r.body.created === false));
  const callbacks = await db.activityLog.findMany({ where: { entity_id: id, action_key: "integration.callrail.callback" } });
  assert.equal(callbacks.length, 3);
  assert.doesNotMatch(JSON.stringify(callbacks), /ignore-outbound|1202555|customer_name|gclid|tracking_phone_number/);
  assert.deepEqual(await db.lead.findUniqueOrThrow({ where: { lead_id: id }, include: { consent_snapshots: true, acquisition_touchpoints: true } }), original);
  const attempts = await report();
  assert.equal(attempts.confirmed_contacts, before.confirmed_contacts);
  assert.equal(attempts.callback_attempts, before.callback_attempts + 3);
  assert.equal(attempts.missed_inquiries, before.missed_inquiries + 1);
  await mark(id, "REACHED");
  await mark(id, "REACHED");
  const repeat = await send({ ...callback, id: tag + "-callback-repeat" });
  assert.equal(repeat.body.lead_id, id);
  assert.equal(repeat.body.duplicate, false);
  const result = await report();
  assert.equal(result.callback_attempts, before.callback_attempts + 4);
  assert.equal(result.confirmed_contacts, before.confirmed_contacts + 1);
  assert.equal(result.paid_website_candidates, before.paid_website_candidates + 1);
  assert.equal(await db.conversionEvent.count({ where: { lead_id: id } }), 0);
  assert.equal(await db.conversionUploadOutbox.count({ where: { conversion_event: { lead_id: id } } }), 0);
  await mark(id, null);
  assert.equal((await report()).confirmed_contacts, before.confirmed_contacts);
  await mark(id, "REACHED");
  assert.equal((await report()).confirmed_contacts, before.confirmed_contacts + 1);

  const lost = await db.pipelineStatus.findUniqueOrThrow({ where: { status_code: "CLOSED_LOST" } });
  await db.lead.update({ where: { lead_id: id }, data: { pipeline_status_id: lost.pipeline_status_id } });
  assert.equal((await report()).confirmed_contacts, before.confirmed_contacts + 1, "later loss keeps the genuine conversation");
  const otherPhone = "+12025550164";
  // A long call has just finished. Its post-call arrives before the delayed inbound.
  const early = { ...callback, id: tag + "-early", customer_phone_number: otherPhone,
    start_time: new Date(Date.now() - 36 * 60_000).toISOString(), duration: 35 * 60 };
  assert.equal((await send(early)).body.pending, true);
  assert.equal((await send(early)).body.duplicate, true);
  assert.equal(await db.lead.count({ where: { phone: otherPhone } }), 0);
  const delayed = await send({ ...missed, id: tag + "-delayed", tracker_id: "direct", customer_phone_number: otherPhone,
    start_time: new Date(Date.now() - 40 * 60_000).toISOString() });
  ids.push(delayed.body.lead_id);
  assert.equal((await send(early)).body.duplicate, true);
  assert.equal(await db.activityLog.count({ where: { action_key: "integration.callrail.callback", entity_id: delayed.body.lead_id } }), 1);
  await mark(delayed.body.lead_id, "REACHED");
  assert.equal((await report()).paid_website_candidates, before.paid_website_candidates + 1, "dedicated line is not a website conversion");

  const expired = await send({ ...missed, id: tag + "-expired", customer_phone_number: "+12025550166",
    start_time: new Date(Date.now() - 31 * 86400_000).toISOString() });
  ids.push(expired.body.lead_id);
  await mark(expired.body.lead_id, "REACHED");
  assert.equal((await report()).expired_unconfirmed, before.expired_unconfirmed + 1);
  const firstTag = await db.activityLog.findFirstOrThrow({ where: { entity_id: expired.body.lead_id,
    metadata: { path: ["contact_tag"], equals: "REACHED" } } });
  await db.activityLog.update({ where: { activity_id: firstTag.activity_id },
    data: { created_at: new Date(Date.now() - 29 * 86400_000) } });
  assert.equal((await report()).expired_unconfirmed, before.expired_unconfirmed);
  await mark(expired.body.lead_id, null);
  await mark(expired.body.lead_id, "REACHED");
  assert.equal((await report()).expired_unconfirmed, before.expired_unconfirmed + 1, "corrected tag cannot reuse an earlier confirmation");
  assert.equal((await send({ ...callback, id: tag + "-stale", customer_phone_number: "+12025550167",
    start_time: new Date(Date.now() - 35 * 60_000).toISOString() })).body.ignored, true);
  const orphan = { ...callback, id: tag + "-orphan", customer_phone_number: "+12025550167" };
  assert.equal((await send(orphan)).body.pending, true);
  const waiting = { action_key: "integration.callrail.awaiting_inbound", entity_type: "callrail_pending",
    metadata: { path: ["call_key"], equals: company + ":" + orphan.id } };
  const transient = await db.activityLog.findFirstOrThrow({ where: waiting });
  assert.doesNotMatch(JSON.stringify(transient), /1202555|ignore-outbound/);
  await db.activityLog.update({ where: { activity_id: transient.activity_id }, data: { created_at: new Date(Date.now() - 31 * 60_000) } });
  const ordinary = await send({ ...missed, id: tag + "-ordinary", customer_phone_number: "+12025550165" });
  ids.push(ordinary.body.lead_id);
  assert.equal(await db.activityLog.count({ where: waiting }), 0, "expired temporary receipt was purged");
  await mark(ordinary.body.lead_id, "REACHED");
  assert.equal((await report()).paid_website_candidates, before.paid_website_candidates + 2, "ordinary phone confirmed by staff");
  const form = await db.lead.create({ data: { name: "Offline form duplicate", source: "website", phone: "(202) 555-0165", pipeline_status_id: original.pipeline_status_id } });
  ids.push(form.lead_id);
  assert.equal((await send({ ...callback, id: tag + "-shared-callback", customer_phone_number: "+12025550165" })).body.ignored, true);
  assert.equal((await report()).paid_website_candidates, before.paid_website_candidates + 1);
});

test("Residential recovers one original inquiry and rechecks form overlap before delivery", async t => {
  const days = 86400_000;
  const since = new Date(Date.now() - 3 * days);
  const confirmed = new Date(Date.now() - 2 * days);
  const owner = await db.user.findUniqueOrThrow({ where: { email: "owner@rolanpro.local" } });
  const settings = { conversion_owner_customer_id: R.account, qualified_lead_action_id: "100", converted_lead_action_id: "101", upload_enabled: true, validate_only: true };
  await db.googleAdsIntegrationSetting.upsert({ where: { setting_key: "default" }, create: { setting_key: "default", ...settings }, update: settings });
  const make = async (id: string, phone: string, missed: boolean, sharedClick?: string, keyName = "gclid") => {
    const gclid = sharedClick || "offline-phone-" + id + tag;
    const call = { ...fixture(id, phone), gclid: keyName === "gclid" ? gclid : undefined, start_time: since.toISOString(), duration: missed ? 10 : 120,
      call_type: missed ? "missed" : "answered", answered: !missed, first_call: true, tracker_id: R.pool,
      landing_page_url: "https://rolan-pro.com/?google_ads_customer_id=" + R.account + "&campaign_id=" + R.campaign + "&" + keyName + "=" + gclid };
    const response = await send(call);
    assert.equal(response.status, 200);
    const leadId = response.body.lead_id;
    ids.push(leadId);
    assert.equal((await send(call)).body.duplicate, true);
    const lead = await db.lead.update({ where: { lead_id: leadId }, data: { contact_tag: "REACHED" } });
    await db.activityLog.create({ data: { entity_id: leadId, entity_type: "lead", actor_user_id: owner.user_id,
      action_key: "lead.contact_tag_changed", created_at: confirmed, message: "Offline outcome", metadata: { contact_tag: "REACHED" } } });
    return lead;
  };
  const first = await make("missed-residential", "+12025550171", true);
  const answering = await make("answered-residential", "+12025550172", false);
  const newForm = async (phone: string) => {
    const form = await db.lead.create({ data: { source: "website", name: "Offline duplicate form", phone, pipeline_status_id: first.pipeline_status_id } });
    ids.push(form.lead_id);
    return form.lead_id;
  };
  const earlier = await newForm("(202) 555-0173");
  assert.equal((await make("form-first", "+12025550173", false)).lead_id, earlier);
  await make("shared-1", "+12025550174", false, "offline-same-" + tag);
  await make("shared-2", "+12025550175", true, "offline-same-" + tag);
  await make("shared-3", "+12025550177", false, "offline-braid-" + tag, "gbraid");
  await make("shared-4", "+12025550178", true, "offline-braid-" + tag, "gbraid");
  const denied = await make("withdrawal", "+12025550176", false);
  const oldClient = await make("existing-legacy", "+12025550179", false);
  const sharedClient = await make("other-legacy-project", "+12025550180", false);
  await make("unlinked-legacy", "+12025550181", false);
  const createdAt = new Date(+since + 3600_000).toISOString();
  const clients = [
    { id: "self", phone: "(202) 555-0171", createdAt },
    { id: "preexisting", phone: "202.555.0179", createdAt: new Date(+since - days).toISOString() },
    { id: "shared", phone: "1 (202) 555-0180", createdAt },
    { id: "unlinked", phone: "2025550181", createdAt },
  ];
  const orders = [
    { id: "new", clientId: "self", canonicalLeadId: first.lead_id },
    { id: "old", clientId: "preexisting", canonicalLeadId: oldClient.lead_id },
    { id: "shared", clientId: "shared", canonicalLeadId: sharedClient.lead_id },
  ];
  const archivedOrders = [{ id: "another", clientId: "shared", canonicalLeadId: first.lead_id }];
  const workspace = async () => {
    const payload = { clients, orders, archivedOrders };
    await db.legacyWorkspace.upsert({ where: { workspace_id: "primary" }, create: { workspace_id: "primary", payload },
      update: { payload, revision: { increment: 1 } } });
  };
  await workspace();
  await db.consentSnapshot.create({ data: { lead_id: denied.lead_id, ad_user_data: "DENIED", effective_at: new Date(Date.now() - 1000) } });
  const stages = await db.consentSnapshot.findMany({ where: { lead_id: { in: ids }, source: "callrail" } });
  await db.consentSnapshot.updateMany({ where: { consent_snapshot_id: { in: stages.map(s => s.consent_snapshot_id) } }, data: { effective_at: since } });
  const poolBefore = await residentialReport(new Date());
  assert.equal(poolBefore.recovered, 1);
  assert.equal(poolBefore.answered, 1);
  const query = { where: { action_id: R.action } };
  // The denial for the third eligible record happens later than this boundary.
  assert.equal((await residentialReport(new Date(+confirmed + days - 1))).settling, 3);
  assert.equal((await residentialReport(new Date(+confirmed + days))).settling, 0);
  await reconcileResidentialPhones(new Date(+confirmed + days - 1000));
  assert.equal(await db.conversionUploadOutbox.count(query), 0);
  await Promise.all([reconcileResidentialPhones(), reconcileResidentialPhones()]);
  assert.equal(await db.conversionUploadOutbox.count(query), 2);
  // This suite also exercises live proposal and sale producers. Keep those
  // separate fixture rows out of this worker pass.
  await db.conversionUploadOutbox.updateMany({ ...query, data: { next_retry_at: since } });
  clients.push({ id: "late", phone: "202-555-0172", createdAt });
  await workspace();
  assert.equal((await residentialReport(new Date())).answered, 0, "workspace changed before upload");
  clients.pop();
  await workspace();
  assert.equal((await residentialReport(new Date())).answered, 1);
  await newForm("202-555-0172");
  const saved = [ "GOOGLE_ADS_OAUTH_REFRESH_TOKEN", "GOOGLE_ADS_OAUTH_CLIENT_ID", "GOOGLE_ADS_OAUTH_CLIENT_SECRET" ];
  for (const name of saved) {
    const old = process.env[name];
    process.env[name] = "offline";
    t.after(() => { if (old === undefined) delete process.env[name]; else process.env[name] = old; });
  }
  const sent: any[] = [];
  t.mock.method(globalThis, "fetch", async (url: string | URL, init: RequestInit) => {
    if (String(url) === "https://oauth2.googleapis.com/token") return Response.json({ access_token: "offline", expires_in: 3600 });
    assert.equal(String(url), "https://datamanager.googleapis.com/v1/events:ingest");
    sent.push(JSON.parse(String(init.body)));
    return Response.json({ requestId: "offline" });
  });
  const delivery = [await processNextConversionUpload(), await processNextConversionUpload()];
  assert.deepEqual(delivery.map(d => d.status).sort(), ["suppressed", "validated"]);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].validateOnly, true);
  assert.equal(sent[0].destinations[0].productDestinationId, R.action);
  assert.equal(sent[0].events[0].eventSource, "PHONE");
  assert.equal(sent[0].events[0].transactionId, "crm-phone-" + first.lead_id);
  assert.equal(sent[0].events[0].eventTimestamp, confirmed.toISOString());
  assert.deepEqual(sent[0].events[0].adIdentifiers, { gclid: "offline-phone-missed-residential" + tag });
  assert.doesNotMatch(JSON.stringify(sent), /userData|phoneNumber|emailAddress|1202555|conversionValue|currency|residential_proof/);
  assert.equal(sent[0].events[0].consent.adUserData, "CONSENT_STATUS_UNSPECIFIED");
  const transaction = { transaction_id: "crm-phone-" + first.lead_id };
  await db.conversionUploadOutbox.updateMany({ where: transaction, data: {
    processing_status: "submitting", updated_at: since } });
  await reconcileResidentialPhones();
  assert.equal((await db.conversionUploadOutbox.findFirstOrThrow({ where: transaction })).processing_status, "needs_operator_action");
  assert.equal(sent.length, 1);
  assert.equal((await db.conversionUploadOutbox.findFirstOrThrow({ where: { transaction_id: "crm-phone-" + answering.lead_id } })).processing_status, "suppressed");
  await reconcileResidentialPhones();
  assert.equal(await db.conversionUploadOutbox.count(query), 2);
});
