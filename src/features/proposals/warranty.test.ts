import assert from "node:assert/strict";
import test from "node:test";

import { proposalWarranty, warrantyBig, warrantyLine } from "./warranty";

// Owner, 2026-12-21: «второе коммерческое предложение с выбором другой плёнки, другое наполнение».
test("a second КП with a 2-year warranty shows 2 years; without one the page keeps its usual text", () => {
  const own = proposalWarranty({ warranty_years: 2, warranty_note: "Covers the film and the installation." });
  assert.deepEqual(own, { years: 2, note: "Covers the film and the installation." });
  assert.deepEqual(warrantyBig(own), { en: "2 years", ru: "2 года" });
  assert.equal(warrantyLine(own)?.en, "2-year warranty. Covers the film and the installation.");
  assert.equal(proposalWarranty({ warranty_years: null, warranty_note: null }), null);
  assert.equal(proposalWarranty(null), null);
  assert.equal(warrantyBig(null), null);
  assert.equal(warrantyLine(null), null);
});

test("the warranty takes whole years 1–25 only; a bad value falls back to the usual text", () => {
  assert.equal(proposalWarranty({ warranty_years: 0 }), null);
  assert.equal(proposalWarranty({ warranty_years: 30 }), null);
  assert.equal(proposalWarranty({ warranty_years: 2.5 }), null);
  assert.deepEqual(warrantyBig(proposalWarranty({ warranty_years: 1 })), { en: "1 year", ru: "1 год" });
  assert.deepEqual(warrantyBig(proposalWarranty({ warranty_years: 5 })), { en: "5 years", ru: "5 лет" });
});

test("a smart second КП with its own warranty never shows the usual 5-year text, on the page or in its PDF", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  (globalThis as any).React = React;
  const { ClientProposalView } = await import("../../components/client-proposal-view");
  const items = [
    { proposal_item_id: "film", client_selected: true, item_kind: "film", title_en: "Smart Film Installation — Smart film white", line_price: 4800, quantity: 120, unit_label: "sq ft", service_type: { service_code: "SMART_FILM" } },
    { proposal_item_id: "zone", client_selected: true, title_en: "Smart Film Zone Connection", line_price: 25 },
  ];
  const render = (warranty: unknown) => renderToStaticMarkup(React.createElement(ClientProposalView as any, { initialProposal: { status: "sent", items, warranty }, language: "en" }));
  const own = render(proposalWarranty({ warranty_years: 2, warranty_note: "Covers the film and the installation." }));
  assert.match(own, /2-year warranty\. Covers the film and the installation\./);
  assert.doesNotMatch(own, /5-year warranty/);
  assert.match(render(null), /5-year warranty/, "without its own warranty the КП keeps the usual text");
});

test("a decorative second КП shows its own serialized warranty in place of the film-dependent text", async () => {
  const React = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  (globalThis as any).React = React;
  const { ClientProposalView } = await import("../../components/client-proposal-view");
  const items = [
    { proposal_item_id: "film", client_selected: true, item_kind: "film", title_en: "Decorative frost film", line_price: 1200, quantity: 60, unit_label: "sq ft", service_type: { service_code: "DECORATIVE_FILM" } },
  ];
  // The page gets the proposal already serialized: { warranty: { years, note } }, not warranty_years.
  const render = (warranty: unknown) => renderToStaticMarkup(React.createElement(ClientProposalView as any, { initialProposal: { status: "sent", items, warranty }, language: "en" }));
  const own = render({ years: 2, note: "Covers the film and the installation." });
  assert.match(own, /2-year warranty\. Covers the film and the installation\./);
  assert.doesNotMatch(own, /Warranty depends on the film you choose/);
  assert.match(render(null), /Warranty depends on the film you choose/, "without its own warranty the usual text stays");
});
