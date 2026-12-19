"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PhoneIcon, PlayIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { AddressFields } from "@/features/crm-shell/address-input";
import { joinAddress, splitAddress, type AddressParts } from "@/features/crm-shell/address-suggest";
import { dateTime } from "@/features/crm-shell/format";
import type { LeadCard } from "@/features/crm-shell/leads";
import { leadMeasureGaps } from "@/features/sales/lead-measure-ready";
import type { LeadCallRow } from "@/features/zadarma/lead-calls-core";

export type LeadCallMode = { callback: boolean; extension: string; reason: string };

async function api<T>(path: string, init?: RequestInit): Promise<{ data: T | null; error: string }> {
  try {
    const response = await fetch(path, { credentials: "same-origin", ...init });
    const body = (await response.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
    if (!response.ok || !body?.data) return { data: null, error: body?.errors?.[0]?.message || "Не удалось выполнить действие." };
    return { data: body.data, error: "" };
  } catch {
    return { data: null, error: "Сервер не ответил. Проверьте связь и попробуйте ещё раз." };
  }
}

/**
 * «Позвонить» (Owner, 2026-12-17): one tap on the phone or the computer. With Zadarma the CRM asks Zadarma to
 * ring the manager's Zadarma app, then the client, and the call with its recording lands in the card by itself.
 * Without it the device dials the number (tel:) and the tap is still written to the card.
 */
export function LeadCallButton({ leadId, phone, mode, onCalled }: { leadId: string; phone: string; mode: LeadCallMode | null; onCalled: () => void }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const path = `/api/v1/leads/${encodeURIComponent(leadId)}/call`;

  // The button is a link (tel:), so `disabled` does not stop a second tap: a ref keeps one callback in flight.
  const calling = useRef(false);
  const viaZadarma = async (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (calling.current) return;
    calling.current = true;
    setBusy(true);
    setNote("");
    const { data, error } = await api<{ mode: "callback" | "dial"; message: string; phone?: string }>(path, { method: "POST" }).finally(() => {
      calling.current = false;
      setBusy(false);
    });
    if (data?.mode === "dial") window.location.href = `tel:${data.phone || phone}`;
    setNote(data?.message || error);
    onCalled();
  };

  // tel: opens straight from the tap; the record of the tap goes to the server alongside it.
  const viaPhone = () => {
    // The phone is already dialling: this only writes the tap, so no Zadarma callback can start alongside it.
    void fetch(path, { method: "POST", credentials: "same-origin", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ dial: true }) })
      .then(() => onCalled())
      .catch(() => undefined);
    if (mode?.reason) setNote(mode.reason);
  };

  return (
    <div className="grid gap-1">
      <Button asChild variant="outline" disabled={busy}>
        <a href={`tel:${phone}`} onClick={mode?.callback ? viaZadarma : viaPhone} aria-label={`Позвонить ${phone}`}>
          {busy ? <Spinner /> : <PhoneIcon />} Позвонить
        </a>
      </Button>
      {note ? <p className="text-muted-foreground text-xs" role="status">{note}</p> : null}
    </div>
  );
}

/** Звонки лида: кто звонил, когда, сколько говорили, запись. Loads when opened and after each tap. */
export function LeadCallHistory({ leadId, refreshKey }: { leadId: string; refreshKey: number }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<LeadCallRow[] | null>(null);
  const [error, setError] = useState("");
  const [playing, setPlaying] = useState<{ id: string; url: string } | null>(null);

  const load = useCallback(async () => {
    const { data, error: problem } = await api<{ items: LeadCallRow[] }>(`/api/v1/leads/${encodeURIComponent(leadId)}/calls`);
    setRows(data?.items ?? null);
    setError(problem);
  }, [leadId]);

  useEffect(() => {
    if (open || refreshKey) void load();
  }, [open, refreshKey, load]);

  const play = async (row: LeadCallRow) => {
    const { data, error: problem } = await api<{ url: string }>(`/api/v1/integrations/zadarma/recording/${encodeURIComponent(row.pbxCallId)}`);
    if (data?.url) setPlaying({ id: row.id, url: data.url });
    else setError(problem);
  };

  return (
    <details className="text-muted-foreground mt-2 text-xs" open={open} onToggle={(event) => setOpen((event.target as HTMLDetailsElement).open)}>
      <summary className="cursor-pointer">Звонки{rows ? ` · ${rows.length}` : ""}</summary>
      {error ? <p className="text-destructive mt-1">{error}</p> : null}
      {rows && !rows.length ? <p className="mt-1">Звонков пока нет.</p> : null}
      {rows?.map((row) => (
        <div key={row.id} className="mt-1 flex flex-wrap items-center gap-x-2">
          <span>{dateTime(row.at)}</span>
          <span>{row.direction === "incoming" ? "← входящий" : "→ исходящий"}</span>
          {row.who ? <span>· {row.who}</span> : null}
          <span className="text-foreground">· {row.result}</span>
          {row.recorded && row.pbxCallId ? (
            <button type="button" className="text-primary inline-flex items-center gap-1" onClick={() => void play(row)}>
              <PlayIcon className="size-3" /> Запись
            </button>
          ) : null}
          {playing?.id === row.id ? <audio className="mt-1 w-full" controls autoPlay src={playing.url} /> : null}
        </div>
      ))}
    </details>
  );
}

