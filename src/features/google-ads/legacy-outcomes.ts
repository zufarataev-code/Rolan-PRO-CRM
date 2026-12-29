import { legacyProjectsIncludingArchive } from "@/features/legacy-crm/project-archive";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { ensureClosedWonConversion, ensureQualifiedLeadConversion } from "./conversion-events";
import { createConversionAdjustment } from "./conversion-adjustments";
import { buildHashedUserIdentifiers } from "./normalization";
import { enqueueLeadStage } from "@/features/meta-capi/events";

type Row = Record<string, any>;

const LEAD_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Google's 63 days run from the last associated click (support article 15081888), not from the lead. A contact-only
// lead records no click, so its creation date is only a conservative local eligibility estimate: the click came first,
// so a lead older than this cannot be inside the window. A younger lead is no proof that its click still is.
const ENHANCED_LEAD_WINDOW_MS = 63 * 86_400_000;

function leadIdOf(order: Row) {
  const id = order.canonicalLeadId;
  return typeof id === "string" && LEAD_ID.test(id) ? id.toLowerCase() : null;
}

// `key` names the stage in the Meta event id of attributed projects, whichever timeline fact dated it.
const STAGE_FACTS = [
  { stage: "CONSULTATION_SCHEDULED", key: "consultation_scheduled", timelineKeys: ["consultation_scheduled"] },
  { stage: "PROPOSAL_SENT", key: "proposal_sent", timelineKeys: ["proposal_sent", "premium_proposal_sent"] },
];

/** The dated pipeline stages a project's timeline records; facts without a valid date are skipped. */
function stageFacts(order: Row) {
  const timeline: Row[] = Array.isArray(order.timeline) ? order.timeline : [];
  return STAGE_FACTS.flatMap(({ stage, key, timelineKeys }) => {
    const at = new Date(timeline.find(item => timelineKeys.includes(item.key))?.at || "");
    return Number.isNaN(at.getTime()) ? [] : [{ stage, key, at }];
  });
}

export function legacyGoogleAdsSale(order: Row) {
  const accepted = (Array.isArray(order.timeline) ? order.timeline : []).find((item: Row) => item.key === "accepted_by_payment");
  const amount = Number(order.projectEstimateSnapshot?.revenue);
  const date = new Date(accepted?.at || "");
  const paid = Array.isArray(order.payments) && order.payments.length
    ? order.payments.reduce((total: number, payment: Row) => total + (Number(payment.amount) || 0), 0) : Number(order.paid);
  return accepted && !Number.isNaN(date.getTime()) && order.depositReceived === true && paid > 0 && Number.isFinite(amount) && amount > 0
    ? { occurredAt: date, conversionValue: new Prisma.Decimal(amount) } : null;
}

type ContactLead = { leadId: string; createdAt: Date };

/** A contact-only outcome counts from the lead's creation up to the reconciliation time, never ahead of it. */
const countsForContact = (contact: ContactLead, at: Date, asOf: Date) => at >= contact.createdAt && at <= asOf;

/**
 * A signed website lead can hold its own granted consent and contact with no acquisition touchpoint. It feeds
 * Google only for the one project that names it: never through another job, a shared client or a stale link.
 * One bounded lead query covers only recent, unlinked outcomes, so no historical backlog is loaded or replayed.
 * Everything is judged at the one `asOf` time of the reconciliation pass: the window, the facts and the consent.
 */
