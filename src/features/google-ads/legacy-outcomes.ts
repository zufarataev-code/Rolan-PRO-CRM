import { legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ensureClosedWonConversion, ensureQualifiedLeadConversion } from "./conversion-events";
import { createConversionAdjustment } from "./conversion-adjustments";
import { buildHashedUserIdentifiers } from "./normalization";
import { enqueueLeadStage } from "@/features/meta-capi/events";

type Row = Record<string, any>;

const LEAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Google accepts enhanced-conversion lead uploads only for this long after the lead event; unverifiable offline, so recheck if Google changes it.
const ENHANCED_LEAD_WINDOW_MS = 63 * 86_400_000;

const leadIdOf = (order: Row) => typeof order.canonicalLeadId === "string" && LEAD_ID.test(order.canonicalLeadId) ? order.canonicalLeadId.toLowerCase() : null;

const stageFacts = (order: Row) => [["CONSULTATION_SCHEDULED", "consultation_scheduled"], ["PROPOSAL_SENT", "proposal_sent"]].flatMap(([stage, key]) => {
  const fact = (Array.isArray(order.timeline) ? order.timeline : []).find((item: Row) => item.key === key || (key === "proposal_sent" && item.key === "premium_proposal_sent"));
  const at = new Date(fact?.at || "");
  return Number.isNaN(at.getTime()) ? [] : [{ stage, key, at }];
});

export function legacyGoogleAdsSale(order: Row) {
  const accepted = (Array.isArray(order.timeline) ? order.timeline : []).find((item: Row) => item.key === "accepted_by_payment");
  const amount = Number(order.projectEstimateSnapshot?.revenue);
  const date = new Date(accepted?.at || "");
  const paid = Array.isArray(order.payments) && order.payments.length
    ? order.payments.reduce((total: number, payment: Row) => total + (Number(payment.amount) || 0), 0) : Number(order.paid);
  return accepted && !Number.isNaN(date.getTime()) && order.depositReceived === true && paid > 0 && Number.isFinite(amount) && amount > 0
    ? { occurredAt: date, conversionValue: new Prisma.Decimal(amount) } : null;
}

/**
 * A signed website lead can hold its own granted consent and contact with no acquisition touchpoint. It feeds
 * Google only for the one project that names it: never through another job, a shared client or a stale link.
 * One bounded lead query covers only recent, unlinked outcomes, so no historical backlog is loaded or replayed.
 */
async function consentedContactOnlyLeads(orders: Row[], points: Array<{ lead_id: string | null }>, hasPoint: (order: Row) => boolean) {
  const claims = new Map<string, number>();
  for (const order of orders) { const id = leadIdOf(order); if (id) claims.set(id, (claims.get(id) ?? 0) + 1); }
  const touched = new Set(points.map(point => point.lead_id));
  const now = Date.now(), since = new Date(now - ENHANCED_LEAD_WINDOW_MS);
  const candidates = orders.flatMap(order => {
    const leadId = leadIdOf(order);
    if (!leadId || claims.get(leadId) !== 1 || touched.has(leadId) || hasPoint(order) || typeof order.id !== "string" || !order.id || order.id.length > 120) return [];
    const sale = legacyGoogleAdsSale(order);
    return stageFacts(order).some(fact => fact.at >= since) || (sale && sale.occurredAt >= since) ? [{ order, leadId }] : [];
  });
  const found = new Map<string, { leadId: string; createdAt: Date }>();
  if (!candidates.length) return found;
  const leads = new Map((await prisma.lead.findMany({
    where: { lead_id: { in: candidates.map(item => item.leadId) }, created_at: { gte: since } },
    select: {
      lead_id: true, email: true, phone: true, created_at: true,
      deals: { where: { legacy_order_id: { not: null } }, select: { legacy_order_id: true } },
      consent_snapshots: { where: { effective_at: { lte: new Date(now) } }, orderBy: [{ effective_at: "desc" }, { created_at: "desc" }], take: 1, select: { ad_user_data: true } },
    },
  })).map(lead => [lead.lead_id.toLowerCase(), lead]));
  for (const { order, leadId } of candidates) {
    const lead = leads.get(leadId);
    if (lead?.consent_snapshots[0]?.ad_user_data === "GRANTED" && buildHashedUserIdentifiers(lead.email, lead.phone).length && lead.deals.every(deal => deal.legacy_order_id === order.id)) found.set(order.id, { leadId: lead.lead_id, createdAt: lead.created_at });
  }
  return found;
}

