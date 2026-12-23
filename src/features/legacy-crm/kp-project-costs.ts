/** Item 21. Small-consumables rate and the internal KP margin. The live switch is off until the owner turns it on. */

export type ConsumablesRateInput = {
  purchases: number;
  installedSqft: number;
  manualRate: number;
  /** Below this installed area the rolling rate is too thin and the manual rate is used. */
  minSqft?: number;
};

export function smallConsumablesRate(input: ConsumablesRateInput) {
  const purchases = Math.max(0, Number(input.purchases) || 0);
  const installedSqft = Math.max(0, Number(input.installedSqft) || 0);
  const manualRate = Math.max(0, Number(input.manualRate) || 0);
  const minSqft = input.minSqft == null ? 50 : Math.max(0, input.minSqft);
  if (purchases > 0 && installedSqft >= minSqft) {
    return { rate: purchases / installedSqft, source: "rolling" as const, purchases, installedSqft };
  }
  return { rate: manualRate, source: "manual" as const, purchases, installedSqft };
}

export function projectConsumablesAllocation(rate: number, sqft: number) {
  return Math.round(Math.max(0, Number(rate) || 0) * Math.max(0, Number(sqft) || 0) * 100) / 100;
}

export type KpMarginInput = {
  price: number;
  film: number;
  consumables: number;
  labor: number;
  commission: number;
  extras?: number;
  silicone?: number;
  taxPct?: number;
  floorPct?: number;
};

function money(value: number) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

/** Net margin = (price − direct costs − tax) / price. Tax is 25% of a positive pre-tax profit. */
export function kpNetMargin(input: KpMarginInput) {
  const price = Math.max(0, Number(input.price) || 0);
  const direct = money(
    Math.max(0, Number(input.film) || 0)
    + Math.max(0, Number(input.consumables) || 0)
    + Math.max(0, Number(input.labor) || 0)
    + Math.max(0, Number(input.commission) || 0)
    + Math.max(0, Number(input.extras) || 0)
    + Math.max(0, Number(input.silicone) || 0),
  );
  const preTax = money(price - direct);
  const taxPct = input.taxPct == null ? 25 : Math.max(0, input.taxPct);
  const floorPct = input.floorPct == null ? 20 : Math.max(0, input.floorPct);
  const tax = preTax > 0 ? money(preTax * taxPct / 100) : 0;
  const net = money(preTax - tax);
  const marginPct = price > 0 ? money((net / price) * 100) : 0;
  return { price, direct, preTax, tax, net, marginPct, floorPct, taxPct, redFlag: price > 0 && marginPct < floorPct };
}

/** Silicone stays a material of its service. Electrical and packing stay out of the pool. */
export function supplyCountsInSmallPool(supply: { name?: string; category?: string } | null | undefined) {
  if (!supply) return false;
  if (/силикон/i.test(String(supply.name || ""))) return false;
  const category = String(supply.category || "installation");
  return category === "installation" || category === "cleaning";
}
