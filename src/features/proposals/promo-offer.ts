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
};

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
  };
  // A promo price at or above the base is no promo.
  if (offer.base_per_sqft && offer.promo_per_sqft && offer.promo_per_sqft >= offer.base_per_sqft) {
    offer.promo_per_sqft = null;
    offer.discount = 0;
  }
  if (!offer.promo_per_sqft) offer.discount = 0;
  // A date wins over «N days»: the manager picked one of the two.
  if (offer.until) offer.days = null;
  const empty = !offer.film && !offer.base_per_sqft && !offer.discount && !offer.includes && !offer.video;
  return empty ? null : offer;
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
  if (!offer?.discount) return null;
  if (offer.until) return endOfLosAngelesDay(offer.until);
  if (!offer.days) return null;
  const start = asDate(dates.sent_at) ?? asDate(dates.client_viewed_at);
  return start ? new Date(start.getTime() + offer.days * 86_400_000) : null;
}

/** Whether the promo price applies: before its end, or the client approved before its end. */
export function promoActive(offer: PromoOffer | null, dates: OfferDates & { promo_accepted_at?: Date | string | null }, now = new Date()) {
  if (!offer?.discount) return false;
  const ends = promoEndsAt(offer, dates);
  const accepted = asDate(dates.promo_accepted_at);
  if (accepted) return !ends || accepted.getTime() <= ends.getTime();
  return !ends || now.getTime() <= ends.getTime();
}

/** The selected total the client pays: the lines at base, less the promo while it runs. */
export function promoSelectedTotal(baseSelectedTotal: number, offer: PromoOffer | null, active: boolean) {
  const base = Math.max(0, Math.round(baseSelectedTotal * 100) / 100);
  if (!active || !offer?.discount) return base;
  return Math.max(0, Math.round((base - Math.min(offer.discount, base)) * 100) / 100);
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
};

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
  return {
    film: offer.film,
    area_sqft: offer.area_sqft,
    base_per_sqft: offer.base_per_sqft,
    promo_per_sqft: offer.discount ? offer.promo_per_sqft : null,
    base_total: Math.max(0, Math.round(baseSelectedTotal * 100) / 100),
    total: promoSelectedTotal(baseSelectedTotal, offer, active),
    discount: active ? Math.min(offer.discount, Math.max(0, baseSelectedTotal)) : 0,
    active,
    expired: Boolean(offer.discount) && !active,
    ends_at: ends ? ends.toISOString() : null,
    days_from_send: offer.discount && !ends && offer.days ? offer.days : null,
    includes: offer.includes,
    video: video ? { src: video.src, poster: video.poster, title: video.title } : null,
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
