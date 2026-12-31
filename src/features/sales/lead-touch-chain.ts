// «15 касаний» on the server: the counter for the lead card, the common stop, the unsubscribe and touches 5–15.
// Everything here does nothing while the chain is off (Настройки → Автосвязь → «15 касаний», off by default),
// except the counter, which only reads. Owner approved the chain on 2026-12-23; turning it on is his step.
import { Prisma } from "@prisma/client";

import { sendPrimaryGmail } from "@/features/gmail/service";
import { getTwilioConfig, sendSms, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";
import { teamOf } from "@/lib/operations-agent/crm-tasks";

import { CALLBACK_FOLLOW_UP_TYPE, LEAD_CALLBACK_DONE_ACTION, callbackTaskDone } from "./lead-callback-core";
import { addLeadFollowUpTask, pickTaskTeam } from "./lead-first-touch";
import {
  LEAD_CALL_TASK_SOURCES,
  LEAD_CHAIN_MAX_AGE_DAYS,
  LEAD_CHAIN_SKIPPED_ACTION,
  LEAD_CHAIN_STOPPED_ACTION,
  LEAD_CHAIN_TASK_SOURCE,
  LEAD_CHAIN_TOUCH_ACTION,
  LEAD_EMAIL_UNSUBSCRIBED_ACTION,
  chainEmailFooter,
  chainFirstName,
  laDay,
  leadChainState,
  normalizeLeadTouchChainSettings,
  renderChainText,
  signUnsubscribeToken,
  stopReasonRu,
  touchEvents,
  type ChainLead,
  type ChainLog,
  type ChainStopReason,
  type LeadTouchChainSettings,
  type LeadTouchStep,
  touch9Declined,
  laAt,
} from "./lead-touch-chain-core";

type Row = Record<string, unknown>;
const WORKSPACE_ID = "primary";
const OPEN_STAGES = ["NEW_LEAD", "CONTACTING", "CONTACTED", "QUALIFIED"];
/** Lead history the counter reads. The Messenger keys come from the bot, the rest from the CRM. */
const TOUCH_ACTIONS = [
  "lead.welcome_sms", "lead.welcome_sms_failed", "lead.auto_reply_email", "lead.auto_reply_email_failed", "lead.auto_task",
  "lead.callback_task", "lead.callback_confirm_sms", "lead.callback_confirm_sms_failed", "lead.missed_call_sms", "lead.missed_call_sms_failed",
  "lead.call_started", "lead.contact_tag_changed", "lead.sms_reply", "lead.messenger_reply",
  "lead.manager_sms", "lead.manager_sms_failed",
  "integration.facebook_messenger.lead", "integration.facebook_messenger.booking", "integration.facebook_messenger.booking_sms",
  LEAD_CHAIN_TOUCH_ACTION, `${LEAD_CHAIN_TOUCH_ACTION}_failed`, LEAD_CHAIN_SKIPPED_ACTION, LEAD_CHAIN_STOPPED_ACTION, LEAD_EMAIL_UNSUBSCRIBED_ACTION,
  "lead.callback_scheduled", "lead.callback_done", "lead.callback_cleared",
];

/**
 * The call-back the manager promised this lead and has not made yet (FollowUp «callback», «Перезвонить»), or null.
 * Its time is when automatic messages may go again.
 */
export async function activeLeadCallback(leadId: string, now = new Date()) {
  const callback = await prisma.followUp.findFirst({
    where: { lead_id: leadId, type_key: CALLBACK_FOLLOW_UP_TYPE, status: "scheduled" },
    orderBy: { due_at: "desc" },
    select: { follow_up_id: true, due_at: true, notes: true, created_at: true, assigned_to: true, created_by: true },
  });
  if (!callback) return null;
  // Ticked in «Задачи» without opening the lead: the call was made, so the promise is kept and nothing waits on it.
  const payload = await workspacePayload().catch(() => null);
  if (!callbackTaskDone(payload, callback.follow_up_id)) return callback;
  const settled = await prisma.followUp.updateMany({
    where: { follow_up_id: callback.follow_up_id, status: "scheduled" },
    data: { status: "completed", outcome: "done", completed_at: now },
  }).catch(() => ({ count: 0 }));
  if (settled.count) {
    await prisma.activityLog.create({
      data: { entity_type: "lead", entity_id: leadId, action_key: LEAD_CALLBACK_DONE_ACTION, message: "Перезвон отмечен в «Задачах»", metadata: { outcome: "done", via: "tasks" } },
    }).catch(() => undefined);
  }
  return null;
}

async function workspacePayload(): Promise<Row | null> {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true } });
  const raw = workspace?.payload;
  return raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Row) : null;
}

