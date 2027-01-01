"use client";

import Link from "next/link";
import { DirectionProfit } from "@/features/crm-shell/direction-profit";
import { HistoricalAnalyticsPanel } from "@/features/client-history/analytics-panel";

import { money, plural, wholeRows } from "@/features/crm-shell/format";
import { Bars, MoneyCard, dayText, periodWord } from "@/features/crm-shell/money-ui";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { useCrmPeriod } from "@/features/crm-shell/period-filter";
import { useCrmRole } from "@/features/crm-shell/shell";
import type { CrmAnalytics } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import "../three-sections.css";

const NO_ROWS: never[] = [];
const area = (value: number) => `${new Intl.NumberFormat("ru-RU").format(Math.round(value))} кв. фт`;

function Profit({ data }: { data: CrmAnalytics }) {
  const { profit, period } = data;
  const shown = wholeRows(profit.lines.map((line) => line.amount), Math.round(profit.revenue) - Math.round(profit.left));
  const bankLate = profit.source === "bank" && data.bankSince && data.bankSince > period.start;
  return (
    <MoneyCard title="Прибыль · рабочая CRM" label="Прибыль">
      <table className="crm-m-table" data-profit-table>
        <thead><tr><th>За {periodWord(period.period)}</th><th>Сумма</th></tr></thead>
        <tbody>
          <tr><th scope="row">Сделано проектов: {data.projects}</th><td>{money(profit.revenue)}</td></tr>
          {profit.lines.map((line, index) => (
            <tr key={line.key} className="is-minus">
              <th scope="row">{line.label}{line.note ? <small> {line.note}</small> : null}</th>
              <td>{shown[index] ? `−${money(shown[index])}` : money(0)}</td>
            </tr>
          ))}
          <tr className="is-total"><th scope="row">Осталось компании</th><td>{money(profit.left)}{profit.leftPct == null ? "" : ` · ${profit.leftPct}%`}</td></tr>
        </tbody>
      </table>
      <p className="crm-m-note">
        Считаем сделанную работу: монтаж закончен или акт подписан. До налога. Реклама и офис {profit.source === "bank" ? "из банка" : "из расходов CRM"}.
        {bankLate ? ` Банк отдаёт операции только с ${dayText(data.bankSince!)}.` : ""}
      </p>
      {data.noRoad ? (
        <p className="crm-m-note">У {data.noRoad} {plural(data.noRoad, "проекта", "проектов", "проектов")} дорога ещё не посчитана, бензин по {data.noRoad === 1 ? "нему" : "ним"} сюда не вошёл.</p>
      ) : null}
      {profit.outside.unsorted > 0 ? <p className="crm-m-note">Не вошло: {money(profit.outside.unsorted)} из банка ещё без категории. Разбери их в «Деньги», вкладка «Счета и карты».</p> : null}
      {profit.outside.owner > 0 ? <p className="crm-m-note">Личные траты владельца {money(profit.outside.owner)} сюда не входят.</p> : null}
    </MoneyCard>
  );
}

function Managers({ rows }: { rows: CrmAnalytics["managers"] }) {
  const total = rows.reduce((sum, row) => sum + row.sum, 0);
  const shown = wholeRows(rows.map((row) => row.sum), total);
  return (
    <MoneyCard title="Менеджеры" label="Менеджеры">
      {rows.length ? (
        <table className="crm-m-table">
          <thead><tr><th>Менеджер</th><th>Продажи</th><th>Сумма</th></tr></thead>
          <tbody>
            {rows.map((row, index) => <tr key={row.id || row.name}><th scope="row">{row.name}</th><td>{row.count}</td><td>{money(shown[index])}</td></tr>)}
            <tr className="is-total"><th scope="row">Всего</th><td>{rows.reduce((sum, row) => sum + row.count, 0)}</td><td>{money(total)}</td></tr>
          </tbody>
        </table>
      ) : <p className="crm-m-note">Продаж за это время нет.</p>}
    </MoneyCard>
  );
}

function Sources({ rows }: { rows: CrmAnalytics["sources"] }) {
  const total = (rows ?? []).reduce((sum, row) => sum + row.sum, 0);
  const shown = wholeRows((rows ?? []).map((row) => row.sum), total);
  return (
    <MoneyCard title="Откуда клиенты" label="Откуда клиенты">
      {!rows ? <p className="crm-m-note">Заявки не загрузились.</p> : rows.length ? (
        <table className="crm-m-table">
          <thead><tr><th>Откуда</th><th>Заявки</th><th>Купили</th><th>Сумма</th></tr></thead>
          <tbody>
            {rows.map((row, index) => <tr key={row.code}><th scope="row">{row.label}</th><td>{row.leads}</td><td>{row.bought}</td><td>{money(shown[index])}</td></tr>)}
            <tr className="is-total">
              <th scope="row">Всего</th>
              <td>{rows.reduce((sum, row) => sum + row.leads, 0)}</td>
              <td>{rows.reduce((sum, row) => sum + row.bought, 0)}</td>
              <td>{money(total)}</td>
            </tr>
          </tbody>
        </table>
      ) : <p className="crm-m-note">Заявок за это время нет.</p>}
    </MoneyCard>
  );
}

