// «Написать SMS» in the lead card: the server side. The number comes from the server settings (now 833, later 424),
// so moving the number needs no change here.
import type { Prisma } from "@prisma/client";

import { phoneKey } from "@/features/client-hours/core";
import { holdForClientHours, listScheduledChatMessages } from "@/features/client-hours/queue";
import { getTwilioConfig, listSmsMessages, sendSms, sentWithClientRef, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { prisma } from "@/lib/db";

import { LEAD_MANAGER_SMS_ACTION, SMS_STOPPED, senderLabel, smsConsentRecorded, smsRefusalRu, stoppedInTexts } from "./lead-sms-core";

export const leadSmsSelect = {
  lead_id: true, phone: true, notes: true, website_service_sms_consent: { select: { phone: true } },
} satisfies Prisma.LeadSelect;
type LeadForSms = Prisma.LeadGetPayload<{ select: typeof leadSmsSelect }>;

export class LeadSmsError extends Error {
  constructor(public code: string, message: string, public httpStatus = 400) {
    super(message);
  }
}

/** STOP to any of our numbers, now or before: every SMS the client ever sent, not only the latest dialogue. */
async function smsStopped(phone: string) {
  const digits = phoneKey(phone);
  if (!digits) return false;
  const [blocked, incoming] = await Promise.all([
    websiteServiceSmsBlocked(phone),
    prisma.twilioMessage.findMany({ where: { direction: "in", from_number: { endsWith: digits } }, select: { body: true, sent_at: true, raw_payload: true } }),
  ]);
  return blocked || stoppedInTexts(incoming.map((row) => {
    const raw = (row.raw_payload ?? {}) as { channel?: unknown; optOutType?: unknown };
    return {
      channel: raw.channel === "whatsapp" ? "whatsapp" : "sms", direction: "in", at: row.sent_at.toISOString(),
      body: raw.optOutType === "STOP" || raw.optOutType === "START" ? raw.optOutType : row.body,
    };
  }));
}

/** The texts with this client, with those that still wait for client hours, and what to know before writing. */
export async function readLeadTexts(lead: LeadForSms) {
  const phone = (lead.phone ?? "").trim();
  if (!phone) return { texts: [], info: null };
  const [texts, queued, stopped] = await Promise.all([listSmsMessages(phone), listScheduledChatMessages(), smsStopped(phone)]);
  const key = phoneKey(phone);
  return {
    texts: [...texts, ...(key ? queued.filter((row) => phoneKey(row.meta.to) === key) : [])],
    info: {
      sender: senderLabel(getTwilioConfig().fromNumber),
      consent: smsConsentRecorded({ phone, consentPhone: lead.website_service_sms_consent?.phone ?? null, notes: lead.notes, texts }),
      stopped,
    },
  };
}

/**
 * A manager writes to a lead by hand. STOP closes SMS always; outside client hours the text waits in the queue.
 * The answer names the message, so the card shows what the phone company says about it, never «доставлено» in advance.
 */
export async function sendLeadSms(actorUserId: string, lead: LeadForSms, input: { text?: unknown; clientRef?: unknown }) {
  const phone = (lead.phone ?? "").trim();
  if (!phone) throw new LeadSmsError("no_phone", "У лида нет телефона, SMS отправить некуда.");
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new LeadSmsError("invalid_payload", "Напишите текст SMS.");
  if (text.length > 1600) throw new LeadSmsError("invalid_payload", "SMS длиннее 1600 знаков. Сократите текст.");
  const clientRef = typeof input.clientRef === "string" ? input.clientRef.slice(0, 200) : "";

  // The same tap repeated after a lost connection is one SMS.
  const already = clientRef ? await sentWithClientRef(phone, clientRef) : null;
  if (already) return { id: `msg_${already.sid}`, scheduled: false };
  if (await smsStopped(phone)) throw new LeadSmsError("opted_out", SMS_STOPPED, 409);
  if (!getTwilioConfig().ready) throw new LeadSmsError("sms_off", "SMS не подключены в CRM. Позвоните клиенту или напишите письмо.", 503);

  // The SMS has gone by then: a lost line of history must not make the manager send it again.
  const log = (action: string, message: string, metadata: Prisma.InputJsonObject) => prisma.activityLog.create({
    data: { actor_user_id: actorUserId, entity_type: "lead", entity_id: lead.lead_id, action_key: action, message, metadata: { text, ...metadata } },
  }).catch(() => undefined);

  const held = await holdForClientHours({ channel: "sms", to: phone, body: text, kind: "manual_sms", actorUserId, meta: { lead_id: lead.lead_id, ...(clientRef ? { client_ref: clientRef } : {}) } });
  if (held) {
    if (!held.duplicate) await log(LEAD_MANAGER_SMS_ACTION, `SMS менеджера уйдёт ${held.send_at_label}: ${text}`, { status: "scheduled", send_at: held.send_at, queue_id: held.queue_id });
    return { id: `queue_${held.queue_id}`, scheduled: true };
  }
  let sms: Awaited<ReturnType<typeof sendSms>>;
  try {
    sms = await sendSms({ to: phone, body: text, actorUserId, rawPayload: { kind: "manager_sms", lead_id: lead.lead_id, ...(clientRef ? { client_ref: clientRef } : {}) } });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "нет ответа";
    await log(`${LEAD_MANAGER_SMS_ACTION}_failed`, `SMS менеджера не ушло: ${text}`, { error: reason });
    throw new LeadSmsError("send_failed", smsRefusalRu(reason), 502);
  }
  await log(LEAD_MANAGER_SMS_ACTION, `SMS менеджера: ${text}`, { status: "sent", twilio_sid: sms.sid, to: sms.to });
  return { id: `msg_${sms.sid}`, scheduled: false };
}
