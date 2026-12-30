/**
 * Leads analytics (Owner, 2026-12-19): «аналитика по лидам — сколько лидов, откуда шло и сколько из них заказали,
 * по дням, неделям». It reads the same leads the leads screen lists (already cut to the chosen period) and the
 * projects made from them (lead links: the board's own column, order and money from the legacy engine),
 * so it never counts a second time what the CRM already counts.
 */

import type { CrmLeadLink } from "./types";
import { STAGE_BASE, STAGE_NEON } from "./status-colors";
import { leadScaleStep, type LeadRow } from "./leads";
import { periodDate, periodDayKey } from "./period";
import { sourceView } from "@/features/leads/source-tag";

/** Board columns in their order; a lead's project «reached» a step when its column is at or after it. */
const BOARD_ORDER = ["lead", "consult", "measure", "proposal", "install", "payment", "done"];
const boardIndex = (stage: string | undefined) => (stage ? BOARD_ORDER.indexOf(stage) : -1);

export type LeadAnalyticsRow = Pick<LeadRow, "id" | "sourceTag" | "sourceDetail" | "receivedAt" | "contactTag" | "stageCode" | "stageClosed" | "converted" | "outcomeStage">;

/** What became of one lead, step by step. */
export function leadOutcome(row: LeadAnalyticsRow, given?: CrmLeadLink) {
  // An archived project (a duplicate, a test) is out of the analytics, as the archive window promises.
  const link = given && !given.archived ? given : undefined;
  const project = row.converted || !!link;
  const step = boardIndex(link?.stage);
  const paid = !!link && link.paid > 0;
  const ordered = !!link && (link.ordered || paid);
  return {
    reached: row.contactTag === "REACHED" || leadScaleStep(row) >= 2 || project,
    // Keep the operational funnel separate from explicitly marked calls and sales evidence.
    reachedTagged: row.contactTag === "REACHED",
    verifiedWon: !given?.archived && row.outcomeStage === "CLOSED_WON",
    project,
    measure: ordered || step >= boardIndex("measure"),
    proposal: ordered || step >= boardIndex("proposal"),
    ordered,
    paid,
    sum: ordered ? link?.sum ?? 0 : 0,
    paidSum: link?.paid ?? 0,
  };
}

/**
 * One colour per step (Owner, 2026-12-26: the bars must be coloured and neon). The colours are those of the
 * projects board, so a stage looks the same on both screens; «Проект» is no column there and has its own.
 * `neon` is the bright tone of the bar he approved for the board the same day; `color` is for captions.
 */
export const LEAD_FUNNEL_STEPS = [
  { key: "leads", title: "Лиды", color: STAGE_BASE.lead, neon: STAGE_NEON.lead },
  { key: "reached", title: "Контакт / проект", color: STAGE_BASE.consult, neon: STAGE_NEON.consult },
  { key: "project", title: "Проект", color: STAGE_BASE.production, neon: STAGE_NEON.production },
  { key: "measure", title: "Замер", color: STAGE_BASE.measure, neon: STAGE_NEON.measure },
  { key: "proposal", title: "КП", color: STAGE_BASE.proposal, neon: STAGE_NEON.proposal },
  { key: "ordered", title: "Заказы по этапу", color: STAGE_BASE.install, neon: STAGE_NEON.install },
  { key: "paid", title: "Оплатили", color: STAGE_BASE.payment, neon: STAGE_NEON.payment },
] as const;

/** The chart by day or week: the leads in the colour of «Лиды», the confirmed sales in the green of the orders. */
export const LEAD_CHART_COLORS = { leads: STAGE_BASE.lead, verifiedWon: STAGE_BASE.install } as const;
export const LEAD_CHART_NEON = { leads: STAGE_NEON.lead, verifiedWon: STAGE_NEON.install } as const;

export type LeadFunnelStep = { key: (typeof LEAD_FUNNEL_STEPS)[number]["key"]; title: string; neon: string; count: number; pctOfLeads: number };

type Totals = { leads: number; reached: number; reachedTagged: number; verifiedWon: number; project: number; measure: number; proposal: number; ordered: number; paid: number; sum: number; paidSum: number };

const emptyTotals = (): Totals => ({ leads: 0, reached: 0, reachedTagged: 0, verifiedWon: 0, project: 0, measure: 0, proposal: 0, ordered: 0, paid: 0, sum: 0, paidSum: 0 });

function add(totals: Totals, outcome: ReturnType<typeof leadOutcome>) {
  totals.leads += 1;
  if (outcome.reached) totals.reached += 1;
  if (outcome.reachedTagged) totals.reachedTagged += 1;
  if (outcome.verifiedWon) totals.verifiedWon += 1;
  if (outcome.project) totals.project += 1;
  if (outcome.measure) totals.measure += 1;
  if (outcome.proposal) totals.proposal += 1;
  if (outcome.ordered) totals.ordered += 1;
  if (outcome.paid) totals.paid += 1;
  totals.sum += outcome.sum;
  totals.paidSum += outcome.paidSum;
}

