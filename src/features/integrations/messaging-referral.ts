import type { Prisma } from "@prisma/client";
import { persistLeadAttribution } from "@/features/google-ads/attribution";
import type { FacebookMessengerLeadPayload } from "./facebook-messenger-core";

// shortcut: verified Meta Ads inventory on 2026-12-23, refresh for new campaigns or add a scoped catalog sync.
// The advertised Business App number and the Twilio sender are separate receivers.
const placements = [
  { provider: "facebook_messenger", adset_id: "120255792089100230", campaign_id: "120255792069620230",
    ads: ["120255924957540230", "120255924957070230", "120255924958260230", "120255792556590230"] },
  { provider: "whatsapp_cloud", adset_id: "120256011895250230", campaign_id: "120255792069620230",
    ads: ["120256011952040230"] },
];

export function messagingReferral(
  provider: "facebook_messenger" | "whatsapp_cloud" | "twilio_whatsapp",
  source: unknown, id: unknown, at: Date,
) {
  const channel = provider === "facebook_messenger" ? "messenger" : "whatsapp";
  if (source !== (channel === "messenger" ? "ADS" : "ad")) return null;
  if (typeof id !== "string" || !/^[1-9]\d{0,31}$/.test(id)) return null;
  if (!Number.isFinite(at.getTime()) || at.getTime() < 1e12 || at.getTime() > Date.now() + 300_000) return null;
  const placement = placements.find(row => row.ads.includes(id));
  if (placement && placement.provider !== provider) return null;
  return {
    provider, channel, source: String(source), observed_at: at.toISOString(),
    evidence: provider === "facebook_messenger" ? "referral.ad_id"
      : provider === "whatsapp_cloud" ? "referral.source_id" : "ReferralSourceId",
    time_source: provider === "twilio_whatsapp" ? "received" : "provider",
    ad_id: id, adset_id: placement?.adset_id ?? null, campaign_id: placement?.campaign_id ?? null,
  };
}

export type MessagingReferral = NonNullable<ReturnType<typeof messagingReferral>>;

export function messengerReferral(payload: FacebookMessengerLeadPayload) {
  if (payload.form_summary || !payload.ad_observed_at) return null;
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(payload.ad_observed_at)) return null;
  const referral = messagingReferral("facebook_messenger", payload.ad_source, payload.ad_id, new Date(payload.ad_observed_at));
  return referral && payload.ad_assist ? { ...referral, assist: true } : referral;
}

// Called inside the new lead transaction only. A reused contact keeps its own source and consent.
export async function persistMessagingReferral(tx: Prisma.TransactionClient, leadId: string, referral: MessagingReferral) {
  await persistLeadAttribution(tx, leadId, {
    utmSource: referral.channel === "messenger" ? "facebook" : "whatsapp",
    utmMedium: "paid_social", utmCampaign: referral.campaign_id, utmTerm: referral.adset_id,
    utmContent: referral.ad_id, capturedAt: new Date(referral.observed_at),
    sessionAttributes: { ...referral, attribution: "messaging_first_touch" },
    consent: { adUserData: "UNKNOWN", adPersonalization: "UNKNOWN", audienceMarketingEligible: false, source: referral.provider },
  });
}
