/** Read-only planning arithmetic. Inputs are independently verified by the owner.
 * A provider sync timestamp is not a bank balance as-of timestamp. */
export type WeeklyCashPlan = {
  availableCash: number | null;
  pendingDebitNotInAvailable: number | null;
  obligations14Days: number | null;
  taxTarget: number | null; // CPA-confirmed cumulative target for this period
  taxesPaid: number | null; // already posted for same period
  taxCashReserved: number | null; // included in available cash
  buffer: number | null; // not included in tax reserve / obligations
};

export function weeklyCashPlan(input: WeeklyCashPlan, verified: boolean) {
  const money = Object.values(input);
  if (!verified || money.some(v => v === null || !Number.isFinite(v) || v < 0 || !Number.isSafeInteger(Math.round(v * 100)))) return null;
  const cents = (v: number | null) => Math.round(v! * 100);
  const cash = cents(input.availableCash);
  const taxRemaining = Math.max(0, cents(input.taxTarget) - cents(input.taxesPaid));
  // Existing tax cash is protected even if it exceeds this period's remaining target.
  const additionalTax = Math.max(0, taxRemaining - cents(input.taxCashReserved));
  const protectedTax = cents(input.taxCashReserved) + additionalTax;
  const obligations = cents(input.obligations14Days);
  const pending = cents(input.pendingDebitNotInAvailable);
  const buffer = cents(input.buffer);
  const remainder = cash - pending - obligations - protectedTax - buffer;
  if (!Number.isSafeInteger(remainder)) return null;
  return { headroom: Math.max(0, remainder) / 100, shortfall: Math.max(0, -remainder) / 100, additionalTax: additionalTax / 100, protectedTax: protectedTax / 100, taxRemaining: taxRemaining / 100 };
}
