"use client";

import { crmPortalHost } from "./dialog-surface";

import { useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

/** Values stored on the existing lead.source column. The later source tag reads the same words. */
export const NEW_LEAD_SOURCES = [
  { value: "website", label: "Сайт" },
  { value: "call", label: "Звонок" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "telegram", label: "Telegram" },
  { value: "email", label: "Почта" },
  { value: "referral", label: "Реферал" },
  { value: "facebook", label: "Meta" },
  { value: "google_lead_form", label: "Google форма" },
  { value: "yelp", label: "Yelp" },
] as const;

/**
 * The «+» of the leads screen. It posts to the existing lead API
 * (name, phone, email, source, notes). No new columns.
 */
export function NewLeadButton({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [source, setSource] = useState("website");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const close = () => {
    if (busy) return;
    setOpen(false);
    setError("");
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Укажите имя.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          name: trimmed,
          phone: phone.trim() || null,
          email: email.trim() || null,
          source: source.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const body = (await response.json().catch(() => null)) as { data?: { lead_id?: string }; errors?: { message?: string }[] } | null;
      if (!response.ok || !body?.data?.lead_id) {
        setError(body?.errors?.[0]?.message || "Не удалось создать лид.");
        setBusy(false);
        return;
      }
      setName("");
      setPhone("");
      setEmail("");
      setNotes("");
      setSource("website");
      setOpen(false);
      setBusy(false);
      onCreated();
    } catch {
      setError("Сервер не ответил. Проверьте связь и попробуйте ещё раз.");
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="rp-create" onClick={() => setOpen(true)}>
        <span className="rp-create-long">+ Новый лид</span>
        <span className="rp-create-short">+ Лид</span>
      </button>
      {open
        ? createPortal(
            <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" onClick={close}>
              <form
                role="dialog" aria-label="Новый лид" aria-modal="true"
                className="bg-card text-foreground grid max-h-full overflow-y-auto w-full max-w-md gap-3 rounded-xl border p-4 shadow-xl"
                onClick={(event) => event.stopPropagation()}
                onSubmit={(event) => void submit(event)}
              >
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-lg font-semibold">Новый лид</h2>
                  <button type="button" className="min-h-10 px-2 text-sm" onClick={close} aria-label="Закрыть">
                    Закрыть
                  </button>
                </div>
                <label className="grid gap-1 text-sm font-medium">
                  Имя
                  <input value={name} onChange={(event) => setName(event.target.value)} required autoComplete="name" className="bg-background h-11 rounded-lg border px-3 text-base" />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Телефон
                  <input value={phone} onChange={(event) => setPhone(event.target.value)} inputMode="tel" autoComplete="tel" className="bg-background h-11 rounded-lg border px-3 text-base" />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Почта
                  <input value={email} onChange={(event) => setEmail(event.target.value)} type="email" autoComplete="email" className="bg-background h-11 rounded-lg border px-3 text-base" />
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Источник
                  <select value={source} onChange={(event) => setSource(event.target.value)} className="bg-background h-11 rounded-lg border px-3 text-base">
                    {NEW_LEAD_SOURCES.map((item) => (
                      <option key={item.value} value={item.value}>
                        {item.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium">
                  Заметка
                  <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} className="bg-background rounded-lg border px-3 py-2 text-base" />
                </label>
                {error ? <p className="text-sm font-medium text-red-600">{error}</p> : null}
                <button type="submit" disabled={busy} className="bg-primary text-primary-foreground min-h-11 rounded-lg text-sm font-semibold disabled:opacity-60">
                  {busy ? "Сохраняю…" : "Сохранить лид"}
                </button>
              </form>
            </div>,
            crmPortalHost(),
          )
        : null}
    </>
  );
}
