import { Prisma } from "@prisma/client";

import { sendPrimaryGmail } from "@/features/gmail/service";
import { filterUserIdsForNotice, leadNoticeRecipientIds } from "@/features/notifications/staff-prefs";
import { resolveFacebookMessengerActorAndManager } from "@/features/integrations/facebook-messenger-db";
import { activeHoliday, holidayGreetingLine, normalizeHolidayDecorSettings } from "@/features/holidays/holiday-calendar";
import { telegramNotice } from "@/features/telegram/core";
import { sendTelegramToUsers } from "@/features/telegram/service";
import { getTwilioConfig, sendSms, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { prisma } from "@/lib/db";
import { plainText, teamOf, wallClock } from "@/lib/operations-agent/crm-tasks";

import { callbackTaskDone } from "./lead-callback-core";
import {
  buildCallbackConfirmSms,
  buildLeadCallTimeSms,
  buildMissedCallSms,
  isLeadBusinessHours,
  isLeadContactHours,
  isLeadStopReply,
  LEAD_AUTO_EMAIL_ACTION,
  LEAD_CALLBACK_CONFIRM_ACTION,
  LEAD_CALLBACK_TASK_ACTION,
  LEAD_MISSED_CALL_SMS_ACTION,
  LEAD_MISSED_CALL_SMS_LIMIT,
  LEAD_SMS_REPLY_ACTION,
  LEAD_WELCOME_SMS_ACTION,
  leadTaskDueAt,
  leadWelcomeSmsBody,
  missedCallRetryAt,
  parseLeadCallbackTime,
  looksLikeEmail,
  normalizeLeadAutoReplySettings,
  renderLeadAutoReply,
  type LeadAutoReplySettings,
  type LeadCallbackTime,
  type LeadFirstTouchChannel,
  withHolidayLine,
} from "./lead-first-touch-core";

export { buildLeadWelcomeSms, isLeadBusinessHours } from "./lead-first-touch-core";

type FirstTouchInput = {
  leadId: string;
  name: string;
  phone: string | null | undefined;
  email?: string | null;
  channel: LeadFirstTouchChannel;
  /**
   * The time the visitor chose in the form for the call («When should we call you?»). Then the manager's task
   * is «Консультация» at exactly that time, and the first SMS gives the time back.
   */
  callTime?: LeadCallbackTime | null;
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

/** Until when a «Перезвонить» holds automatic texts to this lead (kept here to avoid an import cycle). */
async function leadCallbackPausedUntil(leadId: string, now: Date) {
  const callback = await prisma.followUp.findFirst({
    where: { lead_id: leadId, type_key: "callback", status: "scheduled", due_at: { gt: now } },
    orderBy: { due_at: "desc" },
    select: { follow_up_id: true, due_at: true },
  }).catch(() => null);
  if (!callback) return null;
  // Ticked in «Задачи»: the call was made, so the pause is over even if nobody opened the lead since.
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } }).catch(() => null);
  return callbackTaskDone(workspace?.payload, callback.follow_up_id) ? null : callback.due_at;
}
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

/** Today's holiday greeting for the client (English), by Настройки → «Праздничное оформление»; "" outside holidays. */
function leadHolidayLine(payload: Row | null, now: Date) {
  try {
    const settings = payload?.settings && typeof payload.settings === "object" ? (payload.settings as Row).holidayDecor : undefined;
    return holidayGreetingLine(activeHoliday(now, normalizeHolidayDecorSettings(settings)), "en");
  } catch {
    return "";
  }
}

