type Connection = { connectionId: string; institution: string; status: string; errorCode: string | null; lastSyncedAt: string | null };
type Account = { accountId: string; connectionId: string; institution: string; name: string; mask: string | null; type: string; currency: string };
type Operation = { transactionId: string; accountId: string; date: string; name: string; merchant: string | null; amount: number; pending: boolean; category: string | null };
const scopes = [
  { name: "Chase", matches: /\bchase\b/i },
  { name: "BMO", matches: /\bbmo\b/i },
];
const maxAge = 24 * 60 * 60 * 1000;

export function financeCloseReadiness(
  overview: { connections: Connection[]; accounts: Account[]; transactions: Operation[]; hasMore: boolean },
  now: number,
) {
  const sources = scopes.map(({ name, matches }) => {
    const connections = overview.connections.filter((c) => matches.test(c.institution));
    const ids = new Set(connections.map((c) => c.connectionId));
    const accounts = overview.accounts.filter((account) => ids.has(account.connectionId));
    const fingerprints = new Set<string>();
    let duplicate = false;
    for (const account of accounts) {
      if (!account.mask) continue;
      const identity = [account.mask, account.type, account.currency].join("|");
      if (fingerprints.has(identity)) duplicate = true;
      fingerprints.add(identity);
    }
    const timestamps = connections.map((c) => Date.parse(c.lastSyncedAt ?? ""));
    const issue = !connections.length || !accounts.length ? "missing"
      : duplicate ? "duplicate"
      : connections.some((c) => c.status !== "active" || c.errorCode) ? "connection"
      : timestamps.some((t) => !Number.isFinite(t) || t > now || now - t > maxAge) ? "stale"
      : "ready";
    return { name, issue, accountIds: accounts.map((a) => a.accountId) } as const;
  });
  const reliableAccounts = new Set(sources.filter((s) => s.issue === "ready").flatMap((s) => s.accountIds));
  const byId = new Map(overview.accounts.map((account) => [account.accountId, account]));
  const seen = new Set<string>();
  const review = overview.transactions.flatMap((transaction) => {
    if (transaction.pending || seen.has(transaction.transactionId) || !reliableAccounts.has(transaction.accountId)) return [];
    const account = byId.get(transaction.accountId);
    if (!account) return [];
    seen.add(transaction.transactionId);
    return [{ transactionId: transaction.transactionId, date: transaction.date, description: transaction.merchant || transaction.name, amount: transaction.amount, category: transaction.category, accountLabel: [account.institution, account.name, account.mask ? "••" + account.mask : null].filter(Boolean).join(" · "), currency: account.currency }];
  }).slice(0, 5);
  return { sources, review, isPartial: overview.hasMore || sources.some((s) => s.issue !== "ready") };
}
