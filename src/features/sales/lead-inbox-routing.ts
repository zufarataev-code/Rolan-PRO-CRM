export type InboxChannel = "meta" | "google_ads" | "other";

type AttributionHint = {
  google_ads_campaign_id?: string | null;
  gclid?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  utm_source?: string | null;
  utm_medium?: string | null;
};

export function leadInboxChannel(source: string | null, touchpoints: AttributionHint[]): InboxChannel {
  const origin = source?.trim().toLowerCase() ?? "";
  if (["meta_lead_ads", "facebook", "facebook_messenger", "instagram"].includes(origin)) return "meta";
  if (origin === "google_ads") return "google_ads";
  const paid = ["cpc", "ppc", "paid", "paidsearch", "paid_search", "paid_social", "paidsocial"];
  for (const point of touchpoints) {
    const utm = point.utm_source?.trim().toLowerCase();
    const medium = point.utm_medium?.trim().toLowerCase() ?? "";
    if (point.google_ads_campaign_id || point.gclid || point.gbraid || point.wbraid ||
      (utm === "google" && paid.includes(medium))) return "google_ads";
    if (utm && ["meta", "facebook", "fb", "instagram", "ig"].includes(utm) && paid.includes(medium)) return "meta";
  }
  return "other";
}

export function normalizeCallbackPreference(value: unknown) {
  return typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 240) : "";
}

const CALLBACK_LINE = /^(?:Preferred callback time|Requested callback window|Удобное время(?: звонка)?|Время обратного звонка):[ \t]*([^\r\n]+)/im;
export function callbackPreferenceFromNotes(notes = "") {
  return normalizeCallbackPreference(notes.match(CALLBACK_LINE)?.[1]);
}
export function withoutDisplayedCallback(notes: string, shown: string) {
  if (!shown) return notes;
  return notes.split(/\r?\n/).filter(line => callbackPreferenceFromNotes(line) !== shown).join("\n").trim();
}

export function latestCallbackPreference(notes: string, updates: Array<{ kind?: string; revision?: number; request_message?: string }> = []) {
  const requested = updates.filter(u => u.kind === "callback_requested" && normalizeCallbackPreference(u.request_message))
    .sort((a,b) => (b.revision ?? 0) - (a.revision ?? 0))[0];
  return normalizeCallbackPreference(requested?.request_message) || callbackPreferenceFromNotes(notes);
}