function Selling({ data }: { data: CrmAnalytics }) {
  return (
    <MoneyCard title="Что продаём" label="Что продаём">
      {data.directions.length ? (
        <Bars rows={data.directions.map((row) => ({ key: row.key, label: row.title, value: row.sum, note: `${row.count} ${plural(row.count, "проект", "проекта", "проектов")}` }))} />
      ) : <p className="crm-m-note">Проектов за это время нет.</p>}
      {data.films.length ? (
        <>
          <h3 className="crm-m-sub">Какие плёнки продаём</h3>
          <Bars rows={data.films.map((row) => ({ key: row.label, label: row.label, value: row.area }))} format={area} />
        </>
      ) : null}
    </MoneyCard>
  );
}

function ByDay({ data }: { data: CrmAnalytics }) {
  const rows = data.rows.filter((row) => row.works || row.revenue || row.received || row.payroll);
  const revenue = wholeRows(rows.map((row) => row.revenue), data.totals.revenue);
  const received = wholeRows(rows.map((row) => row.received), data.totals.received);
  const payroll = wholeRows(rows.map((row) => row.payroll), data.totals.payroll);
  return (
    <MoneyCard title={["day", "week"].includes(data.period.period) ? "По дням" : "По частям периода"} label="По дням">
      {rows.length ? (
        <div className="crm-m-scroll">
          <table className="crm-m-table is-days">
            <thead><tr><th>Когда</th><th>Проектов</th><th>На сумму</th><th>Пришло</th><th>Зарплата</th></tr></thead>
            <tbody>
              {rows.map((row, index) => <tr key={row.key}><th scope="row">{row.label}</th><td>{row.works}</td><td>{money(revenue[index])}</td><td>{money(received[index])}</td><td>{money(payroll[index])}</td></tr>)}
              <tr className="is-total"><th scope="row">Всего</th><td>{data.totals.works}</td><td>{money(data.totals.revenue)}</td><td>{money(data.totals.received)}</td><td>{money(data.totals.payroll)}</td></tr>
            </tbody>
          </table>
        </div>
      ) : <p className="crm-m-note">За это время монтажей и оплат нет.</p>}
    </MoneyCard>
  );
}

/** Are the fixed costs of this month covered yet: always the current month, whatever period is chosen above. */
function BreakEven({ pulse }: { pulse: NonNullable<CrmAnalytics["fixedPulse"]> }) {
  return (
    <MoneyCard title="Постоянные расходы этого месяца" label="Постоянные расходы">
      <span className="crm-m-bar" data-break-even aria-hidden="true"><span style={{ width: `${Math.max(0, Math.min(100, pulse.pct))}%` }} /></span>
      <p className="crm-m-note">
        {pulse.reached
          ? `Закрыты. Сверху осталось ${money(pulse.above)}.`
          : `Закрыто ${money(pulse.covered)} из ${money(pulse.monthly)}.`}
      </p>
    </MoneyCard>
  );
}

/** «Аналитика»: what the company earned, who sold it, where the clients came from. Owner only. */
export default function CrmAnalyticsPage() {
  const owner = useCrmRole() === "owner";
  const { choice, setChoice } = useCrmPeriod("analytics", NO_ROWS, () => null, { unit: "week", offset: 0 });
  const { data, error, loading, reload } = useCrmData<CrmAnalytics>(`/api/v1/crm-ui/analytics?period=${choice.unit}&shift=${choice.offset}`, { enabled: owner });
  if (!owner) return <PageHeader title="Раздел недоступен" sub="Аналитику компании видит только владелец." />;
  return (
    <div className="crm-m-page">
      <PageHeader title="Аналитика" loading={loading} onReload={() => void reload()} />
      <MoneyCard>
        <div className="crm-m-top is-period">
          <PeriodBar value={choice} onChange={setChoice} />
          {data ? (
            <div className="crm-m-top-sum">
              <span>Осталось по рабочей CRM за {periodWord(data.period.period)}</span>
              <span className={data.profit.left < 0 ? "crm-m-sum is-bad" : "crm-m-sum"}>{money(data.profit.left)}</span>
            </div>
          ) : null}
        </div>
      </MoneyCard>
      <MoneyCard title="Реклама и продажи"><Link className="crm-m-more" href="/crm/advertising">Расходы Google/Meta, лиды, проекты и прибыль по источникам</Link></MoneyCard>
      <HistoricalAnalyticsPanel />
      <LoadError message={error} />
      {!data && loading ? <LoadingBlock /> : null}
      {data ? (
        <>
          <div className="crm-m-grid is-two">
            <div className="crm-m-stack">
              <Profit data={data} />
              <Managers rows={data.managers} />
              {data.fixedPulse ? <BreakEven pulse={data.fixedPulse} /> : null}
            </div>
            <div className="crm-m-stack">
              <Sources rows={data.sources} />
              <Selling data={data} />
            </div>
          </div>
          <MoneyCard title="Валовая прибыль по направлениям" label="Маржинальность направлений">
            <DirectionProfit rows={data.directionMargins} />
          </MoneyCard>
          <ByDay data={data} />
          <MoneyCard title="По месяцам и за всю историю">
            <Link className="crm-m-more" href="/crm/analytics/dynamics">Приход, расходы и работа по месяцам, вместе с архивом TintWiz</Link>
          </MoneyCard>
          <MoneyCard title="Проверить проекты">
            <Link className="crm-m-more" href="/crm/section/reportsFull">Маржа ниже нормы, скидки и расходы, которые не внесли</Link>
          </MoneyCard>
        </>
      ) : null}
    </div>
  );
}
