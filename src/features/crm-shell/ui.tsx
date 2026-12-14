"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Spinner } from "@/components/ui/spinner";
import { useTopBar } from "@/features/crm-shell/top-bar";
import { cn } from "@/lib/utils";

/**
 * Screen actions live in the shared top bar. The old title strip
 * («Менеджер · RolanPro / раздел / подзаголовок») is not drawn.
 * A section that does not exist still explains itself on the page.
 */
export function PageHeader({ title, sub, loading, onReload, children }: { title: string; sub?: string; loading?: boolean; onReload?: () => void; children?: ReactNode }) {
  const bar = useTopBar();
  const notice = title === "Раздел недоступен";
  const setClaimed = bar?.setClaimed;
  useEffect(() => {
    if (!setClaimed || notice) return;
    setClaimed(true);
    return () => setClaimed(false);
  }, [setClaimed, notice]);
  const reload = onReload ? (
    <Button variant="outline" size="icon" aria-label="Обновить" disabled={loading} onClick={onReload} className="rp-reload-desk">
      {loading ? <Spinner /> : <RefreshCwIcon />}
    </Button>
  ) : null;
  const reloadInMenu = onReload ? (
    <Button type="button" variant="outline" aria-label="Обновить" disabled={loading} onClick={onReload} className="w-full">
      {loading ? <Spinner /> : <RefreshCwIcon />} Обновить
    </Button>
  ) : null;
  return (
    <>
      {/* The visible title strip is gone. The name stays an h1 for the screen reader and for the landing-page check. */}
      <h1 className="rp-screen-title">{title}</h1>
      {bar?.tools && !notice ? createPortal(<>{children}{reload}</>, bar.tools) : null}
      {bar?.menuTools && !notice && reloadInMenu ? createPortal(reloadInMenu, bar.menuTools) : null}
      {notice ? (
        <p className="rp-crm-surface rounded border p-4 text-sm">
          <b>{title}</b>
          {sub ? <span className="text-muted-foreground mt-1 block">{sub}</span> : null}
        </p>
      ) : null}
    </>
  );
}

export function LoadError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className="mb-4">
      <TriangleAlertIcon />
      <AlertTitle>Данные не загрузились</AlertTitle>
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export function LoadingBlock() {
  return (
    <div className="text-muted-foreground flex items-center justify-center gap-2 py-16 text-sm">
      <Spinner /> Загружаю…
    </div>
  );
}

export function SectionTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("text-muted-foreground text-[11px] font-semibold tracking-[0.13em] uppercase", className)}>{children}</h2>;
}

/** The ring card of the approved demo: a share, a headline number and one line under it. */
export function RingCard({ pct, title, sub, color = "var(--primary)" }: { pct: number; title: string; sub: string; color?: string }) {
  const value = Math.max(0, Math.min(100, Number(pct) || 0));
  const length = 2 * Math.PI * 27;
  return (
    <Card className="py-4">
      <CardContent className="flex items-center gap-3 px-4">
        <div className="relative size-[66px] shrink-0">
          <svg width="66" height="66" viewBox="0 0 66 66" aria-hidden="true">
            <circle cx="33" cy="33" r="27" fill="none" stroke="var(--muted)" strokeWidth="6" />
            <circle cx="33" cy="33" r="27" fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" strokeDasharray={`${(length * value) / 100} ${length}`} transform="rotate(-90 33 33)" />
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[13px] font-bold tabular-nums">{value}%</span>
        </div>
        <div className="min-w-0">
          <div className="truncate text-lg leading-tight font-bold tabular-nums">{title}</div>
          <div className="text-muted-foreground text-xs leading-snug">{sub}</div>
        </div>
      </CardContent>
    </Card>
  );
}

export function Pill({ tone = "muted", children }: { tone?: "muted" | "ok" | "warn" | "info" | "danger"; children: ReactNode }) {
  const tones = {
    muted: "bg-muted text-muted-foreground",
    ok: "bg-success/10 text-success",
    warn: "bg-warning/10 text-warning",
    info: "bg-info/10 text-info",
    danger: "bg-destructive/10 text-destructive",
  } as const;
  return <span className={cn("inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap", tones[tone])}>{children}</span>;
}

/** «Ближайший монтаж» is a reminder, the rest (overdue, debt) is a problem. */
export function UrgencyPill({ label }: { label: string }) {
  if (!label) return null;
  return <Pill tone={label.startsWith("Ближайший") ? "warn" : "danger"}>{label}</Pill>;
}
