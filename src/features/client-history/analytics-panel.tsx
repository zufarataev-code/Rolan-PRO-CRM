"use client";

import Link from "next/link";
import { useState } from "react";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { MoneyCard } from "@/features/crm-shell/money-ui";
import { LoadingBlock, LoadError } from "@/features/crm-shell/ui";
import type { CoveredAmount, HistoricalAnalytics, HistoricalAnalyticsRow } from "./analytics";

const dollars=(c:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(c/100);
const covered=(m:CoveredAmount)=>m.count ? dollars(m.cents)+" · "+m.count : "—";
const label=(m:string)=>new Intl.DateTimeFormat("ru-RU",{month:"long",year:"numeric",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"));

function Coverage({rows}:{rows:HistoricalAnalyticsRow[]}){
  return <div className="crm-m-scroll"><table className="crm-m-table">
    <thead><tr><th>Направление</th><th>Проекты</th><th>Завершены</th><th>Счета</th><th>Плёнка</th><th>Монтаж</th><th>Комиссия</th></tr></thead>
    <tbody>{rows.map(r=><tr key={r.key}><th scope="row">{r.key}</th><td>{r.reviewed}</td><td>{r.green}</td><td>{covered(r.invoice)}</td><td>{covered(r.film)}</td><td>{covered(r.crew)}</td><td>{covered(r.manager)}</td></tr>)}</tbody>
  </table></div>;
}

/** Owner-only server aggregates; no client names, contact data or raw records. */
export function HistoricalAnalyticsPanel(){
  const {data,loading,error,reload}=useCrmData<{history:HistoricalAnalytics|null}>("/api/v1/crm-ui/clients/history?view=analytics");
  const [month,setMonth]=useState("all");
  const history=data?.history;
  const selected=month==="all"?history?.total:history?.months.find(m=>m.key===month);
  const directions=month==="all"?history?.directions:history?.directionByMonth[month];
  return <MoneyCard title="История TintWiz · проекты и себестоимость" label="История TintWiz">
    {loading&&!data?<LoadingBlock/>:<LoadError message={error}/>}
    {data && !history && <p className="crm-m-note">Нет проверенного исторического среза. <Link href="/crm/clients/history">Открыть историю и сверку</Link></p>}
    {history&&selected&&<>
      <p className="crm-m-note">Покрытие: {history.scope.from} — {history.scope.to}. Проверено {history.asOf}. История и рабочая CRM могут содержать один заказ; суммы ниже не прибавляются к текущей выручке, складу и зарплатам.</p>
      <label>Период истории <select value={month} onChange={e=>setMonth(e.target.value)} aria-label="Период истории TintWiz">
        <option value="all">Весь сохранённый период</option>
        {history.months.map(m=><option key={m.key} value={m.key}>{label(m.key)}</option>)}
      </select></label>
      <table className="crm-m-table"><tbody>
        <tr><th scope="row">Проекты по дате создания</th><td>{selected.reviewed}</td></tr>
        <tr><th scope="row">С проверенными замерами</th><td>{selected.geometry} · точное совпадение с расчётом {selected.matchedGeometry}</td></tr>
        <tr><th scope="row">Зелёный статус TintWiz</th><td>{selected.green} · на сверке {selected.heldGreen}</td></tr>
        <tr><th scope="row">Направление требует уточнения</th><td>{selected.unknown}</td></tr>
        <tr><th scope="row">Суммы закрытых счетов</th><td>{covered(selected.invoice)}</td></tr>
        {selected.heldInvoice.count>0&&<tr><th scope="row">В том числе счета на сверке</th><td>{covered(selected.heldInvoice)}</td></tr>}
        <tr><th scope="row">Утверждённые КП без счёта</th><td>{covered(selected.quote)}</td></tr>
        <tr><th scope="row">Поступления этих проектов · по дате записи</th><td>{covered(selected.receipts)}</td></tr>
        <tr><th scope="row">Плёнка по раскрою · расчёт</th><td>{covered(selected.film)}</td></tr>
        <tr><th scope="row">Бригада · расчёт одного выезда</th><td>{covered(selected.crew)}</td></tr>
        <tr><th scope="row">Ринат · расчётная доля</th><td>{covered(selected.rinat)}</td></tr>
        <tr><th scope="row">Нурик · расчётная доля</th><td>{covered(selected.nurik)}</td></tr>
        <tr><th scope="row">Данил · комиссия по счетам</th><td>{covered(selected.manager)}</td></tr>
        <tr><th scope="row">Остаток после плёнки, монтажа и комиссии · до дополнительных затрат</th><td>{covered(selected.contribution)}</td></tr>
        <tr><th scope="row">Остаток по полностью оценённым заказам</th><td>{covered(selected.margin)}</td></tr>
      </tbody></table>
      <p className="crm-m-note">Остаток рассчитан только по тем же объектам, где известны все три составляющие, а не по разным выборкам. После суммы указано число объектов с рассчитанной величиной; у поступлений — число записей платежа. Пробел не равен нулю. Расчёт по ставкам от {history.ratesAsOf??"не указаны"}; оклад, дополнительные выезды, накладные расходы и подтверждённые выплаты сверяются отдельно. Поступления по более ранним проектам вне исходного среза здесь не включены. Это не чистая прибыль и не банковская выписка.</p>
      <h3 className="crm-m-sub">Расчёт по всем проектам · отдельно от проверенных расходов</h3>
      {selected.planning && <div className="crm-m-scroll"><table className="crm-m-table">
        <thead><tr><th>Группа</th><th>Проектов</th><th>С полным расчётом</th><th>Известная часть плёнки</th><th>Известная часть монтажа</th><th>Комиссия (модель)</th><th>Частично/сценарий/нет данных</th></tr></thead>
        <tbody>{([
          ["Завершены",selected.planning.closed],["Открытые / КП",selected.planning.open],
          ["На сверке, не учитывать",selected.planning.held],["Не верифицированы",selected.planning.unverified],
        ] as const).map(([name,r])=><tr key={name}><th scope="row">{name}</th><td>{r.count}</td><td>{r.complete}</td><td>{covered(r.film)}</td><td>{covered(r.crew)}</td><td>{covered(r.commission)}</td><td>{r.partial} / {r.scenarios} / {r.none}</td></tr>)}</tbody>
      </table></div>}
      <p className="crm-m-note">Все проекты в выбранном периоде рассмотрены. При известном виде плёнки и площади без раскроя показывается нижняя оценка по стеклу; при несовпадении смешанных позиций учитывается только известная часть. Неизвестная плёнка — четыре отдельных сценария на карточке, без выбора за владельца. Суммы здесь не являются расходами, выплатой зарплаты или прибылью; не складывать с таблицей выше.</p>
      <h3 className="crm-m-sub">По направлениям · каждый заказ один раз</h3>
      <Coverage rows={directions??[]}/>
      <Link className="crm-m-more" href="/crm/clients/history">Все исторические карточки, замеры и сверка выплат →</Link>
    </>}
    {error&&<button type="button" onClick={()=>void reload()}>Повторить</button>}
  </MoneyCard>;
}
