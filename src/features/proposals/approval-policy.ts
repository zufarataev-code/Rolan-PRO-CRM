// Owner decisions for how a client accepts a proposal (КП), kept in one place.
//
// 2026-12-18 (owner, call): while the КП is being reworked, the client does not
// sign anything. «Approve» goes straight to the deposit. The signature flow is
// kept in the code and comes back with PROPOSAL_SIGNATURE_REQUIRED=true.
//
// The manager picks the deposit for each КП: 10% or 50%. The default is 50% for
// now and will later become 10%; change DEFAULT_DEPOSIT_PERCENT only.
//
// A КП is valid for 5 days. An approved but unpaid КП gets reminders and is
// annulled after the validity period, because prices and terms can change.

export const DEPOSIT_PERCENT_CHOICES = [10, 50] as const;
export type DepositPercentChoice = (typeof DEPOSIT_PERCENT_CHOICES)[number];

/** The deposit a new КП starts with. Change to 10 when the owner says so. */
export const DEFAULT_DEPOSIT_PERCENT: DepositPercentChoice = 50;

/** payment_reference values on Deposit that mean «percent chosen by the manager». */
export const DEPOSIT_PERCENT_MODES = {
  10: "pct10",
  50: "pct50",
} as const satisfies Record<DepositPercentChoice, string>;

export function depositPercentFromMode(mode: string | null | undefined): DepositPercentChoice | null {
  if (mode === DEPOSIT_PERCENT_MODES[10]) return 10;
  if (mode === DEPOSIT_PERCENT_MODES[50]) return 50;
  return null;
}

export function isDepositPercentChoice(value: unknown): value is DepositPercentChoice {
  return DEPOSIT_PERCENT_CHOICES.includes(Number(value) as DepositPercentChoice);
}

function envFlag(value: string | undefined) {
  return ["1", "true", "yes", "on"].includes(String(value ?? "").trim().toLowerCase());
}

function envPositiveInt(value: string | undefined, fallback: number, max: number) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= max ? parsed : fallback;
}

/** Client must type a signature before approving. Off until the КП is reworked. */
export function proposalSignatureRequired(env: NodeJS.ProcessEnv = process.env) {
  return envFlag(env.PROPOSAL_SIGNATURE_REQUIRED);
}

/** How many days a sent КП stays valid. */
export function proposalValidityDays(env: NodeJS.ProcessEnv = process.env) {
  return envPositiveInt(env.PROPOSAL_VALIDITY_DAYS, 5, 60);
}

/**
 * Days after approval on which the client is reminded to pay the deposit.
 * PROPOSAL_DEPOSIT_REMINDER_DAYS="1,3,4" style list; values past the validity
 * period are ignored. Empty string turns reminders off.
 */
export function depositReminderDays(env: NodeJS.ProcessEnv = process.env) {
  const validity = proposalValidityDays(env);
  const raw = env.PROPOSAL_DEPOSIT_REMINDER_DAYS;
  const list = raw === undefined ? "1,3,4" : raw;
  return [...new Set(
    list
      .split(",")
      .map((item) => Number.parseInt(item.trim(), 10))
      .filter((day) => Number.isFinite(day) && day > 0 && day < validity),
  )].sort((a, b) => a - b);
}

/** A whole day, for counting the validity period. */
export const DAY_MS = 24 * 60 * 60 * 1000;

export function proposalValidUntil(sentAt: Date, env: NodeJS.ProcessEnv = process.env) {
  return new Date(sentAt.getTime() + proposalValidityDays(env) * 24 * 60 * 60 * 1000);
}

/** Payment modes where the client owes nothing before the work (the CRM's premiumPaymentDue() is 0). */
export const NO_UPFRONT_PAYMENT_MODES = ["after_completion", "financing"] as const;

/**
 * Whether the CRM project behind a КП asks for no deposit up front: the project's terms are «pay after
 * completion», its deposit was received or waived, or the КП itself was made with «after completion» or
 * financing. Such a КП never waits for a deposit: no deposit date, no reminders, no annulment.
 * `payload` is the CRM workspace (orders and proposals); a missing project or КП means nothing is known.
 */
export function legacyNoDepositUpfront(payload: unknown, legacyOrderId: string | null | undefined, accessToken: string | null | undefined) {
  if (!payload || typeof payload !== "object" || !legacyOrderId) return false;
  const data = payload as { orders?: unknown; proposals?: unknown };
  const order = (Array.isArray(data.orders) ? data.orders : []).find(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && String((item as Record<string, unknown>).id || "") === legacyOrderId,
  );
  if (order && (order.paymentTerms === "after_completion" || order.depositReceived || order.depositWaivedAt)) return true;
  if (!accessToken) return false;
  const proposal = (Array.isArray(data.proposals) ? data.proposals : []).find(
    (item): item is Record<string, unknown> => Boolean(item) && typeof item === "object" && String((item as Record<string, unknown>).token || "") === accessToken,
  );
  const selections = proposal?.selections && typeof proposal.selections === "object" ? (proposal.selections as Record<string, unknown>) : null;
  return (NO_UPFRONT_PAYMENT_MODES as readonly string[]).includes(String(selections?.paymentMode || ""));
}
