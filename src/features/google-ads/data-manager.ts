import { servicePhoneHashes } from "@/features/integrations/website-service-sms";
import { effectiveGoogleAdsUploadEnabled, effectiveGoogleAdsValidateOnly } from "./delivery-mode";
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import { GOOGLE_ADS_DEFAULT_SETTING_KEY } from "./conversion-events";
import { buildHashedUserIdentifiers } from "./normalization";
import { getGoogleAccessToken } from "./oauth";
import { RESIDENTIAL } from "./residential-phone";
import { recheckResidentialPhone } from "./residential-delivery";
import { clickFingerprint, paidImportFacts } from "./paid-import";

const DATA_MANAGER_EVENTS_ENDPOINT = "https://datamanager.googleapis.com/v1/events:ingest";
const STALE_SUBMISSION_MS = 10 * 60 * 1000;
const PAID_IMPORT_AUTH_LIMIT = 3;
const MAX_RETRY_DELAY_MS = 6 * 60 * 60 * 1000;
const EVENT_SOURCES = new Set(["WEB", "APP", "IN_STORE", "PHONE", "MESSAGE", "OTHER"]);

type ConsentStatus = "CONSENT_GRANTED" | "CONSENT_DENIED" | "CONSENT_STATUS_UNSPECIFIED";

type DataManagerRequestInput = {
  operatingAccountId: string;
  loginAccountId?: string | null;
  actionId: string;
  validateOnly: boolean;
  transactionId: string;
  eventTimestamp: string;
  eventSource: string;
  conversionValue?: number | null;
  currency?: string | null;
  adIdentifiers?: {
    gclid?: string | null;
    gbraid?: string | null;
    wbraid?: string | null;
    sessionAttributes?: string | null;
  } | null;
  userIdentifiers?: Array<{ emailAddress?: string; phoneNumber?: string }>;
  consent?: {
    adUserData: ConsentStatus;
    adPersonalization: ConsentStatus;
  } | null;
};

type DataManagerSuccess = {
  requestId?: string;
  fieldWarnings?: unknown[];
};

function trimOrNull(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  return trimmed || null;
}

export function toGoogleConsentStatus(value: string | null | undefined): ConsentStatus {
  const normalized = value?.trim().toUpperCase();
  if (normalized === "GRANTED") return "CONSENT_GRANTED";
  if (normalized === "DENIED") return "CONSENT_DENIED";
  return "CONSENT_STATUS_UNSPECIFIED";
}

function normalizeEventSource(value: string | null | undefined) {
  const normalized = value?.trim().toUpperCase() ?? "";
  return EVENT_SOURCES.has(normalized) ? normalized : "OTHER";
}

