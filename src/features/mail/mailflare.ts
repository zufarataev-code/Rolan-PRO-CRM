import type { GmailConnection, Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";
import {
  buildMailflareSendBody,
  mailflareRowToStored,
  mailProviderFromEnv,
  MAILFLARE_ID_PREFIX,
  type MailflareConfig,
  type MailflareMessageRow,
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
async function storeRow(target: StoreTarget, row: MailflareMessageRow, explicit?: { orderId?: string | null; clientId?: string | null }) {
  const stored = mailflareRowToStored(row);
  if (!stored) return null;
  return prisma.gmailMessage.upsert({
    where: { gmail_message_id: stored.gmail_message_id },
    create: {
      ...stored,
      gmail_connection_id: target.gmail_connection_id,
      legacy_client_id: explicit?.clientId ?? null,
      legacy_order_id: explicit?.orderId ?? null,
      raw_headers: { provider: "mailflare" } as Prisma.InputJsonValue,
    },
    update: {
      label_ids: stored.label_ids,
      is_unread: stored.is_unread,
      ...(explicit?.clientId ? { legacy_client_id: explicit.clientId } : {}),
      ...(explicit?.orderId ? { legacy_order_id: explicit.orderId } : {}),
    },
  });
}

/** Sends one plain-text letter from the work mailbox through Mailflare. Returns the CRM message id. */
export async function sendViaMailflare(
  config: MailflareConfig,
  target: StoreTarget | null,
  input: { to: string; subject: string; body: string; threadId?: string | null; inReplyTo?: string | null; legacyOrderId?: string | null; legacyClientId?: string | null },
) {
  const result = await mailflareRequest<{ messageId?: unknown }>(config, "/api/v1/send", {
    method: "POST",
    body: JSON.stringify(buildMailflareSendBody(config, input)),
  });
  const messageId = typeof result?.messageId === "string" ? result.messageId : "";
  if (!messageId) throw new Error("Mailflare did not return the sent message id.");
  // A reply stays in the CRM thread it was written in; a new letter starts its own thread.
  const threadId = input.threadId?.startsWith(MAILFLARE_ID_PREFIX) ? input.threadId.slice(MAILFLARE_ID_PREFIX.length) : messageId;
  if (target) {
    await storeRow(target, {
      id: messageId,
      direction: "outbound",
      fromAddr: config.from,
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
  return { id: `${MAILFLARE_ID_PREFIX}${messageId}`, threadId: `${MAILFLARE_ID_PREFIX}${threadId}` };
}

/** Pulls the newest letters of the work mailbox into the CRM (both directions). */
export async function syncMailflare(config: MailflareConfig, target: StoreTarget, limit = 100) {
  const query = new URLSearchParams({ mailboxId: config.mailboxId, limit: String(Math.min(Math.max(limit, 1), 100)) });
  const result = await mailflareRequest<{ messages?: MailflareMessageRow[] }>(config, `/api/v1/messages?${query}`);
  const rows = Array.isArray(result?.messages) ? result.messages : [];
  let stored = 0;
  for (const row of rows) {
    if (await storeRow(target, row)) stored += 1;
  }
  return { synced: stored, estimated: rows.length };
}
