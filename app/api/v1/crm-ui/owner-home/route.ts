import type { NextRequest } from "next/server";

import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { apiError, apiSuccess } from "@/lib/http/api-response";
import { getEnv } from "@/lib/env";
import { runCrmEngine } from "@/features/crm-shell/engine";
import { readViewerWorkspace } from "../../legacy-crm/state/route";
import { GET as readConsultations } from "../../consultations/route";
import { prisma } from "@/lib/db";
import { withOverviewMoney } from "@/features/crm-shell/money-server";
import { businessRules } from "@/features/crm-shell/contact-field-rules";
import { losAngelesMidnight } from "@/features/crm-shell/lead-sources";
import { aggregateDistricts } from "@/features/crm-shell/districts";
import {
  monthlyFixedFromOpex,
  ownerCashflow,
  ownerClaims,
  ownerFunnel,
  ownerPeriodLabel,
  ownerPeriodRange,
  ownerProfitBlock,
  ownerSources,
  pendingMaterials,
  type OwnerOrder,
  type OwnerPeriod,
} from "@/features/crm-shell/owner-home";
import type { CrmCalendar, CrmOverview, CrmProjectsBoard } from "@/features/crm-shell/types";

export const dynamic = "force-dynamic";

const PERIODS = new Set<OwnerPeriod>(["week", "month", "quarter", "year"]);

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, [ROLE_CODES.OWNER]);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "CRM access denied.");
  const raw = request.nextUrl.searchParams.get("period") ?? "week";
  const period = (PERIODS.has(raw as OwnerPeriod) ? raw : "week") as OwnerPeriod;
  const shift = Number(request.nextUrl.searchParams.get("shift") ?? "0");
  const viewed = await readViewerWorkspace(auth.session);
  if (!viewed) return apiError(404, "workspace_not_initialized", "CRM workspace is not initialized.");
  const payload = viewed.payload;

  const viewer = {
    legacyUserIds: auth.session.user.legacy_user_ids ?? [],
    role: "owner" as const,
    timeZone: "America/Los_Angeles",
  };
  const range = ownerPeriodRange(period, Number.isFinite(shift) ? shift : 0);
  let overview: CrmOverview;
  let board: CrmProjectsBoard;
  let calendar: CrmCalendar;
  try {
    const { readProjectCostCache, scheduleProjectCostRefresh } = await import("@/features/crm-shell/project-cost-cache");
    const costs = await readProjectCostCache(payload, viewed.revision);
    if (costs.missing) scheduleProjectCostRefresh(payload);
    overview = await withOverviewMoney(
      runCrmEngine<Record<string, unknown>>(payload, viewer, { model: "overview", period, shift: Number.isFinite(shift) ? shift : 0 }, undefined, { costCache: costs.cache }),
      { owner: true, userId: auth.session.user.user_id },
    ) as unknown as CrmOverview;
    board = runCrmEngine<CrmProjectsBoard>(payload, viewer, { model: "projects" }, undefined, { costCache: costs.cache });
    const consultationsResponse = await readConsultations(request).catch(() => null);
    const consultations = consultationsResponse?.ok ? ((await consultationsResponse.json()) as { data?: { items?: unknown[] } }).data?.items : undefined;
    const mapFrom = new Date();
    mapFrom.setDate(mapFrom.getDate() - 21);
    const mapTo = new Date();
    mapTo.setDate(mapTo.getDate() + 14);
    const ymd = (date: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    calendar = runCrmEngine<CrmCalendar>(payload, viewer, { model: "calendar", from: ymd(mapFrom), to: ymd(mapTo) }, undefined, { consultations: Array.isArray(consultations) ? consultations : undefined });
    if (calendar.map) calendar.map = { ...calendar.map, key: getEnv().googleMapsApiKey };
  } catch (error) {
    console.error("[crm-shell] owner home", error);
    return apiError(500, "calculation_failed", "Не удалось посчитать данные.");
  }

  const settings = (payload.settings && typeof payload.settings === "object" ? payload.settings : {}) as Record<string, unknown>;
  const rules = businessRules(settings.businessRules ?? settings);
  const orders = (Array.isArray(payload.orders) ? payload.orders : []) as OwnerOrder[];
  const clients = (Array.isArray(payload.clients) ? payload.clients : []) as { id: string; name?: string; address?: string; addressCity?: string; addressNeighborhood?: string }[];
  const cards = board.columns.filter((column) => column.id !== "done").flatMap((column) => column.cards);
  const revenue = new Map(board.columns.flatMap((column) => column.cards).map((card) => [card.id, card.sum]));

  const [leads, spendRows] = await Promise.all([
    prisma.lead.findMany({
      where: { created_at: { gte: losAngelesMidnight(range.start), lt: losAngelesMidnight(range.end) } },
      select: { lead_id: true, source_tag: true, source_tag_detail: true, created_at: true },
    }).catch(() => null),
    prisma.googleAdsDailyCost.findMany({
      where: { segments_date: { gte: new Date(`${range.start}T00:00:00Z`), lt: new Date(`${range.end}T00:00:00Z`) } },
      select: { cost_amount: true },
    }).catch(() => null),
  ]);

  const spend = spendRows && spendRows.length ? Math.round(spendRows.reduce((sum, row) => sum + Number(row.cost_amount), 0) * 100) / 100 : null;
  const slaHours = Math.max(1, Number((settings.claimRules as { slaHours?: number } | undefined)?.slaHours) || 48);
  const districts = aggregateDistricts({
    orders: orders as never,
    clients,
    period: "12",
    geocache: payload.geocache as never,
    revenueOf: (order) => revenue.get(order.id) ?? 0,
    canSeeMoney: () => true,
  });

  return apiSuccess({
    period,
    shift: Number.isFinite(shift) ? shift : 0,
    range,
    label: ownerPeriodLabel(period, range),
    overview,
    funnel: ownerFunnel({ leads: (leads ?? []).map((lead) => ({ createdAt: lead.created_at })), orders, range }),
    sources: ownerSources((leads ?? []).map((lead) => ({ id: lead.lead_id, code: lead.source_tag, detail: lead.source_tag_detail })), spend),
    leadsLoaded: leads != null,
    profit: ownerProfitBlock({
      contribution: overview.periodPulse?.totals.net ?? 0,
      monthlyFixed: monthlyFixedFromOpex(payload.opex),
      period,
      taxPercent: rules.taxPercent,
    }),
    marginFloor: rules.marginThresholdPercent,
    marginQueue: cards
      .filter((card) => card.marginPct != null && card.marginPct < rules.marginThresholdPercent)
      .sort((a, b) => (a.marginPct ?? 0) - (b.marginPct ?? 0))
      .slice(0, 8)
      .map((card) => ({ id: card.id, client: card.client, number: card.number, marginPct: card.marginPct, sum: card.sum })),
    claims: ownerClaims(orders, clients, slaHours),
    claimSlaHours: slaHours,
    cashflow: ownerCashflow({
      owed: overview.owedTotal ?? null,
      payroll: overview.payrollDue ?? null,
      materials: pendingMaterials(orders),
    }),
    calendar,
    districts: { period: "12", showMoney: districts.showMoney, rows: districts.rows },
  });
}
