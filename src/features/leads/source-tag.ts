/**
 * Colored lead-source tag. Rules run at creation. The AI step is a stub and
 * stays off unless lead_source_settings.ai_enabled is true.
 */

export const LEAD_SOURCE_CODES = [
  "meta",
  "google_ads",
  "google_lead_form",
  "website",
  "call",
  "whatsapp",
  "telegram",
  "email",
  "yelp",
  "referral",
  "organic",
  "unknown",
] as const;

export type LeadSourceCode = (typeof LEAD_SOURCE_CODES)[number];

export type LeadSourceTag = {
  code: LeadSourceCode;
  /** FB or IG when Meta tells us which one. */
  detail: "FB" | "IG" | null;
  label: string;
  /** Neon on a dark bar. */
  color: string;
  method: "rule" | "ai" | "manual";
  confidence: number | null;
};

export type LeadSourceEvidence = {
  channel?: string | null;
  utmSource?: string | null;
  utmMedium?: string | null;
  utmCampaign?: string | null;
  gclid?: string | null;
  gbraid?: string | null;
  wbraid?: string | null;
  fbclid?: string | null;
  referrer?: string | null;
  referralCode?: string | null;
  googleLeadForm?: boolean | null;
  callrailSource?: string | null;
  message?: string | null;
};

const TAGS: Record<LeadSourceCode, { label: string; color: string }> = {
  meta: { label: "Facebook / Instagram", color: "#2563EB" },
  google_ads: { label: "Google Ads", color: "#D97706" },
  google_lead_form: { label: "Google форма", color: "#EA580C" },
  website: { label: "Сайт", color: "#0891B2" },
  call: { label: "Звонок", color: "#DC2626" },
  whatsapp: { label: "WhatsApp", color: "#059669" },
  telegram: { label: "Telegram", color: "#0284C7" },
  email: { label: "Почта", color: "#4F46E5" },
  yelp: { label: "Yelp", color: "#BE123C" },
  referral: { label: "Рекомендация", color: "#DB2777" },
  organic: { label: "Органика", color: "#65A30D" },
  unknown: { label: "Не определён", color: "#64748B" },
};

function text(value: string | null | undefined) {
  return String(value || "").trim().toLowerCase();
}

function host(value: string | null | undefined) {
  const raw = text(value);
  if (!raw) return "";
  try {
    return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, "");
  } catch {
    return raw;
  }
}

function metaDetail(evidence: LeadSourceEvidence): "FB" | "IG" | null {
  const blob = `${text(evidence.utmSource)} ${text(evidence.utmCampaign)} ${host(evidence.referrer)}`;
  if (/\b(ig|instagram)\b/.test(blob) || host(evidence.referrer).includes("instagram")) return "IG";
  if (/\b(fb|facebook)\b/.test(blob) || evidence.fbclid || host(evidence.referrer).includes("facebook")) return "FB";
  return null;
}

/** Meta is one source in the rules, but the owner reads it as two: Facebook and Instagram. */
const META_SPLIT = {
  FB: { label: "Facebook", color: "#2563EB" },
  IG: { label: "Instagram", color: "#7C3AED" },
} as const;

function tag(code: LeadSourceCode, detail: "FB" | "IG" | null = null, method: LeadSourceTag["method"] = "rule", confidence: number | null = 1): LeadSourceTag {
  const sub = code === "meta" ? detail : null;
  const look = sub ? META_SPLIT[sub] : TAGS[code];
  return { code, detail: sub, label: look.label, color: look.color, method, confidence };
}

/**
 * The names a lead's channel is stored under across the intakes and the older CRM
 * (lead.source / lead.external_source), folded to the few the rules know.
 */
