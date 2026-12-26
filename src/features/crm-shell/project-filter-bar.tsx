"use client";

import { useEffect, useState } from "react";

import { PeriodBar } from "./period-bar";
import {
  EMPTY_PROJECT_FILTER,
  PROJECT_STAGE_FILTERS,
  projectFilterActiveParts,
  projectFilterIsActive,
  projectPeriodOnly,
  type ProjectBoardFilter,
  type ProjectStageFilterId,
} from "./project-filter";
import { projectPeriodLabel } from "./project-period";
import type { CrmProjectsBoard, CrmProjectTag } from "./types";
import { tagChipStyle } from "./tag-colour";

type Counts = NonNullable<CrmProjectsBoard["filter"]>;

/**
 * The filter of «Проекты». On the board it is the period alone; «Список» adds stages and tags. While it hides
 * anything it says so in words, with one button that shows everything again.
 */
export function ProjectFilterBar({
  filter,
  onChange,
  counts,
  tags,
  label = "Монтаж, до него замер и создание",
  periodOnly = false,
}: {
  filter: ProjectBoardFilter;
  onChange: (next: ProjectBoardFilter) => void;
  counts?: Counts | null;
  tags?: CrmProjectTag[];
  label?: string;
  /** The board: no stages and tags, and those chosen on «Список» are left as they are. */
  periodOnly?: boolean;
}) {
  const shown = periodOnly ? projectPeriodOnly(filter) : filter;
  const rangeLabel = projectPeriodLabel(filter.unit, filter.offset);
  const toggleStage = (id: ProjectStageFilterId) => {
    const stages = filter.stages.includes(id) ? filter.stages.filter((item) => item !== id) : [...filter.stages, id];
    onChange({ ...filter, stages });
  };
  const toggleTag = (id: string) => {
    const next = filter.tags.includes(id) ? filter.tags.filter((item) => item !== id) : [...filter.tags, id];
    onChange({ ...filter, tags: next });
  };
  const [tagsOpen, setTagsOpen] = useState(filter.tags.length > 0);
  // The saved filter arrives after the first render: a chosen tag is never hidden behind the folded row.
  const activeTagCount = filter.tags.length;
  useEffect(() => {
    if (activeTagCount > 0) setTagsOpen(true);
  }, [activeTagCount]);

  return (
    <div className="crm-project-filter" data-project-filter>
      {projectFilterIsActive(shown) ? (
        <div className="crm-project-filter-active" role="status" data-project-filter-active>
          <span>
            Включён фильтр: <b>{projectFilterActiveParts(shown, tags ?? [], rangeLabel).join(" · ")}</b>
          </span>
          <button
            type="button"
            className="crm-project-filter-reset"
            data-project-filter-reset
            onClick={() => onChange(periodOnly ? { ...filter, unit: "all", offset: 0 } : EMPTY_PROJECT_FILTER)}
          >
            Сбросить фильтр
          </button>
        </div>
      ) : null}
      <PeriodBar
        value={filter}
        onChange={({ unit, offset }) => onChange({ ...filter, unit, offset })}
        label={label}
        // The words follow the press at once; the number waits for the answer of the server.
        range={rangeLabel}
        count={counts?.unit === filter.unit && counts.offset === filter.offset ? counts.periodCounts?.[filter.unit] : null}
      />

      {periodOnly ? null : <div className="crm-project-filter-stages" role="group" aria-label="Этап">
        {PROJECT_STAGE_FILTERS.map((item) => {
          const on = filter.stages.includes(item.id);
          return (
            <button key={item.id} type="button" aria-pressed={on} onClick={() => toggleStage(item.id)}>
              {item.title}
              <i>{counts?.stageCounts?.[item.id] ?? 0}</i>
            </button>
          );
        })}
        {(counts?.withoutMeasureCount ?? 0) > 0 || filter.withoutMeasure ? (
          <button type="button" aria-pressed={filter.withoutMeasure} onClick={() => onChange({ ...filter, withoutMeasure: !filter.withoutMeasure })}>
            Закрыт без замера
            <i>{counts?.withoutMeasureCount ?? 0}</i>
          </button>
        ) : null}
      </div>}

      {!periodOnly && tags?.length ? (
        <div className="crm-project-filter-tags-wrap">
          <button
            type="button"
            className="crm-project-filter-tags-toggle"
            aria-expanded={tagsOpen}
            aria-controls="crm-project-filter-tags"
            onClick={() => setTagsOpen((open) => !open)}
          >
            Теги
            <i>{filter.tags.length || tags.length}</i>
          </button>
          {tagsOpen ? (
            <div id="crm-project-filter-tags" className="crm-project-filter-tags" role="group" aria-label="Тег">
              {tags.map((tag) => {
                const on = filter.tags.includes(tag.id);
                return (
                  <button
                    key={tag.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleTag(tag.id)}
                    style={on ? { background: "#8FD0B4", borderColor: "#8FD0B4", color: "#0c362f", WebkitTextFillColor: "#0c362f" } : tagChipStyle(tag.color)}
                  >
                    {tag.label}
                    <i>{counts?.tagCounts?.[tag.id] ?? 0}</i>
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
