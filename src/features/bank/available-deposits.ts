/** Missing availability is unknown, especially when the ledger is positive but funds are held. */
export function availableDeposits(accounts: { type: string | null; available: number | null; needsLogin: boolean }[]) {
  const deposits = accounts.filter(account => account.type === "depository");
  if (!deposits.length || deposits.some(a => a.needsLogin || a.available == null || !Number.isFinite(a.available))) return null;
  return deposits.reduce((total, account) => total + Math.round(account.available! * 100), 0) / 100;
}
