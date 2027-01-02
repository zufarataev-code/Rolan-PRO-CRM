type Row = Record<string, any>;
const rows = (value: unknown): Row[] => (Array.isArray(value) ? value.filter((item) => item && typeof item === "object") : []);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

export const EXPENSE_FAULTS = ["manager", "installer", "film"] as const;

function keep(target: Row, source: Row | undefined, field: string) {
  if (same(target[field], source?.[field])) return;
  if (source?.[field] === undefined) delete target[field];
  else target[field] = source[field];
}

/** The numbers of a person's pay card; how he is paid (the type, an installer's rates) is not among them. */
const PAY_FIELDS = ["profitTerms", "baseSalary", "salesPlan", "monthlySalary", "weeklySalary", "commissionPct", "commissionBase", "payrollStartsOn"] as const;
/** Where an employee is paid and his papers: the owner's and the employee's own, never a colleague's. */
const STAFF_RECORD_FIELDS = ["payoutDetails", "payoutHistory", "staffDocuments", "staffContracts"] as const;
const isSalaryPlan = (plan: Row) => plan.autoFrom === "team" || /^opx_(salary_|owner_salary$|measurer_salary$)/.test(String(plan.id));
const payoutEvents = (order: Row | undefined) => rows(order?.timeline).filter((event) => event.key === "payout_paid");
/** The owner's extra payments to installers (#940): the event's note is the reason of the payment. */
const adjustmentEvents = (order: Row | undefined) => rows(order?.timeline).filter((event) => String(event.key).startsWith("installer_adjustment_"));

/**
 * Owner, 2026-12-22: every manager has his own terms and sees only his own. What the others are paid
 * (terms, salaries, bonuses, payouts) does not leave the server for anyone but the owner. Changes the
 * copy it is given; protectManagerPay puts the server's values back when that browser saves.
 */
export function hideOtherPeoplesPay(copy: Row, ownIds: readonly string[]): void {
  const own = (id: unknown) => ownIds.includes(String(id));
  for (const user of rows(copy.users)) {
    if (own(user.id)) continue;
    delete user.commissionPct;
    for (const field of STAFF_RECORD_FIELDS) delete user[field];
    if (user.payConfig && typeof user.payConfig === "object") for (const field of PAY_FIELDS) delete user.payConfig[field];
  }
  for (const plan of rows(copy.opex)) if (isSalaryPlan(plan) && !own(plan.userId)) delete plan.amount;
  for (const list of ["payrollPayments", "payrollBonuses", "payrollWeekMarks", "payrollAudit"]) if (Array.isArray(copy[list])) copy[list] = copy[list].filter((item: Row) => own(item?.userId));
  const ownNames = rows(copy.users).filter((user) => own(user.id)).map((user) => String(user.name ?? ""));
  for (const order of rows(copy.orders)) {
    for (const payout of rows(order.payouts)) if (!own(payout.userId)) { delete payout.amount; delete payout.label; }
    if (Array.isArray(order.installerAdjustments)) order.installerAdjustments = order.installerAdjustments.filter((item: Row) => own(item?.userId));
    for (const event of adjustmentEvents(order)) if (event.note !== undefined) event.note = "";
    for (const event of payoutEvents(order)) {
      const name = String(event.note ?? "").match(/^Выплачено (.*?): /)?.[1];
      if (event.note !== undefined && !(name && ownNames.includes(name))) event.note = name ? `Выплачено ${name}` : "";
    }
  }
}

/**
 * Owner, 2026-12-22: the manager keeps the CRM himself and is paid from what it holds. What decides
 * his pay is the owner's: the pay switches, everybody's pay terms and payouts, «Проверено» on a closed project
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
      const person = people.get(String(user.id));
      if (!person) continue; // a card the directory has just added: nothing is stored for it yet
      keep(user, person, "commissionPct");
      const stored = person.payConfig;
      if (stored && user.payConfig && typeof user.payConfig === "object") for (const field of ["type", ...PAY_FIELDS]) keep(user.payConfig, stored, field);
      else keep(user, person, "payConfig"); // dropped, or filled with a browser's own defaults
    }
    const plans = new Map(rows(current.opex).filter(isSalaryPlan).map((plan) => [String(plan.id), plan]));
    for (const plan of rows(next.opex)) if (plans.has(String(plan.id))) keep(plan, plans.get(String(plan.id)), "amount");
    for (const list of ["payrollPayments", "payrollWeekMarks", "payrollAudit"]) keep(next, current, list);
  }
  for (const order of rows(next.orders)) {
    const previous = before.get(String(order.id));
    if (!owner) {
      keep(order, previous, "costsReviewed");
      keep(order, previous, "paymentCorrections");
      // Managers may still record receipts, but cannot rewrite an owner's adjustment.
      const corrected = new Set(rows(previous?.paymentCorrections).map(item => item.paymentId));
      if (corrected.size && Array.isArray(order.payments)) {
        const ledger = new Map(rows(previous?.payments).map(item => [item.id, item]));
        order.payments = [...rows(order.payments).filter(item => !corrected.has(item.id)),
          ...[...corrected].map(id => ledger.get(id)).filter(Boolean)];
        order.paid = Math.round(rows(order.payments).reduce((n, item) => n + (Number(item.amount) || 0), 0) * 100) / 100;
      }
      const paid = new Map(rows(previous?.payouts).map((item) => [String(item.id), item]));
      for (const payout of rows(order.payouts)) for (const field of ["amount", "label"]) if (paid.has(String(payout.id))) keep(payout, paid.get(String(payout.id)), field);
      keep(order, previous, "installerAdjustments");
      for (const kind of [payoutEvents, adjustmentEvents]) {
        const events = kind(previous);
        kind(order).forEach((event, index) => { if (events[index] && same(events[index].at, event.at)) keep(event, events[index], "note"); });
      }
    }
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

/**
 * The office save of anyone but the owner carries other people's cards without their staff records
 * (hideOtherPeoplesPay): the server's own come back. An employee's own record is his to change.
 * An installer's save does not pass here: field-workspace.ts merges only his own card.
 */
export function protectStaffRecords(current: Row, next: Row, ownIds: readonly string[]): void {
  const people = new Map(rows(current.users).map((user) => [String(user.id), user]));
  for (const user of rows(next.users)) {
    const person = people.get(String(user.id));
    const own = ownIds.includes(String(user.id));
    for (const field of STAFF_RECORD_FIELDS) if (!own || user[field] === undefined) keep(user, person, field);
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