function settingsOf(payload: Row | null) {
  const settings = payload?.settings && typeof payload.settings === "object" ? (payload.settings as Row) : {};
  return {
    chain: normalizeLeadTouchChainSettings(settings.leadTouchChain),
    autoReplyResponsibleId: typeof (settings.leadAutoReply as Row | undefined)?.taskResponsibleId === "string" ? String((settings.leadAutoReply as Row).taskResponsibleId) : "",
  };
}

export async function readLeadTouchChainSettings() {
  return settingsOf(await workspacePayload()).chain;
}

function chainDisabledByEnv() {
  return process.env.LEAD_TOUCH_CHAIN_DISABLED === "true";
}

const leadSelect = {
  lead_id: true, name: true, first_name: true, phone: true, email: true, notes: true, contact_tag: true, created_at: true,
  assigned_manager_id: true,
  pipeline_status: { select: { status_code: true } },
  city: { select: { name_en: true } },
  website_service_sms_consent: { select: { lead_id: true } },
} satisfies Prisma.LeadSelect;
type LeadRow = Prisma.LeadGetPayload<{ select: typeof leadSelect }>;

async function leadLogs(leadId: string): Promise<ChainLog[]> {
  const rows = await prisma.activityLog.findMany({
    where: { entity_type: "lead", entity_id: leadId, action_key: { in: TOUCH_ACTIONS } },
    orderBy: { created_at: "asc" },
    select: { action_key: true, created_at: true, message: true, metadata: true },
    take: 500,
  });
  return rows.map((row) => ({ action: row.action_key, at: row.created_at, message: row.message, metadata: row.metadata }));
}

async function chainLead(lead: LeadRow, logs: ChainLog[]): Promise<ChainLead> {
  const phone = (lead.phone ?? "").trim();
  const texted = logs.some((log) => ["lead.welcome_sms", "lead.missed_call_sms", "lead.sms_reply"].includes(log.action));
  return {
    createdAt: lead.created_at,
    stageCode: lead.pipeline_status.status_code,
    contactTag: lead.contact_tag,
    notes: lead.notes,
    hasPhone: phone.replace(/\D/g, "").length >= 10,
    hasEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test((lead.email ?? "").trim()),
    smsConsent: Boolean(lead.website_service_sms_consent) || texted,
    smsBlocked: phone ? await websiteServiceSmsBlocked(phone).catch(() => false) : false,
  };
}

function serializeStep(step: LeadTouchStep) {
  return { n: step.n, channel: step.channel, purpose: step.purpose, who: step.who };
}

