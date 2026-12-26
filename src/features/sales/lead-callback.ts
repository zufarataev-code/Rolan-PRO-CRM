// «Перезвонить» on a lead (Owner, 2026-12-26). The promise is a FollowUp «callback» (the table the deal stages
// already use), the manager's task «Перезвонить» in «Задачи», and a line in the lead's history. While its time is
// ahead, no automatic message goes to the client: the 15-touch chain and the SMS after a missed call wait.
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import { addLeadFollowUpTask, readLeadAutoReplySettings } from "./lead-first-touch";
import {
  CALLBACK_FOLLOW_UP_TYPE,
  LEAD_CALLBACK_CLEARED_ACTION,
  LEAD_CALLBACK_DONE_ACTION,
  LEAD_CALLBACK_SCHEDULED_ACTION,
  LEAD_RECALL_TASK_SOURCE,
  callbackWhenRu,
} from "./lead-callback-core";
import { activeLeadCallback, closeLeadTasks } from "./lead-touch-chain";

type Row = Record<string, unknown>;
const WORKSPACE_ID = "primary";

const CONTACT_RU: Record<string, string> = { REACHED: "дозвонились", NOT_REACHED: "не дозвонились", WRONG_PHONE: "неверный номер" };

export type LeadCallbackView = {
  follow_up_id: string;
  at: string;
  note: string;
  status_then: string;
  set_at: string;
  set_by: string;
  overdue: boolean;
};

/** The legacy task of a call-back, if the manager already ticked it in «Задачи»: then the call-back is made. */
async function taskDone(followUpId: string) {
  const rows = await prisma.$queryRaw<Array<{ status: string | null }>>`
    SELECT t->>'status' AS status
    FROM legacy_workspaces w,
      jsonb_array_elements(CASE WHEN jsonb_typeof(w.payload->'tasks') = 'array' THEN w.payload->'tasks' ELSE '[]'::jsonb END) t
    WHERE w.workspace_id = ${WORKSPACE_ID} AND t->>'followUpId' = ${followUpId}
    LIMIT 1`;
  return rows[0]?.status === "done";
}

/** What the lead card shows: when to call back, what the client said, his status then. */
export async function readLeadCallback(leadId: string, now = new Date()): Promise<LeadCallbackView | null> {
  const callback = await activeLeadCallback(leadId);
  if (!callback) return null;
  // Ticked in «Задачи»: the call was made there, so the promise is kept and the pause ends.
  if (await taskDone(callback.follow_up_id).catch(() => false)) {
    await finishLeadCallback({ leadId, actorUserId: null, outcome: "done", now, closeTask: false });
    return null;
  }
  const log = await prisma.activityLog.findFirst({
    where: { entity_type: "lead", entity_id: leadId, action_key: LEAD_CALLBACK_SCHEDULED_ACTION },
    orderBy: { created_at: "desc" },
    select: { metadata: true },
  });
  const meta = (log?.metadata && typeof log.metadata === "object" && !Array.isArray(log.metadata) ? log.metadata : {}) as Row;
  const by = await prisma.user.findUnique({ where: { user_id: callback.created_by }, select: { full_name: true } }).catch(() => null);
  return {
    follow_up_id: callback.follow_up_id,
    at: callback.due_at.toISOString(),
    note: callback.notes ?? "",
    status_then: typeof meta.status_then === "string" ? meta.status_then : "",
    set_at: callback.created_at.toISOString(),
    set_by: by?.full_name ?? "",
    overdue: callback.due_at.getTime() <= now.getTime(),
  };
}

function legacyIdOf(user: { legacy_user_ids?: string[] | null } | null | undefined) {
  return user?.legacy_user_ids?.find((id) => typeof id === "string" && id.trim()) ?? "";
}

/**
 * The manager marks «Перезвонить»: a new promise replaces the old one, the task moves to the new time, and the
 * history keeps what the client said and the status at that moment.
 */
