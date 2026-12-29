import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { MessengerContact, MessengerMessage, Prisma } from "@prisma/client";

import { FACEBOOK_MESSENGER_PROVIDER } from "@/features/integrations/facebook-messenger-core";
import { acquireFacebookMessengerLock } from "@/features/integrations/facebook-messenger-db";
import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import {
  attachmentHref,
  attachmentType,
  botIsSilent,
  canReply,
  messagePreview,
  MESSENGER_BOT_PAUSE_MS,
  MESSENGER_FILE_LIMIT_BYTES,
  MESSENGER_PLATFORMS,
  MESSENGER_TEXT_LIMIT,
  MESSENGER_WINDOW_CLOSED,
  planMessages,
  readConversations,
  readOutgoingFiles,
  replyWindowEnds,
  safeAttachmentUrl,
  sendRefusalText,
  type IncomingConversation,
  type MessengerAttachment,
  type MessengerPlatform,
} from "@/features/messenger/core";
import { askMessengerWorker, MessengerWorkerError, messengerWorkerUrl } from "@/features/messenger/worker-client";
import { buildLeadAccessWhere, buildLeadScopeWhere, getRecordManagerScope } from "@/features/sales/access";
import { prisma } from "@/lib/db";
import { localMediaPath, localSignedUrl } from "@/lib/storage/local";
import { buildStorageKey, getSpacesConfig, isAllowedMediaType, isValidStorageKey, presignUrl } from "@/lib/storage/spaces";

type Session = { user: { user_id: string }; roles: string[] };

export class MessengerInboxError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string) {
    super(message);
    this.name = "MessengerInboxError";
  }
}

// ---------------------------------------------------------------------------
// What the Worker brings
// ---------------------------------------------------------------------------

