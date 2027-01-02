"use client";

import Link from "next/link";

import { dateTime, money } from "@/features/crm-shell/format";
import type { CrmProjectCard } from "@/features/crm-shell/types";
import { Pill, UrgencyPill } from "@/features/crm-shell/ui";
import { ColourChips } from "@/features/crm-shell/project-colour-chips";
import { tagChipStyle } from "@/features/crm-shell/tag-colour";
import { crmProjectOpenHref } from "@/features/crm-shell/return-to";

export const DELIVERY_TONE = { good: "ok", plain: "info", warn: "warn", bad: "danger" } as const;

/** One project in the funnel: who, how much, what is next. */
export function ProjectCard({ card, stageColor }: { card: CrmProjectCard; stageColor?: string }) {
  const stage = stageColor || card.accent?.color || "#8FD0B4";
  return (
    <Link
      href={crmProjectOpenHref(card.id, "/crm/projects")}
      className="rp-kanban-card bg-card hover:border-primary/50 block rounded-lg border p-3 shadow-xs transition-colors"
      style={{ ["--stage" as string]: stage }}
    >
      <div className="flex items-start justify-between gap-2">
        <b className="min-w-0 truncate text-sm">{card.client}</b>
        {card.sum > 0 ? <span className="shrink-0 text-sm font-bold tabular-nums">{money(card.sum)}</span> : null}
      </div>
      <div className="text-muted-foreground mt-0.5 truncate text-xs">
        {card.number}
        {card.address ? ` · ${card.address}` : ""}
        {card.miles && card.miles > 0 ? ` · ${card.miles.toFixed(1)} миль` : ""}
      </div>
      <ColourChips directions={card.markerDirections} workKinds={card.markerWorkKinds} />
      {card.tags?.length ? (
        <div className="mt-1.5 flex flex-wrap gap-1" data-project-tags>
          {card.tags.map((tag, index) => (
            <span key={index} className="border px-2 text-[11px] font-bold" style={tagChipStyle(tag.color)}>
              {tag.label}
            </span>
          ))}
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <Pill>{card.status}</Pill>
        <UrgencyPill label={card.urgency} />
        {card.debt > 0 && card.paid > 0 ? <Pill tone="warn">{card.workDone ? "Долг" : "Остаток"} {money(card.debt)}</Pill> : null}
        {card.externalReview && <Pill tone="warn">Сверить КП Tint Wiz</Pill>}
        {card.withoutMeasure ? <Pill tone="info">Без замера</Pill> : null}
        {card.notesCount ? <span title={card.notesPreview || undefined} data-notes-count={card.notesCount}><Pill>Заметки · {card.notesCount}</Pill></span> : null}
        {card.missing?.length ? <span data-intake-gaps><Pill tone="warn">Не заполнено: {card.missing.join(", ")}</Pill></span> : null}
      </div>
      {card.measurementAt && !card.workDone && <div className="text-muted-foreground mt-2 text-xs">Замер · план {dateTime(card.measurementAt)}</div>}
      {card.installationAt ? <div className="text-muted-foreground mt-2 text-xs">Монтаж: {dateTime(card.installationAt)}</div> : null}
      {card.services > 0 ? (
        <div className="mt-2 flex items-center gap-2">
          {/* Owner, 2026-12-26: always lit from end to end; how much is done is the counter beside it. */}
          <span className="crm-neon-solid min-w-0 flex-1" aria-hidden="true" />
          <span className="text-muted-foreground text-[11px] tabular-nums">
            {card.servicesDone}/{card.services}
          </span>
        </div>
      ) : null}
      {card.delivery ? (
        <div className="mt-2 [&_.crm-pill]:max-w-full [&_.crm-pill]:rounded-xl [&_.crm-pill]:whitespace-normal" data-film-delivery={card.delivery.tone}>
          <Pill tone={DELIVERY_TONE[card.delivery.tone]}>{card.delivery.title}{card.delivery.day ? ` · ${card.delivery.day}` : ""}</Pill>
        </div>
      ) : null}
      {card.material && !card.delivery ? (
        <div className="mt-2" data-material-progress>
          <div className="text-muted-foreground flex items-center justify-between gap-2 text-[11px]">
            <span className="truncate">{card.material.stage}</span>
            <span className="tabular-nums">{card.material.eta || "ETA —"}</span>
          </div>
          <div className="crm-paybar mt-1 h-1.5">
            <span style={{ width: `${Math.max(4, Math.min(100, card.material.progress))}%`, background: card.material.late ? "#ff6b6b" : "#8FD0B4" }} />
          </div>
        </div>
      ) : null}
      {card.next ? <div className="text-primary mt-2 truncate text-xs font-semibold">→ {card.next}</div> : null}
    </Link>
  );
}
