import assert from "node:assert/strict";
import test from "node:test";
import { NextRequest } from "next/server";
import { POST } from "../../../app/api/v1/integrations/google-ads/project/route";
import { hashIntegrationKey } from "@/features/integrations/api-keys";
import { PREVIEW_COOKIE } from "@/lib/auth/preview";
import { createSessionToken, sessionCredentialFingerprint } from "@/lib/auth/session";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { googleAdsDate } from "./campaign-report";
import { ensureClosedWonConversion } from "./conversion-events";
import { processNextConversionUpload } from "./data-manager";
import { legacyGoogleAdsSale } from "./legacy-outcomes";
import { confirmPaidImport, paidImportFacts } from "./paid-import";
import { clearGoogleAccessTokenCache } from "./oauth";

function fixture() {
  const at = new Date(Date.now() - 4 * 86400_000);
  const recordedAt = new Date(+at + 86400_000).toISOString();
  const payment = { id: "receipt", amount: 123, date: googleAdsDate(at), recordedAt, recordedBy: "owner" };
  const order = {
    id: "job", canonicalLeadId: "11111111-1111-4111-8111-111111111111", quickProjectImportedCompleted: true,
    status: "completed", depositReceived: true, paid: 123, payments: [payment], projectEstimateApprovedAt: recordedAt,
    projectEstimateSnapshot: { approvedAt: recordedAt, revenue: 123 }, timeline: [{ key: "payment_received", at: null }],
    kpOnline: { depositStatus: "pending" }, kpDepositSync: { status: "failed", code: "proposal_not_approved" },
  };
  const review = { order_id: order.id, payment_id: payment.id, amount_cents: 12300, accepted_at: at.toISOString(),
    confirmation: "CUSTOMER_ACCEPTED_BY_FULL_PAYMENT", receipt_verified: true, campaign_id: "567", customer_id: "123", action_id: "456" };
  return { order, payment, review, workspace: { orders: [order] }, at };
}

test("a historical close alone never creates a sale, and importing an ambiguous payment fails closed", () => {
  const { order, payment, workspace, review, at } = fixture();
  assert.equal(legacyGoogleAdsSale(order), null);
  const now = new Date();
  assert.equal(paidImportFacts(workspace, review, now)?.occurredAt.toISOString(), at.toISOString());
  for (const change of [{ confirmation: null }, { receipt_verified: undefined }, { receipt_verified: false },
    { payment_id: "other" }, { amount_cents: 12299 },
    { accepted_at: payment.date }, { accepted_at: payment.recordedAt }, { accepted_at: "2026-02-30T12:00:00.000Z" }]) {
    assert.equal(paidImportFacts(workspace, { ...review, ...change }, now), null);
  }
  for (const change of [{ status: "cancelled" }, { paid: 122 }, { depositReceived: false }, { quickEntryDraft: true },
    { quickProjectImportedCompleted: false }, { projectEstimateApprovedAt: null }, { payments: [] },
    { payments: [{ ...payment, refunded: true }] }, { payments: [payment, payment] }, { timeline: [{ key: "accepted_by_payment" }] }]) {
    assert.equal(paidImportFacts({ orders: [{ ...order, ...change }] }, review, now), null);
  }
  assert.equal(paidImportFacts({ ...workspace, archivedOrders: [{ ...order }] }, review, now), null);
  assert.equal(paidImportFacts({ ...workspace, finance: { transactions: [{ orderId: order.id, category: "refund" }] } }, review, now), null);
});

test("only a signed-in owner on the CRM origin can review an imported receipt", async t => {
  const owner = { user_id: "owner", email: "owner@example.test", password_hash: null, is_active: true,
    user_accesses: [{ role: { code: "OWNER" } }] };
  const manager = { ...owner, user_id: "22222222-2222-4222-8222-222222222222", user_accesses: [{ role: { code: "MANAGER" } }] };
  const key = "rpk_" + "x".repeat(40);
  const replace = (target: any, field: string, method: any) => {
    const old = target[field]; target[field] = method; t.after(() => { target[field] = old; });
  };
  replace(prisma.user, "findUnique", async ({ where }: any) => where.user_id === manager.user_id ? manager : owner);
  replace(prisma.integrationApiKey, "findUnique", async () => ({
    key_hash: hashIntegrationKey(key), created_by: owner.user_id, integration: "assistant",
  }));
  replace(prisma.integrationApiKey, "update", async () => ({}));
  replace(prisma, "$transaction", async () => ({ error: "unverified_payment" }));
  const cookie = (sub: string) => getEnv().sessionCookieName + "=" + createSessionToken({
    sub, email: owner.email, pwd: sessionCredentialFingerprint(null), roles: ["OWNER"],
  });
  const request = async (headers: Record<string, string>) => (await POST(new NextRequest("https://crm.example.test/api/v1/integrations/google-ads/project", {
    method: "POST", headers: { origin: "https://crm.example.test", ...headers },
    body: JSON.stringify({ operation: "confirm_paid_import" }),
  }))).status;
  const signed = cookie(owner.user_id);
  assert.equal(await request({}), 401);
  assert.equal(await request({ cookie: cookie(manager.user_id) }), 403);
  assert.equal(await request({ cookie: signed + "; " + PREVIEW_COOKIE + "=" + manager.user_id + "." + owner.user_id }), 403);
  assert.equal(await request({ cookie: signed, origin: "https://foreign.example.test" }), 403);
  assert.equal(await request({ authorization: "Bearer " + key }), 403);
  assert.equal(await request({ cookie: signed }), 409);
});

