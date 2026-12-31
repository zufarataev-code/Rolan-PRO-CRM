/** Explicit task audiences are opt-in. Missing audience preserves all legacy behavior. */
type Row = Record<string, unknown>;
export type TaskVisibility = "owner" | "selected" | "team";
export function taskAudience(task: Row): TaskVisibility | undefined {
  if (!("visibility" in task)) return undefined;
  return task.visibility === "team" || task.visibility === "selected" ? task.visibility : "owner";
}
export function taskVisibleTo(task: Row, owner: boolean, ids: readonly string[]): boolean {
  const audience = taskAudience(task);
  if (!audience || owner) return true;
  if (!ids.length || audience === "owner") return false;
  return audience === "team" || (Array.isArray(task.visibleToIds) && task.visibleToIds.some(id => ids.includes(String(id))));
}
function rows(value: unknown): Row[] {
  return Array.isArray(value) ? value.filter((row): row is Row => !!row && typeof row === "object" && !Array.isArray(row)) : [];
}
export function restrictTaskAudience<T extends Row>(payload: T, ids: readonly string[]): T {
  if (!Array.isArray(payload.tasks)) return payload;
  const orders = rows(payload.orders).filter(order => ids.includes(String(order.managerId)));
  const orderIds = new Set(orders.map(order => String(order.id)));
  const clientIds = new Set(orders.map(order => String(order.clientId)));
  return { ...payload, tasks: rows(payload.tasks).filter(task => taskVisibleTo(task, false, ids)).map(task => safeExplicitTaskLinks(task, orderIds, clientIds)) };
}
/** Visibility is not authority to open a project. A field employee receives a standalone view when not assigned to it. */
export function safeExplicitTaskLinks(task: Row, orderIds: ReadonlySet<string>, clientIds: ReadonlySet<string>): Row {
  if (!taskAudience(task)) return task;
  if (task.orderId && !orderIds.has(String(task.orderId))) return { ...task, orderId: null, clientId: null, leadId: null, phone: null, prospectId: null, purchaseRequestId: null };
  if (task.clientId && !clientIds.has(String(task.clientId))) return { ...task, clientId: null, phone: null };
  return task;
}
/** A non-owner's legacy whole-workspace write cannot delete a task hidden from them or change its owner-controlled audience. */
export function preserveExplicitTasks(current: Row, next: Row, ids: readonly string[]) {
  const old = rows(current.tasks);
  const submitted = rows(next.tasks);
  const explicit = new Map(old.filter(taskAudience).map(task => [String(task.id), task]));
  next.tasks = submitted.filter(task => !explicit.has(String(task.id)) && !taskAudience(task));
  for (const original of explicit.values()) {
    const change = submitted.find(task => task.id === original.id);
    const canComplete = taskVisibleTo(original, false, ids) && ids.includes(String(original.responsibleId));
    const safe = canComplete && change && (change.status === "open" || change.status === "done")
      ? { ...original, status: change.status, doneAt: change.doneAt ?? null } : original;
    (next.tasks as Row[]).push(safe);
  }
  return next;
}
