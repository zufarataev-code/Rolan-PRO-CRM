import assert from "node:assert/strict";
import test from "node:test";

import { choiceOptionKey, pickChoiceOption, resolveChoiceSelection } from "./choice-groups";

// Roger's house (test copy): the kitchen window is smart (four lines) or NS 15; the stairs are Silver or NS 15.
const kitchen = (option: string, id: string) => ({ id, selected: option === "smart", fields: { choice_group: "film_variant:kitchen", choice_option: option, choice_label: "Kitchen window" } });
const lines = [
  kitchen("smart", "k-film"),
  kitchen("smart", "k-electric"),
  kitchen("smart", "k-zone"),
  kitchen("smart", "k-switch"),
  kitchen("ns15", "k-ns15"),
  { id: "s-silver", selected: true, fields: { choice_group: "film_variant:stairs" } },
  { id: "s-ns15", selected: false, fields: { choice_group: "film_variant:stairs" } },
  { id: "sp70", selected: true, fields: {} },
];

test("the smart option's four lines are picked and dropped together", () => {
  const start = resolveChoiceSelection(lines);
  assert.deepEqual(["k-film", "k-electric", "k-zone", "k-switch"].map((id) => start.get(id)), [true, true, true, true]);
  assert.equal(start.get("k-ns15"), false);
  const ns = resolveChoiceSelection(lines, ["k-ns15"]);
  assert.deepEqual(["k-film", "k-electric", "k-zone", "k-switch", "k-ns15"].map((id) => ns.get(id)), [false, false, false, false, true]);
  // Another room is not touched by the kitchen pick, and a line outside any group is not in the result.
  assert.equal(ns.get("s-silver"), true);
  assert.equal(ns.has("sp70"), false);
});

test("a tap on any line of a bundle picks the whole bundle", () => {
  const picked = resolveChoiceSelection(lines.map((line) => ({ ...line, selected: line.id === "k-ns15" || line.selected && !line.id.startsWith("k-") })), ["k-zone"]);
  assert.equal(picked.get("k-film"), true);
  assert.equal(picked.get("k-switch"), true);
  assert.equal(picked.get("k-ns15"), false);
});

test("with nothing picked the recommended (first) option comes back, one per group", () => {
  const none = resolveChoiceSelection(lines.map((line) => ({ ...line, selected: false })));
  assert.equal(none.get("k-film"), true);
  assert.equal(none.get("s-silver"), true);
  assert.equal(none.get("s-ns15"), false);
});

test("film variants without choice_option stay one line per option, as before", () => {
  assert.equal(choiceOptionKey({ id: "s-silver", fields: { choice_group: "film_variant" } }), "line:s-silver");
  const result = resolveChoiceSelection(lines, ["s-ns15"]);
  assert.equal(result.get("s-ns15"), true);
  assert.equal(result.get("s-silver"), false);
});

test("the client's page follows the same rule", () => {
  const items = lines.map((line) => ({ proposal_item_id: line.id, client_selected: line.selected, dynamic_fields: line.fields }));
  const after = pickChoiceOption(items, "k-ns15");
  assert.deepEqual(after.filter((item) => item.client_selected).map((item) => item.proposal_item_id), ["k-ns15", "s-silver", "sp70"]);
  const back = pickChoiceOption(after, "k-electric");
  assert.deepEqual(back.filter((item) => item.client_selected).map((item) => item.proposal_item_id), ["k-film", "k-electric", "k-zone", "k-switch", "s-silver", "sp70"]);
});
