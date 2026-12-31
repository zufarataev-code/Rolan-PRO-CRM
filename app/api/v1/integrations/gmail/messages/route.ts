import { NextRequest } from "next/server";

import { holdForClientHours } from "@/features/client-hours/queue";
import { isGmailUserLabelId } from "@/features/gmail/labels";
import { managerMailFilter } from "@/features/gmail/manager-mail";
import { primaryGmailConnection, sendPrimaryGmail } from "@/features/gmail/service";
import { gmailAliasMailboxes, gmailAliasReadFilter, gmailRowMailbox } from "@/features/mail/gmail-aliases-core";
import { sendingMailbox } from "@/features/mail/mailflare-core";
import { activeMailflare, mailboxOfRow, mailboxReadFilter, mailViewerOf } from "@/features/mail/mailflare";
import { ROLE_CODES } from "@/lib/auth/constants";
import { requireRequestSession } from "@/lib/auth/server";
import { prisma } from "@/lib/db";
import { apiError, apiSuccess } from "@/lib/http/api-response";

const ROLES = [ROLE_CODES.OWNER, ROLE_CODES.MANAGER] as const;

export async function GET(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Gmail access denied.");
  const query = request.nextUrl.searchParams.get("q")?.trim().slice(0, 200) || "";
  const orderId = request.nextUrl.searchParams.get("order_id")?.trim() || "";
  const direction = request.nextUrl.searchParams.get("direction")?.trim() || "";
  const labelId = request.nextUrl.searchParams.get("label_id");
  if (labelId && !isGmailUserLabelId(labelId)) return apiError(400, "invalid_payload", "Invalid Gmail label.");
  const mailbox = request.nextUrl.searchParams.get("mailbox")?.trim().slice(0, 200) || "";
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) return apiSuccess({ messages: [] });
  // With Mailflare each manager has an own mailbox: the owner sees all, a manager the shared info@ plus their own.
  const mailflare = activeMailflare();
  // Gmail mode: managers' addresses are aliases of info@; a letter to or from one is that manager's box.
  const aliasBoxes = mailflare ? null : gmailAliasMailboxes(process.env);
  const viewer = mailViewerOf(auth.session);
  const access = mailflare
    ? mailboxReadFilter(mailflare, viewer, mailbox || null)
    : aliasBoxes ? gmailAliasReadFilter(aliasBoxes, viewer, mailbox || null) : {};
  const hidden = auth.session.roles.includes(ROLE_CODES.OWNER) ? {} : managerMailFilter();
  const messages = await prisma.gmailMessage.findMany({
    where: {
      AND: [access, hidden],
      gmail_connection_id: connection.gmail_connection_id,
      ...(labelId ? { label_ids: { has: labelId } } : {}),
      ...(orderId ? { legacy_order_id: orderId } : {}),
      ...(direction === "inbound" || direction === "outbound" ? { direction } : {}),
      ...(query ? {
        OR: [
          { subject: { contains: query, mode: "insensitive" } },
          { sender_email: { contains: query, mode: "insensitive" } },
          { sender_name: { contains: query, mode: "insensitive" } },
          { snippet: { contains: query, mode: "insensitive" } },
          { recipient_emails: { has: query.toLowerCase() } },
          { body_text: { contains: query, mode: "insensitive" } },
        ],
      } : {}),
    },
    orderBy: { sent_at: "desc" },
    take: 200,
  });
  return apiSuccess({
    messages: messages.map(message => ({
      id: message.gmail_message_id,
      thread_id: message.gmail_thread_id,
      direction: message.direction,
      sender_email: message.sender_email,
      sender_name: message.sender_name,
      recipient_emails: message.recipient_emails,
      cc_emails: message.cc_emails,
      subject: message.subject,
      snippet: message.snippet,
      body: message.body_text,
      is_unread: message.is_unread,
      label_ids: message.label_ids,
      sent_at: message.sent_at,
      legacy_client_id: message.legacy_client_id,
      legacy_order_id: message.legacy_order_id,
      attachments: message.attachment_meta,
      mailbox: mailflare ? mailboxOfRow(mailflare, message) : aliasBoxes ? gmailRowMailbox(aliasBoxes, message, viewer) : null,
    })),
  });
}

