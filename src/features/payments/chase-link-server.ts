import { Prisma } from "@prisma/client";

import { normalizeChasePaymentLink } from "@/features/payments/chase-link";
import { calculatePaymentAmount, PAYMENT_METHODS } from "@/features/payments/policy";
import { chaseLinkReady, depositBaseAmount } from "@/features/payments/public-options";
import { getRecordManagerScope } from "@/features/sales/access";
import { prisma } from "@/lib/db";

type SessionLike = {
  user: { user_id: string; legacy_user_ids?: string[] };
  roles?: string[];
};

const PROPOSAL_TOKEN = /^pp_[a-z0-9]+$/i;

export class ChaseLinkError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const proposalSelect = {
  proposal_id: true,
  selected_total_amount: true,
  property_type: true,
  deal: { select: { legacy_order_id: true, assigned_manager_id: true } },
  deposit: {
    select: {
      deposit_id: true,
      amount: true,
      payment_reference: true,
      status: true,
      chase_payment_link: true,
      chase_payment_amount: true,
      chase_link_set_at: true,
    },
  },
} satisfies Prisma.ProposalSelect;

type ProposalRow = Prisma.ProposalGetPayload<{ select: typeof proposalSelect }>;

function cleanToken(raw: unknown) {
  const token = typeof raw === "string" ? raw.trim().slice(0, 120) : "";
  if (!PROPOSAL_TOKEN.test(token)) throw new ChaseLinkError("КП не найдено. Откройте проект заново.", 404);
  return token;
}

/** Owner always; a manager only on his own project, unless «Режим наладки» is on. */
async function assertCanEdit(session: SessionLike, proposal: ProposalRow) {
  const managerId = session.roles ? getRecordManagerScope({ user: session.user, roles: session.roles }) : undefined;
  if (!managerId) return;
  const orderId = proposal.deal?.legacy_order_id ?? null;
  const [scope] = await prisma.$queryRaw<{ managerId: string | null; testingMode: boolean | null }[]>`
    SELECT (
             SELECT project ->> 'managerId' FROM jsonb_array_elements(payload -> 'orders') AS orders(project)
             WHERE project ->> 'id' = ${orderId} LIMIT 1
           ) AS "managerId",
           payload #>> '{settings,testingMode,on}' = 'true' AS "testingMode"
    FROM legacy_workspaces WHERE workspace_id = 'primary'
  `;
  if (scope?.testingMode) return;
  const responsible = scope?.managerId ?? proposal.deal?.assigned_manager_id ?? null;
  const mine = [managerId, ...(session.user.legacy_user_ids || [])];
  if (!responsible || !mine.includes(responsible)) {
    throw new ChaseLinkError("Ссылку Chase может менять владелец или ответственный менеджер проекта.", 403);
  }
}

function describe(proposal: ProposalRow) {
  const base = depositBaseAmount(proposal);
  const payable = calculatePaymentAmount(base, PAYMENT_METHODS.CHASE_LINK);
  const deposit = proposal.deposit;
  const linkAmount = deposit?.chase_payment_amount == null ? null : Number(deposit.chase_payment_amount);
  return {
    base_amount: payable.base_amount,
    fee_percent: payable.fee_percent,
    processing_fee: payable.processing_fee,
    /** The sum the manager must type into Chase when he makes the link. */
    payable_amount: payable.payable_amount,
    deposit_status: deposit?.status ?? null,
    chase_payment_link: deposit?.chase_payment_link ?? null,
    chase_payment_amount: linkAmount,
    chase_link_set_at: deposit?.chase_link_set_at ?? null,
    /** False when the deposit changed after the link was made: the client then doesn't see it. */
    ready: chaseLinkReady(deposit?.chase_payment_link, deposit?.chase_payment_amount, payable.payable_amount),
  };
}

async function loadProposal(token: string) {
  const proposal = await prisma.proposal.findUnique({ where: { access_token: token }, select: proposalSelect });
  if (!proposal) throw new ChaseLinkError("КП не найдено. Откройте проект заново.", 404);
  return proposal;
}

export async function getProposalChaseLinkState(session: SessionLike, rawToken: unknown) {
  const proposal = await loadProposal(cleanToken(rawToken));
  await assertCanEdit(session, proposal);
  return describe(proposal);
}

/** Saves (or with url null, removes) the Chase link for today's exact deposit + card fee. */
export async function saveProposalChaseLink(session: SessionLike, input: { token?: unknown; url?: unknown }) {
  const token = cleanToken(input.token);
  const removing = input.url === null || input.url === "";
  const checked = removing ? null : normalizeChasePaymentLink(input.url);
  if (checked && !checked.ok) throw new ChaseLinkError(checked.error);

  const proposal = await loadProposal(token);
  await assertCanEdit(session, proposal);
  if (proposal.deposit?.status === "paid") throw new ChaseLinkError("Аванс по этому КП уже оплачен.", 409);

  const state = describe(proposal);
  if (!removing && state.payable_amount <= 0) throw new ChaseLinkError("Сначала укажите сумму аванса в КП.", 409);
  const now = new Date();
  const values = removing
    ? { chase_payment_link: null, chase_payment_amount: null, chase_link_set_at: null }
    : { chase_payment_link: checked!.ok ? checked!.url : null, chase_payment_amount: state.payable_amount, chase_link_set_at: now };

  await prisma.$transaction(async (tx) => {
    await tx.deposit.upsert({
      where: { proposal_id: proposal.proposal_id },
      update: values,
      create: {
        proposal_id: proposal.proposal_id,
        amount: state.base_amount,
        status: "pending",
        legal_cap_amount: proposal.property_type === "residential" ? state.base_amount : null,
        ...values,
      },
    });
    await tx.proposalEvent.create({
      data: {
        proposal_id: proposal.proposal_id,
        actor_type: "manager",
        actor_user_id: session.user.user_id,
        event_key: removing ? "payment.chase_link_removed" : "payment.chase_link_set",
        message: removing
          ? "Chase payment link removed from the proposal."
          : `Chase payment link set for $${state.payable_amount.toFixed(2)} (deposit $${state.base_amount.toFixed(2)} + ${state.fee_percent}% card fee).`,
        metadata: { base_amount: state.base_amount, payable_amount: state.payable_amount, fee_percent: state.fee_percent },
      },
    });
  });

  return getProposalChaseLinkState(session, token);
}
