"use client";

import { useCallback, useEffect, useRef, useState, type Ref } from "react";

import { usePathname } from "next/navigation";
import { clientEditorReady, type ClientEditWindow } from "./client-open";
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
/** The open working CRM reads the workspace again, so a project just saved is on its card. */
export async function refreshWorkingCrm() {
  const win = workingWindow(sharedFrame) as (Window & { cloudPullRemoteChanges?: () => Promise<unknown> }) | null;
  if (!win || typeof win.cloudPullRemoteChanges !== "function") return;
  try {
    await win.cloudPullRemoteChanges();
  } catch {
    /* the card still opens; the frame loads the saved workspace if it was not ready */
  }
}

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
type DialogRequest = ({ section: "clients"; id?: string } | { section: "leads"; id: string }) & { reload?: () => void };
type DialogWindow = WorkingWindow & ClientEditWindow & {
  openClientModal?: () => void;
  canonicalLeadRow?: (id: string) => unknown;
  convertLead?: (id: string) => Promise<void>;
};

export function openWorkingDialog(request: DialogRequest) {
  window.dispatchEvent(new CustomEvent("rp-working-dialog", { detail: request }));
}

export function WorkingSections({ src, title, visible }: { src: string | null; title: string; visible: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const setFrame = useCallback((node: HTMLIFrameElement | null) => {
    frame.current = node;
    sharedFrame = node;
  }, []);
  const pathname = usePathname();
  const [dialog, setDialog] = useState<DialogRequest | null>(null);
  const [painted, setPainted] = useState(false);
  const [first, setFirst] = useState<string | null>(src);
  const [ready, setReady] = useState(false);
  const wanted = useRef<string | null>(null);
  if (src && !first) setFirst(src);
  if (src) wanted.current = src;

  // The working CRM is a multi-megabyte page. It starts when a section needs it, when search
  // asks, or after the first paint has had time to settle — not in the same moment as the shell.
  useEffect(() => {
    if (first) return;
    const wake = () => setFirst((current) => current ?? "/legacy-crm");
    window.addEventListener("rp-crm-need-working", wake);
    const timer = window.setTimeout(wake, 8000);
    const idle = "requestIdleCallback" in window ? window.requestIdleCallback(() => wake(), { timeout: 8000 }) : 0;
    return () => {
      window.removeEventListener("rp-crm-need-working", wake);
      window.clearTimeout(timer);
      if (idle) window.cancelIdleCallback(idle);
    };
  }, [first]);

  // Same page, another section: only the address after # changes, nothing reloads.
  const show = useCallback(() => {
    const win = workingWindow(frame.current);
    const target = wanted.current;
    if (!win || !target) return;
    try {
      // Until the working CRM has loaded there is nothing to steer; onLoad calls this again.
      if (typeof win.parseHash !== "function") return;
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

  // Borrow only the editor. The native list, its filters and its scroll position stay mounted.
  useEffect(() => {
    if (visible) return;
    const start = (event: Event) => {
      const action = (event as CustomEvent<DialogRequest>).detail;
      setDialog(current => current ?? action);
      setFirst(current => current ?? "/legacy-crm");
    };
    window.addEventListener("rp-working-dialog", start);
    return () => {
      window.removeEventListener("rp-working-dialog", start);
      setDialog(null);
    };
  }, [visible, pathname]);

  useEffect(() => {
    if (!dialog || visible) return;
    const node = frame.current;
    const target = `/legacy-crm#/section/${dialog.section}`;
    wanted.current = target;
    show();
    let active = true;
    let invoked = false;
    let pending = false;
    let seen = false;
    let root: HTMLElement | undefined;
    const deadline = Date.now() + 60000;
    const finish = async (error = false) => {
      if (!active) return;
      window.clearInterval(timer);
      const saved = await saveWorkingFrame(node);
      if (!active) return;
      setDialog(null);
      if (error || !saved) window.alert(error ? "Не удалось открыть окно CRM. Повторите попытку." : "Сохранение ещё не подтверждено. Проверьте данные.");
      if (saved && invoked) dialog.reload?.();
    };
    const timer = window.setInterval(() => {
      const win = workingWindow(node) as DialogWindow | null;
      if (!seen && !pending && Date.now() > deadline) return void finish(true);
      if (!win) return;
      const doc = win.document;
      if (!invoked) {
        if (doc.querySelector(".app-shell")?.getAttribute("data-view") !== dialog.section) return;
        if (dialog.section === "clients" && !(dialog.id ? clientEditorReady(win, dialog.id) : win.openClientModal)) return;
        if (dialog.section === "leads" && !(win.convertLead && win.canonicalLeadRow?.(dialog.id))) return;
        root = doc.documentElement;
        root.dataset.rpDialogOnly = "1";
        invoked = true;
        try {
          if (dialog.section === "leads") {
            pending = true;
            void win.convertLead!(dialog.id).then(() => { pending = false; }, () => void finish(true));
          } else if (dialog.id) win.openClientContactProfile!(dialog.id);
          else win.openClientModal!();
        } catch { void finish(true); }
        return;
      }
      const modal = Boolean(doc.querySelector("#app > .modal-backdrop"));
      if (modal) seen = true;
      setPainted(modal);
      if (!modal && !pending && (seen || dialog.section === "leads")) void finish();
    }, 120);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (root) delete root.dataset.rpDialogOnly;
      if (wanted.current === target) wanted.current = null;
      setPainted(false);
    };
  }, [dialog, visible, show, pathname]);

  // The load event waits for every picture. The page is already usable once its body is there,
  // and the "opening" cover should not sit on top of it.
  useEffect(() => {
    if (!first || ready) return;
    const timer = window.setInterval(() => {
      const doc = frame.current?.contentDocument;
      if (!doc || doc.readyState === "loading" || !doc.body || doc.body.childElementCount < 1) return;
      setReady(true);
      show();
    }, 250);
    return () => window.clearInterval(timer);
  }, [first, ready, show]);

  const onLoad = useCallback(() => {
    setReady(true);
    show();
  }, [show]);

  if (!first) return null;
  const shown = visible || Boolean(dialog && painted);
  // Parked, the frame must not be position:fixed. On iPhone that layer stays
  // painted over the page (a thin edge plus the green «Сохранено» toast) even
  // when a class asks for display:none.
  return (
    <>
    {dialog && !painted ? <div className="fixed inset-0 z-50 grid place-items-center bg-black/20" role="status"><span style={{background:"var(--rp-panel)", color:"var(--rp-ink)",padding:"1rem"}}>Открываю окно…</span></div> : null}
    <div
      className={cn("rp-crm-working-section", shown ? "is-shown fixed z-10" : "is-parked")}
      hidden={shown ? undefined : true}
      aria-hidden={shown ? undefined : true}
    >
      {visible && !ready ? <div className="rp-crm-working-skeleton" role="status">Открываю раздел…</div> : null}
      <WorkingFrame ref={setFrame} src={first} title={dialog ? "Действия с клиентом" : title} onLoad={onLoad} className="bg-transparent" />
    </div>
    </>
  );
}
