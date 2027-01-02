import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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

// Owner's rule «КП действует 5 дней» (coordinator note, 2026-12-24).
test('valid through: 5 days from the first send, a later promo end wins, no date before the rule', async () => {
  const { publicValidThrough } = await import("./promo-offer");
  const sent = new Date("2026-12-24T20:00:00Z");
  const valid = new Date(sent.getTime() + 5 * 86_400_000);
  const now = new Date("2026-12-24T21:00:00Z");
  // 14 mil: promo 3 days from sending, inside the 5 days → Dec 29.
  assert.equal(publicValidThrough({ sent_at: sent, valid_until: valid, promo_offer: { promo_per_sqft: 19, base_per_sqft: 35, discount: 5427.36, days: 3 } }, now), valid.toISOString());
  // 8 mil: promo «until Dec 31» runs past the 5 days → the КП stays valid until the promo ends.
  assert.equal(publicValidThrough({ sent_at: sent, valid_until: valid, promo_offer: { promo_per_sqft: 12, base_per_sqft: 20, discount: 2713.68, until: "2026-12-31" } }, now), "2027-01-01T07:59:59.000Z");
  // A КП sent before the rule has no date: the page shows no line.
  assert.equal(publicValidThrough({ sent_at: sent, valid_until: null }, now), null);
  // After approval expires_at holds the deposit due date and is shown as it is.
  assert.equal(publicValidThrough({ sent_at: sent, valid_until: valid, expires_at: "2026-12-30T00:00:00.000Z" }, now), "2026-12-30T00:00:00.000Z");
  // An ended promo does not stretch the date.
  assert.equal(publicValidThrough({ sent_at: sent, valid_until: valid, promo_offer: { promo_per_sqft: 12, base_per_sqft: 20, discount: 1, until: "2026-12-31" } }, new Date("2027-01-02T00:00:00Z")), valid.toISOString());
});

test('valid_until is written once, on the first send; the page hides «Valid through» without a date', () => {
  const service = readFileSync("src/features/proposals/service.ts", "utf8");
  assert.match(service, /const sentAt = proposal\.sent_at \?\? new Date\(\);/);
  assert.match(service, /valid_until: proposal\.sent_at \? proposal\.valid_until : proposalValidUntil\(sentAt\)/);
  assert.match(service, /sent_at: sentAt,\s*\/\/[^\n]*\n\s*\.\.\.\(proposal\.sent_at \? \{\} : \{ valid_until: snapshot\.valid_until \}\),/);
  assert.match(service, /valid_through: publicValidThrough\(proposal\),/);
  const view = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.doesNotMatch(view, /formatDate\(proposal\.expires_at/);
  for (const file of ["src/components/solar-proposal-story.tsx", "src/components/smart-proposal-story.tsx"]) {
    assert.match(readFileSync(file, "utf8"), /\{validThrough \? <> · \{ru \? "до" : "valid through"\} \{validThrough\}<\/> : null\}/);
  }
  const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(legacy, /const PREMIUM_PROPOSAL_VALID_DAYS = 5;/);
  assert.doesNotMatch(legacy, /expiresAt:[^\n]*14 \* 86400000/);
  const migration = readFileSync("prisma/migrations/20261224200000_proposal_promo_offer/migration.sql", "utf8");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS "valid_until" TIMESTAMPTZ\(6\)/);
});

// Owner, 2026-12-28 (Roger, test copy): «чтобы мы могли ему потом применить какую-то скидку, чтобы он скидку тоже увидел».
test("a percent discount follows the client's picks and shows as its own line", () => {
  const offer = normalizePromoOffer({ discount_percent: 5, discount_label: "Holiday discount" });
  assert.ok(offer);
  assert.equal(offer.discount_percent, 5);
  assert.equal(offer.discount_amount, null);
  assert.equal(offer.discount_label, "Holiday discount");
  const sent = { sent_at: "2026-12-28T20:00:00Z" };
  const now = new Date("2026-12-29T18:00:00Z");
  assert.equal(promoActive(offer, sent, now), true);
  // Recommended picks $9,685.24 → $9,200.98; NS 15 in the kitchen $6,000.19 → $5,700.18.
  assert.equal(promoSelectedTotal(9685.24, offer, true), 9200.98);
  assert.equal(promoSelectedTotal(6000.19, offer, true), 5700.18);
  const client = clientPromoOffer(offer, sent, 6000.19, now);
  assert.ok(client);
  assert.equal(client.discount_label, "Holiday discount 5%");
  assert.equal(client.client_discount, 300.01);
  assert.equal(client.promo_discount, 0);
  assert.equal(client.total, 5700.18);
  assert.equal(client.discount, 300.01);
});

test("a flat discount never takes the total below zero and stacks after the per-sq-ft promo", () => {
  const flat = normalizePromoOffer({ discount_amount: 250, discount_label: "Returning client" });
  assert.equal(promoSelectedTotal(1000, flat, true), 750);
  assert.equal(promoSelectedTotal(200, flat, true), 0);
  const both = normalizePromoOffer({ base_per_sqft: 20, promo_per_sqft: 15, area_sqft: 100, discount: 500, discount_percent: 10 });
  // $2,000 at base, $1,500 after the promo, then 10% → $1,350.
  assert.equal(promoSelectedTotal(2000, both, true), 1350);
  assert.equal(promoSelectedTotal(2000, both, false), 2000);
});

test("a broken or too large discount is no discount, and the label stays English", () => {
  assert.equal(normalizePromoOffer({ discount_percent: 80 }), null);
  assert.equal(normalizePromoOffer({ discount_percent: -5 }), null);
  assert.equal(normalizePromoOffer({ discount_amount: "abc" }), null);
  const ru = normalizePromoOffer({ discount_percent: 5, discount_label: "Скидка на праздник" });
  assert.equal(ru?.discount_label, null);
  const client = clientPromoOffer(ru, { sent_at: "2026-12-28T20:00:00Z" }, 1000, new Date("2026-12-28T21:00:00Z"));
  assert.equal(client?.discount_label, "Your discount 5%");
  // A label alone, with no discount, is dropped.
  assert.equal(normalizePromoOffer({ discount_label: "Holiday" }), null);
});

test("the client's page recounts the discount as he picks", async () => {
  const { clientTotalWithOffer } = await import("./promo-offer");
  const live = { active: true, promo_discount: 0, discount_percent: 5, discount_amount: null };
  assert.deepEqual(clientTotalWithOffer(9685.24, live), { total: 9200.98, promo: 0, discount: 484.26 });
  assert.deepEqual(clientTotalWithOffer(9685.24, { ...live, active: false }), { total: 9685.24, promo: 0, discount: 0 });
});
