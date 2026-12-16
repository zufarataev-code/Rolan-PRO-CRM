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
  meta: { label: "Meta", color: "#C4B5FD" },
  google_ads: { label: "Google Ads", color: "#86EFAC" },
  google_lead_form: { label: "Google форма", color: "#67E8F9" },
  website: { label: "Сайт", color: "#8FD0B4" },
  call: { label: "Звонок", color: "#FDBA74" },
  whatsapp: { label: "WhatsApp", color: "#4ADE80" },
  telegram: { label: "Telegram", color: "#7DD3FC" },
  email: { label: "Почта", color: "#FDE68A" },
  yelp: { label: "Yelp", color: "#FCA5A5" },
  referral: { label: "Реферал", color: "#F0ABFC" },
  organic: { label: "Органика", color: "#A5F3FC" },
  unknown: { label: "Неизвестно", color: "#CBD5E1" },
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

function tag(code: LeadSourceCode, detail: "FB" | "IG" | null = null, method: LeadSourceTag["method"] = "rule", confidence: number | null = 1): LeadSourceTag {
  return { code, detail: code === "meta" ? detail : null, label: TAGS[code].label, color: TAGS[code].color, method, confidence };
}

/** First matching rule wins. Unknown is the last result, not a guess. */
export function detectLeadSource(evidence: LeadSourceEvidence): LeadSourceTag {
  const source = text(evidence.utmSource);
  const medium = text(evidence.utmMedium);
  const channel = text(evidence.channel);
  const referrer = host(evidence.referrer);
  const callSource = text(evidence.callrailSource);

  if (text(evidence.referralCode) || medium === "referral" || channel === "referral" || source === "referral" || source === "partner") {
    return tag("referral");
  }
  if (evidence.fbclid || /^(facebook|fb|instagram|ig|meta)$/.test(source) || channel === "meta_lead_ads" || channel === "facebook" || channel === "instagram" || channel === "messenger") {
    return tag("meta", metaDetail({ ...evidence, utmSource: source || channel }));
  }
  if (evidence.googleLeadForm || medium === "lead_form" || medium === "lsa" || channel === "google_lead_form" || /lead form|local services/.test(`${medium} ${source} ${text(evidence.utmCampaign)}`)) {
    return tag("google_lead_form");
  }
  if (evidence.gclid || evidence.gbraid || evidence.wbraid || ((source === "google" || source === "adwords") && /cpc|ppc|paid|pmax|performance_max/.test(medium)) || /google ads|adwords|paid/.test(callSource)) {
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
  const name = source.detail ? `${source.label} · ${source.detail}` : source.label;
  return source.method === "ai" ? `${name} · ИИ` : name;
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
