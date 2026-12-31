"use client";

import Link from "next/link";
import { useState } from "react";

import { DirectionProfit } from "./direction-profit";
import { CalendarMap } from "@/features/crm-shell/calendar-map";
import { money, moneyExact, plural } from "@/features/crm-shell/format";
import { MoneyCard, MoneyChip, MoneyTile, projectLink } from "@/features/crm-shell/money-ui";
import { ownerBankSnapshotNote, ownerPeriodLabel, ownerPeriodRange, type OwnerPeriod, type ownerPeriodCosts } from "@/features/crm-shell/owner-home";
import type { CrmCalendar, CrmDistricts, CrmLeadSourceRow, CrmMissedRow, CrmOverview } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { AdvertisingDeliveryImport } from "@/features/advertising-delivery/import-card";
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
      <MoneyCard className="is-wide is-ok-card" label="Период" title="Период">
        <PeriodBar<OwnerPeriod> value={{ unit: period, offset: shift }} options={UNITS} label="Период" range={data?.label ?? ownerPeriodLabel(period, ownerPeriodRange(period, shift))} onChange={(next) => { setPeriodChanged(true); setPeriod(next.unit); setShift(next.offset); }} />
      </MoneyCard>
      <LoadError message={error} />
      {!data && (loading || !error) ? <LoadingBlock /> : null}
      {data && overview ? (
        <>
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
              <MoneyTile title="Реклама · Google Ads (наблюдаемое)" value={data.periodCosts.googleDelivery == null ? "нет данных" : moneyExact(data.periodCosts.googleDelivery)} note="По дате показа, данные скрипта могут быть неполными" />
              <MoneyTile title="Реклама · банк" value={data.periodCosts.bankPosted == null ? "нет данных" : moneyExact(data.periodCosts.bankPosted)} note="По дате фактического списания; данные могут быть неполными" />
              <MoneyTile title="Реклама · журнал CRM" value={data.periodCosts.crmRecorded == null ? "нет данных" : moneyExact(data.periodCosts.crmRecorded)} note="Введённые расходы, могут совпадать с банком; не суммируем" />
              <MoneyTile title="Реклама · в расчёте прибыли" value={moneyExact(data.periodCosts.allocation)} note="Расчётный бюджет проектов, не фактические списания" />
              <MoneyTile title="Постоянные расходы" value={data.periodCosts.fixedCosts == null ? "нет данных" : moneyExact(data.periodCosts.fixedCosts)} note="По календарным дням из текущих настроек" />
            </div>
            <p className="crm-m-note"><strong>Расход по отчётам, сверенный владельцем</strong> · {data.periodCosts.coverage.coveredDays} из {data.periodCosts.coverage.expectedDays} дней</p>
            <div className="crm-m-tiles" data-verified-advertising>
              <MoneyTile title="Google Ads · подтверждено" value={data.periodCosts.coverage.amounts == null ? "нет данных" : moneyExact(data.periodCosts.coverage.amounts.google)} />
              <MoneyTile title="Meta · подтверждено" value={data.periodCosts.coverage.amounts == null ? "нет данных" : moneyExact(data.periodCosts.coverage.amounts.meta)} />
              <MoneyTile title={data.periodCosts.incompleteAdvertising ? "Подтверждённая часть" : "Фактический расход за период"} value={data.periodCosts.coverage.amounts == null ? "нет данных" : moneyExact(data.periodCosts.coverage.amounts.total)}
                chip={<MoneyChip tone={data.periodCosts.incompleteAdvertising ? "warn" : "good"}>{data.periodCosts.incompleteAdvertising ? "неполный период" : "полный период"}</MoneyChip>} />
            </div>
            <AdvertisingDeliveryImport onSaved={() => { if (periodChanged) void selected.reload(); else void initial.reload(); }} />
            <p className="crm-m-note"><strong>{data.periodCosts.incompleteAdvertising ? "Предварительный сценарий по одному источнику, не фактическая прибыль" : "Результат с подтверждённым расходом на рекламу"}</strong></p>
            {data.periodCosts.recordedProfit ? <div className="crm-m-tiles" data-owner-recorded-profit>
              <MoneyTile title="Учтённая реклама" value={moneyExact(data.periodCosts.recordedAdvertising!)} note={data.periodCosts.adSource === "verified_delivery" ? "Владелец сверил оба канала и все дни; Google без расхождений" : data.periodCosts.adSource === "bank" ? "Только проведённые банковские списания" : data.periodCosts.adSource === "crm" ? "Только записи журнала CRM" : "Только Google Ads по дате показа"} />
              <MoneyTile title="Прибыль до резерва" value={moneyExact(data.periodCosts.recordedProfit.beforeTax)} note="Валовая прибыль минус учтённая реклама и постоянные расходы" />
              <MoneyTile title="Налоговый резерв" value={moneyExact(data.periodCosts.recordedProfit.tax)} note={`${data.profit?.taxPercent ?? 25}% от положительного результата`} />
              <MoneyTile title={data.periodCosts.incompleteAdvertising ? "Чистый результат (предварительный)" : "Чистый результат по учтённым расходам"} value={moneyExact(data.periodCosts.recordedProfit.net)} tone={data.periodCosts.recordedProfit.net < 0 ? "bad" : undefined} />
            </div> : <p className="crm-m-note">Нет подтверждённых данных по рекламе или постоянным расходам: фактический результат пока не определён.</p>}
            <p className="crm-m-note">{data.periodCosts.incompleteAdvertising ? "Полнота рекламы пока не подтверждена: пробелы и расхождения не считаем нулями." : "Расход Google + Meta по датам показа подтверждён; остальные статьи зависят от полноты расходов в CRM, налог — резерв."} Банк и журнал CRM показываются отдельно. Бюджет рекламы повторно не вычитается.</p>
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
                      return <tr key={row.key}><th scope="row">{row.label}</th><td data-label="Выручка">{money(row.revenue)}</td><td data-label="Получено">{money(row.received)}</td><td data-label="Монтажи">{row.installs}</td><td data-label="Зарплата">{money(row.payroll)}</td><td data-label="Реклама (раздельно)" className="crm-home-ad-cell"><span>Google: {cost?.googleDelivery == null ? "—" : moneyExact(cost.googleDelivery)}</span><span>Банк: {cost?.bankPosted == null ? "—" : moneyExact(cost.bankPosted)}</span><span>CRM: {cost?.crmRecorded == null ? "—" : moneyExact(cost.crmRecorded)}</span><span>Бюджет: {cost ? moneyExact(cost.allocation) : "—"}</span><span>Подтверждено ({cost?.dayActual.coveredDays ?? 0}/{cost?.dayActual.expectedDays ?? 0} дней): {cost?.dayActual.amounts == null ? "—" : moneyExact(cost.dayActual.amounts.total)}</span></td><td data-label="Постоянные">{cost?.fixedCosts == null ? "—" : moneyExact(cost.fixedCosts)}</td><td data-label="Прибыль до налога*">{cost?.actualBeforeTax != null ? <>{moneyExact(cost.actualBeforeTax)} (факт рекламы)</> : cost?.beforeTax == null ? "—" : <>{moneyExact(cost.beforeTax)} (план)</>}</td></tr>;
                    })}
                  </tbody>
                </table>
                <p className="crm-m-note">*Оценка по завершённым работам. Если все дни строки подтверждены, фактический расход заменяет бюджет рекламы; иначе показываем план. Списания банка и записи CRM не складываем с расходом по дате показа. «—» — нет данных, не ноль. Выплаты отдельно не вычитаются повторно.</p>
              </div>
            ) : null}
          </MoneyCard>

          <MoneyCard className="is-wide is-ok-card" label="Маржинальность направлений" title="Валовая прибыль по направлениям">
            <DirectionProfit rows={pulse?.directionMargins} />
          </MoneyCard>
          <MoneyCard className="is-wide is-ok-card" label="Текущее состояние" title="Текущее состояние · на сейчас">
            <p className="crm-m-note">Остатки и открытые обязательства не меняются при выборе прошлого периода. Исторический баланс показываем только по подтверждённым банковским данным.</p>
            <div className="crm-m-tiles is-owner" data-owner-current-metrics>
              <MoneyTile title="На счетах · последний снимок" value={bank ? moneyExact(bank.cash) : "нет данных"} chip={bank ? <MoneyChip tone={bank.test || bank.needsLogin ? "warn" : "good"}>{bank.test ? "тестовый банк" : bank.needsLogin ? "неполное обновление" : "из банка"}</MoneyChip> : undefined} note={bank ? ownerBankSnapshotNote(bank) : "Банк не подключён"} href="/crm/money" />
              <MoneyTile title="Клиенты должны" value={money(overview.owedTotal ?? 0)} note={`${overview.owedCount ?? 0} ${plural(overview.owedCount ?? 0, "проект", "проекта", "проектов")}`} href="/crm/money" />
              <MoneyTile title="Зарплата к выплате" value={overview.payrollDue == null ? "нет данных" : money(overview.payrollDue)} note="текущий остаток, включая прошлые недели" href="/crm/section/payroll" />
              <MoneyTile title="В работе" value={money(overview.activeRevenue)} note={`${overview.activeCount} ${plural(overview.activeCount, "проект", "проекта", "проектов")}`} href="/crm/projects" />
            </div>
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