/** Bridge verified legacy workflow facts into the existing immutable events/outboxes. Never calls Google. */
export async function reconcileLegacyGoogleAdsOutcomes() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
  const payload = (workspace?.payload || {}) as Row;
  const orders: Row[] = legacyProjectsIncludingArchive(payload);
  const points = await prisma.acquisitionTouchpoint.findMany({
    where: { OR: [{ legacy_order_id: { not: null } }, { lead_id: { in: orders.flatMap(order => leadIdOf(order) ?? []) } }] },
    orderBy: { captured_at: "asc" },
  });
  const pointFor = (order: Row) => points.find(item => item.legacy_order_id === order.id)
    ?? points.find(item => typeof order.canonicalLeadId === "string" && item.lead_id === order.canonicalLeadId && (!item.legacy_order_id || item.legacy_order_id === order.id));
  const contactLeads = await consentedContactOnlyLeads(orders, points, order => Boolean(pointFor(order)));
  let recorded = 0, failed = 0;
  for (const order of orders) {
    const point = pointFor(order);
    const contact = point ? undefined : contactLeads.get(order.id);
    const source = point ?? (contact && { lead_id: contact.leadId, client_id: null, acquisition_touchpoint_id: null, session_attributes: null });
    const eventSource = (source?.session_attributes as Row)?.source_channel === "PHONE" ? "PHONE" : "OTHER";
    try {
      await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`google-ads:legacy:${order.id}`}))`;
        const deal = source ? await tx.deal.findFirst({ where: { legacy_order_id: order.id }, orderBy: { created_at: "asc" } }) : null;
        // A contact-only lead never feeds a project whose own deal belongs to another lead.
        if (source && !(contact && deal?.lead_id && deal.lead_id !== contact.leadId)) {
          for (const { stage, key, at } of stageFacts(order)) {
            if (contact && at < contact.createdAt) continue;
            await ensureQualifiedLeadConversion(tx, { dealId: deal?.deal_id, leadId: source.lead_id, clientId: source.client_id, attributionTouchpointId: source.acquisition_touchpoint_id, pipelineStatusCode: stage, occurredAt: at, eventSource });
            if (source.lead_id && !contact) await enqueueLeadStage(tx, { leadId: source.lead_id, stageCode: stage, occurredAt: at, eventId: `legacy-${order.id}-${key}-${at.toISOString()}` });
          }
          const sale = legacyGoogleAdsSale(order);
          if (sale && !(contact && sale.occurredAt < contact.createdAt)) {
            await ensureClosedWonConversion(tx, { ...sale, dealId: deal?.deal_id, legacyOrderId: order.id, leadId: source.lead_id, clientId: source.client_id, attributionTouchpointId: source.acquisition_touchpoint_id, currency: "USD", eventSource, skipMeta: Boolean(contact) });
            recorded += 1;
          }
        }
        const original = await tx.conversionEvent.findFirst({ where: { event_type: "converted_lead", OR: [{ transaction_id: `crm-project-${order.id}-sale` }, { deal: { legacy_order_id: order.id } }] }, orderBy: { created_at: "asc" } });
        if (!original || original.conversion_value === null) return;
        const refunds: Row[] = (Array.isArray(payload.finance?.transactions) ? payload.finance.transactions : []).filter((item: Row) => item.orderId === order.id && item.type === "expense" && item.category === "refund");
        const refunded = refunds.reduce<Prisma.Decimal>((total, item) => total.plus(new Prisma.Decimal(Math.abs(Number(item.amount) || 0))), new Prisma.Decimal(0));
        const cancelled = ["cancelled", "canceled", "lost"].includes(order.status);
        // Retractions are terminal even when their occurrence was backdated.
        const latest = await tx.conversionAdjustment.findFirst({ where: { conversion_event_id: original.conversion_event_id }, orderBy: [{ adjustment_type: "desc" }, { occurred_at: "desc" }, { created_at: "desc" }] });
        const refundRemoved = !refunded.gt(0) && latest?.financial_reference_id.startsWith(`legacy-project-${order.id}-revision-`);
        if (!cancelled && !refunded.gt(0) && !refundRemoved) return;
        const remaining = Prisma.Decimal.max(0, original.conversion_value.minus(refunded));
        const retract = cancelled || remaining.eq(0);
        if (latest?.adjustment_type === "RETRACTION" || (!retract && latest?.adjustment_type === "RESTATEMENT" && latest.adjusted_value?.eq(remaining))) return;
        const revision = await tx.conversionAdjustment.count({ where: { conversion_event_id: original.conversion_event_id } });
        await createConversionAdjustment(tx, {
          conversionEventId: original.conversion_event_id,
          financialReferenceId: `legacy-project-${order.id}-revision-${revision + 1}`,
          adjustmentType: retract ? "RETRACTION" : "RESTATEMENT",
          ...(retract ? {} : { adjustedValue: remaining }),
          currency: original.currency, occurredAt: new Date(), reason: cancelled ? "Project cancelled in CRM" : refundRemoved ? "Customer refund removed in CRM" : "Recorded customer refunds",
        });
      });
    } catch (error) {
      failed += 1;
      console.error("[google-ads] legacy project reconciliation failed", { project_id: order.id, code: error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "invalid_project_outcome" });
    }
  }
  return { recorded, failed };
}
