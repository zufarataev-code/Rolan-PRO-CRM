// Client hours on the server: decide, queue, and send the queue at the next window start.
// The rule itself is in core.ts (pure) and worker.ts (no database).
import { Prisma } from "@prisma/client";

import { sendPrimaryGmail } from "@/features/gmail/service";
import { sendSms, sendWhatsApp, WHATSAPP_WINDOW_CLOSED, whatsappSessionOpen } from "@/features/twilio/service";
import { prisma } from "@/lib/db";

import {
  clientContactsFromWorkspace,
  clientSendAtLabel,
  decideClientSend,
  emailKey,
  isStaffRecipient,
  normalizeClientHoursSettings,
  orderWeekendAgreed,
  phoneKey,
  queuedChatMessage,
  staffContactsFromWorkspace,
  LIVE_CONVERSATION_MINUTES,
  type ClientHoursSettings,
} from "./core";
import { CALLBACK_HELD_KINDS, QUEUE_UNRECORDED_ERROR, clientMessageDedupeKey, queueRowHeldByCallback, runClientQueueCycle, type ClientMessageDraft, type QueueRow, type QueueStore } from "./worker";

const WORKSPACE_ID = "primary";
type Row = Record<string, unknown>;

async function workspacePayload(): Promise<Row | null> {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
  return workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as Row) : null;
}

/** Настройки → Автосвязь с клиентами → «Часы для клиентов». Missing = 8:00–18:00 every day. */
export async function readClientHoursSettings(payload?: Row | null): Promise<ClientHoursSettings> {
  const source = payload === undefined ? await workspacePayload() : payload;
  const settings = source?.settings && typeof source.settings === "object" ? (source.settings as Row).clientHours : undefined;
  return normalizeClientHoursSettings(settings);
}

async function isStaff(to: { phone?: string | null; email?: string | null }, payload: Row | null) {
  const emails = to.email
    ? (await prisma.user.findMany({ where: { email: { equals: emailKey(to.email), mode: "insensitive" } }, select: { email: true } })).map((user) => user.email)
    : [];
  return isStaffRecipient(to, staffContactsFromWorkspace(payload, emails));
}

/** When the client last wrote to us on this phone (SMS or WhatsApp) or email. */
async function lastInboundAt(to: { phone?: string | null; email?: string | null }, now: Date) {
  const since = new Date(now.getTime() - LIVE_CONVERSATION_MINUTES * 60_000);
  const dates: Date[] = [];
  const phone = phoneKey(to.phone);
  if (phone) {
    const message = await prisma.twilioMessage.findFirst({
      where: { direction: "in", from_number: { endsWith: phone }, sent_at: { gte: since } },
      orderBy: { sent_at: "desc" },
      select: { sent_at: true },
    });
    if (message) dates.push(message.sent_at);
  }
  const email = emailKey(to.email);
  if (email) {
    const message = await prisma.gmailMessage.findFirst({
      where: { direction: "inbound", sender_email: { equals: email, mode: "insensitive" }, sent_at: { gte: since } },
      orderBy: { sent_at: "desc" },
      select: { sent_at: true },
    });
    if (message) dates.push(message.sent_at);
  }
  return dates.sort((a, b) => b.getTime() - a.getTime())[0] ?? null;
}

export type ClientHoldResult = { scheduled: true; status: "scheduled"; queue_id: string; send_at: string; send_at_label: string; duplicate: boolean };

