/**
 * Owner, 2026-12-24: «Нужно дать так на 8 мил и на 14 мил… базовая цена… если она сейчас закажет… 3 дня…
 * если заезжать до НГ… и наше КП в СРМ должна иметь такую гибкую систему».
 *
 * Every КП of a project (the main one and each option) may carry its own offer: the film, the base price
 * per sq ft and the promo price per sq ft, the dollars off while the promo runs, when the promo ends (N days
 * from sending, or a date), what is included (e.g. silicone) and a video by film type. The lines of the КП
 * stay at the base price; while the promo runs the server takes the promo dollars off the selected total,
 * and after it ends the client pays the base price. A client who approved inside the promo keeps it.
 *
 * Everything the client reads here is English only, like the whole page.
 */

import { clientEnglish } from "./client-english";

export type PromoOffer = {
  /** The film the client gets in this option, e.g. "Security film 14 mil". */
  film: string | null;
  area_sqft: number | null;
  base_per_sqft: number | null;
  promo_per_sqft: number | null;
  /** Dollars off the selected total while the promo runs (counted by the CRM from the windows). */
  discount: number;
  /** The promo ends this many days after the КП is sent (or first opened). */
  days: number | null;
  /** …or at the end of this day in Los Angeles (YYYY-MM-DD). */
  until: string | null;
  includes: string | null;
  video: PromoVideoKey | null;
  /**
   * Owner, 2026-12-28: «чтобы мы могли ему потом применить какую-то скидку, чтобы он скидку тоже увидел».
   * A discount on whatever the client picks (per-window options change the total): a percent of the
   * selected total, or a flat amount, with the English line the client reads. It may be set after the
   * КП was sent (same link) and follows the same end date as the promo.
   */
  area_discount?: AreaDiscount;
  discount_percent: number | null;
  discount_amount: number | null;
  discount_label: string | null;
  /**
   * Owner, 2026-12-28 (Roger's house): the promo per sq ft is for the solar film only, and it follows the
   * client's picks. The CRM marks each line the promo covers with `dynamic_fields.promo_sqft`; with
   * `by_line` the dollars off are counted from the lines the client keeps, not fixed at sending.
   */
  by_line: boolean;
};

/** A КП line as the promo reads it. */
export type PromoLineItem = { line_price: unknown; client_selected?: boolean | null; dynamic_fields?: unknown };

function round2(value: number) {
  return Math.round(value * 100) / 100;
}

/**
 * The promo dollars of one line: its price less the promo price on its sq ft (never below the promo price).
 * Each direction has its own promo price (solar $15 → $12, smart $65 → $45): the line carries its own.
 */
export function promoLineDollars(item: PromoLineItem, promoPerSqft: number | null | undefined) {
  const fields = item.dynamic_fields && typeof item.dynamic_fields === "object" ? (item.dynamic_fields as Record<string, unknown>) : {};
  const sqft = Number(fields.promo_sqft);
  const own = Number(fields.promo_per_sqft);
  const rate = own > 0 ? own : Number(promoPerSqft) || 0;
  const price = Number(item.line_price);
  if (!(rate > 0) || !(sqft > 0) || !Number.isFinite(price)) return 0;
  return Math.max(0, round2(price - rate * sqft));
}

/** The promo dollars of the lines the client keeps (a line-by-line offer), else the offer's own number. */
export function promoDollarsForItems(offer: PromoOffer | null | undefined, items: PromoLineItem[] | null | undefined) {
  if (!offer) return 0;
  if (!offer.by_line || !Array.isArray(items)) return offer.discount;
  return round2(items.reduce((sum, item) => sum + (item.client_selected ? promoLineDollars(item, offer.promo_per_sqft) : 0), 0));
}

export type AreaDiscount = { full_sqft: number; percent: number };

/** Only the chosen film contributes footage. Its extras and deferred rooms carry no scope_sqft. */
export function selectedVolume(rule: AreaDiscount, items: PromoLineItem[]) {
  const sqft = round2(items.reduce((sum, item) => {
    const value = Number((item.dynamic_fields as Record<string, unknown> | null)?.scope_sqft);
    return item.client_selected && Number.isFinite(value) && value > 0 ? sum + value : sum;
  }, 0));
  const share = rule.full_sqft > 0 ? Math.min(1, sqft / rule.full_sqft) : 0;
  return { area_sqft: sqft, discount_percent: round2(rule.percent * share) };
}

export function offerForSelection(offer: PromoOffer | null, items: PromoLineItem[] | null | undefined): PromoOffer | null {
  if (!offer || !Array.isArray(items)) return offer;
  if (!offer.by_line && !offer.area_discount) return offer;
  return { ...offer, discount: promoDollarsForItems(offer, items),
    ...(offer.area_discount ? selectedVolume(offer.area_discount, items) : {}) };
}

