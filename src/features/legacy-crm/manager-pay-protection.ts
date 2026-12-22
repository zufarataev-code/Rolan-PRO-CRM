type Row = Record<string, any>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export const EXPENSE_FAULTS = ["manager", "installer", "film"] as const;

function keep(target: Row, source: Row | undefined, field: string) {
  if (same(target[field], source?.[field])) return;
  if (source?.[field] === undefined) delete target[field];
  else target[field] = source[field];
}

/**
 * Owner, 2026-12-22: the manager keeps the CRM himself and is paid from what it holds. What decides
 * his pay is the owner's: the pay switches, the dated pay terms, «Проверено» on a closed project
 * without costs and, until the owner turns it off, «Чья ошибка» on a cost. A save from anyone else
 * keeps the server's value of these fields and passes with everything else in it: nothing is refused.
 * Not a business-rule check, so it holds in the testing mode too.
 */
export function protectManagerPay(current: Row, next: Row, owner: boolean, managerIds: readonly string[] = []): void {
  const before = new Map(rows(current.orders).map((order) => [String(order.id), order]));
  const settings = (current.settings ?? {}) as Row;
  const ownerOnlyFault = settings.managerPay?.faultOwnerOnly !== false;
  if (!owner) {
    if (next.settings && typeof next.settings === "object") keep(next.settings, settings, "managerPay");
    const people = new Map(rows(current.users).map((user) => [String(user.id), user]));
    for (const user of rows(next.users)) {
      const stored = people.get(String(user.id))?.payConfig;
      if (user.payConfig && typeof user.payConfig === "object") keep(user.payConfig, stored, "profitTerms");
      else if (stored?.profitTerms) user.payConfig = stored;
    }
  }
  for (const order of rows(next.orders)) {
    const previous = before.get(String(order.id));
    if (!owner) keep(order, previous, "costsReviewed");
    const mayMark = owner || (!ownerOnlyFault && managerIds.includes(String(previous?.managerId ?? order.managerId)));
    const costs = rows(order.extraExpenses);
    if (!costs.length) continue;
    const stored = mayMark ? null : new Map(rows(previous?.extraExpenses).map((item) => [String(item.id), item]));
    for (const expense of costs) {
      if (stored) keep(expense, stored.get(String(expense.id)), "fault");
      if (expense.fault !== undefined && !EXPENSE_FAULTS.includes(expense.fault)) delete expense.fault;
    }
  }
}

/** What a manager's browser gets of the pay switches: how his own marks work, not the owner's thresholds. */
export function managerPaySettingsForViewer(settings: Row): void {
  if (!settings?.managerPay || typeof settings.managerPay !== "object") return;
  const { faultOwnerOnly, holdWithoutCosts } = settings.managerPay as Row;
  settings.managerPay = {
    ...(faultOwnerOnly === undefined ? {} : { faultOwnerOnly }),
    ...(holdWithoutCosts === undefined ? {} : { holdWithoutCosts }),
  };
}
