import { installerComplexityCoefficient, isFrenchWindowType } from './installer-service-pay';
import { includedServiceWindows, canonicalFilmCategory, directionMoveAllowed, projectDirectionMoves, rekeyDirectionRecords, serviceGroupIds, serviceGroupScope, serviceGroupName, projectServicesFinished } from './service-solutions';
import { scopeApprovalServiceIds, serviceScopeApproved } from './service-scope-approvals';
import { createHash } from 'node:crypto';

type Row = Record<string, any>;
const rows = (value: unknown): Row[] => Array.isArray(value) ? value : [];
const stable = (value: unknown) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
  ? Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]])) : item);
const active = ['installation_scheduled', 'installation_accepted', 'installation_en_route', 'installation_in_progress'];
const closed = ['installation_done', 'act_signed', 'payment_received', 'completed', 'review_received'];
const money = (value: number) => Math.round(value * 100) / 100;
/**
 * Stages as the browser can change them. Payroll snapshots and own-earnings
 * summaries are server-owned and hidden from managers, so a manager's save
 * never carries them; comparing them would read every completed stage as an
 * edit and reject the whole workspace save. A value that is not a list stays
 * as it is, so the malformed-stages check below still sees it.
 */
const editableStages = (value: unknown) => value != null && !Array.isArray(value) ? stable(value) : stable(rows(value).map(stage => {
  if (!stage || typeof stage !== 'object' || Array.isArray(stage)) return stage;
  const { payroll: _payroll, ownEarnings: _ownEarnings, ...editable } = stage;
  return editable;
}));

/** Settle an active installation once; later payment/closure states retain their history. */
export function settleProductionProject(before: Row, order: Row, payload: Row, actor: string, fieldMerge?: { canAlreadySettle: boolean }): void {
  if (!productionStages(order).length || !active.includes(String(before.status))) return;
  if (projectServicesFinished({ ...order, status: before.status }, payload) && [...active, 'installation_done'].includes(String(order.status))) {
    order.status = 'installation_done';
    order.installationDoneAt = Object.values(order.serviceProgress || {}).map((entry: any) => entry.doneAt).filter(Boolean).sort().at(-1);
    order.servicesClosedNotice = 'pending';
    order.timeline ||= [];
    // A field-role payload passed through mergeFieldWorkspace, which already
    // records this same completion from server-owned service timestamps.
    // Do not use a user-supplied timeline as proof on the office write path.
    if (fieldMerge?.canAlreadySettle) {
      const isServiceCompletion = (event: Row) => event.key === 'installation_done' && event.source === 'services';
      const beforeCount = rows(before.timeline).filter(isServiceCompletion).length;
      const current = rows(order.timeline).filter(isServiceCompletion);
      if (current.length > beforeCount) {
        // Stage processing can restamp the last completed service. Align the
        // merged event, without adding another or altering previous history.
        current.at(-1)!.at = order.installationDoneAt;
        return;
      }
    }
    order.timeline.push({ at: order.installationDoneAt, key: 'installation_done', by: actor, note: 'Все этапы и услуги выполнены', source: 'services' });
  } else if (['installation_scheduled','installation_accepted','installation_en_route'].includes(order.status)
    && productionStages(order).some(stage => ['in_progress','done'].includes(stage.status))) order.status = 'installation_in_progress';
}

export function productionStages(order: Row, serviceId?: string): Row[] {
  return rows(order.productionStages).filter(stage => !serviceId || stage.serviceId === serviceId);
}
export function stagePlanComplete(stage: Row): boolean {
  return !!stage.startsAt && !!stage.endsAt && Number.isFinite(Date.parse(stage.startsAt))
    && Date.parse(stage.endsAt) > Date.parse(stage.startsAt)
    && (rows(stage.contractors).length > 0 || (Array.isArray(stage.installerIds) && stage.installerIds.length > 0))
    && (stage.installerIds?.length ? stage.installerIds.includes(stage.responsibleId) : !!stage.contractors?.[0]?.name);
}
export function stageAssignments(order: Row, serviceId: string): Row | null {
  const stages = productionStages(order, serviceId);
  if (!stages.length) return null;
  return { id: serviceId, installationAt: stages.map(stage => stage.startsAt).filter(Boolean).sort()[0] || '',
    installerIds: [...new Set(stages.flatMap(stage => stage.installerIds || []))],
    externalExecutor: stages.some(stage => rows(stage.contractors).length > 0), stagesComplete: stages.every(stagePlanComplete) };
}

