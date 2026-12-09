import { calculatePaymentAmount, calculateSuggestedDeposit, customDepositLimit, isPaymentMethod, LEGACY_PAYMENT_SYSTEM_FEE_PERCENTS, PAYMENT_METHODS, PAYMENT_SYSTEM_FEE_PERCENT, type PaymentMethod } from "@/features/payments/policy";
import { createStripeDepositCheckout, isStripeCheckoutConfigured } from "@/features/payments/stripe-checkout";
import { prisma } from "@/lib/db";

function money(value: { toString(): string } | null | undefined) {
  return value ? Number(value.toString()) : 0;
}

/**
 * Zelle and bank details: the server env when set, else what the owner entered in
 * the CRM («Настройки → Оплата из КП»), so the client page never says «not
 * configured» while the CRM has the details (Owner, 2026-10-24).
 */
async function protectedPaymentInstructions() {
  const envZelle = process.env.ROLANPRO_ZELLE_RECIPIENT?.trim() || null;
  const envBank = process.env.ROLANPRO_BANK_TRANSFER_INSTRUCTIONS?.trim() || null;
  if (envZelle && envBank) return { zelle_recipient: envZelle, bank_transfer_instructions: envBank };
  let crm: Record<string, unknown> = {};
  try {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true } });
    const settings = asRecord(asRecord(workspace?.payload)?.settings);
    crm = asRecord(settings?.clientPayments) ?? {};
  } catch {
    crm = {};
  }
  return paymentInstructionsFromSettings(crm, { zelle: envZelle, bank: envBank });
}

export function paymentInstructionsFromSettings(crm: Record<string, unknown>, env: { zelle: string | null; bank: string | null }) {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const recipient = text(crm.zelleRecipient);
  const name = text(crm.zelleRecipientName);
  const zelleOn = crm.zelleEnabled !== false;
  return {
    zelle_recipient: env.zelle || (zelleOn && recipient ? (name ? `${recipient} (${name})` : recipient) : null),
    // The CRM settings field is «Банковский перевод» (achInstructions).
    bank_transfer_instructions: env.bank || text(crm.bankTransferInstructions) || (crm.achEnabled !== false ? text(crm.achInstructions) : "") || null,
  };
}

