"use client";

import { useId, useState, type FormEvent } from "react";

import { money, moneyExact, wholeRows } from "@/features/crm-shell/format";
import { MoneyCard, Segments, dayText } from "@/features/crm-shell/money-ui";
import { projectPeriodLabel } from "@/features/crm-shell/project-period";
import type { CrmPeriodView } from "@/features/crm-shell/types";
import { useCrmData } from "@/features/crm-shell/use-crm-data";

import { AD_CHANNELS, lastDayOf, parseAmount, type AdChannelId, type AdSpendReport } from "./ad-spend";

const CHANNELS = AD_CHANNELS.map(({ id, label }) => ({ id, title: label }));
const typed = (value: number | null | undefined) => (value == null ? "" : value.toFixed(2).replace(".", ","));
/** «Декабрь 2026» of «2026-12…». */
const monthTitle = (month: string) => projectPeriodLabel("month", 0, new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1));
const orDash = (value: number | null | undefined) => (value == null ? "—" : money(value));

/**
 * «Расход на рекламу» in «Аналитика»: spent, leads and the price of a lead by channel. Owner only.
 * The spend is written by month, so the card shows the month of the period chosen above: a section has one period filter.
 */
export function AdSpendCard({ period }: { period: CrmPeriodView }) {
  const [writing, setWriting] = useState(false);
  const { data: report, error, loading, reload } = useCrmData<AdSpendReport>(`/api/v1/crm-ui/ad-spend?from=${period.start}&to=${period.last}`);
  // The month is the server's (Los Angeles), not the browser's: the name must be the one of the record that is written.
  const monthName = report ? monthTitle(report.month) : "";
  const written = report?.rows.some((row) => row.spend) ?? false;
  return (
    <MoneyCard
      title={<>Расход на рекламу{report ? <span data-ad-month> · {monthName}</span> : null}</>}
      label="Расход на рекламу"
      aside={report && !writing ? <button type="button" className="crm-m-act" onClick={() => setWriting(true)}>{written ? "Изменить" : "Внести"}</button> : null}
    >
      {error ? <p className="crm-m-note" role="alert">{error}</p> : null}
      {!report && loading ? <p className="crm-m-note">Загружаю…</p> : null}
      {report && writing ? (
        <AdSpendForm key={report.month} report={report} monthName={monthName} onClose={() => setWriting(false)} onSaved={async () => { await reload(); setWriting(false); }} />
      ) : null}
      {report ? <AdSpendTables report={report} /> : null}
      {period.period !== "month" ? <p className="crm-m-note">Расход считаем по месяцам. Другой месяц: выбери вверху «Месяц» и листай стрелками.</p> : null}
      <p className="crm-m-note">
        Это сколько потратили рекламные кабинеты, только для анализа: в прибыль и в деньги не идёт. Сколько заплатили за рекламу с карты, видно в «Прибыли», строка «Реклама».
      </p>
    </MoneyCard>
  );
}

