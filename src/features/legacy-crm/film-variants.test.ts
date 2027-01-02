import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { choiceGroupOf } from "./publish-proposal";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
const service = readFileSync("src/features/proposals/service.ts", "utf8");
const publisher = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
const clientView = readFileSync("src/components/client-proposal-view.tsx", "utf8");

function variantsBlock() {
  const start = stages.indexOf("function filmVariantGroup()");
  return stages.slice(start);
}

function makeContext() {
  const catalog = [
    { id: "mp35", category: "solar", retailPerSqft: 10, vlt: 35.5, brand: "MAGNITRONIC", model: "MP35" },
    { id: "mp50", category: "solar", retailPerSqft: 12, vlt: 58.1, brand: "MAGNITRONIC", model: "MP50" },
    { id: "mp20", category: "solar", retailPerSqft: 11, vlt: 23.5, brand: "MAGNITRONIC", model: "MP20" },
  ];
  const order: any = {
    id: "o1",
    status: "proposal_sent",
    filmVariants: ["mp35", "mp50", "mp20"],
    measurements: { rooms: [{ id: "r1", windows: [{ id: "w1", catalogId: "mp35", area: 20 }, { id: "w2", catalogId: "mp35", area: 30 }] }] },
    timeline: [],
  };
  const getCatalogItem = (id: string) => catalog.find((item) => item.id === id) || null;
  const context: any = vm.createContext({
    db: { settings: { catalog } },
    state: { currentUserId: "u1" },
    getCatalogItem,
    catalogLabel: (item: any) => `${item.brand} ${item.model}`,
    premiumCatalogTitleEn: (item: any) => `${item.brand} ${item.model}`,
    measureAllWindows: (o: any) => o.measurements.rooms.flatMap((room: any) => room.windows.map((win: any) => ({ room, win }))),
    serviceOffering: () => null,
    serviceOfferingNoFilm: () => false,
    windowCatalog: (win: any) => getCatalogItem(win.catalogId),
    premiumNum: (value: any) => Number(value) || 0,
    premiumSelectedProductId: (_prop: any, win: any) => win.catalogId,
    // The KP rule for a client-chosen product: area × film price.
    premiumWindowPrice: (prop: any, _order: any, win: any) => ({ price: win.area * getCatalogItem(prop.selections.products[win.id])!.retailPerSqft }),
    projectEstimateIsApproved: () => true,
    projectProposalAccepted: () => false,
    projectCardEdit: (fn: () => void) => fn(),
    reapproved: [] as string[],
    projectReapproveEstimate: (_o: any, note: string) => context.reapproved.push(note),
    primaryServiceInfo: () => null,
    getOrder: () => order,
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ role: "manager" }),
    serviceOfferingAllowedFilmIds: () => [],
    save: () => {},
  });
  vm.runInContext(variantsBlock(), context);
  return { context, order };
}

test("2–3 film variants become one client choice in the KP, recommended pre-selected", () => {
  const { context, order } = makeContext();
  const filmLine = {
    service_code: "SOLAR_FILM", room_name: "Living", item_kind: "film", quantity: 50, line_price: 450, // estimate after a 10% discount
    measurement_snapshot: { windows: [{ window_id: "w1" }, { window_id: "w2" }] },
  };
  const items: any[] = [filmLine, { item_kind: "service", line_price: 100, title_en: "Removal" }];
  assert.equal(context.projectFilmVariantsApply(order, items, { byWindow: {} }, { selections: { products: {} } }), true);
  const variants = items.filter((item) => item.dynamic_fields?.choice_group === "film_variant");
  assert.equal(variants.length, 3);
  assert.equal(items.includes(filmLine), false, "the plain film line is replaced");
  assert.deepEqual(variants.map((item) => item.client_selected), [true, false, false]);
  assert.equal(variants[0].line_price, 450, "recommended keeps the approved estimate");
  assert.equal(variants[1].line_price, 540, "MP50: 50 sq ft × $12 with the same 10% discount");
  assert.match(variants[0].title_en, /^Option A \(recommended\)/);
  // Review r2: VLT comes only from the checked film_specs, never repeated raw in the description.
  assert.equal(variants[1].description_en, "2 openings · 50 sq ft");
  assert.ok(variants.every((item) => item.is_optional));
});