export async function POST(request: NextRequest) {
  const auth = await requireRequestSession(request, ROLES);
  if (!auth.ok) return apiError(auth.reason === "forbidden" ? 403 : 401, auth.reason, "Gmail send denied.");
  const body = await request.json().catch(() => null) as null | {
    to?: string;
    subject?: string;
    body?: string;
    thread_id?: string | null;
    in_reply_to?: string | null;
    legacy_order_id?: string | null;
    legacy_client_id?: string | null;
    /** Mailflare or a Gmail alias: the «От кого» mailbox; must be one this user may write from. */
    from?: string | null;
    purpose?: "client_correspondence" | "order_transactional" | "marketing" | "broadcast";
    audience?: "staff" | "client";
  };
  if (body?.purpose === "marketing" || body?.purpose === "broadcast") {
    return apiError(409, "wrong_email_channel", "Marketing and broadcast email must use the separate marketing email service, not the company Gmail account.");
  }
  const to = body?.to?.trim().toLowerCase() || "";
  const subject = body?.subject?.trim() || "";
  const messageBody = body?.body?.trim() || "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to) || !subject || !messageBody) {
    return apiError(400, "invalid_payload", "Valid to, subject and body fields are required.");
  }
  const viewer = mailViewerOf(auth.session);
  const mailflare = activeMailflare();
  // The mailbox is checked here, before the letter can wait in the client-hours queue.
  const aliasBoxes = mailflare ? null : gmailAliasMailboxes(process.env);
  const boxes = mailflare ?? (aliasBoxes ? { mailboxes: aliasBoxes } : null);
  const fromMailbox = boxes ? sendingMailbox(boxes, viewer, body?.from ?? null) : null;
  if (boxes && !fromMailbox) return apiError(403, "mailbox_forbidden", "This mailbox is not available to you.");
  try {
    // Owner, 2026-12-17: a client gets email only in client hours (8:00–18:00 LA); outside them it waits
    // in the queue and goes at the next 8:00. A reply to a client who wrote within the hour goes at once.
    // Mail to suppliers and partners (no project, not a client in the CRM) is not held.
    const held = await holdForClientHours(
      {
        channel: "email",
        to,
        subject,
        body: messageBody,
        kind: "manual_email",
        legacyOrderId: body?.legacy_order_id ?? null,
        legacyClientId: body?.legacy_client_id ?? null,
        actorUserId: auth.session.user.user_id,
        meta: { threadId: body?.thread_id ?? null, inReplyTo: body?.in_reply_to ?? null, from: fromMailbox?.address ?? null },
      },
      { audience: body?.audience === "staff" ? "staff" : "client", onlyKnownClients: true },
    );
    if (held) return apiSuccess(held);
    const sent = await sendPrimaryGmail({
      to,
      subject,
      body: messageBody,
      threadId: body?.thread_id,
      inReplyTo: body?.in_reply_to,
      legacyOrderId: body?.legacy_order_id,
      legacyClientId: body?.legacy_client_id,
      fromChecked: fromMailbox?.address ?? null,
    });
    await prisma.activityLog.create({
      data: {
        actor_user_id: auth.session.user.user_id,
        entity_type: "gmail_message",
        entity_id: null,
        action_key: "gmail.message.sent",
        message: `Email sent to ${to}.`,
        metadata: { gmail_message_id: sent.id, legacy_order_id: body?.legacy_order_id || null, from: sent.from ?? null },
      },
    });
    return apiSuccess({ message_id: sent.id, thread_id: sent.threadId });
  } catch (error) {
    return apiError(502, "gmail_send_failed", error instanceof Error ? error.message : "Gmail send failed.");
  }
}
