import { directionMoveAllowed, projectDirectionMoves, quickLineIsActive, renameProjectDirections, scopeApprovalServiceIds, serviceGroupScope } from './service-solutions';
type Row = Record<string, any>;
const rows = (value: unknown): Row[] => Array.isArray(value) ? value : [];
// P0 review #7: the quick-line rule lives in service-solutions (also used by its
// serviceProgress filter, round 4); re-exported here for the approval callers.
export { quickLineIsActive, scopeApprovalServiceIds };
const approvedStatuses = ['proposal_accepted','installation_scheduled','installation_accepted','installation_en_route','installation_in_progress','installation_done','act_signed','payment_received','completed','review_received'];
export function serviceScopeApproved(order: Row, id: string): boolean {
  if (!Array.isArray(order.serviceScopeApprovals)) return approvedStatuses.includes(order.status);
  // Round 10 (Codex review 9, blocker 1): the old quick line is active again after the windows
  // approved later were deleted — the browser counts the windows' amount and the line waits for
  // the client's new confirmation; the server waits too (no install stage before it).
  return order.serviceScopeApprovals.some((entry: Row) => entry.serviceId === id && entry.scope === serviceGroupScope(order,id))
    && !scopeApprovalStaleBySibling(order, id, order.serviceScopeApprovals);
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
      // A repeated request for the volume already approved adds no second record. Round 9
      // (Codex review 8, blocker 1): unless a removed service of the same work (the windows
      // measured for this quick line) was approved after it — then the browser counts that
      // newer amount and this volume waits; the client's new confirmation refreshes the record.
      if (baseline.some((item: Row) => item.serviceId === request.serviceId && item.scope === scope)
        && !scopeApprovalStaleBySibling(order, request.serviceId, baseline)) continue;
      // Round 9 (Codex review 8, blocker 5): a manager's approval comes with the amount the client
      // agreed to for this very volume, in the same save (protectServiceApprovedAmounts then keeps
      // it as the first freeze of that volume). Without it (an older tab) the volume is not
      // approved — a confirmed volume would otherwise be priced at today's rate. The owner's
      // approval is accepted as before.
      if (!owner && !approvedAmountFor(order, request.serviceId, scope)) { refusals?.push({ id: String(order.id), serviceId: String(request.serviceId), reason: 'stale_tab' }); continue; }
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
/** Which work a service is: «offering:<id>» / «direction:<scope>»; a quick line is the work of its service. '' when unknown. */
function serviceWorkIdentity(order: Row, serviceId: string): string {
  if (serviceId.startsWith('offering:') || serviceId.startsWith('direction:')) return serviceId;
  if (!serviceId.startsWith('line:')) return '';
  const line = rows(order.extraServices).find(item => `line:${item?.id}` === serviceId);
  if (!line || line.quickProjectLine !== true) return '';
  return line.offeringId ? `offering:${line.offeringId}` : `direction:${line.serviceType || order.serviceType || 'solar_film'}`;
}
/**
 * Round 9 (blocker 1): the service's approval is older than the approval of a removed service
 * of the same work (not an empty «[]» removal) — the same rule as the browser's
 * projectScopeStaleBySibling.
 */
export function scopeApprovalStaleBySibling(order: Row, serviceId: string, approvals: Row[]): boolean {
  const identity = serviceWorkIdentity(order, serviceId);
  if (!identity) return false;
  const latest = (id: string) => [...approvals].reverse().find(item => item?.serviceId === id && item.requestApproval !== true && typeof item.scope === 'string');
  const mine = latest(serviceId);
  if (!mine?.approvedAt) return false;
  const present = new Set(scopeApprovalServiceIds(order));
  return [...new Set(approvals.map(item => item?.serviceId).filter((id): id is string => typeof id === 'string' && id !== serviceId && !present.has(id)))]
    .some(id => {
      if (serviceWorkIdentity(order, id) !== identity) return false;
      const theirs = latest(id);
      return !!theirs?.approvedAt && theirs.scope !== '[]' && String(theirs.approvedAt) > String(mine.approvedAt);
    });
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

function approvedAmountFor(order: Row, serviceId: string, scope: string): boolean {
  const amounts = order.serviceApprovedAmounts && typeof order.serviceApprovedAmounts === 'object' && !Array.isArray(order.serviceApprovedAmounts) ? order.serviceApprovedAmounts : {};
  return validApprovedAmount(amounts[serviceId]) && amounts[serviceId].scope === scope;
}
const plainObject = (value: unknown): Row => value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};
const validApprovedAmount = (entry: unknown): entry is Row => {
  const value = plainObject(entry);
  const amount = Number(value.amount);
  return typeof value.scope === 'string' && value.scope.length <= 200_000 && typeof value.amount === 'number' && Number.isFinite(amount) && amount >= 0 && amount <= 100_000_000;
};
/**
 * P0 round 8 (Codex review 7, blocker 4): the frozen approved amount of a service
 * (order.serviceApprovedAmounts) is money the client agreed to. The owner may edit it. Any other
 * save keeps the server's value, except the project's responsible manager may
 *  - freeze the amounts at «КП принято» (the status changes to proposal_accepted in this save);
 *  - freeze, once, the amount of a volume the server approved (its scope is the service's latest
 *    approval, and no amount was frozen for that volume yet);
 *  - refreeze the approved volumes when the calculation is confirmed in this save
 *    (projectEstimateApprovedAt set anew);
 *  - store the amount of a volume the server approved in this save (round 10: the same volume
 *    confirmed again by the client at a new agreed amount).
 * A record is never deleted by a non-owner, and an amount never becomes 0 for a volume that is
 * not empty (removal «[]») unless it was 0 already. Runs after prepareServiceScopeApprovals
 * (it reads the server's approvals of this save). Nothing is refused: other edits are saved.
 */
export function protectServiceApprovedAmounts(current: Row, next: Row, owner: boolean, managerIds: readonly string[]): void {
  if (owner) return;
  for (const order of rows(next.orders)) {
    if (!order || typeof order !== 'object') continue;
    const before = rows(current.orders).find(value => value?.id === order.id);
    if (!before) continue;
    const saved = plainObject(before.serviceApprovedAmounts);
    const sent = plainObject(order.serviceApprovedAmounts);
    if (JSON.stringify(before.serviceApprovedAmounts ?? null) === JSON.stringify(order.serviceApprovedAmounts ?? null)) continue;
    const restore = () => {
      if (before.serviceApprovedAmounts === undefined) delete order.serviceApprovedAmounts;
      else order.serviceApprovedAmounts = structuredClone(before.serviceApprovedAmounts);
    };
    if (!managerIds.includes(before.managerId)) { restore(); continue; }
    const accepted = order.status === 'proposal_accepted' && before.status !== 'proposal_accepted';
    if (accepted && Object.values(sent).every(validApprovedAmount)) continue;
    const estimateConfirmed = typeof order.projectEstimateApprovedAt === 'string' && order.projectEstimateApprovedAt !== ''
      && order.projectEstimateApprovedAt !== before.projectEstimateApprovedAt;
    const latestScope = (serviceId: string): string | null => {
      const entry = [...rows(order.serviceScopeApprovals)].reverse().find(item => item?.serviceId === serviceId && item.requestApproval !== true && typeof item.scope === 'string');
      return entry ? entry.scope : null;
    };
    // Round 10 (Codex review 9, blocker 5): the server approved this service's volume in this very
    // save (a client change order prepareServiceScopeApprovals just wrote — the same volume
    // confirmed again after its windows were removed, at the new agreed amount). The amount sent
    // with it is that approval's amount.
    const savedApprovedAt = new Set(rows(before.serviceScopeApprovals).map(item => item?.approvedAt).filter(Boolean));
    const approvedNow = (serviceId: string): boolean => {
      const entry = [...rows(order.serviceScopeApprovals)].reverse().find(item => item?.serviceId === serviceId && item.requestApproval !== true && typeof item.scope === 'string');
      return !!entry && entry.source === 'client_change_order' && typeof entry.approvedAt === 'string' && !savedApprovedAt.has(entry.approvedAt);
    };
    const result: Row = {};
    for (const key of new Set([...Object.keys(saved), ...Object.keys(sent)])) {
      const was = saved[key];
      const now = sent[key];
      const keep = () => { if (was !== undefined) result[key] = was; };
      if (now === undefined || !validApprovedAmount(now)) { keep(); continue; }
      const wasValid = validApprovedAmount(was);
      if (wasValid && was.scope === now.scope && Number(was.amount) === Number(now.amount)) { result[key] = now; continue; }
      const matches = latestScope(key) === now.scope;
      const firstFreeze = matches && !(wasValid && was.scope === now.scope);
      const zeroBlocked = Number(now.amount) === 0 && now.scope !== '[]' && !(wasValid && Number(was.amount) === 0);
      if (matches && !zeroBlocked && (firstFreeze || estimateConfirmed || approvedNow(key))) result[key] = now; else keep();
    }
    if (before.serviceApprovedAmounts === undefined && !Object.keys(result).length) delete order.serviceApprovedAmounts;
    else order.serviceApprovedAmounts = result;
  }
}
