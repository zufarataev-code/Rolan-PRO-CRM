// The popup «Пора перезвонить» reads and closes the call-back tasks of the person signed in (Owner, 2026-12-26).
import { Prisma } from "@prisma/client";

import { prisma } from "@/lib/db";

import { dueCallbacks } from "./callback-due";
import { LEAD_CALLBACK_DONE_ACTION, CALLBACK_FOLLOW_UP_TYPE } from "./lead-callback-core";

type Row = Record<string, unknown>;
const WORKSPACE_ID = "primary";

async function payloadOf() {
  const workspace = await prisma.legacyWorkspace.findUnique({ where: { workspace_id: WORKSPACE_ID }, select: { payload: true, revision: true } });
  const raw = workspace?.payload;
  if (!workspace || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return { payload: raw as Row, revision: workspace.revision };
}

/** Due call-backs of this person (their legacy ids link them to the working CRM's tasks). */
export async function readDueCallbacks(legacyIds: readonly string[], now = new Date()) {
  const found = await payloadOf();
  return found ? dueCallbacks(found.payload.tasks, legacyIds, now) : [];
}

/**
 * «Позвонил» from the popup: the task closes, a lead's promise is kept, a project's or client's pause ends, so
 * automatic messages go on from now (nothing piled up is sent later).
 */
export async function markCallbackDone(input: { taskId: string; legacyIds: readonly string[]; actorUserId: string; now?: Date }) {
  const now = input.now ?? new Date();
  for (let attempt = 0; attempt < 4; attempt++) {
    const found = await payloadOf();
    if (!found) return { status: "not_found" as const };
    const payload = structuredClone(found.payload) as Row;
    const tasks = Array.isArray(payload.tasks) ? (payload.tasks as Row[]) : [];
    const task = tasks.find((item) => item && item.id === input.taskId);
    if (!task) return { status: "not_found" as const };
    const mine = input.legacyIds.includes(String(task.responsibleId ?? "")) || (Array.isArray(task.teamIds) && task.teamIds.some((id) => input.legacyIds.includes(String(id))));
    if (!mine) return { status: "forbidden" as const };
    if (task.status === "done") return { status: "done" as const, leadId: String(task.leadId ?? "") };
    task.status = "done";
    task.doneAt = now.toISOString();
    task.notes = [String(task.notes ?? ""), "Перезвонили."].filter(Boolean).join("\n");
    for (const [list, id] of [["orders", task.orderId], ["clients", task.clientId]] as const) {
      if (!id) continue;
      const record = (Array.isArray(payload[list]) ? (payload[list] as Row[]) : []).find((item) => item && item.id === id);
      const pause = record?.callbackPause as Row | undefined;
      if (record && pause && pause.taskId === task.id) record.callbackPause = { ...pause, until: now.toISOString(), doneAt: now.toISOString() };
    }
    const updated = await prisma.legacyWorkspace.updateMany({
      where: { workspace_id: WORKSPACE_ID, revision: found.revision },
      data: { payload: payload as Prisma.InputJsonValue, revision: { increment: 1 } },
    });
    if (updated.count !== 1) continue;
    const leadId = String(task.leadId ?? "");
    const followUpId = String(task.followUpId ?? "");
    if (followUpId) {
      const kept = await prisma.followUp.updateMany({
        where: { follow_up_id: followUpId, type_key: CALLBACK_FOLLOW_UP_TYPE, status: "scheduled" },
        data: { status: "completed", outcome: "done", completed_at: now },
      });
      if (kept.count && leadId) {
        await prisma.activityLog.create({
          data: { entity_type: "lead", entity_id: leadId, action_key: LEAD_CALLBACK_DONE_ACTION, actor_user_id: input.actorUserId, message: "Перезвонили клиенту", metadata: { outcome: "done", task_id: String(task.id) } },
        });
      }
    }
    return { status: "done" as const, leadId };
  }
  return { status: "busy" as const };
}
