import { Prisma } from "@prisma/client";

import { sendPrimaryGmail } from "@/features/gmail/service";
import { resolveFacebookMessengerActorAndManager } from "@/features/integrations/facebook-messenger-db";
import { telegramNotice } from "@/features/telegram/core";
import { sendTelegramToUsers } from "@/features/telegram/service";
import { getTwilioConfig, sendSms, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { prisma } from "@/lib/db";
import { plainText, teamOf, wallClock } from "@/lib/operations-agent/crm-tasks";

import {
  buildLeadWelcomeSms,
  isLeadBusinessHours,
  LEAD_AUTO_EMAIL_ACTION,
  LEAD_SMS_REPLY_ACTION,
  LEAD_WELCOME_SMS_ACTION,
  leadTaskDueAt,
  looksLikeEmail,
  normalizeLeadAutoReplySettings,
  renderLeadAutoReply,
  type LeadAutoReplySettings,
  type LeadFirstTouchChannel,
} from "./lead-first-touch-core";

export { buildLeadWelcomeSms, isLeadBusinessHours } from "./lead-first-touch-core";

type FirstTouchInput = {
  leadId: string;
  name: string;
  phone: string | null | undefined;
  email?: string | null;
  channel: LeadFirstTouchChannel;
  /**
   * May the client get an SMS: true when the form collected SMS consent (Meta lead form, our landing page
   * with the box ticked, Messenger where the client gave the number). Signed website leads require a verified receipt.
   */
  smsConsent?: boolean;
  websiteServiceReceipt?: boolean;
  /** false: no SMS or email to the client (e.g. a public form that looks abused); the task and bell stay. */
  clientReply?: boolean;
  managerUserId?: string | null;
  now?: Date;
};

type Row = Record<string, unknown>;
const WORKSPACE_ID = "primary";

const CHANNEL_LABEL: Record<LeadFirstTouchChannel, string> = {
  meta_lead_ads: "форма Facebook",
  facebook_messenger: "Messenger",
  website: "сайт",
};

/** The owner's settings for the auto-reply, from the working CRM (Настройки → Автосвязь с клиентами). */
export async function readLeadAutoReplySettings(): Promise<{ settings: LeadAutoReplySettings; payload: Row | null }> {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
  const payload = workspace?.payload && typeof workspace.payload === "object" && !Array.isArray(workspace.payload) ? (workspace.payload as Row) : null;
  const settings = payload?.settings && typeof payload.settings === "object" ? (payload.settings as Row).leadAutoReply : undefined;
  return { settings: normalizeLeadAutoReplySettings(settings), payload };
}

async function alreadyLogged(leadId: string, actionKey: string) {
  return Boolean(
    await prisma.activityLog.findFirst({ where: { entity_type: "lead", entity_id: leadId, action_key: actionKey }, select: { activity_id: true } }),
  );
}

/** Who gets the task in «Задачи»: the person chosen in settings, else the first active manager, else the owner. */
export function pickTaskResponsible(payload: Row, chosenId: string) {
  const team = teamOf(payload);
  return (
    (chosenId && team.find((user) => user.id === chosenId)) ||
    team.find((user) => user.role === "manager") ||
    team.find((user) => user.role === "owner") ||
    null
  );
}

/** Everyone who sees the task: every active manager (the owner asked for «обоим» — both managers), plus the responsible person. */
export function pickTaskTeam(payload: Row, chosenId: string) {
  const responsible = pickTaskResponsible(payload, chosenId);
  if (!responsible) return { responsible: null, team: [] as ReturnType<typeof teamOf> };
  const managers = teamOf(payload).filter((user) => user.role === "manager");
  const team = [responsible, ...managers.filter((user) => user.id !== responsible.id)];
  return { responsible, team };
}

/**
 * The manager's task «Связаться с новым лидом» in the working CRM's «Задачи» (the same record the team sees),
 * written with the workspace revision check so nobody's save is lost.
 */
async function addLeadTask(input: { leadId: string; name: string; phone?: string | null; email?: string | null; channel: LeadFirstTouchChannel; responsibleId: string; actorUserId: string | null; replies: string[]; now: Date }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return { status: "no_workspace" as const };
    const payload = structuredClone(raw) as Row;
    const { responsible: person, team } = pickTaskTeam(payload, input.responsibleId);
    if (!person) return { status: "no_responsible" as const };
    const tasks = Array.isArray(payload.tasks) ? (payload.tasks as Row[]) : [];
    if (tasks.some((task) => task && task.leadId === input.leadId && task.source === "lead_auto_task")) return { status: "already" as const, responsible: person, team };
    const owner = teamOf(payload).find((user) => user.role === "owner");
    const notes = [
      `Новый лид (${CHANNEL_LABEL[input.channel]}): ${input.name}.`,
      input.phone ? `Телефон: ${input.phone}.` : "",
      input.email ? `Почта: ${input.email}.` : "",
      input.replies.length ? `Клиенту уже ушло: ${input.replies.join(", ")} — «спасибо, свяжемся».` : "Автоответ клиенту не уходил — свяжитесь первым.",
      "Позвоните, проконсультируйте и договоритесь о замере. Поставлено автоматически.",
    ].filter(Boolean).map((line) => plainText(line)).join("\n");
    const task: Row = {
      id: `t_lead_${input.now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
      title: plainText(`Связаться с новым лидом: ${input.name}`.slice(0, 160)),
      dueAt: wallClock(leadTaskDueAt(input.now)),
      teamIds: team.map((user) => user.id),
      responsibleId: person.id,
      clientId: null,
      leadId: input.leadId,
      notes,
      status: "open",
      createdAt: input.now.toISOString(),
      createdBy: owner?.id ?? person.id,
      doneAt: null,
      source: "lead_auto_task",
    };
    payload.tasks = [...tasks, task];
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, ...(input.actorUserId ? { updated_by: input.actorUserId } : {}) },
    });
    if (updated.count === 1) return { status: "added" as const, responsible: person, team, taskId: String(task.id), dueAt: String(task.dueAt) };
  }
  return { status: "conflict" as const };
}

async function resolveManagerUserId(preferred?: string | null) {
  if (preferred) return preferred;
  try {
    const { manager } = await resolveFacebookMessengerActorAndManager(prisma);
    return manager.user_id;
  } catch {
    const owner = await prisma.user.findFirst({
      where: {
        is_active: true,
        user_accesses: { some: { is_active: true, role: { code: "OWNER", is_active: true } } },
      },
      select: { user_id: true },
      orderBy: { created_at: "asc" },
    });
    return owner?.user_id ?? null;
  }
}

async function notify(
  recipientUserId: string | null,
  leadId: string,
  typeKey: string,
  title: string,
  message: string,
) {
  await notifyLeadTeamTelegram(title, message);
  if (!recipientUserId) return;
  await prisma.notification.create({
    data: {
      recipient_user_id: recipientUserId,
      entity_type: "lead",
      entity_id: leadId,
      type_key: typeKey,
      title: title.slice(0, 180),
      message,
    },
  });
}

/**
 * The same lead notice in Telegram (owner, 2026-12-10: «нам нужно подключить бота Telegram для уведомлений»):
 * to whoever is on first contact, every manager and the owner — those who linked the bot. Never throws.
 */
async function notifyLeadTeamTelegram(title: string, message: string) {
  try {
    const { settings, payload } = await readLeadAutoReplySettings();
    if (!payload) return;
    const { team } = pickTaskTeam(payload, settings.taskResponsibleId);
    const owners = teamOf(payload).filter((user) => user.role === "owner");
    await sendTelegramToUsers([...team, ...owners].map((user) => user.id), telegramNotice(title, message));
  } catch (error) {
    console.error("lead_telegram_notice_failed", error instanceof Error ? error.message : error);
  }
}

/**
 * First touch for every new lead, by the owner's settings (Настройки → Автосвязь с клиентами → «Ответ новому
 * лиду»): a short «thank you, we'll contact you» SMS and/or email to the client, a task «Связаться с новым
 * лидом» for the manager in «Задачи», and the bell notice. Each step is done once per lead. Never throws — a
 * failed SMS or email must not lose or roll back the lead.
 */
export async function sendLeadFirstTouch(input: FirstTouchInput) {
  try {
    const now = input.now ?? new Date();
    const managerUserId = await resolveManagerUserId(input.managerUserId);
    const afterHours = !isLeadBusinessHours(now);
    const { settings } = await readLeadAutoReplySettings();
    const on = settings.enabled;

    const reply = on && input.clientReply !== false;
    const sms = reply && settings.smsEnabled && input.smsConsent !== false
      ? await sendWelcomeSms(input, settings, { now, managerUserId, afterHours })
      : { status: "disabled" as const };
    const email = reply && settings.emailEnabled && input.channel !== "facebook_messenger"
      ? await sendWelcomeEmail(input, settings, now)
      : { status: "disabled" as const };

    const replies = [sms.status === "sent" ? "SMS" : "", email.status === "sent" ? "письмо" : ""].filter(Boolean);
    let task: Awaited<ReturnType<typeof addLeadTask>> | { status: "disabled" } = { status: "disabled" };
    // The task itself is the record: addLeadTask skips a lead that already has its «lead_auto_task» in
    // `tasks` (re-read on every revision retry), so no extra activity row is written for it.
    if (on && settings.taskEnabled) {
      task = await addLeadTask({
        leadId: input.leadId, name: input.name, phone: input.phone, email: input.email, channel: input.channel,
        responsibleId: settings.taskResponsibleId, actorUserId: managerUserId, replies, now,
      });
    }

    if (input.channel !== "facebook_messenger") {
      const sent = replies.length ? `Клиенту ушло: ${replies.join(" и ")} «спасибо, свяжемся».` : "Автоответ клиенту не уходил — свяжитесь первым.";
      const taskLine = task.status === "added" ? ` Задача в «Задачах»: ${task.team.map((user) => user.name).join(", ")}.` : "";
      await notify(
        managerUserId,
        input.leadId,
        "lead.first_touch",
        afterHours ? "Новый лид (нерабочее время)" : "Новый лид — позвонить сейчас",
        `${input.name}${input.phone ? `, ${input.phone}` : ""}. ${sent}${taskLine}${afterHours ? "" : " Перезвоните в течение 5 минут."}`,
      );
    }
    return { status: sms.status, sms: sms.status, email: email.status, task: task.status };
  } catch (error) {
    console.error("lead_first_touch_failed", error instanceof Error ? error.message : error);
    return { status: "failed" as const };
  }
}

async function sendWelcomeSms(
  input: FirstTouchInput,
  settings: LeadAutoReplySettings,
  ctx: { now: Date; managerUserId: string | null; afterHours: boolean },
) {
  if (process.env.LEAD_WELCOME_SMS_ENABLED === "false") return { status: "disabled" as const };
  if (!input.phone) return { status: "no_phone" as const };
  if (!getTwilioConfig().ready) {
    console.warn("lead_welcome_sms_skipped", { reason: "twilio_not_configured" });
    return { status: "not_configured" as const };
  }
  if (await alreadyLogged(input.leadId, LEAD_WELCOME_SMS_ACTION)) return { status: "already_sent" as const };

  // Messenger keeps its own wording: the bot is already arranging the visit in the chat.
  const template = input.channel === "facebook_messenger"
    ? buildLeadWelcomeSms({ name: input.name, channel: input.channel, now: ctx.now })
    : renderLeadAutoReply(settings.smsText, { name: input.name, now: ctx.now, companyPhone: settings.companyPhone });
  const body = input.websiteServiceReceipt
    ? "Rolan Pro: Thank you for your request. We will follow up about your quote, appointments, or project. Message frequency varies. Message and data rates may apply. Reply STOP to opt out or HELP for help."
    : template;
  try {
    if (input.websiteServiceReceipt && await websiteServiceSmsBlocked(input.phone)) return { status: "opted_out" as const };
    const sms = await sendSms({
      to: input.phone,
      body,
      actorUserId: ctx.managerUserId,
      rawPayload: { kind: "lead_welcome", lead_id: input.leadId, channel: input.channel, after_hours: ctx.afterHours },
    });
    await prisma.activityLog.create({
      data: {
        entity_type: "lead",
        entity_id: input.leadId,
        action_key: LEAD_WELCOME_SMS_ACTION,
        message: "Welcome SMS sent.",
        metadata: { status: "sent", twilio_sid: sms.sid, to: sms.to, after_hours: ctx.afterHours },
      },
    });
    return { status: "sent" as const, sid: sms.sid };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Twilio SMS failed.";
    await prisma.activityLog.create({
      data: {
        entity_type: "lead",
        entity_id: input.leadId,
        action_key: `${LEAD_WELCOME_SMS_ACTION}_failed`,
        message: "Welcome SMS failed.",
        metadata: { status: "failed", error: message },
      },
    });
    await notify(ctx.managerUserId, input.leadId, "lead.welcome_sms_failed", "SMS новому лиду не отправилось", `${input.name}: ${message}. Позвоните клиенту вручную.`);
    return { status: "failed" as const, error: message };
  }
}

/** The «thank you, we'll contact you» email from the company mailbox (Google Workspace, info@). */
async function sendWelcomeEmail(input: FirstTouchInput, settings: LeadAutoReplySettings, now: Date) {
  const to = (input.email ?? "").trim().toLowerCase();
  if (!looksLikeEmail(to)) return { status: "no_email" as const };
  if (await alreadyLogged(input.leadId, LEAD_AUTO_EMAIL_ACTION)) return { status: "already_sent" as const };
  const vars = { name: input.name, now, companyPhone: settings.companyPhone };
  try {
    const sent = await sendPrimaryGmail({
      to,
      subject: renderLeadAutoReply(settings.emailSubject, vars),
      body: renderLeadAutoReply(settings.emailBody, vars),
    });
    await prisma.activityLog.create({
      data: {
        entity_type: "lead", entity_id: input.leadId, action_key: LEAD_AUTO_EMAIL_ACTION,
        message: "Auto-reply email sent to the new lead.",
        metadata: { status: "sent", gmail_message_id: sent.id ?? null, to },
      },
    });
    return { status: "sent" as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Email failed.";
    await prisma.activityLog.create({
      data: {
        entity_type: "lead", entity_id: input.leadId, action_key: `${LEAD_AUTO_EMAIL_ACTION}_failed`,
        message: "Auto-reply email failed.", metadata: { status: "failed", error: message },
      },
    });
    console.warn("lead_auto_email_failed", { reason: message });
    return { status: "failed" as const, error: message };
  }
}

/**
 * A customer replied to the welcome SMS (usually with a time to call). Put the
 * reply in front of the lead's manager immediately.
 */
export async function handleLeadSmsReply(input: { from: string; body: string; messageSid: string }) {
  try {
    const digits = input.from.replace(/\D/g, "").slice(-10);
    if (digits.length < 10 || !input.body.trim()) return;
    const since = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
    const candidates = await prisma.lead.findMany({
      where: { phone: { contains: digits.slice(-7) }, created_at: { gte: since } },
      select: { lead_id: true, name: true, phone: true, assigned_manager_id: true },
      orderBy: { created_at: "desc" },
      take: 10,
    });
    const lead = candidates.find((item) => (item.phone || "").replace(/\D/g, "").endsWith(digits));
    if (!lead) return;
    const welcomed = await prisma.activityLog.findFirst({
      where: { entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_WELCOME_SMS_ACTION },
      select: { activity_id: true },
    });
    if (!welcomed) return;
    const duplicate = await prisma.activityLog.findFirst({
      where: {
        entity_type: "lead",
        entity_id: lead.lead_id,
        action_key: LEAD_SMS_REPLY_ACTION,
        metadata: { path: ["message_sid"], equals: input.messageSid },
      },
      select: { activity_id: true },
    });
    if (duplicate) return;
    const body = input.body.trim().slice(0, 500);
    await prisma.activityLog.create({
      data: {
        entity_type: "lead",
        entity_id: lead.lead_id,
        action_key: LEAD_SMS_REPLY_ACTION,
        message: `Customer replied by SMS: ${body}`,
        metadata: { message_sid: input.messageSid },
      },
    });
    await notify(
      await resolveManagerUserId(lead.assigned_manager_id),
      lead.lead_id,
      "lead.sms_reply",
      `Ответ клиента по SMS: ${lead.name}`,
      `«${body}» — ${lead.phone}. Если это удобное время для звонка, позвоните в это время.`,
    );
  } catch (error) {
    console.error("lead_sms_reply_failed", error instanceof Error ? error.message : error);
  }
}

/** The Messenger bot reports the customer's preferred callback time. */
export async function notifyLeadCallbackRequest(input: {
  leadId: string;
  name: string;
  phone: string;
  callbackTime: string;
  managerUserId: string | null;
}) {
  try {
    await notify(
      input.managerUserId,
      input.leadId,
      "lead.callback_requested",
      `Перезвонить: ${input.name}`,
      `Клиент из Messenger просит позвонить: «${input.callbackTime.slice(0, 200)}» — ${input.phone}.`,
    );
  } catch (error) {
    console.error("lead_callback_notify_failed", error instanceof Error ? error.message : error);
  }
}
