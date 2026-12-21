import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-21: «я тебя просил, чтобы создать можно было второе коммерческое предложение с выбором
// другой пленки, другое наполнение. А там сейчас только стоит коэффициент скидки»; «сними эти ограничения».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => { const a = src.indexOf(`\nfunction ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

function world() {
  const catalog: Record<string, any> = {
    mitsu: { id: "mitsu", retailPerSqft: 55 },
    china: { id: "china", retailPerSqft: 40 },
  };
  const order = {
    id: "o", complexity: "standard", paid: 0,
    measurements: { rooms: [{ id: "office", name: "Office", windows: [{ id: "w1", catalogId: "mitsu", area: 100 }] }] },
  };
  const lines = [
    { kind: "windows", key: "film", price: 5500 },
    { kind: "quick", key: "electric", price: 300 },
    { kind: "quick", key: "wall-switch", price: 150 },
  ];
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } }, proposals: [] as any[] },
    getOrder: () => order, getCatalogItem: (id: string) => catalog[id] || null, windowCatalog: (w: any) => catalog[w.catalogId] || null,
    windowActualAreaSqft: (w: any) => w.area, orderExtraServicesRevenue: () => 450, LEGACY_PROPOSAL_EXTRAS: [],
    orderSiteType: () => "COMMERCIAL", companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
    projectLines: () => lines,
  };
  vm.createContext(ctx);
  vm.runInContext(["windowRetailPrice", "premiumNum", "premiumClamp", "premiumRoomIncluded", "premiumWindowIncluded", "premiumSelectedProductId", "premiumWindowPrice", "premiumServiceAmount", "premiumProposalCalc", "premiumDepositFor", "proposalDepositPercents", "premiumPickedDepositPercent", "premiumPercentDepositFor", "premiumPaymentDue", "premiumIsVariant", "premiumVariantCoef", "premiumVariantFilmRate", "premiumVariantLineOff", "premiumVariantServicesOff", "premiumVariantWarranty"].map((name) => fnOf(html, name)).join(""), ctx);
  return { ctx, order };
}

test("the second КП has its own film at its own price and leaves the wall switch out; the first КП is unchanged", () => {
  const { ctx } = world();
  const main = { id: "m", orderId: "o", selections: { rooms: {}, windows: {}, products: {}, services: {} } };
  const second = {
    id: "v", orderId: "o", variantOf: "m", priceCoef: 1, filmId: "china", filmPricePerSqft: 40,
    selections: { rooms: {}, windows: {}, products: { w1: "china" }, services: {}, lines: { "wall-switch": false } },
  };
  const first = ctx.premiumProposalCalc(main);
  const other = ctx.premiumProposalCalc(second);
  assert.equal(first.byWindow.w1.perSqft, 55, "the first КП keeps the Mitsubishi film");
  assert.equal(first.legacyServices, 450, "the first КП keeps every service");
  assert.equal(other.byWindow.w1.perSqft, 40, "$40 per sq ft for the Chinese film");
  assert.equal(other.legacyServices, 300, "the wall switch is left out of the second КП");
});

test("the own price, the left-out services and the warranty only apply to a second КП", () => {
  const { ctx } = world();
  const notOption = { filmId: "china", filmPricePerSqft: 40, warrantyYears: 2, selections: { lines: { "wall-switch": false } } };
  assert.equal(ctx.premiumVariantFilmRate(notOption), null);
  assert.equal(ctx.premiumVariantLineOff(notOption, "wall-switch"), false);
  assert.equal(ctx.premiumVariantWarranty(notOption), null);
  const option = { variantOf: "m", warrantyYears: 2, warrantyNote: "Covers the film and the installation." };
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.premiumVariantWarranty(option))), { years: 2, note: "Covers the film and the installation." });
  assert.equal(ctx.premiumVariantWarranty({ variantOf: "m", warrantyYears: 40 }), null, "a bad warranty keeps the usual text");
});

test("the editor offers film, services and warranty as free choices, with no new required field", () => {
  for (const field of ["data-kp-variant-film", "data-kp-variant-film-price", "data-kp-variant-service", "data-kp-variant-warranty"]) {
    assert.ok(stages.includes(field), field);
  }
  assert.ok(stages.includes("Как в основном КП"), "the film may stay as in the first КП");
  const editor = fnOf(stages, "proposalWizardVariantsHtml");
  assert.ok(!/\srequired[\s>]/.test(editor), "no new required field in the editor");
});

test("when the client picks the second КП, its film goes on the windows and its left-out services are $0", () => {
  const apply = fnOf(html, "premiumApplyChosenVariant");
  assert.match(apply, /kpVariantLinesOff/);
  assert.match(apply, /catalogId/);
  const freeze = fnOf(stages, "projectFreezeAcceptedAmounts");
  assert.match(freeze, /off \? 0/);
});
