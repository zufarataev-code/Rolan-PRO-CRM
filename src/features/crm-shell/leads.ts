/**
 * The leads screen of the new interface reads the same lead records as the
 * working CRM (GET /api/v1/leads) and changes a stage through the same
 * endpoint (PATCH /api/v1/leads/<id>). This file only arranges them for the
 * screen, the way the working screen does (canonicalMessengerLeadRows).
 */

import { CRM_PERIODS, crmPeriodRange, periodDayKey, periodDays, rowsInPeriod, type CrmPeriod } from "./period";
import { LEAD_CONTACT_TAGS, type LeadContactTagCode } from "@/features/sales/lead-stages";
import { sourceView } from "@/features/leads/source-tag";
import { TINTWIZ_EVIDENCE_STAGES, TINTWIZ_STAGE_LABEL, HISTORY_DECISIONS, type LeadHistorySnapshot, type HistoryDecision } from "@/features/sales/lead-reconciliation-core";

export type LeadStage = { code: string; name: string; closed: boolean; manual: boolean };
export { LEAD_CONTACT_TAGS };
export type { LeadContactTagCode };

export type ApiLead = {
  lead_id: string;
  name: string | null;
  first_name?: string | null;
  last_name?: string | null;
  company_name?: string | null;
  contact_title?: string | null;
  customer_type?: string | null;
  site_address?: string | null;
  legal_address?: string | null;
  legal_address_same?: boolean | null;
  claimed_at?: string | null;
  phone: string | null;
  email: string | null;
  source: string | null;
  source_tag?: string | null;
  source_tag_detail?: string | null;
  source_tag_method?: string | null;
  source_tag_reason?: string | null;
  notes: string | null;
  converted?: boolean;
  contact_tag?: LeadContactTagCode | null;
  city?: { name_ru: string } | null;
  assigned_manager?: { full_name: string } | null;
  pipeline_status: { status_code: string; name_ru: string; is_closed: boolean } | null;
  outcome_stage?: string | null;
  historical_reconciliation?: LeadHistorySnapshot | null;
  delivery?: Partial<Record<"facebook" | "google", { event_name: string; processing_status: string; status_label: string; updated_at: string }[]>>;
  stage_history?: { occurred_at: string; pipeline_status_code?: string; reason?: string }[];
  created_at: string;
  status_flags?: { is_new?: boolean };
};

/** Карточка лида перед замером (Owner, 2026-12-17): what the manager fills on the first call. */
export type LeadCard = {
  firstName: string;
  lastName: string;
  email: string;
  company: boolean;
  companyName: string;
  siteAddress: string;
  legalAddress: string;
  legalSame: boolean;
};

export type LeadRow = {
  id: string;
  name: string;
  card: LeadCard;
  person: string;
  company: string;
  phone: string;
  email: string;
  source: string;
  sourceLabel: string;
  sourceTag: string;
  sourceDetail: string | null;
  sourceMethod: string;
  /** meta:FB, meta:IG, or the source code: what the source filter chips match. */
  sourceKey: string;
  /** How the source was found, one short line under the tag. */
  sourceReason: string;
  converted: boolean;
  city: string;
  manager: string;
  message: string;
  receivedAt: string;
  isNew: boolean;
  /** Call outcome marked by a manager, or null until someone called. */
  contactTag: LeadContactTagCode | null;
  /** The stored status: what a stage change must still find on the server. */
  statusCode: string;
  /** The stage shown: a recorded sale or loss outranks the stored status. */
  stageCode: string;
  stageName: string;
  stageClosed: boolean;
  /** A stage set by a recorded outcome cannot be changed by hand. */
  stageLocked: boolean;
  /** Canonical outcome from non-retracted conversion evidence, not the operational project stage. */
  outcomeStage?: string | null;
  /** Someone is creating a project from this lead right now. */
  beingConverted: boolean;
  delivery: ApiLead["delivery"];
  history: { at: string; stage: string; reason: string }[];
  reconciliation?: LeadHistorySnapshot | null;
};

