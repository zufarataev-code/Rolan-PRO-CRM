import { findAcquisitionTouchpoint } from "./attribution";
import { Prisma } from "@prisma/client";
import { enqueueConvertedLead } from "@/features/meta-capi/events";

export const GOOGLE_ADS_DEFAULT_SETTING_KEY = "default";
export const GOOGLE_ADS_QUALIFIED_LEAD_EVENT = "qualified_lead";
export const GOOGLE_ADS_CONVERTED_LEAD_EVENT = "converted_lead";

function qualifiedTransactionId(input: { dealId?: string | null; leadId?: string | null; clientId?: string | null }) {
  if (input.leadId) return `crm-lead-${input.leadId}-qualified`;
  if (input.dealId) return `crm-deal-${input.dealId}-qualified`;
  if (input.clientId) return `crm-client-${input.clientId}-qualified`;
  throw new Error("A deal, lead, or client is required for a qualified-lead conversion.");
}

function saleTransactionId(dealId: string) {
  return `crm-deal-${dealId}-sale`;
}

function configuredQualificationStage(rules: Prisma.JsonValue | null | undefined) {
  if (!rules || typeof rules !== "object" || Array.isArray(rules)) return null;
  const value = (rules as Record<string, Prisma.JsonValue>).pipeline_status_code;
  return typeof value === "string" && value.trim() ? value.trim().toUpperCase() : null;
}

export type QualifiedLeadConversionInput = {
  dealId?: string | null;
  leadId?: string | null;
  clientId?: string | null;
  attributionTouchpointId?: string | null;
  pipelineStatusCode: string;
  occurredAt: Date;
  eventSource?: string;
};

async function resolveConversionAttribution(
  tx: Prisma.TransactionClient,
  input: {
    attributionTouchpointId?: string | null;
    leadId?: string | null;
    clientId?: string | null;
    eventSource?: string;
  },
) {
  const touchpoint = input.attributionTouchpointId
    ? await tx.acquisitionTouchpoint.findUnique({ where: { acquisition_touchpoint_id: input.attributionTouchpointId } })
    : input.leadId || input.clientId ? await findAcquisitionTouchpoint(tx, {
      ...(input.leadId ? { lead_id: input.leadId } : { client_id: input.clientId! }),
    }) : null;
  const attributes = touchpoint?.session_attributes as Record<string, unknown> | null;
  return { attributionTouchpointId: input.attributionTouchpointId ?? touchpoint?.acquisition_touchpoint_id ?? null, eventSource: attributes?.source_channel === "PHONE" ? "PHONE" : input.eventSource ?? "OTHER" };
}

/**
 * Creates the first qualified-lead event only when the owner-configured
 * qualification stage matches the stage just entered. There is intentionally
 * no hard-coded default qualification stage in the CRM.
 */
