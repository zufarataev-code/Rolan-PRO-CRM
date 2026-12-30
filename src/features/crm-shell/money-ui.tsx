"use client";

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

const TILE_BAR: Record<string, string> = {
  "На счетах": "#3b82f6",
  "Клиенты должны": "#f5b82e",
  "Пришло за неделю": "#22c55e",
  "Пришло": "#22c55e",
  "Зарплата к выплате": "#ef4444",
  "Зарплата": "#ef4444",
  "Выручка": "#22c55e",
  "В работе": "#3b82f6",
  "Проекты в работе": "#3b82f6",
  "Прибыль до налога": "#7c3aed",
  "Чистая прибыль": "#7c3aed",
  "Материалы": "#f5b82e",
  "Ожидаемый остаток": "#22c55e",
};
const TILE_BAR_FALLBACK = ["#3b82f6", "#f5b82e", "#22c55e", "#ef4444", "#7c3aed"] as const;

function tileBarColor(title: string, tone?: "bad") {
  if (tone === "bad") return "#ef4444";
  if (TILE_BAR[title]) return TILE_BAR[title];
  if (title.startsWith("Резерв налога")) return "#f5b82e";
  let hash = 0;
  for (const char of title) hash = (hash + char.charCodeAt(0)) % TILE_BAR_FALLBACK.length;
  return TILE_BAR_FALLBACK[hash];
}

/** A figure of the home page: what it is, how much, and where to look at it closer. */
export function MoneyTile({ title, value, note, href, chip, tone }: { title: string; value: string; note?: string; href?: string; chip?: ReactNode; tone?: "bad" }) {
  const body = (
    <>
      <span className="crm-m-tile-title">{title}{chip ? <> {chip}</> : null}</span>
      <span className={cn("crm-m-tile-value", tone === "bad" && "is-bad")}>{value}</span>
      {note ? <small>{note}</small> : null}
      <span className="crm-m-tile-bar" style={{ ["--crm-tile-bar" as string]: tileBarColor(title, tone) }} aria-hidden="true" />
    </>
  );
  return href ? <Link className="crm-m-tile" href={href}>{body}</Link> : <div className="crm-m-tile">{body}</div>;
}

/** The project card, with «Назад» to the screen the person came from. */
export function projectLink(id: string, from: string) {
  return `/crm/projects/${encodeURIComponent(id)}?returnTo=${encodeURIComponent(from)}`;
}

const ACCUSATIVE: Record<CrmPeriodId, string> = { day: "день", week: "неделю", month: "месяц", quarter: "квартал", year: "год", all: "всё время" };
/** «Пришло за неделю», «Пришло за всё время». */
export const periodWord = (period: CrmPeriodId) => ACCUSATIVE[period];

const MONTHS_OF = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"];
const parts = (day: string) => day.slice(0, 10).split("-").map(Number) as [number, number, number];

/** «2026-12-28» → «28 декабря». Day keys are plain dates, so no time zone takes part. */
export function dayText(day: string) {
  const [, month, date] = parts(day);
  return month && date ? `${date} ${MONTHS_OF[month - 1]}` : "";
}

/** The words of a week: «14–20 декабря». */
export function weekText(view: Pick<CrmPeriodView, "start" | "last">) {
  const [, month, date] = parts(view.start);
  const [, lastMonth, lastDate] = parts(view.last);
  return month === lastMonth ? `${date}–${lastDate} ${MONTHS_OF[month - 1]}` : `${date} ${MONTHS_OF[month - 1]} – ${lastDate} ${MONTHS_OF[lastMonth - 1]}`;
}
