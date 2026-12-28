// The client message queue without the database: what to send, in which order, and what happens on a failure.
// queue.ts wires it to PostgreSQL, Twilio and Gmail; tests pass stand-ins.
import { createHash } from "node:crypto";

import { legacyCallbackPausedUntil } from "@/features/sales/legacy-callback-pause";

import { isClientSendWindow, withWeekendAgreed, type ClientHoursSettings } from "./core";

export type ClientChannel = "sms" | "whatsapp" | "email";

export type ClientMessageDraft = {
  channel: ClientChannel;
  /** WhatsApp only: if Twilio refuses WhatsApp at 8:00, the same text goes by SMS. */
  fallbackChannel?: "sms" | null;
  to: string;
  subject?: string | null;
  body: string;
  /** What wrote the message: manual_sms, manual_email, proposal, … — for the history. */
  kind: string;
  legacyOrderId?: string | null;
  legacyClientId?: string | null;
  actorUserId?: string | null;
  meta?: Record<string, unknown> | null;
  /** The project's weekend work was agreed: this message may also go on Saturday and Sunday. */
  weekendAgreed?: boolean;
};

export type QueueRow = ClientMessageDraft & { id: string; attempts: number; sendAfter: Date };

/** A message that failed at 8:00 is tried again this many times, 10 minutes apart, then marked failed. */
export const QUEUE_MAX_ATTEMPTS = 3;
export const QUEUE_RETRY_MINUTES = 10;
/** A message stuck in «sending» this long (server restarted mid-send) is never sent again: a person checks it. */
export const QUEUE_STALE_SENDING_MINUTES = 15;
export const QUEUE_BATCH = 25;

/**
 * Same channel, recipient, subject, text, attachments and send time → the same key, so a double click
 * queues one message. Two different photos with the same (or no) caption are two messages.
 */
export function clientMessageDedupeKey(draft: Pick<ClientMessageDraft, "channel" | "to" | "subject" | "body" | "meta">, sendAfter: Date) {
  const to = draft.channel === "email" ? draft.to.trim().toLowerCase() : draft.to.replace(/[^\d+]/g, "");
  const media = draft.meta && Array.isArray(draft.meta.media) ? JSON.stringify(draft.meta.media) : "";
  const raw = [draft.channel, to, (draft.subject ?? "").trim(), draft.body.trim(), media, sendAfter.toISOString()].join("\u0001");
  return createHash("sha256").update(raw).digest("hex");
}

export type QueueStore = {
  /** «sending» rows older than the cutoff become «failed» (never resent). Returns how many. */
  failStale(cutoff: Date, now: Date): Promise<number>;
  /** Queued rows due by now, oldest first; onlyWeekendAgreed = on a weekend, only rows allowed on weekends. */
  due(now: Date, limit: number, filter?: { onlyWeekendAgreed?: boolean }): Promise<QueueRow[]>;
  /** queued → sending; false if another server process took it first. */
  claim(id: string, now: Date): Promise<boolean>;
  markSent(id: string, result: { providerId: string | null; channel: ClientChannel; now: Date }): Promise<void>;
  markRetry(id: string, result: { error: string; retryAt: Date }): Promise<void>;
  markFailed(id: string, result: { error: string }): Promise<void>;
  /** queued → cancelled with the reason (a pause «Перезвонить»); never sent later. */
  markCancelled(id: string, result: { error: string }): Promise<void>;
};

export type QueueSenders = Record<ClientChannel, (row: QueueRow) => Promise<string | null>>;

export type QueueCycleResult = { skipped?: "outside_hours"; sent: number; retried: number; failed: number; stale: number; unrecorded: number; cancelled: number };

/** Automatic messages a «Перезвонить» holds back. Manual messages and visit confirmations still go. */
export const CALLBACK_HELD_KINDS: readonly string[] = ["deposit_reminder"];

/**
 * Why an automatic message already in the queue must not go now: the client asked to be called back later
 * (Owner, 2026-12-26: no automatic messages until then, and no burst after). Null = send as usual.
 */
