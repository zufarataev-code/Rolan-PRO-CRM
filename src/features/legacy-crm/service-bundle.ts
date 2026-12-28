/**
 * Priced composite services. Existing «includes» packages stay free add-ons.
 * A bundle is off unless `bundle === true`. Component units stay as configured:
 * film by sq ft, silicone by sq ft or by linear foot.
 */

export type BundleOffering = {
  id: string;
  name?: string;
  unit?: string;
  pricePerSqft?: number;
  installerRatePerSqft?: number;
  bundle?: boolean;
  bundleComponents?: Array<{ offeringId: string; clientPrice?: number }>;
};

export type BundleComponent = {
  offeringId: string;
  name: string;
  unit: string;
  clientPrice: number;
  installerRate: number;
  role: "film" | "work";
};

const money = (value: number) => Math.round(value * 100) / 100;

export function isBundleOffering(offering: BundleOffering | null | undefined): boolean {
  return offering?.bundle === true && Array.isArray(offering.bundleComponents) && offering.bundleComponents.length > 0;
}

export function bundleComponentsOf(parent: BundleOffering, catalog: BundleOffering[]): BundleComponent[] {
  if (!isBundleOffering(parent)) return [];
  return (parent.bundleComponents || []).flatMap((row) => {
    const child = catalog.find((item) => item.id === row.offeringId);
    if (!child || child.id === parent.id) return [];
    const unit = child.unit || "sqft";
    const clientPrice = Number(row.clientPrice ?? child.pricePerSqft) || 0;
    return [{
      offeringId: child.id,
      name: child.name || child.id,
      unit,
      clientPrice,
      installerRate: Number(child.installerRatePerSqft) || 0,
      role: "work" as const,
    }];
  }).map((row, _index, rows) => {
    const filmId = rows.find((item) => item.unit === "sqft")?.offeringId;
    return { ...row, role: row.offeringId === filmId ? "film" as const : "work" as const };
  });
}

export function bundleFilmComponent(parent: BundleOffering, catalog: BundleOffering[]): BundleComponent | null {
  const rows = bundleComponentsOf(parent, catalog);
  return rows.find((row) => row.unit === "sqft") || null;
}

export function bundleListPrice(parent: BundleOffering, catalog: BundleOffering[]): number {
  const rows = bundleComponentsOf(parent, catalog);
  if (!rows.length) return Number(parent.pricePerSqft) || 0;
  if (rows.every((row) => row.unit === "sqft")) return money(rows.reduce((sum, row) => sum + row.clientPrice, 0));
  return money(bundleFilmComponent(parent, catalog)?.clientPrice || 0);
}

export function bundleClientAmount(component: BundleComponent, qty: number): number {
  return money(Math.max(0, qty) * component.clientPrice);
}

export function bundlePayroll(component: BundleComponent, qty: number, complexity: number, crew: number) {
  const people = Math.max(1, Math.round(crew) || 1);
  const factor = complexity > 0 ? complexity : 1;
  const total = money(Math.max(0, qty) * component.installerRate * factor);
  return { total, each: money(total / people), crew: people, coefficient: factor };
}

export function bundleShowBreakdown(order: { kpShowBundleBreakdown?: boolean } | null | undefined, line?: { showBreakdownToClient?: boolean } | null): boolean {
  return order?.kpShowBundleBreakdown === true || line?.showBreakdownToClient === true;
}

export type KpItem = {
  title_en?: string;
  description_en?: string | null;
  quantity?: number;
  unit_label?: string;
  line_price?: number;
  dynamic_fields?: Record<string, unknown>;
};

/** Default KP: one combined line. Breakdown is opt-in and does not change the total. */
export function foldBundleKpItems<T extends KpItem>(items: T[], showBreakdown: boolean): T[] {
  const children = new Map<string, KpItem[]>();
  for (const item of items) {
    const parentId = String(item.dynamic_fields?.bundle_parent || "");
    if (!parentId) continue;
    const list = children.get(parentId) || [];
    list.push(item);
    children.set(parentId, list);
  }
  if (![...children.keys()].length) return items;
  if (showBreakdown) {
    return items.map((item) => {
      const offeringId = String(item.dynamic_fields?.offering_id || "");
      const kids = children.get(offeringId);
      if (!kids?.length || item.dynamic_fields?.bundle_parent) return item;
      const filmAmount = Number(item.dynamic_fields?.bundle_film_amount ?? item.line_price) || 0;
      return { ...item, line_price: filmAmount };
    });
  }
  const kept: T[] = [];
  for (const item of items) {
    const parentId = String(item.dynamic_fields?.bundle_parent || "");
    if (parentId) continue;
    const offeringId = String(item.dynamic_fields?.offering_id || "");
    const kids = children.get(offeringId) || [];
    if (!kids.length) {
      kept.push(item);
      continue;
    }
    const extra = kids.reduce((sum, kid) => sum + (Number(kid.line_price) || 0), 0);
    const names = kids.map((kid) => kid.title_en).filter(Boolean).join(", ");
    kept.push({
      ...item,
      line_price: money((Number(item.line_price) || 0) + extra),
      description_en: [item.description_en, names ? `Includes: ${names}` : "", "Surface preparation, film installation, silicone edge sealing"].filter(Boolean).join(" · "),
    } as T);
  }
  return kept;
}
