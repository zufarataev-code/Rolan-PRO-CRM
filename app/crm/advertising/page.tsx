"use client";

import { useState } from "react";
import Link from "next/link";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { useCrmRole } from "@/features/crm-shell/shell";
import { LoadError, LoadingBlock, PageHeader } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { MoneyCard, MoneyTile, Segments } from "@/features/crm-shell/money-ui";
import { moneyExact } from "@/features/crm-shell/format";
import { Comparison } from "@/features/crm-shell/dashboard-charts";
import type { OwnerPeriod } from "@/features/crm-shell/owner-home";
import type { AdvertisingData } from "@/features/crm-shell/advertising";
import "../three-sections.css";

const options = [
  {id:"day",title:"День"}, {id:"week",title:"Неделя"}, {id:"month",title:"Месяц"},
  {id:"quarter",title:"Квартал"}, {id:"year",title:"Год"},
] as const;
const usd = (value:number|null) => value == null ? "—" : moneyExact(value);

export default function AdvertisingPage() {
  const owner = useCrmRole() === "owner";
  const [choice,setChoice] = useState<{unit:OwnerPeriod;offset:number}>({unit:"month",offset:0});
  const [mode,setMode] = useState<"days"|"campaigns">("campaigns");
  const [source,setSource] = useState("");
  const {data,loading,error,reload} = useCrmData<AdvertisingData>(
    `/api/v1/crm-ui/owner-home?part=advertising&period=${choice.unit}&shift=${choice.offset}`, {enabled:owner});
  if (!owner) return <PageHeader title="Раздел недоступен" sub="Рекламные расходы видит только владелец."/>;
  const google = data?.channels.find(row=>row.key==="google_ads");
  const selection = data?.channels.find(row=>row.key===source);
  const cohort = selection ? [selection] : data?.channels ?? [];
  const funnel = (["leads","projects","orders","paid"] as const).map((key,i) => ({
    label:["Заявки","Создан проект","Получен заказ","Есть поступление"][i],
    value:cohort.reduce((sum,c)=>sum+c[key],0),
  }));
  return <div className="crm-m-page">
    <PageHeader title="Реклама и лиды" loading={loading} onReload={()=>void reload()}/>
    <MoneyCard><PeriodBar<OwnerPeriod> value={choice} options={options} range={data?.label} onChange={setChoice} label="Дата заявки и показа" /></MoneyCard>
    <LoadError message={error}/>
    {loading && <LoadingBlock/>}
    {data && !loading && !error && <>
      <MoneyCard title="Google Ads" label="Эффективность рекламы">
        <div className="crm-m-tiles">
          <MoneyTile title="Расход по показам" value={usd(data.cost)} note={`Дней с данными ${data.days.length} из ${data.calendarDays}`}/>
          <MoneyTile title="Лиды Google Ads" value={data.count == null ? "—" : String(google?.leads ?? 0)} note={`По всем источникам ${data.count ?? "—"}`}/>
          <MoneyTile title="Стоимость лида" value={usd(data.cpl)} note="Только заявки из Google Ads"/>
          <MoneyTile title="Стоимость заказа" value={usd(data.costPerOrder)} note={`Заказов из Google Ads · ${data.count == null ? "—" : google?.orders ?? 0}`}/>
        </div>
        <p className="crm-m-note">{data.imported ? "Последняя загрузка " + new Date(data.imported).toLocaleString("ru-RU",{timeZone:"America/Los_Angeles"}) + " · Лос-Анджелес. " : "Расходы не загружены. "}
          {data.days.length < data.calendarDays && "Данные за период неполные. Стоимость привлечения предварительная."}</p>
      </MoneyCard>
      <div className="crm-m-grid is-two">
        <MoneyCard title="От заявки до оплаты">
          {data.count == null ? <p>Не удалось загрузить лиды.</p> : <>
            <div className="rp-row"><select aria-label="Канал" value={selection?.key ?? ""} onChange={e=>setSource(e.target.value)}>
              <option value="">Все источники</option>
              {data.channels.map(c=><option key={c.key} value={c.key}>{c.label}</option>)}
            </select>
            <b>{funnel[0].value ? (100*funnel[2].value/funnel[0].value).toFixed(1)+"% в заказ" : "Нет заявок"}</b></div>
            <Comparison rows={funnel} format={String}/>
            <p className="crm-m-note">Заявки за выбранный период и их текущий результат. Поступление включает аванс. Учитываются связанные проекты вне архива.</p>
            <Link className="crm-m-more" href="/crm/leads">Перейти к лидам →</Link>
          </>}
        </MoneyCard>
        <MoneyCard title="Расход Google Ads">
          <Segments<"days"|"campaigns"> label="Группировка расхода" items={[{id:"campaigns",title:"Кампании"},{id:"days",title:"По дням"}]} value={mode} onChange={setMode}/>
          {data[mode].length ? <Comparison rows={data[mode].map(row=>({label:row.label,value:row.amount,
            note:`Показы ${row.impressions} · Клики ${row.clicks} · Цена клика ${usd(row.clicks ? row.amount/row.clicks : null)}`}))}/> : <p>Нет данных за период.</p>}
        </MoneyCard>
      </div>
      <MoneyCard title="Источники заявок">
        {data.channels.length ? <Comparison format={String} rows={data.channels.map(c=>({label:c.label,value:c.leads,note:`Проекты ${c.projects} · Заказы ${c.orders} · С поступлением ${c.paid} · В заказ ${(100*c.orders/c.leads).toFixed(1)}%`}))}/> : <p>{data.count == null ? "Данные недоступны" : "Нет заявок за период"}</p>}
      </MoneyCard>
    </>}
  </div>;
}
