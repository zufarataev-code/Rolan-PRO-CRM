import assert from "node:assert/strict";
import test from "node:test";
import { prepareServiceSolutions, serviceSolutionsForViewer, slidePanelTier } from "./service-solutions";

// Owner, 2026-12-21: a slide window or door is priced by its number of panels
// («2-200-4-400-5-1000»); the crew pay and the tape/relay cost come from the same row.
const slide = {
  id: "slide", name: "Slide door", direction: "smart", unit: "piece", pricePerSqft: 0, installerRatePerSqft: 0,
  pricedByPanels: true,
  panelTiers: { "2": { price: 200, pay: 50, material: 60 }, "4": { price: 400 } },
};

function project(extra: any[] = []): any {
  return {
    settings: { catalog: [], serviceOfferings: [structuredClone(slide)] },
    users: [{ id: "installer", role: "installer" }],
    orders: [{ id: "o", serviceType: "smart_film", extraServices: extra }],
  };
}

const slideLine = (panels: number, unitPrice?: number) => ({
  id: `l${panels}`, type: "offering", serviceType: "smart_film", offeringId: "slide", qty: 3,
  smartAuto: true, smartRole: "slide", smartPanels: panels, ...(unitPrice === undefined ? {} : { unitPrice }),
});

test("the panel row gives the price, pay and material; an empty row falls back", () => {
  assert.deepEqual(slidePanelTier(slide, 2), { price: 200, pay: 50, material: 60 });
  assert.deepEqual(slidePanelTier(slide, 4), { price: 400, pay: 0, material: null });
  assert.deepEqual(slidePanelTier(slide, 3), { price: 0, pay: 0, material: null });
  assert.equal(slidePanelTier(slide, 1), null);
  assert.equal(slidePanelTier(slide, 7), null);
});

for (const owner of [true, false]) {
  test(`a new slide line keeps its panel row through the save (${owner ? "owner" : "manager"})`, () => {
    const current = project();
    const next = project([slideLine(2)]);
    assert.equal(prepareServiceSolutions(current, next, owner), null);
    const line = next.orders[0].extraServices[0];
    assert.equal(line.unitPrice, 200);
    assert.equal(line.price, 600);
    assert.equal(line.offeringInstallerRate, 50);
    assert.equal(line.offeringMaterialCost, 60);
  });
}

test("a manager saving from the redacted view still gets the stored pay and material", () => {
  const current = project();
  const next: any = serviceSolutionsForViewer(current, false);
  next.orders[0].extraServices.push(slideLine(2));
  assert.equal(prepareServiceSolutions(current, next, false), null);
  const line = next.orders[0].extraServices[0];
  assert.equal(line.offeringInstallerRate, 50);
  assert.equal(line.offeringMaterialCost, 60);
  assert.deepEqual(next.settings.serviceOfferings[0].panelTiers["2"], { price: 200, pay: 50, material: 60 });
});

test("changing the panels re-reads the row; a manager cannot type the pay", () => {
  const saved = project([{ ...slideLine(2, 200), price: 600, unit: "piece", unitLabel: "", offeringInstallerRate: 50, offeringMaterialCost: 60 }]);
  const moved = structuredClone(saved);
  Object.assign(moved.orders[0].extraServices[0], { smartPanels: 4, unitPrice: 400 });
  assert.equal(prepareServiceSolutions(saved, moved, false), null);
  const line = moved.orders[0].extraServices[0];
  assert.equal(line.offeringInstallerRate, 0);
  assert.equal(line.offeringMaterialCost, undefined);
  const forged = structuredClone(saved);
  Object.assign(forged.orders[0].extraServices[0], { offeringInstallerRate: 999, offeringMaterialCost: 1 });
  assert.equal(prepareServiceSolutions(saved, forged, false), null);
  assert.equal(forged.orders[0].extraServices[0].offeringInstallerRate, 50);
  assert.equal(forged.orders[0].extraServices[0].offeringMaterialCost, 60);
});

test("a manager sees the client price of a panel row, not its pay or material", () => {
  const view: any = serviceSolutionsForViewer(project(), false);
  assert.deepEqual(view.settings.serviceOfferings[0].panelTiers, { "2": { price: 200 }, "4": { price: 400 } });
  const own: any = serviceSolutionsForViewer(project(), true);
  assert.deepEqual(own.settings.serviceOfferings[0].panelTiers["2"], { price: 200, pay: 50, material: 60 });
});

test("the panel table only takes 2–6 panels and non-negative numbers", () => {
  const bad = (panelTiers: unknown) => {
    const next = project();
    next.settings.serviceOfferings[0].panelTiers = panelTiers;
    return prepareServiceSolutions(project(), next, true);
  };
  assert.equal(bad({ "3": { price: 300, pay: 75 } }), null);
  assert.notEqual(bad({ "7": { price: 1 } }), null);
  assert.notEqual(bad({ "2": { price: -1 } }), null);
  assert.notEqual(bad({ "2": { discount: 5 } }), null);
  assert.notEqual(bad([1, 2]), null);
});
