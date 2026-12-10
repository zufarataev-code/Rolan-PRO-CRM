"use client";

import { useCallback, useEffect, useRef, useState, type Ref } from "react";

import { cn } from "@/lib/utils";

type WorkingWindow = Window & {
  cloudHasPendingChanges?: () => boolean;
  cloudPersistConfirmed?: () => Promise<boolean>;
  parseHash?: () => void;
  render?: () => void;
};

function workingWindow(frame: HTMLIFrameElement | null): WorkingWindow | null {
  try {
    return (frame?.contentWindow as WorkingWindow | null) ?? null;
  } catch {
    return null;
  }
}

/**
 * The working CRM saves an edit a moment after it is made. Before its frame is
 * closed, anything still waiting is sent and confirmed by the server, so
 * closing right after an action never loses it.
 */
export async function saveWorkingFrame(frame: HTMLIFrameElement | null) {
  const win = workingWindow(frame);
  try {
    if (win?.cloudHasPendingChanges?.() && win.cloudPersistConfirmed) return await win.cloudPersistConfirmed();
  } catch {
    return false;
  }
  return true;
}

/** The one working CRM that lives in the frame for the whole visit (see WorkingSections). */
let sharedFrame: HTMLIFrameElement | null = null;

/** Reads a value from the working CRM open behind the new screens; null while it has not started. */
export function readWorkingCrm<W extends object, R>(read: (win: Window & W) => R): R | null {
  const win = workingWindow(sharedFrame) as (Window & W) | null;
  if (!win) return null;
  try {
    return read(win);
  } catch {
    return null;
  }
}

/**
 * Runs an action in the working CRM that is already open behind the new screens, without showing it:
 * waits until it has started and `ready` says the record is there, runs `action`, and confirms the save
 * with the server. Returns null when the working CRM did not start in time.
 */
export async function runInWorkingCrm<W extends object, R>(ready: (win: Window & W) => boolean, action: (win: Window & W) => R, waitMs = 30000): Promise<R | null> {
  const until = Date.now() + waitMs;
  for (;;) {
    const win = workingWindow(sharedFrame) as (Window & W) | null;
    let ok = false;
    try {
      ok = Boolean(win && ready(win));
    } catch {
      ok = false;
    }
    if (win && ok) {
      const result = action(win);
      if (!(await saveWorkingFrame(sharedFrame))) return null;
      return result;
    }
    if (Date.now() > until) return null;
    await new Promise((resolve) => window.setTimeout(resolve, 400));
  }
}

/**
 * A screen of the working CRM shown inside the new frame. The working CRM
 * hides its own menu and phone dock there (src/features/legacy-crm/embed-frame.ts),
 * so the person sees one menu and the same data and actions as always.
 */
export function WorkingFrame({ src, title, className, ref, onLoad }: { src: string; title: string; className?: string; ref?: Ref<HTMLIFrameElement>; onLoad?: () => void }) {
  return <iframe ref={ref} src={src} title={title} onLoad={onLoad} className={cn("bg-background block size-full border-0", className)} />;
}

/**
 * ONE working CRM lives in the frame for the whole visit. It shows the
 * sections not redrawn yet (shown or hidden as the person moves around, never
 * torn down — a section opens at once and an edit made a second before
 * leaving it is still saved). And it is there even while only the new screens
 * are on display: the working CRM's background duties — projects created
 * automatically from advertising leads, follow-ups of closed projects, live
 * updates — run because the CRM is open, and must keep running here.
 */
export function WorkingSections({ src, title, visible }: { src: string | null; title: string; visible: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const setFrame = useCallback((node: HTMLIFrameElement | null) => {
    frame.current = node;
    sharedFrame = node;
  }, []);
  const [first, setFirst] = useState<string | null>(src);
  const wanted = useRef<string | null>(null);
  const [renderedTarget, setRenderedTarget] = useState<string | null>(null);
  if (src && !first) setFirst(src);
  if (src) wanted.current = src;

  // On a new screen the working CRM starts a moment later, so it never delays the screen itself.
  useEffect(() => {
    if (first) return;
    const timer = window.setTimeout(() => setFirst((current) => current ?? "/legacy-crm"), 2500);
    return () => window.clearTimeout(timer);
  }, [first]);

  // Keep the current frame warm but do not reveal the prior page while its hash changes.
  const show = useCallback(() => {
    const win = workingWindow(frame.current);
    const target = wanted.current;
    if (!win || !target) return;
    try {
      // Until the working CRM has loaded there is nothing to steer; onLoad calls this again.
      if (typeof win.parseHash !== "function") return;
      const hash = new URL(target, window.location.origin).hash;
      const ready = () => {
        if (wanted.current !== target || win.location.hash !== hash) return;
        win.parseHash?.();
        win.render?.();
        setRenderedTarget(target);
      };
      if (win.location.hash === hash) {
        ready();
      } else {
        win.addEventListener("hashchange", ready, { once:true });
        // Replaced, not added: the person's «Назад» walks the screens of /crm, not the frame's inner steps.
        win.location.replace(`${win.location.pathname}${win.location.search}${hash}`);
      }
    } catch {
      /* the frame is between two pages (sign-in, reload); its next load calls this again */
    }
  }, []);

  useEffect(() => {
    if (src && visible) show();
  }, [src, visible, show]);

  if (!first) return null;
  const ready = visible && src === renderedTarget;
  return (
    <div className={cn("rp-crm-working-section fixed z-10", !visible && "hidden")}>
      {visible && !ready && <div role="status" className="text-muted-foreground px-4 py-3 text-sm">Открываю раздел…</div>}
      <WorkingFrame ref={setFrame} src={first} title={title} onLoad={show} className={cn("bg-transparent", !ready && "invisible pointer-events-none")} />
    </div>
  );
}
