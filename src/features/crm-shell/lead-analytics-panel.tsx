"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { ChevronDownIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { money, moneyShort } from "./format";
import { LEAD_CHART_COLORS, LEAD_CHART_NEON, leadAnalytics, pct, type LeadAnalyticsRow } from "./lead-analytics";
import type { CrmLeadLink } from "./types";

/** The colour of a neon bar, its track or its caption (crm-neon-* in crm.css). */
const neon = (color: string) => ({ "--crm-neon": color }) as CSSProperties;

const OPEN_KEY = "rp-crm-leads-analytics";

/** Closed until the person opens it; then this browser keeps the choice. */
function useKeptOpen() {
  const [open, setOpen] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(OPEN_KEY) === "open";
    } catch {
      return false;
    }
  });
  const keep = (next: boolean) => {
    setOpen(next);
    try {
      window.localStorage.setItem(OPEN_KEY, next ? "open" : "closed");
    } catch {
      // Private mode: the choice simply is not kept.
    }
  };
  return [open, keep] as const;
}

const HEAD = "text-xs font-semibold uppercase tracking-wide text-muted-foreground";

/**
 * «Аналитика лидов» on the leads screen (Owner, 2026-12-19): how many leads came in the chosen period, from where,
 * how far they went and how many ordered, with the money. It follows the period filter above it, so «Эта неделя»
 * gives the week by day and «Всё время» gives the weeks. Not a second screen: the same leads, the same projects.
 * Owner, 2026-12-26: it took the whole screen and hid the leads, so it is a low strip with the main figures; a press
 * opens the rest, the funnel and the chart side by side. `children` are the screen's other summaries by source.
 */
