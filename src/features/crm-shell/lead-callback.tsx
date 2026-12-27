"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClockIcon, CheckIcon, PauseIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { dateTime } from "@/features/crm-shell/format";
import { cn } from "@/lib/utils";

/** What `/api/v1/leads/[leadId]/callback` returns (src/features/sales/lead-callback.ts). */
export type LeadCallbackInfo = {
  follow_up_id: string;
  at: string;
  note: string;
  status_then: string;
  set_at: string;
  set_by: string;
  overdue: boolean;
};

export const CALLBACK_CHOICES = [
  { key: "tomorrow", label: "Завтра" },
  { key: "3d", label: "Через 3 дня" },
  { key: "week", label: "Через неделю" },
  { key: "month", label: "Через месяц" },
] as const;

type Quick = (typeof CALLBACK_CHOICES)[number]["key"];

const input = "bg-card focus-visible:ring-ring/40 h-10 min-w-0 rounded-lg border px-3 text-sm outline-none focus-visible:ring-[3px]";

async function send<T>(path: string, init?: RequestInit): Promise<{ data: T | null; error: string }> {
  try {
    const response = await fetch(path, { credentials: "same-origin", ...init });
    const body = (await response.json().catch(() => null)) as { data?: T; errors?: { message?: string }[] } | null;
    if (!response.ok || !body?.data) return { data: null, error: body?.errors?.[0]?.message || "Не удалось сохранить." };
    return { data: body.data, error: "" };
  } catch {
    return { data: null, error: "Сервер не ответил. Проверьте связь и попробуйте ещё раз." };
  }
}

/**
 * «Перезвонить» in the lead card (Owner, 2026-12-26): the client says «call me in a week». The manager picks when
 * and writes what the client said; the CRM reminds at that time, and until then no automatic message goes to him.
 */
export function LeadCallback({ leadId, onChanged }: { leadId: string; onChanged: () => void }) {
  const path = `/api/v1/leads/${encodeURIComponent(leadId)}/callback`;
  const [info, setInfo] = useState<LeadCallbackInfo | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data } = await send<{ callback: LeadCallbackInfo | null }>(path);
    setInfo(data?.callback ?? null);
    setLoaded(true);
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (value: { quick?: Quick; at?: string; note: string }) => {
    setBusy(true);
    setError("");
    const { data, error: problem } = await send<{ callback: LeadCallbackInfo | null }>(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(value),
    });
    setBusy(false);
    if (!data) {
      setError(problem);
      return false;
    }
    setInfo(data.callback);
    onChanged();
    return true;
  };

  const finish = async (outcome: "done" | "cleared") => {
    setBusy(true);
    setError("");
    const { data, error: problem } = await send<{ status: string }>(`${path}?outcome=${outcome}`, { method: "DELETE" });
    setBusy(false);
    if (!data) {
      setError(problem);
      return;
    }
    setInfo(null);
    onChanged();
  };

  if (!loaded) return null;
  return <LeadCallbackView info={info} busy={busy} error={error} onSave={save} onFinish={finish} />;
}

/** The block itself, drawn from one state (also used for the owner's screenshots). */
export function LeadCallbackView({
  info,
  busy = false,
  error = "",
  startOpen = false,
  onSave,
  onFinish,
}: {
  info: LeadCallbackInfo | null;
  busy?: boolean;
  error?: string;
  startOpen?: boolean;
  onSave: (value: { quick?: Quick; at?: string; note: string }) => Promise<boolean>;
  onFinish: (outcome: "done" | "cleared") => void;
}) {
  const [open, setOpen] = useState(startOpen);
  const [quick, setQuick] = useState<Quick | "">("week");
  const [at, setAt] = useState("");
  const [note, setNote] = useState("");

  if (info && !open) {
    return (
      <div className={cn("grid gap-1.5 rounded-lg border p-2.5 text-xs", info.overdue ? "border-destructive/50 bg-destructive/5" : "border-warning/40 bg-warning/10")} data-testid="lead-callback">
        <div className="flex items-start gap-1.5">
          <CalendarClockIcon className={cn("mt-0.5 size-4 shrink-0", info.overdue ? "text-destructive" : "text-primary")} />
          <div className="min-w-0">
            <div className="text-foreground text-sm font-semibold">{info.overdue ? "Пора перезвонить" : "Перезвонить"} · {dateTime(info.at)}</div>
            {info.note ? <div className="text-foreground mt-0.5">«{info.note}»</div> : null}
            {info.status_then ? <div className="text-muted-foreground mt-0.5">Статус тогда: {info.status_then}</div> : null}
          </div>
        </div>
        <div className="text-muted-foreground flex items-center gap-1.5">
          <PauseIcon className="size-3.5 shrink-0" /> Автосообщения на паузе до {dateTime(info.at)}
        </div>
        <div className="flex flex-wrap gap-1.5">
          <Button size="sm" disabled={busy} onClick={() => onFinish("done")}>
            {busy ? <Spinner /> : <CheckIcon />} Позвонил
          </Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpen(true)}>Перенести</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => onFinish("cleared")}>
            <XIcon /> Снять
          </Button>
        </div>
        {error ? <p className="text-destructive" role="alert">{error}</p> : null}
      </div>
    );
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)}>
        <CalendarClockIcon /> Перезвонить
      </Button>
    );
  }

  const submit = async () => {
    const ok = await onSave(quick ? { quick, note } : { at, note });
    if (ok) {
      setOpen(false);
      setNote("");
    }
  };

  return (
    <div className="bg-card grid gap-2 rounded-lg border p-2.5 text-xs" data-testid="lead-callback-form">
      <div className="text-sm font-semibold">Когда перезвонить?</div>
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Когда перезвонить">
        {CALLBACK_CHOICES.map((choice) => (
          <button
            key={choice.key}
            type="button"
            role="radio"
            aria-checked={quick === choice.key}
            className={cn(
              "min-h-8 rounded-full border px-2.5 font-medium",
              quick === choice.key ? "border-primary bg-primary text-primary-foreground" : "bg-card text-foreground hover:bg-muted",
            )}
            onClick={() => setQuick(choice.key)}
          >
            {choice.label}
          </button>
        ))}
      </div>
      <label className="grid gap-1">
        <span className="text-muted-foreground">Или своя дата и время</span>
        <input
          className={input}
          type="datetime-local"
          value={at}
          onChange={(event) => {
            setAt(event.target.value);
            if (event.target.value) setQuick("");
          }}
        />
      </label>
      <label className="grid gap-1">
        <span className="text-muted-foreground">Что сказал клиент</span>
        <textarea
          className={cn(input, "h-16 py-2")}
          maxLength={500}
          placeholder="Например: сейчас на ремонте, просил набрать после праздников"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <p className="text-muted-foreground">До этого времени клиенту не уйдут автоматические SMS и письма. Подтверждения визитов и ответы на его сообщения идут как обычно.</p>
      {error ? <p className="text-destructive" role="alert">{error}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" disabled={busy || (!quick && !at)} onClick={() => void submit()}>
          {busy ? <Spinner /> : <CheckIcon />} Сохранить
        </Button>
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Отмена</Button>
      </div>
    </div>
  );
}
