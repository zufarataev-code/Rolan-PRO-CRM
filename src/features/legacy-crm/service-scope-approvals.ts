import { directionMoveAllowed, projectDirectionMoves, quickLineIsActive, renameProjectDirections, scopeApprovalServiceIds, serviceGroupScope } from './service-solutions';
type Row = Record<string, any>;
const rows = (value: unknown): Row[] => Array.isArray(value) ? value : [];
// P0 review #7: the quick-line rule lives in service-solutions (also used by its
// serviceProgress filter, round 4); re-exported here for the approval callers.
export { quickLineIsActive, scopeApprovalServiceIds };
const approvedStatuses = ['proposal_accepted','installation_scheduled','installation_accepted','installation_en_route','installation_in_progress','installation_done','act_signed','payment_received','completed','review_received'];
export function serviceScopeApproved(order: Row, id: string): boolean {
  if (!Array.isArray(order.serviceScopeApprovals)) return approvedStatuses.includes(order.status);
  return order.serviceScopeApprovals.some((entry: Row) => entry.serviceId === id && entry.scope === serviceGroupScope(order,id));
}
export const SCOPE_APPROVAL_STALE_TAB = 'Подтверждение клиента отправлено со старой вкладки CRM. Обновите вкладку и запишите подтверждение ещё раз.';
export type ScopeApprovalRefusal = { id: string; serviceId: string; reason: 'scope_changed' | 'stale_tab' };
export function prepareServiceScopeApprovals(current: Row, next: Row, owner: boolean, managerIds: readonly string[], actor: string,
  refusals?: ScopeApprovalRefusal[]): string | null {
  // P0 review #10 (round 3): a request without the volume the manager saw (an old tab) and a
  // volume that changed meanwhile are refused per project and service (stale_tab /
  // scope_changed). Neither is approved, and neither fails the rest of the save.
  for (const order of rows(next.orders)) {
    const before = rows(current.orders).find(value => value.id === order.id);
    if (!before || (!approvedStatuses.includes(before.status) && !approvedStatuses.includes(order.status))) continue;
    const baseline = Array.isArray(before.serviceScopeApprovals) ? structuredClone(before.serviceScopeApprovals)
      : scopeApprovalServiceIds(before).map(serviceId => ({serviceId,scope:serviceGroupScope(before,serviceId),approvedAt:before.proposalAcceptedAt || new Date().toISOString(),approvedBy:actor,source:'accepted_proposal'}));
    if (order.status === 'proposal_accepted' && before.status !== 'proposal_accepted') {
      order.serviceScopeApprovals = scopeApprovalServiceIds(order).map(serviceId => ({ serviceId, scope:serviceGroupScope(order,serviceId), approvedAt:new Date().toISOString(), approvedBy:actor, source:'accepted_proposal' }));
      continue;
    }
    // An old tab does not send the volume it showed: only that request is refused, per project
    // (stale_tab); the tab's other edits are saved as usual, and the request is not kept
    // (order.serviceScopeApprovals becomes the server's baseline below).
    const requests = rows(order.serviceScopeApprovals).filter(entry => {
      if (entry?.requestApproval !== true) return false;
      if (typeof entry.expectedScope === 'string') return true;
      refusals?.push({ id: String(order.id), serviceId: String(entry.serviceId ?? ''), reason: 'stale_tab' });
      return false;
    });
    if (requests.length && !owner && !managerIds.includes(before.managerId)) return 'Дополнительные услуги согласует ответственный менеджер.';
    for (const request of requests) {
      // P0 round 7: a service approved before and since removed from the project (its last
      // window deleted) is confirmed too — its volume is then empty («[]»), and the browser
      // stops counting its frozen amount.
      const known = scopeApprovalServiceIds(order).includes(request.serviceId)
        || baseline.some((item: Row) => item.serviceId === request.serviceId);
      if (!known || typeof request.note !== 'string' || request.note.trim().length < 3 || request.note.length > 500) return 'Запишите подтверждение клиента для дополнительной услуги.';
      const scope = serviceGroupScope(order, request.serviceId);
      // P0, 2026-12-06: the client approved the volume the manager saw. If the sizes
      // changed meanwhile (another browser, a measurer), nothing is approved: the
      // request is dropped, the browser is told why, and the service keeps waiting.
      if (request.expectedScope !== scope) { refusals?.push({ id: String(order.id), serviceId: String(request.serviceId), reason: 'scope_changed' }); continue; }
      // A repeated request for the volume already approved adds no second record.
      if (baseline.some((item: Row) => item.serviceId === request.serviceId && item.scope === scope)) continue;
      const entry = { serviceId:request.serviceId, scope, approvedAt:new Date().toISOString(), approvedBy:actor, note:request.note.trim(), source:'client_change_order' };
      const index = baseline.findIndex((item:Row) => item.serviceId === request.serviceId);
      if(index < 0) baseline.push(entry); else baseline[index]=entry;
      order.timeline ||= [];order.timeline.push({at:entry.approvedAt,key:'service_change_approved',by:actor,serviceId:entry.serviceId,note:entry.note});
    }
    if (directionMoveAllowed(before, owner, managerIds)) followDirectionMoves(before, order, baseline);
    order.serviceScopeApprovals = baseline;
  }
  return null;
}
/**
 * #592: the owner moves a finished project to another direction (the TintWiz
 * import came in as solar, the work was privacy). Only the direction changes:
 * the same windows and lines, sizes and prices. Approvals that matched the
 * project before follow it, so its revenue stays. Anything else that changed
 * still needs the client's approval.
 */
function followDirectionMoves(before: Row, order: Row, baseline: Row[]): void {
  // The caller checked directionMoveAllowed: only a closed project or a TintWiz import
  // keeps its money through a move. An open project picks the new direction's services
  // again, and the client approves them.
  const moves = projectDirectionMoves(before, order);
  if (!moves.size) return;
  const groupsNow = new Set(scopeApprovalServiceIds(order));
  const renamed = renameProjectDirections(before, moves, order.serviceType);
  for (const entry of baseline) {
    if (serviceGroupScope(order, entry.serviceId) === entry.scope) continue;
    if (entry.scope !== serviceGroupScope(before, entry.serviceId)) continue; // it did not match before either
    const [kind, key] = [entry.serviceId.slice(0, entry.serviceId.indexOf(':')), entry.serviceId.slice(entry.serviceId.indexOf(':') + 1)];
    const id = kind === 'direction' && moves.has(key) ? `direction:${moves.get(key)}` : entry.serviceId;
    if (!groupsNow.has(id) || baseline.some(other => other !== entry && other.serviceId === id)) continue;
    const scope = serviceGroupScope(order, id);
    if (scope !== serviceGroupScope(renamed, id)) continue;
    entry.serviceId = id;
    entry.scope = scope;
  }
}
