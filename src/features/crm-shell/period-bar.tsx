"use client";

import type { ReactNode } from "react";

import { PROJECT_PERIOD_UNITS, projectPeriodLabel, type ProjectPeriodUnit } from "./project-period";
import { useViewerToday } from "./use-viewer-today";

/**
 * The period bar of every section (Owner, 2026-12-26): what the date is, ‹ the range ›, and День / Неделя / Месяц /
 * Год / Всё. Its look is src/features/period-bar/period-bar-css.ts; the working CRM draws the same markup in
 * crmPeriodBar (private/legacy/rolanpro-crm-cloud.html).
 */
export function PeriodBar<U extends string = ProjectPeriodUnit>({
  value,
  onChange,
  label = "Период",
  caption,
  count,
  range,
  units,
  options,
  children,
  onStep,
  onToday,
}: {
  value: { unit: U; offset: number };
  onChange: (next: { unit: U; offset: number }) => void;
  /** Which date counts on this screen. */
  label?: string;
  /** Short on-screen caption when the full date basis is long; title and group retain the full explanation. */
  caption?: string;
  /** How many rows the shown range holds. */
  count?: number | null;
  /** The words of the range when the server gives them. */
  range?: string;
  /** Only these units, where a section has no use for the others. */
  units?: readonly U[];
  /** Custom period choices (e.g. quarter for finance) still use the one markup and controls. */
  options?: readonly { id: U; title: string }[];
  children?: ReactNode;
  /** Calendar uses its own anchor rather than offsets from today. */
  onStep?: (direction: -1 | 1) => void;
  /** Optional screen adapter for an exact current-day view. */
  onToday?: () => void;
}) {
  const { unit, offset } = value;
  const still = unit === "all";
  const choices = (options ?? PROJECT_PERIOD_UNITS as unknown as readonly { id: U; title: string }[]).filter((item) => !units || units.includes(item.id));
  const step = (direction: -1 | 1) => onStep ? onStep(direction) : onChange({ unit, offset: offset + direction });
  const today = () => onToday ? onToday() : onChange({ unit: choices.find(item => item.id === "day")?.id ?? unit, offset: 0 });
  // The server clock is UTC. In Los Angeles the evening is already the next UTC day,
  // so a week drawn on the server would not match the week on the viewer's device.
  const viewerDay = useViewerToday();
  const words = range ?? (unit === "all" || viewerDay ? projectPeriodLabel(unit, offset) : "\u00a0");
  return (
    <div className="rp-period" data-rp-period role="group" aria-label={label}>
      <span className="rp-period-label" title={label}>{caption ?? label}</span>
      <div className="rp-period-step">
        <button type="button" className="rp-period-arrow" aria-label="Назад" disabled={still} onClick={() => step(-1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <span className="rp-period-range" aria-live="polite">
          <b data-period-label>{words}</b>
          {typeof count === "number" ? <i data-period-count>{count}</i> : null}
        </span>
        <button type="button" className="rp-period-arrow" aria-label="Вперёд" disabled={still} onClick={() => step(1)}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
      <button type="button" className="rp-period-today" onClick={today}>
        Сегодня
      </button>
      <div className="rp-period-units" role="group" aria-label="Единица периода">
        {choices.map((item) => (
          <button key={item.id} type="button" aria-pressed={unit === item.id} onClick={() => onChange({ unit: item.id, offset: 0 })}>
            {item.title}
          </button>
        ))}
      </div>
      {children}
    </div>
  );
}
