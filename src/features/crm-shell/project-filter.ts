/**
 * One filter for the projects list, the kanban and the CRM calendar
 * (Owner, 2026-12-24). Period, stages and tags travel in the URL and in this browser.
 */

import type { CrmCalendarEvent, CrmProjectCard, CrmProjectsBoard } from "./types";
import {
  calendarModeForUnit,
  clampPeriodOffset,
  isProjectPeriodUnit,
  migrateLegacyPeriod,
  projectPeriodAnchorKey,
  projectPeriodCounts,
  projectPeriodLabel,
  rowsInProjectPeriod,
  type ProjectPeriodUnit,
} from "./project-period";

export const PROJECT_FILTER_STORAGE = "rp-crm-projects-filter";
export const PROJECT_FILTER_LEGACY_PERIOD = "rp-crm-period:projects";

/** Owner chips: КП, Замер, Монтаж, Завершение — mapped onto the kanban columns. */
export const PROJECT_STAGE_FILTERS = [
  { id: "proposal", title: "КП", columns: ["proposal"] },
  { id: "measure", title: "Замер", columns: ["measure"] },
  { id: "install", title: "Монтаж", columns: ["install"] },
  { id: "complete", title: "Завершение", columns: ["payment", "done"] },
] as const;

export type ProjectStageFilterId = (typeof PROJECT_STAGE_FILTERS)[number]["id"];

export type ProjectBoardFilter = {
  unit: ProjectPeriodUnit;
  offset: number;
  stages: ProjectStageFilterId[];
  tags: string[];
  withoutMeasure: boolean;
};

export const EMPTY_PROJECT_FILTER: ProjectBoardFilter = {
  unit: "all",
  offset: 0,
  stages: [],
  tags: [],
  withoutMeasure: false,
};

const STAGE_IDS = new Set<string>(PROJECT_STAGE_FILTERS.map((item) => item.id));

export function isProjectStageFilter(value: string): value is ProjectStageFilterId {
  return STAGE_IDS.has(value);
}

export function columnsForStages(stages: readonly string[]) {
  const columns = new Set<string>();
  for (const stage of PROJECT_STAGE_FILTERS) {
    if (stages.includes(stage.id)) for (const column of stage.columns) columns.add(column);
  }
  return columns;
}

