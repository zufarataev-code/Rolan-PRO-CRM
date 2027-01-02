import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// The promo price of a КП (#953) is in the selected total only, its lines stay at the regular price. After the
// client's yes the project (balance, profit, the manager's percent) must count what the client approved, not the
// regular price. TEST DATA ONLY: 339.21 sq ft at $35, promo $19, and silicone $400 beside the film.
type Row = Record<string, any>;
const html = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const fnOf = (src: string, name: string) => {
  const a = src.indexOf(`\nfunction ${name}(`);
  assert.ok(a >= 0, name);
  return src.slice(a, src.indexOf("\n}\n", a) + 3);
};
const line = (name: string) => {
  const a = html.indexOf(`const ${name}`);
  assert.ok(a >= 0, name);
  return html.slice(a, html.indexOf("\n", a) + 1).replace("const ", "var ");
};
const DAY = 86_400_000;
const REGULAR = 11872.35;
const PROMO = 6444.99;

function world(offer: Row, { role = "owner", sentAt = new Date().toISOString() } = {}) {
  const order: Row = {
    id: "o", status: "proposal_sent", complexity: "standard", paid: 0, payments: [], timeline: [],
    measurements: { rooms: [{ id: "house", name: "House", windows: [{ id: "w1", catalogId: "s14", offeringId: "safety", area: 339.21 }] }] },
    extraServices: [{ id: "q1", quickProjectLine: true, measurementMode: "quick", serviceType: "silicone", qty: 400, unit: "linear_ft", unitPrice: 1, price: 400, pricingMode: "unit" }],
  };
  const prop: Row = { id: "m", orderId: "o", status: "Sent", sentAt, canonicalProposalId: "p1", offer, selections: { rooms: {}, windows: {}, products: {}, services: {} } };
  const film = { id: "s14", name: "Security film", model: "14 mil", category: "safety", tags: ["safety"], retailPerSqft: 35 };
  const ctx: Row = {
    db: { settings: { complexityCoefs: { standard: 1 } }, orders: [order], proposals: [prop] }, order,
    LEGACY_PROPOSAL_EXTRAS: [], getOrder: () => order, getPremiumProposalByOrder: () => prop, currentUser: () => ({ role }),
    getCatalogItem: (id: string) => (id === "s14" ? film : null), windowCatalog: () => film,
    catalogFilmName: (c: Row) => c.name, catalogFilmModel: (c: Row) => c.model, catalogLabel: (c: Row) => c.name,
    windowActualAreaSqft: (w: Row) => w.area, serviceOffering: () => null, primaryServiceInfo: () => ({ title: "Film" }),
    orderMeasureScope: () => "protective_film", orderSiteType: () => "RESIDENTIAL", projectLines: () => [],
    companyDepositFor: (total: number) => Math.min(total * 0.1, 1000), projectEstimateIsApproved: () => true,
    projectCardInProduction: (o: Row) => o.status === "proposal_accepted", save: () => {}, render: () => {},
  };
  vm.createContext(ctx);
  vm.runInContext([
    ...["PROJECT_SCOPE_WINDOW_FIELDS", "PROJECT_SCOPE_LINE_FIELDS", "PREMIUM_OFFER_VIDEOS"].map(line),
    ...["measureAllWindows", "windowRetailPrice", "projectMeasuredRetailPrice", "orderFilmRevenue", "orderExtraServicesRevenue", "projectQuickLineIsActive", "projectServiceGroups", "premiumNum", "premiumClamp", "premiumRoomIncluded", "premiumWindowIncluded", "premiumSelectedProductId", "premiumWindowPrice", "premiumServiceAmount", "premiumProposalCalc", "premiumDepositFor", "proposalDepositPercents", "premiumPickedDepositPercent", "premiumPercentDepositFor", "premiumPaymentDue", "premiumIsVariant", "premiumVariantCoef", "premiumVariantFilmRate", "premiumVariantLineOff", "premiumVariantServicesOff", "premiumOfferClean", "premiumOfferFilmName", "premiumOfferVideo", "premiumOfferCalc"].map((name) => fnOf(html, name)),
    ...["projectIncludedDirectionOrder", "projectScopeApprovalsGateMoney", "projectScopeApproved", "projectServiceScope", "projectServicesOnlyOrder", "projectServiceGroupAmount", "projectLatestScopeApproval", "projectFreezeApprovedAmount", "projectFreezeAcceptedAmounts", "projectFrozenApprovedAmount", "projectScopeApprovedQty", "projectScopeApprovedAmount", "projectScopeRemovedServices", "orderRevenue", "projectServiceIdentity", "projectSignedProposalAmounts", "projectLegacyRemovedAmount", "projectScopeReplacement", "projectFrozenOverride", "projectScopeStaleBySibling", "projectSignedFrozenAmount",
      "projectPromoDiscountOf", "projectPromoPricedItems", "projectPromoRuns", "projectPromoFilmAmounts", "projectCorrectPromoAmounts", "projectPromoNeedsCheck", "premiumSyncClientProposal", "premiumApplyServerProposalState"].map((name) => fnOf(stages, name)),
  ].join("\n"), ctx);
  const groups = () => vm.runInContext("projectServiceGroups(order)", ctx) as Row[];
  const accept = (signedItems: Row[] | null) => {
    order.status = "proposal_accepted";
    prop.status = "Accepted";
    order.serviceScopeApprovals = groups().map((g) => ({ serviceId: g.id, scope: ctx.projectServiceScope(order, g), source: "accepted_proposal" }));
    ctx.projectFreezeAcceptedAmounts(order, signedItems);
  };
  // The signature goes through the CRM's own status change (changeStatus freezes the amounts it is given).
  ctx.changeStatus = (_id: string, _status: string, _x: unknown, opts: Row) => accept(opts.signedProposalItems);
  const windowsKey = groups().find((g) => g.windows.length)!.id;
  const items = (): Row[] => [
    { item_kind: "film", line_price: REGULAR, client_selected: true, dynamic_fields: { project_line_key: windowsKey } },
    { item_kind: "service", line_price: 400, client_selected: true, dynamic_fields: { project_line_key: "line:q1" } },
    { item_kind: "service", line_price: 999, client_selected: false, is_optional: true, dynamic_fields: {} },
  ];
  const server = (total: number, extra: Row = {}) => ({ proposal_id: "p1", status: "approved", selected_total_amount: total, items: items(), ...extra });
  const revenue = () => Math.round(ctx.orderRevenue(order) * 100) / 100;
  return { ctx, order, prop, accept, server, revenue, windowsKey };
}
const signed = { status: "agreement_signed", agreement: { status: "signed", signed_at: "2026-12-26T10:00:00Z", signer_name: "Test Client" } };
const offer3days = { promoPerSqft: 19, days: 3 };

