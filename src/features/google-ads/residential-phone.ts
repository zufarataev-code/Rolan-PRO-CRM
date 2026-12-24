import { createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { CALLRAIL_ACTION } from "@/features/integrations/callrail-core";
import { CALLBACK_WINDOW_MS, missedInquiry } from "@/features/integrations/callrail-recovery";

// This is an additional, sales-confirmed outcome. Never replay a native
// CallRail import or change the CRM's proposal and sale destinations.
export const RESIDENTIAL = {
  account: "6421176143", campaign: "24223898316", action: "7946627716",
  event: "residential_verified_phone", pool: process.env.CALLRAIL_WEBSITE_TRACKER_ID?.trim() || "534634234",
} as const;

// Scope the proof to this individual signed receipt. A subsequently edited
// number or a rotated signing key puts the inquiry on hold.
export function phoneProof(key: string, callKey: string, phone: string) {
  return createHmac("sha256", key).update("residential:v1:" + callKey + ":" + phone).digest("hex");
}

export type PhonePoint = {
  acquisition_touchpoint_id: string;
  session_attributes: Prisma.JsonValue;
  google_ads_customer_id: string | null;
  google_ads_campaign_id: string | null;
  gclid: string | null; gbraid: string | null; wbraid: string | null;
  landing_page: string | null; captured_at: Date;
};

type Receipt = {
  action_key: string; created_at: Date; actor_user_id: string | null;
  metadata: Prisma.JsonValue;
};
export type PhoneInquiry = {
  lead_id: string; external_source: string | null; external_submission_id: string | null;
  contact_tag: string | null; pipeline_status: { status_code: string };
  acquisition_touchpoints: PhonePoint[];
  consent_snapshots: { ad_user_data: string }[];
};

function object(value: Prisma.JsonValue | undefined) {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

// Require the same click on the same production landing as the campaign.
// No deduced attribution from phone number, campaign name or a different visit.
export function verifiedClick(point: PhonePoint) {
  let url: URL;
  try { url = new URL(point.landing_page ?? ""); } catch { return null; }
  const params = url.searchParams;
  const exact = (name: string, value: string) => params.getAll(name).length === 1 && params.get(name) === value;
  if (url.origin !== "https://rolan-pro.com" || url.username || url.password ||
      point.google_ads_customer_id !== RESIDENTIAL.account || point.google_ads_campaign_id !== RESIDENTIAL.campaign ||
      !exact("google_ads_customer_id", RESIDENTIAL.account) || !exact("campaign_id", RESIDENTIAL.campaign)) return null;
  const ids: { gclid?: string; gbraid?: string; wbraid?: string } = {};
  for (const name of ["gclid", "gbraid", "wbraid"] as const) {
    const id = point[name];
    if (!id && !params.has(name)) continue;
    if (!id || !/^[a-zA-Z0-9_-]{10,2048}$/.test(id) || !exact(name, id)) return null;
    ids[name] = id;
  }
  // Use one matching ID. Never combine a top-level click with a different braid.
  if (ids.gclid) return { gclid: ids.gclid };
  if (ids.gbraid && ids.wbraid) return null;
  return ids.gbraid || ids.wbraid ? ids : null;
}

export function evaluatePhone(
  lead: PhoneInquiry, history: Receipt[], proof: string | null, now: Date,
) {
  const blocked = (reason: string) => ({ ok: false as const, reason });
  if (lead.external_source !== "callrail" || !lead.external_submission_id) return blocked("other_source");
  const calls = history.filter(r => r.action_key === CALLRAIL_ACTION);
  const originals = calls.filter(r => object(r.metadata).call_key === lead.external_submission_id);
  if (originals.length !== 1) return blocked("missing_original");
  const call = object(originals[0].metadata);
  if (call.direction !== "inbound" || call.first_call !== true || call.tracker_id !== RESIDENTIAL.pool ||
      call.spam !== false || call.ambiguous_contact !== false || !call.call_id || !call.company_id ||
      call.company_id + ":" + call.call_id !== lead.external_submission_id) return blocked("unverified_origin");
  if (!proof || call.residential_proof !== proof || calls.some(r => {
    const c = object(r.metadata);
    return c.ambiguous_contact !== false || c.tracker_id !== RESIDENTIAL.pool ||
      (c.call_key !== call.call_key && c.first_call !== false);
  })) return blocked("conflicting_contact");
  if (["DISQUALIFIED", "SPAM"].includes(lead.pipeline_status.status_code) ||
      lead.contact_tag === "WRONG_PHONE") return blocked("excluded_outcome");
  if (lead.acquisition_touchpoints.length !== 1) return blocked("ambiguous_attribution");
  const point = lead.acquisition_touchpoints[0];
  const attr = object(point.session_attributes);
  if (attr.provider !== "callrail" || attr.source_channel !== "PHONE" || attr.call_id !== call.call_id)
    return blocked("unverified_touch");
  const click = verifiedClick(point);
  if (!click) return blocked("unverified_click");
  const start = Date.parse(String(call.started_at));
  if (!Number.isFinite(start) || !Number.isSafeInteger(call.duration) || typeof call.duration !== "number" ||
      call.duration < 0 || call.duration > 604800 || point.captured_at.getTime() > start ||
      now.getTime() - point.captured_at.getTime() > 90 * 86400_000) return blocked("invalid_time");
  const end = start + call.duration * 1000;
  const missed = missedInquiry(call);
  if (end > now.getTime() || (!missed && (call.answered !== true || call.duration === 0))) return blocked("unconfirmed_call");
  // Use the most recent explicit tag edit. An old confirmation cannot override
  // a later correction or an unauthored or backdated action.
  const edits = history.filter(r => ["lead.contact_tag_changed", "lead.stage_changed"].includes(r.action_key) &&
    Object.hasOwn(object(r.metadata), "contact_tag")).sort((a, b) => +b.created_at - +a.created_at);
  const last = edits[0];
  if (lead.contact_tag !== "REACHED" || !last?.actor_user_id || object(last.metadata).contact_tag !== "REACHED" ||
      last.created_at.getTime() === edits[1]?.created_at.getTime() ||
      +last.created_at < end || +last.created_at > end + CALLBACK_WINDOW_MS || last.created_at > now)
    return blocked("awaiting_sales");
  if (!["GRANTED", "UNKNOWN"].includes(lead.consent_snapshots[0]?.ad_user_data ?? "")) return blocked("consent_hold");
  return {
    ok: true as const, kind: missed ? "recovered" : "answered", occurredAt: last.created_at,
    pointId: point.acquisition_touchpoint_id, transactionId: "crm-phone-" + lead.lead_id, click,
  };
}
