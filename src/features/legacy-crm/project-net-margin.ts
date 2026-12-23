/**
 * Owner rule, 2026-12-22. Net margin = (price − direct costs − tax) / price.
 * Tax is 25% of the pre-tax profit, and only when that profit is positive.
 * The floor is 20%. Both percents are settings. Enforcement stays off until
 * `marginGuardEnabled` is true.
 */

export const DEFAULT_MARGIN_TAX_PCT = 25;
export const DEFAULT_MARGIN_FLOOR_PCT = 20;

export type MarginInput = {
  price: number;
  film?: number;
  consumables?: number;
  labor?: number;
  commission?: number;
  taxPct?: number;
  floorPct?: number;
};

export type MarginResult = {
  price: number;
  directCosts: number;
  preTax: number;
  tax: number;
  net: number;
  marginPct: number;
  floorPct: number;
  taxPct: number;
  redFlag: boolean;
};

const money = (value: number) => Math.round((Number(value) || 0) * 100) / 100;

export function projectNetMargin(input: MarginInput): MarginResult {
  const price = Math.max(0, Number(input.price) || 0);
  const directCosts = money(
    Math.max(0, Number(input.film) || 0)
    + Math.max(0, Number(input.consumables) || 0)
    + Math.max(0, Number(input.labor) || 0)
    + Math.max(0, Number(input.commission) || 0),
  );
  const taxPct = input.taxPct == null ? DEFAULT_MARGIN_TAX_PCT : Math.max(0, Number(input.taxPct) || 0);
  const floorPct = input.floorPct == null ? DEFAULT_MARGIN_FLOOR_PCT : Math.max(0, Number(input.floorPct) || 0);
  const preTax = money(price - directCosts);
  const tax = preTax > 0 ? money(preTax * taxPct / 100) : 0;
  const net = money(preTax - tax);
  const marginPct = price > 0 ? money((net / price) * 100) : 0;
  return {
    price,
    directCosts,
    preTax,
    tax,
    net,
    marginPct,
    floorPct,
    taxPct,
    redFlag: price > 0 && marginPct < floorPct,
  };
}

export function marginGuardBlocksSale(enabled: boolean, result: MarginResult, approval?: string | null): boolean {
  return enabled === true && result.redFlag && approval !== "approved";
}