/** Saves one conversation. The same message never gets in twice, whoever brings it first. */
async function saveConversation(conversation: IncomingConversation, fromHistory: boolean) {
  const key = {
    platform: conversation.platform,
    page_id: conversation.pageId,
    external_contact_id: conversation.externalContactId,
  };
  return prisma.$transaction(async (tx) => {
    await acquireFacebookMessengerLock(tx, "messenger-inbox", Object.values(key).join(":"));
    let contact = await tx.messengerContact.upsert({
      where: { platform_page_id_external_contact_id: key },
      create: { ...key, name: conversation.contactName },
      update: conversation.contactName ? { name: conversation.contactName } : {},
    });
    const incoming = conversation.messages;
    if (!incoming.length) return { contact, added: 0, newFromClient: null };

    const times = incoming.map((message) => message.sentAt.getTime());
    const ids = incoming.flatMap((message) => message.externalMessageId ?? []);
    const known = await tx.messengerMessage.findMany({
      where: {
        contact_id: contact.contact_id,
        OR: [
          { external_message_id: { in: ids } },
          { sent_at: { gte: new Date(Math.min(...times) - 60_000), lte: new Date(Math.max(...times) + 60_000) } },
        ],
      },
      select: { message_id: true, external_message_id: true, direction: true, author: true, body: true, sent_at: true },
    });
    const plan = planMessages(
      known.map((row) => ({
        messageId: row.message_id, externalMessageId: row.external_message_id, direction: row.direction,
        author: row.author, body: row.body, sentAt: row.sent_at,
      })),
      incoming,
      fromHistory,
    );
    for (const change of plan.update) {
      await tx.messengerMessage.update({
        where: { message_id: change.messageId },
        data: {
          ...(change.author && { author: change.author }),
          ...(change.externalMessageId && { external_message_id: change.externalMessageId }),
        },
      });
    }
    const created = plan.create.length
      ? await tx.messengerMessage.createMany({
          data: plan.create.map((message) => ({
            contact_id: contact.contact_id,
            external_message_id: message.externalMessageId,
            direction: message.direction,
            author: message.author,
            body: message.text,
            ...(message.attachments.length && { attachments: message.attachments as Prisma.InputJsonValue }),
            status: message.status,
            error_detail: message.error,
            from_history: fromHistory,
            sent_at: message.sentAt,
          })),
          skipDuplicates: true,
        })
      : { count: 0 };

    const latest = (current: Date | null, list: Date[]) =>
      list.reduce<Date | null>((best, at) => (!best || at > best ? at : best), current);
    const lastInbound = latest(contact.last_inbound_at, incoming.filter((message) => message.direction === "in").map((message) => message.sentAt));
    const lastMessage = latest(contact.last_message_at, incoming.map((message) => message.sentAt));
    contact = await tx.messengerContact.update({
      where: { contact_id: contact.contact_id },
      data: { last_inbound_at: lastInbound, last_message_at: lastMessage },
    });
    const newFromClient = fromHistory ? null : plan.create.filter((message) => message.direction === "in").at(-1) ?? null;
    return { contact, added: created.count, newFromClient };
  });
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** A client becomes a lead when they leave a phone; the lead keeps a hash of the Messenger person, not the person. */
export async function linkMessengerContacts(contactIds?: string[]) {
  const contacts = await prisma.messengerContact.findMany({
    where: { lead_id: null, ...(contactIds && { contact_id: { in: contactIds } }) },
    select: { contact_id: true, page_id: true, external_contact_id: true },
    orderBy: { last_message_at: { sort: "desc", nulls: "last" } },
    take: 1000,
  });
  if (!contacts.length) return;
  const [leads, receipts] = await Promise.all([
    prisma.lead.findMany({
      where: { notes: { contains: "Messenger identity: " } },
      select: { lead_id: true, notes: true },
      orderBy: { created_at: "asc" },
    }),
    prisma.$queryRaw<Array<{ hash: string; lead_id: string }>>`
      SELECT a.metadata ->> 'external_contact_hash' AS hash, l.lead_id::text AS lead_id
      FROM activity_log a JOIN leads l ON l.lead_id = a.entity_id
      WHERE a.entity_type = 'lead' AND a.metadata ->> 'external_contact_hash' IS NOT NULL
      ORDER BY a.created_at ASC`,
  ]);
  const byIdentity = new Map<string, string>();
  for (const lead of leads) {
    for (const match of (lead.notes ?? "").matchAll(/Messenger identity: ([0-9a-f]{64})/g)) byIdentity.set(match[1], lead.lead_id);
  }
  const byReceipt = new Map(receipts.map((row) => [row.hash, row.lead_id]));
  for (const contact of contacts) {
    const leadId =
      byIdentity.get(sha256(`${FACEBOOK_MESSENGER_PROVIDER}:${contact.page_id}:${contact.external_contact_id}`)) ??
      byReceipt.get(sha256(`${contact.page_id}:${contact.external_contact_id}`));
    if (leadId) await prisma.messengerContact.update({ where: { contact_id: contact.contact_id }, data: { lead_id: leadId } });
  }
}

/** Gene is silent, so only a person can answer: tell the manager who talks to the client. */
async function tellManager(contact: MessengerContact, message: { text: string; attachments: MessengerAttachment[] }) {
  const last = await prisma.messengerMessage.findFirst({
    where: { contact_id: contact.contact_id, author: "manager", actor_user_id: { not: null } },
    orderBy: { sent_at: "desc" },
    select: { actor_user_id: true },
  });
  if (!last?.actor_user_id) return;
  const { filterUserIdsForNotice } = await import("@/features/notifications/staff-prefs");
  const allowed = await filterUserIdsForNotice([last.actor_user_id], { typeKey: "messenger.client_message", title: "Новое сообщение Messenger", kind: "lead" });
  if (!allowed.length) return;
  await prisma.notification.create({
    data: {
      recipient_user_id: allowed[0],
      entity_type: "messenger_contact",
      entity_id: contact.contact_id,
      type_key: "messenger.client_message",
      title: `💬 ${contact.platform === "instagram" ? "Instagram" : "Messenger"}: ${contact.name ?? "клиент"}`.slice(0, 180),
      message: messagePreview(message.text, message.attachments, 400),
    },
  });
}

/** Reads a file of Meta; every address on the way must be Meta's own. */
async function downloadFromMeta(address: string) {
  let url = safeAttachmentUrl(address);
  for (let hop = 0; url && hop < 4; hop += 1) {
    const response: Response = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(30_000) });
    if (response.status >= 300 && response.status < 400) {
      url = safeAttachmentUrl(new URL(response.headers.get("location") ?? "", url).href);
      continue;
    }
    if (!response.ok || Number(response.headers.get("content-length") ?? 0) > MESSENGER_FILE_LIMIT_BYTES) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    return bytes.length && bytes.length <= MESSENGER_FILE_LIMIT_BYTES ? { bytes, contentType } : null;
  }
  return null;
}