test("one verified import uses the existing deal and one click-only upload, with no replay or contact", async t => {
  const { review, order, at, workspace } = fixture();
  const saved = structuredClone(workspace);
  const settings = { upload_enabled: true, validate_only: false, converted_lead_action_id: "456", conversion_owner_customer_id: "123" };
  const point = { gclid: "fixture-gclid", gbraid: "not-for-delivery", lead_id: order.canonicalLeadId, google_ads_customer_id: "123",
    google_ads_campaign_id: "567", acquisition_touchpoint_id: "touch", captured_at: new Date(+at - 86400_000),
    landing_page: "https://rolan-pro.com/?gclid=fixture-gclid&google_ads_customer_id=123&google_ads_campaign_id=567" };
  const deal = { legacy_order_id: order.id, lead_id: point.lead_id, deal_id: "deal", currency: "USD",
    pipeline_status: { status_code: "PROPOSAL_SENT" }, attribution_touchpoint_id: "touch" };
  const consent = { ad_user_data: "UNKNOWN", ad_personalization: "UNKNOWN" };
  const events: any[] = [], outbox: any[] = [];
  const tx = {
    $executeRaw: async () => 1, $queryRaw: async () => [{ payload: workspace }],
    googleAdsIntegrationSetting: { findUnique: async () => settings },
    deal: { findMany: async () => [deal] },
    acquisitionTouchpoint: { findMany: async () => [point], count: async () => 1, findUnique: async () => point },
    consentSnapshot: { findFirst: async () => consent },
    conversionEvent: { findFirst: async () => events[0], upsert: async ({ create }: any) => {
      if (events.length) return events[0];
      const event = { ...create, conversion_event_id: "event", attribution_touchpoint: point,
        lead: { email: "test@example.com", phone: "+12025550123" } };
      events.push(event); return event;
    } },
    conversionUploadOutbox: { findFirst: async () => outbox[0], upsert: async ({ create }: any) => {
      const job = { ...create, conversion_event: events[0], conversion_upload_outbox_id: "job", attempts: 0 };
      outbox.push(job); return job;
    } },
  };
  function replace(target: any, key: string, method: any) {
    const old = target[key]; target[key] = method; t.after(() => { target[key] = old; });
  }
  replace(prisma, "$transaction", (callback: any) => callback(tx));
  replace(prisma.googleAdsIntegrationSetting, "findUnique", tx.googleAdsIntegrationSetting.findUnique);
  replace(prisma.consentSnapshot, "findFirst", tx.consentSnapshot.findFirst);
  replace(prisma.legacyWorkspace, "findUnique", async () => ({ payload: workspace }));
  replace(prisma.conversionUploadOutbox, "findMany", async () => outbox.map(row => ({ ...row })));
  replace(prisma.conversionUploadOutbox, "updateMany", async ({ where }: any) => {
    if (outbox[0].processing_status !== where.processing_status || outbox[0].attempts !== where.attempts) return { count: 0 };
    outbox[0].attempts++; outbox[0].processing_status = "submitting"; outbox[0].last_error = null;
    return { count: 1 };
  });
  replace(prisma.conversionUploadOutbox, "findUnique", async () => outbox[0]);
  replace(prisma.conversionUploadOutbox, "update", async ({ data }: any) => Object.assign(outbox[0], data));
  for (const key of ["GOOGLE_ADS_VALIDATE_ONLY", "GOOGLE_ADS_OAUTH_CLIENT_ID", "GOOGLE_ADS_OAUTH_CLIENT_SECRET", "GOOGLE_ADS_OAUTH_REFRESH_TOKEN"]) {
    const old = process.env[key];
    t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
    process.env[key] = key.endsWith("VALIDATE_ONLY") ? "false" : "offline";
  }
  clearGoogleAccessTokenCache();
  t.after(clearGoogleAccessTokenCache);
  const posts: any[] = [];
  let tokenFailures = 0, missingReceipt = false;
  t.mock.method(globalThis, "fetch", async (url: string | URL, options: RequestInit) => {
    if (String(url).includes("oauth2")) return tokenFailures-- > 0 ? new Response(null, { status: 503 }) : Response.json({ access_token: "offline" });
    posts.push(JSON.parse(String(options.body)));
    if (missingReceipt) return Response.json({});
    throw new Error("unconfirmed delivery");
  });
  const confirm = (values = review) => confirmPaidImport(values, "owner");
  assert.equal((await confirm({ ...review, action_id: "other" })).error, "destination_mismatch");
  assert.equal((await confirm({ ...review, campaign_id: "other" })).error, "unverified_click");
  point.google_ads_customer_id = "different-leaf";
  assert.equal((await confirm()).error, "unverified_click");
  point.google_ads_customer_id = review.customer_id;
  consent.ad_user_data = "DENIED";
  assert.equal((await confirm()).error, "consent_blocked");
  consent.ad_user_data = "UNKNOWN";
  const createDelivery = tx.conversionUploadOutbox.upsert;
  tx.conversionUploadOutbox.upsert = async () => null as any;
  await assert.rejects(confirm(), /paid_import_missing_delivery/);
  events.length = 0; // Simulate the transaction rollback.
  tx.conversionUploadOutbox.upsert = createDelivery;
  assert.equal((await confirm()).status, "queued");
  assert.equal((await confirm()).error, "sale_already_recorded");
  assert.equal(events.length, 1);
  assert.equal(outbox.length, 1);
  assert.equal(events[0].payload_snapshot.paid_import.reviewed_by, "owner");
  assert.equal(events[0].payload_snapshot.paid_import.receipt_verified, true);
  assert.equal(events[0].transaction_id, "crm-deal-deal-sale");
  settings.converted_lead_action_id = "new-action";
  const repeated = await ensureClosedWonConversion(tx as any, {
    dealId: deal.deal_id, legacyOrderId: order.id, leadId: point.lead_id, attributionTouchpointId: "touch",
    occurredAt: new Date(), conversionValue: events[0].conversion_value, currency: "USD",
  });
  assert.equal(repeated.outbox, outbox[0]);
  assert.equal(outbox.length, 1);
  settings.converted_lead_action_id = "456";
  assert.equal(deal.pipeline_status.status_code, "PROPOSAL_SENT");
  assert.deepEqual(workspace, saved);
  // Recheck each changed fact before the first attempt. No request should leave the worker.
  const original = point.gclid;
  const queued = { ...outbox[0] };
  for (const change of ["withdrawal", "replacement", "refund", "validation", "stale", "rerouted"]) {
    outbox[0] = { ...queued };
    if (change === "stale") Object.assign(outbox[0], { processing_status: "submitting", attempts: 1 });
    settings.validate_only = change === "validation";
    settings.converted_lead_action_id = outbox[0].action_id = change === "rerouted" ? "different" : review.action_id;
    consent.ad_user_data = change === "withdrawal" ? "DENIED" : "UNKNOWN";
    point.gclid = change === "replacement" ? "replacement-click" : original;
    order.paid = change === "refund" ? 0 : 123;
    assert.equal((await processNextConversionUpload()).status, "needs_operator_action");
    assert.equal(posts.length, 0);
  }
  settings.converted_lead_action_id = review.action_id;
  outbox[0] = { ...queued };
  tokenFailures = 3;
  for (const status of ["retry", "retry", "needs_operator_action"]) {
    assert.equal((await processNextConversionUpload()).status, status);
    assert.equal(outbox[0].last_error.code, "paid_import_auth_failed");
  }
  assert.equal(posts.length, 0);
  outbox[0] = { ...queued };
  tokenFailures = 1;
  const race = await Promise.all([processNextConversionUpload(), processNextConversionUpload()]);
  assert.deepEqual(race.map(r => r.status).sort(), ["idle", "retry"]);
  assert.equal(posts.length, 0);
  assert.equal((await processNextConversionUpload()).status, "needs_operator_action");
  assert.equal(outbox[0].last_error.code, "paid_import_unconfirmed");
  assert.equal((await processNextConversionUpload()).status, "needs_operator_action");
  assert.equal(posts.length, 1);
  assert.deepEqual(posts[0].events, [{ adIdentifiers: { gclid: point.gclid }, eventSource: "OTHER",
    eventTimestamp: review.accepted_at, currency: "USD", conversionValue: 123, transactionId: "crm-deal-deal-sale",
    consent: { adUserData: "CONSENT_STATUS_UNSPECIFIED", adPersonalization: "CONSENT_STATUS_UNSPECIFIED" } }]);
  outbox[0] = { ...queued };
  missingReceipt = true;
  consent.ad_user_data = "GRANTED";
  assert.equal((await processNextConversionUpload()).status, "needs_operator_action");
  assert.deepEqual(posts[1].events[0].adIdentifiers, { gclid: point.gclid });
  assert.equal(posts[1].events[0].userData, undefined);
  assert.equal(posts[1].events[0].consent.adUserData, "CONSENT_GRANTED");
  assert.ok(outbox[0].submitted_at);
  assert.equal(outbox[0].request_id, null);
  assert.equal((await processNextConversionUpload()).status, "needs_operator_action");
  assert.equal(posts.length, 2);
});
