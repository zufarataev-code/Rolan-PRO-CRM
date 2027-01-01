type Order = Record<string, unknown>;
const CLOSED_INSTALLATION = new Set(["installation_done", "act_signed", "payment_received", "completed", "review_received"]);

function canonical(value: unknown): string {
  return JSON.stringify(Array.isArray(value) ? value : [], (_key, item) =>
    item && typeof item === "object" && !Array.isArray(item)
      ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
      : item);
}

/** Extra pay can only be newly entered or changed after installation is completed.
 * Historic existing adjustments are never erased or made a blocker for unrelated edits.
 * Non-owner writes are separately protected by protectManagerPay.
 */
export function installerAdjustmentChangeAllowed(previous: Order | undefined, next: Order): boolean {
  return canonical(previous?.installerAdjustments) === canonical(next.installerAdjustments)
    || CLOSED_INSTALLATION.has(String(next.status ?? ""));
}
