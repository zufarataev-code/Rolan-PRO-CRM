import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { clientScenarioTotal, normalizePromoOffer, offerForSelection, promoSelectedTotal } from "../proposals/promo-offer";
import { allRoomsDeferred, resolveChoiceSelection } from "../proposals/choice-groups";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function block(source: string, start: string, end: string) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from > 0 && to > from, `block ${start}`);
  return source.slice(from, to);
}

// Roger's project as a test copy: the kitchen is smart film, the stairs are Silver; both may switch to NS 15.
function makeContext() {
  const catalog = [
    { id: "smart", retailPerSqft: 60, brand: "Rolan PRO", model: "Smart PDLC" },
    { id: "silver", retailPerSqft: 15, brand: "Rolan PRO", model: "Silver 15" },
    { id: "ns15", retailPerSqft: 15, brand: "Rolan PRO", model: "NS 15" },
    { id: "dark", retailPerSqft: 15, brand: "Rolan PRO", model: "Dark Mirror" },
    { id: "smart2", retailPerSqft: 55, brand: "Rolan PRO", model: "Smart Gray" },
  ];
  const offerings = [
    { id: "of-smart", direction: "smart", unit: "sqft", pricePerSqft: 60, films: ["smart", "smart2"] },
    { id: "of-solar", direction: "solar", unit: "sqft", pricePerSqft: 15, films: ["silver", "ns15", "dark"] },
  ];
  const kitchen = [{ id: "k1", catalogId: "smart", offeringId: "of-smart", offeringInstallerRate: 12, measureScope: "smart_film", pricePerSqft: 60, area: 10 }];
  const stairs = [{ id: "s1", catalogId: "silver", offeringId: "of-solar", measureScope: "solar_film", pricePerSqft: 15, area: 20 }];
  const order: any = {
    id: "o1",
    status: "proposal_sent",
    measurements: { rooms: [{ id: "r1", name: "Kitchen", windows: kitchen }, { id: "r2", name: "Stairs", windows: stairs }] },
    lineFilmOptions: { "line-kitchen": [{ catalogId: "ns15" }], "line-stairs": [{ catalogId: "ns15", samePrice: true }] },
    timeline: [],
  };
  const getCatalogItem = (id: string) => catalog.find((item) => item.id === id) || null;
  const serviceOffering = (id: string) => offerings.find((item) => item.id === id) || null;
  const context: any = vm.createContext({
    state: { currentUserId: "u1" },
    getCatalogItem,
    serviceOffering,
    serviceOfferingsAll: () => offerings,
    serviceOfferingAllowedFilmIds: (offering: any) => offering?.films || [],
    serviceOfferingNeedsSizes: (offering: any) => offering?.unit === "sqft",
    serviceOfferingNoFilm: () => false,
    offeringServiceType: (offering: any) => (offering ? `${offering.direction}_film` : ""),
    windowCatalog: (win: any) => getCatalogItem(win.catalogId),
    catalogLabel: (item: any) => `${item.brand} ${item.model}`,
    premiumCatalogTitleEn: (item: any) => item.model,
    projectFilmVariantLabel: (item: any) => item?.model || "",
    projectProposalDirectionTitle: (direction: string) => (direction === "smart_film" ? "Smart film" : "Solar film"),
    canonicalServiceCodeForOrderService: (direction: string) => (direction === "smart_film" ? "SMART_FILM" : "SOLAR_FILM"),
    premiumNum: (value: any) => Number(value) || 0,
    // The КП's rule: the window's own price per sq ft, else the chosen film's.
    premiumWindowPrice: (prop: any, _order: any, win: any) => {
      const chosen = prop.selections.products[win.id];
      const rate = !chosen || chosen === win.catalogId ? win.pricePerSqft : getCatalogItem(chosen)!.retailPerSqft;
      return { price: win.area * rate };
    },
    measureAllWindows: (o: any) => o.measurements.rooms.flatMap((room: any) => room.windows.map((win: any) => ({ room, win }))),
    projectLines: (o: any) => [
      { key: "line-kitchen", kind: "windows", name: "Smart", windows: o.measurements.rooms[0].windows, offeringId: o.measurements.rooms[0].windows[0].offeringId, direction: o.measurements.rooms[0].windows[0].measureScope, price: 600 },
      { key: "line-stairs", kind: "windows", name: "Solar", windows: o.measurements.rooms[1].windows, offeringId: "of-solar", direction: "solar_film", price: 300 },
    ],
    projectDirectionKeyFromScope: (scope: string) => scope,
    projectEstimateIsApproved: () => true,
    projectProposalAccepted: () => true,
    projectCardEdit: (fn: () => void) => fn(),
    reapproved: [] as string[],
    projectReapproveEstimate: (_o: any, note: string) => context.reapproved.push(note),
    orderUserCanSeeMoney: () => true,
    currentUser: () => ({ role: "owner" }),
    getOrder: () => order,
    save: () => {},
    alert: () => {},
    fmtMoney: (value: number) => `$${value}`,
    academyEsc: (value: string) => String(value),
    jsQuote: (value: string) => String(value),
  });
  vm.runInContext(block(stages, "function projectLineOptionMax()", "// ---------- ВЫЕЗД ЗАМЕРЩИКА"), context);
  return { context, order };
}

