"use client";
import { useState } from "react";
import { moneyExact } from "@/features/crm-shell/format";
import { MoneyChip } from "@/features/crm-shell/money-ui";
import { DELIVERY_CONFIRMATION, type DeliveryDay, type DeliveryAmounts } from "./evidence";

type Preview = { revision: number; token: string; start: string; end: string; additions: number; duplicate: number; totals: DeliveryAmounts; days: DeliveryDay[] };
const ENDPOINT = "/api/v1/crm-ui/advertising-delivery";
const fmtCents = (cents: number) => moneyExact(cents / 100);

/** Owner-only panel. Input is not certified until the explicit, revision-bound preview is approved. */
export function AdvertisingDeliveryImport({ onSaved }: { onSaved: () => void }) {
  const [source,setSource] = useState("");
  const [preview,setPreview] = useState<Preview | null>(null);
  const [confirmed,setConfirmed] = useState(false);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState("");
  const [failed,setFailed] = useState(false);
  const replace = (value: string) => { setSource(value); setConfirmed(false); setPreview(null); setMessage(""); };
  const submit = async (apply: boolean) => {
    if (busy || (apply && (!preview || !confirmed))) return;
    setBusy(true); setMessage(""); setFailed(false);
    if (!apply) { setPreview(null); setConfirmed(false); }
    try {
      const data = JSON.parse(source);
      const response = await fetch(ENDPOINT, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: apply ? "apply" : "preview", export: data,
          ...(apply && preview ? { revision: preview.revision, token: preview.token, confirmation: DELIVERY_CONFIRMATION } : {}) }),
      });
      const body = await response.json();
      if (!response.ok || !body?.data) throw new Error(body?.errors?.[0]?.message || "Не удалось обработать выгрузку.");
      if (apply) {
        setMessage(body.data.created ? "Расходы подтверждены: " + body.data.created + " дней." : "Эти дни уже подтверждены, дублей нет.");
        setPreview(null); setConfirmed(false); setSource(""); onSaved();
      } else {
        setPreview(body.data as Preview);
      }
    } catch (error) {
      setFailed(true);
      setMessage(error instanceof SyntaxError ? "Не удалось прочитать JSON. Проверьте формат." : error instanceof Error ? error.message : "Не удалось проверить выгрузку.");
      setPreview(null); setConfirmed(false);
    } finally { setBusy(false); }
  };
  return <details className="crm-m-note" data-owner-advertising-import>
    <summary className="crm-m-more">Подтвердить фактические расходы Google и Meta</summary>
    <p>Используйте отчёты по дневному расходу из всех рекламных аккаунтов (не чеки оплаты). UTC-8/UTC-7 по Лос-Анджелесу, USD, закрытые дни. Даже ноль указывается явно из отчёта. Выгрузки сохраняются как доказательства расхода, не как банковские операции.</p>
    <p>Формат JSON: sourceKind = official_daily_delivery_export; start, end (конец не включается), currency = USD, timeZone = America/Los_Angeles, allAccountsIncluded = true; accounts: массив с platform (google или meta), accountId, sourceRef (имя/номер отчёта), currency, timeZone, rows: массив date и cents (целые центы). Все даты должны присутствовать в каждом аккаунте.</p>
    <div className="grid gap-2 mt-2 min-w-0">
      <label className="font-semibold" htmlFor="advertising-delivery-file">Выбрать JSON (до 1 МБ)</label>
      <input id="advertising-delivery-file" type="file" className="w-full min-w-0" accept=".json,application/json" disabled={busy}
        onChange={async e => { const file = e.currentTarget.files?.[0]; if (!file) return; if (file.size > 1_000_000) { replace(""); setFailed(true); setMessage("Файл превышает 1 МБ."); return; } try { replace(await file.text()); } catch { replace(""); setFailed(true); setMessage("Не удалось прочитать файл."); } }} />
      <label className="font-semibold" htmlFor="advertising-delivery-source">Или вставить JSON</label>
      <textarea id="advertising-delivery-source" rows={5} maxLength={1_000_000} disabled={busy} className="w-full min-w-0 rounded-lg border p-2"
        style={{ background: "var(--m-cell)", color: "var(--m-ink)", borderColor:"var(--m-line)" }}
        value={source} onChange={e => replace(e.target.value)} />
      <button type="button" className="crm-m-act justify-self-start" disabled={busy || !source.trim()} onClick={() => void submit(false)}>Проверить выгрузку</button>
    </div>
    {preview && <div className="grid gap-2 mt-2 min-w-0" data-advertising-preview>
      <p><MoneyChip>{preview.additions} новых дней</MoneyChip> <MoneyChip tone="info">{preview.duplicate} уже подтверждены</MoneyChip></p>
      <p>Период: {preview.start} — {preview.end} (не включается). Google {moneyExact(preview.totals.google)}, Meta {moneyExact(preview.totals.meta)}. Всего {moneyExact(preview.totals.total)}.</p>
      <details><summary>Все аккаунты и исходные отчёты</summary>
        <ul className="crm-m-rows">{(preview.days[0]?.accounts ?? []).map(account => <li key={account.platform+account.accountId} className="py-1 break-all">{account.platform === "google" ? "Google" : "Meta"} · {account.accountId} · {account.sourceRef}</li>)}</ul>
      </details>
      <details><summary>Расход по дням и аккаунтам</summary>
        <div className="crm-m-scroll"><table className="crm-m-table"><thead><tr><th>Дата</th><th>Аккаунт</th><th>Расход</th></tr></thead><tbody>
        {preview.days.flatMap(day => day.accounts.map(account => <tr key={day.date+account.platform+account.accountId}><td>{day.date}</td><td>{account.platform === "google" ? "Google" : "Meta"} · {account.accountId}</td><td>{fmtCents(account.cents)}</td></tr>))}
        </tbody></table></div>
      </details>
      <label className="flex items-start gap-2"><input className="mt-1" type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)} />
        <span>Я сверил этот расход по официальным отчётам обоих каналов, все рекламные аккаунты и каждый день, включая нулевые. Валюта USD, даты Лос-Анджелеса.</span>
      </label>
      <button type="button" className="crm-m-act justify-self-start" disabled={busy || !confirmed} onClick={() => void submit(true)}>Подтвердить расходы</button>
    </div>}
    {message && <p role={failed ? "alert" : "status"} className="crm-m-note">{message}</p>}
  </details>;
}
