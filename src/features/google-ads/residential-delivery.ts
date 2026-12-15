import { prisma } from "@/lib/db";
import { Prisma } from "@prisma/client";
import { CALLRAIL_ACTION } from "@/features/integrations/callrail-core";
import { normalizePhoneE164 } from "./normalization";
import { evaluatePhone, phoneProof, RESIDENTIAL as R, verifiedClick } from "./residential-phone";
import { GOOGLE_ADS_DEFAULT_SETTING_KEY } from "./conversion-events";
import { effectiveGoogleAdsUploadEnabled } from "./delivery-mode";

// Give a form or a correction time to arrive before the next ten-minute sync.
// Late conflicts are reported for individual reconciliation, never auto-replayed.
const SETTLE_MS = 24 * 3600_000;
const rule = "residential-phone-v1";

// A workspace client may not have a native client row until the proposal
// is published. Read only matching identities and their active/archive links.
// The left join retains unlinked clients so they also block a new acquisition.
async function workspaceContacts(suffixes: string[]) {
  if (!suffixes.length) return [];
  return prisma.$queryRaw<Array<{ phone: string; linked: string | null; created: string | null }>>`
    SELECT client->>'phone' AS phone, project->>'canonicalLeadId' AS linked,
           client->>'createdAt' AS created
    FROM legacy_workspaces w
    CROSS JOIN LATERAL jsonb_array_elements(NULLIF(w.payload->'clients', 'null'::jsonb)) AS client
    LEFT JOIN LATERAL jsonb_array_elements(
      COALESCE(NULLIF(w.payload->'orders', 'null'::jsonb), '[]'::jsonb) ||
      COALESCE(NULLIF(w.payload->'archivedOrders', 'null'::jsonb), '[]'::jsonb)
    ) AS project ON project->>'clientId' = NULLIF(client->>'id', '')
    WHERE w.workspace_id = 'primary'
      AND right(regexp_replace(client->>'phone', '[^0-9]', '', 'g'), 7) IN (${Prisma.join(suffixes)})
  `;
}

async function examine(now: Date, leadId?: string) {
  const key = process.env.CALLRAIL_WEBHOOK_SIGNING_KEY?.trim();
  const leads = await prisma.lead.findMany({
    where: {
      ...(leadId ? { lead_id: leadId } : {}),
      external_source: "callrail", created_at: { gte: new Date(+now - 90 * 86400_000), lte: now },
      acquisition_touchpoints: { some: { google_ads_customer_id: R.account, google_ads_campaign_id: R.campaign } },
    },
    select: {
      lead_id: true, external_source: true, external_submission_id: true, phone: true, contact_tag: true, created_at: true,
      pipeline_status: { select: { status_code: true } },
      consent_snapshots: { where: { effective_at: { lte: now } }, orderBy: [{ effective_at: "desc" }, { created_at: "desc" }],
        take: 1, select: { ad_user_data: true } },
      acquisition_touchpoints: { select: { acquisition_touchpoint_id: true, google_ads_customer_id: true,
        google_ads_campaign_id: true, session_attributes: true, captured_at: true, landing_page: true,
        gclid: true, gbraid: true, wbraid: true } },
      conversion_events: { where: { event_type: R.event }, select: {
        upload_outboxes: { select: { processing_status: true } } } },
    },
  });
  if (!leads.length) return [];
  const clicks = leads.flatMap(l => l.acquisition_touchpoints.flatMap(p => Object.values(verifiedClick(p) ?? {})));
  const suffixes = [...new Set(leads.flatMap(l => normalizePhoneE164(l.phone)?.slice(-7) ?? []))];
  // Narrow the query before comparing full E.164 numbers. Only an existing
  // client created from the same inquiry may share its original number.
  const [phones, receipts, uses, workspace] = await Promise.all([
    suffixes.length ? prisma.$queryRaw<Array<{ phone: string; linked: string | null; created_at: Date }>>`
      SELECT phone, NULL::text AS linked, created_at FROM leads
      WHERE right(regexp_replace(phone, '[^0-9]', '', 'g'), 7) IN (${Prisma.join(suffixes)})
      UNION ALL
      SELECT c.phone, d.lead_id::text AS linked, c.created_at FROM clients c
      LEFT JOIN deals d ON d.client_id = c.client_id
      WHERE right(regexp_replace(c.phone, '[^0-9]', '', 'g'), 7) IN (${Prisma.join(suffixes)})
    ` : [],
    prisma.activityLog.findMany({ where: { entity_type: "lead", entity_id: { in: leads.map(l => l.lead_id) },
      action_key: { in: [CALLRAIL_ACTION, "lead.stage_changed", "lead.contact_tag_changed"] } },
      select: { entity_id: true, action_key: true, created_at: true, actor_user_id: true, metadata: true } }),
    prisma.acquisitionTouchpoint.findMany({ where: { OR: [
      { gclid: { in: clicks } }, { gbraid: { in: clicks } }, { wbraid: { in: clicks } },
    ] }, select: { gclid: true, gbraid: true, wbraid: true } }),
    workspaceContacts(suffixes),
  ]);
  return leads.map(lead => {
    const phone = normalizePhoneE164(lead.phone);
    const owners = phones.filter(row => normalizePhoneE164(row.phone) === phone &&
      !(row.linked === lead.lead_id && row.created_at >= lead.created_at));
    const shared = workspace.some(row => normalizePhoneE164(row.phone) === phone &&
      !(row.linked === lead.lead_id && Date.parse(row.created ?? "") >= +lead.created_at));
    const click = Object.values(verifiedClick(lead.acquisition_touchpoints[0]) ?? {})[0];
    const uniqueClick = click && uses.filter(p => Object.values(p).includes(click)).length === 1;
    const proof = key && phone && owners.length === 1 && !shared && uniqueClick && lead.external_submission_id
      ? phoneProof(key, lead.external_submission_id, phone) : null;
    const result = evaluatePhone(lead, receipts.filter(r => r.entity_id === lead.lead_id), proof, now);
    return {
      leadId: lead.lead_id, result, settled: result.ok && +now - +result.occurredAt >= SETTLE_MS,
      state: lead.conversion_events[0]?.upload_outboxes[0]?.processing_status,
    };
  });
}

