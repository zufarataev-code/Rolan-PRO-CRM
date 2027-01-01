"use client";
import { useCrmRole } from "@/features/crm-shell/shell";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { useCrmPeriod } from "@/features/crm-shell/period-filter";
import { PeriodBar } from "@/features/crm-shell/period-bar";
import { PageHeader, LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { Bars,MoneyCard, MoneyChip } from "@/features/crm-shell/money-ui";
import { moneyExact } from "@/features/crm-shell/format";
import { AdvertisingDeliveryImport } from "@/features/advertising-delivery/import-card";
import type { CrmAnalytics } from "@/features/crm-shell/types";
import type { AdvertisingData,Funnel } from "@/features/advertising-delivery/report";
import "../three-sections.css";

const NO_ROWS:never[]=[];
const cash=(n:number|null|undefined)=>n==null?"нет данных":moneyExact(n);
const rate=(n:number,d:number)=>d?Math.round(n/d*1000)/10+"%":"—";
const channels=[["google","Google Ads"],["meta","Facebook / Instagram"],["other","Google форма / другие"],["unattributed","Звонки, сайт и прочие источники"]] as const;
function Pipeline({title,row,spend,bank,closed}:{title:string;row:Funnel;spend?:number|null;bank?:number|null;closed?:Funnel}){
  const metrics=[["Лиды",row.leads],["Замеры",row.measured],["КП отправлено",row.proposed],["Клиент согласился",row.approved],["Есть оплата",row.paid],["Монтаж завершён",row.completed]] as const;
  return <MoneyCard title={title}>
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-lg border p-3"><div className="text-xs">Расход по показам</div><b className="text-xl">{cash(spend)}</b></div>
      <div className="rounded-lg border p-3"><div className="text-xs">Списания банка</div><b className="text-xl">{cash(bank)}</b></div>
    </div>
    <ul className="crm-m-bars mt-3">{metrics.map(([name,count])=><li key={name}><span className="crm-m-line"><span>{name}</span><b>{count}</b></span><span className="crm-m-bar" aria-hidden="true"><span style={{width:row.leads?Math.min(100,count/row.leads*100)+"%":"0%"}}/></span></li>)}</ul>
    <p className="crm-m-note">Связаны с проектом: {row.linked} из {row.leads} лидов.</p>
    <div className="grid grid-cols-2 gap-2 mt-3 text-sm">
      <div><span>Расход / лид по метке</span><b className="block">{spend!=null&&closed?.leads?cash(spend/closed.leads):"—"}</b></div>
      <div><span>Оплата / лиды</span><b className="block">{rate(row.paid,row.leads)}</b></div>
      <div><span>Расход / лид с оплатой</span><b className="block">{spend!=null&&closed?.paid?cash(spend/closed.paid):"—"}</b></div>
      <div><span>Одобрено на сумму</span><b className="block">{cash(row.approvedValue)}</b></div>
      <div><span>Записано оплат</span><b className="block">{cash(row.received)}</b></div>
      <div><span>Выполнено на сумму</span><b className="block">{cash(row.completedValue)}</b></div>
      <div><span>Проверенная валовая прибыль</span><b className="block">{row.grossKnown?cash(row.gross):"—"}</b></div>
      <div><span>Расходы требуют сверки</span><b className="block">{row.grossMissing} проектов</b></div>
    </div>
  </MoneyCard>;
}
function DailySpend({data,period}:{data:AdvertisingData;period:string}){
  const group=period==="year";
  const rows=new Map<string,{date:string;days:number;verified:number;google:number;meta:number;observed:number;observedDays:number;bank:number;bankDays:number}>();
  for(const day of data.delivery.daily){
    const key=group?day.date.slice(0,7):day.date;
    const row=rows.get(key)??{date:key,days:0,verified:0,google:0,meta:0,observed:0,observedDays:0,bank:0,bankDays:0};
    row.days++;
    if(day.reviewed){row.verified++;row.google+=day.reviewed.google;row.meta+=day.reviewed.meta;}
    if(day.googleObserved!=null){row.observed+=day.googleObserved;row.observedDays++;}
    const bank=data.bank?.daily[day.date];if(bank){row.bank+=bank.google+bank.meta+bank.other;row.bankDays++;}
    rows.set(key,row);
  }
  return <MoneyCard title={group?"Расход по месяцам":"Расход по дням"}>
    <p className="crm-m-note">Сравнение источников, не сумма. Частичный расход подписан числом подтверждённых дней.</p>
    {group&&<Bars rows={[...rows.values()].filter(r=>r.bankDays>0).map(r=>({key:r.date,label:r.date,value:r.bank,note:"проведено Chase/BMO"}))} format={moneyExact}/>} 
    <div className="crm-m-scroll"><table className="crm-m-table"><thead><tr><th>Дата</th><th>Google проверено</th><th>Meta проверено</th><th>Google сохранено</th><th>Банк проведено</th><th>Сверка дней</th></tr></thead>
    <tbody>{[...rows.values()].map(r=><tr key={r.date}><th scope="row">{r.date}</th><td>{r.verified?cash(r.google):"—"}</td><td>{r.verified?cash(r.meta):"—"}</td><td>{r.observedDays?cash(r.observed):"—"}</td><td>{r.bankDays?cash(r.bank):"—"}</td><td>{r.verified}/{r.days}</td></tr>)}</tbody></table></div>
  </MoneyCard>;
}
function AdvertisingDashboard({data,onSaved,period}:{data:AdvertisingData;onSaved:()=>void;period:string}){
  const {bank,delivery,funnel,closedFunnel}=data;
  const bankTotal=bank?Object.values(bank.posted).reduce((n,x)=>n+x,0):null;
  const pending=bank?Object.values(bank.pending).reduce((n,x)=>n+x,0):null;
  const completeSpend=delivery.complete?delivery.reviewed:null;
  return <>
    <MoneyCard title="Фактический расход рекламы" chip={<MoneyChip tone={delivery.complete?"good":"warn"}>{delivery.complete?"Проверено":"Неполные данные"}</MoneyChip>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border p-3"><div className="text-xs">Google + Meta по закрытым дням</div><b className="text-2xl">{cash(completeSpend?.total)}</b><p className="crm-m-note">{delivery.verifiedDays} из {delivery.closedDays} закрытых дней сверено. До {delivery.closedEnd} (не включая). {delivery.reviewed&&!delivery.complete?"Подтверждённая часть: "+cash(delivery.reviewed.total):""}</p></div>
        <div className="rounded-xl border p-3"><div className="text-xs">Списано Chase и BMO</div><b className="text-2xl">{cash(bankTotal)}</b><p className="crm-m-note">По дате проведения; отдельно pending {cash(pending)}. Не складывать с расходом по показам. {bank?.posted.other?`Другие списания: ${cash(bank.posted.other)}.`:""}</p></div>
        <div className="rounded-xl border p-3"><div className="text-xs">Google Ads · сохранённые данные</div><b className="text-2xl">{cash(delivery.googleObserved?.amount)}</b><p className="crm-m-note">{delivery.googleObserved?.days??0} дней с записями; отсутствующие дни не нулевые.</p></div>
      </div>
      {bank?.excludedFees?<p className="crm-m-note">Исключено явных банковских сборов за овердрафт: {cash(bank.excludedFees)}. Это не расход кампаний.</p>:null}
      <AdvertisingDeliveryImport onSaved={onSaved}/>
    </MoneyCard>
    <DailySpend data={data} period={period}/>
    <MoneyCard title="Воронка новых лидов">
      <p className="crm-m-note">Лиды, пришедшие в выбранный период; результаты связанных проектов на сегодня, не только работы этого месяца. «Клиент согласился» включает одобрение без аванса; «Есть оплата» означает записанное поступление, не обязательно аванс именно в этом периоде. Списания не равны расходу по показам. Метки источника могут включать органику, особенно Meta: Расход/лид и расход/оплата считаются только по закрытым дням с полным подтверждением расхода; это расчётные отношения по меткам, не точная рекламная атрибуция.</p>
    </MoneyCard>
    {funnel?<><div className="crm-m-grid is-two">{channels.map(([key,label])=><Pipeline key={key} title={label} row={funnel.groups[key]} spend={key==="google"?completeSpend?.google:key==="meta"?completeSpend?.meta:null} bank={key==="google"||key==="meta"?bank?.posted[key]:null} closed={closedFunnel?.groups[key]}/>)}</div>
      <MoneyCard title="По направлениям" label="Воронка по направлениям">
        <p className="crm-m-note">Направление из связанного проекта; несколько услуг не дублируют заказ. Расход по услугам не распределяем без подтверждённой связи с рекламными кампаниями.</p>
        <div className="crm-m-scroll"><table className="crm-m-table"><thead><tr><th>Направление</th><th>Лиды</th><th>Есть оплата</th><th>Выполнено</th><th>Сумма работ</th><th>Валовая прибыль</th></tr></thead><tbody>{funnel.directions.map(row=><tr key={row.direction}><th scope="row">{row.direction}</th><td>{row.leads}</td><td>{row.paid}</td><td>{row.completed}</td><td>{cash(row.completedValue)}</td><td>{row.grossKnown?cash(row.gross):"—"}{row.grossMissing?<small> · {row.grossMissing} на проверке</small>:null}</td></tr>)}</tbody></table></div>
      </MoneyCard>
    </>:<MoneyCard title="Лиды"><p className="crm-m-note">Не удалось получить данные лидов. Не считаем нулём.</p></MoneyCard>}
  </>;
}
export default function CrmAdvertisingPage(){
  const owner=useCrmRole()==="owner";
  const {choice,setChoice}=useCrmPeriod("advertising",NO_ROWS,()=>null,{unit:"month",offset:0});
  const value=choice.unit==="all"?{unit:"month" as const,offset:0}:choice;
  const {data,error,loading,reload}=useCrmData<CrmAnalytics>(`/api/v1/crm-ui/analytics?period=${value.unit}&shift=${value.offset}&advertising=1`,{enabled:owner});
  if(!owner)return <PageHeader title="Раздел недоступен" sub="Рекламные расходы доступны только владельцу." />;
  return <div className="crm-m-page"><PageHeader title="Реклама" loading={loading} onReload={()=>void reload()}/>
    <MoneyCard><div className="crm-m-top is-period"><PeriodBar value={value} onChange={setChoice} units={["day","week","month","year"]}/></div></MoneyCard>
    <LoadError message={error}/>{loading?<LoadingBlock/>:data?.advertising?<AdvertisingDashboard data={data.advertising} period={value.unit} onSaved={()=>void reload()}/>:!error?<MoneyCard><p>Данные рекламы недоступны.</p></MoneyCard>:null}
  </div>;
}
