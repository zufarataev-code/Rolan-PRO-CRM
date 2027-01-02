"use client";

import Link from "next/link";
import { useState } from "react";

import type { currentWork } from "./current-work";
import { TENTATIVE_COLOR } from "./calendar";
import { ServiceProfit } from "./dashboard-charts";
import { DirectionProfit } from "./direction-profit";
import { OwnerSaleIndicators } from "./owner-sale-indicators";
import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { money, moneyExact, plural } from "@/features/crm-shell/format";
import { MoneyCard, MoneyChip, MoneyTile, projectLink } from "@/features/crm-shell/money-ui";
import { ownerBankSnapshotNote, ownerPeriodLabel, ownerPeriodRange, type OwnerPeriod, type ownerPeriodCosts } from "@/features/crm-shell/owner-home";
import type { CrmCalendar, CrmDistricts, CrmLeadSourceRow, CrmMissedRow, CrmOverview } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { PeriodBar } from "@/features/crm-shell/period-bar";

const HOME = "/crm";
const UNITS: { id: OwnerPeriod; title: string }[] = [
  { id: "day", title: "День" },
  { id: "week", title: "Неделя" },
  { id: "month", title: "Месяц" },
  { id: "quarter", title: "Квартал" },
  { id: "year", title: "Год" },
];

