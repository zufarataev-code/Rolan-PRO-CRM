import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { proposalSizesHidden, textWithoutSizes, withoutSizes } from "./hide-sizes";
import { serializePublicProposal } from "./serializers";

// Owner, 2026-12-18: «Скрыть размеры в коммерческом предложении … пока они approve не дадут нам, мы размеры
// им не показываем». «Характеристика, защита, как работает, описание, общее количество скорфитов и цена.»

function proposal(overrides: Record<string, unknown> = {}) {
  return {
    proposal_id: "p1",
    proposal_code: "PRC-1",
    title: "ROLANPRO Proposal R-1",
    status: "sent",
    hide_sizes: true,
    currency: "USD",
    subtotal_amount: 1200,
    selected_total_amount: 1200,
    client: { client_id: "c1", name: "Client", email: "c@example.com" },
    proposal_items: [{
      proposal_item_id: "i1",
      item_kind: "film",
      room_name: "Living room",
      title_en: "Solar film — 3M Prestige 70 (40 × 70 in)",
      description_en: "2 openings · 38.9 sq ft",
      measurement_snapshot: { windows: [{
        window_id: "w1", window_name: "Left", width: 1016, height: 1778, width_in: 40, height_in: 70,
        quantity: 1, sqft: 19.44, panels: [{ width_in: 20, height_in: 70 }], panel_layout: "columns", glass_type: "Dual pane",
      }] },
      dynamic_fields: { materials: ["3M Prestige 70"], film_specs: [{ model: "Prestige 70", vlt: 69, tser: 50, uvBlock: 99 }] },
      quantity: 38.9,
      unit_label: "sq ft",
      line_price: 1200,
      client_selected: true,
      measurement: { room_name: "Living room", width: 1016, height: 1778, sqft: 19.44 },
      film: null,
      service_type: null,
    }],
    agreement: null,
    ...overrides,
  };
}

test("with the switch on, the client's page data carries no size, only sq ft, specs and price", () => {
  const view = serializePublicProposal(proposal());
  assert.equal(view.sizes_hidden, true);
  const json = JSON.stringify(view);
  for (const key of ["width", "height", "width_in", "height_in", "panels", "panel_layout"]) {
    assert.doesNotMatch(json, new RegExp(`"${key}":[^0]`), `${key} must not reach the client`);
  }
  assert.doesNotMatch(json, /40 × 70|1016|1778/);
  const item = view.items[0];
  assert.equal(item.measurement_snapshot.sqft, 38.9, "the line's total sq ft stays");
  // Owner, 2026-12-21: one glass's own sq ft gives its size away, so only the total is sent.
  assert.equal(item.measurement_snapshot.windows[0].sqft, undefined);
  assert.equal(item.measurement.sqft, 0);
  assert.equal(item.measurement_snapshot.windows[0].glass_type, "Dual pane");
  assert.equal(item.description_en, "2 openings · 38.9 sq ft", "total sq ft stays");
  assert.equal(item.line_price, 1200, "price stays");
  assert.equal(item.dynamic_fields.film_specs[0].vlt, 69, "film specs stay");
  assert.match(item.title_en, /Solar film — 3M Prestige 70/);
});

test("after the client approves, or with the switch off, the sizes are back", () => {
  for (const overrides of [{ status: "approved" }, { status: "agreement_signed" }, { hide_sizes: false }, { agreement: { signed_at: "2026-12-18" } }]) {
    const view = serializePublicProposal(proposal(overrides));
    assert.equal(view.sizes_hidden, false, JSON.stringify(overrides));
    assert.equal(view.items[0].measurement_snapshot.windows[0].width_in, 40);
    assert.equal(view.items[0].measurement.width, 1016);
  }
});

test("the size helpers keep everything else", () => {
  assert.equal(proposalSizesHidden({ hide_sizes: true, status: "draft" }), true);
  assert.equal(proposalSizesHidden({ status: "draft" }), false, "old КП keep their sizes");
  assert.deepEqual(withoutSizes({ a: 1, smart: { width_in: 3, zone: "A" } }), { a: 1, smart: { zone: "A" } });
  assert.equal(textWithoutSizes("Kitchen 1016x1778 mm · 12.4 sq ft"), "Kitchen · 12.4 sq ft");
  assert.equal(textWithoutSizes("Door 36\" × 80\""), "Door");
});

test("no size gets out through a text, and ordinary numbers stay", () => {
  const cases: Array<[string, string]> = [
    ["Office 40х70", "Office"],
    ["Office 40\" W × 70\" H", "Office"],
    ["Glass 40 1/2 x 70 3/8 in", "Glass"],
    ["Film 40 by 70 inches", "Film"],
    ["Door, width 36 in, height: 80\"", "Door"],
    ["Conference room, 2 × 300W power supply", "Conference room, 2 × 300W power supply"],
    ["1 x 300W unit · 658.9 sq ft", "1 x 300W unit · 658.9 sq ft"],
    ["Visit on 12/24 by 5 PM", "Visit on 12/24 by 5 PM"],
    ["Smart film, 3 visits, 110–120V AC", "Smart film, 3 visits, 110–120V AC"],
  ];
  for (const [text, expected] of cases) assert.equal(textWithoutSizes(text), expected, text);
  assert.deepEqual(withoutSizes({ id: "a-3x4", window_id: "3x4", note: "Left 40x70" }), { id: "a-3x4", window_id: "3x4", note: "Left" });
});

test("the КП window has the switch, and the project's choice goes into every published version", () => {
  const stages = readFileSync("private/legacy/production-stages.js", "utf8");
  const cloud = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");
  assert.match(stages, /Скрыть размеры в КП/);
  assert.match(stages, /proposalWizardSizesToggle\(o, prop\)/);
  assert.match(stages, /\/api\/v1\/legacy-crm\/proposals\/sizes/);
  assert.match(cloud, /hide_sizes: order\.kpHideSizes/);
  const publish = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
  // Owner's «Да» (2026-12-18): a new КП starts with the sizes hidden unless the project's switch is off.
  assert.match(publish, /hide_sizes: snapshot\.hideSizes !== false/);
  assert.doesNotMatch(publish, /hide_sizes: snapshot\.hideSizes === true/);
  assert.match(publish, /hide_sizes: result\.hide_sizes/);
  // The switch in the КП window follows what the server saved.
  assert.match(cloud, /sizesOrder\.kpHideSizes = payload\.data\.proposal\.hide_sizes/);
});

test("the sizes switch belongs to the CRM project's current manager, not whoever published the КП", () => {
  const publish = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
  const body = publish.slice(publish.indexOf("export async function setLegacyProposalHideSizes"));
  assert.match(body, /assigned\.project ->> 'managerId'/);
  assert.match(body, /scope\?\.orderExists \? scope\.managerId : proposal\.deal\.assigned_manager_id/);
  assert.match(body, /testingMode/);
});