async function consentedContactOnlyLeads(orders: Row[], points: Array<{ lead_id: string | null }>, hasPoint: (order: Row) => boolean, asOf: Date) {
  const claims = new Map<string, number>();
  for (const order of orders) {
    const id = leadIdOf(order);
    if (id) claims.set(id, (claims.get(id) ?? 0) + 1);
  }
  const touched = new Set(points.map(point => point.lead_id));
  const since = new Date(asOf.getTime() - ENHANCED_LEAD_WINDOW_MS);
  const candidates = orders.flatMap(order => {
    const leadId = leadIdOf(order);
    if (!leadId || claims.get(leadId) !== 1 || touched.has(leadId) || hasPoint(order)) return [];
    if (typeof order.id !== "string" || !order.id || order.id.length > 120) return [];
    const sale = legacyGoogleAdsSale(order);
    const factDates = [...stageFacts(order).map(fact => fact.at), ...(sale ? [sale.occurredAt] : [])];
    // A fact dated after `asOf` cannot make the project a candidate, whatever its other facts say.
    return factDates.some(at => at >= since && at <= asOf) ? [{ order, leadId }] : [];
  });
  const found = new Map<string, ContactLead>();
  if (!candidates.length) return found;
  const leads = new Map((await prisma.lead.findMany({
    where: { lead_id: { in: candidates.map(item => item.leadId) }, created_at: { gte: since } },
    select: {
      lead_id: true, email: true, phone: true, created_at: true,
      deals: { where: { legacy_order_id: { not: null } }, select: { legacy_order_id: true } },
      consent_snapshots: { where: { effective_at: { lte: asOf } }, orderBy: [{ effective_at: "desc" }, { created_at: "desc" }], take: 1, select: { ad_user_data: true } },
    },
  })).map(lead => [lead.lead_id.toLowerCase(), lead]));
  for (const { order, leadId } of candidates) {
    const lead = leads.get(leadId);
    if (!lead) continue;
    const granted = lead.consent_snapshots[0]?.ad_user_data === "GRANTED";
    const contactable = buildHashedUserIdentifiers(lead.email, lead.phone).length > 0;
    const boundOnlyHere = lead.deals.every(deal => deal.legacy_order_id === order.id);
    if (granted && contactable && boundOnlyHere) found.set(order.id, { leadId: lead.lead_id, createdAt: lead.created_at });
  }
  return found;
}

const LEGACY_RECONCILE_BATCH = 40;
const LEGACY_RECONCILE_BACKOFF_MS = 10 * 60 * 1000;
const yieldEventLoop = () => new Promise<void>((resolve) => setImmediate(resolve));

type LegacyReconcileState = { running: boolean; pausedUntil: number; cursor: number };
const legacyState = (): LegacyReconcileState => {
  const holder = globalThis as unknown as { __rolanproLegacyAdsReconcile?: LegacyReconcileState };
  holder.__rolanproLegacyAdsReconcile ??= { running: false, pausedUntil: 0, cursor: 0 };
  return holder.__rolanproLegacyAdsReconcile;
};

/** Tests share one process; a timed-out pass must not skip the next fixture. */
export function resetLegacyReconcileStateForTests() {
  const state = legacyState();
  state.running = false;
  state.pausedUntil = 0;
  state.cursor = 0;
}

function prismaCode(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError ? error.code : "";
}

function orderRefunds(payload: Row, orderId: string) {
  return (Array.isArray(payload.finance?.transactions) ? payload.finance.transactions : [])
    .filter((item: Row) => item.orderId === orderId && item.type === "expense" && item.category === "refund");
}

function orderCancelled(order: Row) {
  return ["cancelled", "canceled", "lost"].includes(order.status);
}

/** Sale rows already stored for these projects, or null when the lookup itself cannot run. */
async function recordedSaleOrderIds(orderIds: string[]): Promise<Set<string> | null> {
  if (!orderIds.length) return new Set();
  try {
    const rows = await prisma.conversionEvent.findMany({
      where: {
        event_type: "converted_lead",
        OR: [
          { transaction_id: { in: orderIds.map((id) => `crm-project-${id}-sale`) } },
          { deal: { legacy_order_id: { in: orderIds } } },
        ],
      },
      select: { transaction_id: true, deal: { select: { legacy_order_id: true } } },
    });
    const found = new Set<string>();
    for (const row of rows) {
      if (row.deal?.legacy_order_id) found.add(row.deal.legacy_order_id);
      const match = /^crm-project-(.+)-sale$/.exec(row.transaction_id);
      if (match) found.add(match[1]);
    }
    return found;
  } catch {
    return null;
  }
}