function windowArea(win: Row): number {
  const quantity = (value: unknown, fallback: number) => value != null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0
    ? Math.min(999, Math.floor(Number(value))) : fallback;
  const qty = quantity(win.qty, 1);
  if (rows(win.panels).length && win.actualPanels == null) {
    return rows(win.panels).filter(panel => Number(panel.width) > 0 && Number(panel.height) > 0).reduce((sum, panel) => sum + Number(panel.width || 0) * Number(panel.height || 0) / 92903.04, 0) * qty;
  }
  return Number(Number(win.actualWidth) > 0 ? win.actualWidth : win.width || 0) * Number(Number(win.actualHeight) > 0 ? win.actualHeight : win.height || 0)
    * quantity(win.actualQty, qty) / 92903.04;
}

/** Existing service rate and saved dimensions, never a submitted payroll total. */
export function serviceLaborBudget(payload: Row, order: Row, serviceId: string, _user?: Row): number {
  const settings = payload.settings || {};
  // Employee settings determine eligibility, never the price of the same service.
  const savedOrder = rows(payload.orders).find(value => value.id === order.id);
  // Freeze against the server's last saved scope. Stage requests cannot change
  // the accepted rooms, dimensions or complexity on the way to payroll.
  if (savedOrder) order = savedOrder;
  const savedItems = [...rows(savedOrder?.extraServices), ...rows(savedOrder?.measurements?.rooms).flatMap(room => rows(room.windows))];
  const manual = serviceId.startsWith('line:')
    ? rows(savedOrder?.extraServices).find(item => 'line:' + item.id === serviceId)?.installerPayManual
    : savedOrder?.windowsInstallerPayManual?.[serviceId];
  const windows = includedServiceWindows(order).map(({ win }) => win).filter(win =>
    (win.offeringId ? `offering:${win.offeringId}` : `direction:${win.measureScope || order.serviceType || 'solar_film'}`) === serviceId);
  const lines = rows(order.extraServices).filter(line => `line:${line.id}` === serviceId);
  if (!windows.length && !lines.length) return 0;
  if (manual != null && manual !== '' && Number.isFinite(Number(manual)) && Number(manual) >= 0) return money(Number(manual));
  const amountFor = (item: Row, sqft: boolean) => {
    const offering = rows(settings.serviceOfferings).find(value => value.id === item.offeringId);
    const film = rows(settings.catalog).find(value => value.id === item.catalogId);
    const category = canonicalFilmCategory(film?.category || item.measureScope || item.serviceType || order.serviceType);
    const code = ({ solar: 'SOLAR_FILM', smart: 'SMART_FILM', protective: 'SAFETY_FILM', decorative: 'DECORATIVE_FILM', privacy: 'PRIVACY_FILM' } as Row)[category];
    const savedItem = savedItems.find(value => value.id === item.id && value.offeringId === item.offeringId);
    const legacy = settings.installerRates;
    const fallback = sqft ? legacy?.serviceTypes?.[code] ?? legacy?._defaults?.[category] ?? legacy?._defaults?.other
      : legacy?.workTypes?.[item.type];
    // Read the server's saved service snapshot (including zero). A new service
    // uses the directory. Only older lines without an offering use direction rates.
    const raw = savedItem?.offeringInstallerRate ?? offering?.installerRatePerSqft ?? (item.offeringId ? 0 : fallback);
    const rate = Math.max(0, Number(raw) || 0);
    const quantity = windows.includes(item) ? windowArea(item) : Number(item.qty) || 0;
    const factor = Number(settings.complexityCoefs?.[order.complexity || 'standard']);
    const coefficient = windows.includes(item) && settings.automations?.payrollPieceRate === true
      ? installerComplexityCoefficient(isFrenchWindowType(item.winType || item.type))
      : sqft && Number.isFinite(factor) && factor > 0 ? factor : 1;
    return quantity * rate * coefficient;
  };
  return money(windows.reduce((sum, win) => sum + amountFor(win, true), 0)
    + lines.reduce((sum, line) => sum + amountFor(line, line.quickProjectLine === true && line.unit === 'sqft'), 0));
}

