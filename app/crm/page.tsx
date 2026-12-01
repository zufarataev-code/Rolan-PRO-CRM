"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRightIcon } from "lucide-react";

import { dateTime, money, moneyShort, plural } from "@/features/crm-shell/format";
import type { CrmOverview } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

/**
 * Owner, 2026-11-30: the home page follows the ROLAN PRO brand book 2026 — the cover photo of the
 * forest, numbered sections on a modular grid of thin rules, the three planes, the «window panels»
 * over a photo — and its numbers and charts are alive. The CRM shell around it stays as it is.
 */

/** True one frame after mount, so bars and rings grow from zero. */
function useMounted() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setOn(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return on;
}

/** A number that counts up to its value. */
function CountUp({ value, format = (n: number) => String(Math.round(n)) }: { value: number; format?: (n: number) => string }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const target = Number(value) || 0;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setShown(target);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 1200);
      setShown(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{format(shown)}</>;
}

function Bar({ pct, on }: { pct: number; on: boolean }) {
  return (
    <div className="h-bar mt-3" aria-hidden="true">
      <i style={{ width: on ? `${Math.max(0, Math.min(100, pct))}%` : 0 }} />
    </div>
  );
}

function greeting(now: Date) {
  const hour = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hour12: false, timeZone: "America/Los_Angeles" }).format(now));
  if (hour < 5) return "Доброй ночи";
  if (hour < 12) return "Доброе утро";
  if (hour < 18) return "Добрый день";
  return "Добрый вечер";
}

