/**
 * Which bank operations are money from clients (Owner, 2026-12-26: «когда клиент
 * оплачивает Zelle, нужно как-то это переплетать и менять статус»).
 *
 * The banks sort Zelle badly: BMO sends a client's Zelle as an own transfer, so it
 * never reached «Приход из банка», while transfers between our own accounts came
 * as income. Both are decided here by the text of the operation, once, for the
 * owner's list and for the automatic match.
 */

/** The bank's own words for a returned or cancelled Zelle: money back, not a client's payment. */
const ZELLE_RETURN = /\b(rfnd|refund(ed)?|return(ed)?|revers(al|ed)|cancel(l?ed)?)\b/i;

/**
 * Our company as the sender: a transfer between own accounts or a Stripe payout.
 * In a Zelle only the sender counts, because a client may write our name in the memo.
 */
export function isOwnMoney(text: string) {
  return /\bzelle\b/i.test(text)
    ? /\bfrom:?\s+rolan\s*-?\s*pro\b/i.test(text)
    : /\brolan\s*-?\s*pro\b/i.test(text);
}

/** A Zelle that a person or a company outside sent to us. */
export function isIncomingZelle(text: string) {
  return /\bzelle\b/i.test(text) && !ZELLE_RETURN.test(text) && !isOwnMoney(text);
}

export type IncomeRow = {
  transactionId: string;
  date: string;
  amount: number;
  name: string;
  pending: boolean;
  category: string | null;
  institution: string;
  mask: string | null;
};

/** Money we may offer as a client's payment. A bank «transfer» counts only when it is a client's Zelle. */
export function isClientIncome(row: Pick<IncomeRow, "name" | "category">) {
  if (isOwnMoney(row.name)) return false;
  return row.category !== "TRANSFER" || isIncomingZelle(row.name);
}

/**
 * The same bank connected twice shows every operation twice, each time under a new
 * id. Equal operations of one connection are different payments and stay; the
 * repeats that another connection brings are dropped: as many stay as the fullest
 * connection has. The operations already recorded (`keepFirst`) take these places
 * first, whichever connection they came from, so none of them comes back as new.
 */
export function dropRepeatedConnections<T extends IncomeRow & { connectionId: string }>(
  rows: T[],
  keepFirst: ReadonlySet<string> = new Set(),
): T[] {
  const groups = new Map<string, Map<string, T[]>>();
  for (const row of rows) {
    const key = [row.institution, row.mask ?? "", row.date, row.amount.toFixed(2), row.name.trim().toLowerCase()].join("|");
    const byConnection = groups.get(key) ?? new Map<string, T[]>();
    byConnection.set(row.connectionId, [...(byConnection.get(row.connectionId) ?? []), row]);
    groups.set(key, byConnection);
  }
  const kept = new Set<string>();
  for (const byConnection of groups.values()) {
    const connections = [...byConnection.values()].sort((a, b) =>
      b.length - a.length
      || Number(a.every((row) => row.pending)) - Number(b.every((row) => row.pending))
      || a[0].connectionId.localeCompare(b[0].connectionId));
    const recorded = connections.flat().filter((row) => keepFirst.has(row.transactionId));
    [...new Set([...recorded, ...connections[0]])].slice(0, connections[0].length).forEach((row) => kept.add(row.transactionId));
  }
  return rows.filter((row) => kept.has(row.transactionId));
}
