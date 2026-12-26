/**
 * Owner, 2026-12-26 («Перезвонить»): at the time the client asked for, the manager's phone gets a push with the
 * client's name, what he said and his status then. The push cycle reads the open call-back tasks once a minute;
 * the key makes each push go once per task and time (a moved call-back pushes again at its new time).
 */
import { dueCallbacks, taskDueMs } from "@/features/sales/callback-due";

import { clip, type PushEvent } from "./events";

/** A server that was down at the time still pushes, but not for older call-backs. */
export const CALLBACK_PUSH_FRESH_MS = 6 * 60 * 60 * 1000;

type Row = Record<string, unknown>;

export function callbackClockEvents(tasks: unknown, userIdForLegacy: (legacyId: string) => string | null, now: number): PushEvent[] {
  if (!Array.isArray(tasks)) return [];
  const events: PushEvent[] = [];
  for (const item of tasks) {
    if (!item || typeof item !== "object") continue;
    const task = item as Row;
    const people = [String(task.responsibleId ?? ""), ...(Array.isArray(task.teamIds) ? task.teamIds.map(String) : [])].filter(Boolean);
    const [due] = dueCallbacks([task], people, new Date(now));
    if (!due) continue;
    const at = taskDueMs(task);
    if (now - at > CALLBACK_PUSH_FRESH_MS) continue;
    const recipients = [...new Set(people.map(userIdForLegacy).filter((id): id is string => Boolean(id)))];
    if (!recipients.length) continue;
    events.push({
      key: `callback:${due.taskId}:${String(task.dueAt ?? "")}`,
      kind: "callback_due",
      title: clip(`📞 Пора перезвонить: ${due.name}`, 90),
      body: clip([due.clientSaid ? `«${due.clientSaid}»` : "", due.statusThen ? `Статус тогда: ${due.statusThen}` : "", due.phone].filter(Boolean).join(" · "), 220),
      url: due.leadId ? `/crm/leads#show=${encodeURIComponent(due.leadId)}` : due.orderId ? `/crm/projects/${encodeURIComponent(due.orderId)}` : "/crm/tasks",
      recipients,
    });
  }
  return events;
}
