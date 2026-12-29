import { NextRequest } from "next/server";

import { primaryGmailConnection } from "@/features/gmail/service";
import { sendingMailbox, visibleMailboxes } from "@/features/mail/mailflare-core";
import { activeMailflare, mailboxOfRow, mailViewerOf } from "@/features/mail/mailflare";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

/**
 * The mailboxes this user sees in «Почта» and may write from: with Mailflare the owner gets every box,
 * a manager the shared info@ plus their own. With Gmail there is one account, so the list is empty
 * and the mail screen shows no «Ящики» block and no «От кого» choice.
 */
export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Mail access denied.");
  const mailflare = activeMailflare();
  if (!mailflare) return apiSuccess({ mailboxes: [], default_from: null });
  const viewer = mailViewerOf(auth.session);
  const boxes = visibleMailboxes(mailflare, viewer);
  const unread = new Map<string, number>();
  const connection = await primaryGmailConnection();
  if (connection?.is_active) {
    const rows = await prisma.gmailMessage.findMany({
      where: { gmail_connection_id: connection.gmail_connection_id, is_unread: true, label_ids: { has: "INBOX" } },
      select: { gmail_message_id: true, raw_headers: true },
      take: 2000,
    });
    for (const row of rows) {
      const address = mailboxOfRow(mailflare, row);
      if (address) unread.set(address, (unread.get(address) ?? 0) + 1);
    }
  }
  return apiSuccess({
    mailboxes: boxes.map(box => ({
      address: box.address,
      label: box.label,
      shared: box.shared,
      own: box.userId === viewer.userId,
      unread: unread.get(box.address) ?? 0,
    })),
    default_from: sendingMailbox(mailflare, viewer)?.address ?? null,
  });
}