function kpItems() {
  return [
    { item_kind: "film", room_name: "Kitchen", line_price: 540, quantity: 10, service_code: "SMART_FILM", measurement_snapshot: { windows: [{ window_id: "k1" }] }, dynamic_fields: { project_line_key: "line-kitchen" } },
    { item_kind: "service", title_en: "Electrical Installation", line_price: 270, dynamic_fields: { smart_role: "electric" } },
    { item_kind: "service", title_en: "Zone connection", line_price: 22.5, dynamic_fields: { smart_role: "zone", project_line_key: "zone" } },
    { item_kind: "film", room_name: "Stairs", line_price: 270, quantity: 20, service_code: "SOLAR_FILM", measurement_snapshot: { windows: [{ window_id: "s1" }] }, dynamic_fields: { project_line_key: "line-stairs" } },
  ];
}

test("each group of windows becomes one «pick one» in the КП; the smart option is the whole bundle", () => {
  const { context, order } = makeContext();
  const items: any[] = kpItems();
  assert.equal(context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } }), 2);
  const kitchen = items.filter((item) => item.dynamic_fields.choice_label === "Kitchen");
  assert.equal(kitchen.length, 4, "smart film, electrical, zone, and NS 15");
  const [bundleA, , , plain] = kitchen;
  assert.ok(kitchen.slice(0, 3).every((item) => item.dynamic_fields.choice_option === bundleA.dynamic_fields.choice_option));
  assert.ok(kitchen.slice(0, 3).every((item) => item.client_selected && item.is_optional));
  assert.equal(bundleA.dynamic_fields.choice_title, "Smart PDLC, ready to switch");
  assert.equal(plain.client_selected, false);
  assert.equal(plain.dynamic_fields.catalog_id, "ns15");
  assert.equal(plain.dynamic_fields.line_offering_id, "of-solar");
  // NS 15 on 10 sq ft at $15 with the same 10% the estimate gave the smart film (540 of 600).
  assert.equal(plain.line_price, 135);
  assert.match(plain.title_en, /^Solar film — NS 15$/);

  const stairs = items.filter((item) => item.dynamic_fields.choice_label === "Stairs");
  assert.equal(stairs.length, 2);
  assert.equal(stairs[1].dynamic_fields.same_price, true);
  assert.equal(stairs[1].line_price, stairs[0].line_price, "«та же цена»: dark mirror or NS 15 at one price");

  // The server keeps one whole option per group: picking NS 15 in the kitchen drops the bundle.
  const members = items.map((item, index) => ({ id: String(index), fields: item.dynamic_fields, selected: item.client_selected }));
  const picked = resolveChoiceSelection(members, [String(items.indexOf(plain))]);
  assert.equal(picked.get(String(items.indexOf(plain))), true);
  assert.equal(picked.get(String(items.indexOf(bundleA))), false);
  assert.equal(picked.get(String(items.indexOf(kitchen[1]))), false, "electrical leaves with the smart film");
  assert.equal(picked.get(String(items.indexOf(stairs[0]))), true, "the stairs keep their own pick");
});

