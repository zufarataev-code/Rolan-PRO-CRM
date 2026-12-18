export const PAYMENT_METHODS = {
  ZELLE: "zelle",
  BANK_TRANSFER: "bank_transfer",
  PAYMENT_SYSTEM: "payment_system",
} as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[keyof typeof PAYMENT_METHODS];

// Card processing fee passed to the client (Owner, 2026-10-24: «доплата за карту…
// процент Stripe перекинуть на клиента»). 3% = Visa's surcharge cap and roughly
// Stripe's own rate; Zelle and bank transfer stay free.
export const PAYMENT_SYSTEM_FEE_PERCENT = 3;
/** Checkouts created before 2026-10-24 carried 3.5%; they still verify. */
export const LEGACY_PAYMENT_SYSTEM_FEE_PERCENTS = [3.5];

/** Company rule (Owner, 2026-10-24): 10% of the project, never more than $1 000 — residential and commercial alike. */
export const DEPOSIT_PERCENT = 10;
export const DEPOSIT_CAP_USD = 1_000;

// propertyType is kept in the signature for callers; the rule no longer depends on it.
export function calculateSuggestedDeposit(total: number, _propertyType?: string | null) {
  const normalizedTotal = Math.max(0, Number.isFinite(total) ? total : 0);
  return Math.round(Math.min(normalizedTotal * (DEPOSIT_PERCENT / 100), DEPOSIT_CAP_USD) * 100) / 100;
}

/**
 * Owner, 2026-12-18: «Мы как лицензию получим, мы сделаем это жесткое правило. Пока просто делаем
 * аванс 10 и 50 на выбор менеджера». Until then a house gets the manager's 10% or 50% like any
 * other project. Turn the California ceiling (B&P §7159.5: 10% or $1,000, whichever is less) back
 * on with RESIDENTIAL_DEPOSIT_LEGAL_CAP=on on the server and residentialDepositLegalCapOn() in the CRM.
 */
export function residentialDepositLegalCapOn(env: Record<string, string | undefined> = process.env) {
  return String(env.RESIDENTIAL_DEPOSIT_LEGAL_CAP || "").trim().toLowerCase() === "on";
}

/** Maximum deposit in whole cents for the current scope. */
export function customDepositLimit(total: number, propertyType: string | null | undefined, env: Record<string, string | undefined> = process.env) {
  if (propertyType !== "residential" || !residentialDepositLegalCapOn(env)) return Math.max(0, total);
  return Math.max(0, Math.floor(Math.min(total * DEPOSIT_PERCENT, DEPOSIT_CAP_USD * 100) + 1e-8) / 100);
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculatePaymentAmount(baseAmount: number, method: PaymentMethod) {
  const normalizedBase = roundMoney(Math.max(0, Number.isFinite(baseAmount) ? baseAmount : 0));
  const feePercent = method === PAYMENT_METHODS.PAYMENT_SYSTEM ? PAYMENT_SYSTEM_FEE_PERCENT : 0;
  const processingFee = roundMoney(normalizedBase * (feePercent / 100));

  return {
    method,
    base_amount: normalizedBase,
    fee_percent: feePercent,
    processing_fee: processingFee,
    payable_amount: roundMoney(normalizedBase + processingFee),
  };
}

export function isPaymentMethod(value: unknown): value is PaymentMethod {
  return Object.values(PAYMENT_METHODS).includes(value as PaymentMethod);
}

/**
 * Deposit chosen by the manager for one КП (Owner, 2026-12-18): 10% or 50% of
 * the selected scope. Commercial jobs get exactly that percent. A house gets the
 * same until the California ceiling is switched on (residentialDepositLegalCapOn):
 * then a 50% pick on a house is held at 10% or $1,000, whichever is less.
 */
export function calculatePercentDeposit(total: number, percent: number, propertyType: string | null | undefined, env: Record<string, string | undefined> = process.env) {
  const normalizedTotal = Math.max(0, Number.isFinite(total) ? total : 0);
  const normalizedPercent = Math.min(100, Math.max(0, Number.isFinite(percent) ? percent : 0));
  const raw = Math.round(normalizedTotal * normalizedPercent) / 100;
  if (propertyType !== "residential" || !residentialDepositLegalCapOn(env)) return raw;
  return Math.min(raw, customDepositLimit(normalizedTotal, propertyType, env));
}
