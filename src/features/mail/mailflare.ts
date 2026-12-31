import type { GmailConnection, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import { gmailAliasMailboxes, gmailRowVisible } from "@/features/mail/gmail-aliases-core";
import {
  buildMailflareSendBody,
  mailflareRowToStored,
  mailProviderFromEnv,
  MAILFLARE_ID_PREFIX,
  sendingMailbox,
  visibleMailboxes,
  type MailflareConfig,
  type MailflareMailbox,
  type MailflareMessageRow,
  type MailViewer,
} from "@/features/mail/mailflare-core";

const REQUEST_TIMEOUT_MS = 20_000;

/** The complete Mailflare setup when the server is switched to it, otherwise null (Gmail stays). */
export function activeMailflare(): MailflareConfig | null {
  return mailProviderFromEnv(process.env).mailflare;
}

async function mailflareRequest<T>(config: MailflareConfig, path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    redirect: "error",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    headers: {
      Authorization: `Bearer ${config.apiKey}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const raw = await response.text();
  let payload: unknown = null;
  try {
    payload = raw ? JSON.parse(raw) : null;
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = payload && typeof payload === "object" && "error" in payload ? (payload as { error: unknown }).error : null;
    // Never echo the key or the request; the status and Mailflare's own short error are enough.
    throw new Error(`Mailflare request failed (${response.status})${typeof error === "string" ? `: ${error.slice(0, 200)}` : ""}.`);
  }
  return payload as T;
}

type StoreTarget = Pick<GmailConnection, "gmail_connection_id">;

/**
 * Mail rows live in gmail_messages, linked to the existing primary connection row,
 * so the mail screen and client cards keep showing one history across the move.
 */
async function storeRow(target: StoreTarget, mailbox: MailflareMailbox, row: MailflareMessageRow, explicit?: { orderId?: string | null; clientId?: string | null }) {
  const stored = mailflareRowToStored(row);
  if (!stored) return null;
  return prisma.gmailMessage.upsert({
    where: { gmail_message_id: stored.gmail_message_id },
    create: {
      ...stored,
      gmail_connection_id: target.gmail_connection_id,
      legacy_client_id: explicit?.clientId ?? null,
      legacy_order_id: explicit?.orderId ?? null,
      // Which mailbox the letter belongs to decides who sees it (owner: all; manager: shared + own).
      raw_headers: { provider: "mailflare", mailbox: mailbox.address } as Prisma.InputJsonValue,
    },
    update: {
      label_ids: stored.label_ids,
      is_unread: stored.is_unread,
      ...(explicit?.clientId ? { legacy_client_id: explicit.clientId } : {}),
      ...(explicit?.orderId ? { legacy_order_id: explicit.orderId } : {}),
    },
  });
}

export type MailflareSendInput = {
  to: string;
  subject: string;
  body: string;
  threadId?: string | null;
  inReplyTo?: string | null;
  legacyOrderId?: string | null;
  legacyClientId?: string | null;
  /** Who writes: decides which mailbox is allowed. Automatic letters (no viewer) go from the shared box. */
  viewer?: MailViewer | null;
  /** The address picked in «От кого»; must be one the viewer may use. */
  from?: string | null;
  /** An address already checked against its writer when the letter was queued (client-hours queue). */
  fromChecked?: string | null;
};

/** Sends one plain-text letter through Mailflare from the chosen mailbox. Returns the CRM message id. */
export async function sendViaMailflare(config: MailflareConfig, target: StoreTarget | null, input: MailflareSendInput) {
  const checked = (input.fromChecked || "").trim().toLowerCase();
  const mailbox = checked ? config.mailboxes.find(box => box.address === checked) ?? null : sendingMailbox(config, input.viewer ?? null, input.from);
  if (!mailbox) throw new Error("This mailbox is not available to you.");
  const result = await mailflareRequest<{ messageId?: unknown }>(config, "/api/v1/send", {
    method: "POST",
    body: JSON.stringify(buildMailflareSendBody(mailbox, input)),
  });
  const messageId = typeof result?.messageId === "string" ? result.messageId : "";
  if (!messageId) throw new Error("Mailflare did not return the sent message id.");
  // A reply stays in the CRM thread it was written in; a new letter starts its own thread.
  const threadId = input.threadId?.startsWith(MAILFLARE_ID_PREFIX) ? input.threadId.slice(MAILFLARE_ID_PREFIX.length) : messageId;
  if (target) {
    await storeRow(target, mailbox, {
      id: messageId,
      direction: "outbound",
      fromAddr: mailbox.address,
      toAddr: input.to,
      subject: input.subject,
      textBody: input.body,
      threadId,
      inReplyTo: input.inReplyTo ?? null,
      read: true,
      status: "sent",
      createdAt: Date.now(),
    }, { orderId: input.legacyOrderId, clientId: input.legacyClientId }).catch(() => null);
  }
  return { id: `${MAILFLARE_ID_PREFIX}${messageId}`, threadId: `${MAILFLARE_ID_PREFIX}${threadId}`, from: mailbox.address };
}

/** Pulls the newest letters of every mailbox (shared and each manager's) into the CRM, both directions. */
export async function syncMailflare(config: MailflareConfig, target: StoreTarget, limit = 100) {
  let stored = 0;
  let estimated = 0;
  for (const mailbox of config.mailboxes) {
    const query = new URLSearchParams({ mailboxId: mailbox.id, limit: String(Math.min(Math.max(limit, 1), 100)) });
    const result = await mailflareRequest<{ messages?: MailflareMessageRow[] }>(config, `/api/v1/messages?${query}`);
    const rows = Array.isArray(result?.messages) ? result.messages : [];
    estimated += rows.length;
    for (const row of rows) {
      if (await storeRow(target, mailbox, row)) stored += 1;
    }
  }
  return { synced: stored, estimated };
}

type StoredMailRow = { gmail_message_id: string; raw_headers: Prisma.JsonValue | null };

/** The mailbox address a stored letter belongs to. Old Gmail letters are the shared info@ history. */
export function mailboxOfRow(config: MailflareConfig, row: StoredMailRow) {
  const headers = row.raw_headers && typeof row.raw_headers === "object" && !Array.isArray(row.raw_headers) ? row.raw_headers as Record<string, unknown> : {};
  const address = typeof headers.mailbox === "string" ? headers.mailbox.toLowerCase() : "";
  if (address) return address;
  return row.gmail_message_id.startsWith(MAILFLARE_ID_PREFIX) ? null : config.from;
}

/** Whether the viewer may open, mark or download from this letter. */
export function canViewMailRow(config: MailflareConfig, viewer: MailViewer, row: StoredMailRow) {
  if (viewer.isOwner) return true;
  const address = mailboxOfRow(config, row);
  return Boolean(address && visibleMailboxes(config, viewer).some(box => box.address === address));
}

/**
 * Database filter for the letters a viewer may see, optionally narrowed to one mailbox.
 * A mailbox the viewer may not see gives an empty list, not an error that would reveal it exists.
 */
export function mailboxReadFilter(config: MailflareConfig, viewer: MailViewer, only?: string | null): Prisma.GmailMessageWhereInput {
  const wanted = (only || "").trim().toLowerCase();
  const visible = visibleMailboxes(config, viewer).filter(box => !wanted || box.address === wanted);
  if (!visible.length) return { gmail_message_id: { equals: "__no_mailbox__" } };
  if (viewer.isOwner && !wanted) return {};
  const OR: Prisma.GmailMessageWhereInput[] = visible.map(box => ({ raw_headers: { path: ["mailbox"], equals: box.address } }));
  if (visible.some(box => box.shared)) OR.push({ NOT: { gmail_message_id: { startsWith: MAILFLARE_ID_PREFIX } } });
  return { OR };
}

/** The mail viewer behind a CRM session: the owner sees every mailbox, anyone else the shared one plus their own. */
export function mailViewerOf(session: { user: { user_id: string; legacy_user_ids?: string[] }; roles: string[] }): MailViewer {
  const userId = session.user.user_id;
  // Only ids linked to this person: a generated card id can belong to someone else's older card.
  const ids = [userId, ...(session.user.legacy_user_ids ?? [])];
  return { userId, isOwner: session.roles.includes("OWNER"), ids: [...new Set(ids)] };
}

/**
 * Whether the viewer may open, mark or download from one stored letter. With Mailflare off and no
 * manager aliases set (one Gmail account for everyone) nothing changes: every mail user sees everything.
 */
export async function mailAccessAllowed(viewer: MailViewer, messageId: string) {
  if (viewer.isOwner) return true;
  const config = activeMailflare();
  // Gmail mode with managers' aliases of info@: a letter only to another manager's alias stays theirs.
  const aliasBoxes = config ? null : gmailAliasMailboxes(process.env);
  if (!config && !aliasBoxes) return true;
  const row = await prisma.gmailMessage.findUnique({
    where: { gmail_message_id: messageId },
    select: { gmail_message_id: true, raw_headers: true, sender_email: true, recipient_emails: true, cc_emails: true },
  });
  if (!row) return false;
  return config ? canViewMailRow(config, viewer, row) : gmailRowVisible(aliasBoxes!, viewer, row);
}
