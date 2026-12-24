import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { visitTimePassed } from "@/components/public-visit-card";

const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const card = readFileSync("src/components/public-visit-card.tsx", "utf8");

function body(name: string) {
  const start = stages.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  return stages.slice(start, stages.indexOf("\n}\n", start));
}

test("a visit whose time has passed is not shown on the КП page", () => {
  const now = Date.parse("2026-12-24T20:00:00Z");
  assert.equal(visitTimePassed({ at: "2026-12-23T17:00:00Z", locked: null }, now), true);
  assert.equal(visitTimePassed({ at: "2026-12-26T17:00:00Z", locked: "started" }, now), true);
  assert.equal(visitTimePassed({ at: "2026-12-26T17:00:00Z", locked: null }, now), false);
  assert.equal(visitTimePassed({ at: "2026-12-26T17:00:00Z", locked: "en_route" }, now), false);
  assert.match(card, /if \(!standalone && visitTimePassed\(visit\)\) return null;/);
});

test("the КП window keeps its scroll and field changes wait for the press and the typing to end", () => {
  const open = body("openProposalWizard");
  assert.match(open, /proposalWizardScrollSnapshot\(\)/);
  assert.match(open, /proposalWizardScrollRestore\(scroll\)/);
  for (const name of ["proposalOfferEditSet", "proposalVariantDraftOffer", "proposalVariantDraftSet", "proposalVariantDraftRoom", "proposalVariantDraftLine"]) {
    assert.match(body(name), /proposalWizardRefresh\(oid, 'send'\)/, name);
    assert.doesNotMatch(body(name), /openProposalWizard\(oid, 'send'\)/, name);
  }
  const run = body("proposalWizardRefreshRun");
  assert.match(run, /__rpKpPointerDown\) \|\| proposalWizardFieldFocused\(\)/);
  assert.match(body("proposalWizardRefresh"), /proposalWizardWatchPointer\(\)/);
});