test("the client's pick goes onto the windows: film, service, price; the only smart line drops the smart services", () => {
  const { context, order } = makeContext();
  const items: any[] = kpItems();
  context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } });
  items.forEach((item) => {
    if (item.dynamic_fields.choice_label === "Kitchen") item.client_selected = item.dynamic_fields.catalog_id === "ns15";
  });
  const notes = context.projectApplyClientLineChoices(order, items);
  assert.equal(notes.length, 1, "the stairs kept option A: nothing to change there");
  const k1 = order.measurements.rooms[0].windows[0];
  assert.equal(k1.catalogId, "ns15");
  assert.equal(k1.offeringId, "of-solar");
  assert.equal(k1.measureScope, "solar_film");
  assert.equal(k1.pricePerSqft, 15, "purchase, crew pay and the total follow the new film's service");
  assert.equal("offeringInstallerRate" in k1, false, "the smart service's cached installer rate no longer pays the plain film");
  assert.deepEqual([...order.excludedProjectDirections], ["smart_film"]);
  assert.equal(order.lineFilmOptionsChosenId["line-kitchen"], "ns15");
  assert.equal(context.reapproved.length, 1, "the approved estimate is re-approved with the client's choice");
  assert.match(order.timeline.at(-1).note, /Kitchen: Rolan PRO NS 15/);
  // A second run changes nothing: the choice is taken once.
  assert.equal(context.projectApplyClientLineChoices(order, items).length, 0);
});

test("«та же цена» keeps the window's price when the client picks the other film", () => {
  const { context, order } = makeContext();
  order.measurements.rooms[1].windows[0].pricePerSqft = 13.5;
  const items: any[] = kpItems();
  context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } });
  items.forEach((item) => {
    if (item.dynamic_fields.choice_label === "Stairs") item.client_selected = item.dynamic_fields.catalog_id === "ns15";
  });
  context.projectApplyClientLineChoices(order, items);
  const s1 = order.measurements.rooms[1].windows[0];
  assert.equal(s1.catalogId, "ns15");
  assert.equal(s1.pricePerSqft, 13.5);
  assert.equal(order.excludedProjectDirections, undefined);
});

test("the manager adds at most two options per group, only films some service sells", () => {
  const { context, order } = makeContext();
  context.projectLineOptionSet("o1", "line-stairs", "smart", "add");
  assert.equal(order.lineFilmOptions["line-stairs"].length, 1, "a plain line offers no smart film: it has no electrics to carry");
  context.projectLineOptionSet("o1", "line-stairs", "dark", "add");
  assert.deepEqual([...order.lineFilmOptions["line-stairs"].map((opt: any) => opt.catalogId)], ["ns15", "dark"]);
  context.projectLineOptionSet("o1", "line-stairs", "ns15", "samePrice");
  assert.equal(order.lineFilmOptions["line-stairs"][0].samePrice, false);
  context.projectLineOptionSet("o1", "line-stairs", "nope", "add");
  assert.equal(order.lineFilmOptions["line-stairs"].length, 2);
  context.projectLineOptionSet("o1", "line-stairs", "dark", "remove");
  context.projectLineOptionSet("o1", "line-stairs", "ns15", "remove");
  assert.equal(order.lineFilmOptions["line-stairs"], undefined);
  const html = context.projectLineOptionsHtml(order);
  assert.match(html, /Варианты по окнам — клиент выбирает в КП/);
  assert.match(html, /со всей электрикой/);
  assert.doesNotMatch(html, /#2563eb|#eff6ff/);
});

test("another smart film on the smart line carries its own electrics, so picking it keeps them", () => {
  const { context, order } = makeContext();
  order.lineFilmOptions = { "line-kitchen": [{ catalogId: "ns15" }, { catalogId: "smart2" }] };
  const items: any[] = kpItems();
  context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } });
  const kitchen = items.filter((item) => item.dynamic_fields.choice_label === "Kitchen");
  const optionC = kitchen.filter((item) => item.dynamic_fields.choice_option.endsWith(":c"));
  assert.equal(optionC.length, 3, "Smart Gray, electrical and zone");
  assert.equal(optionC[0].dynamic_fields.catalog_id, "smart2");
  assert.equal(optionC[0].dynamic_fields.choice_title, "Smart Gray, ready to switch");
  assert.deepEqual(optionC.slice(1).map((item) => item.dynamic_fields.smart_role), ["electric", "zone"]);
  assert.ok(optionC.every((item) => item.client_selected === false));
  const members = items.map((item, index) => ({ id: String(index), fields: item.dynamic_fields, selected: item.client_selected }));
  const picked = resolveChoiceSelection(members, [String(items.indexOf(optionC[0]))]);
  const total = items.reduce((sum, item, index) => sum + (picked.get(String(index)) !== false ? item.line_price : 0), 0);
  // Smart Gray at its service price: 10 sq ft × $60 × 0.9, + electrical 270 + zone 22.5 + stairs 270.
  assert.equal(total, 540 + 270 + 22.5 + 270, "the electrics stay in the client's total");
  items.forEach((item, index) => { item.client_selected = picked.get(String(index)) !== false; });
  context.projectApplyClientLineChoices(order, items);
  assert.equal(order.measurements.rooms[0].windows[0].catalogId, "smart2");
  assert.equal(order.excludedProjectDirections, undefined, "still smart: the smart services stay");
});