/** Bridge verified legacy workflow facts into the existing immutable events/outboxes. Never calls Google. */
export async function reconcileLegacyGoogleAdsOutcomes() {
  const state = legacyState();
  if (state.running) return { recorded: 0, failed: 0 };
  if (Date.now() < state.pausedUntil) return { recorded: 0, failed: 0 };
  state.running = true;
  try {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    const payload = (workspace?.payload || {}) as Row;
    const orders: Row[] = legacyProjectsIncludingArchive(payload);
    const points = await prisma.acquisitionTouchpoint.findMany({
      where: { OR: [{ legacy_order_id: { not: null } }, { lead_id: { in: orders.flatMap(order => leadIdOf(order) ?? []) } }] },
      orderBy: { captured_at: "asc" },
    });
    const pointFor = (order: Row) => points.find(item => item.legacy_order_id === order.id)
      ?? points.find(item => typeof order.canonicalLeadId === "string" && item.lead_id === order.canonicalLeadId && (!item.legacy_order_id || item.legacy_order_id === order.id));
    const asOf = new Date(); // one reconciliation time for every window, fact and consent decision below
    const contactLeads = await consentedContactOnlyLeads(orders, points, order => Boolean(pointFor(order)), asOf);
    const saleIds = await recordedSaleOrderIds(orders.flatMap(order => typeof order.id === "string" && order.id ? [order.id] : []));
    const work = orders.filter((order) => {
      if (typeof order.id !== "string" || !order.id) return false;
      const point = pointFor(order);
      const contact = point ? undefined : contactLeads.get(order.id);
      if (point || contact) return true;
      if (orderCancelled(order) || orderRefunds(payload, order.id).length) return true;
      // A sale already recorded may still need a refund-removal restatement.
      return saleIds === null || saleIds.has(order.id);
    });
    if (state.cursor >= work.length) state.cursor = 0;
    const start = state.cursor;
    const batch = work.slice(start, start + LEGACY_RECONCILE_BATCH);
    let recorded = 0, failed = 0;
    let attempted = 0;
    for (const order of batch) {
      attempted += 1;
      const point = pointFor(order);
      const contact = point ? undefined : contactLeads.get(order.id);
      const source = point ?? (contact && { lead_id: contact.leadId, client_id: null, acquisition_touchpoint_id: null, session_attributes: null });
      const eventSource = (source?.session_attributes as Row)?.source_channel === "PHONE" ? "PHONE" : "OTHER";
      // Attributed projects keep their existing behavior; only a contact-only outcome is held to its lead and `asOf`.
      const counts = (at: Date) => !contact || countsForContact(contact, at, asOf);
      try {
        await prisma.$transaction(async tx => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`google-ads:legacy:${order.id}`}))`;
          const deal = source ? await tx.deal.findFirst({ where: { legacy_order_id: order.id }, orderBy: { created_at: "asc" } }) : null;
          // A contact-only lead never feeds a project whose own deal belongs to another lead.
          const dealOwnedElsewhere = Boolean(contact && deal?.lead_id && deal.lead_id !== contact.leadId);
          if (source && !dealOwnedElsewhere) {
            for (const { stage, key, at } of stageFacts(order)) {
              if (!counts(at)) continue;
              await ensureQualifiedLeadConversion(tx, { dealId: deal?.deal_id, leadId: source.lead_id, clientId: source.client_id, attributionTouchpointId: source.acquisition_touchpoint_id, pipelineStatusCode: stage, occurredAt: at, eventSource });
              if (source.lead_id && !contact) await enqueueLeadStage(tx, { leadId: source.lead_id, stageCode: stage, occurredAt: at, eventId: `legacy-${order.id}-${key}-${at.toISOString()}` });
            }
            const sale = legacyGoogleAdsSale(order);
            if (sale && counts(sale.occurredAt)) {
              await ensureClosedWonConversion(tx, { ...sale, dealId: deal?.deal_id, legacyOrderId: order.id, leadId: source.lead_id, clientId: source.client_id, attributionTouchpointId: source.acquisition_touchpoint_id, currency: "USD", eventSource, skipMeta: Boolean(contact) });
              recorded += 1;
            }
          }
          const original = await tx.conversionEvent.findFirst({ where: { event_type: "converted_lead", OR: [{ transaction_id: `crm-project-${order.id}-sale` }, { deal: { legacy_order_id: order.id } }] }, orderBy: { created_at: "asc" } });
          if (!original || original.conversion_value === null) return;
          const refunds: Row[] = orderRefunds(payload, order.id);
          const refunded = refunds.reduce<Prisma.Decimal>((total, item) => total.plus(new Prisma.Decimal(Math.abs(Number(item.amount) || 0))), new Prisma.Decimal(0));
          const cancelled = orderCancelled(order);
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
        }, { maxWait: 2_000, timeout: 5_000 });
      } catch (error) {
        const code = prismaCode(error);
        // A concurrent writer already stored the same conversion or receipt.
        if (code === "P2002") continue;
        failed += 1;
        console.error("[google-ads] legacy project reconciliation failed", { project_id: order.id, code: code || "invalid_project_outcome" });
        if (code === "P2028") {
          // Keep the timed-out project and the rest of this batch for the next pass.
          state.cursor = start + attempted - 1;
          state.pausedUntil = Date.now() + LEGACY_RECONCILE_BACKOFF_MS;
          return { recorded, failed };
        }
      }
      await yieldEventLoop();
    }
    state.cursor = start + batch.length >= work.length ? 0 : start + batch.length;
    return { recorded, failed };
  } finally {
    state.running = false;
  }
}
