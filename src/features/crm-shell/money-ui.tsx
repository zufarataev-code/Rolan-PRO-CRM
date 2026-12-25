"use client";

import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { Card } from "@/components/ui/card";
import { money } from "@/features/crm-shell/format";
import type { CrmPeriodId, CrmPeriodView } from "@/features/crm-shell/types";
import { cn } from "@/lib/utils";

/** The parts «Главная», «Деньги» and «Аналитика» are built of: one look for the three (owner, 2026-12-25). */

export function MoneyCard({ title, chip, aside, children, className, label }: { title?: ReactNode; chip?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; label?: string }) {
  return (
    <Card className={cn("crm-m-card block gap-0 px-4 py-3.5", className)} role={label ? "region" : undefined} aria-label={label}>
      {title || aside ? (
        <div className="crm-m-head">
          <div className="crm-m-title"><h2>{title}</h2>{chip}</div>
          {aside}
        </div>
      ) : null}
      {children}
    </Card>
  );
}

export function MoneyChip({ tone = "good", children }: { tone?: "good" | "warn" | "bad" | "info"; children: ReactNode }) {
  return <span className={`crm-m-chip is-${tone}`}>{children}</span>;
}

export function Segments<Id extends string>({ label, items, value, onChange, className }: { label: string; items: readonly { id: Id; title: string }[]; value: Id; onChange: (id: Id) => void; className?: string }) {
  return (
    <div className={cn("crm-m-seg", className)} role="tablist" aria-label={label}>
      {items.map((item) => (
        <button key={item.id} type="button" role="tab" aria-selected={item.id === value} className={item.id === value ? "is-on" : undefined} onClick={() => onChange(item.id)}>
          {item.title}
        </button>
      ))}
    </div>
  );
}

export function Bars({ rows, format = money, tone = "good" }: { rows: readonly { key: string; label: string; value: number; note?: string }[]; format?: (value: number) => string; tone?: "good" | "bad" }) {
  const top = Math.max(0, ...rows.map((row) => row.value));
  return (
    <ul className="crm-m-bars">
      {rows.map((row) => (
        <li key={row.key}>
          <span className="crm-m-line"><span>{row.label}{row.note ? <small> {row.note}</small> : null}</span><span className="crm-m-num">{format(row.value)}</span></span>
          <span className={`crm-m-bar is-${tone}`} aria-hidden="true"><span style={{ width: `${top > 0 ? Math.max(2, (100 * Math.max(0, row.value)) / top) : 0}%` }} /></span>
        </li>
      ))}
    </ul>
  );
}

/** A figure of the home page: what it is, how much, and where to look at it closer. */
export function MoneyTile({ title, value, note, href, chip, tone }: { title: string; value: string; note?: string; href?: string; chip?: ReactNode; tone?: "bad" }) {
  const body = (
    <>
      <span className="crm-m-tile-title">{title}{chip ? <> {chip}</> : null}</span>
      <span className={cn("crm-m-tile-value", tone === "bad" && "is-bad")}>{value}</span>
      {note ? <small>{note}</small> : null}
    </>
  );
  return href ? <Link className="crm-m-tile" href={href}>{body}</Link> : <div className="crm-m-tile">{body}</div>;
}

/** The project card, with «Назад» to the screen the person came from. */
export function projectLink(id: string, from: string) {
  return `/crm/projects/${encodeURIComponent(id)}?returnTo=${encodeURIComponent(from)}`;
}

const PERIODS: readonly { id: CrmPeriodId; title: string }[] = [
  { id: "week", title: "Неделя" },
  { id: "month", title: "Месяц" },
  { id: "quarter", title: "Квартал" },
  { id: "year", title: "Год" },
];

const ACCUSATIVE: Record<CrmPeriodId, string> = { week: "неделю", month: "месяц", quarter: "квартал", year: "год" };
export const periodWord = (period: CrmPeriodId) => ACCUSATIVE[period];

const MONTHS_OF = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const MONTHS = ["Январь", "Февраль", "Март", "Апрель", "Май", "Июнь", "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь"];
const parts = (day: string) => day.slice(0, 10).split("-").map(Number) as [number, number, number];

/** «2026-12-28» → «28 декабря». Day keys are plain dates, so no time zone takes part. */
export function dayText(day: string) {
  const [, month, date] = parts(day);
  return month && date ? `${date} ${MONTHS_OF[month - 1]}` : "";
}

/** «14–20 декабря», «Декабрь 2026», «4 квартал 2026», «2026 год». */
export function periodText(view: Pick<CrmPeriodView, "period" | "start" | "last">) {
  const [year, month, date] = parts(view.start);
  if (view.period === "year") return `${year} год`;
  if (view.period === "quarter") return `${Math.floor((month - 1) / 3) + 1} квартал ${year}`;
  if (view.period === "month") return `${MONTHS[month - 1]} ${year}`;
  const [, lastMonth, lastDate] = parts(view.last);
  return month === lastMonth ? `${date}–${lastDate} ${MONTHS_OF[month - 1]}` : `${date} ${MONTHS_OF[month - 1]} – ${lastDate} ${MONTHS_OF[lastMonth - 1]}`;
}

/** The one period control of «Деньги» and «Аналитика». A new kind of period starts from the current one. */
export function PeriodPicker({ view, period, shift, onChange }: { view?: CrmPeriodView; period: CrmPeriodId; shift: number; onChange: (next: { period: CrmPeriodId; shift: number }) => void }) {
  return (
    <div className="crm-m-period">
      <div className="crm-m-range">
        <button type="button" aria-label="Раньше" onClick={() => onChange({ period, shift: shift - 1 })}><ChevronLeftIcon aria-hidden="true" /></button>
        <span aria-live="polite">{view ? periodText(view) : "…"}</span>
        <button type="button" aria-label="Позже" disabled={shift >= 0} onClick={() => onChange({ period, shift: shift + 1 })}><ChevronRightIcon aria-hidden="true" /></button>
      </div>
      <Segments label="Период" items={PERIODS} value={period} onChange={(next) => onChange({ period: next, shift: 0 })} />
    </div>
  );
}
