/**
 * Owner, 2026-12-26: «когда КП на стадии у клиента, мы за него не можем принять — убери, только клиента; такая
 * логика касалась, когда мы переносили проект задним числом».
 *
 * A funnel project's KP is accepted by the client alone: his online signature on his KP link (the CRM keeps it
 * in `kpOnline.signedAt`, written from the server's own agreement). A payment is not a yes (Owner, 2026-12-28: every
 * money step comes after the approval); only money saved on the project before that rule still counts. A save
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
  "КП, отправленное клиенту, принимает только сам клиент — по своей ссылке на КП. Отметить КП принятым вручную можно только в проекте, внесённом задним числом.";

const rows = (value: unknown): Row[] =>
  Array.isArray(value) ? value.filter((item): item is Row => Boolean(item) && typeof item === "object" && !Array.isArray(item)) : [];

/** A past job entered after the fact (the same flags as projectEnteredRetroactively in the CRM). */
export function enteredRetroactively(order: Row | undefined): boolean {
  return !!order && (order.quickEntry === true || order.quickEntryDraft === true
    || order.quickProjectImportedCompleted === true || order.historyMode === true || order._imported === true);
}

const signed = (order: Row | undefined): boolean =>
  Boolean(order?.kpOnline && typeof order.kpOnline === "object" && order.kpOnline.signedAt);
/** What is written on the project as received: the payment list, or the older single number. */
const received = (order: Row | undefined): number => Math.max(
  Number(order?.paid) || 0,
  rows(order?.payments).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0),
);

/** True when this change accepts the KP for the client. */
export function acceptsProposalForClient(before: Row | undefined, order: Row): boolean {
  if (!before) return false;
  const from = String(before.status ?? "");
  const to = String(order.status ?? "");
  if (!(BEFORE_CLIENT_ACCEPTANCE_STATUSES as readonly string[]).includes(from)) return false;
  if ((BEFORE_CLIENT_ACCEPTANCE_STATUSES as readonly string[]).includes(to) || CANCEL_STATUSES.includes(to) || !to) return false;
  if (enteredRetroactively(before) || enteredRetroactively(order)) return false;
  return !(signed(order) || Boolean(before.depositReceived) || received(before) > 0);
}

/** The refusal for a save that accepts a funnel project's KP by hand, or null. */
export function refuseManualProposalAcceptance(current: Row, next: Row): string | null {
  const saved = new Map(rows(current.orders).map(order => [String(order.id), order]));
  for (const order of rows(next.orders)) {
    if (acceptsProposalForClient(saved.get(String(order.id)), order)) return CLIENT_ACCEPTS_PROPOSAL_TEXT;
  }
  return null;
}

export const MONEY_AFTER_APPROVAL_TEXT = "Клиент ещё не принял КП. Аванс и любую оплату записывают только после этого.";
export const MANAGER_CASH_ONLY_TEXT = "Менеджер записывает только наличные. Zelle CRM находит в банке сама, карта приходит по ссылке из КП, вручную аванс вводит владелец.";

/** The client said yes to this project, or it was entered after the fact (projectMoneyOpen in the CRM). */
function moneyOpen(before: Row | undefined, order: Row): boolean {
  if (enteredRetroactively(before) || enteredRetroactively(order) || signed(order)) return true;
  const waits = (status: unknown) => !status || (BEFORE_CLIENT_ACCEPTANCE_STATUSES as readonly string[]).includes(String(status));
  if (CANCEL_STATUSES.includes(String(order.status))) {
    if (before && (before.depositReceived || received(before) > 0)) return true;
    return Boolean(before) && !waits(before?.status) && !CANCEL_STATUSES.includes(String(before?.status));
  }
  return !waits(order.status);
}

const WORK_DONE_STATUSES = ["installation_done", "act_signed", "payment_received", "completed", "review_received"];

/**
 * Owner, 2026-12-28: «все действия по авансу — это после того, когда клиент сделал approve… это жёсткое правило»,
 * «у нас все финансовые действия после апрува»; «ручной режим у меня должен быть, у менеджеров его не должно быть…
 * единственное, что кэш». A save that adds money to a project (a payment, a received or a waived advance) before the
 * client's yes is refused for every role and in every mode. The advance a manager adds is cash, or the one the КП
 * page already took (`kpDepositId`). Money saved earlier is not touched: only what this save adds is checked.
 */
export function refuseMoneyBeforeApproval(current: Row, next: Row, isOwner: boolean): string | null {
  const saved = new Map(rows(current.orders).map(order => [String(order.id), order]));
  for (const order of rows(next.orders)) {
    const before = saved.get(String(order.id));
    const more = received(order) > received(before) + 0.01;
    const took = Boolean(order.depositReceived) && !before?.depositReceived && !(received(before) > 0);
    const waived = Boolean(order.depositWaivedAt) && !before?.depositWaivedAt;
    if (!more && !took && !waived) continue;
    if (!moneyOpen(before, order)) return MONEY_AFTER_APPROVAL_TEXT;
    if (isOwner) continue;
    const known = new Set(rows(before?.payments).map(payment => String(payment.id)));
    const added = rows(order.payments).filter(payment => !known.has(String(payment.id)));
    // A past job's «Оплачено клиентом» is one number with no payment behind it: the owner's too.
    if (more && !added.length && enteredRetroactively(before ?? order) && !order.stripe?.paid) return MANAGER_CASH_ONLY_TEXT;
    if (before?.depositReceived || WORK_DONE_STATUSES.includes(String(before?.status))) continue;
    if (added.some(payment => payment.method !== "cash" && !payment.kpDepositId)) return MANAGER_CASH_ONLY_TEXT;
  }
  return null;
}