/** Videos by film type, served from public/ (the page loads only the poster until the client taps play). */
export const PROMO_VIDEOS = {
  "security-break-in": {
    src: "/proposal/video/security-film-break-in.mp4",
    poster: "/proposal/video/security-film-break-in.jpg",
    title: "Watch: a break-in against security film",
    direction: "safety",
  },
} as const;

export type PromoVideoKey = keyof typeof PROMO_VIDEOS;

const MAX_PROMO_DAYS = 60;
const MAX_DISCOUNT_PERCENT = 50;

function money(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? Math.round(number * 100) / 100 : null;
}

function isoDay(value: unknown) {
  const text = typeof value === "string" ? value.trim().slice(0, 10) : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const [y, m, d] = text.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? text : null;
}

/** A clean offer from the CRM's snapshot, or null when there is nothing to show. */
export function normalizePromoOffer(input: unknown): PromoOffer | null {
  if (!input || typeof input !== "object") return null;
  const raw = input as Record<string, unknown>;
  const days = Math.round(Number(raw.days));
  const video = typeof raw.video === "string" && raw.video in PROMO_VIDEOS ? (raw.video as PromoVideoKey) : null;
  const offer: PromoOffer = {
    film: clientEnglish(typeof raw.film === "string" ? raw.film.trim().slice(0, 80) : "", "") || null,
    area_sqft: money(raw.area_sqft),
    base_per_sqft: money(raw.base_per_sqft),
    promo_per_sqft: money(raw.promo_per_sqft),
    discount: money(raw.discount) ?? 0,
    days: Number.isInteger(days) && days >= 1 && days <= MAX_PROMO_DAYS ? days : null,
    until: isoDay(raw.until),
    includes: clientEnglish(typeof raw.includes === "string" ? raw.includes.trim().slice(0, 160) : "", "") || null,
    video,
    discount_percent: null,
    discount_amount: null,
    discount_label: null,
    by_line: raw.by_line === true,
  };
  const percent = Math.round(Number(raw.discount_percent) * 100) / 100;
  if (Number.isFinite(percent) && percent > 0 && percent <= MAX_DISCOUNT_PERCENT) offer.discount_percent = percent;
  // A percent wins over a flat amount: the manager picked one of the two.
  else offer.discount_amount = money(raw.discount_amount);
  const full = Number((raw.area_discount as Record<string, unknown> | null)?.full_sqft);
  if (offer.discount_percent && Number.isFinite(full) && round2(full) > 0) {
    offer.area_discount = { full_sqft: round2(full), percent: offer.discount_percent };
  }
  offer.discount_label = clientEnglish(typeof raw.discount_label === "string" ? raw.discount_label.trim().slice(0, 60) : "", "") || null;
  // A promo price at or above the base is no promo.
  if (offer.base_per_sqft && offer.promo_per_sqft && offer.promo_per_sqft >= offer.base_per_sqft) {
    offer.promo_per_sqft = null;
    if (!offer.by_line) offer.discount = 0;
  }
  // A line-by-line promo counts its dollars from the lines' own promo prices (offerForSelection).
  if (!offer.promo_per_sqft && !offer.by_line) offer.discount = 0;
  // A date wins over «N days»: the manager picked one of the two.
  if (offer.until) offer.days = null;
  if (!offer.discount_percent && !offer.discount_amount) offer.discount_label = null;
  const empty = !offer.film && !offer.base_per_sqft && !offerHasDiscount(offer) && !offer.includes && !offer.video;
  return empty ? null : offer;
}

/** Whether the offer takes anything off: the per-sq-ft promo, or the discount on the client's picks. */
export function offerHasDiscount(offer: PromoOffer | null | undefined) {
  return Boolean(offer && (offer.discount > 0 || offer.by_line || offer.area_discount || offer.discount_percent || offer.discount_amount));
}

/** The discount on the client's picks, from the total left after the per-sq-ft promo. */
export function clientDiscountAmount(offer: PromoOffer | null | undefined, total: number) {
  const base = Math.max(0, Math.round(total * 100) / 100);
  if (!offer || !base) return 0;
  if (offer.discount_percent) return Math.min(base, Math.round(base * offer.discount_percent) / 100);
  if (offer.discount_amount) return Math.min(base, offer.discount_amount);
  return 0;
}

/** The stored JSON read back (the same rules as a new offer). */
export function proposalPromoOffer(proposal: { promo_offer?: unknown } | null | undefined): PromoOffer | null {
  return normalizePromoOffer(proposal?.promo_offer ?? null);
}