export function queueRowHeldByCallback(row: Pick<QueueRow, "kind" | "legacyOrderId">, payload: unknown, now: Date) {
  if (!CALLBACK_HELD_KINDS.includes(row.kind) || !row.legacyOrderId) return null;
  const until = legacyCallbackPausedUntil(payload, row.legacyOrderId, now);
  if (!until) return null;
  const day = new Intl.DateTimeFormat("ru-RU", { timeZone: "America/Los_Angeles", day: "numeric", month: "long" }).format(until);
  return `Не отправлено: клиент просил перезвонить, автосообщения на паузе до ${day}.`;
}

/** Written on a message the provider accepted but the database could not mark as sent: never resent. */
export const QUEUE_UNRECORDED_ERROR = "Ушло клиенту, но отметка «отправлено» не сохранилась. Повторно не отправляется: проверьте вручную.";

function errorText(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 300);
}

/**
 * One pass over the queue. Sends nothing outside client hours (also when the hours were changed after
 * a message was queued). Sends one message at a time, oldest first, so the client gets them in order.
 */
export async function runClientQueueCycle(input: {
  now: Date;
  settings: ClientHoursSettings;
  store: QueueStore;
  senders: QueueSenders;
  /** The time before each message (sending 25 can run past 18:00). Defaults to `now`. */
  clock?: () => Date;
  /** A reason to cancel this row instead of sending it (a pause «Перезвонить»), or null. */
  holdBack?: (row: QueueRow) => Promise<string | null>;
}): Promise<QueueCycleResult> {
  const { now, settings, store, senders } = input;
  const clock = input.clock ?? (() => now);
  const stale = await store.failStale(new Date(now.getTime() - QUEUE_STALE_SENDING_MINUTES * 60_000), now);
  const result: QueueCycleResult = { sent: 0, retried: 0, failed: 0, stale, unrecorded: 0, cancelled: 0 };
  if (settings.enabled && !isClientSendWindow(now, withWeekendAgreed(settings, true))) return { ...result, skipped: "outside_hours" };
  // Saturday or Sunday with weekends off: only projects whose weekend work was agreed.
  const onlyWeekendAgreed = settings.enabled && !isClientSendWindow(now, settings);
  const rows = await store.due(now, QUEUE_BATCH, { onlyWeekendAgreed });
  for (const row of rows) {
    if (onlyWeekendAgreed && !row.weekendAgreed) continue;
    // The window may close while the batch is going out: the rest waits for the next window.
    const at = clock();
    if (settings.enabled && !isClientSendWindow(at, withWeekendAgreed(settings, row.weekendAgreed))) break;
    // Queued before the manager set «Перезвонить»: checked again right before it would go.
    const held = input.holdBack ? await input.holdBack(row).catch(() => null) : null;
    if (held) {
      await store.markCancelled(row.id, { error: held });
      result.cancelled += 1;
      continue;
    }
    if (!(await store.claim(row.id, at))) continue;
    const attempts = row.attempts + 1;
    let delivered: { providerId: string | null; channel: ClientChannel } | null = null;
    try {
      let channel: ClientChannel = row.channel;
      let providerId: string | null;
      try {
        providerId = await senders[row.channel](row);
      } catch (error) {
        if (row.channel !== "whatsapp" || row.fallbackChannel !== "sms") throw error;
        channel = "sms";
        providerId = await senders.sms(row);
      }
      delivered = { providerId, channel };
    } catch (error) {
      if (attempts < QUEUE_MAX_ATTEMPTS) {
        await store.markRetry(row.id, { error: errorText(error), retryAt: new Date(now.getTime() + QUEUE_RETRY_MINUTES * 60_000) });
        result.retried += 1;
      } else {
        await store.markFailed(row.id, { error: errorText(error) });
        result.failed += 1;
      }
      continue;
    }
    if (!delivered) continue;
    // The client has it. A database error from here on must never put it back in the queue.
    try {
      await store.markSent(row.id, { ...delivered, now: at });
      result.sent += 1;
    } catch {
      result.unrecorded += 1;
      // If this write fails too, the row stays «sending» and failStale marks it failed: still never resent.
      await store.markFailed(row.id, { error: QUEUE_UNRECORDED_ERROR }).catch(() => undefined);
    }
  }
  return result;
}