export async function ensureQualifiedLeadConversion(
  tx: Prisma.TransactionClient,
  input: QualifiedLeadConversionInput,
) {
  if (["DISQUALIFIED", "CLOSED_LOST", "SPAM"].includes(input.pipelineStatusCode.trim().toUpperCase())) {
    return { event: null, outbox: null, deliveryState: "rule_not_matched" as const };
  }
  const settings = await tx.googleAdsIntegrationSetting.findUnique({
    where: { setting_key: GOOGLE_ADS_DEFAULT_SETTING_KEY },
    select: {
      conversion_owner_customer_id: true,
      qualified_lead_action_id: true,
      qualification_rules: true,
      rule_version: true,
    },
  });
  const configuredStage = configuredQualificationStage(settings?.qualification_rules);
  if (!configuredStage || configuredStage !== input.pipelineStatusCode.trim().toUpperCase()) {
    return {
      event: null,
      outbox: null,
      deliveryState: "rule_not_matched" as const,
    };
  }

  // Reuse older deal-based IDs already in production before using a lead ID.
  const existing = input.leadId ? await tx.conversionEvent.findFirst({
    where: { event_type: GOOGLE_ADS_QUALIFIED_LEAD_EVENT, OR: [{ lead_id: input.leadId }, ...(input.dealId ? [{ deal_id: input.dealId }] : [])] },
    orderBy: { created_at: "asc" },
    select: { transaction_id: true },
  }) : null;
  const transactionId = existing?.transaction_id ?? qualifiedTransactionId(input);
  const businessObjectType = input.dealId ? "deal" : input.leadId ? "lead" : "client";
  const businessObjectId = input.dealId ?? input.leadId ?? input.clientId;
  if (!businessObjectId) {
    throw new Error("A deal, lead, or client is required for a qualified-lead conversion.");
  }
  const { attributionTouchpointId, eventSource } = await resolveConversionAttribution(tx, input);
  const event = await tx.conversionEvent.upsert({
    where: { transaction_id: transactionId },
    update: {},
    create: {
      lead_id: input.leadId ?? null,
      client_id: input.clientId ?? null,
      deal_id: input.dealId ?? null,
      business_object_type: businessObjectType,
      business_object_id: businessObjectId,
      event_type: GOOGLE_ADS_QUALIFIED_LEAD_EVENT,
      occurred_at: input.occurredAt,
      event_source: eventSource,
      conversion_value: null,
      currency: "USD",
      attribution_touchpoint_id: attributionTouchpointId,
      transaction_id: transactionId,
      rule_version: settings?.rule_version ?? "v1",
      payload_snapshot: {
        qualification_stage: configuredStage,
        delivery_configuration_present: Boolean(
          settings?.conversion_owner_customer_id && settings?.qualified_lead_action_id,
        ),
      },
    },
  });

  if (!settings?.conversion_owner_customer_id || !settings.qualified_lead_action_id) {
    return {
      event,
      outbox: null,
      deliveryState: "awaiting_configuration" as const,
    };
  }

  const outbox = await tx.conversionUploadOutbox.upsert({
    where: {
      destination_account_id_action_id_transaction_id: {
        destination_account_id: settings.conversion_owner_customer_id,
        action_id: settings.qualified_lead_action_id,
        transaction_id: transactionId,
      },
    },
    update: {},
    create: {
      conversion_event_id: event.conversion_event_id,
      destination_account_id: settings.conversion_owner_customer_id,
      action_id: settings.qualified_lead_action_id,
      transaction_id: transactionId,
      processing_status: "queued",
      payload_snapshot: {
        event_type: GOOGLE_ADS_QUALIFIED_LEAD_EVENT,
        occurred_at: event.occurred_at.toISOString(),
        conversion_value: null,
        currency: event.currency,
        attribution_touchpoint_id: event.attribution_touchpoint_id,
      },
    },
  });

  return {
    event,
    outbox,
    deliveryState: "queued" as const,
  };
}

export type ClosedWonConversionInput = {
  dealId?: string;
  legacyOrderId?: string;
  leadId?: string | null;
  clientId?: string | null;
  attributionTouchpointId?: string | null;
  occurredAt: Date;
  conversionValue: Prisma.Decimal | null;
  currency: string;
  eventSource?: string;
  /** Google-only outcomes (no ad click) must not start feeding Meta. */
  skipMeta?: boolean;
  /** A separately verified offline acceptance. Never send this audit evidence to the provider. */
  paidImport?: {
    order_id: string; payment_id: string; reviewed_by: string; reviewed_at: string;
    customer_id: string; action_id: string; campaign_id: string; confirmation: string; receipt_verified: true; click_fingerprint: string;
  };
};

/**
 * Persists the immutable business outcome and, when a Google destination is
 * configured, its delivery row in the caller's transaction. Google is never
 * called from this function, so an Ads outage cannot block the CRM stage move.
 */
