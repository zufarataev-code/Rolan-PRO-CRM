"use client";

import Link from "next/link";
import type { CSSProperties } from "react";

import { dateTime, money } from "@/features/crm-shell/format";
import type { CrmProjectCard } from "@/features/crm-shell/types";
import { Pill, UrgencyPill } from "@/features/crm-shell/ui";

/** One project in the funnel: who, how much, what is next. */
export function ProjectCard({ card }: { card: CrmProjectCard }) {
  const servicePct = card.services ? Math.round((100 * card.servicesDone) / card.services) : 0;
  const color = card.accent?.color;
  const tone = color && /^#[0-9a-f]{6}$/i.test(color) ? color : undefined;
  return (
    <Link
      href={`/crm/projects/${encodeURIComponent(card.id)}`}
      className="rp-kanban-project-card block rounded-lg border p-3 shadow-xs transition-colors"
      style={tone ? { "--rp-project-tone": tone } as CSSProperties : undefined}
    >
      <div className="flex items-start justify-between gap-2">
        <b className="min-w-0 truncate text-sm">{card.client}</b>
        {card.sum > 0 ? <span className="shrink-0 text-sm font-bold tabular-nums">{money(card.sum)}</span> : null}
      </div>
      <div className="text-muted-foreground mt-0.5 truncate text-xs">
        {card.number}
        {card.address ? ` · ${card.address}` : ""}
      </div>
      {card.tags?.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1" data-project-tags>
          {card.tags.map((tag, index) => (
            <span key={index} className="rp-kanban-project-tag rounded-full border px-2 text-[11px] font-bold" style={{ "--rp-project-tag": tag.color } as CSSProperties}>
              {tag.label}
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Pill>{card.status}</Pill>
        {tone && card.accent?.label ? (
          <span className="rp-kanban-project-tag inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold">
            <i className="rp-kanban-project-dot size-2 shrink-0 rounded-full" aria-hidden="true" />{card.accent.label}
          </span>
        ) : null}
        <UrgencyPill label={card.urgency} />
        {card.debt > 0 && card.paid > 0 ? <Pill tone="warn">долг {money(card.debt)}</Pill> : null}
      </div>
      {card.installationAt ? <div className="text-muted-foreground mt-2 text-xs">Монтаж: {dateTime(card.installationAt)}</div> : null}
      {card.services > 0 ? (
        <div className="mt-2 flex items-center gap-2">
          <div className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full">
            <div className="bg-primary h-full rounded-full" style={{ width: `${servicePct}%` }} />
          </div>
          <span className="text-muted-foreground text-[11px] tabular-nums">
            {card.servicesDone}/{card.services}
          </span>
        </div>
      ) : null}
      {card.next ? <div className="text-primary mt-2 truncate text-xs font-semibold">→ {card.next}</div> : null}
    </Link>
  );
}
