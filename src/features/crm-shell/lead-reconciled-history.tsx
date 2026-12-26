"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { dateTime } from "./format";
import { TINTWIZ_STAGE_LABEL, summarizeHistoricalTouches, type LeadHistorySnapshot, type HistoricalTouch } from "@/features/sales/lead-reconciliation-core";

const CHANNEL: Record<HistoricalTouch["channel"], string> = {
  zadarma_recording: "Zadarma · запись звонка",
  callrail: "CallRail",
  email: "Письмо",
  sms: "SMS",
  whatsapp: "WhatsApp",
};
const DECISION: Record<LeadHistorySnapshot["decision"], string> = {
  review: "Требует проверки",
  attempt_observed: "Попытка контакта найдена",
  response_observed: "Сообщение от клиента найдено",
  declined: "Зафиксирован отказ",
  no_evidence: "Касания не найдены",
};
function fmt(t: HistoricalTouch | null) {
  return t ? `${dateTime(t.at)} · ${CHANNEL[t.channel]}` : "Нет подтверждения";
}

/** Historical next action is a recommendation, not a scheduled call or automated workflow. */
export function LeadReconciledHistory({ snapshot }: { snapshot: LeadHistorySnapshot }) {
  const info = summarizeHistoricalTouches(snapshot);
  return (
    <section className="rp-crm-surface mt-2 rounded-lg border p-2.5 text-xs" aria-label="Историческая сверка касаний">
      <div className="flex flex-wrap items-baseline justify-between gap-1">
        <b>Сверка истории · {DECISION[snapshot.decision]}</b>
        <span className="text-muted-foreground">На {dateTime(snapshot.checked_at)}</span>
      </div>
      {snapshot.tintwiz_stage ? <div className="mt-2 rounded-md border px-2 py-1" aria-label="Исторический этап TintWiz">
        <b>TintWiz: {TINTWIZ_STAGE_LABEL[snapshot.tintwiz_stage.stage]}</b>
        <p className="text-muted-foreground break-words">{snapshot.tintwiz_stage.project_ref} · совпал контакт, связь конкретного объекта требует проверки.</p>
      </div> : null}
      {snapshot.decision_detail ? <p className="mt-1 break-words">{snapshot.decision_detail}</p> : null}
      <dl className="mt-2 grid gap-1 sm:grid-cols-[auto_1fr]">
        <dt className="text-muted-foreground">Первое найденное касание</dt><dd>{fmt(info.first_observed)}</dd>
        <dt className="text-muted-foreground">Первое исходящее</dt><dd>{fmt(info.first_outreach)}</dd>
        <dt className="text-muted-foreground">Первый найденный звонок</dt><dd>{fmt(info.first_call)}</dd>
        <dt className="text-muted-foreground">Первое исходящее письмо</dt><dd>{fmt(info.first_email)}</dd>
        <dt className="text-muted-foreground">Последнее входящее сообщение</dt><dd>{fmt(info.last_reply)}</dd>
      </dl>
      {info.last_reply?.detail ? <p className="mt-1 break-words">{info.last_reply.detail}</p> : null}
      <p className="mt-2 font-medium">Следующий шаг (рекомендация): {snapshot.next_action}{snapshot.next_touch_at ? ` · ${dateTime(snapshot.next_touch_at)}` : ""}</p>
      <p className="text-muted-foreground mt-1">Сверка не меняет рабочий этап, не подтверждает продажу и не запускает отправку. Даты — найденные, а не гарантия первого касания.</p>
      <details className="mt-2">
        <summary className="cursor-pointer font-medium">Хронология · {snapshot.events.length}</summary>
        <ol className="mt-1 grid gap-2">
          {snapshot.events.map((event, index) => (
            <li key={index} className="border-t pt-1 break-words">
              <b>{fmt(event)} · {event.direction === "out" ? "исходящее" : event.direction === "in" ? "входящее" : "направление не проверено"}</b>
              {event.detail ? <p>{event.detail}</p> : null}
            </li>
          ))}
        </ol>
      </details>
    </section>
  );
}

type CountKey = "ready" | "unmatched" | "ambiguous" | "duplicate" | "stale" | "already";
type Preview = { token: string; counts: Record<CountKey, number>; rows: { row: number; state: CountKey }[] };
const countLabels: Record<CountKey, string> = {
  ready: "готово", unmatched: "нет точного совпадения", ambiguous: "несколько совпадений", duplicate: "повтор в файле", stale: "история уже новее", already: "уже записано",
};

export function LeadHistoryImport({ onSaved }: { onSaved: () => void }) {
  const [rows, setRows] = useState<unknown[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState("");
  async function read(file?: File) {
    setRows(null); setPreview(null); setError(""); setResult("");
    if (!file) return;
    if (file.size > 1_500_000) { setError("Файл превышает 1,5 МБ."); return; }
    try {
      const value = JSON.parse(await file.text());
      if (!Array.isArray(value) || !value.length || value.length > 200) throw new Error();
      setRows(value);
    } catch { setError("Нужен JSON-массив из 1–200 строк сверки."); }
  }
  async function send(action: "preview" | "apply") {
    if (!rows || (action === "apply" && !preview)) return;
    setBusy(true); setError(""); setResult("");
    try {
      const response = await fetch("/api/v1/leads/history-reconciliation", {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, rows, ...(action === "apply" ? { token: preview!.token } : {}) }),
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.errors?.[0]?.message ?? "Не удалось сохранить сверку.");
      if (action === "preview") setPreview(json.data as Preview);
      else { setResult(`Записано историй: ${json.data.created}. Этапы, SMS и платежи не изменены.`); setPreview(null); onSaved(); }
    } catch (error) { setError(error instanceof Error ? error.message : "Сервер не ответил."); setPreview(null); }
    finally { setBusy(false); }
  }
  return (
    <details className="rp-crm-surface mb-3 rounded-xl border px-3 py-2 text-sm">
      <summary className="cursor-pointer font-semibold">Восстановить историю касаний · только владелец</summary>
      <p className="text-muted-foreground mt-2 text-xs">Импортирует подтверждённые исторические факты. Не меняет этапы, не создаёт проекты, не запускает звонки, SMS или рекламные события.</p>
      <label className="mt-2 block text-xs font-medium">Файл сверки (JSON, до 200 строк)
        <input type="file" accept=".json,application/json" disabled={busy} className="mt-1 block w-full text-xs" onChange={e => void read(e.target.files?.[0])} />
      </label>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" disabled={!rows || busy} onClick={() => void send("preview")}>Предпросмотр{rows ? ` (${rows.length})` : ""}</Button>
        {preview && preview.counts.ready > 0 ? <Button type="button" size="sm" disabled={busy} onClick={() => void send("apply")}>Записать {preview.counts.ready} историй</Button> : null}
      </div>
      {preview ? <div className="mt-2 text-xs">
        <p>{Object.entries(preview.counts).map(([key, n]) => `${countLabels[key as CountKey]}: ${n}`).join(" · ")}</p>
        {preview.rows.filter(row => !["ready", "already"].includes(row.state)).map(row => <p key={row.row}>Строка {row.row}: {countLabels[row.state]}</p>)}
      </div> : null}
      {error ? <p role="alert" className="mt-2 text-destructive text-xs">{error}</p> : null}
      {result ? <p role="status" className="mt-2 text-xs font-medium">{result}</p> : null}
    </details>
  );
}
