import { sourceView } from "@/features/leads/source-tag";
import type { CrmLeadLink, CrmLeadSourceRow } from "@/features/crm-shell/types";

/** Leads of a period by where they came from, and how many of these same leads ordered. */
export function leadSourceRows(leads: { id: string; code: string; detail: string | null }[], links: Record<string, CrmLeadLink | undefined>): CrmLeadSourceRow[] {
  const rows = new Map<string, CrmLeadSourceRow>();
  for (const lead of leads) {
    const view = sourceView(lead.code, lead.detail);
    const row = rows.get(view.key) ?? { code: view.key, label: view.label, color: view.color, leads: 0, bought: 0, sum: 0 };
    row.leads += 1;
    const link = links[lead.id];
    if (link?.ordered) {
      row.bought += 1;
      row.sum = Math.round((row.sum + link.sum) * 100) / 100;
    }
    rows.set(view.key, row);
  }
  return [...rows.values()].sort((a, b) => b.leads - a.leads || b.sum - a.sum);
}

/** The moment a Los Angeles day begins, summer and winter time included. */
export function losAngelesMidnight(day: string) {
  const [year, month, date] = day.split("-").map(Number);
  for (const offset of [7, 8]) {
    const at = new Date(Date.UTC(year, month - 1, date, offset));
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "2-digit", hourCycle: "h23" }).format(at);
    if (hour === "00") return at;
  }
  return new Date(Date.UTC(year, month - 1, date, 8));
}
