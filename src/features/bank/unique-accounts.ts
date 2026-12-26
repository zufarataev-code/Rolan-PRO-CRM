/**
 * One real bank account is counted once. When a bank was connected through Plaid twice, every account of it
 * arrives twice, with other ids, and «Деньги на счетах» came out larger than the money really there (BMO, Dec 2026).
 * The same account is told by its bank, last digits, kind and name. Accounts without last digits are never merged:
 * nothing proves they are the same one. Nothing is deleted: the second copy is only left out of sums and lists.
 */
export type ConnectedAccount = {
  accountId: string;
  institutionId?: string | null;
  institution?: string | null;
  mask?: string | null;
  type?: string | null;
  subtype?: string | null;
  name?: string | null;
  /** Status of the connection: `active` wins over one that waits for a new sign-in. */
  status?: string | null;
  updatedAt?: Date | string | null;
  /** When the bank was connected: the first connection holds the longer history and what the owner already sorted. */
  connectedAt?: Date | string | null;
};

const DAY = 24 * 60 * 60 * 1000;
const time = (value: Date | string | null | undefined) => {
  const at = value ? new Date(value).getTime() : NaN;
  return Number.isFinite(at) ? at : 0;
};
const plain = (value: string | null | undefined) => String(value ?? "").trim().toLowerCase().replace(/\s+/g, " ");

export function accountKey(account: ConnectedAccount): string {
  const mask = plain(account.mask);
  const bank = plain(account.institutionId) || plain(account.institution);
  if (!mask || !bank) return `own:${account.accountId}`;
  return [bank, mask, plain(account.type), plain(account.subtype), plain(account.name)].join("|");
}

function better(a: ConnectedAccount, b: ConnectedAccount) {
  const active = Number(b.status === "active") - Number(a.status === "active");
  if (active) return active < 0 ? a : b;
  // Both copies are refreshed by the same daily run, minutes apart: only a clearly older balance loses.
  const fresher = time(a.updatedAt) - time(b.updatedAt);
  if (Math.abs(fresher) > DAY) return fresher > 0 ? a : b;
  return time(a.connectedAt) <= time(b.connectedAt) ? a : b;
}

/** The copy that counts for each real account, in the order given. */
export function uniqueAccountIds(accounts: ConnectedAccount[]): Set<string> {
  const kept = new Map<string, ConnectedAccount>();
  for (const account of accounts) {
    const key = accountKey(account);
    const known = kept.get(key);
    kept.set(key, known ? better(known, account) : account);
  }
  return new Set([...kept.values()].map((account) => account.accountId));
}