async function storeFile(bytes: Buffer, contentType: string) {
  const key = buildStorageKey({ scope: "messenger", fileName: `client.${contentType.split("/")[1]?.replace("jpeg", "jpg") ?? "bin"}` });
  const spaces = getSpacesConfig();
  if (spaces) {
    const put = await fetch(presignUrl({ config: spaces, method: "PUT", key, expiresSeconds: 900 }), {
      method: "PUT", body: new Uint8Array(bytes), headers: { "content-type": contentType }, signal: AbortSignal.timeout(60_000),
    });
    if (!put.ok) throw new Error(`Storage answered ${put.status}.`);
    return key;
  }
  const path = localMediaPath(key);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, bytes);
  return key;
}

/** Meta's links to photos die in a few days, so what a client sends now is copied to the CRM's storage. */
async function keepClientFiles(externalIds: string[]) {
  const rows = await prisma.messengerMessage.findMany({ where: { external_message_id: { in: externalIds }, direction: "in" } });
  for (const row of rows) {
    const files = attachmentsOf(row);
    if (!files.some((file) => file.url && !file.key)) continue;
    const kept: MessengerAttachment[] = [];
    for (const file of files) {
      const found = file.url && !file.key ? await downloadFromMeta(file.url).catch(() => null) : null;
      kept.push(found && isAllowedMediaType(found.contentType)
        ? { ...file, type: attachmentType(found.contentType), key: await storeFile(found.bytes, found.contentType) }
        : file);
    }
    await prisma.messengerMessage.update({ where: { message_id: row.message_id }, data: { attachments: kept as Prisma.InputJsonValue } });
  }
}

/** The Worker's delivery. The answer names the people whom Gene must not answer now. */
export async function saveMessengerDelivery(payload: unknown) {
  const conversations = readConversations(payload);
  if (!conversations) throw new MessengerInboxError(400, "invalid_payload", "conversations must be a list.");
  const silent: Array<{ platform: MessengerPlatform; external_contact_id: string }> = [];
  for (const conversation of conversations) {
    const saved = await saveConversation(conversation, false);
    if (botIsSilent(saved.contact.bot_paused_until)) {
      silent.push({ platform: conversation.platform, external_contact_id: conversation.externalContactId });
      if (saved.newFromClient) await tellManager(saved.contact, saved.newFromClient).catch((error) => console.error("messenger notice", error));
    }
    if (!saved.contact.lead_id) await linkMessengerContacts([saved.contact.contact_id]).catch((error) => console.error("messenger link", error));
  }
  const withFiles = conversations.flatMap((conversation) => conversation.messages)
    .flatMap((message) => (message.direction === "in" && message.attachments.length && message.externalMessageId) || []);
  // After the answer to the Worker: the bot does not wait for photos.
  if (withFiles.length) void keepClientFiles(withFiles).catch((error) => console.error("messenger files", error));
  return { silent };
}

// ---------------------------------------------------------------------------
// The page's history: what was written before the CRM and what the webhook missed
// ---------------------------------------------------------------------------

const SYNC_EVERY_MS = 60_000;
const SYNC_AFTER_REFUSAL_MS = 10 * 60_000;
const SYNC_PAGES = 40;
const syncState = { running: false, next: { messenger: 0, instagram: 0 }, whole: { messenger: false, instagram: false } };

async function syncPlatform(platform: MessengerPlatform) {
  let after: string | null = null;
  for (let page = 0; page < SYNC_PAGES; page += 1) {
    const result: { conversations?: unknown; after?: string | null } =
      await askMessengerWorker({ action: "conversations", platform, ...(after && { after }) }, 25_000);
    const conversations = readConversations(result) ?? [];
    let added = 0;
    for (const conversation of conversations) added += (await saveConversation(conversation, true)).added;
    after = result.after ?? null;
    // Newest first: a page with nothing new means the rest is known, once the whole history has been read.
    if (!after || (!added && syncState.whole[platform])) break;
  }
  syncState.whole[platform] = true;
}

/** Runs behind a screen that is open, at most once a minute; its failure never breaks the screen. */
export async function syncMessengerHistory(now = Date.now()) {
  if (syncState.running || !messengerWorkerUrl()) return;
  syncState.running = true;
  try {
    for (const platform of MESSENGER_PLATFORMS) {
      if (syncState.next[platform] > now) continue;
      syncState.next[platform] = now + SYNC_EVERY_MS;
      try {
        await syncPlatform(platform);
      } catch (error) {
        syncState.next[platform] = now + SYNC_AFTER_REFUSAL_MS;
        console.warn(`messenger history (${platform}):`, error instanceof Error ? error.message : error);
      }
    }
    await linkMessengerContacts();
  } catch (error) {
    console.error("messenger history", error);
  } finally {
    syncState.running = false;
  }
}

