import { createHmac } from "node:crypto";
import type { Prisma } from "@prisma/client";
import { CALLRAIL_ACTION, type CallrailCallback } from "./callrail-core";
import { afterMiss, CALLBACK_ACTION, missedInquiry } from "./callrail-recovery";

const PENDING = "integration.callrail.awaiting_inbound";
const GRACE_MS = 30 * 60_000;
type Callback = Omit<CallrailCallback, "phone">;

// A Post-Call can arrive after the rep has already returned the call. Never store
// the outbound number or use the business/tracking number for customer matching.
export function callbackMatchKey(company: string, phone: string, key: string) {
  return createHmac("sha256", key).update("callrail-callback:v1:" + company + ":" + phone).digest("hex");
}

function callbackRow(call: Callback, leadId: string, original: string) {
  const outcome = call.voicemail === true ? "голосовая почта" : call.answered === false ? "нет ответа" :
    call.answered === true ? "ответ, проверьте контакт" : "ответ неизвестен";
  return {
    entity_type: "lead", entity_id: leadId, action_key: CALLBACK_ACTION,
    message: `CallRail: перезвон · ${outcome} · ${call.duration}s · ${call.started_at}`,
    metadata: { ...call, original_call_key: original },
  };
}

export async function recordCallback(tx: Prisma.TransactionClient, input: CallrailCallback,
  matches: { lead_id: string; external_source: string | null; external_submission_id: string | null;
    contact_tag: string | null; pipeline_status: { status_code: string } }[], key: string) {
  const { phone, ...call } = input;
  function ignore(reason: string) {
    console.info("callrail_callback_ignored", reason);
    return { ignored: true };
  }
  if (!phone) return ignore("no_phone");
  if (call.spam) return ignore("spam");
  if (matches.length > 1) return ignore("shared");
  const previous = await tx.activityLog.findFirst({
    where: { action_key: { in: [CALLBACK_ACTION, PENDING, CALLRAIL_ACTION] }, metadata: { path: ["call_key"], equals: call.call_key } },
    select: { entity_id: true },
  });
  if (previous) return { duplicate: true, created: false };
  const lead = matches[0];
  if (!lead) {
    const endedAt = Date.parse(call.started_at) + call.duration * 1000;
    if (endedAt < Date.now() - GRACE_MS) return ignore("stale");
    await tx.activityLog.create({ data: {
      action_key: PENDING, entity_type: "callrail_pending", message: "Awaiting inbound receipt",
      metadata: { ...call, match: callbackMatchKey(call.company_id, phone, key) },
    } });
    return { pending: true, created: false };
  }
  // Require the actual signed acquisition, not just an editable source label.
  if (lead.external_source !== "callrail" || !lead.external_submission_id || lead.contact_tag === "WRONG_PHONE" ||
      ["SPAM", "DISQUALIFIED", "CLOSED_LOST"].includes(lead.pipeline_status.status_code)) return ignore("ineligible_lead");
  const original = await tx.activityLog.findFirst({
    where: { entity_id: lead.lead_id, entity_type: "lead", action_key: CALLRAIL_ACTION,
      metadata: { path: ["call_key"], equals: lead.external_submission_id } }, select: { metadata: true },
  });
  const miss = missedInquiry(original?.metadata ?? null);
  if (!miss || !miss.callKey.startsWith(call.company_id + ":")) return ignore("no_missed_inquiry");
  if (!afterMiss(miss, Date.parse(call.started_at))) return ignore("outside_window");
  await tx.activityLog.create({ data: callbackRow(call, lead.lead_id, miss.callKey) });
  return { lead_id: lead.lead_id, duplicate: false, created: false };
}

// Called under the same normalized phone lock as the outbound writer, only for
// a new, unambiguous lead. Relinking consumes the pending receipt atomically.
export async function attachEarlyCallbacks(tx: Prisma.TransactionClient, leadId: string,
  inbound: Prisma.InputJsonObject, match: string) {
  const miss = missedInquiry(inbound as Prisma.JsonObject);
  if (!miss) return;
  const pending = await tx.activityLog.findMany({
    where: { action_key: PENDING, entity_type: "callrail_pending", created_at: { gte: new Date(Date.now() - GRACE_MS) },
      metadata: { path: ["match"], equals: match } }, select: { activity_id: true, metadata: true },
  });
  for (const row of pending) {
    const { match: _match, ...call } = row.metadata as Callback & { match: string };
    if (call.call_key === miss.callKey || !afterMiss(miss, Date.parse(call.started_at))) continue;
    // Expiry may consume the row between read and attach. The inbound lead
    // must still commit if there is no longer a temporary receipt to promote.
    await tx.activityLog.updateMany({
      where: { activity_id: row.activity_id, entity_id: null, action_key: PENDING, entity_type: "callrail_pending" },
      data: callbackRow(call, leadId, miss.callKey),
    });
  }
}

export async function expirePendingCallbacks(tx: Prisma.TransactionClient) {
  // Clear only this importer's temporary, unlinked receipts. Never touch a lead.
  await tx.activityLog.deleteMany({ where: { action_key: PENDING, entity_type: "callrail_pending",
    entity_id: null, created_at: { lt: new Date(Date.now() - GRACE_MS) } } });
}