/** The counter and the history for the lead card. Reads only. */
export async function leadTouchSummary(leadId: string, now = new Date()) {
  const lead = await prisma.lead.findUnique({ where: { lead_id: leadId }, select: leadSelect });
  if (!lead) return null;
  const [logs, payload, callback] = await Promise.all([leadLogs(leadId), workspacePayload(), activeLeadCallback(leadId)]);
  const { chain } = settingsOf(payload);
  const state = leadChainState({ settings: { ...chain, enabled: chain.enabled && !chainDisabledByEnv() }, lead: await chainLead(lead, logs), logs, now, callback: callback ? { until: callback.due_at } : null });
  const events = touchEvents(logs);
  return {
    chain: { enabled: chain.enabled && !chainDisabledByEnv(), mode: chain.mode },
    state: {
      status: state.status,
      reached: state.reached,
      total: state.total,
      stop_reason: state.stopReason ?? null,
      stop_reason_text: state.stopReason ? stopReasonRu(state.stopReason) : null,
      paused_until: state.pausedUntil?.toISOString() ?? null,
      wait_reason: state.waitReason ?? null,
      next: state.next ? { ...serializeStep(state.next.step), due_at: state.next.dueAt.toISOString(), send_at: state.next.sendAt.toISOString() } : null,
    },
    callback: callback ? { follow_up_id: callback.follow_up_id, at: callback.due_at.toISOString(), note: callback.notes ?? "", set_at: callback.created_at.toISOString() } : null,
    touches: events.filter((event) => event.direction === "out" && event.channel !== "note" && event.result !== "не ушло").length,
    events: events.slice(-40).reverse().map((event) => ({
      at: event.at.toISOString(), direction: event.direction, channel: event.channel, n: event.n ?? null, label: event.label, result: event.result ?? null,
    })),
  };
}

// ---------------------------------------------------------------------------
// The common stop: STOP, decline or booking. Closes the call tasks so nobody calls a client who said stop.
// ---------------------------------------------------------------------------

export async function closeLeadTasks(leadId: string, sources: readonly string[], note: string, now: Date) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
    const raw = workspace?.payload;
    if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return 0;
    const payload = structuredClone(raw) as Row;
    const tasks = Array.isArray(payload.tasks) ? (payload.tasks as Row[]) : [];
    let closed = 0;
    for (const task of tasks) {
      if (!task || task.leadId !== leadId || task.status !== "open" || !sources.includes(String(task.source ?? ""))) continue;
      task.status = "done";
      task.doneAt = now.toISOString();
      task.notes = [String(task.notes ?? ""), note].filter(Boolean).join("\n");
      closed++;
    }
    if (!closed) return 0;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: workspace.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) return closed;
  }
  return 0;
}

/**
 * Stop the chain for one lead. STOP and a decline close every call task of the lead (Owner, 2026-12-23: after STOP
 * Danil does not call either); a booking closes only the chain's own tasks — the consultation task stays.
 * Does nothing while the chain is off.
 */
export async function stopLeadTouchChain(leadId: string, reason: Exclude<ChainStopReason, "finished">, now = new Date()) {
  try {
    const settings = await readLeadTouchChainSettings();
    if (!settings.enabled || chainDisabledByEnv()) return { status: "off" as const };
    const last = await prisma.activityLog.findFirst({
      where: { entity_type: "lead", entity_id: leadId, action_key: LEAD_CHAIN_STOPPED_ACTION },
      orderBy: { created_at: "desc" },
      select: { metadata: true },
    });
    const lastReason = last?.metadata && typeof last.metadata === "object" ? (last.metadata as Row).reason : null;
    const sources = reason === "booked" ? [LEAD_CHAIN_TASK_SOURCE] : [...LEAD_CALL_TASK_SOURCES];
    const closed = await closeLeadTasks(leadId, sources, `Закрыто автоматически: цепочка касаний остановлена (${stopReasonRu(reason)}).`, now);
    if (lastReason !== reason || closed) {
      await prisma.activityLog.create({
        data: {
          entity_type: "lead", entity_id: leadId, action_key: LEAD_CHAIN_STOPPED_ACTION,
          message: `Цепочка касаний остановлена: ${stopReasonRu(reason)}.${closed ? ` Закрыто задач на звонок: ${closed}.` : ""}`,
          metadata: { reason, closed_tasks: closed },
        },
      });
    }
    return { status: "stopped" as const, closed };
  } catch (error) {
    console.error("lead_chain_stop_failed", error instanceof Error ? error.message : error);
    return { status: "failed" as const };
  }
}

