import { persistMessagingReferral, type MessagingReferral } from "@/features/integrations/messaging-referral";
import { onLeadCreated } from "@/features/core/events";
import { stampLeadSource } from "@/features/leads/stamp-source";
import { normalizeContactPhone } from "@/features/integrations/facebook-messenger-core";
import {
  acquireFacebookMessengerLock,
  resolveFacebookMessengerActorAndManager,
  type FacebookMessengerDbClient,
} from "@/features/integrations/facebook-messenger-db";
import { getTwilioConfig, sendWhatsApp } from "@/features/twilio/service";
import { requestAnthropicMessage, resolveAnthropicModel } from "@/lib/anthropic/client";
import { prisma } from "@/lib/db";

import {
  buildWhatsAppSystemPrompt,
  humanTookOver,
  parseWhatsAppBotOutput,
  toAnthropicMessages,
  WHATSAPP_BOT_KIND,
  WHATSAPP_LEAD_SOURCE,
  whatsappLeadName,
  type WhatsAppHistoryItem,
} from "./whatsapp-bot-core";

const INBOUND_ACTION = "lead.whatsapp_inbound";
const REPLY_ACTION = "lead.whatsapp_bot_reply";

type InboundWhatsApp = {
  from: string;
  body: string;
  messageSid: string;
  profileName?: string | null;
  numMedia?: number;
  referral: MessagingReferral | null;
  provider: "twilio_whatsapp" | "whatsapp_cloud";
};

async function notify(recipientUserId: string | null, leadId: string, typeKey: string, title: string, message: string) {
  const { filterUserIdsForNotice } = await import("@/features/notifications/staff-prefs");
  const allowed = await filterUserIdsForNotice([recipientUserId], { typeKey, title, kind: "lead" });
  if (!allowed.length) return;
  await prisma.notification.create({
    data: {
      recipient_user_id: allowed[0],
      entity_type: "lead",
      entity_id: leadId,
      type_key: typeKey,
      title: title.slice(0, 180),
      message: message.slice(0, 2000),
    },
  });
}

async function createWhatsAppLead(tx: FacebookMessengerDbClient, phone: string, input: InboundWhatsApp) {
  const { actor, manager } = await resolveFacebookMessengerActorAndManager(tx);
  const pipelineStatus =
    (await tx.pipelineStatus.findUnique({ where: { status_code: "NEW_LEAD" } })) ??
    (await tx.pipelineStatus.findUnique({ where: { status_code: "LEAD" } }));
  if (!pipelineStatus) throw new Error("Pipeline status for new leads is not configured.");

  const name = whatsappLeadName(input.profileName, phone);
  const lead = await tx.lead.create({
    data: {
      name,
      phone,
      source: WHATSAPP_LEAD_SOURCE,
      notes: "Написал в WhatsApp.",
      assigned_manager_id: manager.user_id,
      pipeline_status_id: pipelineStatus.pipeline_status_id,
    },
    select: { lead_id: true, name: true, phone: true, assigned_manager_id: true },
  });
  if (input.referral) await persistMessagingReferral(tx, lead.lead_id, input.referral);
  await stampLeadSource(tx, lead.lead_id, { channel: "whatsapp", message: "Написал в WhatsApp" });
  await onLeadCreated(tx, {
    actorUserId: actor.user_id,
    leadId: lead.lead_id,
    managerUserId: manager.user_id,
    leadNameOrTitle: name,
  });
  return lead;
}

// Keep the receipt, lead and first touch atomic. Cloud messages never enter the Twilio reply path.
export async function receiveWhatsApp(input: InboundWhatsApp) {
  const raw = input.from.replace(/^whatsapp:/i, "");
  const phone = raw.startsWith("+") ? raw : normalizeContactPhone(raw);
  if (!/^\+[1-9]\d{7,14}$/.test(phone) || !input.messageSid) return null;
  const body = input.body.trim() || (input.numMedia ? "[фото/файл]" : "");
  return prisma.$transaction(async (tx: FacebookMessengerDbClient) => {
    await acquireFacebookMessengerLock(tx, "rolanpro-whatsapp-message", input.messageSid);
    const duplicate = await tx.activityLog.findFirst({
      where: { action_key: INBOUND_ACTION, metadata: { path: ["message_sid"], equals: input.messageSid } },
      select: { activity_id: true },
    });
    if (duplicate) return null;
    await acquireFacebookMessengerLock(tx, "rolanpro-facebook-contact", "phone:" + phone);
    const digits = phone.slice(1);
    const variants = /^1\d{10}$/.test(digits) ? [digits, digits.slice(1)] : [digits];
    const [existing] = await tx.$queryRaw<Array<{ lead_id: string; name: string; assigned_manager_id: string | null }>>`
      SELECT lead_id, name, assigned_manager_id FROM leads
      WHERE regexp_replace(phone, '[^0-9]', '', 'g') = ANY(${variants}::text[])
      ORDER BY created_at DESC LIMIT 1`;
    const lead = existing ?? await createWhatsAppLead(tx, phone, input);
    await tx.activityLog.create({
      data: {
        entity_type: "lead", entity_id: lead.lead_id, action_key: INBOUND_ACTION,
        message: `WhatsApp: ${body.slice(0, 500)}`,
        metadata: { message_sid: input.messageSid, created_lead: !existing, provider: input.provider,
          ...(input.referral && { referral: input.referral }) },
      },
    });
    return { lead, phone, body };
  });
}

