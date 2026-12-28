import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { normalizePromoOffer } from "../proposals/promo-offer";

// Owner, 2026-12-24: «на 8 мил и на 14 мил… базовая цена 35… если она сейчас закажет… по 19… 3 дня…
// 8… с силиконом 20, если заезжать до НГ… за 12… и видео отправь как вор проникает». TEST DATA ONLY: one
// measurement of 339.21 sq ft, two КП of the project with their own film, base and promo price.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  let a = src.indexOf(`\nfunction ${name}(`);
  if (a < 0) a = src.indexOf(`\nasync function ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};

function world(scope = "protective_film") {
  const catalog: Record<string, any> = {
    s14: { id: "s14", name: "Security film", model: "14 mil", category: "safety", tags: ["safety"], retailPerSqft: 35 },
    s8: { id: "s8", name: "Security film", model: "8 mil", category: "safety", tags: ["safety"], retailPerSqft: 20 },
    sol: { id: "sol", name: "Solar 3M Prestige", model: "70", category: "solar", retailPerSqft: 18 },
  };
  const order = {
    id: "o", complexity: "standard", paid: 0, measureScope: scope,
    measurements: { rooms: [{ id: "house", name: "House", windows: [{ id: "w1", catalogId: scope === "protective_film" ? "s14" : "sol", area: 339.21 }] }] },
  };
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } }, proposals: [] as any[] },
    getOrder: () => order, getCatalogItem: (id: string) => catalog[id] || null, windowCatalog: (w: any) => catalog[w.catalogId] || null,
    windowActualAreaSqft: (w: any) => w.area, orderExtraServicesRevenue: () => 0, LEGACY_PROPOSAL_EXTRAS: [],
    orderSiteType: () => "RESIDENTIAL", companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
    projectLines: () => [], measureAllWindows: (o: any) => o.measurements.rooms.flatMap((r: any) => r.windows.map((win: any) => ({ win, room: r }))),
    catalogFilmName: (c: any) => c.name, catalogFilmModel: (c: any) => c.model, catalogLabel: (c: any) => `${c.category} · ${c.name} ${c.model}`,
    orderMeasureScope: (o: any) => o.measureScope,
  };
  vm.createContext(ctx);
  const constAt = html.indexOf("const PREMIUM_OFFER_VIDEOS");
  vm.runInContext(
    html.slice(constAt, html.indexOf("\n", constAt) + 1).replace("const ", "var ") +
      ["windowRetailPrice", "premiumNum", "premiumClamp", "premiumRoomIncluded", "premiumWindowIncluded", "premiumSelectedProductId", "premiumWindowPrice", "premiumServiceAmount", "premiumProposalCalc", "premiumDepositFor", "proposalDepositPercents", "premiumPickedDepositPercent", "premiumPercentDepositFor", "premiumPaymentDue", "premiumIsVariant", "premiumVariantCoef", "premiumVariantFilmRate", "premiumVariantLineOff", "premiumVariantServicesOff", "premiumOfferClean", "premiumOfferFilmName", "premiumOfferVideo", "premiumOfferCalc"].map((name) => fnOf(html, name)).join(""),
    ctx,
  );
  return { ctx, order };
}

const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

test("14 mil: $35 regular, $19 for 3 days from sending — $5,427.36 off the 339.21 sq ft", () => {
  const { ctx } = world();
  const main = { id: "m", orderId: "o", selections: { rooms: {}, windows: {}, products: {}, services: {} }, offer: { film: "Security film 14 mil", promoPerSqft: 19, days: 3 } };
  const offer = plain(ctx.premiumOfferCalc(main));
  assert.equal(offer.base_per_sqft, 35);
  assert.equal(offer.promo_per_sqft, 19);
  assert.equal(offer.area_sqft, 339.21);
  assert.equal(offer.discount, 5427.36);
  assert.equal(offer.days, 3);
  assert.equal(offer.until, null);
  assert.equal(offer.video, "security-break-in", "security film gets the break-in video by itself");
  // The server takes the same numbers as they are.
  const server = normalizePromoOffer(offer);
  assert.equal(server?.discount, 5427.36);
  assert.equal(server?.video, "security-break-in");
});

test("8 mil with silicone: its own film at $20, $12 until Dec 31 — $2,713.68 off", () => {
  const { ctx } = world();
  const option = {
    id: "v", orderId: "o", variantOf: "m", priceCoef: 1, filmId: "s8", filmPricePerSqft: 20,
    selections: { rooms: {}, windows: {}, products: { w1: "s8" }, services: {} },
    offer: { promoPerSqft: 12, until: "2026-12-31", days: 3, includes: "Structural silicone on every glass" },
  };
  const offer = plain(ctx.premiumOfferCalc(option));
  assert.equal(offer.film, "Security film 8 mil", "the film name comes from the catalog when the manager types none");
  assert.equal(offer.base_per_sqft, 20);
  assert.equal(offer.discount, 2713.68);
  assert.equal(offer.until, "2026-12-31");
  assert.equal(offer.days, null, "a date wins over days");
  assert.equal(offer.includes, "Structural silicone on every glass");
});

test("a promo at or above the regular price is no promo; solar film gets no video unless picked", () => {
  const { ctx } = world("solar_film");
  const main = { id: "m", orderId: "o", selections: { rooms: {}, windows: {}, products: {}, services: {} }, offer: { promoPerSqft: 25 } };
  const offer = plain(ctx.premiumOfferCalc(main));
  assert.equal(offer.base_per_sqft, 18);
  assert.equal(offer.promo_per_sqft, null);
  assert.equal(offer.discount, 0);
  assert.equal(offer.video, null);
  assert.equal(ctx.premiumOfferCalc({ ...main, offer: null }), null, "nothing to show, nothing sent");
  assert.equal(plain(ctx.premiumOfferCalc({ ...main, offer: { video: "security-break-in" } })).video, "security-break-in");
  assert.equal(ctx.premiumOfferVideo({ orderId: "o", offer: { video: "none" } }, ctx.getOrder()), null);
});

test("the snapshot carries the promo and a new option keeps its draft promo", () => {
  assert.match(fnOf(html, "premiumCanonicalSnapshot"), /premiumOfferCalc\(prop, calc\)/);
  assert.match(fnOf(html, "createPremiumProposalVariant"), /offer: premiumOfferClean\(opts\.offer\)/);
  assert.match(fnOf(stages, "proposalVariantCreate"), /offer: draft\.offer/);
});

test("the manager sets the promo in the КП window without code, for the main КП and each option", () => {
  const rows = fnOf(stages, "proposalWizardVariantsHtml");
  assert.ok(!/group\.length > 1 \? rows/.test(rows), "the main КП has its row even alone, so it can get a promo");
  assert.match(rows, /proposalOfferEditStart/);
  const fields = fnOf(stages, "proposalOfferFieldsHtml");
  for (const field of ["data-kp-offer-film", "data-kp-offer-promo", "data-kp-offer-days", "data-kp-offer-until", "data-kp-offer-includes", "data-kp-offer-video"]) {
    assert.ok(fields.includes(field), field);
  }
  assert.ok(!/\srequired[\s>]/.test(fields), "every promo field may stay empty");
  assert.match(fnOf(stages, "proposalOfferSave"), /\/api\/v1\/legacy-crm\/proposals\/offer/);
});

test("days and a date are one deadline: picking one clears the other", () => {
  const ctx: any = { PREMIUM_OFFER_VIDEOS: { "security-break-in": "x" }, Date };
  vm.createContext(ctx);
  vm.runInContext(fnOf(stages, "proposalOfferApply"), ctx);
  let offer = ctx.proposalOfferApply({}, "days", "3");
  assert.equal(offer.days, 3);
  offer = ctx.proposalOfferApply(offer, "until", "2026-12-31");
  assert.equal(offer.until, "2026-12-31");
  assert.equal(offer.days, null);
  offer = ctx.proposalOfferApply(offer, "mode", "days");
  assert.equal(offer.until, null);
  assert.equal(offer.days, 3);
  assert.equal(ctx.proposalOfferApply({}, "video", "javascript:alert(1)").video, "");
});

// Coordinator review, 2026-12-24: the printed proposal (PDF) of a security-film КП.
test('PDF: the security-film cover names security film, not sun control film', () => {
  const deck = readFileSync('src/components/solar-proposal-story.tsx', 'utf8');
  assert.match(deck, /safety: \{ en: "Security film", ru: "Защитная плёнка" \}/);
  assert.match(deck, /<div className="spd-eyebrow">\{deckEyebrow\(story\.direction, ru\)\}<\/div>/);
  assert.doesNotMatch(deck, /spd-eyebrow">\{ru \? "Солнцезащитная/);
});

test('PDF: struck regular total, promo rate and deadline under the total', async () => {
  const { offerPrintNote } = await import('../../components/proposal-offer-block');
  const offer = { film: 'Security film 14 mil', area_sqft: 339.21, base_per_sqft: 35, promo_per_sqft: 19, base_total: 11872.35, total: 6444.99, discount: 5427.36, active: true, expired: false, ends_at: null, days_from_send: 3, includes: null, video: null };
  assert.deepEqual(offerPrintNote(offer as any, 11872.35), {
    was: '$11,872.35',
    note: 'Promo price $19/sq ft instead of $35/sq ft for 3 days from today. You save $5,427.36.',
  });
  assert.equal(offerPrintNote({ ...offer, active: false } as any, 11872.35), null);
  for (const file of ['src/components/solar-proposal-story.tsx', 'src/components/smart-proposal-story.tsx']) {
    const deck = readFileSync(file, 'utf8');
    assert.match(deck, /printPromo \? <s className="spd-was">\{printPromo\.was\}<\/s> : null\}<strong>\{total\}<\/strong>/);
    assert.match(deck, /printPromo \? <p className="spd-promo">\{printPromo\.note\}<\/p> : null/);
  }
  const view = readFileSync('src/components/client-proposal-view.tsx', 'utf8');
  assert.match(view, /printPromo: offerPrintNote\(clientOffer, localSelectedTotal\)/);
});

test('the client sees the total sq ft while the sizes are hidden (falls back to the promo area)', () => {
  const view = readFileSync('src/components/client-proposal-view.tsx', 'utf8');
  assert.match(view, /area: measuredSummary\.area \|\| Math\.max\(0, Number\(clientOffer\?\.area_sqft\) \|\| 0\)/);
  const block = readFileSync('src/components/proposal-offer-block.tsx', 'utf8');
  assert.match(block, /filmLine\(option\.film, option\.area_sqft\)/);
});
