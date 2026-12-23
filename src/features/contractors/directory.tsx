"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MessageCircleIcon, PencilIcon, PhoneIcon, Trash2Icon } from "lucide-react";

import { useCrmSearchQuery } from "@/features/crm-shell/top-bar";
import { LoadError, LoadingBlock, PageHeader, Pill } from "@/features/crm-shell/ui";
import { useCrmData } from "@/features/crm-shell/use-crm-data";
import {
  CONTRACTOR_TRADES,
  contractorMatches,
  contractorTrade,
  contractorTradeCounts,
  parseContractorList,
  type ContractorInput,
  type ContractorRow,
} from "@/features/contractors/model";

/**
 * «Подрядчики» — справочник субподрядчиков и организаций, которые оказывают услуги:
 * маляры, электрики, сантехники, хендимены, субподрядные компании.
 * Владелец, 17.12.2026: «специально, где бы я мог бы информацию брать».
 */

const EMPTY: ContractorInput = { name: "", company: "", trades: [], phone: "", email: "", area: "", source: "", notes: "", verified: false, active: true };
const FIELD = "bg-background h-11 rounded-lg border px-3 text-base";

function digits(phone: string) {
  const only = phone.replace(/\D/g, "");
  return only.length === 10 ? `1${only}` : only;
}