// UI stage 1, Codex review r2 (MINOR b3): a blank or non-numeric VLT never reaches the client as «0%» or «NaN%».
test("a film variant with a blank or text VLT shows no VLT in its description or specs", () => {
  const { context, order } = makeContext();
  const pick = (name: string) => { const a = legacy.indexOf(`function ${name}(`); return legacy.slice(a, legacy.indexOf("\n}\n", a) + 3); };
  vm.runInContext(pick("premiumSpecNumber") + pick("premiumFilmSpecsEntry") + pick("premiumFilmSpecsList"), context);
  context.getCatalogItem("mp50").vlt = "   ";
  context.getCatalogItem("mp20").vlt = "dark";
  const items: any[] = [{ service_code: "SOLAR_FILM", room_name: "Living", item_kind: "film", quantity: 50, line_price: 500, measurement_snapshot: { windows: [{ window_id: "w1" }, { window_id: "w2" }] } }];
  assert.equal(context.projectFilmVariantsApply(order, items, { byWindow: {} }, { selections: { products: {} } }), true);
  for (const item of items) {
    assert.doesNotMatch(item.description_en, /visible light|0%|NaN/);
    assert.equal(item.description_en, "2 openings · 50 sq ft");
  }
  assert.equal(items[0].dynamic_fields.vlt, 35.5, "a real VLT comes from the checked specs");
  assert.equal(items[1].dynamic_fields.vlt, null);
  assert.equal(items[2].dynamic_fields.vlt, null);
  assert.equal(JSON.stringify(items[1].dynamic_fields.film_specs || []).includes("vlt"), false);
  assert.equal(JSON.stringify(items[2].dynamic_fields.film_specs || []).includes("vlt"), false);
});

// UI stage 1 (b3, 2026-12-06): each alternative carries its own film's catalog specs.
test("every film variant carries its own film's real specs", () => {
  const { context, order } = makeContext();
  const pick = (name: string) => { const a = legacy.indexOf(`function ${name}(`); return legacy.slice(a, legacy.indexOf("\n}\n", a) + 3); };
  vm.runInContext(pick("premiumSpecNumber") + pick("premiumFilmSpecsEntry") + pick("premiumFilmSpecsList"), context);
  context.getCatalogItem("mp50").warranty = "10 years";
  const items: any[] = [{ service_code: "SOLAR_FILM", room_name: "Living", item_kind: "film", quantity: 50, line_price: 500, measurement_snapshot: { windows: [{ window_id: "w1" }, { window_id: "w2" }] } }];
  assert.equal(context.projectFilmVariantsApply(order, items, { byWindow: {} }, { selections: { products: {} } }), true);
  assert.deepEqual(JSON.parse(JSON.stringify(items.map((item) => item.dynamic_fields.film_specs))), [
    [{ model: "MAGNITRONIC MP35", vlt: 35.5 }],
    [{ model: "MAGNITRONIC MP50", vlt: 58.1, warranty: "10 years" }],
    [{ model: "MAGNITRONIC MP20", vlt: 23.5 }],
  ]);
});

test("the client's film choice goes onto the same windows and re-approves the estimate", () => {
  const { context, order } = makeContext();
  const items = [
    { client_selected: false, dynamic_fields: { choice_group: "film_variant", catalog_id: "mp35", window_ids: ["w1", "w2"] } },
    { client_selected: true, dynamic_fields: { choice_group: "film_variant", catalog_id: "mp50", window_ids: ["w1", "w2"] } },
  ];
  assert.equal(context.projectApplyClientFilmChoice(order, items), true);
  assert.deepEqual(order.measurements.rooms[0].windows.map((win: any) => win.catalogId), ["mp50", "mp50"]);
  assert.equal(order.filmVariantChosenId, "mp50");
  assert.equal(context.reapproved.length, 1);
  assert.equal(context.projectFilmChoiceOpen(order), false);
  // A second pull with the same choice changes nothing.
  assert.equal(context.projectApplyClientFilmChoice(order, items), false);
});

