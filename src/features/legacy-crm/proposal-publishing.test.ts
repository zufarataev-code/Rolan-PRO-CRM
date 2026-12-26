import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const legacyCrm = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const legacyProposalPublisher = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
const projectLaunch = readFileSync("src/features/projects/launch.ts", "utf8");
const proposalCodeMigration = readFileSync(
  "prisma/migrations/20260831170000_sequential_proposal_codes/migration.sql",
  "utf8",
);

test("legacy proposal publishing uses the canonical public route", () => {
  const urlFunction = legacyCrm.match(/function premiumProposalUrl[\s\S]*?\n}/)?.[0] || "";
  assert.match(urlFunction, /\/proposal\//);
  assert.doesNotMatch(urlFunction, /#\/proposal\//);
});

test("legacy proposal email is sent by the authenticated Gmail API route", () => {
  const managerModal = legacyCrm.match(/function openPremiumProposalManagerModal[\s\S]*?\n}/)?.[0] || "";
  assert.match(managerModal, /premiumSendCanonicalProposal/);
  assert.doesNotMatch(managerModal, /emailLink\(client\.email/);
  assert.match(legacyCrm, /\/api\/v1\/proposals\/\$\{encodeURIComponent\(published\.proposal_id\)\}\/send/);
});

test("owner and manager have a proposal registry with real client views and order navigation", () => {
  assert.match(legacyCrm, /\['proposals', 'КП', '📄'\]/);
  assert.match(legacyCrm, /case 'proposals': return renderProposalsRegistry\(\)/);
  assert.match(legacyCrm, /fetch\('\/api\/v1\/proposals'/);
  assert.match(legacyCrm, /server\?\.client_viewed_at/);
  assert.match(legacyCrm, /В заказ →/);
  assert.match(legacyCrm, /openOrder\('\$\{record\.order\.id\}'\)/);
});

test("proposal numbers are immutable sequential PRC codes", () => {
  assert.match(proposalCodeMigration, /CREATE SEQUENCE IF NOT EXISTS "proposal_code_sequence"/);
  assert.match(proposalCodeMigration, /'PRC-' \|\| numbered\.proposal_number/);
  assert.match(proposalCodeMigration, /SET DEFAULT \('PRC-' \|\| nextval\('proposal_code_sequence'\)/);
  assert.match(legacyCrm, /record\.server\?\.proposal_code \|\| record\.local\?\.proposalCode/);
});

test("selected site type follows the order into the canonical project", () => {
  assert.match(legacyCrm, /site_type: orderSiteType\(order\) \|\| null/);
  assert.match(legacyProposalPublisher, /cleanSiteType\(input\.site_type\)/);
  assert.match(legacyProposalPublisher, /site_type: siteType/);
  assert.match(projectLaunch, /projectSiteTypeFromItems/);
  assert.match(projectLaunch, /site_type: siteType/);
});

test("canonical client proposal carries the exact legacy payment amount", () => {
  assert.match(legacyCrm, /payment_due: calc\.paymentDue/);
  assert.match(legacyCrm, /payment_mode: prop\.selections\.paymentMode/);
  assert.match(legacyProposalPublisher, /paymentDue/);
  assert.match(legacyProposalPublisher, /tx\.deposit\.upsert/);
});

// UI stage 1 (b2/b3, 2026-12-06): the KP lines built from the project. Add-ons stay separate
// lines (a package component reads «Included»), and each film line carries the chosen films'
// real catalog specs in dynamic_fields.film_specs — 0% kept, missing fields never invented.
const fnOf = (src: string, name: string) => { const a = src.indexOf(`function ${name}(`); assert.ok(a >= 0, name); return src.slice(a, src.indexOf("\n}\n", a) + 3); };
function buildItems() {
  const catalog: Record<string, any> = {
    blk: { id: "blk", brand: "MAGNITRONIC", model: "BLKOUT", vlt: 0, tser: 90, uvBlock: 99, irBlock: null, warranty: "" },
    mp35: { id: "mp35", brand: "MAGNITRONIC", model: "MP35", vlt: 35.5, tser: 60, uvBlock: 99, irBlock: 70, warranty: "10 years" },
    smart: { id: "smart", brand: "Rolan PRO", model: "Smart Prime Imperial 85", category: "smart" },
  };
  const w1 = { id: "w1", catalogId: "blk" }, w2 = { id: "w2", catalogId: "mp35" }, w3 = { id: "w3", filmType: "Hand-typed film" };
  const quickSmart = { id: "qs", quickProjectLine: true, catalogId: "smart" };
  const quickSolar = { id: "qm", quickProjectLine: true, catalogId: "mp35" };
  const lines = [
    { key: "direction:solar_film", kind: "windows", direction: "solar_film", windows: [w1, w2, w3], sources: [] },
    { key: "line:elec", kind: "quantity", name: "Electrical work", offeringId: "elec", qty: 2, unitShort: "pcs", price: 300, sources: [{ id: "elec" }] },
    { key: "line:psu", kind: "included", name: "Power supply", offeringId: "psu", includedBy: "smartpkg", qty: 1, price: 0, sources: [{ id: "psu" }] },
    { key: "line:sil", kind: "quantity", name: "Silicone", offeringId: "sil", qty: 20, unitShort: "lin ft", price: 160, sources: [{ id: "sil" }] },
    { key: "line:qs", kind: "quick", name: "Smart film", qty: 100, unitShort: "sq ft", price: 900, sources: [quickSmart], materials: ["Smart Prime Imperial 85"] },
    { key: "line:qm", kind: "quick", name: "Solar film", qty: 50, unitShort: "sq ft", price: 500, sources: [quickSolar], materials: ["MP35"] },
  ];
  const order = { id: "o", measurements: { rooms: [{ id: "r1", name: "Living room", windows: [w1, w2, w3] }] } };
  const ctx: any = {
    projectLines: () => lines, projectEstimateQuickLinesForBasis: () => [quickSmart, quickSolar],
    premiumWindowIncluded: () => true, premiumWindowPrice: () => ({ area: 10, price: 100 }), premiumNum: (v: unknown) => Number(v) || 0,
    premiumSelectedCatalog: () => null, windowCatalog: (win: any) => catalog[win.catalogId] || null, getCatalogItem: (id: string) => catalog[id] || null,
    premiumCatalogTitleEn: (c: any) => `${c.brand} ${c.model}`, canonicalServiceCodeForOrderService: () => "SOLAR_FILM",
    projectProposalDirectionTitle: () => "Solar Window Film", premiumWindowDrawingData: () => ({}),
    projectLineMaterialNames: (line: any) => line.materials || [], projectQuickDateValue: () => "",
    serviceOffering: (id: string) => ({ smartpkg: { name: "Smart package" } } as Record<string, any>)[id] || null, projectProposalLineTitle: (line: any) => line.name,
  };
  vm.createContext(ctx);
  vm.runInContext(["projectProposalItemsFromEstimate", "projectAreaSqftTotal", "premiumSpecNumber", "premiumFilmSpecsEntry", "premiumFilmSpecsList"].map((name) => fnOf(legacyCrm, name)).join(""), ctx);
  return JSON.parse(JSON.stringify(ctx.projectProposalItemsFromEstimate(order, {}, { byWindow: {} })));
}

test("KP lines: add-ons stay separate (package ones included), films carry their real catalog specs", () => {
  const items = buildItems();
  const byKey = (key: string) => items.filter((item: any) => item.dynamic_fields.project_line_key === key);
  for (const key of ["line:elec", "line:psu", "line:sil"]) assert.equal(byKey(key).length, 1, `${key} is one separate line`);
  assert.equal(byKey("line:elec")[0].line_price, 300);
  assert.equal(byKey("line:psu")[0].line_price, 0);
  assert.equal(byKey("line:psu")[0].dynamic_fields.included_by, "smartpkg");
  assert.match(byKey("line:psu")[0].description_en, /Included with Smart package/);
  assert.equal(byKey("line:elec")[0].dynamic_fields.included_by, null);
  // Window film: one entry per chosen model; 0% stays; no IR/warranty where the card has none; nothing for a hand-typed film.
  assert.deepEqual(byKey("direction:solar_film")[0].dynamic_fields.film_specs, [
    { model: "MAGNITRONIC BLKOUT", vlt: 0, tser: 90, uvBlock: 99 },
    { model: "MAGNITRONIC MP35", vlt: 35.5, tser: 60, uvBlock: 99, irBlock: 70, warranty: "10 years" },
  ]);
  // Quick rows: a catalog film with specs carries them; a film card without specs adds nothing.
  assert.deepEqual(byKey("line:qm")[0].dynamic_fields.film_specs, [{ model: "MAGNITRONIC MP35", vlt: 35.5, tser: 60, uvBlock: 99, irBlock: 70, warranty: "10 years" }]);
  assert.equal("film_specs" in byKey("line:qs")[0].dynamic_fields, false);
  for (const item of items) assert.equal("film_specs" in item.dynamic_fields && !item.dynamic_fields.film_specs.length, false, "no empty spec lists");
});

test("the internal KP spec line shows IR and a real 0, and invents nothing for a smart film", () => {
  const ctx: any = vm.createContext({ catLabel: (key: string) => key || "Custom" });
  vm.runInContext(["premiumSpecLine", "premiumSpecNumber", "premiumProductSpec"].map((name) => fnOf(legacyCrm, name)).join(""), ctx);
  const line = (catalog: any) => ctx.premiumSpecLine(ctx.premiumProductSpec(catalog));
  assert.equal(line({ vlt: 0, tser: 90, uvBlock: 99, irBlock: null }), "VLT 0% · TSER 90% · UV 99%");
  assert.equal(line({ vlt: 35.5, tser: 60, uvBlock: 99, irBlock: 70, warranty: "10 years" }), "VLT 35.5% · TSER 60% · UV 99% · IR 70% · Warranty 10 years");
  assert.equal(line({ category: "smart" }), "", "no «Clear / Private» for a smart film without specs");
  assert.doesNotMatch(legacyCrm, /Clear \/ Private/);
  assert.equal(line(null), "");
});

test("the client page and its print show the snapshot specs and «Included»; relational films keep their specs", async () => {
  (globalThis as any).React = React;
  const { ClientProposalView } = await import("../../components/client-proposal-view");
  const built = buildItems().map((item: any, index: number) => ({ ...item, proposal_item_id: `i${index}`, client_selected: true }));
  const plainZero = { proposal_item_id: "z", client_selected: true, title_en: "Site visit", line_price: 0, quantity: 1, unit_label: "service", dynamic_fields: {} };
  const relational = { proposal_item_id: "r", client_selected: true, title_en: "Ceramic", line_price: 100, quantity: 10, unit_label: "sq ft", film: { film_id: "f1", brand_name: "Madico", model_name: "CS", category_name: "Ceramic", vlt_percent: 40, tser_percent: null, uv_rejection_percent: 99, ir_rejection_percent: null }, dynamic_fields: { film_specs: [{ model: "ignored", vlt: 1 }] } };
  const markup = renderToStaticMarkup(React.createElement(ClientProposalView as any, { initialProposal: { status: "sent", client: { name: "Kenya" }, items: [...built, plainZero, relational] } }));
  assert.match(markup, /MAGNITRONIC BLKOUT: Visible light 0%, Heat rejected 90%, UV blocked 99%/);
  assert.match(markup, /MAGNITRONIC MP35: Visible light 35\.5%, Heat rejected 60%, UV blocked 99%, Infrared blocked 70%, Warranty: 10 years/);
  assert.match(markup, /<span class="chip chip-spec">Warranty: 10 years<\/span>/, "one-model quick line: separate chips");
  assert.match(markup, /data-item-specs/);
  assert.match(markup, />Included</, "the package add-on reads Included");
  assert.match(markup, /\$0\.00/, "a plain $0 line stays a price");
  assert.match(markup, /Visible light 40%/, "relational film specs are kept");
  assert.doesNotMatch(markup, /ignored: Visible light 1%/, "the relational film wins over a snapshot");
  assert.doesNotMatch(markup, /Smart Prime Imperial 85:/, "nothing invented for a film without specs");
});

// UI stage 1, Codex review r1 (b3): a blank or non-numeric spec is no value (never «0%»), and a
// line with several films keeps the model's name even when only one of them has specs.
test("a whitespace or non-numeric spec is skipped, never shown as 0%", async () => {
  const ctx: any = vm.createContext({ catLabel: (key: string) => key || "Custom", premiumCatalogTitleEn: (c: any) => `${c.brand} ${c.model}` });
  vm.runInContext(["premiumSpecLine", "premiumSpecNumber", "premiumProductSpec", "premiumFilmSpecsEntry"].map((name) => fnOf(legacyCrm, name)).join(""), ctx);
  const card = { brand: "Rolan", model: "X", vlt: "   ", tser: " 60 ", uvBlock: true, irBlock: "abc", warranty: "  " };
  assert.deepEqual({ ...ctx.premiumFilmSpecsEntry(card) }, { model: "Rolan X", tser: 60 });
  assert.equal(ctx.premiumFilmSpecsEntry({ brand: "Rolan", model: "Y", vlt: " ", uvBlock: "" }), null);
  assert.equal(ctx.premiumSpecLine(ctx.premiumProductSpec(card)), "TSER 60%");
  assert.equal(ctx.premiumSpecNumber(0), 0, "a real 0 stays");
  assert.equal(ctx.premiumSpecNumber("0"), 0);
  const { itemSpecChips } = await import("../../components/proposal-item-display");
  assert.deepEqual(itemSpecChips({ dynamic_fields: { film_specs: [{ model: "A", vlt: "  ", tser: " " }] } }), [], "the client view skips blanks too");
});

test("a line with several films keeps the model's name on the client page and in print", async () => {
  const { itemSpecChips } = await import("../../components/proposal-item-display");
  const twoFilms = { dynamic_fields: { materials: ["MAGNITRONIC MP35", "Smart Prime Imperial 85"], film_specs: [{ model: "MAGNITRONIC MP35", vlt: 35, tser: 60 }] } };
  assert.deepEqual(itemSpecChips(twoFilms), ["MAGNITRONIC MP35: Visible light 35%, Heat rejected 60%"]);
  assert.deepEqual(itemSpecChips(twoFilms, "ru"), ["MAGNITRONIC MP35: Светопропускание 35%, Отражение тепла 60%"]);
  const oneFilm = { dynamic_fields: { materials: ["MAGNITRONIC MP35"], film_specs: [{ model: "MAGNITRONIC MP35", vlt: 35 }] } };
  assert.deepEqual(itemSpecChips(oneFilm), ["Visible light 35%"], "one film: separate chips, no name");
  // The client page and the print layout both draw itemSpecChips.
  const view = readFileSync("src/components/client-proposal-view.tsx", "utf8");
  assert.equal(view.match(/itemSpecChips\(item, language\)\.join\(" · "\)/g)?.length, 1, "print");
  assert.equal(view.match(/itemSpecChips\(item, language\)\.map\(/g)?.length, 1, "client page");
});

// UI stage 1, Codex review r2 (b1): a saved $0 window rate is a price. The project line, the KP
// and the deposit base agree; the catalog rate fills in only a missing value.
test("a $0 window rate stays $0 in the KP: line price = KP price = deposit base", () => {
  const catalog: Record<string, any> = { cer: { id: "cer", retailPerSqft: 10 } };
  const free = { id: "w0", catalogId: "cer", pricePerSqft: 0, area: 100 };
  const typed = { id: "w1", catalogId: "cer", pricePerSqft: "", area: 50 };
  const order = { id: "o", complexity: "standard", paid: 0, measurements: { rooms: [{ id: "r1", windows: [free, typed] }] } };
  const ctx: any = {
    db: { settings: { complexityCoefs: { standard: 1 } } },
    getOrder: () => order, getCatalogItem: (id: string) => catalog[id] || null, windowCatalog: (w: any) => catalog[w.catalogId] || null,
    windowActualAreaSqft: (w: any) => w.area, orderExtraServicesRevenue: () => 0, LEGACY_PROPOSAL_EXTRAS: [],
    orderSiteType: () => "COMMERCIAL", companyDepositFor: (total: number) => Math.min(total * 0.1, 1000),
  };
  vm.createContext(ctx);
  vm.runInContext(["windowRetailPrice", "premiumNum", "premiumClamp", "premiumRoomIncluded", "premiumWindowIncluded", "premiumSelectedProductId", "premiumWindowPrice", "premiumServiceAmount", "premiumProposalCalc", "premiumDepositFor", "proposalDepositPercents", "premiumPickedDepositPercent", "premiumPercentDepositFor", "premiumPaymentDue"].map((name) => fnOf(legacyCrm, name)).join(""), ctx);
  const prop = { orderId: "o", selections: { rooms: {}, windows: {}, products: {}, services: {} } };
  // The project's line: $0 for the $0 window, the catalog $10 only for the window without a rate.
  const projectLine = ctx.windowRetailPrice(free, "standard") + ctx.windowRetailPrice(typed, "standard");
  assert.equal(ctx.windowRetailPrice(free, "standard"), 0);
  assert.equal(projectLine, 500);
  const calc = ctx.premiumProposalCalc(prop);
  assert.equal(calc.byWindow.w0.price, 0, "the $0 window is not repriced from the catalog");
  assert.equal(calc.byWindow.w0.perSqft, 0);
  assert.equal(calc.byWindow.w1.price, 500, "a missing rate takes the catalog price");
  assert.equal(calc.total, projectLine, "KP price = line price");
  assert.equal(calc.deposit50, ctx.companyDepositFor(projectLine), "deposit base = line price");
  assert.equal(calc.paymentDue, 50);
});

// UI stage 1, Codex review r1 (b1/b3): a KP the client already has is never rewritten under the
// same link — a change after it was sent or signed goes out as a new version.
function kpWorld(prop: any, approvedAt: string) {
  const calls: string[] = [];
  const order = { id: "o", projectEstimateApprovedAt: approvedAt, timeline: [] as any[] };
  const ctx: any = {
    calls, order, prop,
    getOrder: () => order, orderUserCanViewProposal: () => true, projectEstimateIsApproved: () => true,
    getPremiumProposalByOrder: () => prop, ensurePremiumProposal: () => { calls.push("reuse"); return prop; },
    premiumPublishCanonicalProposal: async () => { calls.push("publish:" + prop.token); },
    newPremiumProposalVersion: async () => { calls.push("new-version"); },
    openPremiumProposalManagerModal: (token: string) => calls.push("open:" + token),
    cloudStatus: (m: string) => calls.push("status:" + m), alert: (m: string) => calls.push("alert:" + m), save: () => {},
    state: { currentUserId: "m" }, openProjectEstimateWorkspace: () => calls.push("estimate"), Date,
  };
  vm.createContext(ctx);
  vm.runInContext(["premiumProposalLocked", "premiumProposalShared", "premiumProposalNeedsNewVersion"].map((name) => fnOf(legacyCrm, name)).join("") + (legacyCrm.match(/async function generatePremiumProposal\([\s\S]*?\n}\n/)?.[0] || ""), ctx);
  return ctx;
}

test("a changed price after the KP was sent or signed makes a new version; an unsent link is updated in place", async () => {
  // Sent at 10:00, price changed and the estimate approved again at 11:00 → new version, the old link untouched.
  const sent = kpWorld({ token: "t1", version: 1, status: "Sent", sentAt: "2026-12-06T10:00:00Z", publishedAt: "2026-12-06T09:00:00Z" }, "2026-12-06T11:00:00Z");
  await sent.generatePremiumProposal("o");
  assert.deepEqual(sent.calls, ["status:КП v1 уже у клиента — изменения выйдут новой версией", "new-version"]);
  // Viewed by the client: the same rule.
  const viewed = kpWorld({ token: "t1", version: 2, status: "Viewed", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T10:30:00Z");
  await viewed.generatePremiumProposal("o");
  assert.ok(viewed.calls.includes("new-version") && !viewed.calls.some((c: string) => c.startsWith("publish:")));
  // Signed (Accepted) and changed → new version; signed and unchanged → only opened, nothing is overwritten.
  const signedChanged = kpWorld({ token: "t1", version: 1, status: "Accepted", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T12:00:00Z");
  await signedChanged.generatePremiumProposal("o");
  assert.ok(signedChanged.calls.includes("new-version"));
  const signedSame = kpWorld({ token: "t1", version: 1, status: "Accepted", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T09:00:00Z");
  await signedSame.generatePremiumProposal("o");
  assert.deepEqual(signedSame.calls, ["open:t1"]);
  // Sent and unchanged since its last publication: review r2 — only opened, the same token is not
  // published again (that would rebuild the server lines and reset the client's choice).
  const same = kpWorld({ token: "t1", version: 1, status: "Sent", canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T12:00:00Z" }, "2026-12-06T11:00:00Z");
  await same.generatePremiumProposal("o");
  assert.deepEqual(same.calls, ["open:t1"]);
  const viewedSame = kpWorld({ token: "t1", version: 1, status: "Viewed", canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T12:00:00Z" }, "2026-12-06T11:00:00Z");
  await viewedSame.generatePremiumProposal("o");
  assert.deepEqual(viewedSame.calls, ["open:t1"]);
  // An old sent KP that never had a server copy: published once to create it (no client choice to lose).
  const noServer = kpWorld({ token: "t1", version: 1, status: "Sent", lastPublishedAt: "2026-12-06T12:00:00Z" }, "2026-12-06T11:00:00Z");
  await noServer.generatePremiumProposal("o");
  assert.deepEqual(noServer.calls, ["reuse", "publish:t1", "open:t1"]);
  // A published draft the client has not got yet is updated under its link.
  const draft = kpWorld({ token: "t1", version: 1, status: "Draft", publishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T11:00:00Z");
  await draft.generatePremiumProposal("o");
  assert.deepEqual(draft.calls, ["reuse", "publish:t1", "open:t1"]);
  // Each publication records when the link got its content; the new version uses the existing mechanism.
  assert.match(legacyCrm.match(/async function premiumPublishCanonicalProposal\([\s\S]*?\n}\n/)?.[0] || "", /prop\.lastPublishedAt = new Date\(\)\.toISOString\(\);/);
  assert.match(legacyCrm.match(/async function newPremiumProposalVersion\([\s\S]*?\n}\n/)?.[0] || "", /ensurePremiumProposal\(orderId, \{ newVersion: true \}\)/);
});

// UI stage 1, Codex review r2 (b1/b3): Email of a KP the client already has sends the saved version;
// a changed estimate goes out only as a new version.
function emailWorld(prop: any, approvedAt: string) {
  const calls: string[] = [];
  const order: any = { id: "o", status: "proposal_sent", clientId: "c", projectEstimateApprovedAt: approvedAt, timeline: [] };
  const ctx: any = {
    calls, order, prop,
    getPremiumProposalByToken: () => prop, getPremiumProposalByOrder: () => prop, getOrder: () => order, getClient: () => ({ email: "c@example.com" }),
    premiumPublishCanonicalProposal: async () => { calls.push("publish"); return { proposal_id: "fresh" }; },
    newPremiumProposalVersion: async () => { calls.push("new-version"); },
    fetch: async (url: string) => { calls.push("send:" + url); return { ok: true, json: async () => ({}) }; },
    openPremiumProposalManagerModal: (token: string) => calls.push("open:" + token),
    cloudStatus: (m: string) => calls.push("status:" + m), alert: (m: string) => calls.push("alert:" + m), save: () => {}, Date,
    premiumProposalUrl: () => "https://crm.example/p/t1",
    emailLink: (to: string, _subject: string, body: string) => `mailto:${to}?body=${encodeURIComponent(body)}`,
    window: { location: { href: "" }, open: (link: string) => calls.push("window:" + link) },
    db: { proposals: [prop] }, state: { currentUserId: "u" }, orderPaidTotal: () => 0,
  };
  vm.createContext(ctx);
  vm.runInContext(["premiumProposalLocked", "premiumProposalShared", "premiumProposalNeedsNewVersion", "premiumProposalIsReofferAfterAcceptance", "premiumProposalSignedOrApproved", "premiumReopenAcceptedOrderForNewVersion", "premiumSendDeliveryText"].map((name) => fnOf(legacyCrm, name)).join("") + (legacyCrm.match(/async function premiumSendCanonicalProposal\([\s\S]*?\n}\n/)?.[0] || ""), ctx);
  return ctx;
}

test("Email of a sent KP sends the saved version; a changed estimate makes a new version; a draft is published", async () => {
  // Sent, unchanged: no publication, the stored server id is e-mailed; status and dates stay.
  const sent = emailWorld({ token: "t1", status: "Sent", canonicalProposalId: "p1", sentAt: "2026-12-06T10:00:00Z", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T09:00:00Z");
  await sent.premiumSendCanonicalProposal("t1");
  assert.equal(sent.calls.includes("publish"), false, "the same token is not published again");
  assert.ok(sent.calls.includes("send:/api/v1/proposals/p1/send"));
  assert.equal(sent.prop.sentAt, "2026-12-06T10:00:00Z");
  // Viewed: the same — the saved version (a signed KP: see the review r3 test below).
  for (const status of ["Viewed"]) {
    const w = emailWorld({ token: "t1", status, canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T09:00:00Z");
    await w.premiumSendCanonicalProposal("t1");
    assert.equal(w.calls.includes("publish"), false, status);
    assert.ok(w.calls.includes("send:/api/v1/proposals/p1/send"), status);
    assert.equal(w.prop.status, status, "a resend keeps the KP's status");
  }
  // Sent, then the estimate was approved again (a price changed): only a new version, nothing e-mailed yet.
  const changed = emailWorld({ token: "t1", version: 1, status: "Sent", canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T11:00:00Z");
  await changed.premiumSendCanonicalProposal("t1");
  assert.deepEqual(changed.calls, ["status:КП v1 уже у клиента — изменения выйдут новой версией", "new-version"]);
  // A draft the client does not have yet: published, then sent.
  const draft = emailWorld({ token: "t1", status: "Draft", canonicalProposalId: "p1", publishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T11:00:00Z");
  await draft.premiumSendCanonicalProposal("t1");
  assert.deepEqual(draft.calls.slice(0, 2), ["publish", "send:/api/v1/proposals/fresh/send"]);
  assert.equal(draft.prop.status, "Sent");
});

// UI stage 1, Codex review r3 (blocker + item 3): POST /send used to write «sent» over the server's
// «agreement_signed», after which /pay answered 409. The server now resends only the link for a signed or
// approved КП and keeps its status (proposalSendMode «resend_link»). Owner, 2026-12-18: the manager accepted
// the КП for the client and could not send it again — an accepted КП goes out again through /send.
test("Email of a signed or approved KP resends its link through /send: not published again, status kept", async () => {
  const cases: Array<[string, any, string?]> = [
    ["signed (Accepted)", { status: "Accepted" }],
    ["deposit paid", { status: "Deposit Paid" }],
    ["locked snapshot", { status: "Viewed", lockedSnapshot: {} }],
    ["server approval confirmed", { status: "Viewed", serverApproval: { status: "confirmed" } }],
    ["server approval pending", { status: "Sent", serverApproval: { status: "pending" } }],
    ["project on «КП принято»", { status: "Viewed" }, "proposal_accepted"],
  ];
  for (const [label, extra, orderStatus] of cases) {
    const prop = { token: "t1", canonicalProposalId: "p1", sentAt: "2026-12-06T10:00:00Z", lastPublishedAt: "2026-12-06T10:00:00Z", ...extra };
    const w = emailWorld(prop, "2026-12-06T09:00:00Z");
    if (orderStatus) w.order.status = orderStatus;
    const before = JSON.stringify(prop);
    await w.premiumSendCanonicalProposal("t1");
    assert.ok(w.calls.includes("send:/api/v1/proposals/p1/send"), `${label}: the server sends the link again`);
    assert.equal(w.calls.includes("publish"), false, `${label}: not published again`);
    assert.equal(JSON.stringify(w.prop), before, `${label}: the KP is not changed`);
    assert.equal(w.order.status, orderStatus || "proposal_sent", `${label}: project status kept`);
    assert.equal(w.calls.some((c: string) => c.startsWith("alert:Ошибка")), false, `${label}: no error`);
  }
  // A signed KP whose estimate changed afterwards goes out as a new version, never over the signed one.
  const signedChanged = emailWorld({ token: "t1", version: 1, status: "Accepted", canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T11:00:00Z");
  await signedChanged.premiumSendCanonicalProposal("t1");
  assert.equal(signedChanged.calls.some((c: string) => c.startsWith("send:")), false);
  assert.equal(signedChanged.calls.at(-1), "new-version");
});

// Owner, 2026-12-18: «пока клиент не заплатил, КП живое» — a new version sent after the client accepted v1
// (another film, a discount, one more window) takes the unpaid project back to «КП отправлено».
test("a new КП version after acceptance is sent and reopens the unpaid project; a paid one stays", async () => {
  const accepted = { token: "t1", version: 1, status: "Accepted", orderId: "o", canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T10:00:00Z" };
  const v2 = { token: "t2", version: 2, status: "Draft", orderId: "o", publishedAt: "2026-12-07T10:00:00Z" };
  const w = emailWorld(v2, "2026-12-06T09:00:00Z");
  w.db.proposals = [accepted, v2];
  w.order.status = "proposal_accepted";
  await w.premiumSendCanonicalProposal("t2");
  assert.deepEqual(w.calls.slice(0, 2), ["publish", "send:/api/v1/proposals/fresh/send"], "v2 is not refused as «already accepted»");
  assert.equal(w.order.status, "proposal_sent", "the client agrees again to the new version");
  assert.equal(w.order.timeline.at(-1)?.key, "proposal_reopened_new_version");
  const paid = emailWorld({ ...v2 }, "2026-12-06T09:00:00Z");
  paid.db.proposals = [accepted, paid.prop];
  paid.order.status = "proposal_accepted";
  paid.orderPaidTotal = () => 500;
  await paid.premiumSendCanonicalProposal("t2");
  assert.ok(paid.calls.includes("send:/api/v1/proposals/fresh/send"));
  assert.equal(paid.order.status, "proposal_accepted", "money received keeps the project where it is");
});

// UI stage 1, Codex review r3 (minor): with a changed estimate Email makes the new version AND sends
// it in one click; «Sent» is written only after /send succeeds.
function newVersionWorld(sendOk: boolean, okPayload: any = {}) {
  const calls: string[] = [];
  const order: any = { id: "o", status: "proposal_sent", timeline: [] };
  const prop: any = { token: "t2", version: 2, status: "Draft" };
  const ctx: any = {
    calls, order, prop, state: { currentUserId: "m" }, Date,
    ensurePremiumProposal: () => prop, getOrder: () => order,
    // The real publish does not stamp publishedAt; newPremiumProposalVersion must (review r4 minor).
    premiumPublishCanonicalProposal: async (p: any) => { calls.push("publish"); p.canonicalProposalId = "p2"; return { proposal_id: "p2" }; },
    fetch: async (url: string) => { calls.push("send:" + url); return { ok: sendOk, json: async () => (sendOk ? okPayload : { errors: [{ message: "gmail down" }] }) }; },
    openPremiumProposalManagerModal: (token: string) => calls.push("open:" + token),
    alert: (m: string) => calls.push("alert:" + m), save: () => calls.push("save"),
    db: { proposals: [prop] }, orderPaidTotal: () => 0,
  };
  vm.createContext(ctx);
  vm.runInContext(["premiumProposalLocked", "premiumProposalIsReofferAfterAcceptance", "premiumReopenAcceptedOrderForNewVersion", "premiumSendDeliveryText"].map((name) => fnOf(legacyCrm, name)).join("") + (legacyCrm.match(/async function newPremiumProposalVersion\([\s\S]*?\n}\n/)?.[0] || ""), ctx);
  return ctx;
}

// UI stage 1, Codex review r4: the confirmation names the channels the server really used.
test("send confirmation names the channels that delivered, never «corporate email» when email failed", async () => {
  assert.doesNotMatch(legacyCrm, /с корпоративной почты/);
  const smsOnly = { data: { proposal: { delivery: { summary: "SMS (+18185550100) (не ушло: email)", link_resent: false } } } };
  // New version e-mailed: only SMS went out.
  const nv = newVersionWorld(true, smsOnly);
  await nv.newPremiumProposalVersion("o", { email: true });
  assert.equal(nv.calls.at(-1), "alert:КП v2 отправлено клиенту: SMS (+18185550100) (не ушло: email).");
  // Saved version resent from the Email button: WhatsApp only.
  const w = emailWorld({ token: "t1", status: "Sent", canonicalProposalId: "p1", lastPublishedAt: "2026-12-06T10:00:00Z" }, "2026-12-06T09:00:00Z");
  w.fetch = async (url: string) => { w.calls.push("send:" + url); return { ok: true, json: async () => ({ data: { proposal: { delivery: { summary: "WhatsApp (+18185550100) (не ушло: email)" } } } }) }; };
  await w.premiumSendCanonicalProposal("t1");
  const alert = w.calls.find((c: string) => c.startsWith("alert:")) || "";
  assert.equal(alert, "alert:КП отправлено клиенту: WhatsApp (+18185550100) (не ушло: email).");
  assert.doesNotMatch(alert, /почт/);
  // The server kept a signature (link resent): said so, without «sent».
  const helper: any = {};
  vm.createContext(helper);
  vm.runInContext(fnOf(legacyCrm, "premiumSendDeliveryText"), helper);
  assert.equal(
    helper.premiumSendDeliveryText({ data: { proposal: { delivery: { summary: "email (c@example.com)", link_resent: true } } } }),
    "Ссылка на принятое КП отправлена клиенту повторно: email (c@example.com).",
  );
  // An old server answer without the delivery report does not invent a channel.
  assert.equal(helper.premiumSendDeliveryText({}), "КП отправлено клиенту: сервер не сообщил, по каким каналам.");
});

test("Email with a changed estimate publishes and sends the new version in one click, no false Sent", async () => {
  const ok = newVersionWorld(true);
  await ok.newPremiumProposalVersion("o", { email: true });
  assert.deepEqual(ok.calls.slice(0, 2), ["publish", "send:/api/v1/proposals/p2/send"], "the new version's id is sent");
  assert.equal(ok.prop.status, "Sent");
  assert.ok(ok.prop.sentAt);
  // /send fails: the version stays a published draft, not «Sent».
  const failed = newVersionWorld(false);
  await failed.newPremiumProposalVersion("o", { email: true });
  assert.equal(failed.prop.status, "Draft", "no Sent label when the e-mail did not go");
  assert.equal(failed.prop.sentAt, undefined);
  assert.equal(failed.order.timeline.length, 0);
  assert.ok(failed.calls.some((c: string) => c.startsWith("alert:") && c.includes("gmail down")));
  // Review r4 (minor): the link is ready, so the manager sees «ссылка готова · ещё не отправлено», not «черновик».
  assert.ok(failed.prop.publishedAt, "the published version is marked as having its link");
  assert.ok(failed.calls.some((c: string) => c.startsWith("alert:КП v2: ссылка готова, но клиенту не отправлено")));
  const labels: any = {};
  vm.createContext(labels);
  vm.runInContext(fnOf(legacyCrm, "premiumStatusLabelRu"), labels);
  assert.equal(labels.premiumStatusLabelRu(failed.prop.status, failed.prop), "ссылка готова · ещё не отправлено");
  assert.equal(labels.premiumStatusLabelRu("Draft", {}), "черновик");
  // The project card's KP line says the same.
  assert.match(legacyCrm, /proposal\.status === 'Sent' \? 'отправлено' : proposal\.publishedAt \? 'ссылка готова · не отправлено' : 'черновик'/);
  // «+ Новая версия» without Email keeps its behaviour: published, no /send.
  const plain = newVersionWorld(true);
  await plain.newPremiumProposalVersion("o");
  assert.equal(plain.calls.some((c: string) => c.startsWith("send:")), false);
  // The Email button passes { email: true } for a changed estimate.
  const sender = legacyCrm.match(/async function premiumSendCanonicalProposal\([\s\S]*?\n}\n/)?.[0] || "";
  assert.match(sender, /newPremiumProposalVersion\(order\.id, \{ email: true \}\)/);
});

// Codex merge review (MINOR 4): the network drops on /send after the new version was published —
// the CRM said «Новая версия КП не опубликована» although the link existed.
test("a network failure on /send after publishing says «ссылка готова, но не отправлено» and keeps publishedAt", async () => {
  const dropped = newVersionWorld(true);
  dropped.fetch = async (url: string) => { dropped.calls.push("send:" + url); throw new TypeError("Failed to fetch"); };
  await dropped.newPremiumProposalVersion("o", { email: true });
  assert.deepEqual(dropped.calls.slice(0, 2), ["publish", "send:/api/v1/proposals/p2/send"]);
  const alerts = dropped.calls.filter((c: string) => c.startsWith("alert:"));
  assert.equal(alerts.length, 1);
  assert.match(alerts[0], /^alert:КП v2: ссылка готова, но клиенту не отправлено:\nнет связи с сервером \(Failed to fetch\)/);
  assert.doesNotMatch(alerts[0], /не опубликована/);
  assert.ok(dropped.prop.publishedAt, "the published version keeps its link mark");
  assert.equal(dropped.prop.status, "Draft", "no false «Sent»");
  assert.equal(dropped.prop.sentAt, undefined);
  assert.equal(dropped.order.timeline.length, 0);
  // Saved before the manager sees the message, and the KP window opens on the published version.
  const saveAt = dropped.calls.indexOf("save");
  assert.ok(saveAt > 1 && saveAt < dropped.calls.indexOf(alerts[0]), "publishedAt is saved");
  assert.ok(dropped.calls.includes("open:t2"));
  // A failure of the publish itself still says the version is not published.
  const unpublished = newVersionWorld(true);
  unpublished.premiumPublishCanonicalProposal = async () => { throw new Error("server down"); };
  await unpublished.newPremiumProposalVersion("o", { email: true });
  assert.equal(unpublished.calls.at(-1), "alert:Новая версия КП не опубликована:\nserver down");
  assert.equal(unpublished.prop.publishedAt, undefined);
});

test("incoming lead service remains separate from additional project services", () => {
  assert.match(legacyCrm, /lead_intent_service_code: canonicalServiceCodeForOrderService/);
  assert.match(legacyCrm, /lead_source: orderLeadSource\(order\)/);
  assert.match(legacyProposalPublisher, /leadIntentServiceCode/);
  assert.match(legacyProposalPublisher, /leadSource/);
  assert.match(projectLaunch, /projectLeadAttributionFromItems/);
});