const CHANNEL_ALIASES: Record<string, string> = {
  facebook_messenger: "messenger", fb_messenger: "messenger",
  meta: "meta_lead_ads", facebook_lead_ads: "meta_lead_ads", lead_ads: "meta_lead_ads",
  callrail_review: "callrail", phone_call: "call", calls: "call", zadarma: "call", "звонок": "call",
  web: "website", site: "website", "сайт": "website", website_form: "website", website_landing: "website",
  sms_consent_page: "website", "rolanpro.com": "website", "ai-chat": "website", ai_chat: "website", chat: "website",
  adwords: "google_ads", "google ads": "google_ads", "facebook ads": "facebook", "instagram ads": "instagram", "meta ads": "meta_lead_ads",
  wa: "whatsapp", mail: "email", gmail: "email", "почта": "email",
  partner: "referral", "рекомендация": "referral", "реферал": "referral",
  lsa: "google_lead_form", google_local_services: "google_lead_form",
};

export function normalizeChannel(value: string | null | undefined) {
  const raw = text(value);
  return CHANNEL_ALIASES[raw] ?? raw;
}

/** First matching rule wins. Unknown is the last result, not a guess. */
export function detectLeadSource(evidence: LeadSourceEvidence): LeadSourceTag {
  const source = text(evidence.utmSource);
  const medium = text(evidence.utmMedium);
  const channel = normalizeChannel(evidence.channel);
  const referrer = host(evidence.referrer);
  const callSource = text(evidence.callrailSource);

  if (text(evidence.referralCode) || medium === "referral" || channel === "referral" || source === "referral" || source === "partner") {
    return tag("referral");
  }
  if (evidence.fbclid || /^(facebook|fb|instagram|ig|meta)$/.test(source) || channel === "meta_lead_ads" || channel === "facebook" || channel === "instagram" || channel === "messenger" || /\b(facebook|instagram)\b/.test(callSource)) {
    return tag("meta", metaDetail({ ...evidence, utmSource: source || (/\b(facebook|instagram)\b/.test(callSource) ? callSource : channel === "messenger" ? "facebook" : channel) }));
  }
  if (evidence.googleLeadForm || medium === "lead_form" || medium === "lsa" || channel === "google_lead_form" || /lead form|local services/.test(`${medium} ${source} ${text(evidence.utmCampaign)}`)) {
    return tag("google_lead_form");
  }
  if (evidence.gclid || evidence.gbraid || evidence.wbraid || ((source === "google" || source === "adwords") && /cpc|ppc|paid|pmax|performance_max/.test(medium)) || channel === "google_ads" || /google ads|adwords|google paid|paid search/.test(callSource)) {
    return tag("google_ads");
  }
  if (channel === "callrail" || channel === "phone" || channel === "call" || evidence.callrailSource) return tag("call");
  if (channel === "whatsapp" || source === "whatsapp") return tag("whatsapp");
  if (channel === "telegram" || source === "telegram") return tag("telegram");
  if (channel === "email" || source === "email" || medium === "email") return tag("email");
  if (source === "yelp" || channel === "yelp" || referrer.includes("yelp.")) return tag("yelp");
  if (medium === "organic" || /maps|gbp|business/.test(medium) || ((referrer.includes("google.") || referrer === "maps.google.com") && !evidence.gclid && !evidence.gbraid && !evidence.wbraid)) {
    return tag("organic");
  }
  if (channel === "website" || channel === "web" || source === "website" || source === "website_form" || source === "website_landing") return tag("website");
  if (referrer.includes("facebook.") || referrer.includes("instagram.")) return tag("meta", referrer.includes("instagram.") ? "IG" : "FB");
  return tag("unknown", null, "rule", null);
}

/** Keyword stub. Used only when the AI toggle is on and the rules said Unknown. */
export function classifyUnknownText(message: string | null | undefined): LeadSourceTag | null {
  const body = text(message);
  if (!body) return null;
  if (/\binstagram\b|\big\b/.test(body)) return tag("meta", "IG", "ai", 0.35);
  if (/\bfacebook\b|\bfb\b/.test(body)) return tag("meta", "FB", "ai", 0.35);
  if (/\byelp\b/.test(body)) return tag("yelp", null, "ai", 0.35);
  if (/\bwhatsapp\b/.test(body)) return tag("whatsapp", null, "ai", 0.35);
  if (/\btelegram\b/.test(body)) return tag("telegram", null, "ai", 0.35);
  return null;
}

