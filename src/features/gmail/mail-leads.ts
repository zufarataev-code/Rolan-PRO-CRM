import { Prisma, type GmailConnection, type GmailMessage } from "@prisma/client";

import {
  closeMailTasksOf, mailClient, mailIdentity, mailLeadNotes, mailPhone, mailSenderName, mailSkipReason, mailSubject, mailTaskTitle,
  mailThreadState, newMailText, putMailTask, type MailLetter,
} from "@/features/gmail/mail-lead-core";
import { hiddenFromManagers } from "@/features/gmail/manager-mail";
import { gmailThreadMessages, primaryGmailConnection, pullNewInboxMail } from "@/features/gmail/service";
import { stampLeadSource } from "@/features/leads/stamp-source";
import { getPipelineStatusId } from "@/features/sales/api";
import { notify, notifyLeadTeamTelegram, pickTaskTeam, readLeadAutoReplySettings, resolveManagerUserId } from "@/features/sales/lead-first-touch";
import { COMPANY_PHONE_DISPLAY, leadTaskDueAt } from "@/features/sales/lead-first-touch-core";
import { activeMailflare, mailboxReadFilter } from "@/features/mail/mailflare";
import { prisma } from "@/lib/db";
import { plainText, teamOf, wallClock } from "@/lib/operations-agent/crm-tasks";

/**
 * Owner, 2026-12-28: «почта интегрирована… помещать эти письма как лид новый… ты задачу пишешь, ответить, а нету
 * ссылок на эту почту». Every few minutes the CRM takes the new inbox letters of the company mailbox. A letter from a
 * person becomes a new lead with one task «Ответить на письмо» that opens this very letter; a letter from somebody
 * the CRM knows gives only the task, on their own card. Nothing is sent to the client from here.
 */
const DAYS = 7;
const EVERY_MS = 5 * 60 * 1000;
const FRESH_MS = 24 * 3_600_000;
const WORKSPACE_ID = "primary";
/** «Не клиент» once — the next letters of the same sender stay out. */
const NOT_A_CLIENT = new Set(["SPAM", "DISQUALIFIED"]);

type Row = Record<string, unknown>;
type Around = { payload: Row | null; responsibleId: string; staffEmails: string[]; supplierEmails: string[] };

function letterOf(message: GmailMessage): MailLetter {
  const headers = message.raw_headers && typeof message.raw_headers === "object" && !Array.isArray(message.raw_headers) ? (message.raw_headers as Record<string, string>) : {};
  return {
    id: message.gmail_message_id, threadId: message.gmail_thread_id, direction: message.direction, senderEmail: message.sender_email,
    senderName: message.sender_name, subject: message.subject, body: message.body_text, snippet: message.snippet,
    labels: message.label_ids, headers, sentAt: message.sent_at,
  };
}

async function readAround(): Promise<Around> {
  const [{ settings, payload }, staff] = await Promise.all([
    readLeadAutoReplySettings(),
    prisma.user.findMany({ where: { is_active: true }, select: { email: true } }),
  ]);
  const emails = (value: unknown) => (Array.isArray(value) ? (value as Row[]) : []).map((item) => String(item?.email || "")).filter(Boolean);
  return {
    payload,
    responsibleId: settings.taskResponsibleId,
    staffEmails: [...staff.map((user) => user.email), ...emails(payload?.users)],
    supplierEmails: emails(payload?.vendors),
  };
}

