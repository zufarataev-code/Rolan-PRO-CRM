/** Completed-project economics. Margin is pre-tax. Auto purchase of a shortage stays off unless asked. */

export type WindowSize = { widthIn: number; heightIn: number; qty?: number };

export type CostLine = { label: string; amount: number };

export function windowFilmSqft(windows: WindowSize[]): number {
  return Math.round(windows.reduce((sum, window) => {
    const width = Math.max(0, Number(window.widthIn) || 0);
    const height = Math.max(0, Number(window.heightIn) || 0);
    const qty = Math.max(0, Number(window.qty) || 1);
    return sum + (width * height / 144) * qty;
  }, 0) * 100) / 100;
}

export function filmShortage(neededSqft: number, onHandSqft: number): number {
  return Math.max(0, Math.round((neededSqft - Math.max(0, onHandSqft)) * 100) / 100);
}

/** A purchase draft at the purchase price. It is not created while autoPurchase is off. */
export function shortagePurchaseDraft(shortageSqft: number, purchasePricePerSqft: number, autoPurchase = false) {
  const qty = Math.max(0, shortageSqft);
  const price = Math.max(0, Number(purchasePricePerSqft) || 0);
  return {
    create: autoPurchase && qty > 0,
    qtySqft: qty,
    unitPrice: price,
    total: Math.round(qty * price * 100) / 100,
  };
}

export function preTaxMargin(revenue: number, costs: number): number {
  const income = Math.max(0, Number(revenue) || 0);
  if (income <= 0) return 0;
  return (income - Math.max(0, Number(costs) || 0)) / income;
}

export const MARGIN_FLOOR = 0.2;

export function priceNeedsOwnerApproval(revenue: number, costs: number): boolean {
  return preTaxMargin(revenue, costs) < MARGIN_FLOOR - 1e-9;
}

export function costBreakdown(lines: CostLine[]) {
  const items = lines.map((line) => ({ label: line.label, amount: Math.round((Number(line.amount) || 0) * 100) / 100 }));
  const total = Math.round(items.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
  return { items, total };
}
