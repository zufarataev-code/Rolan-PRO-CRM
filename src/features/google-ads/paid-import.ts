import { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { googleAdsDate } from "./campaign-report";
import { ensureClosedWonConversion, GOOGLE_ADS_DEFAULT_SETTING_KEY } from "./conversion-events";
import { effectiveGoogleAdsValidateOnly } from "./delivery-mode";

type Row = Record<string, any>;

// Keep the approved click pinned even if attribution changes before the next sync.
export const clickFingerprint = (gclid: string) => createHash("sha256").update(gclid).digest("hex");

// Only an owner reviewing the receipt can supply this fact. A historical close can
// generate a placeholder paidAt, a completion and even an actSignedAt on its own.
export function paidImportFacts(workspace: Row, review: Row, now: Date) {
  const { order_id: id, payment_id, amount_cents, accepted_at } = review;
  if (review.confirmation !== "CUSTOMER_ACCEPTED_BY_FULL_PAYMENT" || review.receipt_verified !== true ||
      typeof id !== "string" || !id.trim() || id.length > 120 ||
      typeof payment_id !== "string" || !payment_id.trim() || payment_id.length > 120 ||
      !Number.isSafeInteger(amount_cents) || amount_cents <= 0 ||
      typeof accepted_at !== "string" || !Array.isArray(workspace.orders)) return null;
  const at = new Date(accepted_at);
  if (!Number.isFinite(+at) || at.toISOString() !== accepted_at || at > now) return null;
  const all: Row[] = [...workspace.orders, ...(workspace.archivedOrders ?? [])];
  const order = workspace.orders.find((o: Row) => o.id === id);
  if (!order || order.status !== "completed" || order.quickProjectImportedCompleted !== true ||
      order.quickEntryDraft || order.depositReceived !== true || typeof order.canonicalLeadId !== "string" ||
      !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(order.canonicalLeadId) ||
      !order.projectEstimateApprovedAt || order.projectEstimateSnapshot?.approvedAt !== order.projectEstimateApprovedAt ||
      !Array.isArray(order.payments) || order.payments.length !== 1 ||
      order.timeline?.some((e: Row) => e.key === "accepted_by_payment") ||
      order.kpOnline?.signedAt || order.kpOnline?.depositStatus === "paid" ||
      all.some(o => o !== order && (o.id === id || o.canonicalLeadId === order.canonicalLeadId ||
        o.payments?.some((p: Row) => p.id === payment_id))) ||
      workspace.finance?.transactions?.some((t: Row) => t.orderId === id && t.category === "refund")) return null;

  const payment = order.payments[0];
  const amount = new Prisma.Decimal(amount_cents).div(100);
  if (payment?.id !== payment_id || payment.date !== googleAdsDate(at) ||
      !(Date.parse(payment.recordedAt) >= +at && Date.parse(payment.recordedAt) <= +now) ||
      !payment.recordedBy || payment.voided || payment.refunded || payment.confirmed === false ||
      ![payment.amount, order.paid, order.projectEstimateSnapshot.revenue].every(n => typeof n === "number" && amount.eq(n))) return null;
  return { leadId: order.canonicalLeadId as string, occurredAt: at, conversionValue: amount };
}

/** Explicit one-project operation. The periodic sync must never discover paid imports by scanning flags. */
export async function confirmPaidImport(review: Row, owner: string) {
  return prisma.$transaction(async tx => {
    const id = review.order_id;
    if (typeof id !== "string" || !id || id.length > 120) return { error: "invalid_project" };
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`google-ads:sale:${id}`}))`;
    const [workspace] = await tx.$queryRaw<{ payload: Row }[]>`SELECT payload FROM legacy_workspaces WHERE workspace_id = 'primary' FOR SHARE`;
    const now = new Date();
    const sale = workspace && paidImportFacts(workspace.payload, review, now);
    if (!sale) return { error: "unverified_payment" };

    await tx.$queryRaw`SELECT setting_key FROM google_ads_integration_settings WHERE setting_key = ${GOOGLE_ADS_DEFAULT_SETTING_KEY} FOR SHARE`;
    const settings = await tx.googleAdsIntegrationSetting.findUnique({ where: { setting_key: GOOGLE_ADS_DEFAULT_SETTING_KEY } });
    if (!settings?.upload_enabled || effectiveGoogleAdsValidateOnly(settings.validate_only) ||
        !settings.conversion_owner_customer_id || settings.conversion_owner_customer_id !== review.customer_id ||
        !settings.converted_lead_action_id || settings.converted_lead_action_id !== review.action_id ||
        settings.converted_lead_action_id === settings.qualified_lead_action_id) return { error: "destination_mismatch" };

    const lead_id = sale.leadId;
    const deals = await tx.deal.findMany({ where: { OR: [{ legacy_order_id: id }, { lead_id }] },
      select: { deal_id: true, lead_id: true, legacy_order_id: true, currency: true, client_id: true, attribution_touchpoint_id: true,
        pipeline_status: { select: { status_code: true } } } });
    const deal = deals[0];
    if (deals.length !== 1 || deal.legacy_order_id !== id || deal.lead_id !== lead_id || deal.currency !== "USD" ||
        ["CLOSED_WON", "CLOSED_LOST", "SPAM", "DISQUALIFIED"].includes(deal.pipeline_status.status_code)) return { error: "deal_conflict" };

    const points = await tx.acquisitionTouchpoint.findMany({ where: { OR: [{ legacy_order_id: id }, { lead_id }] } });
    const point = points[0];
    if (points.length !== 1 || point.lead_id !== lead_id || (point.legacy_order_id && point.legacy_order_id !== id) ||
        (point.client_id && point.client_id !== deal.client_id) || point.acquisition_touchpoint_id !== deal.attribution_touchpoint_id ||
        point.google_ads_customer_id !== review.customer_id || !point.google_ads_campaign_id || point.google_ads_campaign_id !== review.campaign_id ||
        point.captured_at > sale.occurredAt || +now - +point.captured_at > 90 * 86400_000 ||
        !point.gclid || !/^[A-Za-z0-9_-]{10,2048}$/.test(point.gclid) ||
        await tx.acquisitionTouchpoint.count({ where: { gclid: point.gclid } }) !== 1) return { error: "unverified_click" };

    let landing: URL;
    try { landing = new URL(point.landing_page ?? ""); } catch { return { error: "unverified_click" }; }
    const exact = (key: string, value: string) => landing.searchParams.getAll(key).length === 1 && landing.searchParams.get(key) === value;
    const campaignKey = landing.searchParams.has("google_ads_campaign_id") ? "google_ads_campaign_id" : "campaign_id";
    if (landing.origin !== "https://rolan-pro.com" || landing.username || landing.password || !exact("gclid", point.gclid) ||
        !exact("google_ads_customer_id", review.customer_id) ||
        !exact(campaignKey, review.campaign_id) ||
        (landing.searchParams.has("campaign_id") && !exact("campaign_id", review.campaign_id))) return { error: "unverified_click" };
    const consent = await tx.consentSnapshot.findFirst({
      where: { OR: [{ lead_id }, ...(deal.client_id ? [{ client_id: deal.client_id }] : [])], effective_at: { lte: now } },
      orderBy: [{ effective_at: "desc" }, { created_at: "desc" }], select: { ad_user_data: true },
    });
    if (!consent || !["UNKNOWN", "GRANTED"].includes(consent.ad_user_data)) return { error: "consent_blocked" };

    const ids = [`crm-project-${id}-sale`, `crm-deal-${deal.deal_id}-sale`];
    const existing = await tx.conversionEvent.findFirst({ where: { event_type: "converted_lead", OR: [
      { transaction_id: { in: ids } }, { lead_id }, { deal_id: deal.deal_id }, { business_object_id: id },
      { attribution_touchpoint_id: point.acquisition_touchpoint_id },
    ] } });
    if (existing || await tx.conversionUploadOutbox.findFirst({ where: { transaction_id: { in: ids } } })) return { error: "sale_already_recorded" };

    const result = await ensureClosedWonConversion(tx, {
      ...sale, legacyOrderId: id, dealId: deal.deal_id, clientId: deal.client_id, currency: "USD",
      attributionTouchpointId: point.acquisition_touchpoint_id, skipMeta: true,
      paidImport: { order_id: id, payment_id: review.payment_id, reviewed_by: owner, reviewed_at: now.toISOString(),
        customer_id: settings.conversion_owner_customer_id, action_id: settings.converted_lead_action_id,
        campaign_id: point.google_ads_campaign_id, confirmation: review.confirmation, receipt_verified: true,
        click_fingerprint: clickFingerprint(point.gclid) },
    });
    if (!result.outbox || result.deliveryState !== "queued") throw new Error("paid_import_missing_delivery");
    return { error: null, status: "queued" };
  });
}
