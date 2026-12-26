"use client";
import Link from "next/link";
import { useState } from "react";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { analyticsPrompt, analyticsSystemPrompt, historyCovered, reportComparison, sumTimeline, type Timeline, type TimelineRow } from "@/features/owner-analytics/model";
import "./timeline.css";

const money=(v:number)=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(v);
const monthLabel=(m:string)=>new Intl.DateTimeFormat("ru-RU",{month:"short",year:"2-digit",timeZone:"UTC"}).format(new Date(m+"-01T12:00:00Z"));
const today=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat("en-CA",{timeZone:"America/Los_Angeles",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(new Date()).map(x=>[x.type,x.value]));return parts.year+"-"+parts.month+"-"+parts.day;};
type Series={key: keyof TimelineRow;title:string;color:string};
const crmMoney:Series[]=[{key:"journalIn",title:"Поступления CRM",color:"#0891b2"},{key:"journalOut",title:"Расходы CRM",color:"#db2777"},{key:"projectValue",title:"Стоимость работ по расчёту CRM",color:"#7c3aed"}];
const bankMoney:Series[]=[{key:"bankIn",title:"Зачисления",color:"#059669"},{key:"bankOut",title:"Списания",color:"#ea580c"}];
const historyMoney:Series[]=[{key:"historyValue",title:"Сумма счетов закрытых объектов",color:"#2563eb"},{key:"historyPaid",title:"Записанная оплата по этим объектам",color:"#a855f7"}];
const work:Series[]=[{key:"created",title:"Создано",color:"#2563eb"},{key:"measured",title:"Замеры",color:"#06b6d4"},{key:"proposed",title:"КП",color:"#f59e0b"},{key:"accepted",title:"Согласовано",color:"#8b5cf6"},{key:"installed",title:"Монтаж",color:"#059669"}];
function Chart({title,subtitle,rows,series,amount=true,known=()=>true}:{title:string;subtitle:string;rows:TimelineRow[];series:Series[];amount?:boolean;known?:(r:TimelineRow)=>boolean}){
  const max=Math.max(1,...rows.flatMap(r=>series.map(s=>Number(r[s.key]))));
  const fmt=amount?money:(n:number)=>String(n);
  return <section className="rp-dyn-card"><h2>{title}</h2><p>{subtitle}</p>
    <div className="rp-dyn-legend">{series.map(s=><span key={s.key}><i style={{background:s.color}}/>{s.title}</span>)}</div>
    <div className="rp-dyn-scroll"><div className="rp-dyn-chart" style={{gridTemplateColumns:`repeat(${Math.max(1,rows.length)},minmax(70px,1fr))`}} aria-label={title}>
      {rows.map(r=><div className="rp-dyn-col" key={r.month}><div className="rp-dyn-bars">{!known(r)?<small>н/д</small>:series.map(s=><div key={s.key} className="rp-dyn-bar" style={{height:`${Number(r[s.key])/max*100}%`,background:s.color,opacity:Number(r[s.key])?1:0.15}} title={`${monthLabel(r.month)} · ${s.title}: ${fmt(Number(r[s.key]))}`} aria-label={`${s.title}: ${fmt(Number(r[s.key]))}`}/>)}</div><div>{monthLabel(r.month)}</div></div>)}
    </div></div>
    <details><summary>Числа по месяцам</summary><div className="rp-dyn-scroll"><table><thead><tr><th>Месяц</th>{series.map(s=><th key={s.key}>{s.title}</th>)}</tr></thead><tbody>{rows.map(r=><tr key={r.month}><th>{monthLabel(r.month)}</th>{series.map(s=><td key={s.key}>{known(r)?fmt(Number(r[s.key])):"н/д"}</td>)}</tr>)}</tbody></table></div></details>
  </section>;
}
function Report({data}:{data:Timeline}){
  const totals=sumTimeline(data.rows);const [copy,setCopy]=useState("");const [analysis,setAnalysis]=useState("");const [aiBusy,setAiBusy]=useState(false);const last=data.rows.at(-1),prev=data.rows.at(-2);
  const {delta,reasons}=reportComparison(data,today());
  const briefing=analyticsPrompt(data,today());
  async function explain() {
    setAiBusy(true);setAnalysis("");
    try{
      const res=await fetch("/api/v1/ai/claude",{method:"POST",headers:{"Content-Type":"application/json"},credentials:"same-origin",cache:"no-store",body:JSON.stringify({system:analyticsSystemPrompt,messages:[{role:"user",content:briefing}],max_tokens:1000})});
      const payload=await res.json();
      setAnalysis(res.ok&&typeof payload.data?.text==="string"&&payload.data.text.trim()?payload.data.text:"ИИ CRM недоступен. Скопируйте запрос или используйте справку из таблиц.");
    }catch{setAnalysis("Не удалось получить ответ. Можно скопировать запрос.");}finally{setAiBusy(false);}
  }
  return <><div className="rp-dyn-kpis">
    {[[ "Поступления CRM",money(totals.journalIn)],["Расходы CRM",money(totals.journalOut)],["Монтажи CRM",String(totals.installed)],["Чистая прибыль","Не сверена"]].map(([k,v])=><div className="rp-dyn-card" key={k}><small>{k}</small><strong>{v}</strong></div>)}
  </div><p className="rp-dyn-note">CRM, банковская выписка и архив TintWiz — отдельные источники. Не складывайте их. Точная валовая и чистая прибыль появится только после сверки фактических затрат, зарплат, налогов и переводов. Нулевые месяцы в CRM означают отсутствие записей, не доказательство отсутствия операций.</p>
  {!data.rows.length?<p>За выбранный период ещё нет данных.</p>:<>
  <Chart title="Финансы · рабочая CRM" subtitle="Поступления и расходы по журналу бизнеса; расчётная стоимость выполненных работ из карточек CRM (не подтверждённый счёт). Не банковская выписка." rows={data.rows} series={crmMoney}/>
  <Chart title="Динамика продаж и работ" subtitle="Каждый этап учитывается в месяце своей даты. Это события по проектам, а не конверсия одной группы лидов." rows={data.rows} series={work} amount={false}/>
  {data.historyAsOf&&<><Chart title="История TintWiz" subtitle={`Срез ${data.historyAsOf}. ${data.historyScope?`Покрытие: ${data.historyScope.from} — ${data.historyScope.to}. `:""}Суммы по закрытым монтажам, не банковские даты. Не прибавлять к CRM. Без суммы счетов: ${totals.historyMissing}. ${historyCovered(data,data.from,data.to)?"":"Частичное покрытие: месяцы вне среза или пробелы архива не означают нулевой доход."}`} rows={data.rows} series={historyMoney} known={r=>r.historyDone>0}/><Link href="/crm/clients/history">Открыть исходный отчёт и сверку →</Link></>}
  <section className="rp-dyn-card"><h2>Покрытие источников банка</h2><p className="rp-dyn-note">{data.bank.excludedAccounts>0?"Частичное покрытие: неоднозначные подключения исключены и не сверены. Итог включает только допущенные счета.":"Подключённые счета не доказывают полноту банковской истории."} Даты операций ниже относятся только к выбранному периоду; последняя синхронизация — отдельный факт. Даже при наличии даты синхронизации возможны пробелы.</p>
    {data.bank.sources.length?<div className="rp-dyn-scroll"><table><thead><tr><th>Источник</th><th>Покрытие</th><th>Последняя синхронизация</th><th>Последняя проведённая операция в периоде</th></tr></thead><tbody>{data.bank.sources.map((s,i)=><tr key={s.institution+i}><th>{s.institution}</th><td>{s.excludedAccounts?s.institution+" исключён/не сверён: "+s.excludedAccounts+" сч. · включено "+s.includedAccounts:s.includedAccounts+" сч.; полнота не сверена"}</td><td>{s.lastSync??"Неизвестно"}</td><td>{s.lastPosted??"Не найдена"}{s.excludedAccounts?" (в том числе исключённые счета)":""}</td></tr>)}</tbody></table></div>:<p>Нет подтверждённого покрытия.</p>}
  </section>
  {data.bank.available?<><Chart title="Проведённые операции банка · доступная часть" subtitle={"Зачисления и списания только по допущенным счетам, включая переводы и оплаты карт; не доход и расход бизнеса. Исключено неоднозначных счетов: "+data.bank.excludedAccounts+". Нулевые месяцы могут быть неполными."} rows={data.rows} series={bankMoney} known={r=>r.bankCount>0}/><Link href="/crm/bank">Проверить банковские подключения →</Link></>:<p className="rp-dyn-note">Банковская динамика недоступна. Проверьте подключения. Исключено неоднозначных счетов: {data.bank.excludedAccounts}.</p>}
  <section className="rp-dyn-card"><h2>Сравнение и помощник</h2><p>{last&&prev?`${monthLabel(last.month)}: ${money(last.journalIn)} поступлений в CRM; ${monthLabel(prev.month)}: ${money(prev.journalIn)}. ${delta===null?"Процент не рассчитан: "+reasons.join("; ")+".":`Изменение ${delta>=0?"+":""}${delta.toFixed(1)}%. Сравниваются только полные месяцы с доступным покрытием.`}`:"Недостаточно месяцев для сравнения."}</p><p>По кнопке подключённому ИИ CRM передаются только разрешённые агрегаты и ограничения покрытия, без карточек, имён, контактов или банковских реквизитов. Если сравнение запрещено, помесячные суммы не передаются. Автоматической отправки нет.</p><button disabled={aiBusy} onClick={()=>void explain()}>{aiBusy?"Анализирую…":"Объяснить динамику"}</button> <button onClick={async()=>{try{await navigator.clipboard.writeText(briefing);setCopy("Контекст скопирован.");}catch{setCopy("Скопируйте текст ниже.");}}}>Копировать запрос</button> <div role="status">{copy}</div><p aria-live="polite" style={{whiteSpace:"pre-wrap"}}>{analysis}</p><details><summary>Текст для агента</summary><p>{briefing}</p></details></section></>}
  <Link href="/crm/leads">Подробная воронка лидов и источники рекламы →</Link></>;
}
export default function Dynamics(){
  const day=today();const year=Number(day.slice(0,4));
  const [from,setFrom]=useState(`${year}-01-01`),[to,setTo]=useState(day),[range,setRange]=useState({from:`${year}-01-01`,to:day});
  const {data,error,loading,reload}=useCrmData<Timeline>(`/api/v1/crm-ui/owner-dynamics?from=${range.from}&to=${range.to}`);
  const set=(f:string,t:string)=>{setFrom(f);setTo(t);setRange({from:f,to:t});};
  return <div className="rp-dyn"><header><div><small>ROLAN PRO · ВЛАДЕЛЕЦ</small><h1>Аналитика · Динамика</h1><p>История и реальные движения денег, любой период</p><Link href="/crm/analytics/company">← Аналитика компании</Link></div><button onClick={()=>void reload()}>Обновить</button></header>
    <div className="rp-dyn-card rp-dyn-period"><button onClick={()=>set(`${year}-01-01`,day)}>Текущий год</button><button onClick={()=>set(`${year-1}-01-01`,`${year-1}-12-31`)}>Прошлый год</button><button onClick={()=>set("2000-01-01",day)}>Вся история</button><form onSubmit={e=>{e.preventDefault();if(from&&to&&from<=to)setRange({from,to});}}><label>С <input type="date" required value={from} min="2000-01-01" max={to} onChange={e=>setFrom(e.target.value)}/></label><label>По <input type="date" required value={to} min={from} max={day} onChange={e=>setTo(e.target.value)}/></label><button type="submit">Применить</button></form></div>
    {loading?<LoadingBlock/>:data?<Report key={range.from+range.to} data={data}/>:<LoadError message={error}/>}
  </div>;
}
