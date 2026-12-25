import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { DEPOSIT_PERCENT_MODES } from "@/features/proposals/approval-policy";
import { syncUnpaidDepositToTotal } from "@/features/proposals/promo-totals";

// Codex review of PR 953 (promo price with a deadline). TEST DATA ONLY.
const service = readFileSync("src/features/proposals/service.ts", "utf8");
const publish = readFileSync("src/features/legacy-crm/publish-proposal.ts", "utf8");
const body = (src: string, name: string) => {
  const start = src.indexOf(`export async function ${name}(`);
  assert.ok(start >= 0, name);
  return src.slice(start, src.indexOf("\n}\n", start));
};

function fakeTx(deposit: Record<string, unknown> | null) {
  const updates: Record<string, unknown>[] = [];
  const tx = {
    deposit: {
      findUnique: async () => deposit,
      update: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); return data; },
    },
  };
  return { tx: tx as never, updates };
}

test("«КП принято» after the promo ended: the unpaid 50% deposit follows the regular total", async () => {
  const approve = body(service, "approveProposal");
  assert.match(approve, /const totals = await recalculateProposalTotals\(tx, proposalId\);/);
  assert.match(approve, /syncUnpaidDepositToTotal\(tx, \{ proposal_id: proposalId, property_type: proposal\.property_type \}, Number\(totals\.selected_total_amount\)\)/);
  assert.match(approve, /property_type: true/);

  // $10,000 КП: the deposit was $3,000 at the $6,000 promo total; approved at $10,000 it becomes $5,000.
  const { tx, updates } = fakeTx({ deposit_id: "d1", status: "pending", payment_reference: DEPOSIT_PERCENT_MODES[50] });
  await syncUnpaidDepositToTotal(tx, { proposal_id: "p1", property_type: "commercial" }, 10000);
  assert.equal(updates.length, 1);
  assert.equal(updates[0].amount, 5000);

  // A paid deposit is never touched.
  const paid = fakeTx({ deposit_id: "d1", status: "paid", payment_reference: DEPOSIT_PERCENT_MODES[50] });
  await syncUnpaidDepositToTotal(paid.tx, { proposal_id: "p1", property_type: "commercial" }, 10000);
  assert.equal(paid.updates.length, 0);
});

test("the client signs while the manager changes the promo: the write itself refuses an accepted КП", () => {
  const offer = body(publish, "setLegacyProposalOffer");
  assert.doesNotMatch(offer, /tx\.proposal\.update\(/, "no unconditional write of the offer");
  assert.match(offer, /tx\.proposal\.updateMany\(\{\s*where: \{ proposal_id: proposal\.proposal_id, status: \{ notIn: \[\.\.\.OFFER_LOCKED_STATUSES\] \}, promo_accepted_at: null \}/);
  assert.match(offer, /if \(changed\.count !== 1\) throw new Error\(OFFER_LOCKED_MESSAGE\);/);
  // The totals and the deposit are recalculated only after the guarded write succeeded.
  assert.ok(offer.indexOf("changed.count !== 1") < offer.indexOf("recalculateProposalTotalsWithPromo"));
  assert.match(publish, /const OFFER_LOCKED_STATUSES = \["agreement_signed", "approved", "finalized", "expired", "superseded"\] as const;/);
});