/** Puts a message in the queue for sendAt. The same message queued twice stays one row. */
export async function queueClientMessage(draft: ClientMessageDraft, sendAt: Date, now = new Date()): Promise<ClientHoldResult> {
  const dedupeKey = clientMessageDedupeKey(draft, sendAt);
  const existing = await prisma.clientMessageQueue.findUnique({ where: { dedupe_key: dedupeKey }, select: { client_message_queue_id: true } });
  let id = existing?.client_message_queue_id ?? "";
  if (!existing) {
    try {
      const created = await prisma.clientMessageQueue.create({
        data: {
          dedupe_key: dedupeKey,
          channel: draft.channel,
          fallback_channel: draft.fallbackChannel ?? null,
          to_address: draft.to.trim(),
          subject: draft.subject ?? null,
          body: draft.body,
          kind: draft.kind,
          legacy_order_id: draft.legacyOrderId ?? null,
          legacy_client_id: draft.legacyClientId ?? null,
          actor_user_id: draft.actorUserId ?? null,
          meta: (draft.meta ?? undefined) as Prisma.InputJsonValue | undefined,
          send_after: sendAt,
          weekend_agreed: draft.weekendAgreed === true,
        },
        select: { client_message_queue_id: true },
      });
      id = created.client_message_queue_id;
    } catch (error) {
      // Two clicks at the same moment: the unique key keeps one row.
      if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")) throw error;
      const raced = await prisma.clientMessageQueue.findUnique({ where: { dedupe_key: dedupeKey }, select: { client_message_queue_id: true } });
      id = raced?.client_message_queue_id ?? "";
    }
  }
  kickClientMessageQueue();
  return { scheduled: true, status: "scheduled", queue_id: id, send_at: sendAt.toISOString(), send_at_label: clientSendAtLabel(sendAt, now), duplicate: Boolean(existing) };
}

/**
 * The gate every client send goes through. Returns null when the message may go now (client hours,
 * a staff recipient, a reply in a live conversation, or client hours turned off); otherwise queues it
 * and returns when it will go. audience "staff" is for team notices sent through the same API.
 */
export async function holdForClientHours(
  draft: ClientMessageDraft,
  options: {
    audience?: "staff" | "client" | null;
    /** Company mailbox: hold only mail tied to a project or sent to a known client (not suppliers). */
    onlyKnownClients?: boolean;
    now?: Date;
  } = {},
): Promise<ClientHoldResult | null> {
  if (options.audience === "staff") return null;
  // A message the provider would refuse anyway (bad number or address, empty text) is not queued:
  // the normal send path answers with its error now, while the manager is still looking.
  if (draft.channel === "email" ? !emailKey(draft.to) : !phoneKey(draft.to)) return null;
  const media = draft.meta ? draft.meta.media : null;
  if (!draft.body.trim() && !(Array.isArray(media) && media.length)) return null;
  const now = options.now ?? new Date();
  const payload = await workspacePayload();
  const settings = await readClientHoursSettings(payload);
  if (!settings.enabled) return null;
  const to = draft.channel === "email" ? { email: draft.to } : { phone: draft.to };
  if (options.onlyKnownClients && !draft.legacyOrderId && !draft.legacyClientId && !isStaffRecipient(to, clientContactsFromWorkspace(payload))) return null;
  const staff = await isStaff(to, payload);
  const weekendAgreed = orderWeekendAgreed(payload, draft.legacyOrderId, now);
  const decision = decideClientSend({ now, settings, staff, weekendAgreed, lastInboundAt: staff ? null : await lastInboundAt(to, now) });
  if (decision.send === "now") return null;
  return queueClientMessage({ ...draft, weekendAgreed }, decision.sendAt, now);
}

/** SMS and WhatsApp that wait for client hours, and those that did not go in the last 7 days. */
export async function listScheduledChatMessages(now = new Date()) {
  const rows = await prisma.clientMessageQueue.findMany({
    where: {
      channel: { in: ["sms", "whatsapp"] },
      OR: [
        { status: { in: ["queued", "sending"] } },
        // «Went, but not marked as sent» is in the Twilio messages already, as a sent one.
        { status: "failed", last_error: { not: QUEUE_UNRECORDED_ERROR }, send_after: { gte: new Date(now.getTime() - 7 * 86_400_000) } },
      ],
    },
    orderBy: { created_at: "desc" },
    take: 200,
  });
  return rows.map((row) => queuedChatMessage(row, now));
}

/** For marketing broadcasts: when a broadcast started now may go out (null = now). */
export async function clientBroadcastSendAt(now = new Date()) {
  const settings = await readClientHoursSettings();
  const decision = decideClientSend({ now, settings, staff: false });
  return decision.send === "later" ? decision.sendAt : null;
}

type QueueDbRow = Awaited<ReturnType<typeof prisma.clientMessageQueue.findMany>>[number];