function sameLaDay(iso: string, now: Date) {
  const day = (value: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles" }).format(value);
  const at = new Date(iso);
  return !Number.isNaN(at.getTime()) && day(at) === day(now);
}

function Donut({ rows, on }: { rows: CrmOverview["directions"]; on: boolean }) {
  const total = rows.reduce((sum, row) => sum + row.sum, 0);
  if (!(total > 0)) return <p className="text-sm opacity-70">В активных проектах пока нет услуг с ценой.</p>;
  const length = 2 * Math.PI * 46;
  let offset = 0;
  return (
    <div className="flex flex-wrap items-center gap-6">
      <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label="Доли направлений в сумме активных проектов" className="shrink-0">
        <circle cx="66" cy="66" r="46" fill="none" stroke="#e6efeb" strokeWidth="14" />
        {rows.map((row) => {
          const part = (length * row.sum) / total;
          const arc = (
            <circle key={row.title} className="h-draw" cx="66" cy="66" r="46" fill="none" stroke={row.color} strokeWidth="14" strokeDasharray={on ? `${part} ${length - part}` : `0 ${length}`} strokeDashoffset={-offset} transform="rotate(-90 66 66)" />
          );
          offset += part;
          return arc;
        })}
      </svg>
      <ul className="grid min-w-44 flex-1 gap-2.5">
        {rows.map((row) => (
          <li key={row.title} className="grid grid-cols-[10px_minmax(0,1fr)_auto] items-center gap-2.5 text-sm">
            <i className="size-2.5" style={{ background: row.color }} />
            <span className="truncate">{row.title}</span>
            <b className="tabular-nums">{money(row.sum)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function CrmOverviewPage() {
  const { data, error, loading } = useCrmData<CrmOverview>("/api/v1/crm-ui/overview");
  const on = useMounted() && !!data;
  const [now] = useState(() => new Date());

  const today = data ? data.installs.filter((visit) => sameLaDay(visit.at, now)) : [];
  const monthMax = data ? Math.max(1, ...data.month.bars.map((bar) => bar.value)) : 1;
  const funnelMax = data ? Math.max(1, ...data.funnel.map((stage) => stage.count)) : 1;
  const firstName = (data?.user.name || "").split(" ")[0];
  const dateLine = new Intl.DateTimeFormat("ru-RU", { weekday: "long", day: "numeric", month: "long", timeZone: "America/Los_Angeles" }).format(now);

  return (
    <>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <div className="rp-home">
          <section className="h-hero flex flex-col justify-end p-6 sm:p-8" aria-label="Приветствие">
            <div className="h-rise mb-auto flex items-center text-xs tracking-[.12em] uppercase" style={{ color: "#eff8f8" }}>
              <span className="h-live" aria-hidden="true" />
              ROLAN PRO · CRM · 2026
            </div>
            <h1 className="h-u h-rise mt-16 text-[34px] leading-[1.02] sm:text-[48px]" style={{ color: "#eff8f8", animationDelay: ".1s" }}>
              {greeting(now)},<br />
              {firstName || "команда"}
            </h1>
            <p className="h-rise mt-3 text-sm sm:text-base" style={{ color: "#eff8f8", opacity: 0.9, animationDelay: ".2s" }}>
              {dateLine} · {today.length} {plural(today.length, "монтаж", "монтажа", "монтажей")} сегодня · {data.attention.length} {plural(data.attention.length, "проект ждёт", "проекта ждут", "проектов ждут")} действия
            </p>
          </section>

          <section className="h-sec">
            <div className="h-head">
              <h2 className="h-u"><span>01</span>Неделя</h2>
              <p className="mt-4 text-sm leading-relaxed">Монтажи на 7 дней — по времени, с бригадой.</p>
            </div>
            <div>
              {data.installs.length ? (
                data.installs.map((visit, index) => (
                  <Link key={visit.id + visit.at} href={`/crm/projects/${encodeURIComponent(visit.id)}`} className="h-row h-rise" style={{ animationDelay: `${0.05 * index}s` }}>
                    <span className="h-num text-[15px]" style={{ color: "#004d4f" }}>{dateTime(visit.at)}</span>
                    <span className="min-w-0 truncate">{visit.client} <span className="opacity-60">· {visit.number}</span></span>
                    <span className={sameLaDay(visit.at, now) ? "h-tag hot" : "h-tag"}>{visit.crew.length ? visit.crew.join(", ") : "без бригады"}</span>
                  </Link>
                ))
              ) : (
                <p className="p-6 text-sm opacity-70">На ближайшую неделю монтажей не назначено.</p>
              )}
            </div>
          </section>

          <section className="h-sec">
            <div className="h-head">
              <h2 className="h-u"><span>02</span>Деньги</h2>
              <p className="mt-4 text-sm leading-relaxed">Проекты в работе и месяц на сегодня.</p>
            </div>
            <div className="h-cells">
              <div>
                <div className="h-lab">Оплачено в работе</div>
                <div className="h-num mt-2 text-[26px] whitespace-nowrap"><CountUp value={data.activePaid} format={(n) => money(n)} /></div>
                <div className="mt-1 text-xs opacity-70">из {money(data.activeRevenue)} · {data.paidPct}%</div>
                <Bar pct={data.paidPct} on={on} />
              </div>
              <div>
                <div className="h-lab">Ждём оплату</div>
                <div className="h-num mt-2 text-[26px] whitespace-nowrap"><CountUp value={data.awaiting} format={(n) => money(n)} /></div>
                <div className="mt-1 text-xs opacity-70">после монтажа</div>
                <Bar pct={data.awaitingPct} on={on} />
              </div>
              <div>
                <div className="h-lab">Проектов в работе</div>
                <div className="h-num mt-2 text-[26px]"><CountUp value={data.activeCount} /></div>
                <div className="mt-1 text-xs opacity-70">{data.reachedCount} дошли до монтажа</div>
                <Bar pct={data.reachedPct} on={on} />
              </div>
              <div>
                <div className="h-lab">Оплачено за месяц</div>
                <div className="h-num mt-2 text-[26px] whitespace-nowrap"><CountUp value={data.month.revenue} format={(n) => money(n)} /></div>
                <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(0,1fr))] gap-1.5" role="img" aria-label={`По неделям: ${data.month.bars.map((bar) => `${bar.label} — ${money(bar.value)}`).join("; ")}`}>
                  {data.month.bars.map((bar) => (
                    <div key={bar.label} title={`${bar.label}: ${money(bar.value)}`}>
                      <div className="h-col" style={{ height: 64 }}>
                        <i style={{ height: on ? `${Math.max(bar.value > 0 ? 6 : 0, (100 * bar.value) / monthMax)}%` : 0 }} />
                      </div>
                      <div className="mt-1 truncate text-center text-[10px] opacity-60">{bar.value > 0 ? moneyShort(bar.value) : bar.label}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <section className="h-sec">
            <div className="h-head">
              <h2 className="h-u"><span>03</span>Воронка</h2>
              <p className="mt-4 text-sm leading-relaxed">Где сейчас проекты и какие направления приносят деньги.</p>
              <Link href="/crm/projects" className="mt-5 inline-flex items-center gap-2 text-sm font-medium" style={{ color: "#004d4f" }}>
                Открыть проекты <ArrowRightIcon className="size-4" />
              </Link>
            </div>
            <div className="grid gap-0 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
              <div className="grid content-start gap-3 p-6">
                {data.funnel.map((stage, index) => (
                  <Link key={stage.id} href={`/crm/projects#${stage.id}`} className="group grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_auto] items-center gap-3 text-sm">
                    <span className="truncate">{stage.title}</span>
                    <span className="h-bar" style={{ height: 10 }}>
                      <i style={{ width: on ? `${Math.max(stage.count ? 4 : 0, (100 * stage.count) / funnelMax)}%` : 0, background: stage.color, transitionDelay: `${0.06 * index}s` }} />
                    </span>
                    <b className="h-num text-[13px]">{stage.count}</b>
                  </Link>
                ))}
              </div>
              <div className="h-rule border-t p-6 xl:border-t-0 xl:border-l">
                <div className="h-lab mb-4">Направления в работе</div>
                <Donut rows={data.directions} on={on} />
              </div>
            </div>
          </section>

          <section className="h-sec">
            <div className="h-head">
              <h2 className="h-u"><span>04</span>Сделать</h2>
              <p className="mt-4 text-sm leading-relaxed">Что важнее всего сейчас — по срочности.</p>
            </div>
            <div>
              {data.attention.length ? (
                data.attention.map((card, index) => (
                  <Link key={card.id} href={`/crm/projects/${encodeURIComponent(card.id)}`} className="h-row h-rise" style={{ animationDelay: `${0.04 * index}s` }}>
                    <span className="truncate text-xs opacity-70">{card.number}</span>
                    <span className="min-w-0">
                      <b className="font-medium">{card.client}</b>
                      {card.next ? <span className="block truncate text-sm" style={{ color: "#004d4f" }}>→ {card.next}</span> : <span className="block truncate text-xs opacity-60">{card.status}</span>}
                    </span>
                    <span className="flex items-center gap-3">
                      {card.sum > 0 ? <b className="h-num text-[13px]">{money(card.sum)}</b> : null}
                      <span className={/просроч|срочн|сегодня/i.test(card.urgency || "") ? "h-tag hot" : "h-tag"}>{card.urgency || card.status}</span>
                    </span>
                  </Link>
                ))
              ) : (
                <p className="p-6 text-sm opacity-70">Активных проектов нет.</p>
              )}
            </div>
          </section>

          <section className="h-bottom">
            <div className="h-grad">
              <p className="max-w-[300px] text-xl leading-snug">Glass technologies backed by professional partner.</p>
              <svg className="h-planes" width="360" height="230" viewBox="0 0 360 230" aria-hidden="true" style={{ position: "absolute", right: -70, bottom: -50 }}>
                <polygon points="340,80 180,154 20,80 180,6" fill="none" stroke="#eff8f8" strokeWidth="1.2" />
                <polygon points="340,112 180,186 20,112 180,38" fill="none" stroke="#eff8f8" strokeWidth="1.2" />
                <polygon points="340,144 180,218 20,144 180,70" fill="none" stroke="#eff8f8" strokeWidth="1.2" />
              </svg>
            </div>
            <div className="h-room">
              <div className="h-panes">
                <div>
                  <span className="h-num text-2xl" style={{ color: "#eff8f8" }}><CountUp value={data.month.paid} /></span>
                  <span className="text-sm">{plural(data.month.paid, "проект оплачен", "проекта оплачено", "проектов оплачено")} в этом месяце</span>
                </div>
                <div>
                  <span className="h-num text-2xl" style={{ color: "#eff8f8" }}><CountUp value={data.month.created} /></span>
                  <span className="text-sm">{plural(data.month.created, "новый проект", "новых проекта", "новых проектов")}</span>
                </div>
              </div>
            </div>
            <nav className="h-acts" aria-label="Быстрые действия">
              <Link className="p" href="/crm/projects">+ Новый проект <ArrowRightIcon className="size-4" /></Link>
              <Link href="/crm/leads">Новые лиды <ArrowRightIcon className="size-4" /></Link>
              <Link href="/crm/calendar">Календарь <ArrowRightIcon className="size-4" /></Link>
              <Link href="/crm/section/inventory">Склад <ArrowRightIcon className="size-4" /></Link>
            </nav>
          </section>
        </div>
      ) : null}
    </>
  );
}
