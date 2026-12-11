"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BellIcon, MessageSquareIcon } from "lucide-react";

import { readWorkingCrm } from "@/features/crm-shell/working-frame";
import { cn } from "@/lib/utils";

type Counts = { notices: number; messages: number };
type CountsWindow = { crmUnreadCounts?: () => Counts; parseHash?: () => void; render?: () => void };

function Badge({ count }: { count: number }) {
  if (!count) return null;
  return (
    <span data-crm-unread-count className="bg-destructive absolute -top-1 -right-1 flex min-w-[18px] items-center justify-center rounded-full px-1 text-[10px] leading-[18px] font-bold text-white">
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
export function UnreadBell({ className }: { className?: string }) {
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

  const button = "rp-crm-surface text-foreground hover:bg-accent relative inline-flex size-10 items-center justify-center rounded-lg border transition-colors";
  return (
    <div className={cn("flex items-center gap-1 sm:gap-2", className)} data-crm-unread>
      <Link
        data-crm-header-action="messages"
        href="/crm/section/inbox"
        onClick={reopen("/crm/section/inbox", "#/inbox")}
        className={cn(button, counts.messages ? "border-destructive text-destructive" : "")}
        aria-current={pathname === "/crm/section/inbox" ? "page" : undefined}
        title="Сообщения клиентов: SMS и WhatsApp"
        aria-label={`Сообщения клиентов${counts.messages ? `: непрочитанных ${counts.messages}` : ""}`}
      >
        <MessageSquareIcon className="size-5" strokeWidth={2.3} aria-hidden="true" />
        <Badge count={counts.messages} />
      </Link>
      <Link data-crm-header-action="notices" href="/crm/section/notifications" onClick={reopen("/crm/section/notifications", "#/notifications")} className={button} title="Уведомления" aria-label={`Уведомления${counts.notices ? `: непрочитанных ${counts.notices}` : ""}`} aria-current={pathname === "/crm/section/notifications" ? "page" : undefined}>
        <BellIcon className="size-5" strokeWidth={2.3} aria-hidden="true" />
        <Badge count={counts.notices} />
      </Link>
    </div>
  );
}
