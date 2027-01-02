import { sourceView } from "@/features/leads/source-tag";
import type { CrmLeadLink } from "./types";

export const googleLead = (code: string) => code === "google_ads" || code === "google_lead_form";
const cents = (n: number) => Math.round(n * 100) / 100;
type Spend = { day: string; id: string; name: string; amount: number; clicks: number; impressions: number; imported: string };
type Lead = { id: string; code: string; detail: string | null };
type Channel = { key: string; label: string; leads: number; projects: number; orders: number; paid: number };
type Delivery = { key: string; label: string; amount: number; clicks: number; impressions: number };

// Count conversions inside the acquired cohort. A click or a visit is never itself a CRM lead.
export function adReport(leads: Lead[] | null, links: Record<string, CrmLeadLink>, spend: Spend[] | null) {
  const groups = new Map<string, Channel>();
  const campaigns = new Map<string, Delivery>();
  const days = new Map<string, Delivery>();
  for (const lead of leads ?? []) {
    const {key,label} = sourceView(googleLead(lead.code) ? "google_ads" : lead.code, lead.detail);
    const row = groups.get(key) ?? {key, label, leads: 0, projects: 0, orders: 0, paid: 0};
    row.leads++;
    const link = links[lead.id];
    if (link?.projectId && !link.archived) {
      row.projects++;
      if (link.ordered) row.orders++;
      if (link.paid > 0) row.paid++;
    }
    groups.set(key, row);
  }
  let total = 0, imported = "";
  function add(map: Map<string, Delivery>, key: string, label: string, item: Spend) {
    const row = map.get(key) ?? {key, label, amount: 0, clicks: 0, impressions: 0};
    row.amount += item.amount;
    row.clicks += item.clicks;
    row.impressions += item.impressions;
    map.set(key, row);
  }
  for (const item of spend ?? []) {
    add(campaigns, item.id, item.name, item);
    add(days, item.day, item.day, item);
    if (item.imported > imported) imported = item.imported;
    total += item.amount;
  }
  const ads = groups.get("google_ads");
  const per = (n?: number) => n && spend?.length ? cents(cents(total) / n) : null;
  return {
    count: leads?.length ?? null, channels: [...groups.values()].sort((a,b) => b.leads - a.leads),
    campaigns: [...campaigns.values()].sort((a,b) => b.amount - a.amount),
    days: [...days.values()].sort((a,b) => b.key.localeCompare(a.key)),
    cost: spend?.length ? cents(total) : null, imported, cpl: per(ads?.leads), costPerOrder: per(ads?.orders),
  };
}
export type AdvertisingData = ReturnType<typeof adReport> & { label: string; calendarDays: number };
