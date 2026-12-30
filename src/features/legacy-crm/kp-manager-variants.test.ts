import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-30: a smart-film measurement is done and the client wants a price
// for black smart film and for white smart film. The manager must make two КП in
// one project, change the film and the price, and add a discount.
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  const a = src.indexOf(`\nfunction ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};

test("the КП window lets the manager change film, price and discount, and add another КП", () => {
  const wizard = fnOf(stages, "proposalWizardHtml");
  assert.match(wizard, /proposalKpFilmCell/);
  assert.match(wizard, /proposalKpDiscountHtml/);
  assert.match(wizard, /proposalWizardVariantsHtml/);
  assert.match(fnOf(stages, "proposalKpDiscountHtml"), /Скидка этого КП/);
  assert.match(fnOf(stages, "proposalKpEditLock"), /Клиент уже подписал/);
  assert.match(fnOf(stages, "proposalKpEditLock"), /Клиент уже оплатил/);
  assert.match(fnOf(stages, "proposalWizardVariantsHtml"), /\+ Ещё КП по проекту/);
  assert.match(stages, /proposalWizardSetFilm/);
  assert.match(html, /function premiumProposalOwnRate/);
});

test("a percent discount and a dollar discount both lower this КП only", () => {
  const order = {
    id: "o", complexity: "standard", paid: 0,
    measurements: { rooms: [{ id: "living", name: "Living", windows: [{ id: "w1", catalogId: "black", pricePerSqft: 40, area: 100 }] }] },
  };
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } }, proposals: [] },
    getOrder: () => order,
    getCatalogItem: () => ({ id: "black", retailPerSqft: 40 }),
    windowCatalog: () => ({ id: "black", retailPerSqft: 40 }),
    windowActualAreaSqft: (w: any) => w.area,
    orderExtraServicesRevenue: () => 0,
    LEGACY_PROPOSAL_EXTRAS: [],
    orderSiteType: () => "RESIDENTIAL",
    companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
  };
  vm.createContext(ctx);
  vm.runInContext(["windowRetailPrice", "premiumNum", "premiumClamp", "premiumRoomIncluded", "premiumWindowIncluded", "premiumSelectedProductId", "premiumWindowPrice", "premiumServiceAmount", "premiumProposalCalc", "premiumDepositFor", "proposalDepositPercents", "premiumPickedDepositPercent", "premiumPercentDepositFor", "premiumPaymentDue", "premiumIsVariant", "premiumVariantCoef", "premiumProposalOwnRate"].map((name) => fnOf(html, name)).join(""), ctx);
  const plain = ctx.premiumProposalCalc({ id: "m", orderId: "o", selections: { rooms: {}, windows: {}, products: {}, services: {} } });
  const percent = ctx.premiumProposalCalc({ id: "m", orderId: "o", discountPercent: 10, selections: { rooms: {}, windows: {}, products: {}, services: {} } });
  const dollars = ctx.premiumProposalCalc({ id: "v", orderId: "o", variantOf: "m", discount: 250, filmId: "black", filmPricePerSqft: 55, selections: { rooms: {}, windows: {}, products: { w1: "black" }, services: {} } });
  assert.equal(plain.total, 4000);
  assert.equal(percent.discount, 400);
  assert.equal(percent.total, 3600);
  assert.equal(dollars.byWindow.w1.perSqft, 55, "the second КП keeps its own price");
  assert.equal(dollars.discount, 250);
  assert.equal(dollars.total, 5250);
  assert.equal(plain.total, 4000, "the first КП is unchanged");
});