/** The client answered touch 9 with «3» (not needed): the chain stops as a decline and the call tasks close. */
export async function stopLeadTouchChainIfDeclined(leadId: string) {
  try {
    if (!touch9Declined(await leadLogs(leadId))) return { status: "not_declined" as const };
    return await stopLeadTouchChain(leadId, "declined");
  } catch (error) {
    console.error("lead_chain_decline_failed", error instanceof Error ? error.message : error);
    return { status: "failed" as const };
  }
}

/** The client pressed Unsubscribe in an email. Recorded whether the chain is on or off; then the chain stops. */
export async function recordLeadEmailUnsubscribe(leadId: string) {
  const lead = await prisma.lead.findUnique({ where: { lead_id: leadId }, select: { lead_id: true } });
  if (!lead) return false;
  const already = await prisma.activityLog.findFirst({ where: { entity_type: "lead", entity_id: leadId, action_key: LEAD_EMAIL_UNSUBSCRIBED_ACTION }, select: { activity_id: true } });
  if (!already) {
    await prisma.activityLog.create({
      data: { entity_type: "lead", entity_id: leadId, action_key: LEAD_EMAIL_UNSUBSCRIBED_ACTION, message: "Клиент отписался от писем по ссылке Unsubscribe.", metadata: { channel: "email" } },
    });
  }
  await stopLeadTouchChain(leadId, "stop");
  return true;
}

/** A lead already in the CRM has unsubscribed: no automatic email of any kind goes to it. */
export async function leadEmailUnsubscribed(leadId: string) {
  return Boolean(await prisma.activityLog.findFirst({ where: { entity_type: "lead", entity_id: leadId, action_key: LEAD_EMAIL_UNSUBSCRIBED_ACTION }, select: { activity_id: true } }));
}

/** The foot for any email to a lead: the company address and Unsubscribe; empty until the address is set. */
export async function leadEmailFooter(leadId: string) {
  try {
    const settings = await readLeadTouchChainSettings();
    return settings.companyAddress ? `\n\n—\n${chainEmailFooter(settings.companyAddress, leadUnsubscribeUrl(leadId))}` : "";
  } catch {
    return "";
  }
}

export function leadUnsubscribeUrl(leadId: string) {
  const base = getEnv().appUrl.replace(/\/$/, "");
  return `${base}/api/public/lead-unsubscribe?t=${encodeURIComponent(signUnsubscribeToken(leadId, getEnv().authSecret))}`;
}

// ---------------------------------------------------------------------------
// The worker: touches 5–15.
// ---------------------------------------------------------------------------