/** Whole percent of a part; 0 when there is nothing to divide by. */
export const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

export type LeadSourceAnalytics = Totals & { key: string; label: string; color: string; conversion: number; verifiedConversion: number };
export type LeadDynamicsBucket = { key: string; title: string; leads: number; ordered: number; verifiedWon: number; sum: number };

export type LeadAnalytics = {
  totals: Totals & { conversion: number; verifiedConversion: number; averageOrder: number };
  funnel: LeadFunnelStep[];
  sources: LeadSourceAnalytics[];
  /** By day for up to five weeks of leads, by week (from Monday) for longer. */
  dynamics: { unit: "day" | "week"; buckets: LeadDynamicsBucket[] };
};

const WEEKDAYS = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];

function mondayKey(value: string) {
  const date = periodDate(value);
  if (!date) return "";
  const monday = new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7));
  return periodDayKey(monday);
}

function bucketTitle(key: string, unit: "day" | "week") {
  const date = periodDate(key);
  if (!date) return key;
  const day = `${date.getDate()}.${String(date.getMonth() + 1).padStart(2, "0")}`;
  return unit === "day" ? `${WEEKDAYS[date.getDay()]} ${day}` : `с ${day}`;
}

/**
 * The analytics for the leads given (the screen passes the leads of the chosen period, before the stage and source
 * chips): the funnel, each source with its conversion and money, and the leads per day or week.
 */
export function leadAnalytics(rows: LeadAnalyticsRow[], links: Record<string, CrmLeadLink> = {}): LeadAnalytics {
  const totals = emptyTotals();
  const bySource = new Map<string, Totals & { label: string; color: string }>();
  const dated: { key: string; outcome: ReturnType<typeof leadOutcome> }[] = [];
  for (const row of rows) {
    const outcome = leadOutcome(row, links[row.id]);
    add(totals, outcome);
    const view = sourceView(row.sourceTag, row.sourceDetail);
    const source = bySource.get(view.key) ?? { ...emptyTotals(), label: view.label, color: view.color };
    add(source, outcome);
    bySource.set(view.key, source);
    const day = periodDayKey(row.receivedAt);
    if (day) dated.push({ key: day, outcome });
  }

  const funnel = LEAD_FUNNEL_STEPS.map((step) => ({ key: step.key, title: step.title, neon: step.neon, count: totals[step.key], pctOfLeads: pct(totals[step.key], totals.leads) }));

  const sources = [...bySource.entries()]
    .map(([key, value]) => ({ key, ...value, conversion: pct(value.ordered, value.leads), verifiedConversion: pct(value.verifiedWon, value.leads) }))
    .sort((a, b) => b.leads - a.leads || b.ordered - a.ordered || a.label.localeCompare(b.label, "ru"));

  const days = dated.map((item) => item.key).sort();
  const first = days.length ? periodDate(days[0]) : null;
  const last = days.length ? periodDate(days[days.length - 1]) : null;
  const span = first && last ? Math.round((last.getTime() - first.getTime()) / 864e5) + 1 : 0;
  const unit: "day" | "week" = span <= 35 ? "day" : "week";
  const buckets = new Map<string, LeadDynamicsBucket>();
  for (const item of dated) {
    const key = unit === "day" ? item.key : mondayKey(item.key);
    const bucket = buckets.get(key) ?? { key, title: bucketTitle(key, unit), leads: 0, ordered: 0, verifiedWon: 0, sum: 0 };
    bucket.leads += 1;
    if (item.outcome.ordered) bucket.ordered += 1;
    if (item.outcome.verifiedWon) bucket.verifiedWon += 1;
    bucket.sum += item.outcome.sum;
    buckets.set(key, bucket);
  }

  // Empty days (or weeks) stay on the strip as zeros, so a quiet day shows as quiet and not as missing.
  if (first && last) {
    const step = unit === "day" ? 1 : 7;
    const start = unit === "day" ? first : periodDate(mondayKey(days[0])) ?? first;
    for (let at = start; at.getTime() <= last.getTime(); at = new Date(at.getFullYear(), at.getMonth(), at.getDate() + step)) {
      const key = periodDayKey(at);
      if (!buckets.has(key)) buckets.set(key, { key, title: bucketTitle(key, unit), leads: 0, ordered: 0, verifiedWon: 0, sum: 0 });
    }
  }

  return {
    totals: { ...totals, conversion: pct(totals.ordered, totals.leads), verifiedConversion: pct(totals.verifiedWon, totals.leads), averageOrder: totals.ordered ? Math.round(totals.sum / totals.ordered) : 0 },
    funnel,
    sources,
    dynamics: { unit, buckets: [...buckets.values()].sort((a, b) => a.key.localeCompare(b.key)) },
  };
}
