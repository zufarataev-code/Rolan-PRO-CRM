import { bankMoney } from "@/features/bank/service";
import { sourceView } from "@/features/leads/source-tag";
import { periodProfit, type ProjectCosts } from "@/features/crm-shell/profit";
import type { CrmLeadIntake, CrmLeadLink, CrmLeadSourceRow, CrmMissedRow, CrmMoneyGroup, CrmOwnerHome, CrmPeriodView } from "@/features/crm-shell/types";
import { leadSourceRows, losAngelesMidnight } from "@/features/crm-shell/lead-sources";
import { prisma } from "@/lib/db";
import { AD_DELIVERY_WORKSPACE } from "@/features/advertising-delivery/evidence";
import { advertisingDeliveryReport, advertisingFunnel, type AdOutcome } from "@/features/advertising-delivery/report";

export const LEAD_CALL_SLA_HOURS = 24;
export const PROPOSAL_FOLLOW_UP_DAYS = 3;

function laDayKey(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

function laWeekStart(day: string) {
  const noon = new Date(`${day}T12:00:00`);
  const shift = (noon.getDay() + 6) % 7;
  noon.setDate(noon.getDate() - shift);
  return `${noon.getFullYear()}-${String(noon.getMonth() + 1).padStart(2, "0")}-${String(noon.getDate()).padStart(2, "0")}`;
}

function sourceRows(leads: { lead_id: string; source_tag: string; source_tag_detail: string | null }[]): CrmLeadSourceRow[] {
  return leadSourceRows(leads.map((lead) => ({ id: lead.lead_id, code: lead.source_tag, detail: lead.source_tag_detail })), {});
}

async function ownerLeadHome(): Promise<Pick<CrmOwnerHome, "leads" | "missed">> {
  const today = laDayKey();
  const monthStart = `${today.slice(0, 8)}01`;
  const weekStart = laWeekStart(today);
  const slaBefore = new Date(Date.now() - LEAD_CALL_SLA_HOURS * 3_600_000);
  try {
    const [monthLeads, missedLeads] = await Promise.all([
      prisma.lead.findMany({
        where: { created_at: { gte: losAngelesMidnight(monthStart) } },
        select: { lead_id: true, source_tag: true, source_tag_detail: true, created_at: true },
      }),
      prisma.lead.findMany({
        where: { pipeline_status: { status_code: "NEW_LEAD" }, contact_tag: null, created_at: { lte: slaBefore } },
        orderBy: { created_at: "asc" },
        take: 12,
        select: { lead_id: true, name: true, phone: true, email: true, created_at: true, assigned_manager: { select: { full_name: true } } },
      }),
    ]);
    const inRange = (from: string) => monthLeads.filter((lead) => laDayKey(lead.created_at) >= from);
    const todayLeads = inRange(today);
    const weekLeads = inRange(weekStart);
    const leads: CrmLeadIntake = {
      today: todayLeads.length,
      week: weekLeads.length,
      month: monthLeads.length,
      sources: { today: sourceRows(todayLeads), week: sourceRows(weekLeads), month: sourceRows(monthLeads) },
    };
    const missed: CrmMissedRow[] = missedLeads.map((lead) => ({
      kind: "lead",
      id: lead.lead_id,
      href: "/crm/leads",
      manager: lead.assigned_manager?.full_name || "Без менеджера",
      client: lead.name || "Клиент",
      sum: null,
      days: Math.max(1, Math.floor((Date.now() - lead.created_at.getTime()) / 86_400_000)),
      reason: `Лид без звонка дольше ${LEAD_CALL_SLA_HOURS} ч`,
      phone: lead.phone,
      email: lead.email,
      touches: [],
    }));
    return { leads, missed };
  } catch (error) {
    console.error("[crm-shell] owner lead home", error);
    return { leads: null, missed: [] };
  }
}

/** The bank must never close the whole screen: without it the other figures still show. */
async function safeBank(from?: string, to?: string) {
  return bankMoney(from, to).catch((error: unknown) => {
    console.error("[crm-shell] bank part of the money screens", error);
    return null;
  });
}

/** Same owner-facing summary for a full home load and a period-only refresh. */
export async function readOverviewBank(period?: { start: string; end: string }) {
  const bank = await safeBank(period?.start, period?.end);
  return bank ? { connected: bank.connected, test: bank.test, cash: bank.cash, syncedAt: bank.syncedAt, needsLogin: bank.accounts.some((account) => account.needsLogin), balanceDates: bank.accounts.map(account => ({ institution: account.institution, mask: account.mask, updatedAt: account.balanceUpdatedAt, needsLogin: account.needsLogin })), advertisingByDay: bank.advertisingByDay } : null;
}

const FRESH_DAYS = 14;

/** New website and call leads without a mark that somebody called; a manager sees only their own. */
async function freshLeads(managerId: string | null) {
  const where = {
    pipeline_status: { status_code: "NEW_LEAD" },
    contact_tag: null,
    created_at: { gte: new Date(Date.now() - FRESH_DAYS * 86_400_000) },
    ...(managerId ? { assigned_manager_id: managerId } : {}),
  };
  try {
    const [count, latest] = await Promise.all([
      prisma.lead.count({ where }),
      prisma.lead.findMany({ where, orderBy: { created_at: "desc" }, take: 3, select: { lead_id: true, name: true, source_tag: true, source_tag_detail: true, created_at: true } }),
    ]);
    return {
      count,
      days: FRESH_DAYS,
      latest: latest.map((lead) => ({ id: lead.lead_id, name: lead.name ?? "", source: sourceView(lead.source_tag, lead.source_tag_detail).label, at: lead.created_at.toISOString() })),
    };
  } catch (error) {
    console.error("[crm-shell] fresh leads", error);
    return null;
  }
}

/** «Главная»: leads nobody called for everyone, the bank balance for the owner only. */
export async function withOverviewMoney(result: Record<string, unknown>, viewer: { owner: boolean; userId: string }, period?: { start: string; end: string }) {
  const [newLeads, bank, leadHome] = await Promise.all([
    freshLeads(viewer.owner ? null : viewer.userId),
    viewer.owner ? readOverviewBank(period) : null,
    viewer.owner ? ownerLeadHome() : Promise.resolve(null),
  ]);
  const missedKp = Array.isArray(result.missedKp) ? (result.missedKp as CrmMissedRow[]) : [];
  return {
    ...result,
    newLeads,
    bank,
    ownerHome: viewer.owner
      ? {
          leads: leadHome?.leads ?? null,
          missed: [...(leadHome?.missed ?? []), ...missedKp].sort((a, b) => b.days - a.days).slice(0, 16),
          leadCallSlaHours: LEAD_CALL_SLA_HOURS,
          proposalFollowUpDays: PROPOSAL_FOLLOW_UP_DAYS,
        }
      : null,
  };
}

export async function withBankMoney(result: Record<string, unknown>) {
  const period = result.period as CrmPeriodView;
  return { ...result, bank: await safeBank(period.start, period.end) };
}

export async function withAnalyticsMoney(result: Record<string, unknown>) {
  const { costs, spentInCrm, leadLinks, advertisingOutcomes, ...rest } = result as { costs: ProjectCosts; spentInCrm: CrmMoneyGroup[]; leadLinks: Record<string, CrmLeadLink>; advertisingOutcomes?:Record<string,AdOutcome>; revenue: number; period: CrmPeriodView };
  const { start, end } = rest.period;
  const [bank, leads, observed, evidence] = await Promise.all([
    safeBank(start, end),

    prisma.lead
      .findMany({ where: { created_at: { gte: losAngelesMidnight(start), lt: losAngelesMidnight(end) } }, select: { lead_id: true, source_tag: true, source_tag_detail: true,created_at:true } })
      .catch((error: unknown) => {
        console.error("[crm-shell] lead sources", error);
        return null;
      }),
    advertisingOutcomes ? prisma.googleAdsDailyCost.findMany({where:{segments_date:{gte:new Date(start+"T00:00:00Z"),lt:new Date(end+"T00:00:00Z")}},select:{customer_id:true,currency:true,segments_date:true,cost_amount:true}}).catch(()=>null) : Promise.resolve(null),
    advertisingOutcomes ? prisma.legacyWorkspace.findUnique({where:{workspace_id:AD_DELIVERY_WORKSPACE},select:{payload:true}}).catch(()=>undefined) : Promise.resolve(undefined),
  ]);
  const mapLead=(lead:{lead_id:string;source_tag:string;source_tag_detail:string|null})=>({id:lead.lead_id,code:lead.source_tag,detail:lead.source_tag_detail});
  const sourceLeads=leads?.map(mapLead)??null;
  const delivery=advertisingOutcomes?advertisingDeliveryReport({range:{start,end},today:laDayKey(),evidence:evidence===undefined?null:evidence?.payload,observed}):null;
  const closedLeads=delivery?leads?.filter(lead=>laDayKey(lead.created_at)<delivery.closedEnd).map(mapLead)??null:null;
  return {
    ...rest,
    ...(delivery&&advertisingOutcomes?{advertising:{
      bank:bank?.connected&&!bank.test&&bank.since&&bank.since<=start ? bank.advertisingChannels : null,
      delivery,
      funnel:advertisingFunnel(sourceLeads,advertisingOutcomes??{}),
      closedFunnel:advertisingFunnel(closedLeads,advertisingOutcomes),
    }}:{}),
    profit: periodProfit({ revenue: rest.revenue, costs, bank, spentInCrm }),
    sources: leads ? leadSourceRows(leads.map((lead) => ({ id: lead.lead_id, code: lead.source_tag, detail: lead.source_tag_detail })), leadLinks) : null,
    bankSince: bank?.since ?? null,
  };
}