// ---------------------------------------------------------------------------
// What the CRM shows
// ---------------------------------------------------------------------------

async function contactScope(session: Session): Promise<Prisma.MessengerContactWhereInput> {
  const managerId = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(session);
  return managerId ? { OR: [{ lead_id: null }, { lead: buildLeadScopeWhere(managerId) }] } : {};
}

const contactInclude = { lead: { select: { lead_id: true, name: true, phone: true } } } as const;
type ContactRow = Prisma.MessengerContactGetPayload<{ include: typeof contactInclude }>;

const attachmentsOf = (row: { attachments: Prisma.JsonValue }) =>
  (Array.isArray(row.attachments) ? row.attachments : []) as unknown as MessengerAttachment[];

const shownAttachments = (row: { attachments: Prisma.JsonValue }) => attachmentsOf(row).map((item) => {
  const url = attachmentHref(item);
  return { type: item.type, ...(url && { url }), ...(item.name && { name: item.name }) };
});

function serializeContact(contact: ContactRow, now = new Date()) {
  return {
    id: contact.contact_id,
    platform: contact.platform as MessengerPlatform,
    name: contact.lead?.name || contact.name || (contact.platform === "instagram" ? "Клиент из Instagram" : "Клиент из Messenger"),
    leadId: contact.lead?.lead_id ?? null,
    phone: contact.lead?.phone ?? null,
    lastAt: contact.last_message_at?.toISOString() ?? null,
    botPausedUntil: botIsSilent(contact.bot_paused_until, now) ? contact.bot_paused_until!.toISOString() : null,
    canReply: canReply(contact.last_inbound_at, now),
    replyUntil: replyWindowEnds(contact.last_inbound_at)?.toISOString() ?? null,
  };
}

function serializeMessage(message: MessengerMessage, names: Map<string, string>) {
  return {
    id: message.message_id,
    at: message.sent_at.toISOString(),
    direction: message.direction as "in" | "out",
    author: message.author,
    authorName: message.actor_user_id ? names.get(message.actor_user_id) ?? null : null,
    body: message.body,
    attachments: shownAttachments(message),
    status: message.status,
    error: message.error_detail,
  };
}

/** Unread is a client's message after the last time this person looked and after the last answer of a person. */
async function unreadCounts(contactIds: string[], userId: string) {
  if (!contactIds.length) return new Map<string, number>();
  const rows = await prisma.$queryRaw<Array<{ contact_id: string; unread: number }>>`
    SELECT m.contact_id::text AS contact_id, COUNT(*)::int AS unread
    FROM messenger_messages m
    LEFT JOIN messenger_reads r ON r.contact_id = m.contact_id AND r.user_id = ${userId}::uuid
    WHERE m.contact_id = ANY(${contactIds}::uuid[]) AND m.direction = 'in' AND NOT m.from_history
      AND (r.read_at IS NULL OR m.sent_at > r.read_at)
      AND NOT EXISTS (
        SELECT 1 FROM messenger_messages o
        WHERE o.contact_id = m.contact_id AND o.author IN ('manager', 'page') AND o.status = 'sent' AND o.sent_at > m.sent_at)
    GROUP BY m.contact_id`;
  return new Map(rows.map((row) => [row.contact_id, row.unread]));
}

export async function listMessengerThreads(session: Session) {
  const contacts = await prisma.messengerContact.findMany({
    where: { ...(await contactScope(session)), last_message_at: { not: null } },
    include: { ...contactInclude, messages: { orderBy: [{ sent_at: "desc" }, { created_at: "desc" }], take: 1 } },
    orderBy: { last_message_at: "desc" },
    take: 200,
  });
  const unread = await unreadCounts(contacts.map((contact) => contact.contact_id), session.user.user_id);
  const threads = contacts.map((contact) => {
    const last = contact.messages[0];
    return {
      ...serializeContact(contact),
      unread: unread.get(contact.contact_id) ?? 0,
      last: last ? { direction: last.direction, author: last.author, text: messagePreview(last.body, attachmentsOf(last)) } : null,
    };
  });
  return { connected: Boolean(messengerWorkerUrl()), threads };
}

