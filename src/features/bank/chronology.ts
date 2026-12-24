/**
 * «Хронология платежей» по счёту (Owner, 2026-12-04: «сделать хронологию
 * платежей по этим двум счетам» — BMO и Chase). Pure helpers, no database.
 * Plaid sign convention: a positive amount is money going out.
 */

export type ChronologyRow = { id: string; amount: number; pending: boolean };

/** `YYYY-MM` → the first day of that month and of the next one (UTC dates, as Plaid stores them). */
export function monthRange(month: string | null | undefined): { gte: Date; lt: Date } | null {
  const match = /^(\d{4})-(\d{2})$/.exec(String(month ?? ""));
  if (!match) return null;
  const year = Number(match[1]);
  const index = Number(match[2]) - 1;
  if (index < 0 || index > 11) return null;
  return { gte: new Date(Date.UTC(year, index, 1)), lt: new Date(Date.UTC(year, index + 1, 1)) };
}

/**
 * `YYYY-MM-DD` from (included) and to (not included) → the same days as UTC dates, as Plaid stores them.
 * The CRM's period filter (Owner, 2026-12-17: «день, неделя, месяц… будь это проекты, будь это счета») sends
 * the days of «Сегодня», «Эта неделя»… worked out in the owner's own time.
 */
export function dayRange(from: string | null | undefined, to: string | null | undefined): { gte: Date; lt: Date } | null {
  const day = (value: string | null | undefined) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? ""));
    if (!match) return null;
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
    return Number.isNaN(date.getTime()) ? null : date;
  };
  const gte = day(from);
  const lt = day(to);
  if (!gte || !lt || lt.getTime() <= gte.getTime()) return null;
  return { gte, lt };
}

/**
 * What the account held right after each posted operation, worked back from the
 * bank's current balance. `rows` are every operation of the account, newest
 * first. A checking account loses an outgoing amount; a card's debt grows by it.
 * Operations still pending at the bank are not in its current balance, so they
 * get no figure and do not move the others.
 */
export function runningBalances(rows: ChronologyRow[], current: number | null, accountType: string): Map<string, number> {
  const result = new Map<string, number>();
  if (current === null || !Number.isFinite(current)) return result;
  const sign = accountType === "credit" ? -1 : 1;
  let balance = current;
  for (const row of rows) {
    if (row.pending) continue;
    result.set(row.id, Math.round(balance * 100) / 100);
    balance += sign * row.amount;
  }
  return result;
}