const input = "bg-card focus-visible:ring-ring/40 h-10 min-w-0 rounded-lg border px-3 text-sm outline-none focus-visible:ring-[3px]";

/**
 * Карточка клиента перед замером (Owner, 2026-12-17): имя, email и адрес объекта обязательны (фамилия — нет, 2026-12-18);
 * у компании ещё название и юридический адрес, который совпадает с адресом объекта или вводится отдельно.
 * Every address has the CRM's smart search with suggestions.
 */
export function LeadCardForm({ leadId, card, onSaved, onCancel }: { leadId: string; card: LeadCard; onSaved: () => void; onCancel: () => void }) {
  const [form, setForm] = useState(card);
  const [site, setSite] = useState<AddressParts>(() => splitAddress(card.siteAddress));
  const [legal, setLegal] = useState<AddressParts>(() => splitAddress(card.legalAddress));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [tried, setTried] = useState(false);

  const siteLine = joinAddress(site);
  const legalLine = joinAddress(legal);
  const gaps = leadMeasureGaps({
    customer_type: form.company ? "B2B" : "B2C",
    first_name: form.firstName,
    last_name: form.lastName,
    email: form.email,
    company_name: form.company ? form.companyName || "" : null,
    site_address: siteLine,
    legal_address: legalLine,
    legal_address_same: form.legalSame,
  });
  const set = (key: keyof LeadCard) => (event: { target: { value: string } }) => setForm((current) => ({ ...current, [key]: event.target.value }));

  const save = async () => {
    setTried(true);
    setBusy(true);
    setError("");
    const { error: problem } = await api<{ lead_id: string }>(`/api/v1/leads/${encodeURIComponent(leadId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        first_name: form.firstName,
        last_name: form.lastName,
        email: form.email,
        customer_type: form.company ? "B2B" : "B2C",
        company_name: form.company ? form.companyName : null,
        site_address: siteLine,
        legal_address: form.company && !form.legalSame ? legalLine : null,
        legal_address_same: form.company ? form.legalSame : true,
      }),
    });
    setBusy(false);
    setError(problem);
    if (!problem) onSaved();
  };

  return (
    <div className="bg-muted/40 mt-2 grid gap-2 rounded-lg border p-3">
      <div className="flex flex-wrap gap-3 text-sm">
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" checked={!form.company} onChange={() => setForm((current) => ({ ...current, company: false }))} /> Частный клиент
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="radio" checked={form.company} onChange={() => setForm((current) => ({ ...current, company: true }))} /> Компания
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <input className={input} aria-label="Имя" placeholder="Имя *" value={form.firstName} onChange={set("firstName")} autoComplete="given-name" />
        <input className={input} aria-label="Фамилия" placeholder="Фамилия" value={form.lastName} onChange={set("lastName")} autoComplete="family-name" />
        <input className={`${input} sm:col-span-2`} aria-label="Email" placeholder="Email *" type="email" inputMode="email" value={form.email} onChange={set("email")} autoComplete="email" />
        {form.company ? (
          <input className={`${input} sm:col-span-2`} aria-label="Название компании" placeholder="Название компании *" value={form.companyName} onChange={set("companyName")} autoComplete="organization" />
        ) : null}
      </div>
      <AddressFields label="Адрес объекта *" parts={site} onChange={setSite} invalid={tried && !siteLine} />
      {form.company ? (
        <>
          <label className="inline-flex items-center gap-1.5 text-sm">
            <input type="checkbox" checked={form.legalSame} onChange={(event) => setForm((current) => ({ ...current, legalSame: event.target.checked }))} />
            Юридический адрес совпадает с адресом объекта
          </label>
          {!form.legalSame ? <AddressFields label="Юридический адрес компании *" parts={legal} onChange={setLegal} invalid={tried && !legalLine} /> : null}
        </>
      ) : null}
      {gaps.length ? <p className="text-warning text-xs font-medium">Для замера не хватает: {gaps.join(", ")}.</p> : <p className="text-xs font-medium text-emerald-600">Карточка заполнена — можно назначать замер.</p>}
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="h-10" disabled={busy} onClick={() => void save()}>
          {busy ? <Spinner /> : null} Сохранить карточку
        </Button>
        <Button size="sm" variant="ghost" className="h-10" disabled={busy} onClick={onCancel}>
          Отмена
        </Button>
      </div>
    </div>
  );
}