export const LEAD_SOURCE_LABELS: Record<string, string> = {
  website: "Сайт",
  facebook: "Facebook",
  facebook_messenger: "Messenger",
  meta_lead_ads: "Meta · Lead Ads",
  callrail: "Звонок · CallRail",
  "ai-chat": "ИИ-чат",
};

/** Statuses from which «Создать проект» is offered (CANONICAL_OPEN_LEAD_STATUSES in the working CRM). */
export const OPEN_LEAD_STATUSES = ["NEW_LEAD", "LEAD", "CONTACTING", "CONTACTED", "QUALIFIED", "CONSULTATION_SCHEDULED"];
export const REASON_STAGES = ["DISQUALIFIED", "CLOSED_LOST", "SPAM"];
const CLAIM_SHOWN_MS = 10 * 60 * 1000;

export function leadRows(leads: ApiLead[], stages: LeadStage[], now = Date.now()): LeadRow[] {
  const stageName = (code: string) => stages.find((stage) => stage.code === code)?.name ?? "";
  return leads
    .filter((lead) => lead?.lead_id && lead.pipeline_status)
    .map((lead) => {
      const status = lead.pipeline_status!;
      const stageCode = lead.outcome_stage || status.status_code;
      const claimedAt = lead.claimed_at ? new Date(lead.claimed_at).getTime() : NaN;
      return {
        id: lead.lead_id,
        name: lead.name || "Без имени",
        card: {
          firstName: lead.first_name || "",
          lastName: lead.last_name || "",
          email: lead.email || "",
          company: String(lead.customer_type ?? "").toUpperCase() === "B2B" || Boolean(lead.company_name),
          companyName: lead.company_name || "",
          siteAddress: lead.site_address || "",
          legalAddress: lead.legal_address || "",
          legalSame: lead.legal_address_same !== false,
        },
        person: [lead.first_name, lead.last_name].filter(Boolean).join(" "),
        company: [lead.company_name, lead.contact_title].filter(Boolean).join(" · "),
        phone: lead.phone || "",
        email: lead.email || "",
        source: lead.source || "",
        sourceLabel: LEAD_SOURCE_LABELS[lead.source || ""] ?? (lead.source || "Заявка"),
        sourceTag: lead.source_tag || "unknown",
        sourceDetail: lead.source_tag_detail === "FB" || lead.source_tag_detail === "IG" ? lead.source_tag_detail : null,
        sourceMethod: lead.source_tag_method || "rule",
        sourceKey: sourceView(lead.source_tag, lead.source_tag_detail).key,
        sourceReason: lead.source_tag_reason || "",
        converted: Boolean(lead.converted),
        city: lead.city?.name_ru || "",
        manager: lead.assigned_manager?.full_name || "",
        message: lead.notes || "",
        receivedAt: lead.created_at,
        isNew: Boolean(lead.status_flags?.is_new),
        contactTag: LEAD_CONTACT_TAGS.some((tag) => tag.code === lead.contact_tag) ? (lead.contact_tag as LeadContactTagCode) : null,
        statusCode: status.status_code,
        stageCode,
        stageName: stageName(stageCode) || status.name_ru || stageCode,
        stageClosed: Boolean(lead.outcome_stage || status.is_closed),
        stageLocked: Boolean(lead.outcome_stage),
        outcomeStage: lead.outcome_stage ?? null,
        beingConverted: Number.isFinite(claimedAt) && now - claimedAt < CLAIM_SHOWN_MS,
        delivery: lead.delivery,
        reconciliation: lead.historical_reconciliation ?? null,
        history: (lead.stage_history ?? []).map((change) => ({ at: change.occurred_at, stage: stageName(change.pipeline_status_code ?? "") || change.pipeline_status_code || "", reason: change.reason || "" })),
      };
    });
}