test("the client signs inside the promo: the project counts the promo price, the silicone keeps its own", () => {
  const { ctx, order, server, revenue, windowsKey } = world(offer3days);
  const answer = server(PROMO + 400, signed);
  assert.equal(ctx.premiumApplyServerProposalState("o", answer), true);
  assert.equal(revenue(), 6844.99);
  assert.equal(order.serviceApprovedAmounts[windowsKey].amount, PROMO);
  assert.equal(order.serviceApprovedAmounts["line:q1"].amount, 400);
  assert.equal(answer.items[0].line_price, REGULAR, "the server's answer itself is not changed");
  assert.equal(ctx.premiumApplyServerProposalState("o", server(PROMO + 400, signed)), false, "a second sync changes nothing");
});

test("no promo, or signed after it ended: the regular price", () => {
  for (const offer of [{}, offer3days]) {
    const { ctx, server, revenue } = world(offer, { sentAt: new Date(Date.now() - 5 * DAY).toISOString() });
    ctx.premiumApplyServerProposalState("o", server(REGULAR + 400, signed));
    assert.equal(revenue(), 12272.35);
  }
});

test("the manager marks «КП принято»: promo price while it runs, regular after its end", () => {
  const running = world(offer3days, { role: "manager" });
  running.accept(null);
  assert.equal(running.revenue(), 6844.99, "in the same save as the status, where the server takes a manager's amounts");
  const over = world(offer3days, { role: "manager", sentAt: new Date(Date.now() - 4 * DAY).toISOString() });
  over.accept(null);
  assert.equal(over.revenue(), 12272.35);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(new Date());
  const lastDay = world({ promoPerSqft: 19, until: today });
  lastDay.accept(null);
  assert.equal(lastDay.revenue(), 6844.99, "a date runs to the end of that day in Los Angeles");
  const past = world({ promoPerSqft: 19, until: "2026-01-01" });
  past.accept(null);
  assert.equal(past.revenue(), 12272.35);
});

