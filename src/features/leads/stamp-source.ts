import type { Prisma } from "@prisma/client";

import { resolveLeadSource, type LeadSourceEvidence, type LeadSourceTag } from "./source-tag";

type StampClient = {
  lead: { update: (args: { where: { lead_id: string }; data: Prisma.LeadUpdateInput }) => Promise<unknown> };
  leadSourceSetting?: { findUnique: (args: { where: { setting_key: string } }) => Promise<{ ai_enabled: boolean } | null> };
};

function rawEvidence(evidence: LeadSourceEvidence, backfill: boolean) {
  return JSON.stringify({
    channel: evidence.channel || null,
    utm_source: evidence.utmSource || null,
    utm_medium: evidence.utmMedium || null,
    utm_campaign: evidence.utmCampaign || null,
    gclid: evidence.gclid ? "present" : null,
    gbraid: evidence.gbraid ? "present" : null,
    wbraid: evidence.wbraid ? "present" : null,
    fbclid: evidence.fbclid ? "present" : null,
    referrer: evidence.referrer || null,
    referral_code: evidence.referralCode ? "present" : null,
    google_lead_form: evidence.googleLeadForm === true,
    callrail_source: evidence.callrailSource || null,
    ...(backfill ? { backfill: true } : {}),
  });
}

/** backfill: the tag was worked out later from what an older lead kept, not when it arrived. */
export function sourceColumns(tag: LeadSourceTag, evidence: LeadSourceEvidence, backfill = false) {
  return {
    source_tag: tag.code,
    source_tag_detail: tag.detail,
    source_tag_method: tag.method,
    source_tag_confidence: tag.confidence,
    source_raw: rawEvidence(evidence, backfill),
    source_tag_at: new Date(),
  };
}

/** Rules first. The AI stub runs only when the setting row says so. */
export async function stampLeadSource(tx: StampClient, leadId: string, evidence: LeadSourceEvidence) {
  let aiEnabled = false;
  try {
    const setting = await tx.leadSourceSetting?.findUnique({ where: { setting_key: "default" } });
    aiEnabled = setting?.ai_enabled === true;
  } catch {
    aiEnabled = false;
  }
  const tag = resolveLeadSource(evidence, aiEnabled);
  await tx.lead.update({ where: { lead_id: leadId }, data: sourceColumns(tag, evidence) });
  return tag;
}