const TAG_FILTER_PREFIX = "tag:";
const HISTORY_FILTER_PREFIX = "history:";
const TINTWIZ_FILTER_PREFIX = "tintwiz:";
const HISTORY_FILTER_NAMES: Record<HistoryDecision, string> = {
  review: "Сверка: проверка",
  attempt_observed: "Сверка: попытка",
  response_observed: "Сверка: ответ",
  declined: "Сверка: отказ",
  no_evidence: "Сверка: нет записей",
};

/** "active" — everything not closed; "closed" — everything closed; "tag:<code>" — one call outcome ("tag:none" — no saved tag); otherwise one stage. */
export function filterLeads(rows: LeadRow[], filter: string, query: string, source = "") {
  const needle = query.trim().toLowerCase();
  return rows.filter((row) => {
    if (source && row.sourceKey !== source) return false;
    const inStage = filter === "active"
      ? !row.stageClosed
      : filter === "closed"
        ? row.stageClosed
        : filter.startsWith(TAG_FILTER_PREFIX)
          ? (filter === `${TAG_FILTER_PREFIX}none` ? !row.contactTag && !row.stageClosed : row.contactTag === filter.slice(TAG_FILTER_PREFIX.length))
          : filter.startsWith(HISTORY_FILTER_PREFIX)
            ? (filter === `${HISTORY_FILTER_PREFIX}none` ? !row.reconciliation : row.reconciliation?.decision === filter.slice(HISTORY_FILTER_PREFIX.length))
            : filter.startsWith(TINTWIZ_FILTER_PREFIX)
              ? row.reconciliation?.tintwiz_stage?.stage === filter.slice(TINTWIZ_FILTER_PREFIX.length)
              : row.stageCode === filter;
    if (!inStage) return false;
    return !needle || `${row.name} ${row.person} ${row.company} ${row.phone} ${row.email} ${row.message}`.toLowerCase().includes(needle);
  });
}

/** Filter chips: «Активные», every open stage that has leads, «Закрытые». */
export function leadFilters(rows: LeadRow[], stages: LeadStage[]) {
  const open = stages
    .filter((stage) => !stage.closed)
    .map((stage) => ({ id: stage.code, title: stage.name, count: rows.filter((row) => !row.stageClosed && row.stageCode === stage.code).length }))
    .filter((chip) => chip.count > 0);
  const tags = LEAD_CONTACT_TAGS
    .map((tag) => ({ id: `${TAG_FILTER_PREFIX}${tag.code}`, title: tag.name, count: rows.filter((row) => row.contactTag === tag.code).length }))
    .filter((chip) => chip.count > 0);
  const historical = rows.some(row => row.reconciliation) ? [
    ...HISTORY_DECISIONS.map(decision => ({ id: `${HISTORY_FILTER_PREFIX}${decision}`, title: HISTORY_FILTER_NAMES[decision], count: rows.filter(row => row.reconciliation?.decision === decision).length })),
    { id: `${HISTORY_FILTER_PREFIX}none`, title: "Не сверены", count: rows.filter(row => !row.reconciliation).length },
  ].filter(chip => chip.count > 0) : [];
  const tintwiz = TINTWIZ_EVIDENCE_STAGES.map(stage => ({ id: `${TINTWIZ_FILTER_PREFIX}${stage}`, title: `TintWiz: ${TINTWIZ_STAGE_LABEL[stage]}`, count: rows.filter(row => row.reconciliation?.tintwiz_stage?.stage === stage).length })).filter(chip => chip.count > 0);
  return [
    { id: "active", title: "Активные", count: rows.filter((row) => !row.stageClosed).length },
    { id: `${TAG_FILTER_PREFIX}none`, title: "Без отметки дозвона", count: rows.filter((row) => !row.stageClosed && !row.contactTag).length },
    ...tags,
    ...historical,
    ...tintwiz,
    ...open,
    { id: "closed", title: "Закрытые", count: rows.filter((row) => row.stageClosed).length },
  ];
}

export type LeadSourceSummary = { source: string; label: string; total: number; byTag: Record<LeadContactTagCode, number>; untagged: number };

/**
 * The advertising view: per source, how many leads came in and how the calls went.
 * Sorted by volume so Meta, the site and calls are compared at a glance.
 */
