import { clampPeriodOffset, parsePeriodChoice, type PeriodChoice } from "./project-period";

export const KANBAN_PERIOD_STORAGE = "rp-crm-period:projects-kanban";
export const KANBAN_PERIOD_UNITS = ["day", "week", "month", "all"] as const;
export const KANBAN_PERIOD_TIME_ZONE = "America/Los_Angeles";
export const DEFAULT_KANBAN_PERIOD = { unit: "all", offset: 0 } as const;
export type KanbanPeriod = { unit: (typeof KANBAN_PERIOD_UNITS)[number]; offset: number };

export function normalizeKanbanPeriod(choice: PeriodChoice | null): KanbanPeriod {
  const unit = choice?.unit;
  return unit === "day" || unit === "week" || unit === "month"
    ? { unit, offset: clampPeriodOffset(choice?.offset ?? 0) }
    : DEFAULT_KANBAN_PERIOD;
}

export function storedKanbanPeriod(raw: string | null) {
  return normalizeKanbanPeriod(parsePeriodChoice(raw));
}

/** The board uses its own API parameters, never the list's page URL filters. */
export function kanbanPeriodQuery(choice: KanbanPeriod) {
  return new URLSearchParams({ view: "kanban", kanbanUnit: choice.unit, kanbanOffset: String(choice.offset) }).toString();
}

export function parseKanbanPeriod(params: Pick<URLSearchParams, "get">): KanbanPeriod {
  const unit = params.get("kanbanUnit");
  return unit === "day" || unit === "week" || unit === "month"
    ? normalizeKanbanPeriod({ unit, offset: Number(params.get("kanbanOffset")) })
    : DEFAULT_KANBAN_PERIOD;
}
