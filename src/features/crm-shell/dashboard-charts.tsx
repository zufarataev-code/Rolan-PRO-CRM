"use client";

import Link from "next/link";
import { useState } from "react";
import { moneyExact } from "./format";
import { MoneyCard, Segments } from "./money-ui";
import type { ServiceJob } from "./types";

export function Comparison({rows, format = moneyExact}: {
  rows: {label: string; value: number; note?: string}[];
  format?: (n:number) => string;
}) {
  const max = Math.max(0.01, ...rows.map(row => Math.abs(row.value)));
  return <div className="rp-comparison">{rows.map(({label,value,note},i) => (
    <div key={i}>
      <div className="rp-row"><span>{label}</span><b>{format(value)}</b></div>
      <div className="rp-track" aria-hidden><i className={value < 0 ? "rp-red" : ""} style={{width:`${Math.abs(value)*100/max}%`}} /></div>
      {note && <small>{note}</small>}
    </div>
  ))}</div>;
}

export function ServiceProfit({jobs = []}: {jobs?:ServiceJob[]}) {
  const [filter,setFilter] = useState("");
  const [mode,setMode] = useState<"service"|"day">("service");
  const directions = [...new Set(jobs.map(job => job.direction))];
  const direction = directions.includes(filter) ? filter : "";
  const chosen = jobs.filter(job => !direction || job.direction === direction);
  const groups = new Map<string, ServiceJob[]>();
  for (const job of chosen) {
    const group = groups.get(job[mode]) ?? [];
    group.push(job);
    groups.set(job[mode],group);
  }
  const rows = [...groups].map(([label,group]) => ({
    label, value: group.reduce((sum,job) => sum + Math.round(job.gross*100),0)/100,
    note: `Объектов ${group.length} · Выручка ${moneyExact(group.reduce((n,j) => n+j.revenue,0))}`,
  })).sort((a,b) => mode === "day" ? b.label.localeCompare(a.label) : b.value-a.value);
  return <MoneyCard className="is-wide" title="Прибыль по услугам" label="Прибыль по услугам">
    {!jobs.length ? <p>Нет выполненных работ за этот период.</p> : <>
      <div className="rp-row">
        <Segments<"service"|"day"> label="Группировка прибыли" value={mode} onChange={setMode}
          items={[{id:"service",title:"Услуги"},{id:"day",title:"По дням"}]}/>
        <select aria-label="Направление работ" value={direction} onChange={e=>setFilter(e.target.value)}>
          <option value="">Все направления</option>
          {directions.map(d => <option key={d} value={d}>{d}</option>)}
        </select>
      </div>
      <Comparison rows={rows}/>
      <p className="crm-m-note">После прямых затрат и комиссии. Проект с несколькими услугами учтён один раз в группе «Комплекс услуг». Расходы на рекламу и содержание компании показаны отдельно.</p>
      <details><summary>Проверить расчёт по проектам · {chosen.length}</summary>
        <div className="rp-comparison">{chosen.map(job => <div key={job.id}>
          <div className="rp-row"><Link href={`/crm/projects/${encodeURIComponent(job.id)}`}>{job.number || job.id} · {job.day}</Link><b>{moneyExact(job.gross)}</b></div>
          <small>{job.service} · Выручка {moneyExact(job.revenue)} − прямые расходы {moneyExact(job.direct-job.manager)} − комиссия {moneyExact(job.manager)}</small>
        </div>)}</div>
      </details>
    </>}
  </MoneyCard>;
}