/** Los Angeles' offset from UTC at a moment, in minutes (−480 in winter, −420 in summer). */
function losAngelesOffsetMinutes(at: Date) {
  const part = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "shortOffset" })
    .formatToParts(at)
    .find((item) => item.type === "timeZoneName")?.value ?? "GMT-8";
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(part);
  if (!match) return -480;
  const minutes = Number(match[2]) * 60 + Number(match[3] ?? 0);
  return match[1] === "-" ? -minutes : minutes;
}

/** 23:59:59 of a day in Los Angeles, as a moment. */
export function endOfLosAngelesDay(day: string) {
  const [y, m, d] = day.split("-").map(Number);
  const wallClock = Date.UTC(y, m - 1, d, 23, 59, 59);
  const offset = losAngelesOffsetMinutes(new Date(wallClock + 8 * 3_600_000));
  return new Date(wallClock - offset * 60_000);
}

type OfferDates = { sent_at?: Date | string | null; client_viewed_at?: Date | string | null };

function asDate(value: Date | string | null | undefined) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * When the promo ends. «3 days» counts from when the КП was sent (or first opened, when the manager only
 * copied the link); null while it has not reached the client yet, or when the offer has no deadline.
 */
export function promoEndsAt(offer: PromoOffer | null, dates: OfferDates) {
  if (!offer || !offerHasDiscount(offer)) return null;
  if (offer.until) return endOfLosAngelesDay(offer.until);
  if (!offer.days) return null;
  const start = asDate(dates.sent_at) ?? asDate(dates.client_viewed_at);
  return start ? new Date(start.getTime() + offer.days * 86_400_000) : null;
}

/** Whether the promo price applies: before its end, or the client approved before its end. */
export function promoActive(offer: PromoOffer | null, dates: OfferDates & { promo_accepted_at?: Date | string | null }, now = new Date()) {
  if (!offer || !offerHasDiscount(offer)) return false;
  const ends = promoEndsAt(offer, dates);
  const accepted = asDate(dates.promo_accepted_at);
  if (accepted) return !ends || accepted.getTime() <= ends.getTime();
  return !ends || now.getTime() <= ends.getTime();
}

/** The selected total the client pays: the lines at base, less the promo and the discount while they run. */
export function promoSelectedTotal(baseSelectedTotal: number, offer: PromoOffer | null, active: boolean) {
  const base = Math.max(0, Math.round(baseSelectedTotal * 100) / 100);
  if (!active || !offer) return base;
  const afterPromo = Math.max(0, Math.round((base - Math.min(offer.discount, base)) * 100) / 100);
  return Math.max(0, Math.round((afterPromo - clientDiscountAmount(offer, afterPromo)) * 100) / 100);
}

export type ClientPromoOffer = {
  film: string | null;
  area_sqft: number | null;
  base_per_sqft: number | null;
  promo_per_sqft: number | null;
  base_total: number;
  total: number;
  discount: number;
  active: boolean;
  expired: boolean;
  ends_at: string | null;
  /** «3 days» that start when the КП is sent: shown as «3 days from today» until then. */
  days_from_send: number | null;
  includes: string | null;
  video: { src: string; poster: string; title: string } | null;
  /** The discount on the client's picks: its line («Holiday discount 5%») and its dollars. */
  discount_label: string | null;
  area_discount?: AreaDiscount;
  discount_percent: number | null;
  discount_amount: number | null;
  /** The per-sq-ft promo dollars, and the discount on the picks, while they run. */
  promo_discount: number;
  client_discount: number;
  /** A line-by-line promo: the page counts the dollars off the lines the client keeps at this price. */
  by_line: boolean;
  line_promo_per_sqft: number | null;
};

/**
 * The client's page recounts the total as he picks options, before the server saves: the same rule as
 * promoSelectedTotal (the per-sq-ft promo first, then the percent or the flat discount).
 */
export function clientTotalWithOffer(selectedTotal: number, offer: Pick<ClientPromoOffer, "active" | "promo_discount" | "discount_percent" | "discount_amount"> | null) {
  const base = Math.max(0, Math.round(selectedTotal * 100) / 100);
  if (!offer?.active) return { total: base, promo: 0, discount: 0 };
  const promo = Math.min(base, Math.max(0, offer.promo_discount || 0));
  const afterPromo = Math.round((base - promo) * 100) / 100;
  const discount = offer.discount_percent
    ? Math.min(afterPromo, Math.round(afterPromo * offer.discount_percent) / 100)
    : Math.min(afterPromo, Math.max(0, offer.discount_amount || 0));
  return { total: Math.round((afterPromo - discount) * 100) / 100, promo, discount };
}