/** «завтра в 10:00» — a call time for the team, on the CRM clock. */
function whenRu(time: LeadCallbackTime) {
  const wall = wallClock(time.at);
  const day = time.dayLabel === "today" ? "сегодня" : time.dayLabel === "tomorrow" ? "завтра" : `${wall.slice(8, 10)}.${wall.slice(5, 7)}`;
  return `${day} в ${wall.slice(11, 16)}`;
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
      // «Позвонить» on the task rings this number (Owner, 2026-12-19).
      phone: input.phone ? plainText(input.phone.slice(0, 40)) : null,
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

/**
 * A follow-up task on a lead in «Задачи» — «Консультация: позвонить в 10:00», «Перезвонить: не дозвонились» —
 * for whoever is on first contact (Настройки → «Ответ новому лиду» → ответственный), seen by every manager.
 * One open task per lead and kind: a new time moves the open task instead of adding a second one.
 */
export async function addLeadFollowUpTask(input: { leadId: string; source: "lead_callback_task" | "lead_missed_call_task" | "lead_chain_task" | "lead_recall_task"; title: string; notes: string[]; dueAt: Date; responsibleId: string; actorUserId: string | null; now: Date; reassign?: boolean; phone?: string | null; extra?: Row }) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return { status: "no_workspace" as const };
    const payload = structuredClone(raw) as Row;
    const { responsible: person, team } = pickTaskTeam(payload, input.responsibleId);
    if (!person) return { status: "no_responsible" as const };
    const tasks = Array.isArray(payload.tasks) ? (payload.tasks as Row[]) : [];
    const title = plainText(input.title.slice(0, 160));
    const notes = input.notes.filter(Boolean).map((line) => plainText(line)).join("\n");
    const dueAt = wallClock(input.dueAt);
    const open = tasks.find((task) => task && task.leadId === input.leadId && task.source === input.source && task.status === "open");
    let status: "added" | "moved" = "added";
    // «Позвонить» on the task rings this number; `extra` carries what the reminder shows (Перезвонить, 2026-12-26).
    const more: Row = { ...(input.phone ? { phone: plainText(input.phone.slice(0, 40)) } : {}), ...Object.fromEntries(Object.entries(input.extra ?? {}).map(([key, value]) => [key, typeof value === "string" ? plainText(value) : value])) };
    if (open) {
      Object.assign(open, { title, notes, dueAt, ...more });
      // The chain moves one task from touch to touch; touch 12 may go to another caller (Codex review on PR 925).
      if (input.reassign) Object.assign(open, { responsibleId: person.id, teamIds: team.map((user) => user.id) });
      status = "moved";
    } else {
      const owner = teamOf(payload).find((user) => user.role === "owner");
      tasks.push({
        id: `t_lead_${input.now.getTime().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
        title, dueAt, teamIds: team.map((user) => user.id), responsibleId: person.id, clientId: null, leadId: input.leadId,
        notes, status: "open", createdAt: input.now.toISOString(), createdBy: owner?.id ?? person.id, doneAt: null, source: input.source, ...more,
      });
    }
    payload.tasks = tasks;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 }, ...(input.actorUserId ? { updated_by: input.actorUserId } : {}) },
    });
    if (updated.count === 1) return { status, responsible: person, team, dueAt };
  }
  return { status: "conflict" as const };
}

/** An automatic SMS to a lead, written to the lead's history under `actionKey`. Never throws. */
async function sendLeadFollowUpSms(input: { leadId: string; to: string; body: string; actionKey: string; kind: string; actorUserId: string | null; metadata?: Record<string, string | number | boolean | null> }) {
  try {
    const sms = await sendSms({ to: input.to, body: input.body, actorUserId: input.actorUserId, rawPayload: { kind: input.kind, lead_id: input.leadId } });
    await prisma.activityLog.create({
      data: { entity_type: "lead", entity_id: input.leadId, action_key: input.actionKey, message: `SMS to the client: ${input.body}`, metadata: { status: "sent", twilio_sid: sms.sid, to: sms.to, ...input.metadata } },
    });
    return { status: "sent" as const };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Twilio SMS failed.";
    await prisma.activityLog.create({
      data: { entity_type: "lead", entity_id: input.leadId, action_key: `${input.actionKey}_failed`, message: "SMS to the client failed.", metadata: { status: "failed", error: message } },
    });
    return { status: "failed" as const, error: message };
  }
}

function autoSmsOn() {
  return process.env.LEAD_WELCOME_SMS_ENABLED !== "false" && getTwilioConfig().ready;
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
  const allowed = await filterUserIdsForNotice([recipientUserId], { typeKey, title, kind: "lead" });
  if (!allowed.length) return;
  await prisma.notification.create({
    data: {
      recipient_user_id: allowed[0],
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
    const legacyIds = [...team, ...owners].map((user) => user.id);
    const users = await prisma.user.findMany({
      where: { is_active: true, legacy_user_ids: { hasSome: legacyIds } },
      select: { user_id: true, legacy_user_ids: true },
    });
    const allowed = new Set(await leadNoticeRecipientIds(users.map((user) => user.user_id)));
    const allowedLegacy = users.filter((user) => allowed.has(user.user_id)).flatMap((user) => user.legacy_user_ids);
    await sendTelegramToUsers(allowedLegacy.length ? allowedLegacy : [], telegramNotice(title, message));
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
    const { settings, payload } = await readLeadAutoReplySettings();
    const holidayLine = leadHolidayLine(payload, now);
    const on = settings.enabled;

    const reply = on && input.clientReply !== false;
    const sms = reply && settings.smsEnabled && input.smsConsent !== false
      ? await sendWelcomeSms(input, settings, { now, managerUserId, afterHours })
      : { status: "disabled" as const };
    const email = reply && settings.emailEnabled && input.channel !== "facebook_messenger"
      ? await sendWelcomeEmail(input, settings, now, holidayLine)
      : { status: "disabled" as const };

    const replies = [sms.status === "sent" ? "SMS" : "", email.status === "sent" ? "письмо" : ""].filter(Boolean);
    let task: Awaited<ReturnType<typeof addLeadTask>> | Awaited<ReturnType<typeof addLeadFollowUpTask>> | { status: "disabled" } = { status: "disabled" };
    // The task itself is the record: addLeadTask skips a lead that already has its «lead_auto_task» in
    // `tasks` (re-read on every revision retry), so no extra activity row is written for it.
    const callTime = input.callTime ?? null;
    if (on && settings.taskEnabled) {
      // The visitor chose the time of the call in the form: the task is the consultation at that time,
      // not «call within 15 minutes».
      task = callTime
        ? await addLeadFollowUpTask({
            leadId: input.leadId, source: "lead_callback_task", title: `Консультация: позвонить ${input.name} ${whenRu(callTime)}`,
            notes: [
              `Новый лид (${CHANNEL_LABEL[input.channel]}): ${input.name}. Время звонка клиент выбрал сам в форме заявки.`,
              input.phone ? `Телефон: ${input.phone}.` : "",
              input.email ? `Почта: ${input.email}.` : "",
              replies.length ? `Клиенту уже ушло: ${replies.join(", ")} — с подтверждением времени.` : "Подтверждение клиенту не уходило.",
              "Позвоните точно в это время: проконсультируйте, договоритесь о замере или запишите размеры со слов клиента. Поставлено автоматически.",
            ],
            dueAt: callTime.at, responsibleId: settings.taskResponsibleId, actorUserId: managerUserId, now,
          })
        : await addLeadTask({
            leadId: input.leadId, name: input.name, phone: input.phone, email: input.email, channel: input.channel,
            responsibleId: settings.taskResponsibleId, actorUserId: managerUserId, replies, now,
          });
    }
    const placed = task.status === "added" || task.status === "moved";
    if (callTime && placed) {
      await prisma.activityLog.create({
        data: { entity_type: "lead", entity_id: input.leadId, action_key: LEAD_CALLBACK_TASK_ACTION, message: `Консультация выбрана клиентом в форме: ${whenRu(callTime)}.`, metadata: { call_at: callTime.at.toISOString(), source: "form" } },
      });
    }

    if (input.channel !== "facebook_messenger") {
      const sent = replies.length ? `Клиенту ушло: ${replies.join(" и ")} «спасибо, свяжемся».` : "Автоответ клиенту не уходил — свяжитесь первым.";
      const taskLine = (task.status === "added" || task.status === "moved") ? ` Задача в «Задачах»: ${task.team.map((user) => user.name).join(", ")}.` : "";
      await notify(
        managerUserId,
        input.leadId,
        "lead.first_touch",
        callTime ? `Новый лид — консультация ${whenRu(callTime)}` : afterHours ? "Новый лид (нерабочее время)" : "Новый лид — позвонить сейчас",
        `${input.name}${input.phone ? `, ${input.phone}` : ""}. ${sent}${taskLine}${callTime ? ` Клиент сам выбрал время звонка: ${whenRu(callTime)}.` : afterHours ? "" : " Перезвоните в течение 5 минут."}`,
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

  // Messenger keeps its own wording: the bot is already arranging the visit in the chat. The rest get the
  // standard greeting — outside office hours it asks what time to call — or the owner's own text. A lead who
  // chose the time of the call in the form gets that time back.
  const template = input.callTime
    ? buildLeadCallTimeSms({ name: input.name, time: input.callTime })
    : leadWelcomeSmsBody(settings, { name: input.name, channel: input.channel, now: ctx.now });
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
async function sendWelcomeEmail(input: FirstTouchInput, settings: LeadAutoReplySettings, now: Date, holidayLine = "") {
  const to = (input.email ?? "").trim().toLowerCase();
  if (!looksLikeEmail(to)) return { status: "no_email" as const };
  if (await alreadyLogged(input.leadId, LEAD_AUTO_EMAIL_ACTION)) return { status: "already_sent" as const };
  const vars = { name: input.name, now, companyPhone: settings.companyPhone };
  try {
    // «15 касаний»: once the company address is set, every email carries it and the Unsubscribe link.
    const { leadEmailFooter } = await import("./lead-touch-chain");
    const sent = await sendPrimaryGmail({
      to,
      subject: renderLeadAutoReply(settings.emailSubject, vars),
      body: withHolidayLine(renderLeadAutoReply(settings.emailBody, vars), holidayLine) + (await leadEmailFooter(input.leadId)),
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
    // 45 days: the «15 касаний» chain texts the client for 30 days, and his answer must reach the lead.
    const since = new Date(Date.now() - 45 * 24 * 60 * 60 * 1000);
    const candidates = await prisma.lead.findMany({
      where: { phone: { contains: digits.slice(-7) }, created_at: { gte: since } },
      select: { lead_id: true, name: true, phone: true, assigned_manager_id: true },
      orderBy: { created_at: "desc" },
      take: 10,
    });
    const lead = candidates.find((item) => (item.phone || "").replace(/\D/g, "").endsWith(digits));
    if (!lead) return;
    const welcomed = await prisma.activityLog.findFirst({
      where: { entity_type: "lead", entity_id: lead.lead_id, action_key: { in: [LEAD_WELCOME_SMS_ACTION, LEAD_MISSED_CALL_SMS_ACTION, "lead.chain_touch"] } },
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
    // Owner, 2026-12-23: after STOP nothing more goes to the client, and Danil does not call either.
    if (isLeadStopReply(body)) {
      const { stopLeadTouchChain } = await import("./lead-touch-chain");
      await stopLeadTouchChain(lead.lead_id, "stop");
    } else if (/^\s*3\s*[.!]?\s*$/.test(body)) {
      // «3» answers touch 9 («not needed»): a decline, so the chain and the call tasks stop.
      const { stopLeadTouchChainIfDeclined } = await import("./lead-touch-chain");
      await stopLeadTouchChainIfDeclined(lead.lead_id);
    }
    const managerUserId = await resolveManagerUserId(lead.assigned_manager_id);
    // Owner, 2026-12-10: «если клиент отвечает „позвоните мне завтра в 10“ — это значит консультация, и
    // ставится задача менеджеру, кто на первичке». The client gets the time back, so he knows it was read.
    const now = new Date();
    const time = isLeadStopReply(body) ? null : parseLeadCallbackTime(body, now);
    if (time) {
      const { settings } = await readLeadAutoReplySettings();
      const when = whenRu(time);
      const task = await addLeadFollowUpTask({
        leadId: lead.lead_id, source: "lead_callback_task", title: `Консультация: позвонить ${lead.name} ${when}`,
        notes: [
          `Клиент сам назвал время в ответ на SMS: «${body}».`,
          lead.phone ? `Телефон: ${lead.phone}.` : "",
          "Позвоните точно в это время: проконсультируйте, договоритесь о замере или запишите размеры со слов клиента. Поставлено автоматически.",
        ],
        dueAt: time.at, responsibleId: settings.taskResponsibleId, actorUserId: managerUserId, now,
      });
      const placed = task.status === "added" || task.status === "moved";
      let confirmed = false;
      if (placed && lead.phone && autoSmsOn() && settings.smsEnabled) {
        const sms = await sendLeadFollowUpSms({
          leadId: lead.lead_id, to: lead.phone, body: buildCallbackConfirmSms({ name: lead.name, time }),
          actionKey: LEAD_CALLBACK_CONFIRM_ACTION, kind: "lead_callback_confirm", actorUserId: managerUserId, metadata: { call_at: time.at.toISOString() },
        });
        confirmed = sms.status === "sent";
      }
      if (placed) {
        await prisma.activityLog.create({
          data: { entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CALLBACK_TASK_ACTION, message: `Консультация назначена клиентом: ${when}.`, metadata: { call_at: time.at.toISOString(), message_sid: input.messageSid, confirmed } },
        });
        await notify(
          managerUserId, lead.lead_id, "lead.callback_requested", `Консультация ${when}: ${lead.name}`,
          `Клиент ответил по SMS: «${body}» — ${lead.phone}. Задача в «Задачах»: ${task.team.map((user) => user.name).join(", ")}.${confirmed ? " Клиенту ушло подтверждение времени." : " Подтверждение клиенту не уходило — подтвердите время сами."}`,
        );
        return;
      }
    }
    // He wrote before the agreed call-back: the manager hears at once, not on the call-back day (Owner, 2026-12-26).
    const pausedUntil = await leadCallbackPausedUntil(lead.lead_id, now);
    await notify(
      managerUserId,
      lead.lead_id,
      "lead.sms_reply",
      pausedUntil ? `Клиент написал раньше перезвона: ${lead.name}` : `Ответ клиента по SMS: ${lead.name}`,
      pausedUntil
        ? `«${body}» — ${lead.phone}. Договаривались перезвонить ${pausedUntil.toLocaleString("ru-RU", { timeZone: "America/Los_Angeles", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}; клиент пишет сам — ответьте сейчас.`
        : `«${body}» — ${lead.phone}. Если это удобное время для звонка, позвоните в это время.`,
    );
  } catch (error) {
    console.error("lead_sms_reply_failed", error instanceof Error ? error.message : error);
  }
}

/**
 * The manager marked a call «Не дозвонились». Owner, 2026-12-10: «система пишет как человек: понимаем, что вы
 * могли быть заняты, мы готовы перезвонить в любое другое удобное для вас время. Мы не должны клиента
 * отпускать — система напоминает менеджеру позвонить повторно, а если написать, то пишет сама».
 * The client gets one SMS per missed call (8:00–20:00 Los Angeles, at most LEAD_MISSED_CALL_SMS_LIMIT per lead,
 * none after «STOP»); the manager gets a task to call again in two hours. Never throws.
 */
export async function handleLeadMissedCall(input: { leadId: string; actorUserId: string | null; now?: Date }) {
  const now = input.now ?? new Date();
  try {
    const lead = await prisma.lead.findUnique({ where: { lead_id: input.leadId }, select: { lead_id: true, name: true, phone: true, assigned_manager_id: true } });
    if (!lead) return { status: "no_lead" as const };
    const { settings } = await readLeadAutoReplySettings();
    const managerUserId = await resolveManagerUserId(lead.assigned_manager_id ?? input.actorUserId);

    let sms: "sent" | "failed" | "no_phone" | "off" | "quiet_hours" | "limit" | "stopped" | "recent" | "no_consent" | "callback" = "off";
    // The client asked to be called back later (Перезвонить): until then no automatic text (Owner, 2026-12-26).
    const pausedUntil = await leadCallbackPausedUntil(lead.lead_id, now);
    if (!lead.phone) sms = "no_phone";
    else if (pausedUntil) sms = "callback";
    else if (!autoSmsOn() || !settings.smsEnabled) sms = "off";
    else if (!isLeadContactHours(now)) sms = "quiet_hours";
    // A STOP from this number (PR #725 keeps the record) ends every automatic text.
    else if (await websiteServiceSmsBlocked(lead.phone)) sms = "stopped";
    else {
      const history = await prisma.activityLog.findMany({
        where: { entity_type: "lead", entity_id: lead.lead_id, action_key: { in: [LEAD_MISSED_CALL_SMS_ACTION, LEAD_SMS_REPLY_ACTION, LEAD_WELCOME_SMS_ACTION] } },
        select: { action_key: true, message: true, created_at: true },
        orderBy: { created_at: "desc" },
        take: 50,
      });
      const sent = history.filter((item) => item.action_key === LEAD_MISSED_CALL_SMS_ACTION);
      const stopped = history.some((item) => item.action_key === LEAD_SMS_REPLY_ACTION && isLeadStopReply(String(item.message || "").replace(/^Customer replied by SMS:\s*/, "")));
      // A follow-up text goes only where the first SMS went (the lead's request carried the consent) or where
      // the client has texted us himself; a website lead without the consent receipt gets a call, not a text.
      const texted = history.some((item) => item.action_key === LEAD_WELCOME_SMS_ACTION || item.action_key === LEAD_SMS_REPLY_ACTION);
      if (stopped) sms = "stopped";
      else if (!texted) sms = "no_consent";
      else if (sent.length >= LEAD_MISSED_CALL_SMS_LIMIT) sms = "limit";
      else if (sent[0] && now.getTime() - sent[0].created_at.getTime() < 20 * 60 * 60 * 1000) sms = "recent";
      else {
        sms = (await sendLeadFollowUpSms({
          leadId: lead.lead_id, to: lead.phone, body: buildMissedCallSms({ name: lead.name }),
          actionKey: LEAD_MISSED_CALL_SMS_ACTION, kind: "lead_missed_call", actorUserId: managerUserId,
        })).status;
      }
    }

    const smsLine: Record<typeof sms, string> = {
      sent: "Клиенту автоматически ушло SMS: «звонили вам, напишите, когда удобно поговорить».",
      failed: "SMS клиенту не отправилось — напишите ему сами.",
      no_phone: "Телефона нет — напишите клиенту на почту.",
      off: "Автоматические SMS выключены — напишите клиенту сами.",
      quiet_hours: "SMS не ушло: клиентам пишем с 8:00 до 20:00.",
      limit: `Клиенту уже ушло ${LEAD_MISSED_CALL_SMS_LIMIT} SMS «не дозвонились» — дальше только звонок или личное сообщение.`,
      stopped: "Клиент ответил STOP — SMS ему больше не отправляем, только звонок.",
      recent: "SMS «не дозвонились» клиенту сегодня уже уходило — второй раз не пишем.",
      no_consent: "SMS не ушло: в заявке этого клиента нет согласия на SMS, первое SMS ему не отправлялось. Позвоните ещё раз или напишите сами.",
      callback: "SMS не ушло: клиент просил перезвонить позже, автосообщения ему на паузе.",
    };
    const retryAt = missedCallRetryAt(now);
    const task = await addLeadFollowUpTask({
      leadId: lead.lead_id, source: "lead_missed_call_task", title: `Перезвонить: ${lead.name} (не дозвонились)`,
      notes: [lead.phone ? `Телефон: ${lead.phone}.` : "", smsLine[sms], "Позвоните ещё раз. Если клиент ответит временем — задача на консультацию встанет сама. Поставлено автоматически."],
      dueAt: retryAt, responsibleId: settings.taskResponsibleId, actorUserId: managerUserId, now,
    });
    return { status: "ok" as const, sms, task: task.status };
  } catch (error) {
    console.error("lead_missed_call_failed", error instanceof Error ? error.message : error);
    return { status: "failed" as const };
  }
}

/**
 * The Messenger bot reports when the customer wants the call. Owner, 2026-12-10: «если клиент отвечает
 * „позвоните мне завтра в 10“ — это значит консультация, и ставится задача менеджеру, кто на первичке».
 * A time the CRM can read puts the consultation at that time; words it cannot read («any time», «after work»)
 * still put a task — for the next working moment, with the customer's words in it — so the call is not lost.
 */
export async function notifyLeadCallbackRequest(input: {
  leadId: string;
  name: string;
  phone: string;
  callbackTime: string;
  managerUserId: string | null;
  now?: Date;
}) {
  try {
    const now = input.now ?? new Date();
    const said = input.callbackTime.slice(0, 200);
    const time = parseLeadCallbackTime(said, now);
    const { settings } = await readLeadAutoReplySettings();
    const task = await addLeadFollowUpTask({
      leadId: input.leadId, source: "lead_callback_task",
      title: time ? `Консультация: позвонить ${input.name} ${whenRu(time)}` : `Перезвонить: ${input.name} (Messenger)`,
      notes: [
        `Клиент в Messenger попросил позвонить и назвал время: «${said}».`,
        input.phone ? `Телефон: ${input.phone}.` : "",
        time ? "Позвоните точно в это время: проконсультируйте, договоритесь о замере или запишите размеры со слов клиента. Поставлено автоматически." : "Время записано словами клиента — уточните и позвоните. Поставлено автоматически.",
      ],
      dueAt: time ? time.at : leadTaskDueAt(now), responsibleId: settings.taskResponsibleId, actorUserId: input.managerUserId, now,
    });
    const placed = task.status === "added" || task.status === "moved";
    if (placed) {
      await prisma.activityLog.create({
        data: { entity_type: "lead", entity_id: input.leadId, action_key: LEAD_CALLBACK_TASK_ACTION, message: `Клиент в Messenger попросил позвонить: «${said}».`, metadata: { call_at: time ? time.at.toISOString() : null, source: "messenger" } },
      });
    }
    await notify(
      input.managerUserId,
      input.leadId,
      "lead.callback_requested",
      time ? `Консультация ${whenRu(time)}: ${input.name}` : `Перезвонить: ${input.name}`,
      `Клиент из Messenger просит позвонить: «${said}» — ${input.phone}.${placed ? ` Задача в «Задачах»: ${task.team.map((user) => user.name).join(", ")}.` : ""}`,
    );
  } catch (error) {
    console.error("lead_callback_notify_failed", error instanceof Error ? error.message : error);
  }
}
