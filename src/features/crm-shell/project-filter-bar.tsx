"use client";

import { useEffect, useState } from "react";

import { PeriodBar } from "./period-bar";
import {
  EMPTY_PROJECT_FILTER,
  PROJECT_STAGE_FILTERS,
  projectFilterActiveParts,
  projectFilterIsActive,
  type ProjectBoardFilter,
  type ProjectStageFilterId,
} from "./project-filter";
import { projectPeriodLabel } from "./project-period";
import type { CrmProjectsBoard, CrmProjectTag } from "./types";
import { tagChipStyle } from "./tag-colour";

type Counts = NonNullable<CrmProjectsBoard["filter"]>;

export function ProjectFilterBar({
  filter,
  onChange,
  counts,
  tags,
  label = "Создан, замер или монтаж",
}: {
  filter: ProjectBoardFilter;
  onChange: (next: ProjectBoardFilter) => void;
  counts?: Counts | null;
  tags?: CrmProjectTag[];
  label?: string;
}) {
  const rangeLabel = counts?.label ?? projectPeriodLabel(filter.unit, filter.offset);
  const toggleStage = (id: ProjectStageFilterId) => {
    const stages = filter.stages.includes(id) ? filter.stages.filter((item) => item !== id) : [...filter.stages, id];
    onChange({ ...filter, stages });
  };
  const toggleTag = (id: string) => {
    const next = filter.tags.includes(id) ? filter.tags.filter((item) => item !== id) : [...filter.tags, id];
    onChange({ ...filter, tags: next });
  };
  const [tagsOpen, setTagsOpen] = useState(filter.tags.length > 0);
  // The saved filter arrives after the first render: open «Теги» once it holds a tag,
  // so a chosen tag is never hidden behind the folded row.
  const activeTagCount = filter.tags.length;
  useEffect(() => {
    if (activeTagCount > 0) setTagsOpen(true);
  }, [activeTagCount]);
  const active = projectFilterIsActive(filter);
  const activeParts = active ? projectFilterActiveParts(filter, tags ?? [], rangeLabel) : [];

  return (
    <div className="crm-project-filter" data-project-filter>
      {active ? (
        <div className="crm-project-filter-active" role="status" data-project-filter-active>
          <span>
            Включён фильтр: <b>{activeParts.join(" · ")}</b>
          </span>
          <button type="button" className="crm-project-filter-reset" data-project-filter-reset onClick={() => onChange(EMPTY_PROJECT_FILTER)}>
            Сбросить фильтр
          </button>
        </div>
      ) : null}
      <PeriodBar
        value={filter}
        onChange={({ unit, offset }) => onChange({ ...filter, unit, offset })}
        label={label}
        range={counts?.label}
        count={counts?.periodCounts?.[filter.unit]}
      />

      <div className="crm-project-filter-stages" role="group" aria-label="Этап">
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
      </div>

      {tags?.length ? (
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