/** What the client's page shows about one КП's offer. */
export function clientPromoOffer(
  offer: PromoOffer | null,
  dates: OfferDates & { promo_accepted_at?: Date | string | null },
  baseSelectedTotal: number,
  now = new Date(),
): ClientPromoOffer | null {
  if (!offer) return null;
  const active = promoActive(offer, dates, now);
  const ends = promoEndsAt(offer, dates);
  const video = offer.video ? PROMO_VIDEOS[offer.video] : null;
  const base = Math.max(0, Math.round(baseSelectedTotal * 100) / 100);
  const total = promoSelectedTotal(baseSelectedTotal, offer, active);
  const promoDollars = active ? Math.min(offer.discount, base) : 0;
  const hasDiscount = offerHasDiscount(offer);
  return {
    film: offer.film,
    area_sqft: offer.area_sqft,
    base_per_sqft: offer.base_per_sqft,
    promo_per_sqft: offer.discount || offer.by_line ? offer.promo_per_sqft : null,
    base_total: base,
    total,
    // Everything the client saves: the per-sq-ft promo and the discount on his picks.
    discount: Math.round((base - total) * 100) / 100,
    active,
    expired: hasDiscount && !active,
    ends_at: ends ? ends.toISOString() : null,
    days_from_send: hasDiscount && !ends && offer.days ? offer.days : null,
    includes: offer.includes,
    video: video ? { src: video.src, poster: video.poster, title: video.title } : null,
    discount_label: offer.discount_percent || offer.discount_amount
      ? [offer.discount_label || "Your discount", offer.discount_percent ? `${offer.discount_percent}%` : ""].filter(Boolean).join(" ")
      : null,
    ...(offer.area_discount ? { area_discount: offer.area_discount } : {}),
    discount_percent: offer.discount_percent,
    discount_amount: offer.discount_amount,
    promo_discount: promoDollars,
    client_discount: active ? Math.round((base - promoDollars - total) * 100) / 100 : 0,
    by_line: offer.by_line,
    line_promo_per_sqft: offer.by_line ? offer.promo_per_sqft : null,
  };
}

/**
 * Owner's rule «КП действует 5 дней»: the date the client sees under «Valid through».
 * - after approval `expires_at` holds the deposit due date and is shown as it is;
 * - otherwise `valid_until` (5 days from the first send; КП sent before it existed have none);
 * - a running promo that ends later (8 mil «until Dec 31») keeps the КП valid until the promo ends,
 *   so the page never says the КП expires while its promo price still holds.
 * No date, no line: null.
 */
export function publicValidThrough(
  proposal: OfferDates & { expires_at?: Date | string | null; valid_until?: Date | string | null; promo_offer?: unknown; promo_accepted_at?: Date | string | null },
  now = new Date(),
) {
  const approvedDue = asDate(proposal.expires_at);
  if (approvedDue) return approvedDue.toISOString();
  const valid = asDate(proposal.valid_until);
  if (!valid) return null;
  const offer = normalizePromoOffer(proposal.promo_offer);
  const promoEnd = promoActive(offer, proposal, now) ? promoEndsAt(offer, proposal) : null;
  return (promoEnd && promoEnd.getTime() > valid.getTime() ? promoEnd : valid).toISOString();
}

/**
 * Owner, 2026-12-28 (Roger's house): «Total Project со смартом и Total без смарта», each with its discount.
 * The total of one set of lines: before the discount, the discount, after it (a line-by-line promo counts
 * its dollars from these lines; otherwise the offer's own promo dollars apply).
 */
export function clientScenarioTotal(
  items: PromoLineItem[],
  offer: { active: boolean; area_discount?: AreaDiscount; promo_discount?: number; discount_percent?: number | null; discount_amount?: number | null; by_line?: boolean; line_promo_per_sqft?: number | null } | null,
) {
  const base = round2(items.reduce((sum, item) => sum + (Number(item.line_price) || 0), 0));
  const promo = offer?.active && offer.by_line
    ? round2(items.reduce((sum, item) => sum + promoLineDollars(item, offer.line_promo_per_sqft), 0))
    : offer?.promo_discount ?? 0;
  const volume = offer?.area_discount ? selectedVolume(offer.area_discount, items.map(item => ({ ...item, client_selected: true }))) : null;
  const counted = clientTotalWithOffer(base, offer ? { active: offer.active, promo_discount: promo, discount_percent: volume?.discount_percent ?? offer.discount_percent ?? null, discount_amount: offer.discount_amount ?? null } : null);
  return { before: base, discount: round2(base - counted.total), after: counted.total };
}