export async function scheduleLeadCallback(input: { leadId: string; at: Date; note: string; actor: { user_id: string; legacy_user_ids?: string[] | null }; now?: Date }) {
  const now = input.now ?? new Date();
  const lead = await prisma.lead.findUnique({
    where: { lead_id: input.leadId },
    select: { lead_id: true, name: true, phone: true, contact_tag: true, assigned_manager_id: true, pipeline_status: { select: { name_ru: true, status_code: true } } },
  });
  if (!lead) return { status: "not_found" as const };
  const statusThen = [lead.pipeline_status.name_ru, lead.contact_tag ? CONTACT_RU[lead.contact_tag] ?? "" : ""].filter(Boolean).join(" · ");

  const followUp = await prisma.$transaction(async (tx) => {
    await tx.followUp.updateMany({
      where: { lead_id: lead.lead_id, type_key: CALLBACK_FOLLOW_UP_TYPE, status: "scheduled" },
      data: { status: "cancelled", outcome: "replaced", completed_at: now },
    });
    const created = await tx.followUp.create({
      data: {
        lead_id: lead.lead_id,
        type_key: CALLBACK_FOLLOW_UP_TYPE,
        status: "scheduled",
        due_at: input.at,
        notes: input.note || null,
        assigned_to: input.actor.user_id,
        created_by: input.actor.user_id,
      },
      select: { follow_up_id: true },
    });
    await tx.activityLog.create({
      data: {
        entity_type: "lead",
        entity_id: lead.lead_id,
        action_key: LEAD_CALLBACK_SCHEDULED_ACTION,
        actor_user_id: input.actor.user_id,
        message: `Перезвонить ${callbackWhenRu(input.at)}${input.note ? `: ${input.note}` : ""}`,
        metadata: { follow_up_id: created.follow_up_id, until: input.at.toISOString(), note: input.note, status_then: statusThen, stage: lead.pipeline_status.status_code, contact_tag: lead.contact_tag } as Prisma.InputJsonValue,
      },
    });
    return created;
  });

  const { settings } = await readLeadAutoReplySettings().catch(() => ({ settings: { taskResponsibleId: "" } as { taskResponsibleId: string } }));
  const task = await addLeadFollowUpTask({
    leadId: lead.lead_id,
    source: LEAD_RECALL_TASK_SOURCE,
    title: `📞 Перезвонить: ${lead.name}`,
    notes: [
      `Клиент просил перезвонить ${callbackWhenRu(input.at)}.`,
      input.note ? `Что сказал: ${input.note}` : "",
      statusThen ? `Статус тогда: ${statusThen}.` : "",
      "До этого времени автосообщения клиенту не уходят.",
    ],
    dueAt: input.at,
    // The one who promised calls back; without a link to the working CRM, the person of «Ответ новому лиду».
    responsibleId: legacyIdOf(input.actor) || settings.taskResponsibleId,
    actorUserId: input.actor.user_id,
    now,
    reassign: true,
    phone: lead.phone,
    extra: { followUpId: followUp.follow_up_id, callbackNote: input.note || "", callbackStatusThen: statusThen, remindedAt: null },
  }).catch((error) => {
    console.error("lead_callback_task_failed", error instanceof Error ? error.message : error);
    return { status: "failed" as const };
  });
  return { status: "scheduled" as const, follow_up_id: followUp.follow_up_id, task: task.status };
}

/** «Позвонил» or «Снять»: the promise is kept or dropped, the pause ends, the task closes. */
export async function finishLeadCallback(input: { leadId: string; actorUserId: string | null; outcome: "done" | "cleared"; now?: Date; closeTask?: boolean }) {
  const now = input.now ?? new Date();
  const changed = await prisma.followUp.updateMany({
    where: { lead_id: input.leadId, type_key: CALLBACK_FOLLOW_UP_TYPE, status: "scheduled" },
    data: { status: input.outcome === "done" ? "completed" : "cancelled", outcome: input.outcome, completed_at: now },
  });
  if (!changed.count) return { status: "none" as const };
  await prisma.activityLog.create({
    data: {
      entity_type: "lead",
      entity_id: input.leadId,
      action_key: input.outcome === "done" ? LEAD_CALLBACK_DONE_ACTION : LEAD_CALLBACK_CLEARED_ACTION,
      actor_user_id: input.actorUserId,
      message: input.outcome === "done" ? "Перезвонили клиенту" : "Перезвон снят",
      metadata: { outcome: input.outcome },
    },
  });
  if (input.closeTask !== false) {
    await closeLeadTasks(input.leadId, [LEAD_RECALL_TASK_SOURCE], input.outcome === "done" ? "Перезвонили." : "Перезвон снят.", now).catch(() => 0);
  }
  return { status: input.outcome };
}

/** Until when automatic messages to this lead wait, or null. A call-back whose time has passed no longer holds them. */
export async function leadAutoPausedUntil(leadId: string, now = new Date()) {
  const callback = await activeLeadCallback(leadId);
  return callback && callback.due_at.getTime() > now.getTime() ? callback.due_at : null;
}
