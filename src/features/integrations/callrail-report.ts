import { prisma } from "@/lib/db";
import { normalizePhoneE164 } from "@/features/google-ads/normalization";
import { residentialReport } from "@/features/google-ads/residential-delivery";
import { RESIDENTIAL } from "@/features/google-ads/residential-phone";
import { CALLRAIL_ACTION } from "./callrail-core";
import { afterMiss, CALLBACK_ACTION, missedInquiry } from "./callrail-recovery";

// The website pool's numeric CallRail ID. Dedicated ad lines and unrecognised
// tracker IDs must never become website acquisition candidates by inference.
const WEBSITE_POOL = RESIDENTIAL.pool;

export async function callrailRecoveryReport(now = new Date()) {
  const since = new Date(now.getTime() - 90 * 86400_000);
  const totals = {
    residential: await residentialReport(now).catch(() => ({ unavailable: true })),
    since: since.toISOString(), through: now.toISOString(), missed_inquiries: 0,
    callback_attempts: 0, confirmed_contacts: 0, paid_website_candidates: 0,
    excluded_missing_phone: 0, excluded_wrong_phone: 0, excluded_shared_number: 0, awaiting_confirmation: 0, expired_unconfirmed: 0,
  };
  const leads = await prisma.lead.findMany({
    where: { external_source: "callrail", created_at: { gte: since, lte: now },
      pipeline_status: { status_code: { not: "SPAM" } } },
    select: { pipeline_status: { select: { status_code: true } }, lead_id: true, external_submission_id: true, contact_tag: true, phone: true,
      acquisition_touchpoints: { select: { session_attributes: true, gclid: true, gbraid: true, wbraid: true } } },
  });
  if (!leads.length) return totals;
  // A form or second CRM lead for this number makes automatic credit unsafe.
  const phones = await prisma.lead.findMany({ where: { phone: { not: null } }, select: { phone: true } });
  const owners = new Map<string, number>();
  for (const row of phones) {
    const phone = normalizePhoneE164(row.phone);
    if (phone) owners.set(phone, (owners.get(phone) ?? 0) + 1);
  }
  const activities = await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: { in: leads.map(l => l.lead_id) },
      action_key: { in: [CALLRAIL_ACTION, CALLBACK_ACTION, "lead.stage_changed", "lead.contact_tag_changed"] } },
    orderBy: { created_at: "desc" },
    select: { entity_id: true, action_key: true, created_at: true, actor_user_id: true, metadata: true },
  });
  const history = new Map<string, typeof activities>();
  for (const row of activities) {
    if (!row.entity_id) continue;
    if (!history.has(row.entity_id)) history.set(row.entity_id, []);
    history.get(row.entity_id)!.push(row);
  }
  for (const lead of leads) {
    const rows = history.get(lead.lead_id) ?? [];
    const original = rows.find(row => row.action_key === CALLRAIL_ACTION &&
      missedInquiry(row.metadata)?.callKey === lead.external_submission_id);
    const miss = missedInquiry(original?.metadata ?? null);
    const phone = normalizePhoneE164(lead.phone);
    if (!miss || miss.ended > now.getTime()) continue;
    if (!phone) { totals.excluded_missing_phone++; continue; }
    if (lead.contact_tag === "WRONG_PHONE") { totals.excluded_wrong_phone++; continue; }
    if (owners.get(phone) !== 1) { totals.excluded_shared_number++; continue; }
    totals.missed_inquiries++;
    totals.callback_attempts += rows.filter(row => row.action_key === CALLBACK_ACTION &&
      (row.metadata as { original_call_key?: string } | null)?.original_call_key === miss.callKey).length;
    // REACHED works even when the salesperson calls from an ordinary phone.
    // A correction or removal in the CRM also corrects this derived report.
    const latest = rows.find(row =>
      (row.action_key === "lead.contact_tag_changed" || row.action_key === "lead.stage_changed") &&
      (row.metadata as { contact_tag?: string } | null)?.contact_tag === "REACHED");
    const confirmed = lead.contact_tag === "REACHED" && latest?.actor_user_id &&
      afterMiss(miss, latest.created_at.getTime()) && latest.created_at <= now;
    if (!confirmed) {
      if (afterMiss(miss, now.getTime())) totals.awaiting_confirmation++;
      else totals.expired_unconfirmed++;
      continue;
    }
    totals.confirmed_contacts++;
    if (lead.pipeline_status.status_code === "DISQUALIFIED" || miss.first !== true || miss.tracker !== WEBSITE_POOL) continue;
    const paid = lead.acquisition_touchpoints.some(point => {
      const attr = point.session_attributes as { provider?: string; call_id?: string } | null;
      return attr?.provider === "callrail" && attr.call_id === miss.callKey.split(":")[1] &&
        [point.gclid, point.gbraid, point.wbraid].some(id => id && /^[a-zA-Z0-9_-]+$/.test(id));
    });
    if (paid) totals.paid_website_candidates++;
  }
  return totals;
}