export function stagePayroll(payload: Row, order: Row, stage: Row): Row[] {
  const ids: string[] = [...new Set<string>(stage.installerIds || [])].sort();
  const budgetCents = Math.round(serviceLaborBudget(payload, order, stage.serviceId) * 100);
  return ids.map((userId, index) => {
    const user = rows(payload.users).find(value => value.id === userId);
    if (user?.payConfig?.type !== 'per_sqft') return { userId, amount: 0 };
    const stages = productionStages(order, stage.serviceId).sort((a,b) => a.id.localeCompare(b.id));
    const before = stages.slice(0, stages.findIndex(item => item.id === stage.id)).reduce((sum,item) => sum + item.laborSharePct,0);
    const totalCents = Math.round(budgetCents * (before + stage.laborSharePct) / 100) - Math.round(budgetCents * before / 100);
    // Round the entire stage budget first; deterministic cent allocation.
    return { userId, amount: (Math.floor(totalCents / ids.length) + (index < totalCents % ids.length ? 1 : 0)) / 100 };
  });
}

/** Role-safe field writes take only a requested status, with server timestamps. */
export function mergeFieldProductionStages(order: Row, submitted: unknown, identities: Set<string>, now = new Date().toISOString()): Row[] {
  return productionStages(order).map(stage => {
    const result = structuredClone(stage);
    const actor = (stage.installerIds || []).find((id: string) => identities.has(id));
    const request = rows(submitted).find(item => item.id === stage.id);
    if (!active.includes(String(order.status)) || !actor || !request || stage.status === 'done') return result;
    if (!['in_progress', 'done'].includes(request.status) || request.status === stage.status) return result;
    if (stage.dependsOn && productionStages(order).find(item => item.id === stage.dependsOn)?.status !== 'done') return result;
    result.status = request.status;
    result.startedAt ||= now;
    result.startedBy ||= actor;
    if (request.status === 'done') { result.doneAt = now; result.doneBy = actor; }
    return result;
  });
}

