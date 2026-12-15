/**
 * Which service a new lead is about (smart, solar, privacy, decor, safety) and
 * which channel it came from, worked out from what the CRM already stores:
 * the campaign name (Google Ads, Meta, CallRail), the site page, the answer in
 * the form and the CallRail tracking number. Owner, 2026-12-15: «лиды сразу
 * определяют направление … и цветные значки откуда лид».
 *
 * Rules, first match wins: campaign name → site page → form answer → call
 * tracking number. Nothing matched → «Уточнить», the manager picks it once.
 * A direction a person picked by hand (leads.service_direction) always wins.
 */

export const LEAD_DIRECTIONS = [
  { code: "smart", name: "Смарт" },
  { code: "solar", name: "Солнце" },
  { code: "privacy", name: "Приватность" },
  { code: "decor", name: "Декор" },
  { code: "safety", name: "Защита" },
] as const;

export type LeadDirectionCode = (typeof LEAD_DIRECTIONS)[number]["code"];

/** Words that name a direction, English and Russian. Smart is tried first: «smart privacy film» is smart film. */
const DIRECTION_WORDS: [LeadDirectionCode, RegExp][] = [
  ["smart", /smart|pdlc|switchable|смарт|умн(ая|ое|ые|ой)/i],
  ["safety", /safety|security|protect|shatter|anti[\s-]?graffiti|защит|безопасн|антивандал/i],
  ["decor", /decor|pattern|logo|декор|узор|логотип/i],
  ["privacy", /privacy|frost|приват|матов/i],
  ["solar", /solar|\bsun\b|heat|\buv\b|tint|glare|солн|жар|тонир|тепл/i],
];

export function directionFromText(value: string | null | undefined): LeadDirectionCode | null {
  const text = (value || "").trim();
  if (!text) return null;
  for (const [code, words] of DIRECTION_WORDS) if (words.test(text)) return code;
  return null;
}

export function directionName(code: string | null | undefined) {
  return LEAD_DIRECTIONS.find((item) => item.code === code)?.name ?? "Уточнить";
}

export function isLeadDirection(value: unknown): value is LeadDirectionCode {
  return LEAD_DIRECTIONS.some((item) => item.code === value);
}

/** Form answers inside the lead notes: «Service: Smart film» (site) or «which_service: Solar & Heat Control» (Meta). */
export function formServiceAnswers(notes: string | null | undefined) {
  return (notes || "")
    .split("\n")
    .map((line) => /^\s*([A-Za-z_ ]*(?:service|film|need|interest)[A-Za-z_ ]*)\s*:\s*(.+)$/i.exec(line))
    .filter((match): match is RegExpExecArray => Boolean(match))
    .map((match) => match[2].trim())
    .filter(Boolean);
}

function pagePath(value: string) {
  try {
    return new URL(value).pathname;
  } catch {
    return value;
  }
}

export type DirectionSignals = {
  campaigns: string[];
  pages: string[];
  formAnswers: string[];
  callTrackers: string[];
};

export type LeadDirection = { code: LeadDirectionCode | null; name: string; reason: string; manual: boolean };

export function detectLeadDirection(signals: DirectionSignals, manual?: string | null): LeadDirection {
  if (isLeadDirection(manual)) return { code: manual, name: directionName(manual), reason: "выбрал менеджер", manual: true };
  const steps: [string[], (value: string) => string, (value: string) => string][] = [
    [signals.campaigns, (value) => value, (value) => `кампания «${value}»`],
    [signals.pages, pagePath, (value) => `страница ${pagePath(value)}`],
    [signals.formAnswers, (value) => value, (value) => `ответ в форме: «${value}»`],
    [signals.callTrackers, (value) => value, (value) => `номер CallRail «${value}»`],
  ];
  for (const [values, read, explain] of steps) {
    for (const value of values) {
      const code = directionFromText(read(value));
      if (code) return { code, name: directionName(code), reason: explain(value), manual: false };
    }
  }
  return { code: null, name: "Уточнить", reason: "не определилось — выберите при звонке", manual: false };
}

export const LEAD_CHANNELS = {
  google: "Google Ads",
  facebook: "Facebook",
  website: "Сайт",
  call: "Звонок",
  messenger: "Бот Messenger",
  cold: "Холодный обзвон",
  referral: "Рекомендация",
  other: "Другое",
} as const;

export type LeadChannelCode = keyof typeof LEAD_CHANNELS;

export type ChannelTouch = { gclid?: string | null; gbraid?: string | null; wbraid?: string | null; utm_source?: string | null; utm_medium?: string | null };

/** Where the lead came from, for the coloured badge. The ad network wins over the page it landed on. */
export function leadChannel(source: string | null | undefined, touches: ChannelTouch[] = []): { code: LeadChannelCode; label: string } {
  const raw = (source || "").toLowerCase();
  const pick = (code: LeadChannelCode) => ({ code, label: LEAD_CHANNELS[code] });
  if (/messenger/.test(raw)) return pick("messenger");
  if (/cold|холодн/.test(raw)) return pick("cold");
  if (/referr|рекоменд|friend/.test(raw)) return pick("referral");
  if (raw === "meta_lead_ads" || /facebook|instagram|\bmeta\b/.test(raw)) return pick("facebook");
  const google = touches.some((touch) => touch.gclid || touch.gbraid || touch.wbraid || /google|adwords/i.test(touch.utm_source || ""));
  const meta = touches.some((touch) => /facebook|instagram|\bfb\b|\big\b|meta/i.test(touch.utm_source || ""));
  if (raw === "callrail") return google ? { code: "call", label: "Звонок · Google Ads" } : pick("call");
  if (google) return pick("google");
  if (meta) return pick("facebook");
  if (/website|site|landing|form|calculator/.test(raw)) return pick("website");
  return source ? { code: "other", label: source } : pick("other");
}
