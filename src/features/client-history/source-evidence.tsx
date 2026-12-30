"use client";
import React, { useMemo, useState } from "react";
import type { History } from "./economics";
import { historicalDirection, historicalEstimate } from "./analytics";
import { historicalPlanningCost } from "./planning-costs";
const money=(c:number|null)=>c===null?"—":(c/100).toLocaleString("en-US",{style:"currency",currency:"USD"});
export function HistoricalSourceEvidence({ data, project = "" }: {data:History; project?:string}) {
  const [query,setQuery]=useState(project);
  const [chosen,setChosen]=useState("");
  const [offset,setOffset]=useState(0);
  const source=data.sourceEvidence??[];
  const rowByCode=useMemo(()=>new Map(data.rows.map(o=>[o.id,o])),[data.rows]);
  const filtered=source.filter(s=>{
    const row=rowByCode.get(s.code), person=row&&data.clients[row.c];
    return [s.code,s.internal,s.direction,row?.crm,row?.po,person?.name,person?.company]
      .some(t=>t?.toLowerCase().includes(query.trim().toLowerCase()));
  });
  const g=source.filter(s=>s.green);
  const subtotal=(basis:string)=>g.filter(s=>s.greenValueBasis===basis).reduce((a,s)=>a+(s.greenValue??0),0);
  const heldValue=g.filter(s=>s.hold).reduce((a,s)=>a+(s.greenValue??0),0);
  const receipts=source.flatMap(s=>s.datedReceipts).filter(r=>!data.projectScope||r.date.slice(0,10)>=data.projectScope.from&&r.date.slice(0,10)<=data.projectScope.to);
  const read=source.find(s=>s.code===chosen)|| (filtered.length===1?filtered[0]:null);
  const readRow=read && rowByCode.get(read.code);
  const cost=read&&readRow?historicalEstimate(readRow,read,data.ownerRates):null;
  const planning=read&&readRow?historicalPlanningCost(readRow,read,data.ownerRates):null;
  return <section aria-label="Исходные исторические проекты">
    <h2>Источники TintWiz: замеры и историческая стоимость</h2>
    <p>Данные не меняют рабочие заказы, оплаты, склад или зарплату. Зелёный статус — правило владельца; он не является сверенным банковским поступлением. Не складывайте стоимость закрытых заказов и поступления.</p>
    <div className="tools"><span>Проверено: {source.length}</span><span>С замерами: {source.filter(s=>s.windows.length).length}</span><span>Зелёные: {g.length}</span><span>Суммы исходных закрытых счетов (не банковский остаток): {money(subtotal("invoice"))}</span><span>Утверждённые КП без счёта (ориентир): {money(subtotal("approved_quote"))}</span><span>Из этих сумм на сверке: {money(heldValue)}</span><span>Отложены на проверку: {g.filter(s=>s.hold||s.greenValue==null).length}</span><span>Датированные записи платежей по выбранному периоду и этим исходным проектам: {money(receipts.reduce((a,r)=>a+r.cents,0))} (не банк)</span></div>
    <label>Найти проект, код, клиента <input value={query} onChange={e=>{setQuery(e.target.value);setChosen("");setOffset(0);}} /></label>
    <p>{filtered.length} результатов</p>
    <div className="table-wrap"><table><thead><tr><th>Проект</th><th>Клиент</th><th>Направление</th><th>Статус TintWiz</th><th>Размеры</th><th>Сверка</th></tr></thead>
    <tbody>{filtered.slice(offset,offset+25).map(s=>{const o=rowByCode.get(s.code);return <tr key={s.code}>
      <td><button onClick={()=>setChosen(s.code)}>{o?.po||s.code}</button><small>{s.code} · <a href={"/crm/clients/history/project?source="+encodeURIComponent(s.code)}>Карточка</a></small></td>
      <td>{o&&data.clients[o.c]?.name}</td><td>{historicalDirection(s.direction)}<small>{s.direction}</small></td><td>{s.status}</td><td>{s.windows.length}</td><td>{s.hold||s.green&&s.greenValue===null?"Проверить":"Источник сверён"}</td>
    </tr>})}</tbody></table></div>
    <div className="tools"><button disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-25))}>Назад</button><button disabled={offset+25>=filtered.length} onClick={()=>setOffset(offset+25)}>Далее</button></div>
    {read&&<article><h3>Источник {rowByCode.get(read.code)?.po} · {read.code}</h3>
      {rowByCode.get(read.code)?.crm&&<a href={"/crm/projects/"+encodeURIComponent(rowByCode.get(read.code)!.crm)}>Открыть связанную карточку CRM</a>}
      <p>Направление: {historicalDirection(read.direction)} · {read.direction}.</p>
      <p>Статус: {read.status}. Площадь листа: {read.glassArea===null?"—":(read.glassArea/100).toFixed(2)+" sqft"}. Значение по зелёному статусу: {money(read.greenValue)}; {read.greenValueBasis==="invoice"?"счёт":read.greenValueBasis==="approved_quote"?"утверждённое КП без счёта":"не подтверждено"}.</p>
      {read.hold&&<p>Не использовать для финансовой проводки. Требуется сверка фактического объёма и оплаты.</p>}
      {planning&&<section aria-label="Расчёт по известным исходным данным">
        <h4>Расчёт по известным исходным данным (не проводка)</h4>
        <p>Плёнка: <b>{money(planning.film)}</b> · {planning.filmBasis==="cut"?"по расчёту раскроя":planning.filmBasis==="glass"?"по площади стекла (минимум)":planning.filmBasis==="mixed"?"раскрой + нижняя оценка":"нет расчёта/не требуется"}{planning.film!==null&&!planning.filmComplete?" · частично":""}.</p>
        <p>Монтаж: <b>{money(planning.crew)}</b> · расчёт одного выезда{planning.crew!==null&&!planning.crewComplete?" · частично":""}. Комиссия менеджера: <b>{money(planning.commission)}</b>.</p>
        <p>{planning.complete?"Расчёт модели заполнен; фактические расходы и зарплата отдельно.":"Данных пока недостаточно для полного расчёта."}</p>
        <ul>{planning.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>
        {!!planning.scenarios.length&&<><p>Вид плёнки неизвестен. Если весь измеренный объём относится к одному из направлений, ориентиры:</p><table><thead><tr><th>Вариант</th><th>Плёнка по стеклу</th><th>Монтаж</th></tr></thead><tbody>{planning.scenarios.map(s=><tr key={s.label}><td>{s.label}</td><td>{money(s.film)}</td><td>{money(s.crew)}</td></tr>)}</tbody></table><p>Это варианты для сверки, не выбранные материалы и не расходы.</p></>}
      </section>}

      {cost&&<section><h4>Расчётная себестоимость проекта</h4><p>По проверенному раскрою и ставкам владельца. Не начисление зарплаты, списание склада или банковский платёж.</p><dl>
        <dt>Плёнка</dt><dd>{money(cost.film)}</dd><dt>Монтаж двоих</dt><dd>{money(cost.crew)}</dd>
        <dt>Ринат · расчётная доля</dt><dd>{money(cost.rinat)}</dd><dt>Нурик · расчётная доля</dt><dd>{money(cost.nurik)}</dd>
        <dt>Данил · комиссия{read.greenValueBasis==="approved_quote"?" по КП (ориентир)":""}</dt><dd>{money(cost.manager)}</dd>
        <dt>Остаток после плёнки, монтажа и комиссии (до дополнительных затрат)</dt><dd>{money(cost.contribution)}</dd><dt>Дополнительные затраты</dt><dd>{money(cost.extras)}</dd><dt>Остаток до накладных расходов</dt><dd>{money(cost.margin)}</dd></dl>
        {!cost.eligible&&<p>Суммы не рассчитаны: заказ не закрыт или требует сверки.</p>}{cost.eligible&&!cost.exactGeometry&&<p>Нет точного совпадения исходных замеров с раскроем; материал и монтаж не рассчитываются.</p>}
        {cost.eligible&&!cost.directionCompatible&&<p>Направление или состав работ не совпадает со строками для расчёта ставки; материал и монтаж требуют уточнения.</p>}{cost.margin===null&&<p>Чистая прибыль не определена. Неизвестные расходы не считаются нулём.</p>}</section>}
      <ul>{read.evidence.map((s,i)=><li key={i}>{s}</li>)}</ul>
      <table><thead><tr><th>Помещение</th><th>Плёнка</th><th>Кол-во</th><th>Ширина, in</th><th>Высота, in</th><th>Операция</th></tr></thead><tbody>{read.windows.map((w,i)=><tr key={i}><td>{w.room}</td><td>{w.film||"Не указана"}</td><td>{w.qty}</td><td>{w.widthIn}</td><td>{w.heightIn}</td><td>{w.operation==="removal"?"Снятие":"Замер стекла"}</td></tr>)}</tbody></table>
      <h4>Записи платежей TintWiz — не банковская сверка</h4><ul>{read.datedReceipts.map((r,i)=><li key={i}>{r.date} · счёт {r.invoice} · {money(r.cents)}</li>)}</ul></article>}
  </section>
}