async function findContact(contactId: string, session: Session) {
  const contact = /^[0-9a-f-]{36}$/i.test(contactId)
    ? await prisma.messengerContact.findFirst({ where: { AND: [{ contact_id: contactId }, await contactScope(session)] }, include: contactInclude })
    : null;
  if (!contact) throw new MessengerInboxError(404, "not_found", "Переписка не найдена.");
  return contact;
}

async function messagesOf(contactIds: string[], take: number) {
  const rows = await prisma.messengerMessage.findMany({
    where: { contact_id: { in: contactIds } },
    orderBy: [{ sent_at: "desc" }, { created_at: "desc" }],
    take,
  });
  const actors = [...new Set(rows.flatMap((row) => row.actor_user_id ?? []))];
  const users = actors.length ? await prisma.user.findMany({ where: { user_id: { in: actors } }, select: { user_id: true, full_name: true } }) : [];
  const names = new Map(users.map((user) => [user.user_id, user.full_name]));
  return rows.reverse().map((row) => ({ contactId: row.contact_id, ...serializeMessage(row, names) }));
}

export async function readMessengerThread(contactId: string, session: Session) {
  const contact = await findContact(contactId, session);
  return { ...serializeContact(contact), messages: await messagesOf([contact.contact_id], 300) };
}

/** Every Messenger and Instagram conversation of one lead, for its card. Access to the lead is checked by the route. */
export async function leadMessengerThreads(leadId: string) {
  const contacts = await prisma.messengerContact.findMany({
    where: { lead_id: leadId },
    include: contactInclude,
    orderBy: { last_message_at: { sort: "desc", nulls: "last" } },
  });
  return {
    threads: contacts.map((contact) => serializeContact(contact)),
    messages: contacts.length ? await messagesOf(contacts.map((contact) => contact.contact_id), 200) : [],
  };
}

export async function markMessengerThreadRead(contactId: string, session: Session) {
  const contact = await findContact(contactId, session);
  const now = new Date();
  const key = { contact_id: contact.contact_id, user_id: session.user.user_id };
  await prisma.messengerRead.upsert({ where: { contact_id_user_id: key }, create: { ...key, read_at: now }, update: { read_at: now } });
  return { read: true };
}

/** «Вернуть Gene»: the bot answers the client again. */
export async function returnMessengerBot(contactId: string, session: Session) {
  const contact = await findContact(contactId, session);
  await prisma.messengerContact.update({ where: { contact_id: contact.contact_id }, data: { bot_paused_until: null } });
  return { botPausedUntil: null };
}

/** «+ Завести лида» from a conversation. The hash goes into the lead, so that Gene's own booking finds this lead later. */
export async function linkMessengerLead(contactId: string, leadId: unknown, session: Session) {
  const contact = await findContact(contactId, session);
  const managerId = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(session);
  const lead = typeof leadId === "string" && /^[0-9a-f-]{36}$/i.test(leadId)
    ? await prisma.lead.findFirst({ where: buildLeadAccessWhere(leadId, managerId), select: { lead_id: true, notes: true } })
    : null;
  if (!lead) throw new MessengerInboxError(404, "lead_not_found", "Лид не найден.");
  if (contact.lead_id === lead.lead_id) return { leadId: lead.lead_id };
  const linked = await prisma.messengerContact.updateMany({ where: { contact_id: contact.contact_id, lead_id: null }, data: { lead_id: lead.lead_id } });
  if (!linked.count) throw new MessengerInboxError(409, "already_linked", "Переписка уже привязана к другому лиду.");
  const identity = `Messenger identity: ${sha256(`${FACEBOOK_MESSENGER_PROVIDER}:${contact.page_id}:${contact.external_contact_id}`)}`;
  if (!lead.notes?.includes(identity)) {
    await prisma.lead.update({ where: { lead_id: lead.lead_id }, data: { notes: [lead.notes, identity].filter(Boolean).join("\n") } });
  }
  return { leadId: lead.lead_id };
}

/** Meta downloads the file itself by a signed link that lives one hour. */
function fileLink(key: string) {
  const spaces = getSpacesConfig();
  if (spaces) return presignUrl({ config: spaces, method: "GET", key, expiresSeconds: 3600 });
  const baseUrl = (process.env.TWILIO_WEBHOOK_BASE_URL || process.env.APP_URL || "").trim().replace(/\/$/, "");
  if (!baseUrl) throw new MessengerWorkerError("no_storage", "APP_URL is not set on the CRM server, so Meta cannot fetch the file.");
  return localSignedUrl({ method: "GET", key, expiresSeconds: 3600, baseUrl });
}