export function resolveLeadSource(evidence: LeadSourceEvidence, aiEnabled: boolean): LeadSourceTag {
  const ruled = detectLeadSource(evidence);
  if (ruled.code !== "unknown" || !aiEnabled) return ruled;
  return classifyUnknownText(evidence.message) ?? ruled;
}

export function sourceTagByCode(code: string, detail?: string | null): LeadSourceTag | null {
  if (!LEAD_SOURCE_CODES.includes(code as LeadSourceCode)) return null;
  const known = code as LeadSourceCode;
  const sub = known === "meta" && (detail === "FB" || detail === "IG") ? detail : null;
  return tag(known, sub, "manual", null);
}

export function sourceChipLabel(source: Pick<LeadSourceTag, "label" | "detail" | "method">) {
  return source.method === "ai" ? `${source.label} · ИИ` : source.label;
}

/** What a lead's source tag looks like on the leads screen: name, colour and its 3D icon. */
export type LeadSourceView = { key: string; code: LeadSourceCode; detail: "FB" | "IG" | null; label: string; color: string; icon: string };

/** Filter chips in the order the owner reads them (Dec 17, 2026). Meta is split into Facebook and Instagram. */
export const LEAD_SOURCE_FILTERS = [
  "meta:FB", "meta:IG", "meta", "google_ads", "google_lead_form", "website", "whatsapp", "call",
  "referral", "telegram", "email", "yelp", "organic", "unknown",
] as const;

export function sourceView(code: string | null | undefined, detail?: string | null): LeadSourceView {
  const known = (LEAD_SOURCE_CODES as readonly string[]).includes(String(code)) ? (code as LeadSourceCode) : "unknown";
  const sub = known === "meta" && (detail === "FB" || detail === "IG") ? detail : null;
  const look = tag(known, sub);
  return {
    key: sub ? `meta:${sub}` : known,
    code: known,
    detail: sub,
    label: look.label,
    color: look.color,
    icon: `/brand/source/${sub === "IG" ? "instagram" : known}.webp`,
  };
}

