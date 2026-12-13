import { persistLeadAttribution } from "@/features/google-ads/attribution";
import { prisma } from "@/lib/db";
import { buildSiteLeadNotes } from "@/features/leads/site-lead-notes";
import { sendLeadFirstTouch } from "@/features/sales/lead-first-touch";
import { leadCallTimeFromForm, leadCallTimeFromMessage } from "@/features/sales/lead-first-touch-core";
import { apiError, apiSuccess } from "@/lib/http/api-response";

type SiteLeadPayload = {
  attribution?: Record<string, any> | null;
  name?: string;
  phone?: string;
  email?: string;
  propertyType?: string;
  serviceType?: string;
  city?: string;
  message?: string;
  smsConsent?: boolean;
  consentSource?: string;
  /** «2026-12-11T10:00» (Los Angeles) — the visitor's choice in «When should we call you?». */
  callTime?: string;
  /** Filled only by bots: the field is hidden from people. */
  company?: string;
};

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as SiteLeadPayload | null;

  const name = body?.name?.trim();
  const phone = body?.phone?.trim();
  const email = body?.email ? body.email.trim().toLowerCase() : undefined;
  const propertyType = body?.propertyType?.trim();
  const serviceType = body?.serviceType?.trim();
  const city = body?.city?.trim();
  const message = body?.message?.trim();
  const smsConsent = body?.smsConsent === true;
  const consentSource = body?.consentSource === "sms_consent_page" ? "sms_consent_page" : body?.consentSource === "website_form" ? "website_form" : "website_landing";
  // A form field people never see: whoever fills it is a bot. It gets a polite «ok» and nothing is saved.
  if (body?.company?.trim()) return apiSuccess({ lead_id: null, sms_consent: false });

  if (!name) {
    return apiError(400, "invalid_payload", "Please enter your name.");
  }

  if (!phone) {
    return apiError(400, "invalid_payload", "Please enter your phone number.");
  }

  if (name.length > 160 || phone.length > 40 || (email && email.length > 191)) {
    return apiError(400, "invalid_payload", "One of the fields is too long.");
  }

  const newLeadStatus =
    (await prisma.pipelineStatus.findUnique({
      where: {
        status_code: "NEW_LEAD",
      },
      select: {
        pipeline_status_id: true,
      },
    })) ??
    (await prisma.pipelineStatus.findUnique({
      where: {
        status_code: "LEAD",
      },
      select: {
        pipeline_status_id: true,
      },
    }));

  if (!newLeadStatus) {
    return apiError(500, "missing_pipeline_status", "Pipeline status for new leads is not configured.");
  }

  if ((message && message.length > 2000) || [propertyType, serviceType, city].some((value) => value && value.length > 120)) {
    return apiError(400, "invalid_payload", "One of the fields is too long.");
  }

  // Owner, 2026-12-10: «клиент написал время для звонка, а CRM не передала это». The form's own field wins;
  // without it, a time is taken from a message that asks for a call.
  const requestedAt = new Date();
  const callTime = leadCallTimeFromForm(body?.callTime, requestedAt) ?? leadCallTimeFromMessage(message, requestedAt);

  const notes = buildSiteLeadNotes({
    consentSource,
    smsConsent,
    serviceType,
    propertyType,
    city,
    message,
    callTime: callTime ? `${callTime.dayLabel} at ${callTime.timeLabel}` : undefined,
  });

  const lead = await prisma.$transaction(async tx => {
    const created = await tx.lead.create({
    data: {
      name,
      phone,
      email: email || null,
      source: consentSource,
      notes: notes || null,
      pipeline_status_id: newLeadStatus.pipeline_status_id,
    },
    select: {
      lead_id: true,
    },
  });
    const attribution = body?.attribution;
    if (attribution && typeof attribution === "object" && !Array.isArray(attribution)) {
      await persistLeadAttribution(tx, created.lead_id, {
        googleAdsCustomerId: attribution.google_ads_customer_id, googleAdsCampaignId: attribution.google_ads_campaign_id,
        gclid: attribution.gclid, gbraid: attribution.gbraid, wbraid: attribution.wbraid,
        landingPage: attribution.landing_page, utmSource: attribution.utm_source, utmMedium: attribution.utm_medium,
        utmCampaign: attribution.utm_campaign, utmTerm: attribution.utm_term, utmContent: attribution.utm_content,
        consent: { adUserData: attribution.consent?.ad_user_data === "GRANTED" ? "GRANTED" : "UNKNOWN", adPersonalization: "UNKNOWN", audienceMarketingEligible: false, source: "website_landing", policyVersion: "ads-measurement-v1" },
      });
    }
    return created;
  });

  // Owner, 2026-12-08: «thank you, we'll contact you» to the client (SMS only with the consent box ticked)
  // and a task for the manager. Never throws. This form is public, so the reply to the client is held back
  // when the same phone or email already sent a form today, or the form is being flooded — the lead, the
  // manager's task and the bell still happen.
  const clientReply = await publicFormMayReply({ leadId: lead.lead_id, phone, email: email || null });
  await sendLeadFirstTouch({ leadId: lead.lead_id, name, phone, email: email || null, channel: "website", smsConsent, clientReply, callTime });

  return apiSuccess({
    lead_id: lead.lead_id,
    sms_consent: smsConsent,
    call_time: callTime ? { day: callTime.dayLabel, time: callTime.timeLabel } : null,
  });
}

const PUBLIC_FORM_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;
const PUBLIC_FORM_FLOOD_WINDOW_MS = 60 * 60 * 1000;
const PUBLIC_FORM_FLOOD_LIMIT = 20;

async function publicFormMayReply(input: { leadId: string; phone: string; email: string | null }) {
  try {
    const now = Date.now();
    const sameRecipient = await prisma.lead.count({
      where: {
        lead_id: { not: input.leadId },
        created_at: { gte: new Date(now - PUBLIC_FORM_REPLY_WINDOW_MS) },
        OR: [{ phone: input.phone }, ...(input.email ? [{ email: input.email }] : [])],
      },
    });
    if (sameRecipient > 0) return false;
    const recentForms = await prisma.lead.count({
      where: {
        source: { in: ["website_landing", "sms_consent_page", "website_form"] },
        created_at: { gte: new Date(now - PUBLIC_FORM_FLOOD_WINDOW_MS) },
      },
    });
    return recentForms <= PUBLIC_FORM_FLOOD_LIMIT;
  } catch {
    return false;
  }
}