function asRecord(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

type DepositBaseInput = {
  selected_total_amount: { toString(): string } | null;
  property_type: string | null;
  deposit: { amount: { toString(): string } | null; payment_reference: string | null; status: string } | null;
};

/** The deposit the client owes now, before any card fee (one rule for Zelle, Stripe and Chase). */
export function depositBaseAmount(proposal: DepositBaseInput) {
  const suggested = calculateSuggestedDeposit(money(proposal.selected_total_amount), proposal.property_type);
  if (proposal.deposit?.payment_reference === "custom" && proposal.deposit.status !== "paid") {
    return Math.min(money(proposal.deposit.amount), customDepositLimit(money(proposal.selected_total_amount), proposal.property_type));
  }
  return proposal.deposit ? money(proposal.deposit.amount) : suggested;
}

/**
 * A Chase link is offered only while it was made for exactly today's amount
 * (deposit + card fee): a changed deposit never sends the client to a link
 * for the old sum.
 */
export function chaseLinkReady(link: string | null | undefined, linkAmount: { toString(): string } | null | undefined, payableAmount: number) {
  return Boolean(link) && Math.abs(money(linkAmount) - payableAmount) < 0.005;
}

function isVerifiedFeeAwareCheckout(
  eventMetadata: unknown,
  depositId: string | undefined,
  payableAmount: number,
) {
  if (!depositId) return false;
  const metadata = asRecord(eventMetadata);
  if (!metadata) return false;

  return (
    metadata.deposit_id === depositId &&
    [PAYMENT_SYSTEM_FEE_PERCENT, ...LEGACY_PAYMENT_SYSTEM_FEE_PERCENTS].includes(Number(metadata.fee_percent)) &&
    Number(metadata.payable_amount) === payableAmount &&
    typeof metadata.checkout_session_id === "string" &&
    metadata.checkout_session_id.length > 0
  );
}

export async function getPublicPaymentOptions(accessToken: string) {
  const proposal = await prisma.proposal.findUnique({
    where: { access_token: accessToken },
    select: {
      proposal_id: true,
      proposal_code: true,
      currency: true,
      selected_total_amount: true,
      property_type: true,
      agreement: {
        select: { status: true, signed_at: true },
      },
      deposit: {
        select: {
          deposit_id: true,
          amount: true,
          payment_reference: true,
          status: true,
          paid_at: true,
          payment_method: true,
          payment_link: true,
          chase_payment_link: true,
          chase_payment_amount: true,
        },
      },
      proposal_events: {
        where: { event_key: "payment.checkout_created" },
        orderBy: { created_at: "desc" },
        take: 1,
        select: { metadata: true },
      },
    },
  });

  if (!proposal) return null;

  const instructions = await protectedPaymentInstructions();
  const cardReady = await isStripeCheckoutConfigured();
  const suggestedBaseAmount = calculateSuggestedDeposit(
    money(proposal.selected_total_amount),
    proposal.property_type,
  );
  const baseAmount = depositBaseAmount(proposal);
  const selectedMethod = isPaymentMethod(proposal.deposit?.payment_method)
    ? proposal.deposit?.payment_method
    : null;
  const onlineAmount = calculatePaymentAmount(baseAmount, PAYMENT_METHODS.PAYMENT_SYSTEM);
  const chaseAmount = calculatePaymentAmount(baseAmount, PAYMENT_METHODS.CHASE_LINK);
  const chaseReady = chaseLinkReady(proposal.deposit?.chase_payment_link, proposal.deposit?.chase_payment_amount, chaseAmount.payable_amount);
  const verifiedOnlineCheckout =
    selectedMethod === PAYMENT_METHODS.PAYMENT_SYSTEM &&
    cardReady &&
    isVerifiedFeeAwareCheckout(
      proposal.proposal_events[0]?.metadata,
      proposal.deposit?.deposit_id,
      onlineAmount.payable_amount,
    );

  return {
    proposal_id: proposal.proposal_id,
    // The client writes it in the Zelle / transfer memo so the payment is matched.
    reference: proposal.proposal_code ?? null,
    currency: proposal.currency,
    agreement_signed: proposal.agreement?.status === "signed" && Boolean(proposal.agreement.signed_at),
    suggested_base_amount: suggestedBaseAmount,
    deposit: proposal.deposit
      ? {
          deposit_id: proposal.deposit.deposit_id,
          status: proposal.deposit.status,
          paid_at: proposal.deposit.paid_at,
          selected_method: selectedMethod,
          base_amount: baseAmount,
        }
      : null,
    options: [
      {
        ...calculatePaymentAmount(baseAmount, PAYMENT_METHODS.ZELLE),
        label: "Zelle",
        description: "Preferred — no processing fee.",
        instructions: instructions.zelle_recipient,
        available: Boolean(instructions.zelle_recipient),
        payment_link: null,
      },
      {
        ...calculatePaymentAmount(baseAmount, PAYMENT_METHODS.BANK_TRANSFER),
        label: "Bank transfer",
        description: "Preferred — no processing fee.",
        instructions: instructions.bank_transfer_instructions,
        available: Boolean(instructions.bank_transfer_instructions),
        payment_link: null,
      },
      {
        ...onlineAmount,
        label: "Online payment",
        description: cardReady
          ? `Credit card — a ${PAYMENT_SYSTEM_FEE_PERCENT}% card processing fee is added. Zelle and bank transfer have no fee.`
          : "Online payment is temporarily unavailable until the secure processor is configured.",
        instructions: null,
        available: cardReady,
        payment_link: verifiedOnlineCheckout ? proposal.deposit?.payment_link ?? null : null,
      },
      // Shown only when the manager pasted a Chase link for this exact amount.
      ...(chaseReady
        ? [{
            ...chaseAmount,
            label: "Card via Chase",
            description: `Pay by card on the secure Chase page — a ${PAYMENT_SYSTEM_FEE_PERCENT}% card processing fee is added. Zelle and bank transfer have no fee.`,
            instructions: null,
            available: true,
            payment_link: proposal.deposit?.chase_payment_link ?? null,
          }]
        : []),
    ],
  };
}

export async function selectPublicPaymentMethod(accessToken: string, method: PaymentMethod) {
  const proposal = await prisma.proposal.findUnique({
    where: { access_token: accessToken },
    select: {
      proposal_id: true,
      currency: true,
      selected_total_amount: true,
      property_type: true,
      client: {
        select: { email: true },
      },
      agreement: {
        select: { status: true, signed_at: true },
      },
      deposit: {
        select: {
          deposit_id: true,
          amount: true,
          payment_reference: true,
          status: true,
          chase_payment_link: true,
          chase_payment_amount: true,
        },
      },
    },
  });

  if (!proposal) return null;
  if (proposal.agreement?.status !== "signed" || !proposal.agreement.signed_at) {
    return "agreement_not_signed" as const;
  }

  const suggestedAmount = calculateSuggestedDeposit(
    money(proposal.selected_total_amount),
    proposal.property_type,
  );
  const baseAmount = proposal.deposit?.payment_reference === "custom"
    ? Math.min(money(proposal.deposit.amount), customDepositLimit(money(proposal.selected_total_amount), proposal.property_type))
    : proposal.deposit ? money(proposal.deposit.amount) : suggestedAmount;
  if (baseAmount <= 0) return "deposit_not_ready" as const;
  if (method === PAYMENT_METHODS.CHASE_LINK && !chaseLinkReady(
    proposal.deposit?.chase_payment_link,
    proposal.deposit?.chase_payment_amount,
    calculatePaymentAmount(baseAmount, PAYMENT_METHODS.CHASE_LINK).payable_amount,
  )) return "chase_link_not_ready" as const;

  const deposit = proposal.deposit ?? await prisma.deposit.upsert({
    where: { proposal_id: proposal.proposal_id },
    update: {},
    create: {
      proposal_id: proposal.proposal_id,
      amount: suggestedAmount,
      status: "pending",
      legal_cap_amount: proposal.property_type === "residential" ? suggestedAmount : null,
    },
    select: {
      deposit_id: true,
      amount: true,
      status: true,
    },
  });

  if (deposit.status === "paid") return "deposit_already_paid" as const;

  const calculated = calculatePaymentAmount(proposal.deposit ? baseAmount : money(deposit.amount), method);
  let checkout:
    | { checkoutSessionId: string; checkoutUrl: string; amountCents: number }
    | null = null;

  if (method === PAYMENT_METHODS.PAYMENT_SYSTEM) {
    const created = await createStripeDepositCheckout({
      accessToken,
      proposalId: proposal.proposal_id,
      depositId: deposit.deposit_id,
      currency: proposal.currency,
      clientEmail: proposal.client.email,
      baseAmount: calculated.base_amount,
      processingFee: calculated.processing_fee,
      payableAmount: calculated.payable_amount,
    });

    if (created === "not_configured") return "payment_processor_not_configured" as const;
    if (created === "invalid_amount") return "invalid_payment_amount" as const;
    if (created === "processor_error") return "payment_processor_error" as const;
    checkout = created;
  }

  await prisma.$transaction(async (tx) => {
    await tx.deposit.update({
      where: { deposit_id: deposit.deposit_id },
      data: {
        amount: proposal.deposit?.payment_reference === "custom" ? calculated.base_amount : undefined,
        payment_method: method,
        // Never reuse a generic/base-amount processor link. Online links are
        // written only after a server-created fee-aware checkout session.
        payment_link: checkout?.checkoutUrl ?? null,
      },
    });

    await tx.proposalEvent.create({
      data: {
        proposal_id: proposal.proposal_id,
        actor_type: "client",
        event_key: "payment.method_selected",
        message: `Client selected payment method: ${method}.`,
        metadata: calculated,
      },
    });

    if (checkout) {
      await tx.proposalEvent.create({
        data: {
          proposal_id: proposal.proposal_id,
          actor_type: "system",
          event_key: "payment.checkout_created",
          message: "Fee-aware secure online checkout created for the selected deposit.",
          metadata: {
            deposit_id: deposit.deposit_id,
            checkout_session_id: checkout.checkoutSessionId,
            base_amount: calculated.base_amount,
            fee_percent: calculated.fee_percent,
            processing_fee: calculated.processing_fee,
            payable_amount: calculated.payable_amount,
            amount_cents: checkout.amountCents,
          },
        },
      });
    }
  });

  return getPublicPaymentOptions(accessToken);
}
