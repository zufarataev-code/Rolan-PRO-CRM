/**
 * The counts of 💬 and 🔔 in the top bar of the new frame (inbox-badges.tsx), read from the working CRM
 * open behind the new screens — the same functions its own top bar uses, so the filters of access stay its own.
 */
export type InboxWindow = {
  cloudWorkspaceReady?: () => boolean;
  unreadInboundClientMessages?: () => unknown[];
  unreadCount?: () => number;
  markAllRead?: () => void;
};

export type InboxCounts = { messages: number; notices: number };

/** The counts the working CRM shows in its own top bar; null until it has the server's data. */
export function readInboxCounts(win: InboxWindow): InboxCounts | null {
  if (win.cloudWorkspaceReady?.() !== true) return null;
  if (typeof win.unreadInboundClientMessages !== "function" || typeof win.unreadCount !== "function") return null;
  const messages = win.unreadInboundClientMessages();
  const notices = Number(win.unreadCount());
  return { messages: Array.isArray(messages) ? messages.length : 0, notices: Number.isFinite(notices) ? notices : 0 };
}

/** Short enough for the red dot on the button. */
export const inboxBadgeText = (count: number) => (count > 99 ? "99+" : String(count));