function AdSpendTables({ report }: { report: AdSpendReport }) {
  const { rows, total } = report;
  const sum = rows.reduce((all, row) => all + (row.spend?.total ?? 0), 0);
  const shown = wholeRows(rows.map((row) => row.spend?.total ?? 0), sum);
  // Each column adds up to the figure of its channel in the table above.
  const columns = rows.map(({ spend }, index) => (spend?.other == null ? null : wholeRows([spend.smart ?? 0, spend.protective ?? 0, spend.other], shown[index])));
  const all = columns.every(Boolean);
  // A direction the owner left empty is a dash, not «$0».
  const written = (index: number, line: number) => line === 2 || (line === 0 ? rows[index].spend?.smart : rows[index].spend?.protective) != null;
  return (
    <>
      <table className="crm-m-table is-ads" data-ad-spend>
        <thead><tr><th>Канал</th><th>Потрачено</th><th>Заявки</th><th>Цена заявки</th></tr></thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={row.channel} data-channel={row.channel}>
              <th scope="row">{row.label}{row.spend?.through ? <small> по {dayText(row.spend.through)}</small> : null}</th>
              <td>{row.spend ? money(shown[index]) : "—"}</td>
              <td>{row.leads}</td>
              <td>{orDash(row.costPerLead)}</td>
            </tr>
          ))}
          {total ? <tr className="is-total"><th scope="row">Всего</th><td>{money(total.spend)}</td><td>{total.leads}</td><td>{orDash(total.costPerLead)}</td></tr> : null}
        </tbody>
      </table>
      {columns.some(Boolean) ? (
        <>
          <h3 className="crm-m-sub">По направлениям</h3>
          <table className="crm-m-table is-ads" data-ad-directions>
            <thead><tr><th>Плёнка</th>{rows.map((row) => <th key={row.channel}>{row.label}</th>)}{all ? <th>Всего</th> : null}</tr></thead>
            <tbody>
              {["Смарт", "Защитная", "Остальное"].map((title, line) => (
                <tr key={title}>
                  <th scope="row">{title}</th>
                  {columns.map((column, index) => <td key={rows[index].channel}>{written(index, line) ? orDash(column?.[line]) : "—"}</td>)}
                  {all ? <td>{money(columns.reduce((result, column) => result + (column?.[line] ?? 0), 0))}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : null}
    </>
  );
}

function AdSpendForm({ report, monthName, onClose, onSaved }: { report: AdSpendReport; monthName: string; onClose: () => void; onSaved: () => Promise<void> }) {
  const id = useId();
  const { month, today } = report;
  const fieldsOf = (channel: AdChannelId) => {
    const spend = report.rows.find((row) => row.channel === channel)?.spend ?? null;
    // The running month is not over: the figure of today covers the days up to today.
    const through = spend ? spend.through : today.slice(0, 7) === month ? today : null;
    return { total: typed(spend?.total), smart: typed(spend?.smart), protective: typed(spend?.protective), through: through ?? "" };
  };
  const first = report.rows.find((row) => !row.spend)?.channel ?? report.rows[0].channel;
  const [channel, setChannel] = useState<AdChannelId>(first);
  const [fields, setFields] = useState(() => fieldsOf(first));
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");

  const sums = { total: parseAmount(fields.total), smart: parseAmount(fields.smart), protective: parseAmount(fields.protective) };
  const rest = sums.total != null && (sums.smart != null || sums.protective != null) ? Math.round((sums.total - (sums.smart ?? 0) - (sums.protective ?? 0)) * 100) / 100 : null;
  const removing = sums.total === null && Boolean(report.rows.find((row) => row.channel === channel)?.spend);

  const set = (key: keyof typeof fields, value: string) => { setProblem(""); setFields((current) => ({ ...current, [key]: value })); };
  const choose = (next: AdChannelId) => { setProblem(""); setChannel(next); setFields(fieldsOf(next)); };

  async function save(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    if (Object.values(sums).includes(undefined)) return setProblem("Сумма указана неверно. Пример: 1250,40.");
    if (sums.total === null && !removing) return setProblem("Впиши, сколько потрачено всего.");
    setSaving(true);
    setProblem("");
    try {
      const response = await fetch("/api/v1/crm-ui/ad-spend", {
        method: "PUT",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel, month, ...sums, through: fields.through || null }),
      });
      if (response.status === 401) { window.location.href = "/login"; return; }
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
        setProblem(body?.errors?.[0]?.message || "Не удалось сохранить. Попробуй ещё раз.");
        return;
      }
      await onSaved();
    } catch {
      setProblem("Нет связи. Проверь интернет и сохрани ещё раз.");
    } finally {
      setSaving(false);
    }
  }

  const amount = (key: "total" | "smart" | "protective", label: string) => (
    <label className="crm-m-field" htmlFor={`${id}-${key}`}>
      <span>{label}</span>
      <input id={`${id}-${key}`} name={key} type="text" inputMode="decimal" autoComplete="off" placeholder="$0,00" value={fields[key]} onChange={(event) => set(key, event.target.value)} />
    </label>
  );
  return (
    <form className="crm-m-form" aria-label={`Расход на рекламу, ${monthName}`} onSubmit={save}>
      <Segments label="Канал" items={CHANNELS} value={channel} onChange={choose} />
      <div className="crm-m-fields">
        {amount("total", "Потрачено всего")}
        <label className="crm-m-field" htmlFor={`${id}-through`}>
          <span>По какое число</span>
          <input id={`${id}-through`} name="through" type="date" min={`${month}-01`} max={lastDayOf(month)} value={fields.through} onChange={(event) => set("through", event.target.value)} />
        </label>
        {amount("smart", "Из них смарт")}
        {amount("protective", "Из них защитная")}
      </div>
      {rest != null ? <p className={rest < 0 ? "crm-m-note is-bad" : "crm-m-note"} data-ad-rest>{rest < 0 ? "Смарт и защитная вместе больше, чем потрачено всего." : `Остальное: ${moneyExact(rest)}`}</p> : null}
      {!fields.through ? <p className="crm-m-note">Число пустое: сумма за весь месяц.</p> : null}
      {problem ? <p className="crm-m-note is-bad" role="alert">{problem}</p> : null}
      <div className="crm-m-form-acts">
        <button type="submit" className="crm-m-act" disabled={saving}>{saving ? "Сохраняю…" : removing ? "Убрать запись" : "Сохранить"}</button>
        <button type="button" className="crm-m-ghost" disabled={saving} onClick={onClose}>Отмена</button>
      </div>
    </form>
  );
}
