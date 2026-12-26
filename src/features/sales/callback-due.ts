// Which «Перезвонить» tasks are due now, for the CRM's popup and the phone push (Owner, 2026-12-26: «напоминалку,
// что этому клиенту позвонить тогда-то и что у него был такой статус»). Pure: the task list comes from the working
// CRM (legacyWorkspace.payload.tasks), the clock and the person are passed in.
import { instantOf } from "@/lib/operations-agent/crm-tasks";

import { CALLBACK_TASK_SOURCES } from "./lead-callback-core";

type Row = Record<string, unknown>;

export type DueCallback = {
  taskId: string;
  title: string;
  name: string;
  phone: string;
  dueAt: string;
  clientSaid: string;
  statusThen: string;
  leadId: string;
  orderId: string;
  clientId: string;
  overdue: boolean;
};

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** The task's due moment: the CRM keeps Los Angeles wall-clock time without a zone. */
export function taskDueMs(task: Row) {
  const raw = text(task.dueAt);
  if (!raw) return Number.NaN;
  return /[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? Date.parse(raw) : instantOf(raw);
}

function belongsTo(task: Row, legacyIds: readonly string[]) {
  if (!legacyIds.length) return false;
  const team = Array.isArray(task.teamIds) ? task.teamIds.map(String) : [];
  return legacyIds.includes(text(task.responsibleId)) || team.some((id) => legacyIds.includes(id));
}

/** Open call-back tasks of this person whose time has come, the oldest first. Overdue ones stay until done. */
export function dueCallbacks(tasks: unknown, legacyIds: readonly string[], now = new Date()): DueCallback[] {
  if (!Array.isArray(tasks)) return [];
  const out: DueCallback[] = [];
  for (const item of tasks) {
    if (!item || typeof item !== "object") continue;
    const task = item as Row;
    if (text(task.status) === "done" || !(CALLBACK_TASK_SOURCES as readonly string[]).includes(text(task.source))) continue;
    if (!belongsTo(task, legacyIds)) continue;
    const due = taskDueMs(task);
    if (!Number.isFinite(due) || due > now.getTime()) continue;
    const title = text(task.title);
    out.push({
      taskId: text(task.id),
      title,
      name: title.replace(/^📞\s*/, "").replace(/^Перезвонить:\s*/i, "").trim() || "Клиент",
      phone: text(task.phone),
      dueAt: new Date(due).toISOString(),
      clientSaid: text(task.callbackNote),
      statusThen: text(task.callbackStatusThen),
      leadId: text(task.leadId),
      orderId: text(task.orderId),
      clientId: text(task.clientId),
      overdue: now.getTime() - due > 15 * 60 * 1000,
    });
  }
  return out.filter((row) => row.taskId).sort((a, b) => a.dueAt.localeCompare(b.dueAt));
}
