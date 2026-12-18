import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-18 (call): «клиент говорит, дайте мне два предложения. На весь дом и без фасадной части…
// если фасадная часть, у нас метраж уменьшается, и там действует повышенный коэффициент… кнопка сформировать
// еще… он просто удаляет какую-то комнату и получает метраж».
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => { const a = src.indexOf(`\nfunction ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };

function calcWorld() {
  const catalog: Record<string, any> = { cer: { id: "cer", retailPerSqft: 10 } };
  const order = {
    id: "o", complexity: "standard", paid: 0,
    measurements: { rooms: [
      { id: "living", name: "Living room", windows: [{ id: "w1", catalogId: "cer", pricePerSqft: 10, area: 100 }] },
      { id: "facade", name: "Facade", windows: [{ id: "w2", catalogId: "cer", pricePerSqft: 10, area: 50 }] },
    ] },
  };
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } }, proposals: [] as any[] },
    getOrder: () => order, getCatalogItem: (id: string) => catalog[id] || null, windowCatalog: (w: any) => catalog[w.catalogId] || null,
    windowActualAreaSqft: (w: any) => w.area, orderExtraServicesRevenue: () => 0, LEGACY_PROPOSAL_EXTRAS: [],
    orderSiteType: () => "COMMERCIAL", companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
  };
  vm.createContext(ctx);
  vm.runInContext(["windowRetailPrice", "premiumNum", "premiumClamp", "premiumRoomIncluded", "premiumWindowIncluded", "premiumSelectedProductId", "premiumWindowPrice", "premiumServiceAmount", "premiumProposalCalc", "premiumDepositFor", "proposalDepositPercents", "premiumPickedDepositPercent", "premiumPercentDepositFor", "premiumPaymentDue", "premiumIsVariant", "premiumVariantCoef", "premiumProposalsForOrder", "premiumProposalLocked", "premiumProposalVariants", "premiumVariantLabel", "premiumApplyChosenVariant"].map((name) => fnOf(html, name)).join(""), ctx);
  return { ctx, order };
}

test("an option without the facade: less footage, a higher rate; the main КП is unchanged", () => {
  const { ctx } = calcWorld();
  const main = { id: "m", orderId: "o", selections: { rooms: {}, windows: {}, products: {}, services: {} } };
  const option = { id: "v", orderId: "o", variantOf: "m", priceCoef: 1.2, selections: { rooms: { facade: false }, windows: {}, products: {}, services: {} } };
  const whole = ctx.premiumProposalCalc(main);
  const noFacade = ctx.premiumProposalCalc(option);
  assert.equal(whole.total, 1500);
  assert.equal(whole.variantCoef, 1);
  assert.equal(noFacade.byWindow.w1.perSqft, 12, "the option's rate is ×1.2");
  assert.equal(noFacade.total, 1200, "100 sq ft × $12, the facade is out");
  assert.equal(noFacade.includedRooms, 1);
});

test("the coefficient stays between 0.5 and 2 and only applies to an option", () => {
  const { ctx } = calcWorld();
  assert.equal(ctx.premiumVariantCoef({ priceCoef: 5 }), 2);
  assert.equal(ctx.premiumVariantCoef({ priceCoef: 0.1 }), 0.5);
  assert.equal(ctx.premiumVariantCoef({ priceCoef: "x" }), 1);
  const notOption = { id: "m", orderId: "o", priceCoef: 1.5, selections: { rooms: {}, windows: {}, products: {}, services: {} } };
  assert.equal(ctx.premiumProposalCalc(notOption).total, 1500, "the main КП never takes a coefficient");
});

test("the project's КП stays the main one until the client picks an option; then the option is the project's КП", () => {
  const { ctx } = calcWorld();
  const main = { id: "m", orderId: "o", status: "Sent", version: 1 };
  const option: any = { id: "v", orderId: "o", status: "Sent", version: 1, variantOf: "m" };
  ctx.db.proposals.push(main, option);
  assert.deepEqual(ctx.premiumProposalsForOrder("o").map((p: any) => p.id), ["m"]);
  option.variantChosen = true;
  assert.deepEqual(ctx.premiumProposalsForOrder("o").map((p: any) => p.id), ["v", "m"], "the chosen КП comes first; the other stays open");
  main.status = "Superseded";
  assert.deepEqual(ctx.premiumProposalsForOrder("o").map((p: any) => p.id), ["v"]);
});

test("the client approving one КП leaves the other КП open until the manager closes it (owner, 2026-12-18)", () => {
  const { ctx, order } = calcWorld();
  const main = { id: "m", orderId: "o", status: "Sent", version: 1, selections: { rooms: {}, windows: {}, products: {}, services: {} } };
  const option: any = { id: "v", orderId: "o", status: "Sent", version: 1, variantOf: "m", variantLabel: "Without the facade", selections: { rooms: { facade: false }, windows: {}, products: {}, services: {} } };
  ctx.db.proposals.push(main, option);
  assert.equal(ctx.premiumApplyChosenVariant("o", option), true);
  assert.equal(option.variantChosen, true);
  assert.equal(main.status, "Sent", "the main КП is not closed by the client's pick");
  assert.match((order as any).timeline.at(-1).note, /Without the facade/);
});

test("the КП window has «Закрыть КП»; the main КП closes only once another КП is chosen", () => {
  const wizard = fnOf(stages, "proposalWizardVariantsHtml");
  assert.match(wizard, /Закрыть КП/);
  assert.match(wizard, /premiumIsVariant\(p\) \|\| closed/);
  const close = stages.slice(stages.indexOf("\nasync function proposalVariantClose("), stages.indexOf("\nfunction closeProposalWizard("));
  assert.ok(close.length > 100);
  assert.match(close, /\/close`, \{ method: 'POST'/);
  assert.match(close, /prop\.status = 'Superseded'/);
  assert.ok(close.indexOf("response.ok") < close.indexOf("prop.status = 'Superseded'"), "closed locally only after the server closed it");
});

test("the КП window has «+ Ещё КП по проекту»: rooms to keep, a coefficient, the live footage and price", () => {
  const wizard = fnOf(stages, "proposalWizardVariantsHtml");
  assert.match(wizard, /\+ Ещё КП по проекту/);
  assert.match(wizard, /Метраж варианта/);
  assert.match(wizard, /Цена варианта/);
  assert.match(wizard, /proposalVariantDraftRoom/);
  assert.match(stages, /\$\{proposalWizardVariantsHtml\(o, prop\)\}/, "shown on the send step");
  const create = html.slice(html.indexOf("async function createPremiumProposalVariant("), html.indexOf("\nfunction premiumApplyChosenVariant("));
  assert.match(create, /premiumPublishCanonicalProposal/, "an option gets its own client link");
  assert.match(create, /discount: 0/, "the whole-house discount does not carry over to a smaller option");
  const snapshot = fnOf(html, "premiumCanonicalSnapshot");
  assert.match(snapshot, /variant_of_token/);
  assert.match(snapshot, /variant_label/);
});

test("the CRM follows the client's pick and keeps syncing the other open КП", () => {
  const sync = fnOf(stages, "premiumSyncClientVariants");
  assert.match(sync, /premiumApplyChosenVariant/);
  assert.match(sync, /premiumApplyServerProposalState/);
  assert.match(sync, /'Superseded'/);
  assert.doesNotMatch(sync, /group\.some\(p => p\.variantChosen\)\) return/, "the other КП keep syncing after a pick");
});
