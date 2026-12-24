import { createHmac, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";

import { persistLeadAttribution } from "@/features/google-ads/attribution";
import { stampLeadSource } from "@/features/leads/stamp-source";
import { parseWebsiteServiceSms, SIGNED_WEBSITE_SOURCE, serviceSmsAdExclusion } from "@/features/integrations/website-service-sms";
import { normalizeLeadIdentity } from "@/features/sales/lead-identity";
import type { AttributionCaptureInput, ConsentState } from "@/features/google-ads/types";
import { prisma } from "@/lib/db";
import { applyWebsiteUpdate, WebsiteUpdateError } from "@/features/integrations/website-lead-updates";
import { sendLeadFirstTouch } from "@/features/sales/lead-first-touch";
import { leadCallTimeFromForm, leadCallTimeFromMessage } from "@/features/sales/lead-first-touch-core";

const SIGNATURE_HEADER = "x-rolan-signature";
const TIMESTAMP_HEADER = "x-rolan-timestamp";
const MAX_CLOCK_SKEW_SECONDS = 300;

export async function PATCH(request: NextRequest) {
  const secret = process.env.WEBSITE_LEAD_INGEST_SECRET?.trim();
  if (!secret) return error(503, "integration_not_configured", "Website lead ingestion is not configured.");
  const rawBody = await request.text();
  if (!verifySignature(rawBody, request.headers.get(TIMESTAMP_HEADER), request.headers.get(SIGNATURE_HEADER), secret)) return error(401, "invalid_signature", "Website lead signature is invalid or expired.");
  let body: unknown;
  try { body = JSON.parse(rawBody); } catch { return error(400, "invalid_json", "Request body must be valid JSON."); }
  try { return NextResponse.json(await applyWebsiteUpdate(body)); }
  catch (cause) {
    if (cause instanceof WebsiteUpdateError) return NextResponse.json({ ok: false, error: { code: cause.code, message: cause.message }, ...(cause.currentRevision !== undefined ? { current_revision: cause.currentRevision } : {}) }, { status: cause.status });
    // Do not log customer payloads, contact values or database exception details.
    console.error("website_lead_update_failed");
    return error(500, "lead_update_failed", "Website update could not be accepted by CRM.");
  }
}

type WebsiteLeadPayload = {
  submission_id?: string;
  sms_consent?: unknown;
  name?: string;
  first_name?: string | null;
  last_name?: string | null;
  /** "B2C" (default) or "B2B". */
  customer_type?: string | null;
  company_name?: string | null;
  company_type?: string | null;
  contact_title?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
  /** «2026-12-11T10:00» (Los Angeles) when the form has its own «when to call» field. */
  preferred_call_time?: string | null;
  attribution?: {
    google_ads_customer_id?: string | null;
    google_ads_campaign_id?: string | null;
    fbclid?: string | null;
    gclid?: string | null;
    gbraid?: string | null;
    wbraid?: string | null;
    landing_page?: string | null;
    utm_source?: string | null;
    utm_medium?: string | null;
    utm_campaign?: string | null;
    utm_term?: string | null;
    utm_content?: string | null;
    session_attributes?: Record<string, unknown> | null;
    captured_at?: string | null;
    consent?: {
      ad_user_data?: ConsentState | string | null;
      ad_personalization?: ConsentState | string | null;
      audience_marketing_eligible?: boolean | null;
      source?: string | null;
      policy_version?: string | null;
      effective_at?: string | null;
    } | null;
  } | null;
};

// Public form values: keep a contact only when it looks like one, so markup
// sent as an "email" or "phone" never reaches the CRM screens.
function cleanEmail(value: string | null | undefined) {
  const email = value?.trim().toLowerCase() ?? "";
  return /^[^\s@<>"'`]+@[^\s@<>"'`]+\.[^\s@<>"'`]+$/.test(email) && email.length <= 191 ? email : null;
}

function cleanPhone(value: string | null | undefined) {
  const phone = value?.trim() ?? "";
  return /^[0-9+().\s#xX-]{3,40}$/.test(phone) ? phone : null;
}

function error(status: number, code: string, message: string) {
  return NextResponse.json({ ok: false, error: { code, message } }, { status });
}

function parseOptionalDate(value: string | null | undefined) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toAttributionInput(payload: WebsiteLeadPayload["attribution"]): AttributionCaptureInput | null {
  if (!payload) return null;

  const capturedAt = parseOptionalDate(payload.captured_at);
  const effectiveAt = parseOptionalDate(payload.consent?.effective_at);
  const now = Date.now();
  const explicitConsent = payload.consent?.source === "rolan_marketing_consent" &&
    payload.consent.ad_user_data === "GRANTED" && payload.consent.ad_personalization !== "DENIED" &&
    Boolean(payload.consent.policy_version) && effectiveAt && effectiveAt.getTime() <= now;
  const click = payload.fbclid;
  return {
    metaFbclid: explicitConsent && capturedAt && capturedAt.getTime() > 0 && capturedAt.getTime() <= now &&
      typeof click === "string" && click.length > 0 && click.length <= 2048 && !/[^A-Za-z0-9_-]/.test(click) ? click : null,
    googleAdsCustomerId: payload.google_ads_customer_id,
    googleAdsCampaignId: payload.google_ads_campaign_id,
    gclid: payload.gclid,
    gbraid: payload.gbraid,
    wbraid: payload.wbraid,
    landingPage: payload.landing_page,
    utmSource: payload.utm_source,
    utmMedium: payload.utm_medium,
    utmCampaign: payload.utm_campaign,
    utmTerm: payload.utm_term,
    utmContent: payload.utm_content,
    sessionAttributes: payload.session_attributes,
    capturedAt,
    consent: payload.consent
      ? {
          adUserData: (payload.consent.ad_user_data ?? "UNKNOWN") as ConsentState,
          adPersonalization: (payload.consent.ad_personalization ?? "UNKNOWN") as ConsentState,
          audienceMarketingEligible: payload.consent.audience_marketing_eligible === true,
          source: payload.consent.source?.trim() || "website",
          policyVersion: payload.consent.policy_version,
          effectiveAt,
        }
      : null,
  };
}

function verifySignature(rawBody: string, timestamp: string | null, signature: string | null, secret: string) {
  if (!timestamp || !signature) return false;

  const timestampSeconds = Number(timestamp);
  if (!Number.isFinite(timestampSeconds)) return false;

  const nowSeconds = Math.floor(Date.now() / 1000);
  if (Math.abs(nowSeconds - timestampSeconds) > MAX_CLOCK_SKEW_SECONDS) return false;

  const expected = createHmac("sha256", secret).update(`${timestamp}.${rawBody}`).digest("hex");
  const expectedBuffer = Buffer.from(expected, "utf8");
  const receivedBuffer = Buffer.from(signature.trim().toLowerCase(), "utf8");

  return expectedBuffer.length === receivedBuffer.length && timingSafeEqual(expectedBuffer, receivedBuffer);
}

async function findExistingLead(submissionId: string) {
  return prisma.lead.findUnique({
    where: {
      external_source_external_submission_id: {
        external_source: SIGNED_WEBSITE_SOURCE,
        external_submission_id: submissionId,
      },
    },
    select: { lead_id: true },
  });
}

export async function POST(request: NextRequest) {
  const secret = process.env.WEBSITE_LEAD_INGEST_SECRET?.trim();
  if (!secret) {
    return error(503, "integration_not_configured", "Website lead ingestion is not configured.");
  }

  const rawBody = await request.text();
  if (!verifySignature(rawBody, request.headers.get(TIMESTAMP_HEADER), request.headers.get(SIGNATURE_HEADER), secret)) {
    return error(401, "invalid_signature", "Website lead signature is invalid or expired.");
  }

  let body: WebsiteLeadPayload;
  try {
    body = JSON.parse(rawBody) as WebsiteLeadPayload;
  } catch {
    return error(400, "invalid_json", "Request body must be valid JSON.");
  }

  const submissionId = body.submission_id?.trim();

  if (!submissionId || submissionId.length > 191) {
    return error(400, "invalid_submission_id", "submission_id is required and must be at most 191 characters.");
  }
  if (typeof body.name === "string" && body.name.trim().length > 160) {
    return error(400, "invalid_name", "Lead name must be at most 160 characters.");
  }
  const identity = normalizeLeadIdentity(body);
  if ("error" in identity) {
    return error(400, "invalid_name", identity.error);
  }

  const existing = await findExistingLead(submissionId);
  if (existing) {
    return NextResponse.json({ ok: true, lead_id: existing.lead_id, duplicate: true });
  }

  const pipelineStatus = await prisma.pipelineStatus.findUnique({
    where: { status_code: "NEW_LEAD" },
    select: { pipeline_status_id: true },
  });
  if (!pipelineStatus) {
    return error(500, "missing_pipeline_status", "NEW_LEAD pipeline status is not configured.");
  }

  const attribution = toAttributionInput(body.attribution);

  try {
    const phone = cleanPhone(body.phone);
    const email = cleanEmail(body.email);
    const receipt = parseWebsiteServiceSms(body.sms_consent, phone);
    const lead = await prisma.$transaction(async (tx) => {
      const created = await tx.lead.create({
        data: {
          ...identity,
          phone,
          email,
          source: "website",
          external_source: SIGNED_WEBSITE_SOURCE,
          external_submission_id: submissionId,
          ...(receipt ? { website_service_sms_consent: { create: receipt } } : {}),
          notes: body.notes?.trim() || null,
          pipeline_status_id: pipelineStatus.pipeline_status_id,
        },
        select: { lead_id: true },
      });

      if (receipt) await tx.serviceSmsAdExclusion.createMany({ data: serviceSmsAdExclusion(receipt.phone), skipDuplicates: true });
      await persistLeadAttribution(tx, created.lead_id, attribution);
      await stampLeadSource(tx, created.lead_id, {
        channel: "website",
        utmSource: attribution?.utmSource,
        utmMedium: attribution?.utmMedium,
        utmCampaign: attribution?.utmCampaign,
        gclid: attribution?.gclid,
        gbraid: attribution?.gbraid,
        wbraid: attribution?.wbraid,
        fbclid: attribution?.metaFbclid,
        referrer: attribution?.landingPage,
        message: body.notes,
      });
      return created;
    });

    // Owner, 2026-12-08: every new lead gets the «thank you, we'll contact you» reply and the manager a task.
    // Existing submissions and unverified receipts continue through the email/task path.
    await sendLeadFirstTouch({
      leadId: lead.lead_id, name: [identity.first_name, identity.last_name].filter(Boolean).join(" ") || identity.name || "",
      phone, email, channel: "website", smsConsent: receipt !== null,
      websiteServiceReceipt: receipt !== null,
      // Owner, 2026-12-10: «клиент написал время для звонка, а CRM не передала это, а заявка пришла». The time
      // from the form's own field, or from a message that asks for a call, becomes the consultation task.
      callTime: leadCallTimeFromForm(body.preferred_call_time) ?? leadCallTimeFromMessage(body.notes),
    });
    return NextResponse.json({ ok: true, lead_id: lead.lead_id, duplicate: false });
  } catch (cause) {
    if (cause instanceof Prisma.PrismaClientKnownRequestError && cause.code === "P2002") {
      const duplicate = await findExistingLead(submissionId);
      if (duplicate) {
        return NextResponse.json({ ok: true, lead_id: duplicate.lead_id, duplicate: true });
      }
    }

    console.error("website_lead_ingest_failed", cause instanceof Prisma.PrismaClientKnownRequestError ? { code: cause.code } : {});
    return error(500, "lead_ingest_failed", "Lead could not be accepted by CRM.");
  }
}
