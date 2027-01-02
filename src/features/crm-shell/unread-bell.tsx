"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { readWorkingCrm } from "@/features/crm-shell/working-frame";
import { cn } from "@/lib/utils";

type Counts = { notices: number; messages: number };
type CountsWindow = { crmUnreadCounts?: () => Counts; parseHash?: () => void; render?: () => void };

/**
 * Owner, 2026-12-13: «ты забыл про иконку сообщений сверху и уведомления» — the same colour 3D icons as the menu
 * (#746, Microsoft Fluent Emoji, MIT, licence in /brand/menu), so the two controls are seen at a glance.
 */
export const UNREAD_ICONS = { messages: "/brand/menu/messages.webp", notices: "/brand/menu/bell.webp" } as const;

function TopIcon({ src }: { src: string }) {
  // A 72px static file, sized up front so the bar does not jump while it loads; the link's label names it.
  return <img src={src} alt="" aria-hidden="true" width={26} height={26} loading="eager" decoding="async" className="shrink-0" style={{ width: 26, height: 26 }} />;
}

function Badge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span data-crm-unread-count className="bg-destructive ring-background absolute -top-1.5 -right-1.5 flex min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] leading-[20px] font-bold text-white shadow ring-2">
      {count > 99 ? "99+" : count}
    </span>
  );
}

/**
 * The bell and the client messages on every screen of /crm.
 *
 * Owner, 2026-12-07: «ты убрала колокольчик и сообщения сверху — как они должны читать сообщения?». Since the
 * single entrance (#663) the office works in /crm, and the bell lived only in the top bar of the working CRM,
 * which the redrawn screens do not show. Phone pushes do not replace it: here a person at a computer sees how
 * many notices and client messages (SMS, WhatsApp) are unread and opens them in one tap.
 */
export function UnreadBell({ className, clientMessages = true }: { className?: string; clientMessages?: boolean }) {
  const [counts, setCounts] = useState<Counts>({ notices: 0, messages: 0 });

  useEffect(() => {
    const read = () => {
      const next = readWorkingCrm<CountsWindow, Counts | null>((win) => win.crmUnreadCounts?.() ?? null);
      if (next) setCounts((current) => (current.notices === next.notices && current.messages === next.messages ? current : { notices: next.notices, messages: next.messages }));
    };
    read();
    const timer = window.setInterval(read, 4000);
    return () => window.clearInterval(timer);
  }, []);

  // Already on that screen (the window of messages was closed): the same tap opens it again.
  const pathname = usePathname() ?? "";
  // The working CRM may have gone elsewhere meanwhile (a notice opens its project), so its address is set back.
  const reopen = (href: string, hash: string) => () => {
    if (pathname !== href) return;
    readWorkingCrm<CountsWindow, void>((win) => {
      if (win.location.hash !== hash) {
        win.location.hash = hash;
        return;
      }
      win.parseHash?.();
      win.render?.();
    });
  };

  const button = "rp-crm-surface rp-topbar-icon text-foreground hover:bg-accent relative inline-flex size-11 items-center justify-center border transition-colors";
  return (
    <div className={cn("flex items-center gap-2", className)} data-crm-unread>
      {clientMessages ? <span>
      <Link
        href="/crm/section/inbox"
        onClick={reopen("/crm/section/inbox", "#/inbox")}
        className={cn(button, counts.messages ? "border-destructive bg-destructive/10" : "")}
        aria-current={pathname === "/crm/section/inbox" ? "page" : undefined}
        title="Сообщения клиентов: Messenger, WhatsApp, SMS"
        aria-label={`Сообщения клиентов${counts.messages ? `: непрочитанных ${counts.messages}` : ""}`}
      >
        <TopIcon src={UNREAD_ICONS.messages} />
        <Badge count={counts.messages} />
      </Link>
      </span> : null}
      <Link href="/crm/section/notifications" onClick={reopen("/crm/section/notifications", "#/notifications")} className={cn(button, counts.notices ? "border-destructive bg-destructive/10" : "")} title="Уведомления" aria-label={`Уведомления${counts.notices ? `: непрочитанных ${counts.notices}` : ""}`} aria-current={pathname === "/crm/section/notifications" ? "page" : undefined}>
        <TopIcon src={UNREAD_ICONS.notices} />
        <Badge count={counts.notices} />
      </Link>
    </div>
  );
}
