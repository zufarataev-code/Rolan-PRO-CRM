import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

// Owner, 2026-12-28 (Roger's project): the measurer puts one film on each window, the КП offers
// options per group of windows, and the client's pick goes onto the windows by itself. Before this,
// the pick came into the project only when someone opened it.
const stages = readFileSync("private/legacy/production-stages.js", "utf8");
const legacy = readFileSync("private/legacy/rolanpro-crm-cloud.html", "utf8");

function block(source: string, start: string, end: string) {
  const from = source.indexOf(start);
  const to = source.indexOf(end, from);
  assert.ok(from > 0 && to > from, `block ${start}`);
  return source.slice(from, to);
}

const sweepSource = block(stages, "function projectLinePicksPending(", "\n// Owner, 2026-12-18: several КП options");

function makeContext(orders: any[], proposals: Record<string, any>) {
  const calls: string[] = [];
  const context: any = vm.createContext({
    db: { orders },
    state: {},
    fetch: () => Promise.resolve(),
    console,
    currentUser: () => ({ id: "u1", role: "manager" }),
    orderUserCanSeeMoney: (o: any) => o.id !== "hidden",
    getPremiumProposalByOrder: (id: string) => proposals[id] || null,
    projectLineOptions: (o: any, key: string) => o.lineFilmOptions?.[key] || [],
    premiumSyncClientProposal: (id: string, opts: any) => calls.push(`sync:${id}:${opts?.background === true}`),
    premiumApplyClientOptions: (id: string, opts: any) => calls.push(`apply:${id}:${opts?.quiet === true}`),
    setTimeout: () => 0,
    setInterval: () => 1,
  });
  vm.runInContext(sweepSource, context);
  return { context, calls };
}

test("a КП that waits on the client is read quietly; an accepted one with a pick still pending is applied", () => {
  const orders = [
    { id: "sent", status: "proposal_sent" },
    { id: "viewed", status: "proposal_sent" },
    { id: "accepted-pending", status: "proposal_accepted", lineFilmOptions: { "line-solar~silver": [{ catalogId: "ns15" }] } },
    { id: "accepted-picked", status: "proposal_accepted", lineFilmOptions: { "line-solar~silver": [{ catalogId: "ns15" }] }, lineFilmOptionsChosenAt: { "line-solar~silver": "2026-12-28T20:00:00Z" } },
    { id: "accepted-no-options", status: "proposal_accepted" },
    { id: "installing", status: "installation_scheduled", lineFilmOptions: { "line-solar~silver": [{ catalogId: "ns15" }] } },
    { id: "draft", status: "measurement_done" },
    { id: "unpublished", status: "proposal_sent" },
    { id: "hidden", status: "proposal_sent" },
  ];
  const proposals: Record<string, any> = {
    sent: { status: "Sent", canonicalProposalId: "p1" },
    viewed: { status: "Viewed", canonicalProposalId: "p2" },
    "accepted-pending": { status: "Accepted", canonicalProposalId: "p3" },
    "accepted-picked": { status: "Accepted", canonicalProposalId: "p4" },
    "accepted-no-options": { status: "Accepted", canonicalProposalId: "p5" },
    installing: { status: "Accepted", canonicalProposalId: "p6" },
    draft: { status: "Draft", canonicalProposalId: "p7" },
    unpublished: { status: "Sent" },
    hidden: { status: "Sent", canonicalProposalId: "p9" },
  };
  const { context, calls } = makeContext(orders, proposals);
  const due = context.premiumClientChoiceSweepOrders(orders).map((o: any) => o.id);
  assert.deepEqual(due, ["sent", "viewed", "accepted-pending", "hidden"]);

  assert.equal(context.premiumClientChoiceSweep(1_000_000), 3, "a project whose money the user cannot see is left out");
  assert.deepEqual(calls, ["sync:sent:true", "sync:viewed:true", "apply:accepted-pending:true"]);

  // The accepted project is asked again only after ten minutes; the waiting КП every round.
  calls.length = 0;
  context.premiumClientChoiceSweep(1_000_000 + 5 * 60000);
  assert.deepEqual(calls, ["sync:sent:true", "sync:viewed:true"]);
  calls.length = 0;
  context.premiumClientChoiceSweep(1_000_000 + 11 * 60000);
  assert.deepEqual(calls, ["sync:sent:true", "sync:viewed:true", "apply:accepted-pending:true"]);
});

test("the check starts with the CRM and redraws quietly, so an open form keeps its edits", () => {
  assert.match(legacy, /if \(typeof premiumClientChoiceStartSweep === 'function'\) premiumClientChoiceStartSweep\(\);/);
  const { context } = makeContext([], {});
  context.premiumClientChoiceStartSweep();
  assert.equal(context.state._kpClientChoiceSweep, 1);

  const sync = block(stages, "function premiumSyncClientProposal(", "\n}\n");
  assert.match(sync, /premiumApplyServerProposalState\(oid, server, requestedId, \{ background \}\)/);
  const applyState = block(stages, "function premiumApplyServerProposalState(", "\n  return changed;");
  assert.match(applyState, /if \(changed\) \{ save\(\); if \(background && typeof renderBackground === 'function'\) renderBackground\(\); else render\(\); \}/);
  // The signature found by the check accepts the КП, and the acceptance brings the pick onto the windows.
  assert.match(applyState, /changeStatus\(oid, 'proposal_accepted', null, \{[^}]*proposalSignedOnline: true/);
  assert.match(legacy, /setTimeout\(\(\) => premiumApplyClientOptions\(order\.id, \{ quiet: true \}\), 0\)/);
  const apply = block(stages, "async function premiumApplyClientOptions(", "\n}\n");
  assert.match(apply, /projectApplyClientLineChoices\(fresh, items\)/);
  assert.match(apply, /if \(quiet && typeof renderBackground === 'function'\) renderBackground\(\); else render\(\);/);
});
