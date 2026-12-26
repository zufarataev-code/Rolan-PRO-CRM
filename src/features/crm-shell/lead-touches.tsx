"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { dateTime } from "@/features/crm-shell/format";
import { cn } from "@/lib/utils";

/** What `/api/v1/leads/[leadId]/touches` returns (src/features/sales/lead-touch-chain.ts). */
export type LeadTouchSummary = {
  chain: { enabled: boolean; mode: "tasks" | "auto" };
  state: {
    status: "off" | "not_in_chain" | "stopped" | "paused" | "waiting" | "due";
    reached: number;
    total: number;
    stop_reason: string | null;
    stop_reason_text: string | null;
    paused_until: string | null;
    wait_reason: string | null;
    next: { n: number; channel: "sms" | "email" | "call"; purpose: string; who: string; due_at: string; send_at: string } | null;
  };
  callback?: { follow_up_id: string; at: string; note: string; set_at: string } | null;
  touches: number;
  events: { at: string; direction: "out" | "in" | "system"; channel: string; n: number | null; label: string; result: string | null }[];
};

const CHANNEL = { sms: "SMS", email: "письмо", call: "звонок", task: "задача", messenger: "Messenger", note: "" } as Record<string, string>;

const COUNTED = [["call", "звонки"], ["sms", "SMS"], ["email", "письма"], ["messenger", "Messenger"]] as const;

/** «Звонки 3 · SMS 2 · письма 1»: how the client was reached, from the history (Owner, 2026-12-26: трекер касаний). */
export function channelCounts(summary: LeadTouchSummary) {
  const sent = summary.events.filter((event) => event.direction === "out" && event.result !== "не ушло");
  return COUNTED.map(([channel, label]) => [label, sent.filter((event) => event.channel === channel).length] as const)
    .filter(([, count]) => count > 0)
    .map(([label, count]) => `${label} ${count}`)
    .join(" · ");
}

/** One line under the chain counter: where the chain stands, in plain words. */
export function chainLine(summary: LeadTouchSummary) {
  const { chain, state } = summary;
  if (!chain.enabled) return "Цепочка 15 касаний выключена в настройках";
  switch (state.status) {
    case "stopped": return `Цепочка остановлена: ${state.stop_reason_text ?? "—"}`;
    case "paused": return `Пауза до ${state.paused_until ? dateTime(state.paused_until) : "—"}: ${state.wait_reason ?? "клиент ответил"}`;
    case "not_in_chain": return `Не в цепочке: ${state.wait_reason ?? "—"}`;
    case "due":
    case "waiting":
      return state.next
        ? `Дальше касание ${state.next.n}: ${CHANNEL[state.next.channel]}, ${dateTime(state.next.send_at)}${state.wait_reason ? ` (${state.wait_reason})` : ""}${chain.mode === "tasks" ? " · задачей менеджеру" : ""}`
        : "Касаний больше нет";
    default: return "";
  }
}

/**
 * «Касания» in the lead card (Owner, 2026-12-23, «15 касаний»): every message and call in one counter, the 15 steps
 * as a strip, where the chain stands, and the history. Loads when the card comes into view.
 */
export function LeadTouchTracker({ leadId, refreshKey }: { leadId: string; refreshKey: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);
  const [summary, setSummary] = useState<LeadTouchSummary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const node = ref.current;
    if (!node || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setSeen(true);
        observer.disconnect();
      }
    }, { rootMargin: "200px" });
    observer.observe(node);
    return () => observer.disconnect();
  }, [seen]);

  const load = useCallback(async () => {
    try {
      const response = await fetch(`/api/v1/leads/${encodeURIComponent(leadId)}/touches`, { credentials: "same-origin" });
      const body = (await response.json().catch(() => null)) as { data?: LeadTouchSummary; errors?: { message?: string }[] } | null;
      if (!response.ok || !body?.data) {
        setError(body?.errors?.[0]?.message || "Касания не загрузились.");
        return;
      }
      setSummary(body.data);
      setError("");
    } catch {
      setError("Сервер не ответил.");
    }
  }, [leadId]);

  useEffect(() => {
    if (seen) void load();
  }, [seen, refreshKey, load]);

  return (
    <div ref={ref}>
      <LeadTouchesView summary={summary} error={error} />
    </div>
  );
}

/** The «Касания» block itself, drawn from one summary (also used for the owner's screenshot and tests). */
export function LeadTouchesView({ summary, error = "" }: { summary: LeadTouchSummary | null; error?: string }) {
  const reached = summary?.state.reached ?? 0;
  const total = summary?.state.total ?? 15;
  const stopped = summary?.state.status === "stopped";
  return (
    <div className="mt-2 text-xs" data-testid="lead-touches">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-semibold">Касания</span>
        <span className="text-muted-foreground">{summary ? `${summary.touches} · шаг ${reached} из ${total}` : error || "…"}</span>
        <span className="flex gap-0.5" aria-label={`Шаг ${reached} из ${total}`}>
          {Array.from({ length: total }, (_, index) => (
            <span
              key={index}
              className={cn(
                "h-1.5 w-2.5 rounded-full",
                index < reached ? (stopped ? "bg-muted-foreground/60" : "bg-primary") : summary?.state.next?.n === index + 1 ? "bg-primary/35" : "bg-muted",
              )}
            />
          ))}
        </span>
      </div>
      {summary && channelCounts(summary) ? <p className="text-muted-foreground mt-0.5">{channelCounts(summary)}</p> : null}
      {summary?.callback ? <p className="text-warning mt-0.5 font-medium">Перезвонить {dateTime(summary.callback.at)} · автосообщения ждут</p> : null}
      {summary ? <p className={cn("mt-0.5", summary.state.stop_reason === "stop" ? "text-destructive" : "text-muted-foreground")}>{chainLine(summary)}</p> : null}
      {summary?.events.length ? (
        <details className="text-muted-foreground mt-1">
          <summary className="cursor-pointer">История касаний · {summary.events.length}</summary>
          {summary.events.map((event, index) => (
            <div key={`${event.at}-${index}`} className="mt-1 flex flex-wrap items-center gap-x-2">
              <span>{dateTime(event.at)}</span>
              {event.direction === "in" || event.direction === "out" ? <span>{event.direction === "in" ? "← клиент" : "→"}</span> : null}
              {event.n ? <span className="text-foreground font-medium">#{event.n}</span> : null}
              {CHANNEL[event.channel] ? <span>{CHANNEL[event.channel]}</span> : null}
              <span className="text-foreground">· {event.label}</span>
              {event.result ? <span className={event.result === "не ушло" ? "text-destructive" : ""}>· {event.result}</span> : null}
            </div>
          ))}
        </details>
      ) : null}
    </div>
  );
}
