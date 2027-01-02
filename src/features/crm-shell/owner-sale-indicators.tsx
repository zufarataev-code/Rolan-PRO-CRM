"use client";

import Link from "next/link";
import { useState } from "react";
import { moneyExact } from "@/features/crm-shell/format";
import { MoneyCard, projectLink } from "@/features/crm-shell/money-ui";
import type { CrmSalesLifecycle } from "@/features/crm-shell/types";

type Group = keyof CrmSalesLifecycle;
const primary: { id: Group; label: string; short: string; tone: string; value: "value" | "remaining" }[] = [
  { id: "sold", label: "Продано по авансу", short: "Полная сумма договоров", tone: "sale", value: "value" },
  { id: "completed", label: "Выполнено из продаж периода", short: "Работы закончены в этот же период", tone: "done", value: "value" },
  { id: "currentNotStarted", label: "Аванс есть · не начато", short: "Остаток к получению", tone: "waiting", value: "remaining" },
  { id: "currentInProgress", label: "В работе · частично", short: "Остаток к получению", tone: "work", value: "remaining" },
  { id: "currentCompletedUnpaid", label: "Выполнено · долг", short: "Остаток после работ · не прибавлять к выполненным", tone: "debt", value: "remaining" },
];
const other: { id: Group; label: string }[] = [
  {id:"completedOutsidePeriod",label:"Завершены в другом периоде"},
  {id:"review",label:"Статус работ требует сверки"},
  {id:"depositReview",label:"Аванс или дата не подтверждены"},
  {id:"fullOnly",label:"Полная оплата без аванса"},
];

export function OwnerSaleIndicators({ data, periodKey, periodLabel }: { data: CrmSalesLifecycle; periodKey: string; periodLabel: string }) {
  const [selection, setSelection] = useState<{ key: string; group: Group } | null>(null);
  const chosen = selection?.key === periodKey ? selection.group : null;
  const group = chosen ? data[chosen] : null;
  const selectedLabel = chosen === "activePaidReview" ? "Есть оплата · аванс требует сверки" : [...primary,...other].find(x => x.id === chosen)?.label;
  const toggle = (id: Group) => setSelection(chosen === id ? null : { key: periodKey, group: id });
  return <MoneyCard className="is-wide is-ok-card" label="Продажи и выполнение" title="Продажи · монтаж · остаток">
    <p className="crm-m-note"><strong>Продажи за выбранный период · {periodLabel}</strong> (по первому авансу). Статус работ показан на сегодня.</p>
    {data.activePaidReview.count > 0 && <div className="crm-sale-secondary" aria-label="Оплаченные проекты для сверки">
      <button type="button" data-active-paid-review aria-pressed={chosen==="activePaidReview"} className="crm-sale-secondary-btn" onClick={()=>toggle("activePaidReview")}>Есть оплата · аванс требует сверки: {data.activePaidReview.count} · {moneyExact(data.activePaidReview.received)} учтено</button>
      <p className="crm-m-note">Текущие незакрытые работы или долг с учтённой оплатой. Не входят в подтверждённые продажи и текущие работы. Не прибавлять повторно к долгам в «Деньги».</p>
    </div>}
    <p className="crm-m-note">Два показателя продаж относятся к выбранному периоду. Три показателя работ — все подтверждённые открытые проекты на сегодня, независимо от месяца аванса.</p>
    <section className="crm-sale-indicators" aria-label="Продажи и состояние работ" data-owner-sale-indicators>
      {primary.map(x => {
        const item=data[x.id];
        return <button type="button" key={x.id} aria-pressed={chosen===x.id} data-sale-indicator={x.id} className={`crm-m-tile crm-sale-indicator is-${x.tone}${chosen===x.id ? " is-selected" : ""}`} onClick={()=>toggle(x.id)}>
          <span className="crm-m-tile-title">{x.label}</span>
          <span className="crm-m-tile-value">{moneyExact(item[x.value])}</span>
          <small>{item.count} · {x.short}</small>
          {x.value === "remaining" ? <><small>Всего по договорам: {moneyExact(item.value)}</small><small>Получено: {moneyExact(item.received)}</small></> : null}
          {x.id === "sold" ? <small>Первые авансы: {moneyExact(item.deposits)}</small> : null}
        </button>;
      })}
    </section>
    <div className="crm-sale-secondary" aria-label="Дополнительные проверки">
      {other.filter(x=>data[x.id].count>0).map(x=><button key={x.id} type="button" aria-pressed={chosen===x.id} className="crm-sale-secondary-btn" onClick={()=>toggle(x.id)}>{x.label}: {data[x.id].count}</button>)}
    </div>
    {group && <section className="crm-sale-details" aria-label={selectedLabel} data-sale-details>
      <h3>{selectedLabel} · {group.count}</h3>
      {group.rows.length===0 ? <p className="crm-m-note">Нет проектов в этой группе.</p> : <ul className="crm-sale-projects">{group.rows.map(row => <li key={row.id}>
        <Link className="crm-sale-project-link" href={projectLink(row.id,"/crm")}><strong>{row.client}</strong><small>{row.number}</small></Link>
        <div className="crm-sale-project-data"><span>Договор <b>{moneyExact(row.price)}</b></span><span>Учтено оплат <b>{moneyExact(row.paid)}</b></span><span>Остаток <b>{moneyExact(row.remaining)}</b></span></div>
        <small>Аванс: {row.depositDay ? `${row.depositDay} · ${moneyExact(row.deposit ?? 0)}` : "не подтверждён"} · Завершение: {row.completedDay ?? "—"}</small>
        {row.reason && <small className="crm-m-note">{row.reason}</small>}
      </li>)}</ul>}
    </section>}
    <p className="crm-m-note">Дата записи задним числом, неподтверждённый аванс, полная оплата без аванса и противоречивые статусы не подменяют факт продажи. Их можно открыть отдельно.</p>
  </MoneyCard>;
}