test("a project accepted at the regular price is corrected by the owner's browser once, a later agreed sum stays", () => {
  const { ctx, order, server, revenue, accept, windowsKey } = world(offer3days);
  accept(server(REGULAR + 400).items);
  assert.equal(revenue(), 12272.35, "as the CRM counted it before");
  assert.equal(ctx.premiumApplyServerProposalState("o", server(PROMO + 400)), true);
  assert.equal(revenue(), 6844.99);
  ctx.premiumApplyServerProposalState("o", server(PROMO + 400));
  assert.equal(revenue(), 6844.99);
  order.serviceApprovedAmounts[windowsKey].amount = 7000;
  ctx.premiumApplyServerProposalState("o", server(PROMO + 400));
  assert.equal(revenue(), 7400);
  // The server keeps a manager's late amounts out, so a manager's browser does not try.
  const manager = world(offer3days, { role: "manager" });
  manager.accept(manager.server(REGULAR + 400).items);
  manager.ctx.premiumApplyServerProposalState("o", manager.server(PROMO + 400));
  assert.equal(manager.revenue(), 12272.35);
});

test("the corrected sum keeps the one it replaced, and an undone correction is not repeated", () => {
  const { ctx, order, server, revenue, accept, windowsKey } = world(offer3days);
  accept(server(REGULAR + 400).items);
  ctx.premiumApplyServerProposalState("o", server(PROMO + 400));
  const entry = order.serviceApprovedAmounts[windowsKey];
  assert.equal(entry.amount, PROMO);
  assert.equal(entry.correctedFrom, REGULAR);
  entry.amount = entry.correctedFrom;
  ctx.premiumApplyServerProposalState("o", server(PROMO + 400));
  assert.equal(revenue(), 12272.35);
});

test("a project with a paid deposit is read from the server again only while its promo is not checked", () => {
  const asked = (role: string, correct: boolean, offer: Row = offer3days) => {
    const { ctx, order, server, accept } = world(offer, { role });
    accept(server(REGULAR + 400).items);
    if (correct) ctx.premiumApplyServerProposalState("o", server(PROMO + 400));
    order.depositReceived = true;
    order.kpOnline = { depositStatus: "paid" };
    let calls = 0;
    Object.assign(ctx, { state: {}, orderUserCanSeeMoney: () => true, premiumSyncClientVariants: () => {}, fetch: () => { calls += 1; return new Promise(() => {}); } });
    ctx.premiumSyncClientProposal("o");
    return calls;
  };
  assert.equal(asked("owner", false), 1);
  assert.equal(asked("owner", true), 0);
  assert.equal(asked("manager", false), 0);
  assert.equal(asked("owner", false, {}), 0);
});

test("the server says the promo was over: the promo price frozen by the CRM's clock goes back to the regular one", () => {
  const { ctx, server, revenue, accept } = world(offer3days);
  accept(null);
  assert.equal(revenue(), 6844.99);
  ctx.premiumApplyServerProposalState("o", server(REGULAR + 400));
  assert.equal(revenue(), 12272.35);
});

test("the promo is split over the film lines to the cent and reaches a service only when the film is not enough", () => {
  const { ctx } = world({});
  const item = (kind: string, price: number, key = "", on = true) => ({ item_kind: kind, line_price: price, client_selected: on, dynamic_fields: { project_line_key: key } });
  const priced = (items: Row[], off: number) => ctx.projectPromoPricedItems(items, off).map((i: Row) => i.line_price).join(" ");
  assert.equal(priced([item("film", 100), item("film", 200), item("film", 50, "line:x"), item("service", 80)], 100), "66.67 133.33 50 80");
  assert.equal(priced([item("film", 100), item("film", 50, "line:x"), item("service", 80), item("film", 70, "", false)], 160), "0 0 70 70");
  assert.equal(priced([item("film", 0.01), item("film", 0.01), item("film", 0.01)], 0.02), "0 0 0.01");
});
