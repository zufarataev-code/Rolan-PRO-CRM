"use client";
import Link from "next/link";
import { useState } from "react";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { comparison, sumTimeline, type Timeline, type TimelineRow } from "@/features/owner-analytics/model";
import "./timeline.css";

const money=(v:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(v);
const monthLabel=(m:string)=>new Intl.DateTimeFormat("ru-RU",{month:"short",year:"2-digit",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"));
const today=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return parts.year+"-"+parts.month+"-"+parts.day;};
type Series={key: keyof TimelineRow;title:string;color:string};
const crmMoney:Series[]=[{key:"journalIn",title:"Поступления CRM",color:"#0891b2"},{key:"journalOut",title:"Расходы CRM",color:"#db2777"},{key:"projectValue",title:"Стоимость монтажа (КП)",color:"#7c3aed"}];
const bankMoney:Series[]=[{key:"bankIn",title:"Зачисления",color:"#059669"},{key:"bankOut",title:"Списания",color:"#ea580c"}];
const historyMoney:Series[]=[{key:"historyValue",title:"Сумма счетов закрытых объектов",color:"#2563eb"},{key:"historyPaid",title:"Записанная оплата по этим объектам",color:"#a855f7"}];
const work:Series[]=[{key:"created",title:"Создано",color:"#2563eb"},{key:"measured",title:"Замеры",color:"#06b6d4"},{key:"proposed",title:"КП",color:"#f59e0b"},{key:"accepted",title:"Согласовано",color:"#8b5cf6"},{key:"installed",title:"Монтаж",color:"#059669"}];
function Chart({title,subtitle,rows,series,amount=true}:{title:string;subtitle:string;rows:TimelineRow[];series:Series[];amount?:boolean}){
  const max=Math.max(1,...rows.flatMap(r=>series.map(s=>Number(r[s.key]))));
  const fmt=amount?money:(n:number)=>String(n);
  return <section className="rp-dyn-card"><h2>{title}</h2><p>{subtitle}</p>
    <div className="rp-dyn-legend">{series.map(s=><span key={s.key}><i style={{background:s.color}}/>{s.title}</span>)}</div>
    <div className="rp-dyn-scroll"><div className="rp-dyn-chart" style={{gridTemplateColumns:`repeat(${Math.max(1,rows.length)},minmax(70px,1fr))`}} aria-label={title}>
      {rows.map(r=><div className="rp-dyn-col" key={r.month}><div className="rp-dyn-bars">{series.map(s=><div key={s.key} className="rp-dyn-bar" style={{height:`${Number(r[s.key])/max*100}%`,background:s.color,opacity:Number(r[s.key])?1:0.15}} title={`${monthLabel(r.month)} · ${s.title}: ${fmt(Number(r[s.key]))}`} aria-label={`${s.title}: ${fmt(Number(r[s.key]))}`}/>)}</div><div>{monthLabel(r.month)}</div></div>)}
    </div></div>
    <details><summary>Числа по месяцам</summary><div className="rp-dyn-scroll"><table><thead><tr><th>Месяц</th>{series.map(s=><th key={s.key}>{s.title}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.month}><th>{monthLabel(r.month)}</th>{series.map(s=><td key={s.key}>{fmt(Number(r[s.key]))}</td>)}</tr>)}</tbody></table></div></details>
  </section>;
}
function Report({data}:{data:Timeline}){
  const totals=sumTimeline(data.rows);const [copy,setCopy]=useState("");const last=data.rows.at(-1),prev=data.rows.at(-2);
  const delta=last&&prev?comparison(last.journalIn,prev.journalIn):null;
  const briefing=`Период ${data.from} — ${data.to}. В журнале CRM: бизнес-поступления ${money(totals.journalIn)}, расходы ${money(totals.journalOut)}. Монтажи CRM: ${totals.installed}. Стоимость смонтированных объектов ${money(totals.projectValue)} не равна оплате. Исторические счета TintWiz ${money(totals.historyValue)} и записанная там оплата ${money(totals.historyPaid)} относятся к датам монтажа, не к банковским поступлениям. Не складывать источники. Банковские данные ${data.bank.available?`зачисления ${money(totals.bankIn)}, списания ${money(totals.bankOut)}, ${totals.bankCount} проведённых операций; исключено счетов ${data.bank.excludedAccounts}`:"не подтверждены"}. Не вычислять чистую прибыль до проверки себестоимости, зарплат и переводов. ${delta===null?"Недостаточно базы для сравнения двух последних месяцев.":`Поступления CRM, последний месяц против предыдущего: ${delta.toFixed(1)}% (неполные месяцы возможны).`} Проанализируй эти факты, обозначь ограничения и вопросы для сверки.`;
  return <><div className="rp-dyn-kpis">
    {[[ "Поступления CRM",money(totals.journalIn)],["Расходы CRM",money(totals.journalOut)],["Монтажи CRM",String(totals.installed)],["Чистая прибыль","Не сверена"]].map(([k,v])=><div className="rp-dyn-card" key={k}><small>{k}</small><strong>{v}</strong></div>)}
  </div><p className="rp-dyn-note">CRM, банковская выписка и архив TintWiz — отдельные источники. Не складывайте их. Точная валовая и чистая прибыль появится только после сверки фактических затрат, зарплат, налогов и переводов. Нулевые месяцы в CRM означают отсутствие записей, не доказательство отсутствия операций.</p>
  {!data.rows.length?<p>За выбранный период ещё нет данных.</p>:<>
  <Chart title="Финансы · рабочая CRM" subtitle="Поступления и расходы по журналу бизнеса; стоимость выполненных работ по карточкам проектов. Не банковская выписка." rows={data.rows} series={crmMoney}/>
  <Chart title="Динамика продаж и работ" subtitle="Каждый этап учитывается в месяце своей даты. Это события по проектам, а не конверсия одной группы лидов." rows={data.rows} series={work} amount={false}/>
  {data.historyAsOf&&<><Chart title="История TintWiz" subtitle={`Срез ${data.historyAsOf}. ${data.historyScope?`Покрытие: ${data.historyScope.from} — ${data.historyScope.to}. `:""}Суммы по закрытым монтажам, не банковские даты. Не прибавлять к CRM. Без суммы счетов: ${totals.historyMissing}.`} rows={data.rows} series={historyMoney}/><Link href="/crm/clients/history">Открыть исходный отчёт и сверку →</Link></>}
  {data.bank.available?<><Chart title="Проведённые операции банка" subtitle={`Все зачисления и списания по уникальным подключённым счетам, включая переводы и оплаты карт; не доход и расход бизнеса. Исключено неоднозначных счетов: ${data.bank.excludedAccounts}. Последняя синхронизация одного из банков: ${data.bank.latestSync??"неизвестна"}. Нулевые месяцы могут быть неполными.`} rows={data.rows} series={bankMoney}/><Link href="/crm/bank">Проверить банковские подключения →</Link></>:<p className="rp-dyn-note">Банковская динамика недоступна. Проверьте подключения. Исключено неоднозначных счетов: {data.bank.excludedAccounts}.</p>}
  <section className="rp-dyn-card"><h2>Сравнение и помощник</h2><p>{last&&prev?`${monthLabel(last.month)}: ${money(last.journalIn)} поступлений в CRM; ${monthLabel(prev.month)}: ${money(prev.journalIn)}. ${delta===null?"Процент не рассчитывается без положительной базы.":`Изменение ${delta>=0?"+":""}${delta.toFixed(1)}%. Сравниваются видимые периоды, включая неполные месяцы.`}`:"Недостаточно месяцев для сравнения."}</p><p>Готовый проверяемый контекст для действующего ИИ CRM. В запросе нет имён клиентов. Скопируйте и вставьте в чат агента; данные не отправляются автоматически.</p><button onClick={async()=>{try{await navigator.clipboard.writeText(briefing);setCopy("Контекст скопирован.");}catch{setCopy("Скопируйте текст ниже.");}}}>Копировать запрос</button> <Link href="/crm/agent">Открыть ИИ CRM →</Link><div role="status">{copy}</div><details><summary>Текст для агента</summary><p>{briefing}</p></details></section></>}
  <Link href="/crm/leads">Подробная воронка лидов и источники рекламы →</Link></>;
}
export default function Dynamics(){
  const day=today();const year=Number(day.slice(0,4));
  const [from,setFrom]=useState(`${year}-01-01`),[to,setTo]=useState(day),[range,setRange]=useState({from:`${year}-01-01`,to:day});
  const {data,error,loading,reload}=useCrmData<Timeline>(`/api/v1/crm-ui/owner-dynamics?from=${range.from}&to=${range.to}`);
  const set=(f:string,t:string)=>{setFrom(f);setTo(t);setRange({from:f,to:t});};
  return <div className="rp-dyn"><header><div><small>ROLAN PRO · ВЛАДЕЛЕЦ</small><h1>Аналитика · Динамика</h1><p>История и реальные движения денег, любой период</p></div><button onClick={()=>void reload()}>Обновить</button></header>
    <div className="rp-dyn-card rp-dyn-period"><button onClick={()=>set(`${year}-01-01`,day)}>Текущий год</button><button onClick={()=>set(`${year-1}-01-01`,`${year-1}-12-31`)}>Прошлый год</button><button onClick={()=>set("2000-01-01",day)}>Вся история</button><form onSubmit={e=>{e.preventDefault();if(from&&to&&from<=to)setRange({from,to});}}><label>С <input type="date" required value={from} min="2000-01-01" max={to} onChange={e=>setFrom(e.target.value)}/></label><label>По <input type="date" required value={to} min={from} max={day} onChange={e=>setTo(e.target.value)}/></label><button type="submit">Применить</button></form></div>
    {loading?<LoadingBlock/>:data?<Report data={data}/>:<LoadError message={error}/>}
  </div>;
}