test("a service whose windows carry different films splits by film: each film gets options, the unfilmed windows keep the hint", () => {
  const { context, order } = makeContext();
  // Roger's solar windows: stairs on Silver 15, the living room on Dark Mirror, the balcony without film yet.
  order.measurements.rooms.push(
    { id: "r3", name: "Living room", windows: [{ id: "l1", catalogId: "dark", offeringId: "of-solar", measureScope: "solar_film", pricePerSqft: 15, area: 30 }] },
    { id: "r4", name: "Balcony", windows: [{ id: "b1", catalogId: "", offeringId: "of-solar", measureScope: "solar_film", pricePerSqft: 15, area: 5 }] },
  );
  const solar = order.measurements.rooms.slice(1).flatMap((room: any) => room.windows);
  context.projectLines = (o: any) => [
    { key: "line-kitchen", kind: "windows", name: "Smart", windows: o.measurements.rooms[0].windows, offeringId: "of-smart", direction: "smart_film", price: 600 },
    { key: "line-solar", kind: "windows", name: "Solar", windows: solar, offeringId: "of-solar", direction: "solar_film", price: 825 },
  ];
  order.lineFilmOptions = {};
  const groups = context.projectLineOptionWindowLines(order).map((line: any) => line.key);
  assert.deepEqual([...groups], ["line-kitchen", "line-solar~silver", "line-solar~dark", "line-solar~none"]);

  const html = context.projectLineOptionsHtml(order);
  assert.match(html, /<b>Stairs<\/b> · <span class="rp-lineopt-chip is-rec"><span class="rp-lineopt-letter">A<\/span>★ Silver 15 · \$300/);
  assert.match(html, /<b>Living room<\/b> · <span class="rp-lineopt-chip is-rec"><span class="rp-lineopt-letter">A<\/span>★ Dark Mirror · \$450/);
  assert.match(html, /<b>Balcony<\/b><div class="rp-dirwin-hint">Сначала выберите плёнку/);
  assert.doesNotMatch(html, /Stairs, Living room/, "the filmed windows no longer sit in the «choose a film» group");

  context.projectLineOptionSet("o1", "line-solar~silver", "ns15", "add");
  assert.deepEqual([...order.lineFilmOptions["line-solar~silver"].map((opt: any) => opt.catalogId)], ["ns15"]);

  // The КП holds one item for the whole service; the stairs move into an item of their own for the pick.
  const items: any[] = [
    { item_kind: "film", room_name: "Stairs, Living room, Balcony", title_en: "Solar film — Silver 15, Dark Mirror", line_price: 742.5, quantity: 55, service_code: "SOLAR_FILM",
      measurement_snapshot: { windows: [{ window_id: "s1", room_name: "Stairs", sqft: 20 }, { window_id: "l1", room_name: "Living room", sqft: 30 }, { window_id: "b1", room_name: "Balcony", sqft: 5 }] },
      dynamic_fields: { project_line_key: "line-solar", film_specs: [{ name: "Silver 15" }, { name: "Dark Mirror" }] } },
  ];
  context.premiumFilmSpecsList = (catalogs: any[]) => [...new Set(catalogs)].map((item: any) => ({ name: item.model }));
  assert.equal(context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } }), 1);
  const stairs = items.filter((item) => item.dynamic_fields.choice_label === "Stairs");
  assert.equal(stairs.length, 2, "Silver 15 as A, NS 15 as B");
  assert.deepEqual(stairs[0].measurement_snapshot.windows.map((entry: any) => entry.window_id), ["s1"]);
  // 742.5 is 90% of 825: the stairs' 300 of it is 270, and NS 15 gets the same 90%.
  assert.equal(stairs[0].line_price, 270);
  assert.equal(stairs[0].quantity, 20);
  assert.equal(stairs[0].title_en, "Solar film — Silver 15");
  assert.deepEqual(stairs[0].dynamic_fields.film_specs.map((spec: any) => spec.name), ["Silver 15"], "each half lists only its own film's specs");
  assert.equal(stairs[1].dynamic_fields.catalog_id, "ns15");
  assert.equal(stairs[1].line_price, 270);
  const rest = items[0];
  assert.equal(rest.dynamic_fields.choice_group, undefined, "the living room and balcony stay a plain line");
  assert.deepEqual(rest.measurement_snapshot.windows.map((entry: any) => entry.window_id), ["l1", "b1"]);
  assert.equal(rest.line_price, 472.5);
  assert.equal(rest.quantity, 35);
  assert.equal(rest.room_name, "Living room, Balcony");
  assert.equal(rest.title_en, "Solar film — Dark Mirror");
  assert.deepEqual(rest.dynamic_fields.film_specs.map((spec: any) => spec.name), ["Dark Mirror"]);
  assert.equal(items.reduce((sum, item) => sum + (item.client_selected === false ? 0 : item.line_price), 0), 742.5, "the total is unchanged");

  // The client's NS 15 goes onto the stairs only.
  stairs[0].client_selected = false;
  stairs[1].client_selected = true;
  assert.equal(context.projectApplyClientLineChoices(order, items).length, 1);
  assert.equal(order.measurements.rooms[1].windows[0].catalogId, "ns15");
  assert.equal(order.measurements.rooms[2].windows[0].catalogId, "dark");
  assert.equal(order.measurements.rooms[3].windows[0].catalogId, "");
  // The stairs keep their group after their film changed: the pick stays recorded, and the other groups are untouched.
  const after = context.projectLineOptionWindowLines(order).map((line: any) => line.key);
  assert.deepEqual([...after], ["line-kitchen", "line-solar~silver", "line-solar~dark", "line-solar~none"]);
  assert.match(context.projectLineOptionsHtml(order), /✓ Клиент выбрал: NS 15/);
  assert.equal(context.projectApplyClientLineChoices(order, items).length, 0, "the pick is taken once");
});

