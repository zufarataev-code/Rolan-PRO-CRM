"use client";

import { useEffect, useState } from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";

import {
  EMPTY_PROJECT_FILTER,
  PROJECT_STAGE_FILTERS,
  projectFilterActiveParts,
  projectFilterIsActive,
  type ProjectBoardFilter,
  type ProjectStageFilterId,
} from "./project-filter";
import { PROJECT_PERIOD_UNITS, projectPeriodLabel, type ProjectPeriodUnit } from "./project-period";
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
  const stepped = filter.unit !== "all";
  const chooseUnit = (unit: ProjectPeriodUnit) => onChange({ ...filter, unit, offset: 0 });
  const step = (direction: -1 | 1) => {
    if (!stepped) return;
    onChange({ ...filter, offset: filter.offset + direction });
  };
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
      <div className="crm-project-filter-period" role="group" aria-label={label}>
        <span className="crm-project-filter-label">{label}</span>
        <div className="crm-project-filter-step">
          <button type="button" className="crm-project-filter-arrow" aria-label="Назад" disabled={!stepped} onClick={() => step(-1)}>
            <ChevronLeftIcon className="size-4" />
          </button>
          <b className="crm-project-filter-range" data-period-label>
            {rangeLabel}
          </b>
          <button type="button" className="crm-project-filter-arrow" aria-label="Вперёд" disabled={!stepped} onClick={() => step(1)}>
            <ChevronRightIcon className="size-4" />
          </button>
          <button type="button" className="crm-project-filter-today" onClick={() => onChange({ ...filter, offset: 0 })}>
            Сегодня
          </button>
        </div>
        <div className="crm-project-filter-units" role="group" aria-label="Единица периода">
          {PROJECT_PERIOD_UNITS.map((item) => (
            <button key={item.id} type="button" aria-pressed={filter.unit === item.id} onClick={() => chooseUnit(item.id)}>
              {item.title}
              <i>{counts?.periodCounts?.[item.id] ?? "—"}</i>
            </button>
          ))}
        </div>
      </div>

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