async function saveTask(input: { letter: MailLetter; leadId: string | null; client: ReturnType<typeof mailClient>; name: string; phone: string | null; responsibleId: string; now: Date }) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("CRM workspace is not initialized.");
    const payload = structuredClone(raw) as Row;
    const { responsible, team } = pickTaskTeam(payload, input.responsibleId);
    if (!responsible) throw new Error("Nobody in the CRM can take the task.");
    const text = newMailText(input.letter.body) || input.letter.snippet;
    const result = putMailTask(payload, {
      messageId: input.letter.id,
      threadId: input.letter.threadId,
      leadId: input.leadId,
      clientId: input.client?.clientId ?? null,
      orderId: input.client?.orderId ?? null,
      title: plainText(mailTaskTitle(input.name, input.letter.subject)),
      notes: plainText(text.length > 400 ? `${text.slice(0, 400).trimEnd()}…` : text),
      phone: input.phone ? plainText(input.phone.slice(0, 40)) : null,
      dueAt: wallClock(leadTaskDueAt(input.now)),
      responsibleId: responsible.id,
      teamIds: team.map((user) => user.id),
      createdBy: teamOf(payload).find((user) => user.role === "owner")?.id ?? responsible.id,
      now: input.now,
      taskId: `t_mail_${input.now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    });
    if (result === "already") return result;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return result;
  }
  throw new Error("CRM data kept changing.");
}

async function createLead(letter: MailLetter, name: string, phone: string | null) {
  const status = await getPipelineStatusId("NEW_LEAD");
  if (!status) throw new Error("Lead stage NEW_LEAD was not found.");
  return prisma.$transaction(async (tx) => {
    const created = await tx.lead.create({
      data: {
        // The name and the text come from a stranger: no HTML goes further into the CRM.
        name: plainText(name).slice(0, 160), phone, email: letter.senderEmail, source: "email", notes: plainText(mailLeadNotes(letter)),
        external_source: "gmail", external_submission_id: letter.id, pipeline_status_id: status.pipeline_status_id,
      },
      select: { lead_id: true, assigned_manager_id: true },
    });
    await stampLeadSource(tx, created.lead_id, { channel: "email" });
    return created;
  });
}

const leadFields = { lead_id: true, name: true, phone: true, assigned_manager_id: true, pipeline_status: { select: { status_code: true } } } as const;

/** The newest lead of this sender; Gmail's dots and «+alias» do not make another person. */
async function leadOf(sender: string) {
  const newest = { orderBy: { created_at: "desc" }, select: leadFields } as const;
  const exact = await prisma.lead.findFirst({ where: { email: { equals: sender, mode: "insensitive" } }, ...newest });
  const domain = sender.split("@")[1];
  if (exact || (domain !== "gmail.com" && domain !== "googlemail.com")) return exact;
  const near = await prisma.lead.findMany({
    where: { AND: [{ email: { startsWith: sender[0], mode: "insensitive" } }, { email: { endsWith: `@${domain}`, mode: "insensitive" } }] },
    orderBy: { created_at: "desc" }, select: { ...leadFields, email: true },
  });
  return near.find((item) => mailIdentity(item.email) === mailIdentity(sender)) ?? null;
}

/** One letter → what was done with it (kept on the letter, so it is looked at once). */
async function handleLetter(connection: GmailConnection, message: GmailMessage, around: Around, now: Date) {
  const letter = letterOf(message);
  const sender = letter.senderEmail?.trim().toLowerCase() || "";
  // The parcel service writes to the owner alone; a task with its letter would show it to a manager.
  if (hiddenFromManagers(sender)) return "owner_only";
  const client = sender ? mailClient(around.payload, sender) : null;
  let lead = sender ? await leadOf(sender) : null;
  const base = { mailbox: connection.email_address, staffEmails: around.staffEmails, supplierEmails: around.supplierEmails, known: Boolean(client || lead) };
  // «updates» and «pitch» depend on whether we already talk with this person, so they are decided after the thread.
  const early = mailSkipReason(letter, { ...base, weWroteInThread: true });
  if (early) return early;
  const thread = await gmailThreadMessages(connection, letter.threadId);
  const state = mailThreadState(thread, letter, connection.email_address);
  if (state.gone) return "gone";
  if (state.answered) return "answered";
  const late = mailSkipReason(letter, { ...base, weWroteInThread: state.weWrote });
  if (late) return late;

  // A colleague of the client answering in the same conversation belongs to the lead made from it.
  if (!client && !lead) lead = await prisma.lead.findFirst({ where: { external_source: "gmail", external_submission_id: { in: thread.map((item) => item.id) } }, orderBy: { created_at: "desc" }, select: leadFields });
  if (!client && lead && NOT_A_CLIENT.has(lead.pipeline_status.status_code)) return "not_a_client";

  const name = client?.name || lead?.name || mailSenderName(letter.senderName, sender);
  const phone = client?.phone || lead?.phone || mailPhone(newMailText(letter.body), [COMPANY_PHONE_DISPLAY]);
  let outcome = client ? "client_task" : "lead_task";
  let leadId = client ? null : lead?.lead_id ?? null;
  let managerId = lead?.assigned_manager_id ?? null;
  if (!client && !lead) {
    const created = await createLead(letter, name, phone);
    leadId = created.lead_id;
    managerId = created.assigned_manager_id;
    outcome = "lead";
  }
  const saved = await saveTask({ letter, leadId, client, name, phone, responsibleId: around.responsibleId, now });
  // The first round also picks up letters of the past week: those wait in «Задачи» without a pile of signals.
  if (saved !== "already" && now.getTime() - letter.sentAt.getTime() < FRESH_MS) {
    const title = outcome === "lead" ? `Новый лид из почты: ${name}` : `Письмо от клиента: ${name}`;
    try {
      if (leadId) await notify(await resolveManagerUserId(managerId), leadId, "lead_mail_received", title, mailSubject(letter.subject));
      else await notifyLeadTeamTelegram(title, mailSubject(letter.subject));
    } catch (error) {
      console.error("[gmail-leads] notice failed", error instanceof Error ? error.message : error);
    }
  }
  return outcome;
}

async function cycle(now: Date) {
  const connection = await primaryGmailConnection();
  if (!connection?.is_active) return { looked: 0, leads: 0, tasks: 0 };
  await pullNewInboxMail(connection, DAYS);
  // Site leads and clients write to the shared info@; a manager's own mailbox is theirs and makes no leads for the team.
  const mailflare = activeMailflare();
  const waiting = await prisma.gmailMessage.findMany({
    where: {
      AND: [mailflare ? mailboxReadFilter(mailflare, { userId: "", isOwner: false }) : {}],
      gmail_connection_id: connection.gmail_connection_id, direction: "inbound", lead_checked_at: null,
      label_ids: { has: "INBOX" }, sent_at: { gte: new Date(now.getTime() - DAYS * 24 * 3_600_000) },
    },
    orderBy: { sent_at: "asc" },
    take: 200,
  });
  const result = { looked: 0, leads: 0, tasks: 0 };
  if (!waiting.length) return result;
  const around = await readAround();
  for (const message of waiting) {
    try {
      const outcome = await handleLetter(connection, message, around, now);
      await prisma.gmailMessage.update({ where: { gmail_message_id: message.gmail_message_id }, data: { lead_checked_at: new Date(), lead_outcome: outcome } });
      result.looked += 1;
      if (outcome === "lead") result.leads += 1;
      if (["lead", "lead_task", "client_task"].includes(outcome)) result.tasks += 1;
    } catch (error) {
      // The letter stays unchecked and is tried again at the next round; the others go on.
      console.error("[gmail-leads] a letter was not handled", error instanceof Error ? error.message : error);
    }
  }
  return result;
}

const holder = globalThis as unknown as { __rolanproGmailLeads?: Promise<Awaited<ReturnType<typeof cycle>>>; __rolanproGmailLeadTimer?: ReturnType<typeof setInterval> };

/** One round at a time: «Обновить» in «Почте» joins the round that is already on. */
export function runGmailLeadCycle(now = new Date()) {
  if (process.env.GMAIL_LEADS_ENABLED === "false") return Promise.resolve({ looked: 0, leads: 0, tasks: 0 });
  holder.__rolanproGmailLeads ??= cycle(now).finally(() => { holder.__rolanproGmailLeads = undefined; });
  return holder.__rolanproGmailLeads;
}

export function startGmailLeadScheduler() {
  if (holder.__rolanproGmailLeadTimer) return;
  const run = () => void runGmailLeadCycle().catch((error) => console.error("[gmail-leads] cycle failed", error instanceof Error ? error.message : error));
  holder.__rolanproGmailLeadTimer = setInterval(run, EVERY_MS);
  setTimeout(run, 2 * 60 * 1000).unref?.();
}

/** The lead turned out not to be a client: its «Ответить на письмо» closes with it. Never throws. */
export async function closeLeadMailTasks(leadId: string, actorUserId: string) {
  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
      const raw = workspace?.payload;
      if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return;
      const payload = structuredClone(raw) as Row;
      if (!closeMailTasksOf(payload, leadId, new Date())) return;
      const updated = await prisma.legacyWorkspace.updateMany({
        where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
        data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, updated_by: actorUserId },
      });
      if (updated.count === 1) return;
    }
  } catch (error) {
    console.error("[gmail-leads] tasks were not closed", error instanceof Error ? error.message : error);
  }
}