test("a pick that gives the windows another group's film keeps both groups and their options apart", () => {
  const { context, order } = makeContext();
  order.measurements.rooms.push({ id: "r3", name: "Living room", windows: [{ id: "l1", catalogId: "dark", offeringId: "of-solar", measureScope: "solar_film", pricePerSqft: 15, area: 30 }] });
  const solar = order.measurements.rooms.slice(1).flatMap((room: any) => room.windows);
  context.projectLines = (o: any) => [{ key: "line-solar", kind: "windows", name: "Solar", windows: solar, offeringId: "of-solar", direction: "solar_film", price: 750 }];
  order.lineFilmOptions = { "line-solar~silver": [{ catalogId: "dark" }], "line-solar~dark": [{ catalogId: "ns15" }] };
  const items: any[] = [
    { item_kind: "film", room_name: "Stairs, Living room", title_en: "Solar film — Silver 15, Dark Mirror", line_price: 750, quantity: 50, service_code: "SOLAR_FILM",
      measurement_snapshot: { windows: [{ window_id: "s1", room_name: "Stairs", sqft: 20 }, { window_id: "l1", room_name: "Living room", sqft: 30 }] },
      dynamic_fields: { project_line_key: "line-solar" } },
  ];
  assert.equal(context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } }), 2);
  items.forEach((item) => {
    if (item.dynamic_fields.choice_label === "Stairs") item.client_selected = item.dynamic_fields.catalog_id === "dark";
  });
  assert.equal(context.projectApplyClientLineChoices(order, items).length, 1);
  // Both now carry Dark Mirror, yet the stairs stay their own picked group and the living room keeps its NS 15 option.
  const lines = context.projectLineOptionWindowLines(order);
  assert.deepEqual([...lines.map((line: any) => line.key)], ["line-solar~silver", "line-solar~dark"]);
  assert.deepEqual([...context.projectLineOptions(order, "line-solar~dark").map((opt: any) => opt.catalogId)], ["ns15"]);
  assert.ok(order.lineFilmOptionsChosenAt["line-solar~silver"]);
  assert.equal(order.lineFilmOptionsChosenAt["line-solar~dark"], undefined);
});

