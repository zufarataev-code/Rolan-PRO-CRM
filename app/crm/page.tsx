"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { ArrowRightIcon, CalendarDaysIcon, CheckCircleIcon, CircleDollarSignIcon, ClipboardListIcon, FileTextIcon, FolderOpenIcon, LayersIcon, ListChecksIcon, PhoneIcon, RulerIcon, SearchIcon, TargetIcon, UsersIcon, WrenchIcon } from "lucide-react";

import { EmployeeAvatar } from "@/features/crm-shell/employee-avatar";
import { money } from "@/features/crm-shell/format";
import type { CrmOverview, CrmTasks } from "@/features/crm-shell/types";
import { LoadError, LoadingBlock } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import { useViewerToday } from "@/features/crm-shell/use-viewer-today";

import "./overview-glass.css";

const color = ["#63e9a8", "#43c6ff", "#36cfcb", "#af80ff", "#e190db", "#f3bc67"];
const stageIcon = [FolderOpenIcon, PhoneIcon, RulerIcon, FileTextIcon, WrenchIcon, CircleDollarSignIcon, CheckCircleIcon];
const staffRole: Record<string,string> = { manager:"Менеджер", measurer:"Замерщик", installer:"Монтажник" };

function Panel({ title, link, children }: { title: string; link?: { href: string; label: string }; children: ReactNode }) {
  return <section className="pan-panel"><header><h2>{title}</h2>{link && <Link href={link.href}>{link.label} <ArrowRightIcon size={14} /></Link>}</header>{children}</section>;
}

function Metric({ icon, kind, label, value, note, progress }: { icon: ReactNode; kind: string; label: string; value: ReactNode; note: string; progress?: number }) {
  return <section className="pan-panel pan-metric" data-kind={kind}>
    {icon}<div><p>{label}</p><strong>{value}</strong><small>{note}</small></div>
    {progress !== undefined && <div className="pan-ring" style={{ "--pct": `${progress}%` } as CSSProperties}><b>{progress}%</b></div>}
  </section>;
}

function Owed({ rows, total, count }: { rows: NonNullable<CrmOverview["owed"]>; total: number; count: number }) {
  return <details className="pan-owed">
    <summary>С кого получить деньги{count > 0 ? ` · ${count}` : ""}</summary>
    {rows.length ? <>
      <ul className="pan-list">{rows.map(row => <li key={row.id}><Link href={`/crm/projects/${encodeURIComponent(row.id)}`}><span><b>{row.client}</b><small>{row.number} · {row.done ? "Монтаж сделан" : row.status}</small></span><b>{money(row.debt)}</b></Link></li>)}</ul>
      {count > rows.length && <Link className="pan-finance-link" href="/crm/projects">Все проекты <ArrowRightIcon size={14}/></Link>}
      <p className="pan-empty">Всего: {money(total)}</p>
    </> : <p className="pan-empty">По согласованным проектам долгов нет.</p>}
  </details>;
}

function Bars({ bars, label }: { bars: CrmOverview["month"]["bars"]; label: string }) {
  if (!bars.length || !bars.some(bar=>bar.value>0)) return <p className="pan-empty">За этот период оплаченных проектов нет.</p>;
  const max = Math.max(1,...bars.map(bar=>bar.value));
  return <div className="pan-bars" role="img" aria-label={`${label}: ${bars.map(b=>`${b.label}: ${money(b.value)}`).join("; ")}`}>
    {bars.map((bar,index)=><div key={`${bar.label}-${index}`} title={`${bar.label} · ${money(bar.value)}`} aria-hidden="true"><b>{money(bar.value)}</b><i style={{ "--bar":`${bar.value/max*100}%` } as CSSProperties} /><small>{bar.label}</small></div>)}
  </div>;
}