type OwnerHomePayload = {
  work: ReturnType<typeof currentWork>;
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
  cashflow: { afterKnown?: number | null; owed: number | null; payroll: number | null; materials: number | null; net: number | null } | null;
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

function WorkQueue({ work }: { work: OwnerHomePayload["work"] }) {
  const [group, select] = useState<"visits"|"waiting"|"review">("visits");
  const [expanded, expand] = useState(false);
  const rows = work[group];
  const date = (day:string) => day.slice(5).split("-").reverse().join(".");
  return (
    <MoneyCard className="is-wide" label="Текущие дела" title="Текущие дела">
      <div className="flex flex-wrap items-center gap-2">
        {([["visits","Выезды"],["waiting","Ждём"],["review","Сверить"]] as const).map(([key,label]) => (
          <button key={key} type="button" className="min-h-11 rounded-lg border px-3 text-sm font-semibold"
            aria-pressed={group===key} onClick={()=>{select(key);expand(false);}}
            style={group===key ? {background:"var(--rp-action)",color:"var(--rp-on-action)"} : undefined}>
            {label} · {work[key].length}
          </button>
        ))}
        <Link className="ml-auto py-2 text-sm underline" href="/crm/calendar">Календарь ↗</Link>
      </div>
      <p className="crm-m-note">{group==="visits" ? `${date(work.today)} – ${date(work.to)} · Лос-Анджелес. Розовым отмечены предварительные даты.` :
        group==="waiting" ? "Проекты без следующей даты монтажа" : "Расхождения в датах, этапах и платежах"}</p>
      <div aria-live="polite">
        {!rows.length ? <p className="py-2 text-sm">В этом списке пока пусто.</p> : null}
        {rows.slice(0,expanded ? rows.length : 5).map((row,i) => (
          <Link key={i} href={row.id ? projectLink(row.id,HOME) : `/crm/calendar?mode=day&day=${row.day}&selected=${row.day}`}
            className="grid min-h-11 items-center gap-1 border-t py-2 text-sm sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,2fr)] sm:gap-3">
            <span className="font-semibold tabular-nums" style={row.tentative ? { borderLeft:`5px solid ${TENTATIVE_COLOR}`,paddingLeft:6 } : undefined}>
              {row.day ? `${date(row.day)} · ${row.time || "без времени"}` : row.number}
            </span>
            <b className="wrap-anywhere">{row.client}</b>
            <span className="wrap-anywhere">{row.reason}</span>
          </Link>
        ))}
      </div>
      {rows.length>5 ? <button className="min-h-11 text-sm underline" type="button" aria-expanded={expanded} onClick={()=>expand(!expanded)}>{expanded ? "Свернуть" : `Показать ещё ${rows.length-5}`}</button> : null}
    </MoneyCard>
  );
}

export function OwnerHome() {
  const [period, setPeriod] = useState<OwnerPeriod>("week");
  const [shift, setShift] = useState(0);
  const [periodChanged, setPeriodChanged] = useState(false);
  const initial = useCrmData<OwnerHomePayload>("/api/v1/crm-ui/owner-home?period=week&shift=0");
  type PeriodResult = Pick<OwnerHomePayload, "period" | "shift" | "label" | "funnel" | "sources" | "leadsLoaded" | "periodCosts" | "profit"> & { periodPulse: CrmOverview["periodPulse"]; bank: CrmOverview["bank"] };
  const selected = useCrmData<PeriodResult>(`/api/v1/crm-ui/owner-home?part=period&period=${period}&shift=${shift}`, { enabled: periodChanged && !!initial.data });
  const update = selected.data?.period === period && selected.data.shift === shift ? selected.data : null;
  const data = initial.data && (!periodChanged || update)
    ? periodChanged && update ? { ...initial.data, ...update, overview: { ...initial.data.overview, periodPulse: update.periodPulse, bank: update.bank } } : initial.data
    : null;
  const error = initial.error || (periodChanged ? selected.error : "");
  const loading = initial.loading || (periodChanged && selected.loading);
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

        .is-owner-home .crm-home-ad-cell > span { display:block; white-space:normal; overflow-wrap:anywhere; }
        @media (max-width: 720px) {
          /* The visually hidden table header must be positioned inside the scroll port,
             otherwise its absolute static position expands the browser document. */
          .rp-crm .is-owner-home .crm-home-pulse { position:relative; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days { display:block; width:100%; min-width:0; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days thead { position:absolute; inset:0 auto auto 0; width:1px; height:1px; overflow:hidden; clip-path:inset(50%); }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days tbody { display:grid; gap:10px; width:100%; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days tr { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); min-width:0; gap:2px 8px; border:1px solid var(--lg-line, #d2e3da); border-radius:8px; padding:6px; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days th[scope="row"] { grid-column:1/-1; text-align:left; font-weight:700; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days td { display:block; min-width:0; text-align:left; white-space:normal; overflow-wrap:anywhere; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days td::before { content:attr(data-label); display:block; font-size:.75rem; font-weight:600; }
          .rp-crm .is-owner-home .crm-home-pulse .crm-m-table.is-days td.crm-home-ad-cell { grid-column:1/-1; }
        }
      `}</style>
      {initial.data?.work ? <WorkQueue work={initial.data.work} /> : null}
      <MoneyCard className="is-wide is-ok-card" label="Период" title="Период">
        <PeriodBar<OwnerPeriod> value={{ unit: period, offset: shift }} options={UNITS} label="Период" range={data?.label ?? ownerPeriodLabel(period, ownerPeriodRange(period, shift))} onChange={(next) => { setPeriodChanged(true); setPeriod(next.unit); setShift(next.offset); }} />
      </MoneyCard>
      <LoadError message={error} />
      {!data && (loading || !error) ? <LoadingBlock /> : null}
      {data && overview ? (
        <>
          {pulse?.salesLifecycle ? <OwnerSaleIndicators data={pulse.salesLifecycle} periodKey={`${period}:${shift}`} periodLabel={data.label} /> : null}
          <MoneyCard className="is-wide is-ok-card" label="Главные цифры" title="Деньги и прибыль">
            <section data-owner-period-metrics data-period={period} data-shift={shift} aria-label="Показатели за выбранный период">
              <p className="crm-m-note"><strong>За выбранный период · {data.label}</strong></p>
              <div className="crm-m-tiles is-owner">
                <MoneyTile title="Выручка завершённых объектов" value={pulse ? money(pulse.totals.revenue) : "нет данных"} note="за выбранный период" href="/crm/analytics" />
                <MoneyTile title="Получено от клиентов" value={pulse ? money(pulse.totals.received) : "нет данных"} note="фактические поступления за период" href="/crm/money" />
                <MoneyTile title="Зарплата начислена" value={pulse ? money(pulse.totals.payrollToPay) : "нет данных"} note="начисления за период, не выплаченный остаток" href="/crm/section/payroll" />
                <MoneyTile title="Объекты завершены" value={pulse ? String(pulse.totals.works) : "нет данных"} note={pulse ? `из них монтажей: ${pulse.totals.installs}` : undefined} href="/crm/calendar" />
              </div>
            </section>
            {data.periodCosts ? <>
            <p className="crm-m-note"><strong>Прямые затраты завершённых проектов</strong></p>
            <div className="crm-m-tiles" data-owner-direct-costs>
              <MoneyTile title="Плёнка" value={data.periodCosts.film == null ? "нет данных" : moneyExact(data.periodCosts.film)} />
              <MoneyTile title="Монтажники" value={data.periodCosts.installers == null ? "нет данных" : moneyExact(data.periodCosts.installers)} note="проектные начисления, не повторная выплата" />
              <MoneyTile title="Процент менеджера" value={data.periodCosts.manager == null ? "нет данных" : moneyExact(data.periodCosts.manager)} />
              <MoneyTile title="Прочие прямые расходы" value={data.periodCosts.otherDirect == null ? "нет данных" : moneyExact(data.periodCosts.otherDirect)} />
              <MoneyTile title="Всего прямых затрат" value={moneyExact(data.periodCosts.directCosts)} />
              <MoneyTile title="Валовая прибыль объектов" value={moneyExact(data.periodCosts.grossBeforeAdvertising)} note="до рекламы, постоянных расходов и налога" />
            </div>
            <p className="crm-m-note"><strong>Реклама и постоянные расходы за период</strong></p>
            <div className="crm-m-tiles">
              <MoneyTile title="Реклама · Google Ads" value={data.periodCosts.googleDelivery == null ? "нет данных" : moneyExact(data.periodCosts.googleDelivery)} note="По дате показа рекламы; остальные каналы не подтверждены" />
              <MoneyTile title="Реклама · банк" value={data.periodCosts.bankPosted == null ? "нет данных" : moneyExact(data.periodCosts.bankPosted)} note="По дате фактического списания; данные могут быть неполными" />
              <MoneyTile title="Реклама · журнал CRM" value={data.periodCosts.crmRecorded == null ? "нет данных" : moneyExact(data.periodCosts.crmRecorded)} note="Введённые расходы, могут совпадать с банком; не суммируем" />
              <MoneyTile title="Реклама · план" value={moneyExact(data.periodCosts.allocation)} note="Расчётный бюджет проектов, не фактические списания" />
              <MoneyTile title="Постоянные расходы" value={data.periodCosts.fixedCosts == null ? "нет данных" : moneyExact(data.periodCosts.fixedCosts)} note="По календарным дням из текущих настроек" />
            </div>
            <p className="crm-m-note"><strong>Предварительный результат за период</strong></p>
            {data.periodCosts.recordedProfit ? <div className="crm-m-tiles" data-owner-recorded-profit>
              <MoneyTile title="Учтённая реклама" value={moneyExact(data.periodCosts.recordedAdvertising!)} note={data.periodCosts.adSource === "bank" ? "Только проведённые банковские списания" : data.periodCosts.adSource === "crm" ? "Только записи журнала CRM" : "Только Google Ads по дате показа"} />
              <MoneyTile title="Прибыль до резерва" value={moneyExact(data.periodCosts.recordedProfit.beforeTax)} note="Валовая прибыль минус учтённая реклама и постоянные расходы" />
              <MoneyTile title="Налоговый резерв" value={moneyExact(data.periodCosts.recordedProfit.tax)} note={`${data.profit?.taxPercent ?? 25}% от положительного результата`} />
              <MoneyTile title="Чистый результат (предварительный)" value={moneyExact(data.periodCosts.recordedProfit.net)} tone={data.periodCosts.recordedProfit.net < 0 ? "bad" : undefined} />
            </div> : <p className="crm-m-note">Нет подтверждённых данных по рекламе или постоянным расходам: фактический результат пока не определён.</p>}
            <p className="crm-m-note">Google Ads · данные за {data.periodCosts.coverageDays} из {data.periodCosts.calendarDays} дн. {data.periodCosts.adSource !== "google" ? "Нет данных показов, используется оценка." : "Банковские списания показаны отдельно."} <Link href="/crm/advertising">Открыть рекламу и источники →</Link></p>
            </> : null}
            {data.profit ? (
              <div className="crm-home-breakeven" data-break-even>
                <span className="crm-m-bar" aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, data.profit.pct))}%` }} /></span>
                <p className="crm-m-note">Постоянные расходы покрыты: {money(data.profit.covered)} из {money(data.profit.target)}</p>
                <p className="crm-m-note"><strong>Справочно: оценка по плановому бюджету рекламы</strong></p>
                <div className="crm-m-tiles">
                  <MoneyTile title="Прибыль до налога (план)" value={money(data.profit.beforeTax)} note="Оценка: расходы проектов с бюджетом рекламы минус постоянные расходы" />
                  <MoneyTile title={`Резерв налога ${data.profit.taxPercent}%`} value={money(data.profit.tax)} note="ставка из настроек" href="/crm/section/settings" />
                  <MoneyTile title="Чистая прибыль (план)" value={money(data.profit.net)} note="после резерва налога" tone={data.profit.net < 0 ? "bad" : undefined} />
                </div>
              </div>
            ) : (
              <p className="crm-m-note">Постоянные расходы: нет данных. <Link href="/crm/section/settings">Открыть настройки</Link></p>
            )}
            {pulse ? (
              <div className="crm-m-scroll crm-home-pulse" data-owner-period-table>
                <table className="crm-m-table is-days">
                  <thead><tr><th>{period === "month" ? "Неделя" : period === "quarter" || period === "year" ? "Месяц" : "День"}</th><th>Выручка</th><th>Получено</th><th>Монтажи</th><th>Зарплата</th><th>Реклама (раздельно)</th><th>Постоянные</th><th>Прибыль до налога*</th></tr></thead>
                  <tbody>
                    {pulse.rows.map((row) => {
                      const cost = data.periodCosts?.rows.find((item) => item.key === row.key);
                      return <tr key={row.key}><th scope="row">{row.label}</th><td data-label="Выручка">{money(row.revenue)}</td><td data-label="Получено">{money(row.received)}</td><td data-label="Монтажи">{row.installs}</td><td data-label="Зарплата">{money(row.payroll)}</td><td data-label="Реклама (раздельно)" className="crm-home-ad-cell"><span>Google: {cost?.googleDelivery == null ? "—" : moneyExact(cost.googleDelivery)}</span><span>Банк: {cost?.bankPosted == null ? "—" : moneyExact(cost.bankPosted)}</span><span>CRM: {cost?.crmRecorded == null ? "—" : moneyExact(cost.crmRecorded)}</span><span>Бюджет: {cost ? moneyExact(cost.allocation) : "—"}</span></td><td data-label="Постоянные">{cost?.fixedCosts == null ? "—" : moneyExact(cost.fixedCosts)}</td><td data-label="Прибыль до налога*">{cost?.beforeTax == null ? "—" : moneyExact(cost.beforeTax)}</td></tr>;
                    })}
                  </tbody>
                </table>
                <p className="crm-m-note">*Оценка по завершённым работам, с бюджетом рекламы внутри затрат проектов. Показы рекламы, списания банка и записи CRM имеют разные даты и могут пересекаться; не складываем их. «—» — нет данных, не ноль. Полная фактическая прибыль требует сверки всех каналов и расходов. Выплаты отдельно не вычитаются повторно.</p>
              </div>
            ) : null}
          </MoneyCard>

          <MoneyCard className="is-wide is-ok-card" label="Маржинальность направлений" title="Валовая прибыль по направлениям">
            <DirectionProfit rows={pulse?.directionMargins} />
          </MoneyCard>
          <ServiceProfit jobs={pulse?.serviceJobs} />
          <MoneyCard className="is-wide is-ok-card" label="Текущее состояние" title="Текущее состояние · на сейчас">
            <p className="crm-m-note">Остатки и открытые обязательства не меняются при выборе прошлого периода. Исторический баланс показываем только по подтверждённым банковским данным.</p>
            <div className="crm-m-tiles is-owner" data-owner-current-metrics>
              <MoneyTile title="На счетах · доступно" value={bank?.availableCash == null ? "нет данных" : moneyExact(bank.availableCash)}
                tone={(bank?.availableCash ?? 0) < 0 ? "bad" : undefined}
                chip={bank ? <MoneyChip tone={bank.test || bank.needsLogin || bank.availableCash == null ? "warn" : "good"}>{bank.test ? "тестовый банк" : bank.needsLogin || bank.availableCash == null ? "неполные данные" : "из банка"}</MoneyChip> : undefined}
                note={bank ? `По проводкам ${moneyExact(bank.cash)} · ${ownerBankSnapshotNote(bank)}` : "Банк не подключён"} href="/crm/money" />
              <MoneyTile title="Клиенты должны · работы завершены" value={overview.balances ? moneyExact(overview.balances.finished.total) : "нет данных"}
                note={overview.balances ? `По записям CRM · ${overview.balances.finished.count} ${plural(overview.balances.finished.count, "проект", "проекта", "проектов")}${overview.balances.review.length ? " · есть расхождения" : ""}` : undefined} href="/crm/money" />
              <MoneyTile title="Зарплата к выплате · расчёт CRM" value={overview.payrollDue == null ? "нет данных" : moneyExact(overview.payrollDue)}
                note="С учётом прошлых недель. Сверьте выплаты с банком" href="/crm/section/payroll" />
              <MoneyTile title="Будущие доплаты" value={overview.balances ? moneyExact(overview.balances.future.total) : "нет данных"}
                note={overview.balances ? `Работы не завершены · ${overview.balances.future.count} ${plural(overview.balances.future.count, "проект", "проекта", "проектов")} · получено ${moneyExact(overview.balances.future.received)}` : undefined} href="/crm/money" />
            </div>
            {overview.balances?.review.length ? <details className="crm-m-note"><summary>Проверить поступления и договоры · {overview.balances.review.length}</summary>
              <ul className="crm-m-rows">{overview.balances.review.map(item => <li key={item.id}><Link className="crm-m-row" href={projectLink(item.id, HOME)}>{item.client} · {item.number} — {item.reason}</Link></li>)}</ul>
            </details> : null}
            {overview.payrollBreakdown && <details className="crm-m-note"><summary>Из чего сложилась зарплата · {overview.payrollBreakdown.start} — {overview.payrollBreakdown.end}</summary>
              <ul className="crm-m-rows">{overview.payrollBreakdown.people.map(person => <li className="crm-m-row" key={person.id}><span>{person.name}<small>С прошлых недель {moneyExact(person.carry)} · начислено {moneyExact(person.accrued)} · выплачено {moneyExact(person.paid)}</small></span><b>{moneyExact(person.due)}</b></li>)}</ul>
            </details>}
            <p className="crm-m-note"><Link href="/crm/projects">Вся воронка · {overview.activeCount} карточек на {moneyExact(overview.activeRevenue)}</Link> · включая заявки и неподписанные КП</p>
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
            <p className="crm-m-note">{data.sources.spend == null ? "Расход Google Ads не записан, CPL не считается." : `Google Ads ${money(data.sources.spend)} · Цена лида Google Ads ${data.sources.cpl == null ? "нет данных" : money(data.sources.cpl)}`}</p>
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
          <MoneyCard className="is-wide is-ok-card" title="Хватит ли денег до поступлений" label="Запас денег">
            <p className="crm-m-note">Предварительная оценка. Аренду и прочие счета проверьте отдельно. Ожидающие переводы могут уже уменьшать доступную сумму, пока зарплата ещё числится к выплате.</p>
            {data.cashflow ? (
              <div className="crm-m-tiles">
                <MoneyTile title="Долг за выполненные работы" value={data.cashflow.owed == null ? "нет данных" : money(data.cashflow.owed)} />
                <MoneyTile title="Зарплата по расчёту CRM" value={data.cashflow.payroll == null ? "нет данных" : money(data.cashflow.payroll)} />
                <MoneyTile title="Материалы" value={data.cashflow.materials == null ? "нет данных" : money(data.cashflow.materials)} />
                <MoneyTile title="После известных выплат" value={data.cashflow.afterKnown == null ? "нет данных" : moneyExact(data.cashflow.afterKnown)}
                  tone={(data.cashflow.afterKnown ?? 0) < 0 ? "bad" : undefined}
                  note="Доступно в банке минус расчёт зарплаты и отмеченные неоплаченные материалы. Без будущих поступлений." />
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
