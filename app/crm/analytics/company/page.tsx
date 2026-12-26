"use client";
import Link from "next/link";
import {useState} from "react";
import {useCrmData} from "@/features/crm-shell/use-crm-data";
import {LoadError,LoadingBlock} from "@/features/crm-shell/ui";
import {businessDay,comparisonState,ledgerTotals,type CompanyDashboard,type Unit} from "@/features/company-dashboard/model";
import "./company.css";

const money=(n:number|null|undefined)=>n==null?"н/д":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(n);
const count=(n:number|null|undefined)=>n==null?"н/д":String(n);
const dateLabel=(s:string)=>new Date(s+"T12:00:00Z").toLocaleDateString("ru-RU",{day:"numeric",month:"short",year:"numeric",timeZone:"UTC"});
const dayLabel=(s:string|null)=>s?dateLabel(s.slice(0,10)):"н/д";
const fmtMonth=(s:string)=>new Date(s+"-01T12:00:00Z").toLocaleDateString("ru-RU",{month:"short",year:"2-digit",timeZone:"UTC"});
function Metric({title,value,note,href,tone="neutral"}:{title:string;value:string;note:string;href?:string;tone?:"neutral"|"info"|"good"|"warn"}){
 return <article data-tone={tone} className="rp-company-kpi"><span>{title}</span><strong>{value}</strong><small>{note}</small>{href&&<Link href={href}>Открыть →</Link>}</article>;
}
function Track({value,max,label,tone="current"}:{value:number|null;max:number;label:string;tone?:string}){
 return <div className="rp-company-track"><span className={tone} style={{width:(value==null?0:Math.abs(value)/Math.max(1,max)*100)+"%"}}/>{label}</div>;
}
function Dashboard({d}:{d:CompanyDashboard}){
 const a=ledgerTotals(d.current),b=ledgerTotals(d.previous),compare=comparisonState(d.pair,d.current,d.previous);
 const sales=d.sales?.analytics,ops=d.ops,cash=d.cash,bank=d.current?.bank;
 const receipts=a?.known?a.receipts:null,expenses=a?.known?a.expenses:null,prevIn=b?.known?b.receipts:null,prevOut=b?.known?b.expenses:null;
 const delta=compare.canCompare&&receipts!=null&&prevIn!=null&&prevIn>0?(receipts-prevIn)/prevIn*100:null;
 const maxMoney=Math.max(1,...[receipts,expenses,prevIn,prevOut].map(v=>Math.abs(v??0)));
 const trend=ops?.journalTrend??(d.current?.rows??[]).map(r=>({key:r.month,received:r.journalIn,spent:r.journalOut,records:r.journalIn||r.journalOut?1:0}));
 const trendMax=Math.max(1,...trend.flatMap(r=>[r.received,r.spent]));
 const services=ops?.serviceLines??[],maxLines=Math.max(1,...services.map(x=>x.lines));
 return <>
 <div className="rp-company-period"><b>{dateLabel(d.pair.current.from)} – {dateLabel(d.pair.current.to)}</b><span>Предыдущий: {dateLabel(d.pair.previous.from)} – {dateLabel(d.pair.previous.to)} · данные на {dayLabel(d.asOf)}</span></div>
 <div className="rp-company-kpis">
  <Metric title="Учтено поступлений CRM" value={money(receipts)} note="Не банковская выручка" href="/crm/section/accounting" tone="good"/>
  <Metric title="Учтено расходов CRM" value={money(expenses)} note="Денежный журнал" href="/crm/section/accounting"/>
  <Metric title="Ожидаемые оплаты" value={money(ops?.owedTotal)} note={ops?count(ops.owedCount)+" согласованных проектов, сейчас":"Не удалось проверить"} href="/crm/section/paymentsdue" tone={ops?.owedTotal?"warn":"neutral"}/>
  <Metric title="Доступно · подключённые счета" value={money(cash?.available)} note="Только свежие и однозначные; не весь капитал" href="/crm/bank" tone={cash?.available==null?"warn":"info"}/>
  <Metric title="Чистая прибыль / маржа" value="Не сверена" note="Нужен закрытый P&L" href="/crm/analytics/dynamics" tone="warn"/>
 </div>
 <section className="rp-company-zone">
  <div className="rp-company-heading"><h2>1. Финансы</h2><Link href="/crm/analytics/dynamics">Динамика и ИИ →</Link></div>
  <div className="rp-company-grid">
   <article className="rp-company-card"><h3>Поступления и расходы</h3><p>Журнал CRM; банк и TintWiz не прибавляются.</p><div className="rp-company-legend"><i className="current"/>Выбранный <i className="prior"/>Предыдущий</div>
   {[{label:"Поступления",cur:receipts,prev:prevIn},{label:"Расходы",cur:expenses,prev:prevOut}].map(r=><div className="rp-company-bar-row" key={r.label}><b>{r.label}</b><div><Track value={r.cur} max={maxMoney} label={money(r.cur)}/><Track value={r.prev} max={maxMoney} label={money(r.prev)} tone="prior"/></div></div>)}
   <div className="rp-company-caution">{delta===null?"Процент не рассчитан: "+(compare.reasons.join("; ")||"нет положительной базы"):"Изменение учтённых поступлений "+(delta>=0?"+":"")+delta.toFixed(1)+"%. Не прибыль."}</div>
   <div className="rp-company-trend-label"><small>Записи CRM · {ops?.trendUnit==="day"?"по дням":ops?.trendUnit==="week"?"по неделям":"по месяцам"}</small><span><i className="current"/> Поступления <i className="expense"/> Расходы</span></div><div className="rp-company-trend-scroll"><div className="rp-company-trend" style={{gridTemplateColumns:"repeat("+Math.max(1,trend.length)+", minmax(60px, 1fr))"}}>{trend.map(r=><div key={r.key}><div className="rp-company-trend-bars">{r.records?<><span className="current" style={{height:r.received/trendMax*100+"%"}} title={money(r.received)} aria-label={"Поступления "+money(r.received)}/><span className="expense" style={{height:r.spent/trendMax*100+"%"}} title={money(r.spent)} aria-label={"Расходы "+money(r.spent)}/></>:<small>н/д</small>}</div><small>{r.key.length===7?fmtMonth(r.key):r.key.slice(8)+"."+r.key.slice(5,7)}</small></div>)}</div></div>
   </article>
   <article className="rp-company-card"><h3>Банк, задолженность и сверка</h3><b>Проведённые операции в доступной части:</b><p>{bank?.available&&a?.postedCount?money(a.postedIn)+" зачислено · "+money(a.postedOut)+" списано":"н/д"}</p><small>Включают переводы и оплаты карт; не доход / расход бизнеса.</small>
   {(bank?.sources??[]).map((s,i)=><div key={s.institution+i} className={s.excludedAccounts?"rp-company-caution":"rp-company-note"}><b>{s.institution}</b> · {s.excludedAccounts?s.excludedAccounts+" сч. исключено / не сверено":s.includedAccounts+" сч.; полнота не сверена"}<small>Синхронизация {dayLabel(s.lastSync)} · последняя операция за период {dayLabel(s.lastPosted)}</small></div>)}
   <p>{cash?.stale?"Устаревших или неполных остатков: "+cash.stale+". ":""}{cash?.excluded?"Неоднозначных денежных счетов: "+cash.excluded+". ":""}Без сверки нельзя рассчитывать вывод средств.</p><div className="rp-company-reserves"><div><b>Налоговый резерв</b><span>Не рассчитан</span><small>Нужны бухгалтерские данные.</small></div><div><b>Безопасный вывод</b><span>Не подтверждён</span><small>Остатки, обязательства и резерв.</small></div></div>
   <Link href="/crm/bank">Счета и операции →</Link><Link href="/crm/section/paymentsdue">Ожидаемые оплаты по проектам →</Link></article>
  </div>
 </section>
 <section className="rp-company-zone">
  <div className="rp-company-heading"><h2>2. Продажи</h2><Link href="/crm/leads">Лиды, история и воронка →</Link></div>
  <div className="rp-company-grid">
   <article className="rp-company-card"><h3>Воронка текущей когорты</h3><p>Лиды пришли в выбранном периоде; результат по сегодняшним отметкам.</p>
   {sales?<><div className="rp-company-funnel">{[{label:"Лиды",n:sales.totals.leads},{label:"Отмечен контакт",n:sales.totals.reachedTagged},{label:"Проект",n:sales.totals.project},{label:"Подтверждена продажа",n:sales.totals.verifiedWon},{label:"Записана оплата",n:sales.totals.paid}].map((r,i)=><div className="rp-company-bar-row" key={r.label}><b>{r.label}</b><Track value={r.n} max={sales.totals.leads} label={String(r.n)} tone={i>=3?"good":"current"}/></div>)}</div><small>Связано с действующим проектом: {d.sales?.linked}. Первый исходящий контакт: {d.sales?.firstTouch.medianMinutes==null?"н/д":Math.round(d.sales.firstTouch.medianMinutes)+" мин (медиана)"} · история {d.sales?.firstTouch.sample} из {d.sales?.cohortCount}.</small></>:<p className="rp-company-caution">Воронка недоступна. Не считаем нулём.</p>}
   </article>
   <article className="rp-company-card"><h3>Источники и касания</h3>{sales?<div className="rp-company-table"><table><thead><tr><th>Источник</th><th>Лиды</th><th>Подтв.</th><th>Доля*</th><th>Оплата</th></tr></thead><tbody>{sales.sources.map(s=><tr key={s.key}><th>{s.label}</th><td>{s.leads}</td><td>{s.verifiedWon}</td><td>{s.verifiedConversion}%</td><td>{s.paid}</td></tr>)}</tbody></table></div>:<p>н/д</p>}
   <small>* Доля лидов с подтверждённой отметкой продажи, не полная конверсия. Оплата записана в CRM, не подтверждение банка. Facebook, Instagram и Meta раздельно. Нет отметки — не доказательство отсутствия продажи.</small>
   <div className="rp-company-caution"><b>{count(d.sales?.noReachedMark)} открытых лидов без отметки контакта</b><br/>{count(d.sales?.dueFollowUps)} просроченных касаний по найденной истории.</div><Link href="/crm/leads">Проверить и открыть лиды →</Link></article>
  </div>
 </section>
 <section className="rp-company-zone">
  <div className="rp-company-heading"><h2>3. Операции и проекты</h2><Link href="/crm/projects">Проекты →</Link></div>
  <div className="rp-company-grid">
   <article className="rp-company-card"><h3>Выполненные работы</h3><p>Даты событий проектов, не даты поступления лида.</p>
   <div className="rp-company-events">{[["Создано",a?.created],["КП отправлено",a?.proposed],["КП согласовано",a?.accepted],["Монтаж завершён",a?.installed]].map(([k,v])=><div key={String(k)}><small>{k}</small><b>{v??"н/д"}</b></div>)}</div>
   <h3>Направления завершённых объектов</h3>{services.length?services.map(s=><div className="rp-company-bar-row" key={s.title}><b>{s.title}</b><Track value={s.lines} max={maxLines} label={s.lines+" услуг"}/><small>Расчёт строк {money(s.value)} · маржа н/д</small></div>):<p>Нет записанных направлений.</p>}
   <small>Строки услуг; один объект может включать несколько. Текущих активных объектов: {count(ops?.active)}.</small><Link href="/crm/clients/history">История TintWiz и сверка →</Link><Link href="/crm/section/servicePricing">Услуги и цены →</Link></article>
   <article className="rp-company-card"><h3>Расчёт себестоимости и зарплата</h3><p>Оценка CRM, не подтверждённые выплаты; исторические и переносные объекты не пересчитаны.</p>
   <div className="rp-company-events">{[["Плёнка",ops?.costEstimate?.material],["Монтаж",ops?.costEstimate?.labor],["Менеджер",ops?.costEstimate?.manager],["Прочее",ops?.costEstimate?.other]].map(([k,v])=><div key={String(k)}><small>{k} · оценка</small><b>{money(typeof v==="number"?v:null)}</b></div>)}</div>
   <small>Оценка по {ops?.costEstimate?.projects??0} из {ops?.installs??"н/д"} монтажей. Исторических исключено: {ops?.excludedHistorical??"н/д"}. Не добавлять к журналу.</small>
   <b>Выплаты сотрудникам в журнале CRM: {money(ops?.payrollJournal)}</b><small>Это записанные выплаты, не доказательство банковского перевода. Начисления и выплаченные деньги различаются.</small>
   <Link href="/crm/section/payroll">Начисления и выплаты →</Link><Link href="/crm/section/ratesCosts">Ставки и расходы →</Link></article>
  </div>
 </section>
 </>;
}
export default function CompanyPage(){
 const today=businessDay(),[unit,setUnit]=useState<Unit>("year");
 const [from,setFrom]=useState(today.slice(0,4)+"-01-01"),[to,setTo]=useState(today),[applied,setApplied]=useState({from,to});
 const path="/api/v1/crm-ui/company-dashboard?unit="+unit+(unit==="custom"?"&from="+applied.from+"&to="+applied.to:"");
 const {data,error,loading,reload}=useCrmData<CompanyDashboard>(path);
 return <div className="rp-company"><header><div><small>ROLAN PRO · ВЛАДЕЛЕЦ</small><h1>Аналитика компании</h1><p>Деньги, продажи и работа · одна панель, без повторного ввода</p></div><button onClick={()=>void reload()}>Обновить</button></header>
 <div className="rp-company-filter"><div role="group" aria-label="Период">{([["day","День"],["week","Неделя"],["month","Месяц"],["year","Год"]] as const).map(([k,t])=><button key={k} onClick={()=>setUnit(k)} aria-pressed={unit===k}>{t}</button>)}</div><form onSubmit={e=>{e.preventDefault();setApplied({from,to});setUnit("custom");}}><label>С <input required type="date" value={from} max={to} onChange={e=>setFrom(e.target.value)}/></label><label>По <input required type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></label><button type="submit" aria-pressed={unit==="custom"}>Сравнить даты</button></form><Link href="/crm/analytics/dynamics">Вся история →</Link></div>
 {loading?<LoadingBlock/>:data?<Dashboard d={data}/>:<LoadError message={error}/>}</div>;
}
