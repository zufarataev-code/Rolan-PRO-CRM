"use client";

import { useMemo, type CSSProperties } from "react";

import { money, moneyShort } from "./format";
import { LEAD_CHART_COLORS, leadAnalytics, pct, type LeadAnalyticsRow } from "./lead-analytics";
import type { CrmLeadLink } from "./types";

/** The colour of a neon bar, its track or its caption (crm-neon-* in crm.css). */
const neon = (color: string) => ({ "--crm-neon": color }) as CSSProperties;

/**
 * «Аналитика лидов» on the leads screen (Owner, 2026-12-19): how many leads came in the chosen period, from where,
 * how far they went and how many ordered, with the money. It follows the period filter above it, so «Эта неделя»
 * gives the week by day and «Всё время» gives the weeks. Not a second screen: the same leads, the same projects.
 */
export function LeadAnalyticsPanel({ rows, links, periodTitle }: { rows: LeadAnalyticsRow[]; links: Record<string, CrmLeadLink> | undefined; periodTitle: string }) {
  const data = useMemo(() => leadAnalytics(rows, links ?? {}), [rows, links]);
  const { totals, funnel, sources, dynamics } = data;
  if (!totals.leads) return null;
  const peak = Math.max(1, ...dynamics.buckets.map((bucket) => bucket.leads));
  return (
    <details open className="rp-crm-surface mb-4 rounded-xl border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold">
        Аналитика лидов · {periodTitle.toLowerCase()} · {totals.leads} лид. → {totals.verifiedWon} подтвержд. продаж
      </summary>

      <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5">
        <Figure title="Лидов" value={String(totals.leads)} note={`отметка «Дозвонились»: ${totals.reachedTagged}`} />
        <Figure title="Заказы по этапу" value={String(totals.ordered)} note="операционный показатель" />
        <Figure title="Продажи подтверждены" value={String(totals.verifiedWon)} note={`подтвержд. конверсия ${totals.verifiedConversion}%`} />
        <Figure title="Сумма заказов" value={moneyShort(totals.sum)} note={totals.ordered ? `средний ${moneyShort(totals.averageOrder)}` : "заказов нет"} />
        <Figure title="Оплачено" value={moneyShort(totals.paidSum)} note={`оплатили ${totals.paid}`} />
      </div>

      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Воронка</h3>
      <ol className="mt-1 grid gap-1" aria-label="Воронка лидов">
        {funnel.map((step, index) => {
          const before = index ? funnel[index - 1].count : step.count;
          return (
            <li key={step.key} className="grid grid-cols-[6.5rem_1fr_auto] items-center gap-2 text-xs">
              <span className="font-medium">{step.title}</span>
              <span className="crm-neon-track h-3 rounded-full" style={neon(step.color)} aria-hidden="true">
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

      <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">По источникам</h3>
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

      {dynamics.buckets.length > 1 ? (
        <>
          <h3 className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {dynamics.unit === "day" ? "По дням" : "По неделям"} · <span className="crm-neon-ink" style={neon(LEAD_CHART_COLORS.leads)}>лиды</span> и <span className="crm-neon-ink" style={neon(LEAD_CHART_COLORS.verifiedWon)}>подтверждённые продажи</span>
          </h3>
          <div className="no-scrollbar mt-1 overflow-x-auto pb-1">
            <ol className="flex min-w-max items-end gap-1" aria-label={dynamics.unit === "day" ? "Лиды по дням" : "Лиды по неделям"}>
              {dynamics.buckets.map((bucket) => (
                <li key={bucket.key} className="flex w-11 flex-col items-center gap-0.5 text-[10px]" title={`${bucket.title}: ${bucket.leads} лид., ${bucket.verifiedWon} подтвержд. продаж`}>
                  <b className="tabular-nums">{bucket.leads || ""}</b>
                  <span className="crm-neon-track relative flex h-20 w-6 items-end rounded-md" style={neon(LEAD_CHART_COLORS.leads)} aria-hidden="true">
                    {bucket.leads ? <span className="crm-neon-bar crm-neon-bar-up absolute inset-x-0 bottom-0 rounded-md" style={{ height: `${(bucket.leads / peak) * 100}%` }} /> : null}
                    {bucket.verifiedWon ? <span className="crm-neon-bar crm-neon-bar-up crm-neon-bar-over absolute inset-x-0 bottom-0 rounded-md" style={{ ...neon(LEAD_CHART_COLORS.verifiedWon), height: `${(bucket.verifiedWon / peak) * 100}%` }} /> : null}
                  </span>
                  <span className="text-muted-foreground whitespace-nowrap">{bucket.title}</span>
                  <span className="crm-neon-ink tabular-nums" style={neon(LEAD_CHART_COLORS.verifiedWon)}>{bucket.verifiedWon || ""}</span>
                </li>
              ))}
            </ol>
          </div>
        </>
      ) : null}

      <p className="text-muted-foreground mt-3 text-xs">
        «Заказы по этапу» — клиент принял КП, проект ушёл в монтаж или пришла оплата. «Продажи подтверждены» — есть действующий подтверждённый результат продажи, который не был отменён; монтажный статус сам по себе не считается продажей. Ноль подтверждений не означает, что продаж не было: старые сделки без связанной истории требуют сверки. Суммы заказов и оплат берутся из проектов; они не равны подтверждённой выручке. Отметки дозвона вводятся менеджерами, отсутствие отметки не доказывает отсутствие звонка.
      </p>
    </details>
  );
}

function Figure({ title, value, note }: { title: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2">
      <div className="text-muted-foreground text-xs">{title}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      <div className="text-muted-foreground text-xs">{note}</div>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="size-2 shrink-0 rounded-full" aria-hidden="true" style={{ backgroundColor: color, boxShadow: `0 0 6px ${color}` }} />;
}