function rawFields(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function field(fields: Record<string, unknown>, key: string) {
  const value = fields[key];
  return typeof value === "string" ? value.trim().slice(0, 80) : "";
}

/**
 * One short line under the tag: how the source was found, so a manager can trust it or fix it.
 * Built from the evidence saved with the tag (source_raw), in the same order the rules run.
 */
export function sourceReason(input: { code: string | null | undefined; method?: string | null; raw?: string | null }) {
  const method = text(input.method);
  if (method === "manual") return "выбран вручную";
  const code = (LEAD_SOURCE_CODES as readonly string[]).includes(String(input.code)) ? (input.code as LeadSourceCode) : "unknown";
  if (method === "ai") return "угадан по тексту заявки — проверьте";
  const fields = rawFields(input.raw);
  const tail = fields.backfill === true ? " · по старым данным" : "";
  if (code === "unknown") return "меток нет — выберите источник вручную";
  const channel = normalizeChannel(field(fields, "channel"));
  const utmSource = field(fields, "utm_source");
  const callrail = field(fields, "callrail_source");
  const referrer = host(field(fields, "referrer"));
  let why = "";
  if (code === "referral") why = fields.referral_code ? "по коду рекомендации" : "отмечен как рекомендация";
  else if (code === "meta" && fields.fbclid) why = "по метке рекламы Facebook (fbclid)";
  else if (code === "meta" && channel === "meta_lead_ads") why = "форма Meta Lead Ads";
  else if (code === "meta" && channel === "messenger") why = "написал в Messenger";
  else if (code === "google_lead_form") why = "форма Google";
  else if (code === "google_ads" && (fields.gclid || fields.gbraid || fields.wbraid)) why = "по метке рекламы Google (gclid)";
  else if (callrail) why = `звонок через CallRail · ${callrail}`;
  else if (code === "whatsapp") why = "написал в WhatsApp";
  else if (code === "telegram") why = "написал в Telegram";
  else if (code === "email") why = "пришёл письмом";
  else if (code === "call") why = "входящий звонок";
  else if (code === "website") why = utmSource ? `форма на сайте · utm_source=${utmSource}` : "форма на сайте";
  else if (utmSource) why = `по метке utm_source=${utmSource}`;
  else if (referrer) why = `пришёл со страницы ${referrer}`;
  else if (code === "google_ads") why = "заявка с рекламы Google";
  else why = channel ? `канал «${channel}»` : "по данным заявки";
  return `${why}${tail}`;
}

/** The CallRail source name written into the notes of a call lead («CallRail: <source> · <type> · …»). */
export function callrailSourceFromNotes(notes: string | null | undefined) {
  const match = /CallRail:\s*([^·\n]+?)\s*·/.exec(String(notes || ""));
  const name = match?.[1]?.trim() || "";
  return name && name.toLowerCase() !== "null" && name.toLowerCase() !== "undefined" ? name.slice(0, 80) : null;
}

/** A lead already in the database, as the backfill reads it. */
export type StoredLeadForSource = {
  source?: string | null;
  external_source?: string | null;
  notes?: string | null;
  touch?: {
    utm_source?: string | null; utm_medium?: string | null; utm_campaign?: string | null;
    gclid?: string | null; gbraid?: string | null; wbraid?: string | null; meta_fbclid?: string | null; landing_page?: string | null;
  } | null;
};

/** The same evidence an intake would have stamped, rebuilt from what an older lead kept. */
export function evidenceFromStoredLead(lead: StoredLeadForSource): LeadSourceEvidence {
  const channels = [lead.source, lead.external_source].map(normalizeChannel).filter(Boolean);
  const channel = channels.find((value) => detectLeadSource({ channel: value }).code !== "unknown") ?? channels[0] ?? null;
  const touch = lead.touch ?? null;
  const callrailSource = channel === "callrail" ? callrailSourceFromNotes(lead.notes) : null;
  return {
    channel,
    utmSource: touch?.utm_source,
    utmMedium: touch?.utm_medium,
    utmCampaign: touch?.utm_campaign,
    gclid: touch?.gclid,
    gbraid: touch?.gbraid,
    wbraid: touch?.wbraid,
    fbclid: touch?.meta_fbclid,
    referrer: touch?.landing_page,
    callrailSource,
  };
}

export type SourceReportRow = { code: LeadSourceCode; label: string; color: string; leads: number; conversions: number };

export function sourceReport(
  rows: Array<{ code: string; createdAt: string; converted: boolean }>,
  now = Date.now(),
): Record<7 | 30 | 90, SourceReportRow[]> {
  const windows = [7, 30, 90] as const;
  const result = {} as Record<7 | 30 | 90, SourceReportRow[]>;
  for (const days of windows) {
    const from = now - days * 86_400_000;
    const counts = new Map<LeadSourceCode, { leads: number; conversions: number }>();
    for (const row of rows) {
      const at = Date.parse(row.createdAt);
      if (!Number.isFinite(at) || at < from || at > now) continue;
      const code = LEAD_SOURCE_CODES.includes(row.code as LeadSourceCode) ? (row.code as LeadSourceCode) : "unknown";
      const item = counts.get(code) ?? { leads: 0, conversions: 0 };
      item.leads += 1;
      if (row.converted) item.conversions += 1;
      counts.set(code, item);
    }
    result[days] = [...counts.entries()].map(([code, item]) => ({ code, label: TAGS[code].label, color: TAGS[code].color, ...item }));
  }
  return result;
}