function dedupeIdentifiers(identifiers: Array<{ emailAddress?: string; phoneNumber?: string }>) {
  const seen = new Set<string>();
  return identifiers.filter((identifier) => {
    const key = identifier.emailAddress ? `email:${identifier.emailAddress}` : `phone:${identifier.phoneNumber ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function readGoogleSessionAttributes(value: Prisma.JsonValue | null | undefined) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, Prisma.JsonValue>;
  const candidate = record.googleSessionAttributes ?? record.sessionAttributes;
  return typeof candidate === "string" && candidate.trim() ? candidate.trim() : null;
}

export function buildDataManagerEventsRequest(input: DataManagerRequestInput) {
  const destination: Record<string, unknown> = {
    operatingAccount: {
      accountType: "GOOGLE_ADS",
      accountId: input.operatingAccountId,
    },
    productDestinationId: input.actionId,
  };

  if (input.loginAccountId) {
    destination.loginAccount = {
      accountType: "GOOGLE_ADS",
      accountId: input.loginAccountId,
    };
  }

  const adIdentifiers = input.adIdentifiers
    ? Object.fromEntries(
        Object.entries(input.adIdentifiers).filter(([, value]) => typeof value === "string" && value.trim().length > 0),
      )
    : {};

  const event: Record<string, unknown> = {
    transactionId: input.transactionId,
    eventTimestamp: input.eventTimestamp,
    eventSource: normalizeEventSource(input.eventSource),
  };

  if (Object.keys(adIdentifiers).length > 0) event.adIdentifiers = adIdentifiers;
  if (input.userIdentifiers?.length) event.userData = { userIdentifiers: input.userIdentifiers };
  if (input.consent) event.consent = input.consent;
  if (input.conversionValue != null && Number.isFinite(input.conversionValue)) {
    event.conversionValue = input.conversionValue;
  }
  if (input.currency?.trim()) event.currency = input.currency.trim().toUpperCase().slice(0, 3);

  return {
    destinations: [destination],
    encoding: "HEX",
    validateOnly: input.validateOnly,
    events: [event],
  };
}

export function isRetryableDataManagerStatus(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

export function retryDelayMs(attempts: number, random = Math.random()) {
  const exponent = Math.max(0, Math.min(8, attempts - 1));
  const base = Math.min(MAX_RETRY_DELAY_MS, 30_000 * 2 ** exponent);
  const jitter = Math.floor(base * 0.25 * Math.max(0, Math.min(1, random)));
  return Math.min(MAX_RETRY_DELAY_MS, base + jitter);
}

function compactGoogleError(body: unknown, status: number) {
  if (!body || typeof body !== "object") return { status, message: "Google Data Manager request failed." };
  const record = body as Record<string, unknown>;
  const error = record.error && typeof record.error === "object" ? (record.error as Record<string, unknown>) : null;
  return {
    status,
    code: typeof error?.code === "number" || typeof error?.code === "string" ? error.code : undefined,
    google_status: typeof error?.status === "string" ? error.status : undefined,
    message: typeof error?.message === "string" ? error.message : "Google Data Manager request failed.",
  };
}

async function loadLatestConsent(leadId: string | null, clientId: string | null) {
  const filters: Array<Record<string, string>> = [];
  if (leadId) filters.push({ lead_id: leadId });
  if (clientId) filters.push({ client_id: clientId });
  if (!filters.length) return null;

  // A grant or withdrawal dated in the future is not yet in force, so it must not decide today's upload.
  return prisma.consentSnapshot.findFirst({
    where: { OR: filters, effective_at: { lte: new Date() } },
    orderBy: [{ effective_at: "desc" }, { created_at: "desc" }],
    select: {
      ad_user_data: true,
      ad_personalization: true,
      effective_at: true,
    },
  });
}

async function claimNextOutbox() {
  const now = new Date();
  const staleBefore = new Date(now.getTime() - STALE_SUBMISSION_MS);
  const claimableWhere = {
    OR: [
      {
        processing_status: { in: ["queued", "retry"] },
        next_retry_at: { lte: now },
      },
      {
        processing_status: "submitting",
        action_id: { not: RESIDENTIAL.action },
        updated_at: { lte: staleBefore },
      },
    ],
  } satisfies Prisma.ConversionUploadOutboxWhereInput;

  const candidates = await prisma.conversionUploadOutbox.findMany({
    where: claimableWhere,
    orderBy: [{ next_retry_at: "asc" }, { created_at: "asc" }],
    take: 5,
    select: { conversion_upload_outbox_id: true, processing_status: true, attempts: true, last_error: true },
  });

  for (const candidate of candidates) {
    // Only an explicitly unsent token failure may advance a reviewed sale past its first claim.
    const retryBeforePost = candidate.processing_status === "retry" && candidate.attempts < PAID_IMPORT_AUTH_LIMIT &&
      (candidate.last_error as Prisma.JsonObject | null)?.code === "paid_import_auth_failed";
    const claimed = await prisma.conversionUploadOutbox.updateMany({
      where: {
        conversion_upload_outbox_id: candidate.conversion_upload_outbox_id,
        processing_status: candidate.processing_status,
        attempts: candidate.attempts,
        ...claimableWhere,
      },
      data: {
        processing_status: "submitting",
        attempts: { increment: 1 },
        last_error: Prisma.JsonNull,
      },
    });

    if (claimed.count !== 1) continue;

    const job = await prisma.conversionUploadOutbox.findUnique({
      where: { conversion_upload_outbox_id: candidate.conversion_upload_outbox_id },
      include: {
        conversion_event: {
          include: {
            lead: { select: { email: true, phone: true } },
            client: { select: { email: true, phone: true } },
            attribution_touchpoint: { include: { lead: { select: { email: true, phone: true } }, client: { select: { email: true, phone: true } } } },
          },
        },
      },
    });
    return job && { ...job, retryBeforePost };
  }

  return null;
}

export async function processNextConversionUpload() {
  const settings = await prisma.googleAdsIntegrationSetting.findUnique({
    where: { setting_key: GOOGLE_ADS_DEFAULT_SETTING_KEY },
    select: {
      upload_enabled: true,
      conversion_owner_customer_id: true,
      qualified_lead_action_id: true,
      converted_lead_action_id: true,
      validate_only: true,
      cloud_project_id: true,
      login_customer_id: true,
    },
  });

  if (!effectiveGoogleAdsUploadEnabled(settings?.upload_enabled)) {
    return { status: "disabled" as const };
  }

  // Live traffic requires two explicit switches: database validate_only=false
  // and GOOGLE_ADS_VALIDATE_ONLY=false. Missing configuration remains validation-only.
  const validateOnly = effectiveGoogleAdsValidateOnly(settings?.validate_only);
  const job = await claimNextOutbox();
  if (!job) return { status: "idle" as const };

  const event = job.conversion_event;
  const touchpoint = event.attribution_touchpoint;
  const review = (event.payload_snapshot as Prisma.JsonObject | null)?.paid_import as Prisma.JsonObject | undefined;
  const phoneEvent = event.event_type === RESIDENTIAL.event || job.action_id === RESIDENTIAL.action;
  const singleAttempt = phoneEvent || Boolean(review);
  const phoneClick = phoneEvent && ![settings?.qualified_lead_action_id, settings?.converted_lead_action_id].includes(RESIDENTIAL.action)
    ? await recheckResidentialPhone(job, settings?.conversion_owner_customer_id) : null;
  const consentSnapshot = await loadLatestConsent(event.lead_id ?? touchpoint?.lead_id ?? null,
    phoneEvent ? null : event.client_id ?? touchpoint?.client_id ?? null);
  const consent = consentSnapshot
    ? {
        adUserData: toGoogleConsentStatus(consentSnapshot.ad_user_data),
        adPersonalization: toGoogleConsentStatus(consentSnapshot.ad_personalization),
      }
    : null;

  if (review) {
    // Never reclaim an uncertain POST or substitute contacts for a reviewed click.
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    const facts = workspace && paidImportFacts(workspace.payload as Prisma.JsonObject, {
      ...review, accepted_at: event.occurred_at.toISOString(),
      amount_cents: event.conversion_value?.times(100).toNumber(),
    }, new Date());
    if ((job.attempts !== 1 && !job.retryBeforePost) || job.submitted_at || job.request_id || validateOnly || phoneEvent ||
        job.action_id !== review.action_id || job.destination_account_id !== review.customer_id ||
        job.action_id !== settings?.converted_lead_action_id || job.destination_account_id !== settings.conversion_owner_customer_id ||
        !facts || facts.leadId !== event.lead_id || !touchpoint?.gclid || touchpoint.lead_id !== event.lead_id ||
        clickFingerprint(touchpoint.gclid) !== review.click_fingerprint ||
        touchpoint.google_ads_customer_id !== job.destination_account_id || touchpoint.google_ads_campaign_id !== review.campaign_id ||
        touchpoint.captured_at > event.occurred_at || !consentSnapshot || !["GRANTED", "UNKNOWN"].includes(consentSnapshot.ad_user_data)) {
      await prisma.conversionUploadOutbox.update({
        where: { conversion_upload_outbox_id: job.conversion_upload_outbox_id },
        data: { processing_status: "needs_operator_action", last_error: { code: "paid_import_review_required" } },
      });
      return { status: "needs_operator_action" as const, outboxId: job.conversion_upload_outbox_id };
    }
  }

  const rawIdentifiers = dedupeIdentifiers([
    ...buildHashedUserIdentifiers(event.lead?.email ?? touchpoint?.lead?.email, event.lead?.phone ?? touchpoint?.lead?.phone),
    ...buildHashedUserIdentifiers(event.client?.email ?? touchpoint?.client?.email, event.client?.phone ?? touchpoint?.client?.phone),
  ]);
  const consented = !singleAttempt && consentSnapshot?.ad_user_data === "GRANTED" ? rawIdentifiers : [];
  const protectedPhones = await servicePhoneHashes(prisma, "google", consented.flatMap(id => id.phoneNumber ? [id.phoneNumber] : []));
  const userIdentifiers = consented.filter(id => !id.phoneNumber || !protectedPhones.has(id.phoneNumber));

  const clickTooOld = Boolean(touchpoint && Date.now() - touchpoint.captured_at.getTime() > 90 * 86_400_000);
  const adIdentifiers: NonNullable<DataManagerRequestInput["adIdentifiers"]> = review
    ? { gclid: clickTooOld ? null : trimOrNull(touchpoint?.gclid) } : phoneEvent ? (phoneClick || {}) : {
    gclid: clickTooOld ? null : trimOrNull(touchpoint?.gclid),
    gbraid: clickTooOld ? null : trimOrNull(touchpoint?.gbraid),
    wbraid: clickTooOld ? null : trimOrNull(touchpoint?.wbraid),
    sessionAttributes: clickTooOld ? null : readGoogleSessionAttributes(touchpoint?.session_attributes),
  };
  const hasAdIdentifier = Boolean(
    adIdentifiers.gclid || adIdentifiers.gbraid || adIdentifiers.wbraid || adIdentifiers.sessionAttributes,
  );

  if ((!hasAdIdentifier && userIdentifiers.length === 0) ||
      (phoneEvent && (!phoneClick || clickTooOld || !touchpoint || !consentSnapshot ||
        !["GRANTED", "UNKNOWN"].includes(consentSnapshot.ad_user_data)))) {
    await prisma.conversionUploadOutbox.update({
      where: { conversion_upload_outbox_id: job.conversion_upload_outbox_id },
      data: {
        processing_status: "suppressed",
        last_error: {
          code: phoneEvent ? "residential_ineligible" : clickTooOld ? "click_too_old" : "no_usable_identifiers",
          message: "No permitted Google click identifier or consented customer identifier is available.",
        },
      },
    });
    return { status: "suppressed" as const, outboxId: job.conversion_upload_outbox_id };
  }

  const loginAccountId = settings?.login_customer_id ?? trimOrNull(process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID);
  const cloudProjectId = settings?.cloud_project_id ?? trimOrNull(process.env.GOOGLE_CLOUD_PROJECT_ID);
  const requestBody = buildDataManagerEventsRequest({
    operatingAccountId: job.destination_account_id,
    loginAccountId,
    actionId: job.action_id,
    validateOnly,
    transactionId: event.transaction_id,
    eventTimestamp: event.occurred_at.toISOString(),
    eventSource: event.event_source,
    conversionValue: phoneEvent || event.conversion_value == null ? null : Number(event.conversion_value.toString()),
    currency: phoneEvent ? null : event.currency,
    adIdentifiers,
    userIdentifiers,
    consent,
  });

  let sent = false;
  try {
    const accessToken = await getGoogleAccessToken(["https://www.googleapis.com/auth/datamanager"]);
    const headers: Record<string, string> = {
      authorization: `Bearer ${accessToken}`,
      "content-type": "application/json",
    };
    if (cloudProjectId) headers["x-goog-user-project"] = cloudProjectId;

    sent = true;
    const response = await fetch(DATA_MANAGER_EVENTS_ENDPOINT, {
      signal: AbortSignal.timeout(30_000),
    method: "POST",
      headers,
      body: JSON.stringify(requestBody),
    });
    const responseBody = (await response.json().catch(() => null)) as DataManagerSuccess | null;

    if (response.ok) {
      await prisma.conversionUploadOutbox.update({
        where: { conversion_upload_outbox_id: job.conversion_upload_outbox_id },
        data: {
          processing_status: validateOnly ? "validated" : singleAttempt && !responseBody?.requestId ? "needs_operator_action" : "submitted",
          submitted_at: new Date(),
          request_id: responseBody?.requestId ?? null,
          field_warnings: responseBody?.fieldWarnings?.length
            ? (responseBody.fieldWarnings as Prisma.InputJsonValue)
            : Prisma.JsonNull,
          last_error: Prisma.JsonNull,
        },
      });
      return {
        status: validateOnly ? ("validated" as const) : singleAttempt && !responseBody?.requestId ? ("needs_operator_action" as const) : ("submitted" as const),
        outboxId: job.conversion_upload_outbox_id,
        requestId: responseBody?.requestId ?? null,
        fieldWarnings: responseBody?.fieldWarnings ?? [],
      };
    }

    const retryable = !singleAttempt && isRetryableDataManagerStatus(response.status);
    const nextRetryAt = retryable
      ? new Date(Date.now() + retryDelayMs(job.attempts))
      : job.next_retry_at;
    await prisma.conversionUploadOutbox.update({
      where: { conversion_upload_outbox_id: job.conversion_upload_outbox_id },
      data: {
        processing_status: retryable ? "retry" : "needs_operator_action",
        next_retry_at: nextRetryAt,
        last_error: phoneEvent ? { code: "phone_import_error", status: response.status } : compactGoogleError(responseBody, response.status),
      },
    });
    return {
      status: retryable ? ("retry" as const) : ("needs_operator_action" as const),
      outboxId: job.conversion_upload_outbox_id,
      httpStatus: response.status,
    };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "Unknown Data Manager transport error.";
    const permanentCredentialFailure = (singleAttempt && sent) || (review && job.attempts >= PAID_IMPORT_AUTH_LIMIT) ||
      message.includes("credentials are not configured") || /OAuth token request failed \((400|401|403)\)/.test(message);
    const nextRetryAt = permanentCredentialFailure
      ? job.next_retry_at
      : new Date(Date.now() + retryDelayMs(job.attempts));

    await prisma.conversionUploadOutbox.update({
      where: { conversion_upload_outbox_id: job.conversion_upload_outbox_id },
      data: {
        processing_status: permanentCredentialFailure ? "needs_operator_action" : "retry",
        next_retry_at: nextRetryAt,
        last_error: {
          code: review ? (sent ? "paid_import_unconfirmed" : "paid_import_auth_failed") :
            phoneEvent && sent ? "phone_import_unconfirmed" : permanentCredentialFailure ? "google_credentials" : "transport_error",
          message: singleAttempt ? (sent ? "Verify the existing transaction before any retry." : "Check Google authentication.") : message.slice(0, 1000),
        },
      },
    });

    return {
      status: permanentCredentialFailure ? ("needs_operator_action" as const) : ("retry" as const),
      outboxId: job.conversion_upload_outbox_id,
    };
  }
}