async function send(path: string, method: string, body?: unknown) {
  try {
    const response = await fetch(path, {
      method,
      credentials: "include",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
    if (!response.ok) return json?.errors?.[0]?.message || "Не удалось сохранить.";
    return "";
  } catch {
    return "Сервер не ответил. Проверьте связь и попробуйте ещё раз.";
  }
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return createPortal(
    <div className="crm-contractor-dialog fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4" onClick={onClose}>
      <div className="bg-card text-foreground grid w-full max-w-lg gap-3 rounded-xl border p-4 shadow-xl" onClick={(event) => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button type="button" className="min-h-10 px-2 text-sm" onClick={onClose}>
            Закрыть
          </button>
        </div>
        {children}
      </div>
    </div>,
    // Inside the CRM shell, so the dialog keeps the CRM colours (--card, --primary live on .rp-crm).
    document.querySelector(".rp-crm") ?? document.body,
  );
}

function TradeChip({ code, on, onClick, count }: { code: string; on: boolean; onClick: () => void; count?: number }) {
  const trade = contractorTrade(code);
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm"
      style={on ? { borderColor: trade.color, background: `${trade.color}1f` } : undefined}
    >
      <span className="inline-block size-2.5 rounded-full" style={{ background: trade.color }} />
      {trade.label}
      {count !== undefined ? <span className="text-muted-foreground">{count}</span> : null}
    </button>
  );
}

function ContractorForm({ initial, hired, onSaved, onClose }: { initial: ContractorRow | null; hired?: boolean; onSaved: () => void; onClose: () => void }) {
  const [form, setForm] = useState<ContractorInput>(initial ? { ...initial } : EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof ContractorInput>(key: K, value: ContractorInput[K]) => setForm((current) => ({ ...current, [key]: value }));
  const toggleTrade = (code: string) => set("trades", form.trades.includes(code) ? form.trades.filter((item) => item !== code) : [...form.trades, code]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const message = initial ? await send(`/api/v1/contractors/${initial.id}`, "PATCH", form) : await send("/api/v1/contractors", "POST", form);
    setBusy(false);
    if (message) return setError(message);
    onSaved();
    onClose();
  };

  return (
    <Dialog title={initial ? "Подрядчик" : hired ? "Новый наёмный" : "Новый подрядчик"} onClose={onClose}>
      <form className="grid gap-3" onSubmit={(event) => void submit(event)}>
        <label className="grid gap-1 text-sm font-medium">
          Имя
          <input value={form.name} onChange={(event) => set("name", event.target.value)} className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Компания
          <input value={form.company} onChange={(event) => set("company", event.target.value)} className={FIELD} />
        </label>
        <div className="grid gap-1 text-sm font-medium">
          Специальность
          <div className="flex flex-wrap gap-1.5">
            {CONTRACTOR_TRADES.map((trade) => (
              <TradeChip key={trade.code} code={trade.code} on={form.trades.includes(trade.code)} onClick={() => toggleTrade(trade.code)} />
            ))}
          </div>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm font-medium">
            Телефон
            <input value={form.phone} onChange={(event) => set("phone", event.target.value)} inputMode="tel" className={FIELD} />
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Почта (необязательно)
            <input value={form.email} onChange={(event) => set("email", event.target.value)} type="email" className={FIELD} />
          </label>
        </div>
        <label className="grid gap-1 text-sm font-medium">
          Район работы
          <input value={form.area} onChange={(event) => set("area", event.target.value)} placeholder="Например, Сан-Фернандо Вэлли" className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Откуда контакт
          <input value={form.source} onChange={(event) => set("source", event.target.value)} placeholder="Ссылка на пост или кто посоветовал" className={FIELD} />
        </label>
        <label className="grid gap-1 text-sm font-medium">
          Заметка
          <textarea value={form.notes} onChange={(event) => set("notes", event.target.value)} rows={3} className="bg-background rounded-lg border px-3 py-2 text-base" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.verified} onChange={(event) => set("verified", event.target.checked)} className="size-4" />
          Проверен: созвонились, контакт рабочий
        </label>
        {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}
        <button type="submit" disabled={busy} className="bg-primary text-primary-foreground min-h-11 rounded-lg text-sm font-semibold disabled:opacity-60">
          {busy ? "Сохраняю…" : "Сохранить"}
        </button>
      </form>
    </Dialog>
  );
}

function PasteList({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rows = useMemo(() => parseContractorList(pasted), [pasted]);

  const submit = async () => {
    if (!rows.length) return;
    setBusy(true);
    setError("");
    const message = await send("/api/v1/contractors", "POST", { items: rows });
    setBusy(false);
    if (message) return setError(message);
    onSaved();
    onClose();
  };

  return (
    <Dialog title="Вставить списком" onClose={onClose}>
      <p className="text-muted-foreground text-sm">
        Один подрядчик на строку, части через «;». Телефон и ссылку CRM найдёт сама. Все из списка попадут как «не проверен».
      </p>
      <p className="bg-muted rounded-lg px-3 py-2 font-mono text-xs">Имя; маляр, гипсокартон; (818) 000-0000; район; заметка</p>
      <textarea value={pasted} onChange={(event) => setPasted(event.target.value)} rows={8} className="bg-background rounded-lg border px-3 py-2 text-base" placeholder="Вставьте список сюда" />
      {rows.length ? (
        <ul className="grid max-h-48 gap-1 overflow-y-auto text-sm">
          {rows.map((row, index) => (
            <li key={index} className="flex flex-wrap gap-x-2">
              <b>{row.name}</b>
              <span className="text-muted-foreground">{row.trades.map((code) => contractorTrade(code).label).join(", ")}</span>
              <span>{row.phone}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}
      <button type="button" disabled={busy || !rows.length} onClick={() => void submit()} className="bg-primary text-primary-foreground min-h-11 rounded-lg text-sm font-semibold disabled:opacity-60">
        {busy ? "Добавляю…" : rows.length ? `Добавить ${rows.length}` : "Добавить"}
      </button>
    </Dialog>
  );
}

type ContractorWork = { date: string; project: string; service: string; amount: number; paid: boolean; miles: number | null };
type ContractorReport = { start: string; end: string; works: ContractorWork[]; paid: number; owed: number; total: number };

function money(value: number) {
  return `$${value.toFixed(2)}`;
}

function ContractorWorks({ row, onClose }: { row: ContractorRow; onClose: () => void }) {
  const [period, setPeriod] = useState<"week" | "month">("week");
  const [shift, setShift] = useState(0);
  const [report, setReport] = useState<ContractorReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    setReport(null);
    setError("");
    fetch(`/api/v1/contractors/${row.id}/analytics?period=${period}&shift=${shift}`, { credentials: "same-origin", cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json().catch(() => null)) as { data?: ContractorReport; errors?: { message?: string }[] } | null;
        if (stop) return;
        if (!response.ok || !body?.data) setError(body?.errors?.[0]?.message || "Не удалось загрузить работы.");
        else setReport(body.data);
      })
      .catch(() => {
        if (!stop) setError("Сервер не ответил.");
      });
    return () => {
      stop = true;
    };
  }, [row.id, period, shift]);

  return (
    <Dialog title={`Работы · ${row.name || row.company}`} onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="min-h-10 rounded-lg border px-3 text-sm" onClick={() => setShift((value) => value - 1)}>
          ←
        </button>
        <button type="button" className={`min-h-10 rounded-lg border px-3 text-sm ${period === "week" ? "border-primary bg-primary/10" : ""}`} onClick={() => { setPeriod("week"); setShift(0); }}>
          Неделя
        </button>
        <button type="button" className={`min-h-10 rounded-lg border px-3 text-sm ${period === "month" ? "border-primary bg-primary/10" : ""}`} onClick={() => { setPeriod("month"); setShift(0); }}>
          Месяц
        </button>
        <button type="button" className="min-h-10 rounded-lg border px-3 text-sm" onClick={() => setShift((value) => value + 1)}>
          →
        </button>
      </div>
      {report ? <p className="text-sm">{report.start} — {report.end}</p> : null}
      {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}
      {report ? (
        <>
          <p className="text-sm">
            Всего {money(report.total)} · выплачено {money(report.paid)} · должны {money(report.owed)}
          </p>
          {report.works.length ? (
            <ul className="grid max-h-80 gap-2 overflow-y-auto text-sm">
              {report.works.map((work, index) => (
                <li key={`${work.date}-${work.project}-${index}`} className="rounded-lg border px-3 py-2">
                  <b>{work.date}</b> · {work.project} · {work.service}
                  <div>
                    {money(work.amount)} · {work.paid ? "выплачено" : "должны"}
                    {work.miles ? ` · ${work.miles} миль` : ""}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground text-sm">За этот период работ нет.</p>
          )}
          <p className="text-muted-foreground text-xs">Оплата наёмного — расход услуги, не штатная зарплата.</p>
        </>
      ) : !error ? (
        <p className="text-sm">Загружаю…</p>
      ) : null}
    </Dialog>
  );
}

function rateLabel(rate: number | null) {
  return rate == null ? "по услуге проекта" : `$${rate}`;
}

function ContractorCard({ row, offstaff, onEdit, onRemove, onWorks, onArchive }: { row: ContractorRow; offstaff?: boolean; onEdit: () => void; onRemove: () => void; onWorks: () => void; onArchive?: () => void }) {
  const phone = digits(row.phone);
  const title = row.name || row.company;
  return (
    <article className="rp-crm-surface grid content-start gap-2 rounded-xl border p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{title}</h3>
          {row.name && row.company ? <p className="text-muted-foreground truncate text-sm">{row.company}</p> : null}
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          {offstaff ? <Pill tone={row.active ? "ok" : "warn"}>{row.active ? "активен" : "в архиве"}</Pill> : null}
          {row.verified ? <Pill tone="ok">проверен</Pill> : <Pill tone="warn">не проверен</Pill>}
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        {row.trades.map((code) => {
          const trade = contractorTrade(code);
          return (
            <span key={code} className="rounded-full px-2 py-0.5 text-xs font-medium" style={{ background: `${trade.color}22`, color: trade.color }}>
              {trade.label}
            </span>
          );
        })}
      </div>
      {offstaff ? <p className="text-sm">Ставка: {rateLabel(row.lastRate)}</p> : null}
      {row.phone ? (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <a href={`tel:+${phone}`} className="inline-flex min-h-9 items-center gap-1 font-medium underline-offset-2 hover:underline">
            <PhoneIcon className="size-4" /> {row.phone}
          </a>
          {phone.length >= 11 ? (
            <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" className="text-muted-foreground inline-flex min-h-9 items-center gap-1 hover:underline">
              <MessageCircleIcon className="size-4" /> WhatsApp
            </a>
          ) : null}
        </div>
      ) : null}
      {row.email ? (
        <a href={`mailto:${row.email}`} className="truncate text-sm hover:underline">
          {row.email}
        </a>
      ) : null}
      {row.area ? <p className="text-sm">📍 {row.area}</p> : null}
      {row.notes ? <p className="text-muted-foreground text-sm whitespace-pre-line">{row.notes}</p> : null}
      {row.source ? (
        /^https?:\/\//i.test(row.source) ? (
          <a href={row.source} target="_blank" rel="noreferrer" className="text-muted-foreground truncate text-xs hover:underline">
            Источник: ссылка
          </a>
        ) : (
          <p className="text-muted-foreground text-xs">Источник: {row.source}</p>
        )
      ) : null}
      <div className="mt-1 flex flex-wrap gap-2">
        <button type="button" onClick={onWorks} className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border px-3 text-sm">
          Работы
        </button>
        <button type="button" onClick={onEdit} className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border px-3 text-sm">
          <PencilIcon className="size-4" /> Изменить
        </button>
        {offstaff && onArchive ? (
          <button type="button" onClick={onArchive} className="inline-flex min-h-9 items-center whitespace-nowrap rounded-lg border px-3 text-sm">
            {row.active ? "В архив" : "Вернуть"}
          </button>
        ) : null}
        <button type="button" onClick={onRemove} className="text-muted-foreground inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border px-3 text-sm">
          <Trash2Icon className="size-4" /> Удалить
        </button>
      </div>
    </article>
  );
}

export function ContractorsDirectory({ offstaff = false }: { offstaff?: boolean }) {
  const { data, error, loading, reload } = useCrmData<{ items: ContractorRow[] }>("/api/v1/contractors");
  const [query] = useCrmSearchQuery();
  const [trade, setTrade] = useState("all");
  const [editing, setEditing] = useState<ContractorRow | "new" | "hired" | null>(null);
  const [pasting, setPasting] = useState(false);
  const [works, setWorks] = useState<ContractorRow | null>(null);
  const [actionError, setActionError] = useState("");
  const [showArchived, setShowArchived] = useState(false);

  useEffect(() => {
    const fromLink = new URLSearchParams(window.location.search).get("trade");
    if (fromLink && CONTRACTOR_TRADES.some((item) => item.code === fromLink)) setTrade(fromLink);
  }, []);

  const rows = useMemo(() => data?.items ?? [], [data]);
  const counts = useMemo(() => contractorTradeCounts(rows), [rows]);
  const shown = useMemo(() => rows.filter((row) => (offstaff && !showArchived ? row.active !== false : true) && contractorMatches(row, query, trade)), [rows, query, trade, offstaff, showArchived]);

  const remove = async (row: ContractorRow) => {
    if (!window.confirm(`Удалить «${row.name || row.company}» из справочника?`)) return;
    const message = await send(`/api/v1/contractors/${row.id}`, "DELETE");
    setActionError(message);
    if (!message) reload();
  };

  const archive = async (row: ContractorRow) => {
    const message = await send(`/api/v1/contractors/${row.id}`, "PATCH", { ...row, active: !row.active });
    setActionError(message);
    if (!message) reload();
  };

  return (
    <div className="grid gap-4">
      {offstaff ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">Тот же справочник, что в «Подрядчики». Архив не удаляет человека.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={`min-h-10 rounded-lg border px-3 text-sm ${showArchived ? "border-primary bg-primary/10" : ""}`} onClick={() => setShowArchived((value) => !value)}>
              {showArchived ? "Скрыть архив" : "Показать архив"}
            </button>
            <button type="button" className="rp-create" onClick={() => setEditing("new")}>
              + Внештатный
            </button>
          </div>
        </div>
      ) : (
        <PageHeader title="Подрядчики" loading={loading} onReload={reload}>
          <button type="button" className="rp-create" onClick={() => setEditing("new")}>
            + Подрядчик
          </button>
        </PageHeader>
      )}
      <LoadError message={error || actionError} />
      <p className="crm-contractors-lead text-sm">Поставщики услуг: маляры, электрики, сантехники, хендимены и субподрядные компании. Человека из этого списка можно поставить на работу рядом со штатными. Оплата остаётся по услуге проекта, не в штатной зарплате. Звоните с карточки, отмечайте, кто проверен.</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="crm-contractors-hired inline-flex min-h-11 w-fit items-center rounded-lg border px-3 text-sm" onClick={() => setPasting(true)}>
          Вставить списком
        </button>
        <button type="button" className="crm-contractors-hired inline-flex min-h-11 w-fit items-center rounded-lg border px-3 text-sm" data-hired-contract onClick={() => setEditing("hired")}>
          + Наёмный на подряд
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setTrade("all")}
          aria-pressed={trade === "all"}
          className={`inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-sm ${trade === "all" ? "border-primary bg-primary/10" : ""}`}
        >
          Все <span className="text-muted-foreground">{rows.length}</span>
        </button>
        {counts.map((item) => (
          <TradeChip key={item.code} code={item.code} count={item.count} on={trade === item.code} onClick={() => setTrade(trade === item.code ? "all" : item.code)} />
        ))}
      </div>
      {loading && !data ? (
        <LoadingBlock />
      ) : shown.length ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {shown.map((row) => (
            <ContractorCard key={row.id} row={row} offstaff={offstaff} onEdit={() => setEditing(row)} onRemove={() => void remove(row)} onWorks={() => setWorks(row)} onArchive={() => void archive(row)} />
          ))}
        </div>
      ) : (
        <p className="rp-crm-surface text-muted-foreground rounded-xl border p-6 text-center text-sm">
          {rows.length ? "По этому фильтру никого нет." : "Справочник пока пуст. Добавьте подрядчика или вставьте список."}
        </p>
      )}
      {editing ? <ContractorForm initial={editing === "new" || editing === "hired" ? null : editing} hired={editing === "hired"} onSaved={reload} onClose={() => setEditing(null)} /> : null}
      {works ? <ContractorWorks row={works} onClose={() => setWorks(null)} /> : null}
      {pasting ? <PasteList onSaved={reload} onClose={() => setPasting(false)} /> : null}
    </div>
  );
}
