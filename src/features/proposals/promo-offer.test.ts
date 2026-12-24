import assert from "node:assert/strict";
import test from "node:test";

import {
  clientPromoOffer,
  endOfLosAngelesDay,
  normalizePromoOffer,
  promoActive,
  promoEndsAt,
  promoSelectedTotal,
} from "./promo-offer";

// The owner's example, 2026-12-24: one measurement of 339.21 sq ft, two options.
const AREA = 339.21;
const mil14 = normalizePromoOffer({
  film: "Security film 14 mil",
  area_sqft: AREA,
  base_per_sqft: 35,
  promo_per_sqft: 19,
  discount: Math.round(AREA * (35 - 19) * 100) / 100,
  days: 3,
  includes: "Installation and cleanup",
  video: "security-break-in",
});
const mil8 = normalizePromoOffer({
  film: "Security film 8 mil",
  area_sqft: AREA,
  base_per_sqft: 20,
  promo_per_sqft: 12,
  discount: Math.round(AREA * (20 - 12) * 100) / 100,
  until: "2026-12-31",
  includes: "Structural silicone on every glass edge",
  video: "security-break-in",
});

test("the owner's two options keep their prices, deadlines and video", () => {
  assert.ok(mil14 && mil8);
  assert.equal(mil14.discount, 5427.36);
  assert.equal(mil14.days, 3);
  assert.equal(mil14.until, null);
  assert.equal(mil8.discount, 2713.68);
  assert.equal(mil8.until, "2026-12-31");
  assert.equal(mil8.includes, "Structural silicone on every glass edge");
  assert.equal(mil8.video, "security-break-in");
});

test("a promo at or above the base price, or a broken input, is no promo", () => {
  const same = normalizePromoOffer({ base_per_sqft: 20, promo_per_sqft: 20, discount: 100, days: 3 });
  assert.equal(same?.discount, 0);
  assert.equal(same?.promo_per_sqft, null);
  assert.equal(normalizePromoOffer({ discount: -5 }), null);
  assert.equal(normalizePromoOffer(null), null);
  assert.equal(normalizePromoOffer({ video: "not-a-video" }), null);
  assert.equal(normalizePromoOffer({ base_per_sqft: 30, promo_per_sqft: 20, discount: 50, days: 365 })?.days, null);
  assert.equal(normalizePromoOffer({ base_per_sqft: 30, promo_per_sqft: 20, discount: 50, until: "2026-02-30" })?.until, null);
});

test("Russian text never reaches the client page", () => {
  const offer = normalizePromoOffer({ film: "Плёнка 14 мил что-то", includes: "Силикон по периметру", base_per_sqft: 35 });
  assert.ok(offer);
  assert.ok(!/[А-Яа-я]/.test(String(offer.film ?? "")));
  assert.ok(!/[А-Яа-я]/.test(String(offer.includes ?? "")));
});

test("3 days count from sending, or from the first view when the link was only copied", () => {
  const sent = new Date("2026-12-24T20:00:00Z");
  assert.equal(promoEndsAt(mil14, {})?.toISOString() ?? null, null);
  assert.equal(promoEndsAt(mil14, { sent_at: sent })?.toISOString(), "2026-12-27T20:00:00.000Z");
  assert.equal(promoEndsAt(mil14, { client_viewed_at: sent })?.toISOString(), "2026-12-27T20:00:00.000Z");
});

test("«until New Year» ends at midnight in Los Angeles, summer time included", () => {
  assert.equal(endOfLosAngelesDay("2026-12-31").toISOString(), "2027-01-01T07:59:59.000Z");
  assert.equal(endOfLosAngelesDay("2026-07-04").toISOString(), "2026-07-05T06:59:59.000Z");
  assert.equal(promoEndsAt(mil8, {})?.toISOString(), "2027-01-01T07:59:59.000Z");
});

test("the promo runs until its end, then the base price applies", () => {
  const sent = new Date("2026-12-24T20:00:00Z");
  assert.equal(promoActive(mil14, {}, new Date("2027-02-01T00:00:00Z")), true, "not sent yet: the 3 days have not started");
  assert.equal(promoActive(mil14, { sent_at: sent }, new Date("2026-12-26T00:00:00Z")), true);
  assert.equal(promoActive(mil14, { sent_at: sent }, new Date("2026-12-28T00:00:00Z")), false);
  assert.equal(promoActive(mil8, {}, new Date("2026-12-31T23:00:00-08:00")), true);
  assert.equal(promoActive(mil8, {}, new Date("2027-01-01T00:30:00-08:00")), false);
});

test("a client who approved inside the promo keeps it", () => {
  const sent = new Date("2026-12-24T20:00:00Z");
  const later = new Date("2027-03-01T00:00:00Z");
  assert.equal(promoActive(mil14, { sent_at: sent, promo_accepted_at: "2026-12-26T10:00:00Z" }, later), true);
  assert.equal(promoActive(mil14, { sent_at: sent, promo_accepted_at: "2026-12-29T10:00:00Z" }, later), false);
});

test("the selected total: base lines less the promo while it runs, never below zero", () => {
  const base = Math.round(AREA * 35 * 100) / 100; // 11872.35
  assert.equal(promoSelectedTotal(base, mil14, true), 6444.99);
  assert.equal(promoSelectedTotal(base, mil14, false), base);
  assert.equal(promoSelectedTotal(100, mil14, true), 0);
  assert.equal(promoSelectedTotal(base, null, true), base);
});

test("the client sees the struck base total, the promo total and when it ends", () => {
  const sent = new Date("2026-12-24T20:00:00Z");
  const base8 = Math.round(AREA * 20 * 100) / 100; // 6784.2
  const view = clientPromoOffer(mil8, { sent_at: sent }, base8, new Date("2026-12-25T12:00:00Z"));
  assert.ok(view);
  assert.equal(view.base_total, 6784.2);
  assert.equal(view.total, 4070.52);
  assert.equal(view.active, true);
  assert.equal(view.ends_at, "2027-01-01T07:59:59.000Z");
  assert.equal(view.video?.src, "/proposal/video/security-film-break-in.mp4");
  const after = clientPromoOffer(mil8, { sent_at: sent }, base8, new Date("2027-01-02T12:00:00Z"));
  assert.equal(after?.active, false);
  assert.equal(after?.expired, true);
  assert.equal(after?.total, 6784.2);
  const unsent = clientPromoOffer(mil14, {}, 11872.35, new Date("2026-12-25T12:00:00Z"));
  assert.equal(unsent?.ends_at, null);
  assert.equal(unsent?.days_from_send, 3);
});