export async function residentialReport(now: Date) {
  const totals = { reviewed: 0, answered: 0, recovered: 0, settling: 0, confirmed_by_google: 0,
    needs_review: 0, excluded: {} as Record<string, number> };
  for (const { result, state, settled } of await examine(now)) {
    totals.reviewed++;
    if (!result.ok) totals.excluded[result.reason] = (totals.excluded[result.reason] || 0) + 1;
    else {
      if (result.kind === "recovered") totals.recovered++;
      else totals.answered++;
      if (!settled) totals.settling++;
    }
    if (state === "confirmed") totals.confirmed_by_google++;
    if (state && (!result.ok || ["needs_operator_action", "suppressed"].includes(state))) totals.needs_review++;
  }
  return totals;
}

export async function reconcileResidentialPhones(now = new Date()) {
  const settings = await prisma.googleAdsIntegrationSetting.findUnique({ where: { setting_key: GOOGLE_ADS_DEFAULT_SETTING_KEY } });
  if (!effectiveGoogleAdsUploadEnabled(settings?.upload_enabled) || settings?.conversion_owner_customer_id !== R.account ||
      [settings.qualified_lead_action_id, settings.converted_lead_action_id].includes(R.action)) return;
  await prisma.conversionUploadOutbox.updateMany({
    where: { action_id: R.action, destination_account_id: R.account, processing_status: "submitting",
      updated_at: { lt: new Date(+now - 10 * 60_000) } },
    data: { processing_status: "needs_operator_action", last_error: { code: "phone_import_unconfirmed" } },
  });
  for (const { leadId, result, state, settled } of await examine(now)) {
    if (!result.ok || state || !settled) continue;
    // No historical backfill. Only a newly signed first call carries the proof.
    const snapshot = { event_type: R.event, kind: result.kind };
    await prisma.$transaction(async tx => {
      // Prisma can emulate upserts with a read followed by an insert.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('residential-phone'), hashtext(${leadId}))`;
      const event = await tx.conversionEvent.upsert({
        where: { transaction_id: result.transactionId }, update: {},
        create: {
          lead_id: leadId, business_object_type: "lead", business_object_id: leadId,
          event_type: R.event, occurred_at: result.occurredAt, event_source: "PHONE",
          attribution_touchpoint_id: result.pointId, transaction_id: result.transactionId,
          currency: "USD", rule_version: rule, payload_snapshot: snapshot,
        },
      });
      if (event.event_type !== R.event || event.lead_id !== leadId) return;
      const destination = { destination_account_id: R.account, action_id: R.action, transaction_id: result.transactionId };
      await tx.conversionUploadOutbox.upsert({
        where: { destination_account_id_action_id_transaction_id: destination }, update: {},
        create: { ...destination, conversion_event_id: event.conversion_event_id,
          processing_status: "queued", payload_snapshot: snapshot },
      });
    });
  }
}

// Don't trust a queued decision after consent, contact or sales data changes.
export async function recheckResidentialPhone(
  job: { action_id: string; destination_account_id: string; transaction_id: string;
    conversion_event: { event_type: string; lead_id: string | null; occurred_at: Date;
      transaction_id: string; attribution_touchpoint_id: string | null; rule_version: string; event_source: string } },
  account: string | null | undefined, now = new Date(),
) {
  const e = job.conversion_event;
  if (job.action_id !== R.action || job.destination_account_id !== R.account || account !== R.account ||
      e.event_type !== R.event || !e.lead_id || e.rule_version !== rule || e.event_source !== "PHONE") return null;
  const row = (await examine(now, e.lead_id))[0];
  const r = row?.result;
  return row?.settled && r?.ok && r.pointId === e.attribution_touchpoint_id && +r.occurredAt === +e.occurred_at &&
    r.transactionId === e.transaction_id && r.transactionId === job.transaction_id ? r.click : null;
}