/** Text first, then the files, one message each: that is how Meta takes them. */
export async function sendMessengerReply(contactId: string, input: { text?: unknown; files?: unknown }, session: Session) {
  const contact = await findContact(contactId, session);
  const platform = contact.platform as MessengerPlatform;
  const text = typeof input.text === "string" ? input.text.trim() : "";
  const files = readOutgoingFiles(input.files, isValidStorageKey);
  if (!text && !files.length) throw new MessengerInboxError(400, "empty", "Напишите сообщение или приложите файл.");
  const limit = MESSENGER_TEXT_LIMIT[platform];
  if (text.length > limit) throw new MessengerInboxError(400, "too_long", `Сообщение длиннее ${limit} знаков: разделите его на два.`);
  if (!canReply(contact.last_inbound_at)) throw new MessengerInboxError(409, "window_closed", MESSENGER_WINDOW_CLOSED);

  // Gene goes silent before the words leave, so that the bot and the manager never answer together.
  const pausedUntil = new Date(Date.now() + MESSENGER_BOT_PAUSE_MS);
  await prisma.messengerContact.update({ where: { contact_id: contact.contact_id }, data: { bot_paused_until: pausedUntil } });

  const parts: Array<{ body: string; file?: MessengerAttachment & { key: string } }> = [
    ...(text ? [{ body: text }] : []),
    ...files.map((file) => ({ body: "", file })),
  ];
  let sentParts = 0;
  try {
    for (const part of parts) {
      const sent = await askMessengerWorker<{ message_id?: string | null }>({
        action: "send", platform, external_contact_id: contact.external_contact_id,
        ...(part.file ? { attachment: { type: part.file.type, url: fileLink(part.file.key) } } : { text: part.body }),
      }, part.file ? 60_000 : 15_000);
      await saveManagerMessage(contact, part, typeof sent.message_id === "string" ? sent.message_id.slice(0, 255) : "", session);
      sentParts += 1;
    }
  } catch (error) {
    const code = error instanceof MessengerWorkerError ? error.code : "no_answer";
    if (!(error instanceof MessengerWorkerError)) console.error("messenger send", error);
    // A part of the answer, or an unconfirmed one, may have reached the client: then Gene stays silent.
    if (!sentParts && code !== "not_confirmed") {
      await prisma.messengerContact.updateMany({
        where: { contact_id: contact.contact_id, bot_paused_until: pausedUntil },
        data: { bot_paused_until: contact.bot_paused_until },
      });
    }
    const done = sentParts ? `Ушло ${sentParts} из ${parts.length}${text ? ", текст клиент получил" : ""}. ` : "";
    throw new MessengerInboxError(code === "window_closed" ? 409 : 502, sentParts ? "partly_sent" : code, done + sendRefusalText(code, platform));
  }
  await markMessengerThreadRead(contact.contact_id, session);
  return readMessengerThread(contact.contact_id, session);
}

async function saveManagerMessage(contact: ContactRow, part: { body: string; file?: MessengerAttachment }, externalId: string, session: Session) {
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await acquireFacebookMessengerLock(tx, "messenger-inbox", [contact.platform, contact.page_id, contact.external_contact_id].join(":"));
    const mine = {
      author: "manager",
      actor_user_id: session.user.user_id,
      ...(part.file && { attachments: [part.file] as Prisma.InputJsonValue }),
    };
    const data = { ...mine, contact_id: contact.contact_id, direction: "out", body: part.body, sent_at: now };
    // Facebook may have told about this message before the Worker answered.
    if (externalId) {
      await tx.messengerMessage.upsert({ where: { external_message_id: externalId }, create: { ...data, external_message_id: externalId }, update: mine });
    } else {
      await tx.messengerMessage.create({ data });
    }
    await tx.messengerContact.update({ where: { contact_id: contact.contact_id }, data: { last_message_at: now } });
    if (contact.lead_id) {
      await tx.activityLog.create({
        data: {
          actor_user_id: session.user.user_id,
          entity_type: "lead",
          entity_id: contact.lead_id,
          action_key: "lead.messenger_reply",
          message: `Ответ в ${contact.platform === "instagram" ? "Instagram" : "Messenger"}: ${messagePreview(part.body, part.file ? [part.file] : [], 500)}`,
          metadata: { contact_id: contact.contact_id },
        },
      });
    }
  });
}