export function LeadAnalyticsPanel({ rows, links, periodTitle, children }: { rows: LeadAnalyticsRow[]; links: Record<string, CrmLeadLink> | undefined; periodTitle: string; children?: ReactNode }) {
  const data = useMemo(() => leadAnalytics(rows, links ?? {}), [rows, links]);
  const [open, setOpen] = useKeptOpen();
  const { totals, funnel, sources, dynamics } = data;
  if (!totals.leads) return null;
  const peak = Math.max(1, ...dynamics.buckets.map((bucket) => bucket.leads));
  return (
    <details open={open} onToggle={(event) => { if (event.target === event.currentTarget && event.currentTarget.open !== open) setOpen(event.currentTarget.open); }} className="group/analytics rp-crm-surface mb-3 rounded-xl border px-3 py-2 text-sm">
      {/* The press itself keeps the choice: the browser's own toggle event comes later, and a page left at once would lose it. */}
      <summary onClick={(event) => { event.preventDefault(); setOpen(!open); }} className="flex cursor-pointer list-none flex-col gap-x-5 gap-y-1.5 2xl:flex-row 2xl:items-center [&::-webkit-details-marker]:hidden">
        <span className="flex shrink-0 items-center gap-1.5 font-semibold">
          <ChevronDownIcon className="size-4 shrink-0 -rotate-90 group-open/analytics:rotate-0" aria-hidden="true" />
          <span>Аналитика лидов <span className="text-muted-foreground font-medium">· {periodTitle.toLowerCase()}</span></span>
        </span>
        {/* A phone keeps the six main figures; the steps between them open with the panel. */}
        <span className="grid min-w-0 flex-1 grid-cols-3 gap-x-3 gap-y-1.5 md:grid-cols-5 lg:grid-cols-[repeat(10,auto)] 2xl:grid-cols-10">
          {funnel.map((step) => (
            <Figure key={step.key} title={step.title} value={String(step.count)} note={`${step.pctOfLeads}%`} neonColor={step.neon} share={step.count ? step.pctOfLeads : 0} className={STRIP_ON_PHONE.includes(step.key) ? undefined : "max-md:hidden"} />
          ))}
          <Figure title="Подтв. продажи" value={String(totals.verifiedWon)} note={`${totals.verifiedConversion}%`} />
          <Figure title="Сумма заказов" value={moneyShort(totals.sum)} />
          <Figure title="Оплачено" value={moneyShort(totals.paidSum)} />
        </span>
      </summary>

      <div className="mt-3 grid gap-x-8 gap-y-3 border-t pt-2.5 lg:grid-cols-2">
        <section className="min-w-0">
          <h3 className={HEAD}>Воронка</h3>
          <ol className="mt-1 grid gap-1" aria-label="Воронка лидов">
            {funnel.map((step, index) => {
              const before = index ? funnel[index - 1].count : step.count;
              return (
                <li key={step.key} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 text-xs md:grid-cols-[7.25rem_1fr_9.5rem]">
                  <span className="font-medium">{step.title}</span>
                  <span className="crm-neon-track h-3 rounded-full" style={neon(step.neon)} aria-hidden="true">
                    {step.count ? <span className="crm-neon-bar block h-full rounded-full" style={{ width: `${Math.max(2, step.pctOfLeads)}%` }} /> : null}
                  </span>
                  <span className="tabular-nums">
                    <b>{step.count}</b>
                    <span className="text-muted-foreground"> · {step.pctOfLeads}%{index > 1 && before ? ` · из пред. ${pct(step.count, before)}%` : ""}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
        {dynamics.buckets.length > 1 ? (
          <section className="min-w-0">
            <h3 className={HEAD}>
              {dynamics.unit === "day" ? "По дням" : "По неделям"} · <span className="crm-neon-ink" style={neon(LEAD_CHART_COLORS.leads)}>лиды</span> и <span className="crm-neon-ink" style={neon(LEAD_CHART_COLORS.verifiedWon)}>подтверждённые продажи</span>
            </h3>
            <div className="no-scrollbar mt-1 overflow-x-auto pb-1">
              <ol className="flex min-w-max items-end gap-1" aria-label={dynamics.unit === "day" ? "Лиды по дням" : "Лиды по неделям"}>
                {dynamics.buckets.map((bucket) => (
                  <li key={bucket.key} className="flex w-11 flex-col items-center gap-0.5 text-[10px]" title={`${bucket.title}: ${bucket.leads} лид., ${bucket.verifiedWon} подтвержд. продаж`}>
                    <b className="tabular-nums">{bucket.leads || ""}</b>
                    <span className="crm-neon-track relative flex h-20 w-6 items-end rounded-md" style={neon(LEAD_CHART_NEON.leads)} aria-hidden="true">
                      {bucket.leads ? <span className="crm-neon-bar crm-neon-bar-up absolute inset-x-0 bottom-0 rounded-md" style={{ height: `${(bucket.leads / peak) * 100}%` }} /> : null}
                      {bucket.verifiedWon ? <span className="crm-neon-bar crm-neon-bar-up absolute inset-x-0 bottom-0 rounded-md" style={{ ...neon(LEAD_CHART_NEON.verifiedWon), height: `${(bucket.verifiedWon / peak) * 100}%` }} /> : null}
                    </span>
                    <span className="text-muted-foreground whitespace-nowrap">{bucket.title}</span>
                    <span className="crm-neon-ink tabular-nums" style={neon(LEAD_CHART_COLORS.verifiedWon)}>{bucket.verifiedWon || ""}</span>
                  </li>
                ))}
              </ol>
            </div>
          </section>
        ) : null}
      </div>
      <p className="text-muted-foreground mt-2 text-xs">
        Отметка «Дозвонились»: <b className="text-foreground tabular-nums">{totals.reachedTagged}</b> · {totals.ordered ? <>средний заказ: <b className="text-foreground tabular-nums">{moneyShort(totals.averageOrder)}</b></> : "заказов нет"}
      </p>

      <h3 className={cn(HEAD, "mt-3")}>По источникам</h3>
      {/* Phone: one block per source instead of a table wider than the screen. */}
      <ul className="mt-1 grid gap-2 text-xs md:hidden">
        {sources.map((item) => (
          <li key={item.key} className="border-t pt-2">
            <div className="flex items-baseline justify-between gap-2">
              <span className="inline-flex min-w-0 items-center gap-1.5 font-semibold"><Dot color={item.color} />{item.label}</span>
              <span className="shrink-0 tabular-nums">{item.leads} лид. → {item.verifiedWon} подтвержд. ({item.verifiedConversion}%)</span>
            </div>
            <div className="text-muted-foreground mt-0.5 flex flex-wrap gap-x-3">
              <span>Отметка дозвона: <b className="text-foreground tabular-nums">{item.reachedTagged}</b></span>
              <span>Заказы по этапу: <b className="text-foreground tabular-nums">{item.ordered}</b></span>
              <span>Проект: <b className="text-foreground tabular-nums">{item.project}</b></span>
              <span>Сумма: <b className="text-foreground tabular-nums">{money(item.sum)}</b></span>
            </div>
          </li>
        ))}
      </ul>
      <div className="mt-1 overflow-x-auto max-md:hidden">
        <table className="w-full min-w-[820px] text-xs">
          <thead className="text-muted-foreground">
            <tr className="text-left">
              <th className="py-1 font-medium">Источник</th>
              <th className="py-1 text-right font-medium">Лидов</th>
              <th className="py-1 text-right font-medium">Отметка дозвона</th>
              <th className="py-1 text-right font-medium">Проект</th>
              <th className="py-1 text-right font-medium">Заказы по этапу</th>
              <th className="py-1 text-right font-medium">Подтв. продажи</th>
              <th className="py-1 text-right font-medium">Подтв. конверсия</th>
              <th className="py-1 text-right font-medium">Сумма заказов</th>
              <th className="py-1 text-right font-medium">Оплачено</th>
            </tr>
          </thead>
          <tbody>
            {sources.map((item) => (
              <tr key={item.key} className="border-t">
                <td className="py-1 font-medium"><span className="inline-flex items-center gap-1.5"><Dot color={item.color} />{item.label}</span></td>
                <td className="py-1 text-right tabular-nums">{item.leads}</td>
                <td className="py-1 text-right tabular-nums">{item.reachedTagged}</td>
                <td className="py-1 text-right tabular-nums">{item.project}</td>
                <td className="py-1 text-right tabular-nums">{item.ordered}</td>
                <td className="py-1 text-right tabular-nums">{item.verifiedWon}</td>
                <td className="py-1 text-right tabular-nums">{item.verifiedConversion}%</td>
                <td className="py-1 text-right tabular-nums">{item.sum ? money(item.sum) : "—"}</td>
                <td className="py-1 text-right tabular-nums">{item.paidSum ? money(item.paidSum) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {children ? <div className="mt-3 grid items-start gap-2 lg:grid-cols-2">{children}</div> : null}

      <details className="text-muted-foreground mt-2 text-xs">
        <summary className="cursor-pointer font-medium">Как считаются цифры</summary>
        <p className="mt-1">
          «Заказы по этапу» — клиент принял КП, проект ушёл в монтаж или пришла оплата. «Продажи подтверждены» — есть действующий подтверждённый результат продажи, который не был отменён; монтажный статус сам по себе не считается продажей. Ноль подтверждений не означает, что продаж не было: старые сделки без связанной истории требуют сверки. Суммы заказов и оплат берутся из проектов; они не равны подтверждённой выручке. Отметки дозвона вводятся менеджерами, отсутствие отметки не доказывает отсутствие звонка.
        </p>
      </details>
    </details>
  );
}

const STRIP_ON_PHONE = ["leads", "reached", "ordered"];

/** One figure of the strip: its name, the number and, for a step of the funnel, its neon bar. */
function Figure({ title, value, note, neonColor, share = 0, className }: { title: string; value: string; note?: string; neonColor?: string; share?: number; className?: string }) {
  return (
    <span className={cn("flex min-w-0 flex-col", className)}>
      <span className="text-muted-foreground truncate text-[11px] leading-4" title={title}>{title}</span>
      <span className="truncate text-xs leading-5 tabular-nums"><b className="text-base">{value}</b>{note ? <span className="text-muted-foreground"> {note}</span> : null}</span>
      {neonColor ? (
        <span className="crm-neon-track mt-0.5 h-1.5 rounded-full" style={neon(neonColor)} aria-hidden="true">
          {share ? <span className="crm-neon-bar block h-full rounded-full" style={{ width: `${Math.max(2, share)}%` }} /> : null}
        </span>
      ) : null}
    </span>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="size-2 shrink-0 rounded-full" aria-hidden="true" style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }} />;
}