function asQueueRow(row: QueueDbRow): QueueRow {
  const meta = row.meta && typeof row.meta === "object" && !Array.isArray(row.meta) ? (row.meta as Row) : null;
  return {
    id: row.client_message_queue_id,
    channel: row.channel as QueueRow["channel"],
    fallbackChannel: row.fallback_channel === "sms" ? "sms" : null,
    to: row.to_address,
    subject: row.subject,
    body: row.body,
    kind: row.kind,
    legacyOrderId: row.legacy_order_id,
    legacyClientId: row.legacy_client_id,
    actorUserId: row.actor_user_id,
    meta,
    attempts: row.attempts,
    sendAfter: row.send_after,
    weekendAgreed: row.weekend_agreed,
  };
}

const store: QueueStore = {
  async failStale(cutoff) {
    const stale = await prisma.clientMessageQueue.updateMany({
      where: { status: "sending", claimed_at: { lt: cutoff } },
      data: { status: "failed", last_error: "Сервер перезапустился во время отправки. Не отправлено повторно: проверьте вручную." },
    });
    return stale.count;
  },
  async due(now, limit, filter) {
    const rows = await prisma.clientMessageQueue.findMany({
      where: { status: "queued", send_after: { lte: now }, ...(filter?.onlyWeekendAgreed ? { weekend_agreed: true } : {}) },
      orderBy: [{ created_at: "asc" }],
      take: limit,
    });
    return rows.map(asQueueRow);
  },
  async claim(id, now) {
    const claimed = await prisma.clientMessageQueue.updateMany({
      where: { client_message_queue_id: id, status: "queued" },
      data: { status: "sending", claimed_at: now, attempts: { increment: 1 } },
    });
    return claimed.count === 1;
  },
  async markSent(id, result) {
    await prisma.clientMessageQueue.update({
      where: { client_message_queue_id: id },
      data: { status: "sent", sent_at: result.now, provider_id: result.providerId, sent_channel: result.channel, last_error: null },
    });
  },
  async markRetry(id, result) {
    await prisma.clientMessageQueue.update({
      where: { client_message_queue_id: id },
      data: { status: "queued", send_after: result.retryAt, last_error: result.error, claimed_at: null },
    });
  },
  async markFailed(id, result) {
    await prisma.clientMessageQueue.update({ where: { client_message_queue_id: id }, data: { status: "failed", last_error: result.error } });
  },
  async markCancelled(id, result) {
    await prisma.clientMessageQueue.updateMany({ where: { client_message_queue_id: id, status: "queued" }, data: { status: "cancelled", last_error: result.error } });
  },
};

/** One read of the working CRM per pass, only if an automatic message is due. */
function callbackHoldBack(now: Date) {
  let payload: Promise<Row | null> | null = null;
  return async (row: QueueRow) => {
    if (!CALLBACK_HELD_KINDS.includes(row.kind) || !row.legacyOrderId) return null;
    payload ??= workspacePayload();
    return queueRowHeldByCallback(row, await payload, now);
  };
}

function metaString(row: QueueRow, key: string) {
  const value = row.meta?.[key];
  return typeof value === "string" && value ? value : null;
}

/** Files attached in the CRM dialog (storage keys), kept with the waiting message. */
function rowMedia(row: QueueRow) {
  return Array.isArray(row.meta?.media) ? (row.meta?.media as Array<{ key: string; contentType: string }>) : [];
}

