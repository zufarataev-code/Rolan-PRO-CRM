"use client";
import { useState } from "react";
import { weeklyCashPlan, type WeeklyCashPlan } from "@/features/bank/weekly-cash-plan";

const fields: { key: keyof WeeklyCashPlan; label: string; hint: string }[] = [
  { key: "availableCash", label: "Доступные деньги, USD", hint: "Сверенный остаток всех уникальных рабочих счетов на сегодня; без кредитных лимитов, ожидаемых платежей и повторного BMO. Включите уже отложенный налоговый резерв, если он в этих счетах." },
  { key: "pendingDebitNotInAvailable", label: "Ожидаемые списания, ещё не учтённые в доступном остатке", hint: "Не дублируйте удержанные банком суммы или обязательства ниже." },
  { key: "obligations14Days", label: "Неоплаченные обязательства ближайших 14 дней", hint: "Зарплаты, аренда, поставщики, реклама, кредиты и другие платежи; без уже списанных сумм и налога ниже." },
  { key: "taxTarget", label: "Общая налоговая цель за период (по данным бухгалтера)", hint: "Включает уже уплаченные суммы этого же периода; не оценка налога по проектам." },
  { key: "taxesPaid", label: "Фактически уплачено налогов за этот же период", hint: "Только проведённые платежи." },
  { key: "taxCashReserved", label: "Налоговые деньги, уже отложенные внутри доступного остатка", hint: "Не списано и не оплачено государству." },
  { key: "buffer", label: "Операционная подушка", hint: "Отдельно от обязательств и налогов." },
];
const dollars = (value: number) => value.toLocaleString("en-US", { style: "currency", currency: "USD" });

export default function WeeklyPlan() {
  const [values, setValues] = useState<Partial<Record<keyof WeeklyCashPlan, string>>>({});
  const [verified, setVerified] = useState(false);
  const input = Object.fromEntries(fields.map(({key}) => {
    const raw = values[key]?.trim();
    return [key, raw && /^\d+(\.\d{1,2})?$/.test(raw) ? Number(raw) : null];
  })) as WeeklyCashPlan;
  const plan = weeklyCashPlan(input, verified);
  return <section className="rounded-xl border p-4">
    <h2 className="font-semibold">Еженедельный план: деньги владельцу, налоги, накопления</h2>
    <p className="mt-2">Не бухгалтерская проводка. Заполните проверенные данные: банк, календарь обязательств и подтверждённая бухгалтером налоговая цель. Неизвестные суммы оставьте пустыми; ноль вводите только если он подтверждён. Расчёт только на этой странице, пока не сохраняется.</p>
    <div className="mt-3 grid gap-3">{fields.map(field => <label key={field.key} className="grid gap-1">
      <span>{field.label}</span><input className="rounded border p-2" type="text" inputMode="decimal" value={values[field.key] ?? ""} onChange={event => {setValues(previous => ({...previous,[field.key]:event.target.value})); setVerified(false);}} />
      <small>{field.hint}</small>
    </label>)}</div>
    <label className="mt-3 flex items-start gap-2"><input type="checkbox" checked={verified} onChange={event => setVerified(event.target.checked)} />
      <span>Я сверил остатки сегодня в банке, исключил дубли, проверил все обязательства, налоговый период и цель у бухгалтера. Данные не пересекаются.</span></label>
    {plan ? <div className="mt-4 grid gap-2" aria-live="polite">
      <p>Расчётный лимит денежной выплаты владельцу: <strong>{dollars(plan.headroom)}</strong></p>
      <p>Дополнительно отложить на налоги: <strong>{dollars(plan.additionalTax)}</strong></p>
      <p>Защитить налоговый резерв всего: {dollars(plan.protectedTax)} · операционная подушка: {dollars(input.buffer!)}</p>
      {!!plan.shortfall && <p>Недостаток средств для всех резервов и обязательств: {dollars(plan.shortfall)}</p>}
      <p>Это условный кассовый план, не налоговое назначение и не разрешение на вывод. Способ выплаты владельцу подтверждает бухгалтер.</p>
    </div> : <p className="mt-4" aria-live="polite">Лимит выплаты и налоговый резерв: недостаточно подтверждённых данных.</p>}
  </section>;
}
