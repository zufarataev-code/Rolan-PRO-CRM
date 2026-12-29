/**
 * Owner, 2026-12-24: the promo price of a КП (features/proposals/promo-offer.ts) is the server's to apply.
 * The lines stay at the base price; the selected total the client approves and pays from is the lines less
 * the promo while it runs, and the base price after it ends. An unpaid standard deposit follows the total.
 */

import type { Prisma } from "@prisma/client";

import { calculatePercentDeposit, calculateSuggestedDeposit, customDepositLimit, residentialDepositLegalCapOn } from "@/features/payments/policy";
import { depositPercentFromMode } from "@/features/proposals/approval-policy";
import { offerForSelection, promoActive, promoSelectedTotal, proposalPromoOffer } from "@/features/proposals/promo-offer";

type Tx = Prisma.TransactionClient;

/** Subtotal (every line) and the selected total (ticked lines, less a running promo), saved on the КП. */
export async function recalculateProposalTotalsWithPromo(tx: Tx, proposalId: string, now = new Date()) {
  const [items, proposal] = await Promise.all([
    tx.proposalItem.findMany({ where: { proposal_id: proposalId }, select: { line_price: true, client_selected: true, dynamic_fields: true } }),
    tx.proposal.findUniqueOrThrow({
      where: { proposal_id: proposalId },
      select: { promo_offer: true, promo_accepted_at: true, sent_at: true, client_viewed_at: true },
    }),
  ]);
  const subtotal = items.reduce((sum, item) => sum + Number(item.line_price), 0);
  const baseSelected = items.reduce((sum, item) => sum + (item.client_selected ? Number(item.line_price) : 0), 0);
  // A line-by-line promo (solar film only, 2026-12-28) counts its dollars from the lines the client keeps.
  const offer = offerForSelection(proposalPromoOffer(proposal), items);
  const selectedTotal = promoSelectedTotal(baseSelected, offer, promoActive(offer, proposal, now));
  return tx.proposal.update({
    where: { proposal_id: proposalId },
    data: { subtotal_amount: subtotal, selected_total_amount: selectedTotal },
  });
}

/** An unpaid 10% / 50% / standard deposit follows the selected total; a custom amount stays as the manager set it. */
export async function syncUnpaidDepositToTotal(tx: Tx, proposal: { proposal_id: string; property_type: string | null }, selectedTotal: number) {
  const deposit = await tx.deposit.findUnique({
    where: { proposal_id: proposal.proposal_id },
    select: { deposit_id: true, status: true, payment_reference: true },
  });
  if (!deposit || deposit.status === "paid") return;
  const pickedPercent = depositPercentFromMode(deposit.payment_reference);
  if (pickedPercent === null && deposit.payment_reference && deposit.payment_reference !== "deposit50") return;
  const amount = pickedPercent !== null
    ? calculatePercentDeposit(selectedTotal, pickedPercent, proposal.property_type)
    : calculateSuggestedDeposit(selectedTotal, proposal.property_type);
  if (!(amount > 0)) return;
  await tx.deposit.update({
    where: { deposit_id: deposit.deposit_id },
    data: {
      amount,
      legal_cap_amount: proposal.property_type === "residential" && residentialDepositLegalCapOn() ? customDepositLimit(selectedTotal, proposal.property_type) : null,
    },
  });
}