export async function ensureClosedWonConversion(
  tx: Prisma.TransactionClient,
  input: ClosedWonConversionInput,
) {
  if (!input.dealId && !input.legacyOrderId) throw new Error("A deal or legacy project is required for a sale conversion.");
  const legacyOrderId = input.legacyOrderId ?? (input.dealId ? (await tx.deal.findUnique({ where: { deal_id: input.dealId }, select: { legacy_order_id: true } }))?.legacy_order_id ?? undefined : undefined);
  const legacyTransactionId = legacyOrderId ? `crm-project-${legacyOrderId}-sale` : null;
  if (legacyOrderId) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`google-ads:sale:${legacyOrderId}`}))`;
  const prior = legacyOrderId ? await tx.conversionEvent.findFirst({
    where: { event_type: GOOGLE_ADS_CONVERTED_LEAD_EVENT, OR: [{ transaction_id: legacyTransactionId! }, { deal: { legacy_order_id: legacyOrderId } }] },
    orderBy: { created_at: "asc" }, select: { transaction_id: true },
  }) : null;
  const transactionId = prior?.transaction_id ?? (input.dealId ? saleTransactionId(input.dealId) : legacyTransactionId!);
  const settings = await tx.googleAdsIntegrationSetting.findUnique({
    where: { setting_key: GOOGLE_ADS_DEFAULT_SETTING_KEY },
    select: {
      conversion_owner_customer_id: true,
      converted_lead_action_id: true,
      rule_version: true,
      value_basis: true,
      sale_milestone: true,
    },
  });

  const { attributionTouchpointId, eventSource } = await resolveConversionAttribution(tx, input);
  const event = await tx.conversionEvent.upsert({
    where: { transaction_id: transactionId },
    update: {},
    create: {
      lead_id: input.leadId ?? null,
      client_id: input.clientId ?? null,
      deal_id: input.dealId ?? null,
      business_object_type: input.dealId ? "deal" : "legacy_order",
      business_object_id: input.dealId ?? input.legacyOrderId!,
      event_type: GOOGLE_ADS_CONVERTED_LEAD_EVENT,
      occurred_at: input.occurredAt,
      event_source: eventSource,
      conversion_value: input.conversionValue,
      currency: input.currency.toUpperCase().slice(0, 3) || "USD",
      attribution_touchpoint_id: attributionTouchpointId,
      transaction_id: transactionId,
      rule_version: settings?.rule_version ?? "v1",
      payload_snapshot: {
        milestone: settings?.sale_milestone ?? "CLOSED_WON",
        ...(input.paidImport && { paid_import: input.paidImport }),
        value_basis: settings?.value_basis ?? "ACTUAL_SALE_REVENUE",
        delivery_configuration_present: Boolean(
          settings?.conversion_owner_customer_id && settings?.converted_lead_action_id,
        ),
      },
    },
  });

  // A later close must never redeliver the reviewed sale to a new action or to Meta.
  if ((event.payload_snapshot as Prisma.JsonObject | null)?.paid_import && !input.paidImport) {
    const outbox = await tx.conversionUploadOutbox.findFirst({ where: { conversion_event_id: event.conversion_event_id } });
    return { event, outbox, deliveryState: "already_recorded" as const };
  }
  if (event.lead_id && !input.skipMeta) await enqueueConvertedLead(tx, { conversionEventId: event.conversion_event_id });

  if (!settings?.conversion_owner_customer_id || !settings.converted_lead_action_id) {
    return {
      event,
      outbox: null,
      deliveryState: "awaiting_configuration" as const,
    };
  }

  const outbox = await tx.conversionUploadOutbox.upsert({
    where: {
      destination_account_id_action_id_transaction_id: {
        destination_account_id: settings.conversion_owner_customer_id,
        action_id: settings.converted_lead_action_id,
        transaction_id: transactionId,
      },
    },
    update: {},
    create: {
      conversion_event_id: event.conversion_event_id,
      destination_account_id: settings.conversion_owner_customer_id,
      action_id: settings.converted_lead_action_id,
      transaction_id: transactionId,
      processing_status: "queued",
      payload_snapshot: {
        event_type: GOOGLE_ADS_CONVERTED_LEAD_EVENT,
        occurred_at: event.occurred_at.toISOString(),
        conversion_value: event.conversion_value?.toString() ?? null,
        currency: event.currency,
        attribution_touchpoint_id: event.attribution_touchpoint_id,
      },
    },
  });

  return {
    event,
    outbox,
    deliveryState: "queued" as const,
  };
}

export function buildQualifiedLeadTransactionId(input: string | { dealId?: string | null; leadId?: string | null; clientId?: string | null }) {
  return qualifiedTransactionId(typeof input === "string" ? { dealId: input } : input);
}

export function buildClosedWonTransactionId(dealId: string) {
  return saleTransactionId(dealId);
}

/** Late owner evidence fills missing links without recreating the recorded outcome. */
export async function linkProjectConversionAttribution(
  tx: Prisma.TransactionClient,
  input: { legacyOrderId: string; leadId: string; attributionTouchpointId: string },
) {
  const compatibleLead = (leadId: string | null | undefined) => !leadId || leadId === input.leadId;
  const deals = await tx.deal.findMany({
    where: { legacy_order_id: input.legacyOrderId },
    select: { deal_id: true, lead_id: true, attribution_touchpoint_id: true, attribution_touchpoint: { select: { lead_id: true } } },
  });
  for (const deal of deals) {
    if (!compatibleLead(deal.lead_id) || !compatibleLead(deal.attribution_touchpoint?.lead_id)) continue;
    if (deal.lead_id && deal.attribution_touchpoint_id) continue;
    await tx.deal.updateMany({
      where: { deal_id: deal.deal_id, lead_id: deal.lead_id, attribution_touchpoint_id: deal.attribution_touchpoint_id },
      data: { ...(!deal.lead_id ? { lead_id: input.leadId } : {}), ...(!deal.attribution_touchpoint_id ? { attribution_touchpoint_id: input.attributionTouchpointId } : {}) },
    });
  }

  const events = await tx.conversionEvent.findMany({
    where: { event_type: { in: [GOOGLE_ADS_QUALIFIED_LEAD_EVENT, GOOGLE_ADS_CONVERTED_LEAD_EVENT] }, OR: [
      { deal: { legacy_order_id: input.legacyOrderId } },
      { business_object_type: "legacy_order", business_object_id: input.legacyOrderId },
      { deal_id: null, business_object_type: "lead", business_object_id: input.leadId, lead_id: input.leadId },
    ] },
    select: { conversion_event_id: true, lead_id: true, attribution_touchpoint_id: true, attribution_touchpoint: { select: { lead_id: true } }, deal: { select: { lead_id: true, attribution_touchpoint_id: true, attribution_touchpoint: { select: { lead_id: true } } } } },
  });
  const eventIds: string[] = [];
  for (const event of events) {
    if (![event.lead_id, event.attribution_touchpoint?.lead_id, event.deal?.lead_id, event.deal?.attribution_touchpoint?.lead_id].every(compatibleLead)) continue;
    if (!event.lead_id || !event.attribution_touchpoint_id) {
      const linked = await tx.conversionEvent.updateMany({
        where: { conversion_event_id: event.conversion_event_id, lead_id: event.lead_id, attribution_touchpoint_id: event.attribution_touchpoint_id },
        data: { ...(!event.lead_id ? { lead_id: input.leadId } : {}), ...(!event.attribution_touchpoint_id ? { attribution_touchpoint_id: event.deal?.attribution_touchpoint_id ?? input.attributionTouchpointId } : {}) },
      });
      if (!linked.count) continue;
    }
    eventIds.push(event.conversion_event_id);
  }
  await tx.conversionUploadOutbox.updateMany({
    where: { conversion_event_id: { in: eventIds }, processing_status: "suppressed", submitted_at: null, request_id: null, last_error: { path: ["code"], equals: "no_usable_identifiers" } },
    data: { processing_status: "queued", next_retry_at: new Date(), last_error: Prisma.JsonNull },
  });
}