/** Validate, stamp and project operational stages into the established plans/costs. */
export function prepareProductionStages(current: Row, next: Row, owner: boolean, managerIds: readonly string[], field = false, actorId = ''): string | null {
  const now = new Date().toISOString();
  for (const order of rows(next.orders)) {
    const before = rows(current.orders).find(value => value.id === order.id) || {};
    // #592: a closed project or a TintWiz import moved to another direction keeps
    // its done services under the new id; they are not newly completed work.
    const moved = directionMoveAllowed(before, owner, managerIds)
      ? rekeyDirectionRecords(before, projectDirectionMoves(before, order)) : before;
    // A service completed without a multi-stage plan is one complete stage.
    // Field progress was already merged and authorized before this preparation.
    for (const serviceId of serviceGroupIds(order)) {
      if (order.serviceProgress?.[serviceId]?.status !== 'done' || moved.serviceProgress?.[serviceId]?.status === 'done'
        || productionStages(order, serviceId).length) continue;
      const assignment = rows(order.serviceSchedules).find(plan => plan.id === serviceId);
      const installerIds = assignment?.installerIds || order.installerIds || [];
      const startsAt = assignment?.installationAt || order.installationAt;
      if (!startsAt || !installerIds.length || !Number.isFinite(Date.parse(startsAt))) continue;
      order.productionStages ||= [];
      order.productionStages.push({
        id: 'service_' + createHash('sha256').update(serviceId).digest('hex').slice(0, 24),
        serviceId, title: serviceGroupName(order, serviceId, current).slice(0, 160), startsAt,
        endsAt: new Date(Date.parse(startsAt) + 8 * 3600000).toISOString(),
        installerIds: [...installerIds], responsibleId: installerIds[0], contractors: [],
        laborSharePct: 100, status: 'done', doneBy: order.serviceProgress[serviceId].doneBy,
        startedBy: order.serviceProgress[serviceId].doneBy,
      });
    }
    const stages = productionStages(order);
    const changed = editableStages(order.productionStages) !== editableStages(before.productionStages);
    if (!stages.length && !changed) continue;
    const manager = owner || managerIds.includes(String(before.managerId));
    if (changed && !manager && !field) return 'Этапы может менять только ответственный менеджер проекта.';
    if (changed && !['proposal_accepted', ...active].includes(String(before.status))) return 'Этапы планируют после принятия КП; закрытый проект сохраняет историю.';
    if (order.productionStages !== undefined && !Array.isArray(order.productionStages)) return 'Некорректные этапы проекта.';
    // P0 review #7 (round 3): the services a stage may belong to follow the card's quick-line
    // rule (scopeApprovalServiceIds / quickLineIsActive): an approved quick line of a mixed
    // project is a service. Ids of the older rule stay accepted, so saved stages keep saving.
    const services = new Set([...serviceGroupIds(order), ...scopeApprovalServiceIds(order)]);
    const ids = new Set<string>();
    if (stages.length > 200) return 'Слишком много этапов проекта.';
    for (const stage of stages) {
      if (!stage || typeof stage !== 'object' || Array.isArray(stage)) return 'Некорректный этап проекта.';
      if (typeof stage.id !== 'string' || !/^[\w-]{1,100}$/.test(stage.id) || ids.has(stage.id)) return 'Этап должен иметь уникальный идентификатор.';
      ids.add(stage.id);
      if (!services.has(stage.serviceId) || typeof stage.title !== 'string' || !stage.title.trim() || stage.title.length > 160) return 'Укажите услугу и название этапа.';
      const savedStage = productionStages(before).find(item => item.id === stage.id);
      if (!serviceScopeApproved(order,stage.serviceId) && (!savedStage || stage.status !== savedStage.status)) return 'Сначала согласуйте дополнительную услугу с клиентом.';
      if (!Array.isArray(stage.installerIds) || stage.installerIds.some((id: unknown) => !rows(next.users).some(user => user.id === id && (user.role === 'installer' || (Array.isArray(user.extraRoles) && user.extraRoles.includes('installer'))) && user.active !== false))) return 'Выберите действующих специалистов этапа.';
      stage.installerIds = [...new Set(stage.installerIds)];
      if (!Number.isFinite(stage.laborSharePct) || stage.laborSharePct < 0 || stage.laborSharePct > 100) return 'Доля оплаты этапа должна быть от 0 до 100%.';
      if (!['planned', 'in_progress', 'done'].includes(stage.status)) return 'Некорректный статус этапа.';
      for (const key of ['startsAt', 'endsAt']) if (stage[key] && (typeof stage[key] !== 'string' || !Number.isFinite(Date.parse(stage[key])))) return 'Некорректная дата этапа.';
      if (stage.startsAt && stage.endsAt && Date.parse(stage.endsAt) <= Date.parse(stage.startsAt)) return 'Окончание этапа должно быть позже начала.';
      if (stage.responsibleId && !stage.installerIds.includes(stage.responsibleId)) return 'Ответственный должен входить в бригаду этапа.';
      if (stage.contractors !== undefined && !Array.isArray(stage.contractors)) return 'Некорректные подрядчики этапа.';
      if (rows(stage.contractors).length > 20) return 'Слишком много подрядчиков этапа.';
      for (const contractor of rows(stage.contractors)) {
        if (!contractor || typeof contractor !== 'object' || typeof contractor.name !== 'string' || !contractor.name.trim() || contractor.name.length > 160 || !Number.isFinite(contractor.amount) || contractor.amount < 0) return 'Укажите подрядчика и согласованную сумму.';
      }
      const old = productionStages(before).find(item => item.id === stage.id);
      // Neither client totals nor payout snapshots are accepted from browsers.
      delete stage.ownEarnings;
      stage.payroll = old?.payroll ? structuredClone(old.payroll) : [];
      if (old?.status === 'done' && stable({ ...stage, payroll: undefined }) !== stable({ ...old, payroll: undefined })) return 'Выполненный этап сохраняет даты, состав бригады и начисления.';
      if (stage.status !== 'planned' && old?.status !== 'done') {
        if (!active.includes(String(before.status)) || !stagePlanComplete(stage)) return 'Сначала подтвердите полный план монтажа.';
        if (stage.dependsOn && stages.find(item => item.id === stage.dependsOn)?.status !== 'done') return 'Сначала завершите предыдущий этап.';
        stage.startedAt = old?.startedAt || now;
        stage.startedBy = old?.startedBy || (field ? stage.startedBy : actorId || managerIds[0] || 'owner');
      }
      if (stage.status === 'done' && old?.status !== 'done') {
        stage.doneAt = now;
        stage.doneBy = field ? stage.doneBy : actorId || managerIds[0] || 'owner';
        stage.payroll = stagePayroll(current, order, stage);
        order.timeline ||= [];
        order.timeline.push({ at: now, key: 'production_stage_done', by: stage.doneBy, note: stage.title, stageId: stage.id, serviceId: stage.serviceId });
      }
    }
    for (const old of productionStages(before)) if (old.status === 'done' && !ids.has(old.id)) return 'Выполненный этап не удаляют.';
    for (const serviceId of new Set(productionStages(before).filter(stage => stage.status === 'done').map(stage => stage.serviceId))) {
      if (serviceGroupScope(before,serviceId) !== serviceGroupScope(order,serviceId)) return 'После первого выполненного этапа объём услуги зафиксирован.';
      if (productionStages(before,serviceId).some(old => productionStages(order,serviceId).find(stage => stage.id === old.id)?.laborSharePct !== old.laborSharePct)) return 'После первого начисления доли оплаты этапов зафиксированы.';
    }
    for (const stage of stages) {
      const trail = new Set<string>([stage.id]); let parent = stage.dependsOn;
      while (parent) {
        if (trail.has(parent)) return 'Этапы не могут зависеть друг от друга по кругу.';
        const previous = stages.find(item => item.id === parent);
        if (!previous) return 'Предыдущий этап отсутствует.';
        trail.add(parent); parent = previous.dependsOn;
      }
    }
    const enters = active.includes(String(order.status)) && !active.includes(String(before.status));
    const closes = closed.includes(String(order.status)) && !closed.includes(String(before.status));
    for (const serviceId of new Set(productionStages(before).map(stage => stage.serviceId))) if (!stages.some(stage => stage.serviceId === serviceId)) {
      const plan = rows(order.serviceSchedules).find(item => item.id === serviceId);
      if (plan) { delete plan.externalExecutor; delete plan.stagesComplete; }
    }
    for (const serviceId of new Set(stages.map(stage => stage.serviceId))) {
      const serviceStages = productionStages(order, serviceId);
      const share = serviceStages.reduce((sum, stage) => sum + stage.laborSharePct, 0);
      if (Math.abs(share - 100) > 0.001) return 'Доли оплаты всех этапов одной услуги должны составлять 100%.';
      if ((enters || closes) && serviceStages.some(stage => !stagePlanComplete(stage))) return 'Укажите даты, исполнителей и ответственного каждого этапа.';
      if (closes && serviceStages.some(stage => stage.status !== 'done')) return 'Сначала завершите все обязательные этапы проекта.';
      if (serviceStages.every(stage => stage.status === 'done')) {
        order.serviceProgress ||= {};
        const last = [...serviceStages].sort((a, b) => String(a.doneAt).localeCompare(String(b.doneAt))).pop()!;
        order.serviceProgress[serviceId] = { status: 'done', doneAt: last.doneAt, doneBy: last.doneBy, startedAt: serviceStages.map(stage => stage.startedAt).filter(Boolean).sort()[0] };
      } else if (serviceStages.some(stage => stage.status === 'in_progress' || stage.status === 'done')) {
        order.serviceProgress ||= {}; order.serviceProgress[serviceId] = { status: 'in_progress', startedAt: serviceStages.map(stage => stage.startedAt).filter(Boolean).sort()[0] };
      } else if (order.serviceProgress?.[serviceId]) delete order.serviceProgress[serviceId];
      const plan = stageAssignments(order, serviceId)!;
      order.serviceSchedules ||= [];
      order.serviceSchedules = rows(order.serviceSchedules).filter(item => item.id !== serviceId).concat(plan);
    }
    // Project one contractor obligation into one direct expense, not payroll.
    const stageExpenseIds = new Set([...productionStages(before), ...stages].map(stage => `stage:${stage.id}`));
    const expenseHistory = new Map(rows(order.extraExpenses).filter(expense => stageExpenseIds.has(expense.id)).map(expense => [expense.id,expense]));
    order.extraExpenses = rows(order.extraExpenses).filter(expense => !stageExpenseIds.has(expense.id));
    for (const stage of stages) if (rows(stage.contractors).length) order.extraExpenses.push({
      ...expenseHistory.get(`stage:${stage.id}`),
      id: `stage:${stage.id}`, type: 'subcontractor', label: `${stage.title}: ${stage.contractors.map((item: Row) => item.name).join(', ')}`,
      amount: money(stage.contractors.reduce((sum: number, item: Row) => sum + item.amount, 0)), serviceId: stage.serviceId,
      stageId: stage.id, stageDerived: true, projectDirect: true, actual: stage.status === 'done',
    });
    if (active.includes(String(order.status))) {
      order.installerIds = [...new Set(rows(order.serviceSchedules).flatMap(plan => plan.installerIds || []))];
      order.installationAt = rows(order.serviceSchedules).map(plan => plan.installationAt).filter(Boolean).sort()[0];
    }
  }
  return null;
}
