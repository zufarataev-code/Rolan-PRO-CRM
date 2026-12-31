import { restrictTaskAudience } from "@/features/crm-shell/task-visibility";
import { ROLE_CODES } from "@/lib/auth/constants";

/**
 * Owner, 2026-11-27: «менеджеру — только ... своя зарплата». Owner, 2026-12-11: step 1 of the
 * CRM review («менеджеры видят зарплаты и финансы») — close it.
 *
 * Company money that belongs to the owner alone:
 * - `finance`: bank and cash accounts and their movements («Учёт»);
 * - `opex`: regular company payments, including salaries («Регулярные платежи»);
 * - `payrollPayments` and `payrollBonuses`: payouts and bonuses of every employee;
 * - the pay settings on every employee card (`payConfig`, `commissionPct`, `hourlyRate`).
 *
 * A manager (without the owner role) receives the workspace without the first three, except
 * their own payouts and bonuses; a colleague's pay numbers on the employee cards are removed by
 * hideOtherPeoplesPay (manager-pay-protection.ts). A manager's save never changes any of them: the server keeps
 * the values it already has. The legacy interface already shows project economics to the
 * owner only (orderUserCanSeeInternalEconomics); the cost rows of his own projects stay (below).
 */

type JsonObject = Record<string, unknown>;

export const OWNER_ONLY_MONEY_KEYS = ["finance", "opex", "payrollPayments", "payrollBonuses"] as const;
export const EMPLOYEE_PAY_FIELDS = ["payConfig", "commissionPct", "hourlyRate"] as const;

const EMPTY_FINANCE = () => ({ version: 1, accounts: [], transactions: [], importedSources: [] });

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** A manager who is not also the owner: the role that must not see company money. */
export function hidesOwnerMoney(roles: readonly string[]) {
  return roles.includes(ROLE_CODES.MANAGER) && !roles.includes(ROLE_CODES.OWNER);
}

function ownRecord(record: unknown, own: ReadonlySet<string>) {
  if (!isObject(record)) return false;
  return own.has(String(record.userId ?? record.user_id ?? record.employeeId ?? ""));
}

/**
 * Owner, 2026-12-28: a manager sees the profit of his own projects. The project's direct cost
 * counts what the company paid for that project (projectFinanceDirectCost reads the
 * `project_expense` rows of «Учёт»), so those rows of his own projects stay, cut down to what
 * the cost needs: no bank account, note or vendor.
 */
const PROJECT_COST_FIELDS = ["id", "type", "scope", "category", "orderId", "projectExpenseId", "amount", "date"] as const;

function ownProjectCostRows(payload: JsonObject, own: ReadonlySet<string>) {
  const orders = Array.isArray(payload.orders) ? payload.orders.filter(isObject) : [];
  const ownOrders = new Set(
    orders.filter((order) => own.has(String(order.managerId ?? ""))).map((order) => String(order.id ?? "")),
  );
  const finance = isObject(payload.finance) ? payload.finance : {};
  const rows = Array.isArray(finance.transactions) ? finance.transactions.filter(isObject) : [];
  return rows
    .filter((row) => row.type === "expense" && row.category === "project_expense" && row.scope !== "personal"
      && ownOrders.has(String(row.orderId ?? "")))
    .map((row) => {
      const copy: JsonObject = {};
      for (const field of PROJECT_COST_FIELDS) if (field in row) copy[field] = row[field];
      return copy;
    });
}

/** The workspace as a manager sees it: company money removed, their own pay kept. Pure. */
export function withoutOwnerMoney<T extends JsonObject>(payload: T, ownLegacyIds: readonly string[]): T {
  const own = new Set(ownLegacyIds.map(String));
  const result: JsonObject = { ...payload };
  // Empty, well-formed values: the legacy start-up code would otherwise fill a missing
  // `opex` or `finance` with its demo defaults.
  if ("finance" in payload) result.finance = { ...EMPTY_FINANCE(), transactions: ownProjectCostRows(payload, own) };
  if ("opex" in payload) result.opex = [];
  for (const key of ["payrollPayments", "payrollBonuses"] as const) {
    if (key in payload) {
      const value = payload[key];
      result[key] = Array.isArray(value) ? value.filter((record) => ownRecord(record, own)) : [];
    }
  }
  // Employee cards are left to serviceSolutionsForViewer (hideOtherPeoplesPay, owner 2026-12-22):
  // it removes a colleague's pay numbers and keeps how he is paid, which the CRM's screens need.
  return restrictTaskAudience(result, ownLegacyIds) as T;
}

/**
 * Before a manager's save is stored: company money and every pay setting stay exactly as
 * they are on the server, whatever the manager's browser sent. Mutates `next`.
 */
export function keepOwnerMoney(current: JsonObject, next: JsonObject) {
  for (const key of OWNER_ONLY_MONEY_KEYS) {
    if (key in current) next[key] = current[key];
    else delete next[key];
  }
  const currentCards = new Map(
    (Array.isArray(current.users) ? current.users : [])
      .filter(isObject)
      .map((card) => [String(card.id ?? ""), card] as const),
  );
  if (!Array.isArray(next.users)) return next;
  next.users = next.users.map((card) => {
    if (!isObject(card)) return card;
    const stored = currentCards.get(String(card.id ?? ""));
    // A card the server does not have yet (a new employee from the directory) keeps its defaults.
    if (!stored) return card;
    const copy: JsonObject = { ...card };
    for (const field of EMPLOYEE_PAY_FIELDS) {
      if (field in stored) copy[field] = stored[field];
      else delete copy[field];
    }
    return copy;
  });
  return next;
}
