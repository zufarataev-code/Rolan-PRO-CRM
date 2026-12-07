"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { BellIcon, MessageCircleIcon } from "lucide-react";

import { cn } from "@/lib/utils";
import { peekWorkingCrm, runInWorkingCrm } from "@/features/crm-shell/working-frame";
import { inboxBadgeText, readInboxCounts, type InboxCounts, type InboxWindow } from "@/features/crm-shell/inbox-counts";

/**
 * Owner, 2026-12-07 (call): «У Данила открыта новая главная CRM, и в её верхнюю панель ещё не добавили
 * сообщения и колокольчик… Пока эти значки есть в прежнем интерфейсе». — «Ну, перенеси.»
 *
 * The same two buttons as the top bar of the working CRM, with the same counts: 💬 unread SMS and WhatsApp
 * from clients (unreadInboundClientMessages — only messages of projects this person may open, the same
 * filter as before) and 🔔 unread notices of this person (unreadCount). The counts are read from the
 * working CRM that is open behind the new screens; nothing is counted twice and no rule of access changes.
 * A press opens the working CRM's own inbox or notices inside the new frame.
 */

function useInboxCounts() {
  const [counts, setCounts] = useState<InboxCounts>({ messages: 0, notices: 0 });
  useEffect(() => {
    const tick = () => {
      const next = peekWorkingCrm<InboxWindow, InboxCounts | null>(readInboxCounts);
      if (next) setCounts((current) => (current.messages === next.messages && current.notices === next.notices ? current : next));
    };
    tick();
    const timer = window.setInterval(tick, 3000);
    return () => window.clearInterval(timer);
  }, []);
  return counts;
}

/** Notices are marked read as they open, as the bell of the working CRM did. */
function markNoticesRead() {
  void runInWorkingCrm<InboxWindow, void>(
    (win) => typeof win.markAllRead === "function" && win.cloudWorkspaceReady?.() === true,
    (win) => win.markAllRead?.(),
  );
}

const button = "relative inline-flex size-10 shrink-0 items-center justify-center rounded-lg border border-transparent transition-colors hover:bg-accent hover:text-accent-foreground";
const dot = "absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] leading-none font-black text-white";

export function InboxBadges({ className }: { className?: string }) {
  const { messages, notices } = useInboxCounts();
  return (
    <div className={cn("flex items-center gap-1", className)}>
      <Link
        href="/crm/section/messages"
        title="Открыть входящие SMS и WhatsApp"
        aria-label={messages ? `Входящие сообщения: ${messages} новых` : "Входящие сообщения"}
        className={cn(button, messages ? "border-rose-200 bg-rose-50 text-rose-700" : "text-foreground/80")}
      >
        <MessageCircleIcon className="size-5" />
        {messages ? <span className={dot}>{inboxBadgeText(messages)}</span> : null}
      </Link>
      <Link
        href="/crm/section/notifications"
        onClick={markNoticesRead}
        title="Уведомления"
        aria-label={notices ? `Уведомления: ${notices} новых` : "Уведомления"}
        className={cn(button, "text-foreground/80")}
      >
        <BellIcon className="size-5" />
        {notices ? <span className={dot}>{inboxBadgeText(notices)}</span> : null}
      </Link>
    </div>
  );
}