function latinFirstName(name: unknown) {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[A-Za-z][A-Za-z'-]{1,30}$/.test(first) ? first : "";
}

const CHANNEL_RU = { sms: "SMS", email: "письмо", call: "звонок" } as const;

async function runStep(input: { lead: LeadRow; step: LeadTouchStep; settings: LeadTouchChainSettings; payload: Row; autoReplyResponsibleId: string; skipped: number[]; now: Date }) {
  const { lead, step, settings, payload, now } = input;
  const chosen = step.n === 12 && settings.touch12CallerId ? settings.touch12CallerId : settings.taskResponsibleId || input.autoReplyResponsibleId;
  const { responsible } = pickTaskTeam(payload, chosen);
  const callerUser = responsible ? teamOf(payload).find((user) => user.id === responsible.id) : null;
  const text = renderChainText(step, {
    name: chainFirstName(lead.first_name || lead.name),
    area: lead.city?.name_en?.trim() || "your area",
    phone: settings.companyPhone,
    bookingUrl: settings.bookingUrl,
    worksUrl: settings.worksUrl,
    caller: latinFirstName(callerUser?.name),
  });
  const phone = (lead.phone ?? "").trim();
  const email = (lead.email ?? "").trim();
  const emailBody = settings.companyAddress ? `${text.body}\n\n—\n${chainEmailFooter(settings.companyAddress, leadUnsubscribeUrl(lead.lead_id))}` : text.body;

  let mode: "auto" | "task" = "task";
  let why = "";
  if (settings.mode === "auto" && step.channel === "sms") {
    if (!getTwilioConfig().ready) why = "SMS не подключены";
    else if (await websiteServiceSmsBlocked(phone)) return { status: "stop" as const };
    else mode = "auto";
  } else if (settings.mode === "auto" && step.channel === "email") {
    if (!settings.companyAddress) why = "в настройках нет адреса компании для письма";
    else mode = "auto";
  }

  if (input.skipped.length) {
    await prisma.activityLog.create({
      data: { entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CHAIN_SKIPPED_ACTION, message: `Цепочка пропустила касания ${input.skipped.join(", ")}.`, metadata: { steps: input.skipped } },
    });
  }

  if (mode === "auto") {
    try {
      if (step.channel === "sms") {
        const sms = await sendSms({ to: phone, body: text.body, actorUserId: null, rawPayload: { kind: "lead_chain_touch", lead_id: lead.lead_id, n: step.n } });
        await prisma.activityLog.create({
          data: { entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CHAIN_TOUCH_ACTION, message: `Касание ${step.n}, SMS: ${text.body}`, metadata: { n: step.n, channel: "sms", mode: "auto", twilio_sid: sms.sid } },
        });
      } else {
        await sendPrimaryGmail({ to: email, subject: text.subject, body: emailBody });
        await prisma.activityLog.create({
          data: { entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CHAIN_TOUCH_ACTION, message: `Касание ${step.n}, письмо: ${text.subject}`, metadata: { n: step.n, channel: "email", mode: "auto" } },
        });
      }
      return { status: "sent" as const };
    } catch (error) {
      const message = error instanceof Error ? error.message : "send failed";
      await prisma.activityLog.create({
        data: { entity_type: "lead", entity_id: lead.lead_id, action_key: `${LEAD_CHAIN_TOUCH_ACTION}_failed`, message: `Касание ${step.n} не ушло.`, metadata: { n: step.n, channel: step.channel, mode: "auto", error: message } },
      });
      return { status: "failed" as const };
    }
  }

  // A task for the manager with the ready text: he calls, or sends the message himself.
  const lines = [
    `Касание ${step.n} из 15 цепочки: ${step.purpose}.`,
    step.channel === "call" ? `Позвоните клиенту${phone ? `: ${phone}` : ""}. Цену не называем — точная цена только после замера.` : step.channel === "sms" ? `Отправьте клиенту SMS${phone ? ` на ${phone}` : ""}:` : `Отправьте клиенту письмо${email ? ` на ${email}` : ""}. Тема: ${text.subject}`,
    step.channel === "call" ? `Скрипт: ${text.body}` : step.channel === "sms" ? text.body : emailBody,
    why ? `Автоотправка не сработала: ${why}.` : "",
    "Если клиент написал STOP или отказался — не пишите и не звоните, отметьте отказ в карточке.",
    "Поставлено цепочкой «15 касаний» автоматически.",
  ];
  const task = await addLeadFollowUpTask({
    leadId: lead.lead_id, source: LEAD_CHAIN_TASK_SOURCE,
    title: `Касание ${step.n}: ${CHANNEL_RU[step.channel]} — ${lead.name}`, notes: lines,
    dueAt: now, responsibleId: chosen, actorUserId: null, now, reassign: true,
  });
  if (task.status !== "added" && task.status !== "moved") return { status: "failed" as const };
  await prisma.activityLog.create({
    data: { entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CHAIN_TOUCH_ACTION, message: `Касание ${step.n}: задача «${step.purpose}» — ${task.responsible.name}.`, metadata: { n: step.n, channel: step.channel, mode: "task" } },
  });
  return { status: "task" as const };
}

/** One pass over the open leads of the last 45 days. Nothing happens while the chain is off. */
export async function runLeadTouchChain(now = new Date()) {
  if (chainDisabledByEnv()) return { status: "off" as const };
  const payload = await workspacePayload();
  const { chain: settings, autoReplyResponsibleId } = settingsOf(payload);
  if (!settings.enabled || !payload) return { status: "off" as const };
  const since = new Date(now.getTime() - LEAD_CHAIN_MAX_AGE_DAYS * 86_400_000);
  // Leads from before the chain was turned on stay out in the query itself, and the scan goes page by page, so
  // finished or stopped leads never crowd out newer ones (Codex review on PR 925).
  const startAt = settings.startFrom ? laAt(settings.startFrom, 0) : null;
  const from = startAt && startAt > since ? startAt : since;
  let done = 0;
  let seen = 0;
  let cursor: string | null = null;
  for (;;) {
    const leads: Prisma.LeadGetPayload<{ select: typeof leadSelect }>[] = await prisma.lead.findMany({
      where: { created_at: { gte: from }, pipeline_status: { status_code: { in: OPEN_STAGES } } },
      select: leadSelect,
      orderBy: [{ created_at: "asc" }, { lead_id: "asc" }],
      take: LEAD_PAGE,
      ...(cursor ? { cursor: { lead_id: cursor }, skip: 1 } : {}),
    });
    seen += leads.length;
    for (const lead of leads) done += await runLeadChainFor(lead, settings, payload, autoReplyResponsibleId, now);
    if (leads.length < LEAD_PAGE) break;
    cursor = leads[leads.length - 1].lead_id;
  }
  return { status: "ran" as const, leads: seen, done };
}

const LEAD_PAGE = 200;

async function runLeadChainFor(
  lead: Prisma.LeadGetPayload<{ select: typeof leadSelect }>,
  settings: LeadTouchChainSettings,
  payload: Row,
  autoReplyResponsibleId: string,
  now: Date,
) {
  {
    if (settings.startFrom && laDay(lead.created_at) < settings.startFrom) return 0;
    try {
      const [logs, callback] = await Promise.all([leadLogs(lead.lead_id), activeLeadCallback(lead.lead_id)]);
      const state = leadChainState({ settings, lead: await chainLead(lead, logs), logs, now, callback: callback ? { until: callback.due_at } : null });
      if (state.status === "stopped" && (state.stopReason === "stop" || state.stopReason === "declined")) {
        await stopLeadTouchChain(lead.lead_id, state.stopReason, now);
        return 0;
      }
      if (state.status !== "due" || !state.next) return 0;
      if (logs.some((log) => log.action === LEAD_CHAIN_TOUCH_ACTION && Number((log.metadata as Row | null)?.n) === state.next!.step.n)) return 0;
      const result = await runStep({ lead, step: state.next.step, settings, payload, autoReplyResponsibleId, skipped: state.skipped, now });
      if (result.status === "stop") {
        await stopLeadTouchChain(lead.lead_id, "stop", now);
        return 0;
      }
      return 1;
    } catch (error) {
      console.error("lead_chain_step_failed", error instanceof Error ? error.message : error);
      return 0;
    }
  }
}

/** Every 15 minutes, once per server process. A no-op while the chain is off. */
export function startLeadTouchChainScheduler() {
  const holder = globalThis as unknown as Record<string, unknown>;
  if (holder.__rolanproLeadTouchChain) return;
  const run = () => runLeadTouchChain().catch((error) => console.error("[lead-touch-chain] cycle failed", error instanceof Error ? error.message : error));
  holder.__rolanproLeadTouchChain = setInterval(run, 15 * 60 * 1000);
  setTimeout(run, 3 * 60 * 1000).unref?.();
}
