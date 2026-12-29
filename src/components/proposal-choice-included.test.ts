import assert from "node:assert/strict";
import test from "node:test";
import { includedNames } from "./proposal-choice-groups";

// Owner, 2026-12-28: the block's own name already says the switch and the voice control, so the kitchen card
// does not say them a second time as «Included: …»; a $0 line no paid line names still shows.
test("a $0 line a paid line already names is not repeated", () => {
  const lines = [
    { title: "Smart film installation", amount: 2757.95 },
    { title: "Smart power block with voice control and wall switch", amount: 500 },
    { title: "Wall switch", amount: 0 },
    { title: "Voice control", amount: 0 },
  ];
  assert.deepEqual(includedNames(lines), []);
});

test("a $0 line no paid line names stays as included", () => {
  assert.deepEqual(includedNames([{ title: "Smart film installation", amount: 2757.95 }, { title: "Remote control", amount: 0 }]), ["Remote control"]);
});
