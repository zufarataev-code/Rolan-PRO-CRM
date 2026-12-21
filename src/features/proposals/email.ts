type ProposalEmailInput = {
  clientName?: string | null;
  proposalCode?: string | null;
  proposalTitle: string;
  publicUrl: string;
  /** A seasonal closing line («🎄 Happy Holidays from Rolan PRO!»), empty outside the holidays. */
  holidayLine?: string | null;
  /** Which no-fee methods are really set up (Zelle recipient, bank details); unknown → none named. */
  paymentMethods?: { zelle: boolean; bank: boolean } | null;
};

/**
 * Owner's full test run, 2026-12-18: the email said «Preferred payment methods are
 * Zelle or bank transfer» while the client page said both are «not configured yet»
 * and offered only a card. The email names only the methods the page will show.
 */
export function proposalPaymentLine(methods: ProposalEmailInput["paymentMethods"]) {
  const named = [methods?.zelle ? "Zelle" : "", methods?.bank ? "bank transfer" : ""].filter(Boolean);
  const card = "If you choose online card payment, the processing fee is shown before payment.";
  if (!named.length) return card;
  return `Preferred payment ${named.length > 1 ? "methods are" : "method is"} ${named.join(" or ")}. ${card}`;
}

/**
 * The same proposal link by SMS / WhatsApp. Owner, 2026-11-26: the proposal must
 * reach the client's phone, not only a mailbox — the link is what gets opened.
 */
/**
 * Owner, 2026-12-17: everything that reaches the client is English only. The
 * CRM keeps Russian titles («Смарт», «Солнцезащита»), so a reference with
 * Cyrillic letters is left out of the message rather than sent as is.
 */
function clientReference(input: ProposalEmailInput) {
  const reference = input.proposalCode?.trim() || input.proposalTitle.trim();
  return /\p{Script=Cyrillic}/u.test(reference) ? "" : reference;
}

export function buildProposalSms(input: ProposalEmailInput) {
  const name = input.clientName?.trim().split(/\s+/)[0] || "";
  const reference = clientReference(input);
  return `${name ? `Hi ${name}, ` : "Hi, "}your Rolan PRO proposal${reference ? ` ${reference}` : ""} is ready: ${input.publicUrl} — pick the services and tap Approve. Questions? Call (424) 325-0512.`;
}

export function buildProposalEmail(input: ProposalEmailInput) {
  const greeting = input.clientName?.trim() ? `Hi ${input.clientName.trim()},` : "Hello,";
  const reference = clientReference(input);

  return {
    subject: `Your ROLANPRO proposal package${reference ? ` - ${reference}` : ""}`,
    body: [
      greeting,
      "",
      "Your ROLANPRO client package is ready.",
      "",
      `Open secure package: ${input.publicUrl}`,
      "",
      "The same page contains your proposal, selected scope of work, agreement/signature, warranty information, and payment instructions when the deposit is ready.",
      "",
      proposalPaymentLine(input.paymentMethods),
      "",
      "This secure client page does not require access to the ROLANPRO CRM. You can also use Download proposal to save a PDF copy.",
      "",
      "If the link does not open, copy the full address above into your browser.",
      "",
      ...(input.holidayLine ? [input.holidayLine, ""] : []),
      "ROLANPRO",
    ].join("\n"),
  };
}