test("the pre-selected recommended variant is not mistaken for a client decision", () => {
  const { context, order } = makeContext();
  const items = [{ client_selected: true, dynamic_fields: { choice_group: "film_variant", catalog_id: "mp35", window_ids: ["w1", "w2"] } }];
  assert.equal(context.projectApplyClientFilmChoice(order, items), false);
  assert.equal(context.projectFilmChoiceOpen(order), true);
  assert.match(context.orderFilmChoiceBadge(order), /Клиент выбирает плёнку/);
});

test("server keeps exactly one alternative per choice group and counts it in the scope", () => {
  assert.equal(choiceGroupOf({ choice_group: "film_variant" }), "film_variant");
  assert.equal(choiceGroupOf({}), "");
  assert.equal(choiceGroupOf(null), "");
  // Owner, 2026-12-28: one whole option per group (a smart option is a bundle of lines), shared with the server.
  assert.match(publisher, /const selection = resolveChoiceSelection\(/);
  assert.match(publisher, /item\.clientSelected = selection\.get\(String\(index\)\) === true;/);
  assert.match(publisher, /!item\.isOptional \|\| \(choiceGroupOf\(item\.dynamicFields\) && item\.clientSelected\)/);
  assert.match(service, /async function enforceProposalChoiceGroups/);
  assert.match(service, /const chosenAlternatives = await enforceProposalChoiceGroups\(tx, proposal\.proposal_id, input\.items\)/);
  assert.match(clientView, /type="radio"/);
  assert.match(clientView, /Выбрать этот вариант/);
});

test("the CRM wires the variants into the KP wizard, snapshot, client pull and status badges", () => {
  assert.match(stages, /!o\.kpByRoom && !focusProp\?\.independentScope \? projectFilmVariantsHtml\(o\)/);
  assert.match(stages, /\$\{projectProposalOptionsHtml\(o\)\}/);
  assert.match(stages, /const filmChosen = projectApplyClientFilmChoice\(fresh, items\);/);
  assert.match(legacy, /projectFilmVariantsApply\(order, items, calc, prop\)/);
  assert.match(legacy, /orderFilmChoiceBadge\(o\)/);
});

test("the manager can make another variant the recommended one before the client decides", () => {
  const { context, order } = makeContext();
  context.projectFilmVariantMakeRecommended("o1", "mp50");
  assert.equal(JSON.stringify(order.filmVariants), JSON.stringify(["mp50", "mp35", "mp20"]));
  assert.deepEqual(order.measurements.rooms[0].windows.map((win: any) => win.catalogId), ["mp50", "mp50"]);
  assert.equal(context.reapproved.length, 1);
  order.filmVariantChosenAt = "2026-11-12T00:00:00Z";
  context.projectFilmVariantMakeRecommended("o1", "mp20");
  assert.equal(order.filmVariants[0], "mp50", "locked once the client has chosen");
});

test("the cashier lets the manager mark 2–3 films the client will choose from", () => {
  assert.match(legacy, /data-cashier-client-choice/);
  assert.match(legacy, /<span class="rp-cashier-title">Клиент выберет<\/span>/);
  assert.match(legacy, /const canCommit = c\.step === 'addons' && !!offering && \(!c\.clientChoice \|\| c\.variantIds\.length >= 2\);/);
  assert.match(legacy, /if \(variantIds\.length >= 2\) \{ state\._newOrderFilmVariants = variantIds;/);
  assert.match(legacy, /\(state\._newOrderFilmVariants \|\| \[\]\)\.length >= 2 \? \{ filmVariants: \[\.\.\.state\._newOrderFilmVariants\], filmChoicePending: true \}/);
  assert.match(legacy, /if \(variantIds\.length >= 2\) \{ o\.filmVariants = variantIds; o\.filmChoicePending = true;/);
  assert.match(stages, /projectFilmVariantsEnsureWindows\(o\)\) save\(\);/);
});
