"use client";

import { useCallback, useEffect, useRef, useState, type Ref } from "react";

import { workingSectionRendered } from "@/features/crm-shell/working-frame-ready";
import { cn } from "@/lib/utils";

type WorkingWindow = Window & {
  cloudHasPendingChanges?: () => boolean;
  cloudWorkspaceReady?: () => boolean;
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
export function WorkingFrame({ src, title, className, ref, onLoad, hidden }: { src: string; title: string; className?: string; ref?: Ref<HTMLIFrameElement>; onLoad?: () => void; hidden?: boolean }) {
  return <iframe ref={ref} src={src} title={title} onLoad={onLoad} aria-hidden={hidden || undefined} tabIndex={hidden ? -1 : undefined} className={cn("bg-background block size-full border-0", className)} />;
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
  const [attempt, setAttempt] = useState(0);
  const [target, setTarget] = useState(src);
  const [ready, setReady] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  if (target !== src) {
    setTarget(src);
    setReady(false);
    setTimedOut(false);
  }
  if (src && !first) setFirst(src);
  if (src) wanted.current = src;

  // On a new screen the working CRM starts a moment later, so it never delays the screen itself.
  useEffect(() => {
    if (first) return;
    const timer = window.setTimeout(() => setFirst((current) => current ?? "/legacy-crm"), 2500);
    return () => window.clearTimeout(timer);
  }, [first]);

  // Same page, another section: only the address after # changes, nothing reloads.
  const show = useCallback(() => {
    const win = workingWindow(frame.current);
    const target = wanted.current;
    if (!win || !target) return;
    try {
      // Until the working CRM has loaded there is nothing to steer; onLoad calls this again.
      if (!win.cloudWorkspaceReady?.() || typeof win.parseHash !== "function") return;
      const hash = target.slice(target.indexOf("#"));
      if (win.location.hash === hash) {
        win.parseHash();
        win.render?.();
      } else {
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

  useEffect(() => {
    if (!src || !visible) return;
    const hash = src.slice(src.indexOf("#"));
    const until = Date.now() + 25000;
    const check = () => {
      const win = workingWindow(frame.current);
      try {
        if (win?.cloudWorkspaceReady?.() && win.location.hash !== hash) show();
        const doc = win?.document;
        const screen = doc?.querySelector(".app-shell");
        if (win?.cloudWorkspaceReady?.() && doc && workingSectionRendered(hash, {
          hash: win.location.hash,
          themed: doc.documentElement.dataset.rpEmbed === "1" && Boolean(doc.getElementById("rolanpro-interface-layer")),
          view: screen?.getAttribute("data-view") ?? "",
          orderId: screen?.getAttribute("data-rp-order-id") ?? "",
          contactId: screen?.getAttribute("data-rp-contact-id") ?? "",
          contactPainted: Boolean(doc.querySelector("[data-rp-contact-card]")),
          newProject: Boolean(doc.querySelector(".erp-intake-modal")),
          agentOpen: Boolean(doc.querySelector(".ai-agent-panel")),
        })) {
          window.clearInterval(interval);
          setReady(true);
        } else if (Date.now() >= until) {
          window.clearInterval(interval);
          setTimedOut(true);
        }
      } catch {
        // The sign-in or transition document is not a section of CRM.
        if (Date.now() >= until) {
          window.clearInterval(interval);
          setTimedOut(true);
        }
      }
    };
    const interval = window.setInterval(check, 80);
    check();
    return () => window.clearInterval(interval);
  }, [src, visible, attempt, show]);

  if (!first) return null;
  const reveal = Boolean(visible && ready && src === target);
  return (
    <div className={cn("rp-crm-working-section fixed z-10", !visible && "hidden")}>
      {!reveal && visible ? (
        <div className="bg-background text-foreground absolute inset-0 grid place-content-center gap-2 p-4 text-center" role="status">
          <span>{timedOut ? "Раздел не открылся" : "Открывается раздел CRM…"}</span>
          {timedOut ? <button type="button" className="text-primary underline" onClick={() => {
            setTimedOut(false);
            setAttempt((value) => value + 1);
            show();
          }}>Попробовать ещё раз</button> : null}
        </div>
      ) : null}
      <WorkingFrame ref={setFrame} src={first} title={title} onLoad={show} hidden={!reveal} className={cn("bg-transparent", !reveal && "invisible")} />
    </div>
  );
}
