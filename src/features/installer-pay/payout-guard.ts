/**
 * A piece, commission, or job payout waits until the act is signed.
 * A bonus that names a project also waits until that project is closed and paid.
 * An office salary and a company bonus with no project are unchanged.
 */

export type PayoutKind = "salary" | "commission" | "per_sqft" | "fixed_per_job" | "bonus" | "weekly_minimum" | string;

export type PayoutOrder = {
  actSignedAt?: string | null;
  actSignature?: { signedAt?: string | null } | null;
  status?: string | null;
  closedAt?: string | null;
  paidAt?: string | null;
};

const PIECE_KINDS = new Set(["commission", "per_sqft", "fixed_per_job", "salary"]);

export function actIsSigned(order: PayoutOrder | null | undefined): boolean {
  if (!order) return false;
  return Boolean(order.actSignedAt || order.actSignature?.signedAt);
}

export function projectIsClosed(order: PayoutOrder): boolean {
  return order.status === "completed" || order.status === "installation_done" || Boolean(order.closedAt);
}

/** Why this line cannot be paid yet, or null when it can. */
export function payoutHoldReason(order: PayoutOrder | null | undefined, kind: PayoutKind): string | null {
  if (!order) return null;
  if (kind === "weekly_minimum") return null;
  if (kind === "bonus") {
    if (!actIsSigned(order)) return "акт не подписан";
    if (!projectIsClosed(order)) return "проект не закрыт";
    if (!order.paidAt) return "проект не оплачен";
    return null;
  }
  if (!PIECE_KINDS.has(kind)) return null;
  if (!actIsSigned(order)) return "акт не подписан";
  return null;
}
