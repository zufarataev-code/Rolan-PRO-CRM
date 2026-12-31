"use client";

import Link from "next/link";
import { useState } from "react";

import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { money, moneyExact, plural } from "@/features/crm-shell/format";
import { MoneyCard, MoneyChip, MoneyTile, projectLink, weekText } from "@/features/crm-shell/money-ui";
import type { OwnerPeriod, ownerPeriodCosts } from "@/features/crm-shell/owner-home";
import type { CrmCalendar, CrmDistricts, CrmLeadSourceRow, CrmMissedRow, CrmOverview } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

const HOME = "/crm";
const UNITS: { id: OwnerPeriod; title: string }[] = [
  { id: "day", title: "Сегодня" },
  { id: "week", title: "Неделя" },
  { id: "month", title: "Месяц" },
  { id: "quarter", title: "Квартал" },
  { id: "year", title: "Год" },
];

type OwnerHomePayload = {
  period: OwnerPeriod;
  shift: number;
  label: string;
  overview: CrmOverview;
  funnel: {
    leads: number;
    measured: number;
    proposed: number;
    paid: number;
    leadToMeasure: number | null;
    measureToProposal: number | null;
    proposalToPay: number | null;
    averageCheck: number | null;
  };
  sources: { rows: CrmLeadSourceRow[]; spend: number | null; cpl: number | null };
  leadsLoaded: boolean;
  periodCosts?: ReturnType<typeof ownerPeriodCosts> | null;
  profit: {
    contributions: number;
    fixedCosts: number;
    beforeTax: number;
    tax: number;
    net: number;
    covered: number;
    target: number;
    pct: number;
    taxPercent: number;
  } | null;
  marginFloor: number;
  marginQueue: { id: string; client: string; number: string; marginPct: number | null; sum: number }[];
  claims: { id: string; projectId: string; client: string; number: string; hoursLeft: number | null; overdue: boolean }[];
  claimSlaHours: number;
  cashflow: { owed: number | null; payroll: number | null; materials: number | null; net: number | null } | null;
  calendar: CrmCalendar;
  districts: CrmDistricts;
};

const pct = (value: number | null) => (value == null ? "—" : `${value}%`);

function routeDay(calendar: CrmCalendar) {
  const upcoming = calendar.events.find((event) => event.day >= calendar.today && event.address.trim());
  if (upcoming) return upcoming.day;
  const past = [...calendar.events].reverse().find((event) => event.address.trim());
  return past?.day ?? calendar.today;
}
const days = (count: number) => `${count} ${plural(count, "день", "дня", "дней")}`;