async function loadHistory(phone: string): Promise<WhatsAppHistoryItem[]> {
  const rows = await prisma.twilioMessage.findMany({
    where: { OR: [{ from_number: phone }, { to_number: phone }] },
    orderBy: { sent_at: "desc" },
    take: 40,
    select: { direction: true, body: true, sent_at: true, raw_payload: true, actor_user_id: true },
  });
  type Row = { direction: string; body: string; sent_at: Date; raw_payload: unknown; actor_user_id: string | null };
  return (rows as Row[])
    .map((row) => {
      const payload = (row.raw_payload ?? {}) as Record<string, unknown>;
      return {
        channel: payload.channel,
        item: {
          direction: row.direction === "in" ? "in" : "out",
          body: row.body,
          sentAt: row.sent_at,
          kind: typeof payload.kind === "string" ? payload.kind : null,
          actorUserId: row.actor_user_id,
        } as WhatsAppHistoryItem,
      };
    })
    .filter((row) => row.channel === "whatsapp")
    .map((row) => row.item);
}

async function generateReply(history: WhatsAppHistoryItem[]) {
  const apiKey = process.env.ANTHROPIC_API_KEY?.trim() ?? "";
  if (!apiKey.startsWith("sk-ant-")) return null;
  const messages = toAnthropicMessages(history);
  if (!messages.length) return null;
  const raw = await requestAnthropicMessage(apiKey, {
    model: resolveAnthropicModel(process.env.ANTHROPIC_DEFAULT_MODEL),
    max_tokens: 600,
    system: buildWhatsAppSystemPrompt(),
    messages,
  });
  return parseWhatsAppBotOutput(raw);
}

/** Twilio only, after the inbound transaction commits. */
export async function handleInboundWhatsApp(
  input: NonNullable<Awaited<ReturnType<typeof receiveWhatsApp>>>, messageSid: string,
) {
  try {
    const { lead, phone, body } = input;
    let managerUserId = lead.assigned_manager_id;
    if (!managerUserId) {
      try {
        managerUserId = (await resolveFacebookMessengerActorAndManager(prisma)).manager.user_id;
      } catch {
        managerUserId = null;
      }
    }
    await notify(
      managerUserId,
      lead.lead_id,
      "lead.whatsapp_message",
      `💬 WhatsApp: ${lead.name}`,
      `«${body.slice(0, 400)}» — ${phone}`,
    );

    if (process.env.WHATSAPP_BOT_ENABLED === "false") return { status: "bot_disabled" as const };
    if (!getTwilioConfig().whatsappReady) return { status: "whatsapp_not_configured" as const };

    const history = await loadHistory(phone);
    if (humanTookOver(history, new Date())) return { status: "human_handling" as const };

    // Several quick messages in a row: answer once, after the latest one.
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const latest = await prisma.twilioMessage.findFirst({
      where: { from_number: phone, direction: "in" },
      orderBy: { sent_at: "desc" },
      select: { message_sid: true },
    });
    if (latest && latest.message_sid !== messageSid) return { status: "superseded" as const };

    const output = await generateReply(await loadHistory(phone));
    if (!output) return { status: "no_reply" as const };

    const sent = await sendWhatsApp({
      to: phone,
      body: output.reply,
      actorUserId: null,
      rawPayload: { kind: WHATSAPP_BOT_KIND, lead_id: lead.lead_id },
    });
    await prisma.activityLog.create({
      data: {
        entity_type: "lead",
        entity_id: lead.lead_id,
        action_key: REPLY_ACTION,
        message: `Бот ответил в WhatsApp: ${output.reply.slice(0, 500)}`,
        metadata: {
          twilio_sid: sent.sid,
          handoff: output.handoff,
          service_type: output.serviceType,
          city: output.city,
          preferred_time: output.preferredTime,
        },
      },
    });

    if (output.handoff) {
      const facts = [
        output.name && `имя: ${output.name}`,
        output.serviceType && `услуга: ${output.serviceType}`,
        output.city && `адрес/город: ${output.city}`,
        output.preferredTime && `удобное время: ${output.preferredTime}`,
      ].filter(Boolean);
      await notify(
        managerUserId,
        lead.lead_id,
        "lead.whatsapp_handoff",
        `Подключитесь к WhatsApp: ${output.name || lead.name}`,
        `${output.handoffReason || "Клиент готов к замеру"}. ${facts.join(", ")} — ${phone}`,
      );
    }
    return { status: "replied" as const, sid: sent.sid };
  } catch (error) {
    console.error("whatsapp_inbound_failed", error instanceof Error ? error.message : error);
    return { status: "failed" as const };
  }
}
