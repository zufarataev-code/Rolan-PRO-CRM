/**
 * When a client owes money. The server's copy of the CRM's one rule (`orderClientOwes` in
 * private/legacy/rolanpro-crm-cloud.html).
 *
 * Owner, 2026-12-26: «нет опрува от клиента но СРМ система выдает что мы ожидаем платежи… Так не должно быть».
 * A price alone is not a debt: the client owes once they accepted the КП, the installation is scheduled or
 * done, or they have already paid a part. Cancelled projects owe nothing.
 */

type Row = Record<string, any>;

const CANCELLED_STATUSES = new Set(["cancelled", "canceled", "lost", "archived"]);

/** Order statuses after the client's yes (`PROJECT_PROPOSAL_ACCEPTED_STATUSES` of the CRM). */
const AGREED_ORDER_STATUSES = new Set([
  "proposal_accepted",
  "installation_scheduled",
  "installation_accepted",
  "installation_en_route",
  "installation_in_progress",
  "installation_done",
  "act_signed",
  "payment_received",
  "completed",
  "review_received",
]);

/** A working-CRM order (`LegacyWorkspace.payload.orders`); `paid` is what its money lines add up to. */
export function orderClientOwes(order: Row, paid: number) {
  const status = String(order?.status ?? "");
  if (CANCELLED_STATUSES.has(status)) return false;
  return AGREED_ORDER_STATUSES.has(status) || Boolean(order?.kpOnline?.signedAt || order?.depositReceived) || paid > 0;
}

const FINISHED_ORDER_STATUSES = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received"]);
const OLD_ORDERS_PAID_BEFORE = "2026-12-01";

/**
 * An old TintWiz order finished before December 2026 is paid before this CRM (Owner, 2026-12-26), unless he marked
 * that the client still owes. The server's copy of the CRM's `orderPaidBeforeCrm`.
 */
export function orderPaidBeforeCrm(order: Row) {
  if (order?._importSource !== "wiz" || order.oldOrderStillOwed || !FINISHED_ORDER_STATUSES.has(String(order.status ?? ""))) return false;
  const at = String(order.installationDoneAt || order.installationAt || order.createdAt || "");
  const day = at.length > 10 && Number.isFinite(Date.parse(at)) ? new Date(at).toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" }) : at;
  return Boolean(day) && day < OLD_ORDERS_PAID_BEFORE;
}

/** Proposal statuses the client's own approval or signature leaves behind. */
const AGREED_PROPOSAL_STATUSES = new Set(["approved", "agreement_signed", "accepted", "deposit_paid", "paid", "finalized", "converted", "completed"]);

/** What is still owed on a published КП: nothing before the client approves it or pays its deposit. */
export function proposalBalanceDue(proposal: { status: string; total: number; paidDeposit: number }) {
  if (CANCELLED_STATUSES.has(proposal.status)) return 0;
  if (!AGREED_PROPOSAL_STATUSES.has(proposal.status) && !(proposal.paidDeposit > 0)) return 0;
  return Math.max(proposal.total - proposal.paidDeposit, 0);
}
