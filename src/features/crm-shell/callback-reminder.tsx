"use client";

import { useCallback, useEffect, useState } from "react";
import { BellRingIcon, CheckIcon, PhoneIcon, XIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { dateTime } from "@/features/crm-shell/format";
import type { DueCallback } from "@/features/sales/callback-due";
import { cn } from "@/lib/utils";

const POLL_MS = 60_000;
const SNOOZE_MS = 15 * 60 * 1000;
const SNOOZE_KEY = "rolanpro.crm.callback-snooze.v1";

function snoozed(): Record<string, number> {
  try {
    const raw = JSON.parse(window.localStorage.getItem(SNOOZE_KEY) || "{}") as Record<string, number>;
    const now = Date.now();
    return Object.fromEntries(Object.entries(raw).filter(([, until]) => typeof until === "number" && until > now));
  } catch {
    return {};
  }
}

function cardLink(item: DueCallback) {
  if (item.leadId) return `/crm/leads#show=${encodeURIComponent(item.leadId)}`;
  if (item.orderId) return `/crm/projects/${encodeURIComponent(item.orderId)}`;
  return "/crm/tasks";
}

/**
 * «Пора перезвонить» (Owner, 2026-12-26): at the agreed time a window comes up on any CRM screen with the client's
 * name, a call button, what he said last time and his status then. «Позже» hides it for 15 minutes; until the
 * manager presses «Позвонил» the task stays overdue in «Задачи» and the window comes back.
 */
export function CallbackReminder() {
  const [items, setItems] = useState<DueCallback[]>([]);
  const [hidden, setHidden] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/v1/callbacks/due", { credentials: "same-origin" });
      if (!response.ok) return;
      const body = (await response.json().catch(() => null)) as { data?: { items?: DueCallback[] } } | null;
      setItems(body?.data?.items ?? []);
      setHidden(snoozed());
    } catch {
      // Offline: the next poll tries again.
    }
  }, []);

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const later = (item: DueCallback) => {
    const next = { ...snoozed(), [item.taskId]: Date.now() + SNOOZE_MS };
    try {
      window.localStorage.setItem(SNOOZE_KEY, JSON.stringify(next));
    } catch {
      // Private mode: it hides until the next poll only.
    }
    setHidden(next);
  };

  const done = async (item: DueCallback) => {
    setBusy(item.taskId);
    setError("");
    try {
      const response = await fetch("/api/v1/callbacks/due", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ taskId: item.taskId }),
      });
      const body = (await response.json().catch(() => null)) as { errors?: { message?: string }[] } | null;
      if (!response.ok) setError(body?.errors?.[0]?.message || "Не удалось отметить.");
      else setItems((current) => current.filter((row) => row.taskId !== item.taskId));
    } catch {
      setError("Сервер не ответил.");
    } finally {
      setBusy("");
    }
  };

  const visible = items.filter((item) => !hidden[item.taskId]);
  if (!visible.length) return null;
  return <CallbackReminderView item={visible[0]} more={visible.length - 1} busy={busy === visible[0].taskId} error={error} onDone={done} onLater={later} />;
}

/** The window itself (also used for the owner's screenshots). */
export function CallbackReminderView({
  item,
  more = 0,
  busy = false,
  error = "",
  onDone,
  onLater,
}: {
  item: DueCallback;
  more?: number;
  busy?: boolean;
  error?: string;
  onDone: (item: DueCallback) => void;
  onLater: (item: DueCallback) => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-label={`Пора перезвонить: ${item.name}`}
      data-testid="callback-reminder"
      className="bg-card text-card-foreground fixed inset-x-3 bottom-20 z-50 grid gap-2 rounded-xl border p-3 shadow-lg sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-[360px]"
    >
      <div className="flex items-start gap-2">
        <BellRingIcon className={cn("mt-0.5 size-5 shrink-0", item.overdue ? "text-destructive" : "text-foreground")} />
        <div className="min-w-0 flex-1">
          <div className={cn("text-xs font-semibold", item.overdue ? "text-destructive" : "text-foreground")}>
            {item.overdue ? "Просрочено · " : ""}Пора перезвонить · {dateTime(item.dueAt)}
          </div>
          <a href={cardLink(item)} className="block truncate text-base font-semibold hover:underline">{item.name}</a>
        </div>
        <button type="button" aria-label="Напомнить позже" className="text-muted-foreground hover:text-foreground -mt-1 -mr-1 p-1" onClick={() => onLater(item)}>
          <XIcon className="size-4" />
        </button>
      </div>
      {item.clientSaid ? <p className="bg-muted rounded-lg p-2 text-sm">«{item.clientSaid}»</p> : null}
      {item.statusThen ? <p className="text-muted-foreground text-xs">Статус тогда: {item.statusThen}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        {item.phone ? (
          <Button asChild size="sm">
            <a href={`tel:${item.phone}`}>
              <PhoneIcon /> Позвонить {item.phone}
            </a>
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onDone(item)}>
          {busy ? <Spinner /> : <CheckIcon />} Позвонил
        </Button>
        <Button size="sm" variant="ghost" onClick={() => onLater(item)}>Позже</Button>
      </div>
      {more > 0 ? <p className="text-muted-foreground text-xs">И ещё {more} — в «Задачах»</p> : null}
      {error ? <p className="text-destructive text-xs" role="alert">{error}</p> : null}
    </div>
  );
}
