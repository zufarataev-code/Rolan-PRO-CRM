// «Анкета для клиента»: the server side. The manager's tap sends the link (now, or at 8:00 when it is outside
// client hours); the client's form fills the lead and, when the project already exists, its client card.
import type { Prisma } from "@prisma/client";

import { holdForClientHours } from "@/features/client-hours/queue";
import { crmTestingModeOn } from "@/features/legacy-crm/testing-mode";
import { buildLeadAccessWhere, getRecordManagerScope } from "@/features/sales/access";
import { getTwilioConfig, sendSms, websiteServiceSmsBlocked } from "@/features/twilio/service";
import { prisma } from "@/lib/db";
import { getEnv } from "@/lib/env";

import {
  LEAD_CARD_FILLED_ACTION, LEAD_CARD_LINK_ACTION, applyLeadCardToWorkspace, leadCardLinkSms, mergeLeadCard,
  readLeadCardInput, signLeadCardToken, verifyLeadCardToken,
} from "./lead-card-link-core";

type Session = { user: { user_id: string }; roles: string[] };

export type LeadCardLinkResult =
  | { status: "sent"; to: string; message: string }
  | { status: "scheduled"; to: string; sendAt: string; message: string };

export class LeadCardLinkError extends Error {
  constructor(public code: string, message: string, public httpStatus = 400) {
    super(message);
  }
}

export function leadCardUrl(leadId: string, now = new Date()) {
  const base = getEnv().appUrl.replace(/\/$/, "");
  return `${base}/lead-card/${signLeadCardToken(leadId, getEnv().authSecret, now)}`;
}

/** «Отправить анкету» in the lead card. Only on the manager's tap; client hours and STOP are respected. */
export async function sendLeadCardLink(session: Session, leadId: string, now = new Date()): Promise<LeadCardLinkResult | null> {
  const scope = (await crmTestingModeOn()) ? undefined : getRecordManagerScope(session);
  const lead = await prisma.lead.findFirst({
    where: buildLeadAccessWhere(leadId, scope),
    select: { lead_id: true, phone: true, first_name: true, name: true },
  });
  if (!lead) return null;
  const phone = (lead.phone ?? "").trim();
  if (!phone) throw new LeadCardLinkError("no_phone", "У лида нет телефона — анкету отправить некуда.");
  if (!getTwilioConfig().ready) throw new LeadCardLinkError("sms_off", "SMS не подключены в CRM — анкету не отправить.");
  if (await websiteServiceSmsBlocked(phone)) throw new LeadCardLinkError("opted_out", "Клиент отписался от SMS (STOP) — анкету по SMS не отправить.");

  const body = leadCardLinkSms({ firstName: lead.first_name || (/^[+\d\s()-]+$/.test(lead.name) ? "" : lead.name), url: leadCardUrl(lead.lead_id, now) });
  const draft = { channel: "sms" as const, to: phone, body, kind: "lead_card_link", actorUserId: session.user.user_id, meta: { lead_id: lead.lead_id } };
  const held = await holdForClientHours(draft, { now });
  if (held) {
    await prisma.activityLog.create({
      data: {
        actor_user_id: session.user.user_id, entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CARD_LINK_ACTION,
        message: `Анкета для клиента: SMS уйдёт ${held.send_at_label} (часы для клиентов).`,
        metadata: { status: "scheduled", send_at: held.send_at, queue_id: held.queue_id },
      },
    });
    return { status: "scheduled", to: phone, sendAt: held.send_at, message: `Сейчас не время писать клиенту — анкета уйдёт ${held.send_at_label}.` };
  }
  const sms = await sendSms({ to: phone, body, actorUserId: session.user.user_id, rawPayload: { kind: "lead_card_link", lead_id: lead.lead_id } });
  await prisma.activityLog.create({
    data: {
      actor_user_id: session.user.user_id, entity_type: "lead", entity_id: lead.lead_id, action_key: LEAD_CARD_LINK_ACTION,
      message: `SMS клиенту: ${body}`, metadata: { status: "sent", twilio_sid: sms.sid, to: sms.to },
    },
  });
  return { status: "sent", to: sms.to, message: "Анкета отправлена клиенту по SMS." };
}

function leadIdFromToken(token: string, now = new Date()) {
  return verifyLeadCardToken(token, getEnv().authSecret, now);
}

/** What the form shows before the client types: the first name we already have, so the page greets them. */
export async function readLeadCardForm(token: string) {
  const leadId = leadIdFromToken(token);
  if (!leadId) return null;
  const lead = await prisma.lead.findUnique({ where: { lead_id: leadId }, select: { first_name: true, last_name: true } });
  if (!lead) return null;
  // Only the name: the email and address the manager may have typed stay inside the CRM.
  return { firstName: lead.first_name ?? "", lastName: lead.last_name ?? "" };
}

/** The client's answers: into the lead, and into the project's client card if the project exists. */
export async function saveLeadCardForm(token: string, body: Record<string, unknown> | null, now = new Date()) {
  const leadId = leadIdFromToken(token, now);
  if (!leadId) throw new LeadCardLinkError("not_found", "This link is not valid or has expired. Please ask us for a new one.", 404);
  const { input, error } = readLeadCardInput(body);
  if (!input) throw new LeadCardLinkError("invalid_payload", error ?? "Please check the form.");
  // The lead may be edited by a manager while the client types. Write only over the values just read
  // (compare-and-set), and read again if they changed in between, so the manager's edit is never overwritten.
  let data: ReturnType<typeof mergeLeadCard>["data"] = {};
  let differs: string[] = [];
  let leadSaved = false;
  for (let attempt = 0; attempt < 4 && !leadSaved; attempt += 1) {
    const lead = await prisma.lead.findUnique({
      where: { lead_id: leadId },
      select: { lead_id: true, name: true, phone: true, customer_type: true, first_name: true, last_name: true, email: true, site_address: true, notes: true },
    });
    if (!lead) throw new LeadCardLinkError("not_found", "This link is not valid or has expired. Please ask us for a new one.", 404);
    ({ data, differs } = mergeLeadCard(lead, input, now));
    if (!Object.keys(data).length) {
      leadSaved = true;
      break;
    }
    const updated = await prisma.lead.updateMany({
      where: {
        lead_id: leadId,
        name: lead.name,
        first_name: lead.first_name,
        last_name: lead.last_name,
        email: lead.email,
        site_address: lead.site_address,
        notes: lead.notes,
      },
      data,
    });
    leadSaved = updated.count === 1;
  }
  if (!leadSaved) throw new LeadCardLinkError("busy", "We could not save your answers just now. Please try again in a minute.", 409);

  let project = false;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: "primary" }, select: { payload: true, revision: true } });
    const payload = row?.payload && typeof row.payload === "object" && !Array.isArray(row.payload) ? (row.payload as Record<string, unknown>) : null;
    const next = payload ? applyLeadCardToWorkspace(payload, leadId, input, now) : null;
    if (!row || !next) break;
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: "primary", revision: row.revision },
      data: { payload: next as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count === 1) {
      project = true;
      break;
    }
  }

  await prisma.activityLog.create({
    data: {
      entity_type: "lead", entity_id: leadId, action_key: LEAD_CARD_FILLED_ACTION,
      message: `Клиент заполнил анкету: ${[input.firstName, input.lastName].filter(Boolean).join(" ")}, ${input.email}, ${input.siteAddress}.`,
      metadata: { filled: Object.keys(data).filter((key) => key !== "notes"), differs: differs.length, project },
    },
  });
  return { saved: true };
}
