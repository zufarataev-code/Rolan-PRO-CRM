"use client";

import { ArrowRightIcon, CalendarClockIcon } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { dateTime, money, plural } from "@/features/crm-shell/format";
import type { CrmOverview } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader, Pill, RingCard, UrgencyPill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import "./overview-glass.css";

function Owed({ rows, total, count }: { rows: NonNullable<CrmOverview["owed"]>; total: number; count: number }) {
  return (
    <div className="grid gap-2">
      <div className="crm-overview-owed-heading">
        <h3>С кого получить деньги</h3>
        {rows.length ? (
          <span className="tabular-nums">{money(total)} · {count} {plural(count, "проект", "проекта", "проектов")}</span>
        ) : null}
      </div>
      {rows.length ? (
        <ul className="crm-overview-rows">
          {rows.map((row) => (
            <li key={row.id}>
              <Link href={`/crm/projects/${encodeURIComponent(row.id)}`} className="crm-overview-row">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <b>{row.client}</b>
                    {row.done ? <Pill tone="warn">монтаж сделан</Pill> : null}
                  </div>
                  <div className="crm-overview-meta">{row.number} · {row.status} · оплачено {money(row.paid)} из {money(row.sum)}</div>
                </div>
                <div className="crm-overview-amount">{money(row.debt)}</div>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="crm-overview-meta">По согласованным проектам долгов нет.</p>}
      {count > rows.length ? (
        <Link href="/crm/projects" className="crm-overview-link justify-self-start">
          Ещё {count - rows.length} — все проекты <ArrowRightIcon aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

function Directions({ rows }: { rows: CrmOverview["directions"] }) {
  const total = rows.reduce((sum, row) => sum + row.sum, 0);
  if (!(total > 0)) return <p className="crm-overview-meta">В активных проектах пока нет услуг с ценой.</p>;
  let offset = 0;
  return (
    <div className="crm-overview-directions">
      <svg viewBox="0 0 120 120" role="img" aria-label="Доли направлений в сумме активных проектов">
        <circle cx="60" cy="60" r="48" fill="none" stroke="var(--muted)" strokeWidth="9" />
        {rows.map((row) => {
          const part = (100 * row.sum) / total;
          const arc = (
            <circle
              key={row.title}
              cx="60"
              cy="60"
              r="48"
              pathLength="100"
              fill="none"
              stroke={row.color}
              strokeWidth="9"
              strokeDasharray={`${part} ${100 - part}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 60 60)"
            />
          );
          offset += part;
          return arc;
        })}
      </svg>
      <ul className="crm-overview-legend">
        {rows.map((row) => (
          <li key={row.title}>
            <span className="crm-overview-dot" aria-hidden="true" style={{ backgroundColor: row.color }} />
            <span>{row.title}</span>
            <b className="crm-overview-amount">{money(row.sum)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CrmOverviewPage() {
  const { data, error, loading, reload } = useCrmData<CrmOverview>("/api/v1/crm-ui/overview");
  const hello = data?.user.name ? `${data.user.name}, вот что происходит сейчас` : "Что происходит сейчас";

  return (
    <div className="crm-overview">
      <PageHeader title="Главная" sub={hello} loading={loading} onReload={() => void reload()}>
        <Button asChild>
          <Link href="/crm/projects">
            Проекты <ArrowRightIcon aria-hidden="true" />
          </Link>
        </Button>
      </PageHeader>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <div className="crm-overview-body">
          <section className="crm-overview-metrics" aria-label="Показатели активных проектов">
            <RingCard pct={data.paidPct} title={money(data.activePaid)} sub={`оплачено из ${money(data.activeRevenue)} в работе`} />
            <RingCard pct={data.reachedPct} title={`${data.reachedCount} из ${data.activeCount}`} sub="проектов дошли до монтажа" color="var(--info)" />
            <RingCard pct={data.linePct} title={`${data.lineDone} из ${data.lineTotal}`} sub="услуг выполнено в активных проектах" color="var(--warning)" />
            <RingCard pct={data.awaitingPct} title={money(data.awaiting)} sub="ждём оплату после монтажа" color="var(--crm-overview-violet)" />
          </section>

          <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
            <CardHeader className="crm-overview-heading flex flex-row flex-wrap items-center justify-between p-0">
              <h2>Воронка проектов</h2>
              <Link href="/crm/projects" className="crm-overview-link">
                Открыть воронку <ArrowRightIcon aria-hidden="true" />
              </Link>
            </CardHeader>
            <CardContent className="p-0">
              <ol className="crm-overview-stages">
                {data.funnel.map((stage) => (
                  <li key={stage.id}>
                    <Link
                      href={`/crm/projects#${stage.id}`}
                      className="crm-overview-stage"
                      style={{ "--crm-overview-stage-color": stage.color } as CSSProperties}
                    >
                      <span className="crm-overview-stage-name">{stage.title}</span>
                      <b className="crm-overview-stage-count">{stage.count}</b>
                      <span className="crm-overview-meta tabular-nums">{stage.sum > 0 ? money(stage.sum) : "—"}</span>
                    </Link>
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>

          <div className="crm-overview-workspace">
            <Card className="crm-overview-panel gap-4 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading gap-1 p-0">
                <h2>Деньги за месяц</h2>
                <div className="crm-overview-month">
                  <b>{money(data.month.revenue)}</b>
                  <span className="crm-overview-meta">
                    {data.month.paid} {plural(data.month.paid, "проект оплачен", "проекта оплачено", "проектов оплачено")} · {data.month.created} {plural(data.month.created, "новый", "новых", "новых")}
                  </span>
                </div>
              </CardHeader>
              <CardContent className="border-t p-0 pt-3">
                <Owed rows={data.owed ?? []} total={data.owedTotal ?? 0} count={data.owedCount ?? 0} />
              </CardContent>
            </Card>

            <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading p-0">
                <h2>Что сделать в первую очередь</h2>
              </CardHeader>
              <CardContent className="p-0">
                {data.attention.length ? (
                  <ul className="crm-overview-rows">
                    {data.attention.map((card) => (
                      <li key={card.id}>
                        <Link href={`/crm/projects/${encodeURIComponent(card.id)}`} className="crm-overview-row">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <b>{card.client}</b>
                              <UrgencyPill label={card.urgency} />
                            </div>
                            <div className="crm-overview-meta">{card.number} · {card.status}</div>
                            {card.next ? (
                              <div className="crm-overview-next"><ArrowRightIcon aria-hidden="true" /> {card.next}</div>
                            ) : null}
                          </div>
                          {card.sum > 0 ? <div className="crm-overview-amount">{money(card.sum)}</div> : null}
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="crm-overview-meta">Активных проектов нет.</p>}
              </CardContent>
            </Card>

            <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading p-0">
                <h2>Направления в работе</h2>
              </CardHeader>
              <CardContent className="p-0">
                <Directions rows={data.directions} />
              </CardContent>
            </Card>

            <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading flex flex-row flex-wrap items-center justify-between p-0">
                <h2>Монтажи на 7 дней</h2>
                <Link href="/crm/calendar" className="crm-overview-link">
                  Календарь <ArrowRightIcon aria-hidden="true" />
                </Link>
              </CardHeader>
              <CardContent className="p-0">
                {data.installs.length ? (
                  <ul className="crm-overview-rows">
                    {data.installs.map((visit) => (
                      <li key={visit.id}>
                        <Link href={`/crm/projects/${encodeURIComponent(visit.id)}`} className="crm-overview-row crm-overview-install">
                          <CalendarClockIcon aria-hidden="true" />
                          <div className="min-w-0">
                            <time dateTime={visit.at}>{dateTime(visit.at)}</time>
                            <b>{visit.client}</b>
                            <div className="crm-overview-meta">{visit.crew.length ? visit.crew.join(", ") : "бригада не назначена"}</div>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : <p className="crm-overview-meta">На ближайшую неделю монтажей не назначено.</p>}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}
    </div>
  );
}