export function leadSourceSummary(rows: LeadRow[]): LeadSourceSummary[] {
  const bySource = new Map<string, LeadSourceSummary>();
  for (const row of rows) {
    const key = row.source || "unknown";
    let item = bySource.get(key);
    if (!item) {
      item = { source: key, label: row.source ? row.sourceLabel : "Без источника", total: 0, byTag: { REACHED: 0, NOT_REACHED: 0, WRONG_PHONE: 0 }, untagged: 0 };
      bySource.set(key, item);
    }
    item.total += 1;
    if (row.contactTag) item.byTag[row.contactTag] += 1;
    else item.untagged += 1;
  }
  return [...bySource.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label, "ru"));
}

/** Stages a person may choose for this lead: the manual ones plus the one it is in. */
export function stageChoices(row: LeadRow, stages: LeadStage[]) {
  const choices = stages.filter((stage) => stage.manual || stage.code === row.stageCode).map((stage) => ({ code: stage.code, name: stage.name }));
  if (!choices.some((choice) => choice.code === row.stageCode)) choices.unshift({ code: row.stageCode, name: row.stageName });
  return choices;
}

/**
 * The lead's stage scale beside its name (Owner, 2026-12-17): the five steps a lead takes before it
 * becomes a project. The first four are set by hand; «Проект» comes from «Создать проект».
 */
export const LEAD_SCALE = [
  { code: "NEW_LEAD", label: "Новый", color: "#2563EB", manual: true },
  { code: "CONTACTING", label: "Связываемся", color: "#0891B2", manual: true },
  { code: "CONTACTED", label: "Контакт", color: "#7C3AED", manual: true },
  { code: "QUALIFIED", label: "Квалифицирован", color: "#D97706", manual: true },
  { code: "PROJECT_CREATED", label: "Проект", color: "#059669", manual: false },
] as const;

/** Workflow stages that come after the project is created: the scale shows them as «Проект» reached. */
const AFTER_PROJECT = ["PROJECT_CREATED", "CONSULTATION_SCHEDULED", "CONSULTATION_COMPLETED", "SURVEY_COMPLETED", "PROPOSAL_SENT", "CLOSED_WON"];

/** Which step of the scale the lead stands on, or -1 for a closed lead (lost, spam, not qualified). */
export function leadScaleStep(row: Pick<LeadRow, "stageCode" | "stageClosed" | "converted">) {
  if (row.stageCode === "CLOSED_WON" || AFTER_PROJECT.includes(row.stageCode) || row.converted) return LEAD_SCALE.length - 1;
  if (row.stageClosed) return -1;
  if (row.stageCode === "LEAD") return 0;
  const index = LEAD_SCALE.findIndex((step) => step.code === row.stageCode);
  return index < 0 ? 0 : index;
}

/**
 * Period filter on top of the leads screen, by the day the lead came in. Since 2026-12-17 the periods are the
 * CRM-wide ones (period.ts): every list has the same Сегодня · Неделя · Месяц.
 */
export const LEAD_PERIODS = CRM_PERIODS;
export type LeadPeriod = CrmPeriod;

/** YYYY-MM-DD of a moment in local time: the key of one day in the day strip. */
export const dayKey = (at: string | Date) => periodDayKey(at);

/** [from, to) of a period in local time; null for «Всё время». */
export const periodRange = (period: string, now = new Date()) => crmPeriodRange(period, now);

/** Leads that came in during the period; a picked day of the strip narrows it to that one day. */
export function leadsInPeriod<T extends Pick<LeadRow, "receivedAt">>(rows: T[], period: string, day = "", now = new Date()) {
  return rowsInPeriod(rows, (row) => row.receivedAt, period, day, now);
}

/** The days of the chosen week or month with their lead counts; empty for other periods. */
export function weekDays<T extends Pick<LeadRow, "receivedAt">>(rows: T[], period: string, now = new Date()) {
  return periodDays(rows, (row) => row.receivedAt, period, now);
}
