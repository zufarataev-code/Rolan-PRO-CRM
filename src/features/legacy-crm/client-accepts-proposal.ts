/**
 * Owner, 2026-12-26: «когда КП на стадии у клиента, мы за него не можем принять — убери, только клиента; такая
 * логика касалась, когда мы переносили проект задним числом».
 *
 * A funnel project's KP is accepted by the client alone: his online signature on his KP link (the CRM keeps it
 * in `kpOnline.signedAt`, written from the server's own agreement) or his payment, which is his agreement. A save
 * that moves an existing project from before acceptance to «КП принято» or a later stage without either is
 * refused for every role, the owner included, and in every mode. A project entered after the fact (quick entry,
 * TintWiz import, history mode) keeps the manual step. Projects already accepted are not touched: only the change
 * of status in this save is checked. The browser checks the same rule first (projectClientAcceptanceRequired in
 * private/legacy/production-stages.js).
 */
type Row = Record<string, any>;

export const BEFORE_CLIENT_ACCEPTANCE_STATUSES = [
  "new", "consultation_scheduled", "measurement_scheduled", "measurement_done", "proposal_sent",
] as const;
const CANCEL_STATUSES = ["cancelled", "canceled", "lost", "archived"];

export const CLIENT_ACCEPTS_PROPOSAL_TEXT =
  "КП, отправленное клиенту, принимает только сам клиент — по своей ссылке на КП (или оплатой). Отметить КП принятым вручную можно только в проекте, внесённом задним числом.";

const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];

/** A past job entered after the fact (the same flags as projectEnteredRetroactively in the CRM). */
export function enteredRetroactively(order: Row | undefined): boolean {
  return !!order && (order.quickEntry === true || order.quickEntryDraft === true
    || order.quickProjectImportedCompleted === true || order.historyMode === true || order._imported === true);
}

/** The client has agreed himself: signed the KP online or paid. */
export function clientAgreed(order: Row | undefined): boolean {
  if (!order) return false;
  if (order.kpOnline && typeof order.kpOnline === "object" && order.kpOnline.signedAt) return true;
  const paid = rows(order.payments).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
  return Boolean(order.depositReceived) || paid > 0 || Number(order.paid) > 0;
}

/** True when this change accepts the KP for the client. */
export function acceptsProposalForClient(before: Row | undefined, order: Row): boolean {
  if (!before) return false;
  const from = String(before.status ?? "");
  const to = String(order.status ?? "");
  if (!(BEFORE_CLIENT_ACCEPTANCE_STATUSES as readonly string[]).includes(from)) return false;
  if ((BEFORE_CLIENT_ACCEPTANCE_STATUSES as readonly string[]).includes(to) || CANCEL_STATUSES.includes(to) || !to) return false;
  if (enteredRetroactively(before) || enteredRetroactively(order)) return false;
  return !clientAgreed(order);
}

/** The refusal for a save that accepts a funnel project's KP by hand, or null. */
export function refuseManualProposalAcceptance(current: Row, next: Row): string | null {
  const saved = new Map(rows(current.orders).map(order => [String(order.id), order]));
  for (const order of rows(next.orders)) {
    if (acceptsProposalForClient(saved.get(String(order.id)), order)) return CLIENT_ACCEPTS_PROPOSAL_TEXT;
  }
  return null;
}
