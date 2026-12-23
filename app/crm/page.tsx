"use client";

import { ArrowRightIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, type CSSProperties } from "react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ContractorsPanel } from "@/features/contractors/overview-panel";
import { addDays } from "@/features/crm-shell/calendar";
import { dateTime, money, plural } from "@/features/crm-shell/format";
import { crmProjectHref } from "@/features/crm-shell/nav";
import type { CrmOverview } from "@/features/crm-shell/types";
import { QuickProjectButton } from "@/features/crm-shell/quick-project-button";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useViewerToday } from "@/features/crm-shell/use-viewer-today";
import { cn } from "@/lib/utils";

import "./overview-glass.css";

type Attention = CrmOverview["attention"][number];
type Install = CrmOverview["installs"][number];
type FilterId = "overdue" | "today" | "all" | "mine" | "acts" | "installs";

function dayKey(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayDiff(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00`);
  const end = Date.parse(`${to}T00:00:00`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  return Math.round((end - start) / 86_400_000);
}

function dueText(iso: string, today: string) {
  if (!iso || !today) return iso ? dateTime(iso) : "";
  const diff = dayDiff(today, dayKey(iso));
  if (diff === null) return "";
  if (diff === 0) return "сегодня";
  if (diff === 1) return "завтра";
  if (diff < 0) return `${diff} дн.`;
  if (diff < 21) return `через ${diff} дн.`;
  return new Date(iso).toLocaleDateString("ru-RU", { day: "numeric", month: "short" });
}

function isOverdue(card: Attention, today: string) {
  if (/просроч/i.test(card.urgency)) return true;
  if (!today || !card.installationAt) return false;
  const diff = dayDiff(today, dayKey(card.installationAt));
  return diff !== null && diff < 0;
}

function isToday(card: Attention, today: string) {
  if (/сегодня/i.test(`${card.urgency} ${card.next}`)) return true;
  return Boolean(today && card.installationAt && dayKey(card.installationAt) === today);
}

function matches(card: Attention, filter: FilterId, userId: string, today: string) {
  if (filter === "all") return true;
  if (filter === "mine") return Boolean(card.managerId) && card.managerId === userId;
  if (filter === "acts") return /акт/i.test(`${card.status} ${card.next}`);
  if (filter === "installs") return /монтаж/i.test(card.status);
  if (filter === "overdue") return isOverdue(card, today);
  return isToday(card, today);
}

function stageTone(card: Attention): "danger" | "warn" | "ok" | "muted" {
  if (/просроч/i.test(card.urgency)) return "danger";
  if (/акт/i.test(card.status)) return "warn";
  if (/сделан|выполн/i.test(card.status)) return "ok";
  return "muted";
}

function initials(name: string) {
  return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "").join("") || "?";
}

const OWNER_LINKS: Array<{ href: string; label: string; note: string; value: (data: CrmOverview) => string }> = [
  { href: "/crm/projects", label: "Выручка", note: "за выбранный период", value: (data) => money(data.periodPulse?.totals.revenue ?? data.activeRevenue) },
  { href: "/crm/section/accounting", label: "Деньги", note: "получено за период", value: (data) => money(data.periodPulse?.totals.received ?? data.activePaid) },
  { href: "/crm/section/paymentsdue", label: "Ждём оплату", note: "после монтажа", value: (data) => money(data.awaiting) },
  { href: "/crm/section/ratesCosts", label: "Маржа", note: "за выбранный период", value: (data) => (data.periodPulse ? `${data.periodPulse.totals.marginPct}%` : data.ownerDesk?.marginPct == null ? "—" : `${data.ownerDesk.marginPct}%`) },
  { href: "/crm/inventory", label: "Склад", note: "стоимость остатков", value: (data) => (data.ownerDesk?.stockValue == null ? "—" : money(data.ownerDesk.stockValue)) },
  { href: "/crm/section/payroll", label: "Зарплата", note: "к выплате за период", value: (data) => (data.periodPulse ? money(data.periodPulse.totals.payrollToPay) : "Открыть") },
  { href: "/crm/section/team", label: "Команда", note: "сотрудники", value: (data) => (data.ownerDesk?.team == null ? "—" : String(data.ownerDesk.team)) },
  { href: "/crm/control-center", label: "Центр управления", note: "сервисы и агенты", value: () => "Открыть" },
  { href: "/crm/bank", label: "Счета и карты", note: "BMO, Chase", value: () => "Открыть" },
  { href: "/crm/section/settings", label: "Настройки", note: "интеграции", value: () => "Открыть" },
];

/** The owner's home is the company desk. The manager's home below it is unchanged, and nothing of it is removed. */
function OwnerPulse({ data, period, shift, onPeriod, onShift }: { data: CrmOverview; period: string; shift: number; onPeriod: (period: "week" | "month" | "quarter" | "year") => void; onShift: (shift: number) => void }) {
  const pulse = data.periodPulse;
  return (
    <section className="crm-owner-pulse" aria-label="Пульт владельца">
      <div className="crm-overview-heading">
        <h2>Пульт владельца</h2>
        <span className="crm-overview-meta">{period === "month" ? "Месяц" : period === "quarter" ? "Квартал" : period === "year" ? "Год" : "Неделя с понедельника"}, Лос-Анджелес · {pulse ? `${pulse.start} — ${pulse.end}` : "период"}</span>
      </div>
      <div className="crm-owner-period" role="group" aria-label="Период">
        <button type="button" onClick={() => onShift(shift - 1)} aria-label="Предыдущий период">‹</button>
        {([["week", "Неделя"], ["month", "Месяц"], ["quarter", "Квартал"], ["year", "Год"]] as const).map(([id, label]) => (
          <button key={id} type="button" aria-pressed={period === id} onClick={() => onPeriod(id)}>{label}</button>
        ))}
        <button type="button" onClick={() => onShift(shift + 1)} aria-label="Следующий период">›</button>
      </div>
      <div className="crm-owner-tiles">
        {OWNER_LINKS.map((item) => (
          <Link key={item.href} href={item.href} className="crm-owner-tile">
            <span>{item.label}</span>
            <b>{item.value(data)}</b>
            <small>{item.note}</small>
          </Link>
        ))}
      </div>
      {pulse ? (
        <div className="crm-owner-period-table" data-owner-period-table>
          <table>
            <thead>
              <tr><th>День</th><th>Выручка</th><th>Получено</th><th>Монтажи</th><th>Зарплата</th><th>Расходы</th><th>Маржа</th></tr>
            </thead>
            <tbody>
              {pulse.rows.map((row) => (
                <tr key={row.key}>
                  <td>{row.label}</td>
                  <td>{money(row.revenue)}</td>
                  <td>{money(row.received)}</td>
                  <td>{row.installs}</td>
                  <td>{money(row.payroll)}</td>
                  <td>{money(row.costs)}</td>
                  <td>{row.marginPct}%</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Итого</td>
                <td>{money(pulse.totals.revenue)}</td>
                <td>{money(pulse.totals.received)}</td>
                <td>{pulse.totals.installs}</td>
                <td>{money(pulse.totals.payrollToPay)}</td>
                <td>{money(pulse.totals.costs)}</td>
                <td>{pulse.totals.marginPct}%</td>
              </tr>
            </tfoot>
          </table>
          <ul className="crm-owner-period-cards">
            {pulse.rows.map((row) => (
              <li key={row.key}>
                <b>{row.label}</b>
                <span>Выручка {money(row.revenue)}</span>
                <span>Получено {money(row.received)}</span>
                <span>Монтажи {row.installs}</span>
                <span>Зарплата {money(row.payroll)}</span>
                <span>Расходы {money(row.costs)}</span>
                <span>Маржа {row.marginPct}%</span>
              </li>
            ))}
            <li className="crm-owner-period-total">
              <b>Итого</b>
              <span>Выручка {money(pulse.totals.revenue)}</span>
              <span>Получено {money(pulse.totals.received)}</span>
              <span>Монтажи {pulse.totals.installs}</span>
              <span>Зарплата {money(pulse.totals.payrollToPay)}</span>
              <span>Расходы {money(pulse.totals.costs)}</span>
              <span>Маржа {pulse.totals.marginPct}%</span>
            </li>
          </ul>
        </div>
      ) : null}
      {data.fixedPulse ? (
        <div className="crm-owner-breakeven" data-break-even>
          <div className="crm-paybar crm-paybar-stage"><span style={{ width: `${data.fixedPulse.pct}%` }} /></div>
          <p>{data.fixedPulse.reached ? `Постоянные расходы закрыты. Всё что выше — прибыль: ${money(data.fixedPulse.above)}` : `Постоянные расходы закрыты ${money(data.fixedPulse.covered)} из ${money(data.fixedPulse.monthly)} в этом месяце`}</p>
          <p className="crm-overview-meta">Вклад {money(data.fixedPulse.contribution)} − постоянные {money(data.fixedPulse.monthly)} = до налога {money(data.fixedPulse.beforeTax)}; налог {money(data.fixedPulse.tax)}; чистыми {money(data.fixedPulse.net)}.</p>
        </div>
      ) : null}
    </section>
  );
}

function NeonRing({ pct, color }: { pct: number; color: string }) {
  const value = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  return (
    <svg className="crm-neon-ring" width="64" height="64" viewBox="0 0 64 64" style={{ "--ring-color": color } as CSSProperties} aria-hidden="true">
      <rect x="5" y="5" width="54" height="54" rx="6" fill="none" stroke="rgb(143 208 180 / .28)" strokeWidth="5" />
      <rect x="5" y="5" width="54" height="54" rx="6" fill="none" stroke={color} strokeWidth="5" pathLength="100" strokeDasharray={`${value} ${100 - value}`} strokeLinecap="round" />
      <text x="32" y="36" textAnchor="middle" fontSize="13" fontWeight="600" fill="currentColor">{value}%</text>
    </svg>
  );
}

function Metric({ pct, title, sub, color }: { pct: number; title: string; sub: string; color: string }) {
  return (
    <Card className="crm-overview-panel py-3">
      <CardContent className="flex items-center gap-3 px-3">
        <NeonRing pct={pct} color={color} />
        <div className="min-w-0">
          <div className="rp-display truncate text-lg leading-tight tabular-nums">{title}</div>
          <div className="text-muted-foreground text-xs leading-snug">{sub}</div>
        </div>
      </CardContent>
    </Card>
  );
}

function Owed({ rows, total, count }: { rows: NonNullable<CrmOverview["owed"]>; total: number; count: number }) {
  return (
    <div className="grid gap-2">
      <div className="crm-overview-owed-heading">
        <h3>С кого получить деньги</h3>
        {rows.length ? <span className="tabular-nums">{money(total)} · {count} пр.</span> : null}
      </div>
      {rows.length ? (
        <ul className="crm-overview-rows">
          {rows.map((row) => {
            const pct = row.sum > 0 ? Math.max(0, Math.min(100, Math.round((row.paid / row.sum) * 100))) : 0;
            return (
              <li key={row.id}>
                <Link href={`/crm/projects/${encodeURIComponent(row.id)}?returnTo=${encodeURIComponent("/crm")}`} className="crm-overview-row">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <b>{row.client}</b>
                      {row.done ? <Pill tone="ok">монтаж сделан</Pill> : null}
                    </div>
                    <div className="crm-overview-meta">{row.number}</div>
                    <div className="crm-paybar mt-1" aria-hidden="true"><span style={{ width: `${pct}%` }} /></div>
                    <div className="crm-overview-meta">оплачено {money(row.paid)}</div>
                  </div>
                  <div className="crm-overview-amount">{money(row.debt)}</div>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <p className="crm-overview-meta">По согласованным проектам долгов нет.</p>}
      {count > rows.length ? (
        <Link href="/crm/projects" className="crm-overview-link justify-self-end">
          Все долги <ArrowRightIcon aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}

/**
 * Owner, 2026-12-17: «маркер по данному заказу, для статистики, и чтобы я понимал, что данный заказ закрыт
 * без замера» — how many such orders, for how much, and how often the client agrees, beside measured orders.
 */
function WithoutMeasure({ stats }: { stats: NonNullable<CrmOverview["withoutMeasure"]> }) {
  return (
    <div className="grid gap-2 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span>
          {stats.count} {plural(stats.count, "заказ", "заказа", "заказов")} на {money(stats.sum)}
        </span>
        <b className="tabular-nums">{stats.conversionPct == null ? "—" : `${stats.conversionPct}%`} согласовали</b>
      </div>
      <span className="crm-overview-meta">
        Согласовано {stats.agreed} на {money(stats.agreedSum)}
        {stats.measuredConversionPct == null ? "" : ` · с замером согласуют ${stats.measuredConversionPct}%`}
      </span>
    </div>
  );
}

function Directions({ rows, totalProjects }: { rows: CrmOverview["directions"]; totalProjects: number }) {
  const total = rows.reduce((sum, row) => sum + row.sum, 0);
  if (!(total > 0)) return null;
  let offset = 0;
  return (
    <div className="crm-overview-directions">
      <div className="relative">
        <svg viewBox="0 0 120 120" role="img" aria-label="Доли направлений в сумме активных проектов">
          <circle cx="60" cy="60" r="46" fill="none" stroke="rgb(143 208 180 / .25)" strokeWidth="12" />
          {rows.map((row) => {
            const part = (100 * row.sum) / total;
            const arc = (
              <circle
                key={row.title}
                className="crm-neon-ring"
                cx="60"
                cy="60"
                r="46"
                pathLength="100"
                fill="none"
                stroke={row.color}
                strokeWidth="12"
                strokeDasharray={`${part} ${100 - part}`}
                strokeDashoffset={-offset}
                transform="rotate(-90 60 60)"
                style={{ "--ring-color": row.color } as CSSProperties}
              />
            );
            offset += part;
            return arc;
          })}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <b className="rp-display block text-xl tabular-nums">{totalProjects}</b>
            <span className="text-muted-foreground text-[10px]">в работе</span>
          </div>
        </div>
      </div>
      <ul className="crm-overview-legend">
        {rows.map((row) => (
          <li key={row.title}>
            <span className="crm-overview-dot" aria-hidden="true" style={{ backgroundColor: row.color, boxShadow: `0 0 6px ${row.color}` }} />
            <span className="truncate">{row.title}</span>
            <b className="crm-overview-amount">{money(row.sum)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PriorityRow({ card, today, showMargin }: { card: Attention; today: string; showMargin: boolean }) {
  const late = isOverdue(card, today);
  return (
    <>
      <div className="min-w-0">
        <b>{card.client}</b>
        <div className="crm-overview-meta">{card.number}</div>
      </div>
      <div><Pill tone={stageTone(card)}>{card.urgency || card.status}</Pill></div>
      <div className="tabular-nums">{card.sum > 0 ? money(card.sum) : "—"}</div>
      <div>
        {card.next ? (
          <Link href={crmProjectHref(card)} className="crm-next-btn">{card.next} <ArrowRightIcon aria-hidden="true" /></Link>
        ) : "—"}
      </div>
      <div className={cn("tabular-nums", late && "text-destructive")}>{dueText(card.installationAt, today) || "—"}</div>
      <div className="flex items-center gap-1">
        {card.manager ? <span className="crm-crew" title={card.manager}>{initials(card.manager)}</span> : null}
        <span className="truncate text-xs">{card.manager || "—"}</span>
      </div>
      {showMargin ? <div className="tabular-nums">{typeof card.marginPct === "number" ? `${card.marginPct}%` : "—"}</div> : null}
    </>
  );
}

function WeekInstalls({ rows, today }: { rows: Install[]; today: string }) {
  const days = today ? Array.from({ length: 7 }, (_, index) => addDays(today, index)) : [];
  if (!days.length) {
    return rows.length ? (
      <ul className="crm-overview-rows">
        {rows.map((visit) => (
          <li key={visit.id}>
            <Link href={`/crm/projects/${encodeURIComponent(visit.id)}?returnTo=${encodeURIComponent("/crm")}`} className="crm-overview-row">
              <div>
                <b>{visit.client}</b>
                <div className="crm-overview-meta">{dateTime(visit.at)}{visit.address ? ` · ${visit.address}` : ""}</div>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    ) : <p className="crm-overview-meta">На ближайшую неделю монтажей не назначено.</p>;
  }
  const placed = days.some((day) => rows.some((row) => dayKey(row.at) === day));
  return (
    <>
      <div className="crm-week">
        {days.map((day) => {
          const date = new Date(`${day}T12:00:00`);
          const items = rows.filter((row) => dayKey(row.at) === day);
          return (
            <div key={day} className="crm-week-day">
              <b>{date.toLocaleDateString("ru-RU", { weekday: "short" })} {date.getDate()}</b>
              <span className="text-muted-foreground text-[10px]">{items.length || "—"}</span>
              {items.map((visit) => (
                <Link key={visit.id} href={`/crm/projects/${encodeURIComponent(visit.id)}?returnTo=${encodeURIComponent("/crm")}`} className="crm-week-card">
                  <div className="font-semibold tabular-nums">{new Date(visit.at).toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" })}</div>
                  <div className="truncate">{visit.client}</div>
                  {visit.address ? <div className="text-muted-foreground truncate">{visit.address}</div> : null}
                  {visit.crew.length ? <div>{visit.crew.slice(0, 2).map((name) => <span key={name} className="crm-crew" title={name}>{initials(name)}</span>)}</div> : null}
                </Link>
              ))}
            </div>
          );
        })}
      </div>
      {!placed && rows.length ? <p className="crm-overview-meta mt-2">Есть монтажи рядом с этой неделей — откройте календарь.</p> : null}
      {!rows.length ? <p className="crm-overview-meta mt-2">На ближайшую неделю монтажей не назначено.</p> : null}
    </>
  );
}

export default function CrmOverviewPage() {
  const [period, setPeriod] = useState<"week" | "month" | "quarter" | "year">("week");
  const [shift, setShift] = useState(0);
  const { data, error, loading, reload } = useCrmData<CrmOverview>(`/api/v1/crm-ui/overview?period=${period}&shift=${shift}`);
  const today = useViewerToday();
  const [filter, setFilter] = useState<FilterId>("all");
  const showMargin = Boolean(data?.user.role === "owner" && data.attention.some((card) => typeof card.marginPct === "number"));
  const showMine = Boolean(data?.attention.some((card) => card.managerId));
  const rows = useMemo(() => {
    if (!data) return [];
    return data.attention.filter((card) => matches(card, filter, data.user.id, today));
  }, [data, filter, today]);
  const overdueCount = data && today ? data.attention.filter((card) => isOverdue(card, today)).length : 0;
  const todayCount = data && today ? data.attention.filter((card) => isToday(card, today)).length : 0;

  const filters: Array<{ id: FilterId; label: string; count?: number }> = [
    { id: "overdue", label: "просрочено", count: overdueCount },
    { id: "today", label: "сегодня", count: todayCount },
    { id: "all", label: "Все" },
    ...(showMine ? [{ id: "mine" as const, label: "Мои" }] : []),
    { id: "acts", label: "Акты" },
    { id: "installs", label: "Монтаж" },
  ];

  return (
    <div className="crm-overview">
      <PageHeader title="Главная" loading={loading} onReload={() => void reload()}>
        <QuickProjectButton className="rp-create">
          <span className="rp-create-long">+ Создать проект</span>
          <span className="rp-create-short">+ Проект</span>
        </QuickProjectButton>
      </PageHeader>
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <div className="crm-overview-body">
          {data.user.role === "owner" ? <OwnerPulse data={data} period={period} shift={shift} onPeriod={(next) => { setPeriod(next); setShift(0); }} onShift={setShift} /> : null}
          <section className="crm-overview-metrics" aria-label="Показатели активных проектов">
            <Metric pct={data.paidPct} title={money(data.activePaid)} sub={`оплачено из ${money(data.activeRevenue)} в работе`} color="#1f9a6a" />
            <Metric pct={data.reachedPct} title={`${data.reachedCount} из ${data.activeCount}`} sub="проектов дошли до монтажа" color="#2f7de1" />
            <Metric pct={data.linePct} title={`${data.lineDone} из ${data.lineTotal}`} sub="услуг выполнено в работе" color="#d08a1e" />
            <Metric pct={data.awaitingPct} title={money(data.awaiting)} sub="ждём оплату после монтажа" color="#7a4ec4" />
          </section>

          <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
            <CardHeader className="crm-overview-heading flex flex-row flex-wrap items-center justify-between p-0">
              <h2>Воронка проектов</h2>
              <span className="crm-overview-meta">{data.activeCount} {plural(data.activeCount, "проект", "проекта", "проектов")} · {money(data.activeRevenue)} в работе</span>
              <Link href="/crm/projects" className="crm-overview-link">Открыть воронку <ArrowRightIcon aria-hidden="true" /></Link>
            </CardHeader>
            <CardContent className="p-0">
              <ol className="crm-overview-stages">
                {data.funnel.map((stage) => (
                  <li key={stage.id}>
                    <Link href={`/crm/projects#${stage.id}`} className="crm-overview-stage" style={{ "--crm-overview-stage-color": stage.color } as CSSProperties}>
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
            <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading gap-2 p-0">
                <h2>Что сделать в первую очередь</h2>
                <div className="flex flex-wrap gap-1" role="tablist" aria-label="Срок задач">
                  {filters.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={filter === item.id}
                      data-tone={item.id}
                      className={cn("crm-filter", filter === item.id && "is-on")}
                      onClick={() => setFilter(item.id)}
                    >
                      {item.count ? `${item.count} ` : ""}{item.label}
                    </button>
                  ))}
                </div>
              </CardHeader>
              <CardContent className="p-0">
                {rows.length ? (
                  <>
                    <div className={cn("crm-priority", showMargin && "has-margin")}>
                      <span>Клиент · заказ</span><span>Этап</span><span>Сумма</span><span>Следующее действие</span><span>Срок</span><span>Отв.</span>
                      {showMargin ? <span>Маржа</span> : null}
                      {rows.map((card) => <PriorityRow key={card.id} card={card} today={today} showMargin={showMargin} />)}
                    </div>
                    <ul className="crm-priority-cards">
                      {rows.map((card) => (
                        <li key={card.id}>
                          <Link href={`/crm/projects/${encodeURIComponent(card.id)}?returnTo=${encodeURIComponent("/crm")}`} className="crm-priority-card">
                            <div className="flex items-start justify-between gap-2">
                              <div>
                                <b>{card.client}</b>
                                <div className="crm-overview-meta">{card.number}</div>
                              </div>
                              <div className="text-end">
                                <div className="tabular-nums font-semibold">{card.sum > 0 ? money(card.sum) : ""}</div>
                                <div className={cn("text-xs", isOverdue(card, today) && "text-destructive")}>{dueText(card.installationAt, today)}</div>
                              </div>
                            </div>
                            <Pill tone={stageTone(card)}>{card.urgency || card.status}</Pill>
                            {card.next ? <div className="crm-next-btn mt-2">{card.next}</div> : null}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : <p className="crm-overview-meta">В этом срезе задач нет.</p>}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="crm-overview-meta">{rows.length} из {data.activeCount} · по срочности</span>
                  <Link href="/crm/tasks" className="crm-overview-link">Все задачи <ArrowRightIcon aria-hidden="true" /></Link>
                </div>
              </CardContent>
            </Card>

            <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading gap-1 p-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2>{data.periodPulse ? "Деньги за период" : "Деньги за месяц"}</h2>
                  <b className="rp-display text-2xl tabular-nums">{money(data.periodPulse?.totals.revenue ?? data.month.revenue)}</b>
                </div>
                <span className="crm-overview-meta">
                  {data.periodPulse
                    ? `${data.periodPulse.start} — ${data.periodPulse.end} · получено ${money(data.periodPulse.totals.received)} · монтажей ${data.periodPulse.totals.installs}`
                    : `${data.month.paid} ${plural(data.month.paid, "проект оплачен", "проекта оплачено", "проектов оплачено")} · ${data.month.created} ${plural(data.month.created, "новый", "новых", "новых")}`}
                </span>
              </CardHeader>
              <CardContent className="border-t p-0 pt-3">
                <Owed rows={data.owed ?? []} total={data.owedTotal ?? 0} count={data.owedCount ?? 0} />
              </CardContent>
            </Card>
          </div>

          <div className="crm-overview-bottom">
            {data.withoutMeasure && data.withoutMeasure.count > 0 ? (
              <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
                <CardHeader className="crm-overview-heading flex flex-row flex-wrap items-center justify-between p-0">
                  <h2>Закрыто без замера</h2>
                  <Link href="/crm/projects#bez-zamera" className="crm-overview-link">Открыть список <ArrowRightIcon aria-hidden="true" /></Link>
                </CardHeader>
                <CardContent className="p-0">
                  <WithoutMeasure stats={data.withoutMeasure} />
                </CardContent>
              </Card>
            ) : null}
            {data.directions.some((row) => row.sum > 0) ? (
              <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
                <CardHeader className="crm-overview-heading flex flex-row items-center justify-between p-0">
                  <h2>Направления в работе</h2>
                  <span className="crm-overview-meta">Все</span>
                </CardHeader>
                <CardContent className="p-0">
                  <Directions rows={data.directions} totalProjects={data.activeCount} />
                </CardContent>
              </Card>
            ) : null}
            <Card className="crm-overview-panel gap-3 p-[var(--crm-overview-inset)]">
              <CardHeader className="crm-overview-heading flex flex-row flex-wrap items-center justify-between p-0">
                <h2>Монтажи на 7 дней</h2>
                <span className="crm-overview-meta">{data.installs.length} {plural(data.installs.length, "монтаж", "монтажа", "монтажей")}</span>
                <Link href="/crm/calendar" className="crm-overview-link">Открыть календарь монтажей <ArrowRightIcon aria-hidden="true" /></Link>
              </CardHeader>
              <CardContent className="p-0">
                <WeekInstalls rows={data.installs} today={today} />
              </CardContent>
            </Card>
          </div>

          <ContractorsPanel />
        </div>
      ) : null}
    </div>
  );
}