const senders = {
  async sms(row: QueueRow) {
    const proposalId = metaString(row, "proposalId");
    const clientRef = metaString(row, "client_ref");
    const sent = await sendSms({
      to: row.to, body: row.body, orderId: row.legacyOrderId, clientId: row.legacyClientId, actorUserId: row.actorUserId,
      rawPayload: { client_hours_queue_id: row.id, ...(proposalId ? { proposal_id: proposalId } : {}), ...(clientRef ? { client_ref: clientRef } : {}) },
      media: rowMedia(row),
    });
    return sent.sid;
  },
  async whatsapp(row: QueueRow) {
    const media = rowMedia(row);
    // Twilio 63016: outside the client's 24-hour WhatsApp window the message would only come back undelivered,
    // so a message with an SMS fallback goes as an SMS straight away (the worker catches this and sends it).
    if (row.fallbackChannel === "sms" && !(await whatsappSessionOpen(row.to))) throw new Error(WHATSAPP_WINDOW_CLOSED);
    const proposalId = metaString(row, "proposalId");
    const sent = await sendWhatsApp({
      to: row.to, body: row.body, orderId: row.legacyOrderId, clientId: row.legacyClientId, actorUserId: row.actorUserId,
      rawPayload: {
        client_hours_queue_id: row.id,
        ...(row.fallbackChannel === "sms" && !media.length ? { sms_fallback: true } : {}),
        ...(proposalId ? { proposal_id: proposalId } : {}),
      },
      media,
    });
    return sent.sid;
  },
  async email(row: QueueRow) {
    const sent = await sendPrimaryGmail({
      to: row.to,
      subject: row.subject || "Rolan PRO",
      body: row.body,
      threadId: metaString(row, "threadId"),
      inReplyTo: metaString(row, "inReplyTo"),
      legacyOrderId: row.legacyOrderId,
      legacyClientId: row.legacyClientId,
      // The «От кого» mailbox was checked against its writer when the letter was queued.
      fromChecked: metaString(row, "from"),
    });
    // Gmail already sent it: a failed log line must not count as a failed send (that would resend it).
    await prisma.activityLog
      .create({
        data: {
          actor_user_id: row.actorUserId,
          entity_type: "gmail_message",
          entity_id: null,
          action_key: "gmail.message.sent",
          message: `Email sent to ${row.to} at the start of client hours.`,
          metadata: { gmail_message_id: sent.id, legacy_order_id: row.legacyOrderId ?? null, client_hours_queue_id: row.id },
        },
      })
      .catch((error) => console.error("[client-hours] activity log failed", error instanceof Error ? error.message : error));
    return sent.id ?? null;
  },
};

let running = false;

export async function runClientMessageQueueCycle(now = new Date()) {
  if (running) return null;
  running = true;
  try {
    return await runClientQueueCycle({ now, settings: await readClientHoursSettings(), store, senders, clock: () => new Date(), holdBack: callbackHoldBack(now) });
  } finally {
    running = false;
  }
}

let kickTimer: ReturnType<typeof setTimeout> | null = null;

/** A message queued with client hours turned off (or due already) does not wait for the next tick. */
export function kickClientMessageQueue(delayMs = 2000) {
  if (kickTimer) return;
  kickTimer = setTimeout(() => {
    kickTimer = null;
    runClientMessageQueueCycle().catch((error) => console.error("[client-hours] queue cycle failed", error instanceof Error ? error.message : error));
  }, delayMs);
  kickTimer.unref?.();
}

/** Started once per server process from instrumentation.ts. Every minute; the queue survives restarts in PostgreSQL. */
export function startClientMessageQueueScheduler() {
  const holder = globalThis as unknown as Record<string, unknown>;
  if (holder.__rolanproClientMessageQueue) return;
  holder.__rolanproClientMessageQueue = setInterval(() => {
    runClientMessageQueueCycle().catch((error) => console.error("[client-hours] queue cycle failed", error instanceof Error ? error.message : error));
  }, 60 * 1000);
}

/** For the CRM screen: what waits for client hours (newest first) and what failed. */
export async function listClientMessageQueue(input: { orderId?: string | null; limit?: number } = {}) {
  const rows = await prisma.clientMessageQueue.findMany({
    where: { status: { in: ["queued", "sending", "failed"] }, ...(input.orderId ? { legacy_order_id: input.orderId } : {}) },
    orderBy: [{ send_after: "asc" }, { created_at: "asc" }],
    take: Math.min(Math.max(input.limit ?? 100, 1), 200),
  });
  return rows.map((row) => ({
    id: row.client_message_queue_id,
    channel: row.channel,
    to: row.to_address,
    subject: row.subject,
    body: row.body,
    kind: row.kind,
    status: row.status,
    send_after: row.send_after.toISOString(),
    last_error: row.last_error,
    legacy_order_id: row.legacy_order_id,
    created_at: row.created_at.toISOString(),
  }));
}

/** A manager takes a waiting message back before it goes. */
export async function cancelClientMessage(id: string) {
  const cancelled = await prisma.clientMessageQueue.updateMany({ where: { client_message_queue_id: id, status: "queued" }, data: { status: "cancelled" } });
  return cancelled.count === 1;
}
