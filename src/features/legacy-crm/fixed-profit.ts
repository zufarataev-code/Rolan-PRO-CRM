/**
 * Fixed monthly costs and owner profit. The item-11 red flag stays on direct
 * costs and project tax; fixed costs are shown beside it and do not change it.
 */

export type FixedCost = {
  name: string;
  amount: number;
  frequency?: "monthly" | "yearly" | "annual" | string;
  active?: boolean;
};

const money = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function monthlyFixedAmount(cost: FixedCost): number {
  if (cost.active === false) return 0;
  const amount = Math.max(0, Number(cost.amount) || 0);
  const frequency = String(cost.frequency || "monthly");
  if (frequency === "yearly" || frequency === "annual") return money(amount / 12);
  return money(amount);
}

export function monthlyFixedTotal(costs: FixedCost[]): number {
  return money(costs.reduce((sum, cost) => sum + monthlyFixedAmount(cost), 0));
}

/** Week uses the payroll formula monthly × 12 / 52. */
export function fixedCostsForPeriod(monthly: number, period: "day" | "week" | "month" | "quarter" | "year"): number {
  const month = Math.max(0, Number(monthly) || 0);
  if (period === "day") return money((month * 12) / 52 / 7);
  if (period === "week") return money((month * 12) / 52);
  if (period === "quarter") return money(month * 3);
  if (period === "year") return money(month * 12);
  return money(month);
}

export function projectContribution(price: number, directCosts: number): number {
  return money(Math.max(0, Number(price) || 0) - Math.max(0, Number(directCosts) || 0));
}

export function periodOwnerProfit(contributions: number, fixedCosts: number, taxPct = 25) {
  const beforeTax = money((Number(contributions) || 0) - (Number(fixedCosts) || 0));
  const tax = beforeTax > 0 ? money(beforeTax * Math.max(0, taxPct) / 100) : 0;
  return { contributions: money(contributions), fixedCosts: money(fixedCosts), beforeTax, tax, net: money(beforeTax - tax) };
}

export function breakEvenMeter(covered: number, fixedMonthly: number) {
  const target = Math.max(0, Number(fixedMonthly) || 0);
  const done = Math.max(0, Number(covered) || 0);
  const pct = target > 0 ? Math.min(100, Math.round((done / target) * 1000) / 10) : 100;
  return {
    covered: money(done),
    target: money(target),
    pct,
    above: money(Math.max(0, done - target)),
    reached: target <= 0 || done >= target,
  };
}

/** Info only. Revenue share of this month's fixed pool. Does not change the red flag. */
export function projectFixedShare(monthlyFixed: number, projectRevenue: number, monthRevenue: number) {
  const share = monthRevenue > 0 ? Math.max(0, projectRevenue) / monthRevenue : 0;
  return money(Math.max(0, monthlyFixed) * share);
}