export function parseList(value: string | null | undefined) {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

export function parseProjectFilter(params: URLSearchParams | { get(name: string): string | null }): ProjectBoardFilter {
  const unitRaw = params.get("unit") ?? params.get("period") ?? "";
  const migrated = migrateLegacyPeriod(unitRaw);
  const unit = migrated?.unit ?? (isProjectPeriodUnit(unitRaw) ? unitRaw : "all");
  const offset = unit === "all" ? 0 : clampPeriodOffset(Number(params.get("offset") ?? migrated?.offset ?? 0));
  const stages = parseList(params.get("stages")).filter(isProjectStageFilter);
  const tags = parseList(params.get("tags"));
  const withoutMeasure = params.get("bez") === "1" || params.get("withoutMeasure") === "1";
  return { unit, offset, stages, tags, withoutMeasure };
}

export function serializeProjectFilter(filter: ProjectBoardFilter) {
  const params = new URLSearchParams();
  if (filter.unit !== "all") params.set("unit", filter.unit);
  if (filter.unit !== "all" && filter.offset) params.set("offset", String(filter.offset));
  if (filter.stages.length) params.set("stages", filter.stages.join(","));
  if (filter.tags.length) params.set("tags", filter.tags.join(","));
  if (filter.withoutMeasure) params.set("bez", "1");
  return params;
}

export function projectFilterQuery(filter: ProjectBoardFilter) {
  const query = serializeProjectFilter(filter).toString();
  return query ? `?${query}` : "";
}

export function projectFilterIsActive(filter: ProjectBoardFilter) {
  return filter.unit !== "all" || filter.offset !== 0 || filter.stages.length > 0 || filter.tags.length > 0 || filter.withoutMeasure;
}

/**
 * What the filter hides, in words, for the line «Включён фильтр: … · Сбросить фильтр»
 * (Owner, 2026-12-25: a saved tag filter came back with the «Теги» row folded and
 * showed 5 of 347 projects with nothing on screen saying why).
 */
export function projectFilterActiveParts(
  filter: ProjectBoardFilter,
  tags: readonly { id: string; label: string }[] = [],
  periodLabel = "",
) {
  const parts: string[] = [];
  if (filter.unit !== "all" || filter.offset !== 0) parts.push(`Период: ${periodLabel || filter.unit}`);
  if (filter.stages.length) {
    const titles = filter.stages.map((id) => PROJECT_STAGE_FILTERS.find((item) => item.id === id)?.title ?? id);
    parts.push(`${titles.length > 1 ? "Этапы" : "Этап"}: ${titles.join(", ")}`);
  }
  if (filter.tags.length) {
    const labels = filter.tags.map((id) => tags.find((tag) => tag.id === id)?.label ?? id);
    parts.push(`${labels.length > 1 ? "Теги" : "Тег"}: ${labels.join(", ")}`);
  }
  if (filter.withoutMeasure) parts.push("Закрыт без замера");
  return parts;
}

export function readStoredProjectFilter(): ProjectBoardFilter | null {
  try {
    const raw = window.localStorage.getItem(PROJECT_FILTER_STORAGE);
    if (raw) return parseProjectFilter(new URLSearchParams(raw.startsWith("{") ? storedJsonToQuery(raw) : raw));
    return migrateLegacyPeriod(window.localStorage.getItem(PROJECT_FILTER_LEGACY_PERIOD))
      ? parseProjectFilter(new URLSearchParams({ unit: window.localStorage.getItem(PROJECT_FILTER_LEGACY_PERIOD) ?? "" }))
      : null;
  } catch {
    return null;
  }
}

function storedJsonToQuery(raw: string) {
  try {
    const value = JSON.parse(raw) as Partial<ProjectBoardFilter>;
    const params = new URLSearchParams();
    if (value.unit) params.set("unit", value.unit);
    if (value.offset) params.set("offset", String(value.offset));
    if (value.stages?.length) params.set("stages", value.stages.join(","));
    if (value.tags?.length) params.set("tags", value.tags.join(","));
    if (value.withoutMeasure) params.set("bez", "1");
    return params.toString();
  } catch {
    return "";
  }
}

export function writeStoredProjectFilter(filter: ProjectBoardFilter) {
  try {
    window.localStorage.setItem(PROJECT_FILTER_STORAGE, serializeProjectFilter(filter).toString());
  } catch {
    /* private mode */
  }
}

const projectDates = (card: CrmProjectCard) => [card.createdAt, card.measurementAt, card.installationAt];

function cardMatchesTags(card: { tagIds?: string[] }, tags: readonly string[]) {
  if (!tags.length) return true;
  const have = new Set(card.tagIds ?? []);
  return tags.some((tag) => have.has(tag));
}

function recount(column: CrmProjectsBoard["columns"][number], cards: CrmProjectCard[]) {
  return {
    ...column,
    cards,
    count: cards.length,
    sum: cards.reduce((sum, card) => sum + card.sum, 0),
    hidden: 0,
  };
}

export type ProjectFilterSummary = {
  unit: ProjectPeriodUnit;
  offset: number;
  label: string;
  periodCounts: Record<ProjectPeriodUnit, number>;
  stageCounts: Record<ProjectStageFilterId, number>;
  tagCounts: Record<string, number>;
  withoutMeasureCount: number;
};

/** Filter the board on the server: period first, then stage, tags and «Закрыт без замера». */
export function applyProjectBoardFilter(board: CrmProjectsBoard, filter: ProjectBoardFilter, now = new Date()): CrmProjectsBoard & { filter: ProjectFilterSummary } {
  const allCards = board.columns.flatMap((column) => column.cards);
  const inPeriod = rowsInProjectPeriod(allCards, projectDates, filter.unit, filter.offset, now);
  const periodIds = new Set(inPeriod.map((card) => card.id));
  const periodColumns = board.columns.map((column) => recount(column, column.cards.filter((card) => periodIds.has(card.id))));
  const periodCards = periodColumns.flatMap((column) => column.cards);

  const stageCounts = Object.fromEntries(
    PROJECT_STAGE_FILTERS.map((stage) => [
      stage.id,
      periodColumns.filter((column) => (stage.columns as readonly string[]).includes(column.id)).reduce((sum, column) => sum + column.cards.length, 0),
    ]),
  ) as Record<ProjectStageFilterId, number>;

  const tagCounts: Record<string, number> = {};
  for (const card of periodCards) {
    for (const id of card.tagIds ?? []) tagCounts[id] = (tagCounts[id] ?? 0) + 1;
  }

  const allowed = columnsForStages(filter.stages);
  const columns = periodColumns
    .filter((column) => !allowed.size || allowed.has(column.id))
    .map((column) =>
      recount(
        column,
        column.cards.filter((card) => cardMatchesTags(card, filter.tags) && (!filter.withoutMeasure || card.withoutMeasure === true)),
      ),
    );

  const counts = projectPeriodCounts(allCards, projectDates, filter.unit, filter.offset, now);
  return {
    ...board,
    columns,
    filter: {
      unit: filter.unit,
      offset: filter.offset,
      label: projectPeriodLabel(filter.unit, filter.offset, now),
      periodCounts: Object.fromEntries(counts) as Record<ProjectPeriodUnit, number>,
      stageCounts,
      tagCounts,
      withoutMeasureCount: periodCards.filter((card) => card.withoutMeasure === true).length,
    },
  };
}

export function eventMatchesProjectFilter(event: CrmCalendarEvent, filter: ProjectBoardFilter) {
  if (filter.withoutMeasure && event.withoutMeasure !== true) return false;
  if (filter.tags.length && !cardMatchesTags(event, filter.tags)) return false;
  if (!filter.stages.length) return true;
  const allowed = columnsForStages(filter.stages);
  return Boolean(event.stage && allowed.has(event.stage));
}

export function applyCalendarFilter<T extends { events: CrmCalendarEvent[] }>(calendar: T, filter: ProjectBoardFilter): T {
  if (!filter.stages.length && !filter.tags.length && !filter.withoutMeasure) return calendar;
  return { ...calendar, events: calendar.events.filter((event) => eventMatchesProjectFilter(event, filter)) };
}

/** The calendar keeps visits of the chosen project stages, including a measurement of a project now at КП. */
export function calendarStageNote(stages: readonly string[]) {
  const titles = PROJECT_STAGE_FILTERS.filter((stage) => stages.includes(stage.id)).map((stage) => stage.title);
  if (!titles.length) return "";
  if (titles.length === 1) return `События проектов на этапе ${titles[0]}`;
  return `События проектов на этапах ${titles.join(", ")}`;
}

export function calendarAnchorForFilter(filter: ProjectBoardFilter, now = new Date()) {
  if (filter.unit === "all") return projectPeriodAnchorKey("month", 0, now);
  return projectPeriodAnchorKey(filter.unit, filter.offset, now);
}

export { calendarModeForUnit };
