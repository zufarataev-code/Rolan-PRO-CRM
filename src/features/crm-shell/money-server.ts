import { bankMoney } from "@/features/bank/service";
import { sourceView } from "@/features/leads/source-tag";
import { periodProfit, type ProjectCosts } from "@/features/crm-shell/profit";
import type { CrmLeadLink, CrmMoneyGroup, CrmPeriodView } from "@/features/crm-shell/types";
import { leadSourceRows, losAngelesMidnight } from "@/features/crm-shell/lead-sources";
import { prisma } from "@/lib/db";

/** The bank must never close the whole screen: without it the other figures still show. */
async function safeBank(from?: string, to?: string) {
  return bankMoney(from, to).catch((error: unknown) => {
    console.error("[crm-shell] bank part of the money screens", error);
    return null;
  });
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
export async function withOverviewMoney(result: Record<string, unknown>, viewer: { owner: boolean; userId: string }) {
  const [newLeads, bank] = await Promise.all([freshLeads(viewer.owner ? null : viewer.userId), viewer.owner ? safeBank() : null]);
  return {
    ...result,
    newLeads,
    bank: bank ? { connected: bank.connected, test: bank.test, cash: bank.cash, syncedAt: bank.syncedAt, needsLogin: bank.accounts.some((account) => account.needsLogin) } : null,
  };
}

export async function withBankMoney(result: Record<string, unknown>) {
  const period = result.period as CrmPeriodView;
  return { ...result, bank: await safeBank(period.start, period.end) };
}

export async function withAnalyticsMoney(result: Record<string, unknown>) {
  const { costs, spentInCrm, leadLinks, ...rest } = result as { costs: ProjectCosts; spentInCrm: CrmMoneyGroup[]; leadLinks: Record<string, CrmLeadLink>; revenue: number; period: CrmPeriodView };
  const { start, end } = rest.period;
  const [bank, leads] = await Promise.all([
    safeBank(start, end),
    prisma.lead
      .findMany({ where: { created_at: { gte: losAngelesMidnight(start), lt: losAngelesMidnight(end) } }, select: { lead_id: true, source_tag: true, source_tag_detail: true } })
      .catch((error: unknown) => {
        console.error("[crm-shell] lead sources", error);
        return null;
      }),
  ]);
  return {
    ...rest,
    profit: periodProfit({ revenue: rest.revenue, costs, bank, spentInCrm }),
    sources: leads ? leadSourceRows(leads.map((lead) => ({ id: lead.lead_id, code: lead.source_tag, detail: lead.source_tag_detail })), leadLinks) : null,
    bankSince: bank?.since ?? null,
  };
}
