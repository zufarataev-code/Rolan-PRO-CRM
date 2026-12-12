import { createHmac } from "node:crypto";
import { prisma } from "@/lib/db";
import { persistLeadAttribution } from "@/features/google-ads/attribution";
import { sendLeadFirstTouch } from "@/features/sales/lead-first-touch";
import { enqueueLeadReceived } from "@/features/meta-capi/events";
import { MetaLeadError, normalizeMetaLead, type MetaLeadNotification } from "./meta-lead-ads-core";
import { APPROVED_META_SERVICE_SMS_FORMS, metaServiceCheckbox, metaServiceSmsEvidence } from "./meta-service-sms";

const SOURCE = "meta_lead_ads";
export async function importMetaLead(notification: MetaLeadNotification, token: string, appSecret: string, serviceForms = APPROVED_META_SERVICE_SMS_FORMS) {
  const where = { external_source_external_submission_id: { external_source: SOURCE, external_submission_id: notification.lead_id } };
  // A retry of a committed lead needs neither a fresh token nor another provider read.
  const existing = await prisma.lead.findUnique({ where, select: { lead_id: true } });
  if (existing) return { lead_id: existing.lead_id, duplicate: true };
  const url = new URL(`https://graph.facebook.com/v26.0/${notification.lead_id}`);
  const fields = "id,created_time,form_id,field_data,ad_id,ad_name,adset_id,adset_name,campaign_id,campaign_name,platform,is_organic";
  url.searchParams.set("appsecret_proof", createHmac("sha256", appSecret).update(token).digest("hex"));
  const checkbox = metaServiceCheckbox(serviceForms, notification.form_id);
  const read = () => fetch(url, { headers: { authorization: `Bearer ${token}` }, cache: "no-store", signal: AbortSignal.timeout(8000) });
  let requestedCheckbox = checkbox !== null;
  url.searchParams.set("fields", requestedCheckbox ? fields + ",custom_disclaimer_responses" : fields);
  let response = await read();
  if (checkbox && (response.status === 400 || response.status === 403)) {
    // A restricted optional field must not drop the quote, email or manager task.
    requestedCheckbox = false;
    url.searchParams.set("fields", fields);
    response = await read();
  }
  // Keep Graph responses, tokens and contact data out of HTTP errors and logs.
  if (!response.ok) throw new MetaLeadError("lead_retrieval_failed", 503);
  const providerLead = await response.json();
  const lead = normalizeMetaLead(providerLead, notification);
  const serviceSms = metaServiceSmsEvidence(checkbox, requestedCheckbox ? providerLead.custom_disclaimer_responses : undefined, lead.phone, lead.createdAt);
  const result = await prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('meta-lead-ads'), hashtext(${notification.lead_id}))`;
    const duplicate = await tx.lead.findUnique({ where, select: { lead_id: true } });
    if (duplicate) return { lead_id: duplicate.lead_id, duplicate: true };
    const status = await tx.pipelineStatus.findUnique({ where: { status_code: "NEW_LEAD" }, select: { pipeline_status_id: true } });
    if (!status) throw new MetaLeadError("missing_pipeline_status", 503);
    const { metadata, createdAt, ...contact } = lead;
    const created = await tx.lead.create({ data: { ...contact, source: SOURCE, external_source: SOURCE, external_submission_id: notification.lead_id, pipeline_status_id: status.pipeline_status_id, created_at: createdAt }, select: { lead_id: true } });
    await persistLeadAttribution(tx, created.lead_id, {
      utmSource: metadata.platform || "meta", utmMedium: metadata.is_organic === true ? "organic_social" : metadata.ad_id ? "paid_social" : "social",
      utmCampaign: metadata.campaign_name || metadata.campaign_id, utmTerm: metadata.adset_name || metadata.adset_id,
      utmContent: metadata.ad_name || metadata.ad_id, sessionAttributes: metadata, capturedAt: createdAt,
      consent: { adUserData: "UNKNOWN", adPersonalization: "UNKNOWN", audienceMarketingEligible: false, source: SOURCE },
    });
    const receipt = await tx.activityLog.create({ data: { entity_type: "lead", entity_id: created.lead_id, action_key: "integration.meta_lead_ads.received", message: "Meta instant form enquiry received.", metadata: { ...metadata, service_sms: serviceSms } } });
    await enqueueLeadReceived(tx, { leadId: created.lead_id, occurredAt: receipt.created_at });
    return { lead_id: created.lead_id, duplicate: false };
  });
  // First touch happens after commit; it never throws, so a failed SMS cannot make Meta retry.
  if (!result.duplicate) {
    await sendLeadFirstTouch({ leadId: result.lead_id, name: lead.name, phone: lead.phone, email: lead.email, channel: "meta_lead_ads", smsConsent: serviceSms.granted });
  }
  return result;
}