function Directions({ rows }: { rows: CrmOverview["directions"] }) {
  const total=rows.reduce((sum,row)=>sum+row.sum,0);
  if(!total) return <p className="pan-empty">В активных проектах нет услуг с указанной ценой.</p>;
  const primary=rows.slice(0,4);
  const rest=rows.slice(4).reduce((sum,row)=>sum+row.sum,0);
  const shown=rest>0?[...primary,{title:"Другие услуги",sum:rest,color:""}]:primary;
  let offset=0;
  const stops=shown.map((row,index)=>{const from=offset;offset+=100*row.sum/total;return `${color[index]} ${from}% ${offset}%`;});
  return <div className="pan-directions"><div className="pan-donut" style={{background:`conic-gradient(${stops.join(",")})`}}><b>{money(total)}</b></div>
    <ul>{shown.map((row,i)=><li key={row.title}><i style={{background:color[i]}}/><span>{row.title}</span><b>{Math.round(100*row.sum/total)}%</b></li>)}</ul></div>;
}

export default function CrmOverviewPage() {
  const { data, error, loading, reload } = useCrmData<CrmOverview>("/api/v1/crm-ui/overview");
  const tasks=useCrmData<CrmTasks>("/api/v1/crm-ui/tasks");
  const [query,setQuery]=useState("");
  const today = useViewerToday();
  const q=query.trim().toLocaleLowerCase();
  const matched=data?.attention.filter(card=>[card.client,card.number,card.status].some(value=>value.toLocaleLowerCase().includes(q)))??[];
  const team=data?.team??[];
  return <div className="pan-overview">
    <header className="pan-hero">
      <div><h1>{data?.user.name ? `Доброе утро, ${data.user.name.split(" ")[0]}!` : "Главная"}</h1><p>Обзор бизнеса ROLANPRO</p></div>
      <label className="pan-search"><SearchIcon size={19} /><input type="search" aria-label="Поиск в списке активных проектов" placeholder="Поиск в списке проектов…" value={query} onChange={e=>setQuery(e.target.value)} /></label>
    </header>
    <LoadError message={error} />
    {!data && loading ? <LoadingBlock /> : null}
    {!data && error ? <button type="button" onClick={()=>void reload()}>Повторить</button> : null}
    {data ? <>
      <div className="pan-row pan-metrics">
        <Metric icon={<LayersIcon />} kind="month" label="Оплачено за месяц" value={money(data.month.revenue)} note={`${data.month.paid} проектов с датой оплаты`} />
        <Metric icon={<TargetIcon />} kind="paid" label="Оплата в работе" value={money(data.activePaid)} note={`из ${money(data.activeRevenue)}`} progress={data.paidPct} />
        <Metric icon={<ListChecksIcon />} kind="services" label="Услуги выполнены" value={`${data.lineDone} / ${data.lineTotal}`} note="В активных проектах" progress={data.linePct} />
        <Metric icon={<CalendarDaysIcon />} kind="open" label="Заказы в работе" value={data.activeCount} note={`Дошли до монтажа: ${data.reachedCount}`} />
      </div>

      <div className="pan-row pan-mid">
        <Panel title="Оплаченные проекты по неделям"><Bars bars={data.month.bars} label="Оплачено по неделям" /></Panel>
        <Panel title="Услуги в активных проектах"><Directions rows={data.directions} /></Panel>
        <Panel title="Ближайшие задачи" link={{ href:"/crm/tasks",label:"Все" }}>
          {tasks.data?.open.length ? <ul className="pan-list">{tasks.data.open.slice(0,4).map(task=><li key={task.id}><Link href="/crm/tasks"><ClipboardListIcon size={17} /><span><b>{task.title}</b>{task.responsible&&<small className="pan-task-owner"><EmployeeAvatar name={task.responsible} photo={task.responsibleId?tasks.data?.staffPhotos?.[task.responsibleId]:null} size={15}/>{task.responsible}</small>}</span>{task.dueKey && <time className="pan-signal" data-tone={today && task.dueKey < today ? "late" : task.dueKey === today ? "today" : "neutral"} dateTime={task.dueKey}>{today && task.dueKey < today ? "Просрочено" : task.dueKey === today ? "Сегодня" : task.dueKey.slice(5).replace("-","/")}</time>}</Link></li>)}</ul> : <p className="pan-empty">{tasks.loading?"Загружаю задачи…":tasks.error?"Не удалось загрузить задачи.":"Нет открытых задач."}</p>}
        </Panel>
      </div>

      <div className="pan-funnel">
        <Panel title="Воронка проектов" link={{href:"/crm/leads",label:"Входящие лиды"}}>
          <ol className="pan-stages">{data.funnel.map((stage,i)=>{
            const Icon=stageIcon[i]??FolderOpenIcon;
            return <li key={stage.id}><Link data-stage={stage.id} href={`/crm/projects#${stage.id}`}><Icon size={23}/><span><small>{stage.title}</small><b>{stage.count}</b></span></Link></li>;
          })}</ol>
        </Panel>
      </div>

      <div className="pan-row pan-bottom">
        <Panel title={`Активные проекты (${data.activeCount})`} link={{href:"/crm/projects",label:"Все"}}>
          {matched.length ? <ul className="pan-list">{matched.slice(0,4).map(card=><li key={card.id}><Link href={`/crm/projects/${encodeURIComponent(card.id)}`}><FolderOpenIcon size={19}/><span><b>{card.client}</b><small>{card.number}{card.next?` · ${card.next}`:""}</small></span><span className="pan-badge" style={{"--status-color":card.accent?.color} as CSSProperties}>{card.status}</span></Link>{card.urgency && <span className="pan-signal" data-tone={card.urgency.startsWith("Ближайший") ? "today" : card.urgency.startsWith("Просрочен") ? "late" : "attention"}>{card.urgency}</span>}</li>)}</ul> : <p className="pan-empty">{q?"Не найдено в списке активных проектов.":"Активных проектов нет."}</p>}
        </Panel>
        <Panel title="Монтажи на 7 дней" link={{href:"/crm/calendar",label:"Календарь"}}>
          {data.installs.length ? <ul className="pan-list">{data.installs.slice(0,4).map(visit=><li key={visit.id}><Link href={`/crm/projects/${encodeURIComponent(visit.id)}`}><CalendarDaysIcon size={17}/><span><b>{visit.client}</b><small className="pan-crew">{visit.crewIds?.length ? visit.crewIds.map(id=>{const person=data.installStaffPhotos?.[id];return person ? <span key={id}><EmployeeAvatar name={person.name} photo={person.photo} size={15}/>{person.name}</span> : null;}) : visit.crew.join(", ") || "Бригада не назначена"}</small></span><time dateTime={visit.at}>{new Intl.DateTimeFormat("ru-RU",{day:"numeric",month:"short"}).format(new Date(visit.at))}</time></Link></li>)}</ul> : <p className="pan-empty">Монтажей на ближайшую неделю нет.</p>}
        </Panel>
        <Panel title="Финансы">
          <dl className="pan-finance">
            <div><dt>Оплачено за месяц</dt><dd>{money(data.month.revenue)}</dd></div>
            <div><dt>Долг по согласованным</dt><dd>{money(data.owedTotal??0)}</dd></div>
            <div><dt>Ждём после монтажа</dt><dd>{money(data.awaiting)}</dd></div>
          </dl>
          <Owed rows={data.owed ?? []} total={data.owedTotal ?? 0} count={data.owedCount ?? 0} />
        </Panel>
        {data.user.role==="owner" ? <Panel title="Команда" link={{href:"/crm/section/team",label:"Все"}}>
          {team.length ? <ul className="pan-list pan-team">{team.slice(0,3).map(person=><li key={person.id}><div><EmployeeAvatar name={person.name} photo={person.photo}/><span><b>{person.name}</b><small>{staffRole[person.role]||person.role}</small></span></div></li>)}</ul> : <p className="pan-empty">Нет активных сотрудников.</p>}
        </Panel> : <Panel title="Моя работа" link={{href:"/crm/tasks",label:"Задачи"}}><div className="pan-stack"><UsersIcon/><span>Ваши задачи и назначения</span></div></Panel>}
      </div>
    </> : null}
  </div>;
}