test("the wizard's discount: percent or amount with its English line, counted after the promo", () => {
  const context: any = vm.createContext({ PREMIUM_OFFER_VIDEOS: { "security-break-in": "Break-in" } });
  vm.runInContext(`${block(legacy, "function premiumOfferClean(raw)", "/** The film the client reads")}`, context);
  vm.runInContext(`${block(legacy, "function premiumOfferClientTotal(", "\n}\n")}\n}`, context);
  vm.runInContext(`${block(stages, "function proposalOfferApply(", "function proposalVariantDraftOffer(")}`, context);
  let offer = context.proposalOfferApply({}, "discountKind", "percent");
  assert.equal(offer.discountPercent, 5);
  assert.equal(offer.discountLabel, "Your discount");
  offer = context.proposalOfferApply(offer, "discountValue", "80");
  assert.equal(offer.discountPercent, 5, "over 50% is refused");
  offer = context.proposalOfferApply(offer, "discountLabel", "Holiday discount");
  assert.deepEqual(JSON.parse(JSON.stringify(context.premiumOfferClean(offer))), { film: null, promoPerSqft: null, promoSmartPerSqft: null, days: null, until: null, includes: null, video: "", discountPercent: 5, discountAmount: null, discountLabel: "Holiday discount" });
  assert.equal(context.premiumOfferClientTotal(9685.24, { discount: 0, discount_percent: 5 }), 9200.98);
  assert.equal(context.premiumOfferClientTotal(2000, { discount: 400, discount_amount: 250 }), 1350);
  assert.equal(context.premiumOfferClean(context.proposalOfferApply(offer, "discountKind", "")), null, "no discount, nothing else: no offer");
});

test("a room can switch film while a second room waits, with the same volume discount on client and server", () => {
  const { context, order } = makeContext();
  const a = order.measurements.rooms[1].windows[0], b = { ...a, id: "s2" };
  order.measurements.rooms = [{ id: "a", name: "A", windows: [a] }, { id: "b", name: "B", windows: [b] }];
  context.projectLines = () => [{ key: "line-stairs", kind: "windows", windows: [a, b], offeringId: "of-solar", direction: "solar_film", price: 600 }];
  order.kpByRoom = true;
  order.lineFilmOptions = { [context.projectLineOptionWindowLines(order)[0].key]: [{ catalogId: "ns15", rate: 20 }] };
  const items: any[] = [{ ...kpItems()[3], quantity: 40, line_price: 600, measurement_snapshot: { windows: [
    { room_name: "A", window_id: a.id, sqft: 20 }, { room_name: "B", window_id: b.id, sqft: 20 },
  ] } }];
  assert.equal(context.projectLineOptionsApply(order, items, {}, { selections: { products: {} } }), 2);
  assert.equal(items.length, 5);
  const offer = normalizePromoOffer({ discount_percent: 10, area_discount: { full_sqft: 40 } });
  assert.equal(offerForSelection(offer, items)?.discount_percent, 10);
  for (const item of items) {
    const fields = item.dynamic_fields;
    item.client_selected = fields.choice_label === "A" ? fields.catalog_id === "ns15" : !!fields.deferred_room;
  }
  const picked = items.filter(item => item.client_selected);
  assert.equal(picked.length, 2);
  assert.equal(allRoomsDeferred(items), false);
  const selected = offerForSelection(offer, items);
  assert.equal(selected?.discount_percent, 5);
  const preview = clientScenarioTotal(picked, { active: true, area_discount: offer?.area_discount });
  assert.deepEqual(preview, { before: 400, discount: 20, after: 380 });
  assert.equal(promoSelectedTotal(preview.before, selected, true), preview.after);
  for (const item of items) item.client_selected = !!item.dynamic_fields.deferred_room;
  assert.equal(allRoomsDeferred(items), true);
});
