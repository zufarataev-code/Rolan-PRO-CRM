import type { Prisma } from "@prisma/client";

import { PROPOSAL_STATUSES } from "@/features/proposals/api";

/**
 * Owner, 2026-12-18: «по одному проекту несколько коммерческих предложений» — e.g. the whole house with a
 * good discount, and the house without the facade at a higher rate. The options of one project share
 * `variant_group` (the main КП's proposal_id). Each option is a full КП with its own link and its own send; the client sees only
 * the one he was sent. A project runs one contract, so when the client approves one КП the others close.
 */

/** Statuses that mean the client (or the manager for him) already chose this option. */
export const VARIANT_CHOSEN_STATUSES: string[] = [
  PROPOSAL_STATUSES.AGREEMENT_SIGNED,
  PROPOSAL_STATUSES.APPROVED,
  PROPOSAL_STATUSES.EXPIRED,
];

export function variantGroupWhere(group: string): Prisma.ProposalWhereInput {
  return { OR: [{ variant_group: group }, { proposal_id: group }] };
}

/**
 * Locks the options of the proposal's group (if any) for the rest of the transaction, so two options
 * cannot be approved at the same moment. Returns the group and whether another option is already chosen.
 */
export async function lockVariantGroup(tx: Prisma.TransactionClient, proposalId: string) {
  const own = await tx.proposal.findUnique({ where: { proposal_id: proposalId }, select: { variant_group: true } });
  const group = own?.variant_group ?? null;
  if (!group) return { group: null, otherChosen: false };
  const members = await tx.$queryRaw<{ proposal_id: string; status: string }[]>`
    SELECT proposal_id::text AS proposal_id, status FROM proposals
    WHERE variant_group = ${group}::uuid OR proposal_id = ${group}::uuid
    ORDER BY proposal_id
    FOR UPDATE
  `;
  const otherChosen = members.some((row) => row.proposal_id !== proposalId && VARIANT_CHOSEN_STATUSES.includes(row.status));
  return { group, otherChosen };
}

/** After one option is approved, closes the other options of the project that are still open. */
export async function supersedeOtherVariants(tx: Prisma.TransactionClient, group: string | null, chosenProposalId: string) {
  if (!group) return 0;
  const closed = await tx.proposal.updateMany({
    where: {
      ...variantGroupWhere(group),
      proposal_id: { not: chosenProposalId },
      status: { notIn: [...VARIANT_CHOSEN_STATUSES, PROPOSAL_STATUSES.SUPERSEDED] },
    },
    data: { status: PROPOSAL_STATUSES.SUPERSEDED },
  });
  return closed.count;
}