export function OwnerHome() {
  const [period, setPeriod] = useState<OwnerPeriod>("week");
  const [shift, setShift] = useState(0);
  const { data: response, error, loading } = useCrmData<OwnerHomePayload>(`/api/v1/crm-ui/owner-home?period=${period}&shift=${shift}`);
  const data = response?.period === period && response.shift === shift ? response : null;
  const overview = data?.overview;
  const pulse = overview?.periodPulse;
  const bank = overview?.bank?.connected ? overview.bank : null;

  return (
    <div className="crm-m-grid is-owner-home">
      <style>{`
        html:not([data-rp-crm-theme="emerald"]) .rp-crm .is-owner-home .crm-m-card,
        html:not([data-rp-crm-theme="emerald"]) .rp-crm .is-owner-home .crm-m-tile {
          background: #ffffff !important;
          background-image: none !important;
          color: #002e32 !important;
        }
      `}</style>
      <MoneyCard className="is-wide is-ok-card" label="Период" title="Период">
        <div className="crm-owner-period" role="group" aria-label="Период">
          <button type="button" aria-label="Назад" onClick={() => setShift((value) => value - 1)}>‹</button>
          <b>{data?.label ?? "…"}</b>
          <button type="button" aria-label="Вперёд" onClick={() => setShift((value) => value + 1)}>›</button>
          {UNITS.map((unit) => (
            <button key={unit.id} type="button" aria-pressed={period === unit.id} onClick={() => { setPeriod(unit.id); setShift(0); }}>{unit.title}</button>
          ))}
        </div>
      </MoneyCard>
      <LoadError message={error} />
      {!data && (loading || !error) ? <LoadingBlock /> : null}
      {data && overview ? (
        <>
          <MoneyCard className="is-wide is-ok-card" label="Главные цифры" title="Деньги и прибыль">
            <div className="crm-m-tiles is-owner">
              <MoneyTile title="На счетах" value={bank ? moneyExact(bank.cash) : "нет данных"} chip={bank ? <MoneyChip tone={bank.test ? "warn" : "good"}>{bank.test ? "тестовый банк" : "из банка"}</MoneyChip> : undefined} note={!bank ? "Банк не подключён" : undefined} href="/crm/money" />
              <MoneyTile title="Клиенты должны" value={money(overview.owedTotal ?? 0)} note={`${overview.owedCount ?? 0} ${plural(overview.owedCount ?? 0, "проект", "проекта", "проектов")}`} href="/crm/money" />
              <MoneyTile title={period === "week" && shift === 0 ? "Пришло за неделю" : "Пришло"} value={money(pulse?.totals.received ?? 0)} note={pulse ? weekText({ start: pulse.start, last: pulse.end }) : undefined} href="/crm/money" />
              <MoneyTile title="Зарплата к выплате" value={overview.payrollDue == null ? "нет данных" : money(overview.payrollDue)} note="с остатком прошлых недель" href="/crm/section/payroll" />
              <MoneyTile title="Выручка" value={money(pulse?.totals.revenue ?? 0)} note="за выбранный период" href="/crm/analytics" />
              <MoneyTile title="В работе" value={money(overview.activeRevenue)} note={`${overview.activeCount} ${plural(overview.activeCount, "проект", "проекта", "проектов")}`} href="/crm/projects" />
            </div>
            {data.periodCosts ? <div className="crm-m-tiles">
              <MoneyTile title="Реклама" value={moneyExact(data.periodCosts.advertising)} note={data.periodCosts.adSource === "bank" ? "Списания банка; не все каналы могут быть учтены" : data.periodCosts.adSource === "google" ? "Google Ads; остальные каналы не подтверждены" : data.periodCosts.adSource === "crm" ? "Оплаты в журнале CRM" : "Расчётный бюджет; фактические траты не подтверждены"} />
              <MoneyTile title="Постоянные расходы" value={data.periodCosts.fixedCosts == null ? "нет данных" : moneyExact(data.periodCosts.fixedCosts)} note="По календарным дням из текущих настроек" />
            </div> : null}
            {data.profit ? (
              <div className="crm-home-breakeven" data-break-even>
                <span className="crm-m-bar" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, data.profit.pct))}%` }} /></span>
                <p className="crm-m-note">Постоянные расходы покрыты: {money(data.profit.covered)} из {money(data.profit.target)}</p>
                <div className="crm-m-tiles">
                  <MoneyTile title="Прибыль до налога" value={money(data.profit.beforeTax)} note="Оценка: вклад проектов минус реклама и постоянные расходы" />
                  <MoneyTile title={`Резерв налога ${data.profit.taxPercent}%`} value={money(data.profit.tax)} note="ставка из настроек" href="/crm/section/settings" />
                  <MoneyTile title="Чистая прибыль (оценка)" value={money(data.profit.net)} note="после резерва налога" tone={data.profit.net < 0 ? "bad" : undefined} />
                </div>
              </div>
            ) : (
              <p className="crm-m-note">Постоянные расходы: нет данных. <Link href="/crm/section/settings">Открыть настройки</Link></p>
            )}
            {pulse ? (
              <div className="crm-m-scroll crm-home-pulse" data-owner-period-table>
                <table className="crm-m-table is-days">
                  <thead><tr><th>{period === "month" ? "Неделя" : period === "quarter" || period === "year" ? "Месяц" : "День"}</th><th>Выручка</th><th>Получено</th><th>Монтажи</th><th>Зарплата</th><th>Реклама</th><th>Постоянные</th><th>Прибыль до налога*</th></tr></thead>
                  <tbody>
                    {pulse.rows.map((row) => {
                      const cost = data.periodCosts?.rows.find((item) => item.key === row.key);
                      return <tr key={row.key}><th scope="row">{row.label}</th><td>{money(row.revenue)}</td><td>{money(row.received)}</td><td>{row.installs}</td><td>{money(row.payroll)}</td><td>{cost?.advertising == null ? "—" : moneyExact(cost.advertising)}</td><td>{cost?.fixedCosts == null ? "—" : moneyExact(cost.fixedCosts)}</td><td>{cost?.beforeTax == null ? "—" : moneyExact(cost.beforeTax)}</td></tr>;
                    })}
                  </tbody>
                </table>
                <p className="crm-m-note">*Оценка по завершённым работам и действующим настройкам расходов. «—» — нет подтверждённых данных по рекламе или постоянным расходам. В расчёте вместо отсутствующих рекламных расходов остаётся проектный бюджет; архив ставок и прочие каналы требуют сверки. Выплаты отдельно не вычитаются повторно.</p>
              </div>
            ) : null}
          </MoneyCard>

          <p className="crm-owner-section">Воронка и лиды</p>
          <MoneyCard className="is-wide is-ok-card" label="Воронка и лиды" title="Воронка и средний чек">
            {data.leadsLoaded ? (
              <ol className="crm-owner-funnel">
                <li><b>{data.funnel.leads}</b><span>Лид</span></li>
                <li><b>{data.funnel.measured}</b><span>Замер · {pct(data.funnel.leadToMeasure)}</span></li>
                <li><b>{data.funnel.proposed}</b><span>КП · {pct(data.funnel.measureToProposal)}</span></li>
                <li><b>{data.funnel.paid}</b><span>Оплата · {pct(data.funnel.proposalToPay)}</span></li>
              </ol>
            ) : <p className="crm-m-note">Лиды: нет данных.</p>}
            <p className="crm-m-note">Средний чек: {data.funnel.averageCheck == null ? "нет данных" : money(data.funnel.averageCheck)}</p>
            {data.sources.rows.length ? (
              <ul className="crm-home-sources">
                {data.sources.rows.map((row) => (
                  <li key={row.code}><span className="crm-home-source" style={{ background: row.color }} aria-hidden="true" /><span>{row.label}</span><b>{row.leads}</b></li>
                ))}
              </ul>
            ) : <p className="crm-m-note">За этот период заявок нет.</p>}
            <p className="crm-m-note">{data.sources.spend == null ? "Расход Google Ads не записан, CPL не считается." : `Google Ads ${money(data.sources.spend)} · CPL по всем лидам ${data.sources.cpl == null ? "нет данных" : money(data.sources.cpl)}`}</p>
          </MoneyCard>

          <p className="crm-owner-section">Контроль и упущения</p>
          <MoneyCard className="is-wide is-ok-card is-missed" title="Упущено менеджерами" label="Упущено менеджерами">
            <Missed rows={overview.ownerHome?.missed ?? []} slaHours={overview.ownerHome?.leadCallSlaHours ?? 24} followDays={overview.ownerHome?.proposalFollowUpDays ?? 3} />
          </MoneyCard>
          <MoneyCard className="is-wide is-ok-card" title={`Маржа ниже ${data.marginFloor}%`} label="Маржа ниже порога">
            {data.marginQueue.length ? (
              <ul className="crm-m-rows">
                {data.marginQueue.map((row) => (
                  <li key={row.id}>
                    <Link className="crm-m-row" href={projectLink(row.id, HOME)}>
                      <span>{row.client}<small>{row.number} · {money(row.sum)}</small></span>
                      <span className="crm-m-client">{row.marginPct}% ›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="crm-m-note">Проектов с маржой ниже {data.marginFloor}% нет.</p>}
            <p className="crm-m-note">Блокировка сделки выключена, пока её не включат в настройках.</p>
          </MoneyCard>

          <p className="crm-owner-section">Ближайшие 7–14 дней</p>
          <MoneyCard className="is-ok-card is-installs" title="Загрузка бригад" label="Загрузка бригад">
            <p className="crm-m-note">Монтажей на 7 дней: {overview.installs.length}</p>
            <p className="crm-m-note">Свободные слоты: нет данных</p>
            {overview.installs.length ? (
              <ul className="crm-m-rows">
                {overview.installs.map((visit) => (
                  <li key={`${visit.id}-${visit.at}`}>
                    <Link className="crm-m-row" href={projectLink(visit.id, HOME)}>
                      <span>{visit.client}<small>{visit.crew.join(", ") || "монтажник не назначен"}</small></span>
                      <span className="crm-m-client">›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            <Link className="crm-m-more" href="/crm/calendar">Открыть календарь</Link>
          </MoneyCard>
          <MoneyCard className="is-ok-card" title="Рекламации" label="Рекламации">
            <p className="crm-m-note">SLA {data.claimSlaHours} ч · открыто {data.claims.length}</p>
            {data.claims.length ? (
              <ul className="crm-m-rows">
                {data.claims.map((row) => (
                  <li key={row.id}>
                    <Link className="crm-m-row" href={projectLink(row.projectId, HOME)}>
                      <span>{row.client}<small>{row.hoursLeft == null ? "SLA нет данных" : row.overdue ? `просрочена на ${Math.abs(row.hoursLeft)} ч` : `осталось ${row.hoursLeft} ч`}</small></span>
                      <span className="crm-m-client">›</span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : <p className="crm-m-note">Открытых рекламаций нет.</p>}
          </MoneyCard>
          <MoneyCard className="is-wide is-ok-card" title="Деньги на 14 дней" label="Деньги на 14 дней">
            {data.cashflow ? (
              <div className="crm-m-tiles">
                <MoneyTile title="Клиенты должны" value={data.cashflow.owed == null ? "нет данных" : money(data.cashflow.owed)} />
                <MoneyTile title="Зарплата" value={data.cashflow.payroll == null ? "нет данных" : money(data.cashflow.payroll)} />
                <MoneyTile title="Материалы" value={data.cashflow.materials == null ? "нет данных" : money(data.cashflow.materials)} />
                <MoneyTile title="Ожидаемый остаток" value={data.cashflow.net == null ? "нет данных" : money(data.cashflow.net)} />
              </div>
            ) : <p className="crm-m-note">нет данных</p>}
          </MoneyCard>

          <MoneyCard className="is-wide is-ok-card crm-owner-map" label="Карта заказов" title="Карта заказов">
            <CalendarMap
              events={data.calendar.events}
              config={data.calendar.map}
              routeDayLabel={routeDay(data.calendar)}
              routeEvents={data.calendar.events.filter((event) => event.day === routeDay(data.calendar))}
              neon
            />
            {data.districts.rows.length ? (
              <ul className="crm-owner-districts">
                {data.districts.rows.slice(0, 6).map((row) => (
                  <li key={row.name} className="crm-cal-district">
                    <b>{row.name}</b>
                    <span>{row.orders} {plural(row.orders, "заказ", "заказа", "заказов")}</span>
                    <span>{row.revenue == null ? "сумма скрыта" : money(row.revenue)}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="crm-m-note">Районы: нет данных.</p>}
          </MoneyCard>
        </>
      ) : null}
    </div>
  );
}

function Missed({ rows, slaHours, followDays }: { rows: CrmMissedRow[]; slaHours: number; followDays: number }) {
  return (
    <>
      <p className="crm-home-k"><i className={rows.length ? "is-warn" : "is-ok"} aria-hidden="true" />{rows.length ? `Просрочено: ${rows.length}` : "Всё в порядке"}</p>
      <p className="crm-m-note">Лид без звонка дольше {slaHours} ч и КП без ответа дольше {followDays} дн.</p>
      {rows.length ? (
        <ul className="crm-m-rows">
          {rows.map((row) => (
            <li key={`${row.kind}-${row.id}`}>
              <Link className="crm-m-row" href={row.href}>
                <span>{row.client}<small>{row.manager} · {row.reason} · {days(row.days)}</small></span>
                <span className="crm-m-client">{row.sum == null ? "›" : `${money(row.sum)} ›`}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : <p className="crm-m-note">Просроченных лидов и КП нет.</p>}
    </>
  );
}
