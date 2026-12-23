// Service production module. Loaded into the established CRM script before boot.
function projectStages(o, serviceId) {
  return (o?.productionStages || []).filter(s => !serviceId || s.serviceId === serviceId);
}
function projectStageEmployeeAmount(o, stage, userId) {
  if (stage.status === 'done') return Number(stage.payroll?.find(p => p.userId === userId)?.amount ?? (typeof currentUser === 'function' && currentUser()?.id === userId ? stage.ownEarnings : 0)) || 0;
  if (!(stage.installerIds || []).includes(userId) || getUser(userId)?.payConfig?.type !== 'per_sqft') return 0;
  const scoped=projectStageUnstagedOrder(o,true,stage.serviceId);
  scoped.installerIds=stage.installerIds;
  scoped._stageScope=true;
  scoped.serviceSchedules=[{id:stage.serviceId,installerIds:stage.installerIds,installationAt:stage.startsAt}];
  const base = orderInstallerPayoutForUser(scoped,userId);
  return Math.round(base * Number(stage.laborSharePct || 0)) / 100;
}
function projectStageUnstagedOrder(o, onlyService = false, serviceId = '') {
  const staged = new Set(projectStages(o).map(s => s.serviceId));
  const keep = id => onlyService ? id === serviceId : !staged.has(id);
  return { ...o, productionStages: [], measurements: { ...o.measurements, rooms: (o.measurements?.rooms || []).map(r => ({ ...r, windows: (r.windows || []).filter(w => keep(w.offeringId ? 'offering:' + w.offeringId : 'direction:' + (w.measureScope || o.serviceType || 'solar_film'))) })) }, extraServices: (o.extraServices || []).filter(l => keep('line:' + l.id)) };
}
function projectStageReferenceAmount(o, stage) {
  if (stage.contractors?.length || stage.installerIds?.length) return 0;
  const line = projectLines(o).find(l => l.key === stage.serviceId);
  return Math.round(Number(line?.installerPay || 0) * Number(stage.laborSharePct || 0)) / 100;
}
function projectScopeApproved(o, key) {
  if (!Array.isArray(o.serviceScopeApprovals)) return projectCardInProduction(o);
  const groups = projectServiceGroups(o);
  const group = groups.find(g => g.id === key);
  return !!group && o.serviceScopeApprovals.some(a => a.serviceId === key && a.scope === projectServiceScope(o, group))
    && !projectScopeStaleBySibling(o, key, groups);
}
/**
 * Round 9 (Codex review 8, blocker 1): quick line $300 (approved) → windows $400 (approved
 * later) → every window deleted: the quick line is active again and its scope still matches its
 * old approval. That old approval is not the client's latest word — the windows' newer approval
 * is. The quick line then waits for the client (counts 0, its own confirmation button) and the
 * removed windows keep their $400 (projectScopeReplacement: not superseded) — never $300 + $400.
 * Returns the removed sibling's id, or null. Needs both approvals' approvedAt (strictly newer);
 * a removal already confirmed («[]») does not make anything stale.
 */
function projectScopeStaleBySibling(o, key, groups = projectServiceGroups(o)) {
  const identity = projectServiceIdentity(o, key);
  if (!identity) return null;
  const mine = projectLatestScopeApproval(o, key);
  if (!mine?.approvedAt) return null;
  const present = new Set(groups.map(g => g.id));
  const ids = [...new Set((o.serviceScopeApprovals || []).filter(a => a?.requestApproval !== true && typeof a?.serviceId === 'string' && a.serviceId !== key && !present.has(a.serviceId)).map(a => a.serviceId))];
  return ids.find(id => {
    if (projectServiceIdentity(o, id) !== identity) return false;
    const theirs = projectLatestScopeApproval(o, id);
    return !!theirs?.approvedAt && theirs.scope !== '[]' && String(theirs.approvedAt) > String(mine.approvedAt);
  }) || null;
}
// P0, 2026-12-06 (R-261206-004): «Записать подтверждение» did nothing on an empty or short
// note, and showed nothing after a refused save. The request now carries the volume the
// manager saw (expectedScope); the server approves only that volume, and the card shows
// the server's answer for this very service.
// Round 7 (Codex review 6): the row passes the amount and the new project total it showed
// (shownAmount, shownTotal). If the calculation changed since, nothing is sent. After the
// server's approval that amount is frozen as the service's approved amount, and the
// calculation is confirmed only when it is still exactly what the client was told.
// A service removed after its approval («удалена из проекта») is confirmed the same way.
// UI stage 1 (a4): no silent exit — every refusal says what to do next.
async function projectApproveScope(oid, key, from = '', shownAmount = null, shownTotal = null) {
  const o = getOrder(oid);
  if (!o) { alert('Проект не найден. Обновите страницу CRM.'); return false; }
  if (!projectCardCanPlan(o)) { alert('Подтверждение клиента записывают владелец или ответственный менеджер, пока проект в работе. Обновите карточку: этап мог измениться.'); return false; }
  const removed = projectScopeRemovedServices(o).find(item => item.key === key && !item.replacedBy) || null;
  const group = projectServiceGroups(o).find(g => g.id === key) || (removed ? { id: key, name: removed.name, windows: [], lines: [] } : null);
  if (!group) { projectScopeApprovalResult(oid, key, 'error', 'Услуга не найдена. Обновите карточку.'); render(); return false; }
  if (!removed && projectScopeApproved(o, key)) { projectScopeApprovalResult(oid, key, 'ok', 'Объём уже подтверждён — он входит в итог проекта.'); render(); return true; }
  state._scopeApprovalBusy ||= {};
  if (state._scopeApprovalBusy[`${oid}|${key}`]) {
    if (typeof cloudStatus === 'function') cloudStatus('Подтверждение уже отправляется — дождитесь ответа сервера', 'blue');
    return false;
  }
  const amount = removed ? 0 : projectScopeServiceAmount(o, key);
  const total = projectScopeNewTotal(o);
  // Merge P0 + UI stage 1: the amount the client confirms is the one frozen — to the cent ($749.67, not «$750»).
  const money = typeof fmtMoneyCents === 'function' ? fmtMoneyCents : fmtMoney;
  const differs = (shown, now) => shown !== null && shown !== undefined && shown !== '' && Math.abs((Number(shown) || 0) - now) >= 0.01;
  if (differs(shownAmount, amount) || differs(shownTotal, total)) {
    projectScopeApprovalResult(oid, key, 'error', `Расчёт изменился: теперь ${money(amount)} за услугу, новый итог ${money(total)}. Сверьте сумму с клиентом и запишите подтверждение ещё раз.`);
    render();
    return false;
  }
  const what = removed ? `удаление услуги «${group.name}» из проекта` : `новый объём «${group.name}» за ${money(amount)} (итог проекта ${money(total)})`;
  const answer = prompt(`Подтверждение клиента: ${what}. Дата и способ согласования изменённого объёма (от 3 до 500 символов)`);
  if (answer === null) return false; // cancelled: nothing is written
  const note = String(answer).trim();
  if (note.length < 3 || note.length > 500) {
    alert('Запишите, как клиент подтвердил объём: от 3 до 500 символов (например, «06.12, клиент согласовал по SMS»).');
    return false;
  }
  const expectedScope = projectServiceScope(o, group);
  // One request per service; no local «scope»: the service enters revenue only after the server approves it.
  o.serviceScopeApprovals = (o.serviceScopeApprovals || []).filter(a => !(a.requestApproval === true && a.serviceId === key));
  o.serviceScopeApprovals.push({ serviceId: key, requestApproval: true, expectedScope, note });
  // Round 9 (Codex review 8, blocker 5): the amount the client agreed to goes in the same save as
  // the request — the server approves the volume only together with it, so a lost second request
  // can no longer leave a confirmed volume priced at today's rate. Restored if not approved.
  const amountsBefore = o.serviceApprovedAmounts && typeof o.serviceApprovedAmounts === 'object' && !Array.isArray(o.serviceApprovedAmounts) ? o.serviceApprovedAmounts : undefined;
  const amountBefore = amountsBefore && Object.prototype.hasOwnProperty.call(amountsBefore, key) ? amountsBefore[key] : undefined;
  projectFreezeApprovedAmount(o, key, expectedScope, amount, 'client_change_order', group.name);
  state._scopeApprovalBusy[`${oid}|${key}`] = true;
  if (state._scopeApprovalRefusals) delete state._scopeApprovalRefusals[`${oid}|${key}`];
  projectScopeApprovalResult(oid, key, 'pending', 'Отправляем подтверждение клиента на сервер…');
  save();
  render();
  let ok = false;
  try { ok = await cloudPersistConfirmed(); } catch (_) { ok = false; }
  delete state._scopeApprovalBusy[`${oid}|${key}`];
  const fresh = getOrder(oid);
  const refusal = state._scopeApprovalRefusals?.[`${oid}|${key}`] || '';
  // Success only when the server's approval matches the volume the row shows now.
  const approved = !!fresh && (fresh.serviceScopeApprovals || []).some(a => a.serviceId === key && a.requestApproval !== true && a.scope === expectedScope)
    && (removed ? projectLatestScopeApproval(fresh, key)?.scope === expectedScope && !projectServiceGroups(fresh).some(g => g.id === key) : projectScopeApproved(fresh, key));
  if (approved) {
    projectScopeApprovalResult(oid, key, 'ok', removed ? 'Подтверждение клиента записано сервером. Услуга убрана из итога проекта.' : 'Подтверждение клиента записано сервером. Объём входит в итог проекта.');
    if (typeof cloudStatus === 'function') cloudStatus('Подтверждение клиента записано', 'green');
    // The amount the client agreed to for this volume (round 7, blocker 1).
    projectFreezeApprovedAmount(fresh, key, expectedScope, amount, 'client_change_order', group.name);
    // P0, 2026-12-06 (test run, C): after the client confirmed the changed volume the installation
    // step still said «расчёт проекта не подтверждён» and asked for a separate «Подтвердить
    // расчёт $400». The client's confirmation confirms the calculation too — only when nothing
    // else waits and the calculation is still the amount and total the client was told.
    if (!projectConfirmEstimateAfterScopeApproval(fresh, { serviceId: key, amount, total })) save();
  }
  else {
    // A request the server did not turn into an approval is not left behind on the device.
    if (fresh) fresh.serviceScopeApprovals = (fresh.serviceScopeApprovals || []).filter(a => !(a.requestApproval === true && a.serviceId === key));
    // Nor the amount sent with it: the previous approved amount comes back (round 9, blocker 5).
    const sentAmount = fresh?.serviceApprovedAmounts?.[key];
    if (fresh && sentAmount && sentAmount.scope === expectedScope && !(fresh.serviceScopeApprovals || []).some(a => a.serviceId === key && a.requestApproval !== true && a.scope === expectedScope)) {
      const rest = { ...fresh.serviceApprovedAmounts };
      if (amountBefore === undefined) delete rest[key]; else rest[key] = amountBefore;
      if (Object.keys(rest).length || amountsBefore) fresh.serviceApprovedAmounts = rest; else delete fresh.serviceApprovedAmounts;
    }
    const freshGroup = fresh ? projectServiceGroups(fresh).find(g => g.id === key) : null;
    const changed = refusal === 'scope_changed' || (!!freshGroup && projectServiceScope(fresh, freshGroup) !== expectedScope);
    projectScopeApprovalResult(oid, key, 'error', !ok
      ? 'Подтверждение не сохранено: нет ответа сервера. Проверьте связь и запишите его ещё раз.'
      : refusal === 'stale_tab'
        ? 'Подтверждение клиента отправлено со старой вкладки CRM. Обновите вкладку и запишите подтверждение ещё раз.'
      : changed
        ? 'Объём услуги изменился, пока записывали подтверждение. Проверьте размеры и запишите подтверждение ещё раз.'
        : 'Сервер не принял подтверждение клиента. Дополнительный объём согласует ответственный менеджер или владелец.');
    if (fresh && ok && typeof localStorage !== 'undefined') localStorage.setItem('rolanpro_crm', JSON.stringify(db));
  }
  if (from === 'production' && typeof openProjectProductionWorkspace === 'function') openProjectProductionWorkspace(oid);
  else render();
  return approved;
}
/**
 * After a recorded client confirmation: the estimate is approved again at the confirmed total
 * (the same record «Подтвердить расчёт» writes). Nothing happens while another service still
 * waits, when the estimate is already approved at this price, or when the financial total
 * differs from the services' own sum (a manual total, an excluded direction) — then the manager
 * confirms the calculation with the button, as before.
 */
function projectConfirmEstimateAfterScopeApproval(o, expected = null) {
  if (!o || projectScopePendingLines(o).length) return false;
  const fingerprint = projectEstimatePriceFingerprint(o);
  if (o.projectEstimateApprovedAt && o.projectEstimateFingerprint && o.projectEstimateFingerprint === fingerprint) return false;
  const confirmed = Math.round((Number(orderRevenue(o)) || 0) * 100) / 100;
  const current = projectScopeNewTotal(o);
  if (!(confirmed > 0) || Math.abs(confirmed - current) >= 0.01) return false;
  // Round 7 (Codex review 6, blocker 2): the server approves the volume, not the price. The
  // calculation is confirmed only at the service amount and project total the client was told
  // (e.g. 40 sq ft for $400); a price changed meanwhile ($500) is left to «Подтвердить расчёт».
  if (!expected || typeof expected.serviceId !== 'string') return false;
  const removedNow = !projectServiceGroups(o).some(g => g.id === expected.serviceId);
  const amountNow = removedNow ? 0 : projectScopeServiceAmount(o, expected.serviceId);
  if (Math.abs(amountNow - (Number(expected.amount) || 0)) >= 0.01 || Math.abs(current - (Number(expected.total) || 0)) >= 0.01) return false;
  projectReapproveEstimate(o, 'Расчёт подтверждён вместе с подтверждением клиента');
  save();
  return true;
}
/** The last answer for one service's approval, shown inside that service's row. */
function projectScopeApprovalResult(oid, key, status, message) {
  state._scopeApprovalResults ||= {};
  if (status) state._scopeApprovalResults[`${oid}|${key}`] = { status, message, at: Date.now() };
  return state._scopeApprovalResults[`${oid}|${key}`] || null;
}
/** Active services of an accepted project still waiting for the client's approval of their volume
 * (round 7: also an approved service removed from the project since — its removal waits). */
function projectScopePendingLines(o) {
  if (!projectScopeApprovalsGateMoney(o)) return [];
  // Round 8: a removed service replaced by a waiting one is confirmed with that one (no second request).
  return projectLines(o).filter(line => !line.excluded && line.kind !== 'included' && !projectScopeApproved(o, line.key))
    .concat(projectScopeRemovedServices(o).filter(item => !item.replacedBy));
}
/** The current customer amount of one service, as its row in «Состав проекта» shows it. */
function projectScopeServiceAmount(o, key) {
  const line = projectLines(o).find(item => item.key === key && !item.excluded);
  return Math.round((Number(line?.price) || 0) * 100) / 100;
}
/** «Новый расчёт»: the services' own sum by the current volumes and prices. */
function projectScopeNewTotal(o) {
  return Math.round(projectLines(o).filter(line => !line.excluded && line.kind !== 'included').reduce((total, line) => total + (Number(line.price) || 0), 0) * 100) / 100;
}
/**
 * The approved total next to the new calculation still waiting for the client (display only;
 * revenue stays orderRevenue, which keeps the last approved volume of a waiting service).
 * P0, 2026-12-06 (bug 2): «Утверждено $300 · новый расчёт $400 ждёт подтверждения клиента».
 */
function projectPendingTotalNoteHtml(o) {
  const pending = projectScopePendingLines(o);
  const current = projectScopeNewTotal(o);
  const approved = Math.round((Number(orderRevenue(o)) || 0) * 100) / 100;
  // Merge with UI stage 1 (r4): to the cent, like the header and the client KP — $749.67 approved
  // against $750 new must not read «$750 · $750».
  const money = typeof fmtMoneyCents === 'function' ? fmtMoneyCents : fmtMoney;
  if (pending.length) return `<span class="text-xs" data-project-pending-total style="display:block;color:#92400e;font-weight:600">Утверждено ${money(approved)} · новый расчёт ${money(current)} ждёт подтверждения клиента</span>`;
  // Round 8 (blocker 3): the client approved the volume, the price changed since — the new price
  // waits for «Подтвердить расчёт».
  // Round 9 (blocker 2): a signed KP amount is not changed by «Подтвердить расчёт».
  if (projectScopeApprovalsGateMoney(o) && projectEstimateIsApproved(o) && projectServiceGroups(o).some(group => projectFrozenOverride(o, group) !== null) && Math.abs(approved - current) >= 0.01) {
    return `<span class="text-xs" data-project-pending-total="signed" style="display:block;color:#92400e;font-weight:600">По подписанному КП ${money(approved)} · расчёт карточки ${money(current)}</span>`;
  }
  if (projectScopeApprovalsGateMoney(o) && projectServiceGroups(o).some(group => projectFrozenOverride(o, group) !== null) && Math.abs(approved - current) >= 0.01) {
    return `<span class="text-xs" data-project-pending-total="estimate" style="display:block;color:#92400e;font-weight:600">Утверждено ${money(approved)} · новый расчёт ${money(current)} ждёт «Подтвердить расчёт»</span>`;
  }
  return '';
}
/**
 * UI stage 1, a3 (2026-12-06): the one total the card shows — in the header, over «Состав
 * проекта» and in «Чек проекта» — is the sum of its active lines (the same set and rule as
 * projectPendingTotalNoteHtml: no excluded direction, no package component), services still
 * waiting for the client's approval included. Revenue, debt and deposit stay orderRevenue /
 * orderDebt; when the two differ, the debt is labelled as the agreed volume's balance.
 */
function projectCardLineTotals(o) {
  // Review r1 (a3): sums and the comparison in whole cents — a one-cent gap always shows.
  const cents = value => Math.round((Number(value) || 0) * 100);
  const sumCents = list => cents(list.reduce((total, line) => total + (Number(line.price) || 0), 0));
  const linesCents = sumCents(projectLines(o).filter(line => !line.excluded && line.kind !== 'included'));
  const pendingCents = sumCents(projectScopePendingLines(o));
  const revenueCents = cents(orderRevenue(o));
  return { lines: linesCents / 100, pending: pendingCents / 100, revenue: revenueCents / 100, differs: linesCents !== revenueCents };
}
/** «Ждёт согласования $Y» beside the line total, only when part of it waits for the client. */
function projectCardPendingTotalHtml(totals) {
  if (!(Number(totals?.pending) > 0)) return '';
  return `<span class="text-xs" data-project-pending-total style="display:block;color:#92400e;font-weight:600">Ждёт согласования ${fmtMoneyCents(totals.pending)}</span>`;
}
function projectCardDebtLabel(totals) {
  return totals?.differs ? 'Остаток по согласованному объёму' : 'Остаток';
}
/**
 * Merge of P0 rounds 6–10 and UI stage 1 (2026-12-06; Codex merge review, MAJOR 1): the one total
 * fact of the card — the header, «Состав проекта» and «Чек проекта» all read it. The main total is
 * always UI stage 1's «Сумма по строкам» (never a false $0 when the lines carry a sum). When an
 * approved amount exists and differs, it is named beside it explicitly: P0's note
 * («Утверждено $300 · новый расчёт $400 ждёт подтверждения клиента», or its signed / estimate
 * variants) or a plain «Утверждено $A»; the part still waiting reads «Ждёт согласования $Y».
 * Revenue, debt and deposit stay orderRevenue / orderDebt — the header labels the debt as the
 * agreed volume's balance (projectCardDebtLabel). With nothing approved yet there is no
 * «Утверждено $0»: «Сумма по строкам $750 · Ждёт согласования $750».
 */
function projectCardTotalView(o, totals = projectCardLineTotals(o)) {
  const money = typeof fmtMoneyCents === 'function' ? fmtMoneyCents : fmtMoney;
  const approved = Number(totals?.revenue) || 0;
  const p0Note = approved > 0 && typeof projectPendingTotalNoteHtml === 'function' ? projectPendingTotalNoteHtml(o) : '';
  const approvedHtml = !p0Note && totals?.differs && approved > 0
    ? `<span class="text-xs" data-project-approved-total style="display:block;color:#92400e;font-weight:600">Утверждено ${money(approved)}</span>` : '';
  const noteHtml = p0Note + approvedHtml + projectCardPendingTotalHtml(totals);
  return { label: 'Сумма по строкам', amount: Number(totals?.lines) || 0, approved, noteHtml, waiting: !!noteHtml };
}
/** #4: the warning sits inside the service's own row (same line.key), with the same approval button. */
function projectScopePendingHtml(o, key, from = '') {
  const manage = projectCardCanPlan(o);
  const known = (o.serviceScopeApprovals || []).some(a => a.serviceId === key && a.requestApproval !== true);
  const removedItem = projectScopeRemovedServices(o).find(item => item.key === key) || null;
  const removed = !!removedItem;
  // Round 8: a quick line replaced by the windows measured for it is confirmed with their new volume.
  if (removedItem?.replacedBy) return `<div class="p-3" data-scope-pending="${academyEsc(key)}" data-scope-replaced-by="${academyEsc(removedItem.replacedBy)}" style="grid-column:1/-1;color:#92400e">Заменена услугой «${academyEsc(removedItem.replacedByName || '')}». Пока клиент не подтвердил её объём, в итоге остаётся утверждённая сумма.</div>`;
  const text = removedItem?.unpriced ? 'Услуга удалена из проекта — удаление ждёт подтверждения клиента. Утверждённую сумму восстановить не удалось: верните строку или подтвердите удаление с клиентом'
    : removed ? 'Услуга удалена из проекта — удаление ждёт подтверждения клиента' : known ? 'Изменённый объём ждёт подтверждения клиента' : 'Объём услуги ждёт подтверждения клиента';
  const result = projectScopeApprovalResult(o.id, key);
  const tone = result?.status === 'error' ? '#991b1b' : result?.status === 'ok' ? '#166534' : '#92400e';
  // The amount and the new total shown now go with the click (round 7, blocker 2).
  const shown = `${removed ? 0 : projectScopeServiceAmount(o, key)},${projectScopeNewTotal(o)}`;
  return `<div class="p-3" data-scope-pending="${academyEsc(key)}" style="grid-column:1/-1;color:#92400e">${text}.${manage ? ` <button class="btn-ghost" onclick="projectApproveScope('${o.id}','${jsQuote(key)}','${from ? jsQuote(from) : ''}',${shown})">Записать подтверждение</button>` : ''}${result?.message ? `<div class="text-xs mt-1" data-scope-approval-result="${academyEsc(result.status)}" style="color:${tone}">${academyEsc(result.message)}</div>` : ''}</div>`;
}
function projectStageSave(o, redraw = true) {
  const services = [...new Set(projectStages(o).map(s => s.serviceId))];
  o.serviceSchedules ||= [];
  services.forEach(serviceId => {
    const stages = projectStages(o, serviceId);
    const plan = {id:serviceId,installationAt:stages.map(s => s.startsAt).filter(Boolean).sort()[0] || '',installerIds:[...new Set(stages.flatMap(s => s.installerIds || []))],externalExecutor:stages.some(s => s.contractors?.length)};
    o.serviceSchedules = o.serviceSchedules.filter(s => s.id !== serviceId).concat(plan);
  });
  save(); if (redraw) { preservePositionForNextRender(); render(); }
}
function projectAddStage(oid, key) {
  const o = getOrder(oid); if (!o || !projectCardCanPlan(o) || !projectScopeApproved(o,key)) return;
  if (projectStages(o,key).some(s => s.status === 'done')) return alert('После начисления доли этапов зафиксированы.');
  const group = projectServiceGroups(o).find(g => g.id === key); if (!group) return;
  const plan = projectServiceAssignment(o,group);
  const start = plan.installationAt || new Date().toISOString();
  o.productionStages ||= [];
  o.productionStages.push({id:'stage_' + uid(),serviceId:key,title:'Этап ' + (projectStages(o,key).length + 1),startsAt:start,endsAt:new Date(Date.parse(start)+8*3600000).toISOString(),installerIds:[...(plan.installerIds || [])],responsibleId:plan.installerIds?.[0] || '',contractors:[],laborSharePct:0,status:'planned'});
  const stages=projectStages(o,key); stages.forEach((s,i) => s.laborSharePct=i===stages.length-1 ? 100 - Math.floor(100/stages.length)*(stages.length-1) : Math.floor(100/stages.length));
  projectStageSave(o);
}
function projectEditStage(oid, sid, field, value) {
  const o=getOrder(oid),s=projectStages(o).find(s=>s.id===sid); if (!s || !projectCardCanPlan(o) || s.status==='done') return;
  const stages=projectStages(o,s.serviceId);
  if(field==='laborSharePct') {
    if(stages.some(s=>s.status==='done') || !Number.isFinite(Number(value))) return;
    s.laborSharePct=Math.min(100,Math.max(0,Number(value)));
    const rest=stages.filter(x=>x!==s); if(!rest.length)s.laborSharePct=100;
    else rest.forEach((x,i)=>x.laborSharePct=i===rest.length-1 ? 100-s.laborSharePct-Math.floor((100-s.laborSharePct)/rest.length)*(rest.length-1) : Math.floor((100-s.laborSharePct)/rest.length));
  } else if(field==='startsAt' || field==='endsAt') {
    const date=new Date(value); if(!Number.isFinite(date.getTime()))return;
    s[field]=date.toISOString(); if(field==='startsAt'&&Date.parse(s.endsAt)<=date.getTime())s.endsAt=new Date(date.getTime()+8*3600000).toISOString();
  } else if(field==='title') s.title=String(value).slice(0,160);
  else if(field==='responsibleId') s.responsibleId=value;
  else if(field==='dependsOn') s.dependsOn=value;
  projectStageSave(o,field==='laborSharePct');
}
function projectStageCrew(oid,sid,id,checked) {
  const o=getOrder(oid),s=projectStages(o).find(x=>x.id===sid); if(!s || !projectCardCanPlan(o) || s.status==='done')return;
  s.installerIds=checked ? [...new Set([...s.installerIds,id])] : s.installerIds.filter(x=>x!==id);
  if(!s.installerIds.includes(s.responsibleId))s.responsibleId=s.installerIds[0]||'';
  projectStageSave(o);
}
function projectStageContractor(oid,sid,index,field,value) {
  const o=getOrder(oid),s=projectStages(o).find(x=>x.id===sid); if(!s||!projectCardCanPlan(o)||s.status==='done')return;
  if(field==='add'){s.contractors.push({name:'Подрядчик',amount:0});projectStageSave(o);return;}
  if(field==='remove')s.contractors.splice(index,1);
  else if(s.contractors[index])s.contractors[index][field]=field==='amount'?Math.max(0,Number(value)||0):String(value).slice(0,160);
  projectStageSave(o,field==='remove');
}
function projectDeleteStage(oid,sid) {
  const o=getOrder(oid),s=projectStages(o).find(x=>x.id===sid); if(!s||!projectCardCanPlan(o)||projectStages(o,s.serviceId).some(x=>x.status==='done'))return;
  if(projectStages(o).some(x=>x.dependsOn===sid))return alert('Сначала уберите зависимость от этапа.');
  o.productionStages=projectStages(o).filter(x=>x.id!==sid);
  const stages=projectStages(o,s.serviceId);stages.forEach((x,i)=>x.laborSharePct=i===stages.length-1?100-Math.floor(100/stages.length)*(stages.length-1):Math.floor(100/stages.length));
  projectStageSave(o);
}
async function projectSetStageProgress(oid,sid,status) {
  const o=getOrder(oid),s=projectStages(o).find(x=>x.id===sid),u=currentUser(); if(!s||s.status==='done')return;
  if(!PROJECT_SCHEDULED_STATUSES.includes(o.status)||(!projectCardCanPlan(o)&&!s.installerIds.includes(u?.id)))return;
  if(s.dependsOn&&projectStages(o).find(x=>x.id===s.dependsOn)?.status!=='done')return alert('Сначала завершите предыдущий этап.');
  const previous=s.status;s.status=status;
  if(!await cloudPersistConfirmed())s.status=previous;
  render();
}
function projectStagesHtml(o,key) {
  const stages=projectStages(o,key),manage=projectCardCanPlan(o),money=orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser());
  const approved=projectScopeApproved(o,key);
  if(!approved&&projectCardInProduction(o))return projectScopePendingHtml(o,key);
  if(!stages.length&&!manage)return '';
  return `<section data-production-stages class="p-3" style="min-width:0;grid-column:1/-1"><h4 class="font-bold">Этапы услуги</h4>${stages.map(s=>{
    const edit=manage&&s.status!=='done';const disabled=edit?'':'disabled';
    const call=(field)=>`projectEditStage('${o.id}','${s.id}','${field}',this.value)`;
    return `<div data-stage-id="${s.id}" class="p-3 border rounded-lg mt-2" style="min-width:0"><label style="display:block;min-width:0">Название<input style="width:100%;min-height:44px" value="${academyEsc(s.title)}" onchange="${call('title')}" ${disabled}></label><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:8px"><label style="min-width:0">Начало<input style="width:100%;min-height:44px" type="datetime-local" value="${datetimeLocalValue(s.startsAt)}" onchange="${call('startsAt')}" ${disabled}></label><label style="min-width:0">Окончание<input style="width:100%;min-height:44px" type="datetime-local" value="${datetimeLocalValue(s.endsAt)}" onchange="${call('endsAt')}" ${disabled}></label>${money?`<label style="min-width:0">Доля оплаты, %<input style="width:100%;min-height:44px" type="number" min="0" max="100" value="${s.laborSharePct}" onchange="${call('laborSharePct')}" ${disabled}></label>`:''}</div><div class="flex flex-wrap gap-2 mt-2">${db.users.filter(u=>u.role==='installer'&&u.active!==false).map(u=>`<label><input type="checkbox" ${s.installerIds.includes(u.id)?'checked':''} onchange="projectStageCrew('${o.id}','${s.id}','${u.id}',this.checked)" ${disabled}> ${academyEsc(u.name)}</label>`).join('')}</div><label>Ответственный<select onchange="${call('responsibleId')}" ${disabled}><option value="">Выберите</option>${s.installerIds.map(id=>`<option value="${id}" ${id===s.responsibleId?'selected':''}>${academyEsc(getUser(id)?.name||id)}</option>`).join('')}</select></label><label>После этапа<select onchange="${call('dependsOn')}" ${disabled}><option value="">Без зависимости</option>${projectStages(o).filter(x=>x.id!==s.id).map(x=>`<option value="${x.id}" ${s.dependsOn===x.id?'selected':''}>${academyEsc(x.title)}</option>`).join('')}</select></label>${(s.contractors||[]).map((c,i)=>`<div style="display:flex;flex-wrap:wrap;gap:8px"><label style="flex:1;min-width:0">Подрядчик<input style="width:100%;min-height:44px" value="${academyEsc(c.name)}" onchange="projectStageContractor('${o.id}','${s.id}',${i},'name',this.value)" ${disabled}></label>${money?`<label style="flex:1;min-width:0">Стоимость, $<input style="width:100%;min-height:44px" type="number" min="0" value="${c.amount}" onchange="projectStageContractor('${o.id}','${s.id}',${i},'amount',this.value)" ${disabled}></label>`:''}${edit?`<button class="btn-ghost" onclick="projectStageContractor('${o.id}','${s.id}',${i},'remove','')">Убрать</button>`:''}</div>`).join('')}<div class="flex flex-wrap gap-2 mt-2">${edit?`<button class="btn-ghost" onclick="projectStageContractor('${o.id}','${s.id}',0,'add','')">+ Подрядчик</button><button class="btn-ghost" onclick="projectDeleteStage('${o.id}','${s.id}')">Удалить этап</button>`:''}<span class="tag">${s.status==='done'?'✓ Выполнен':s.status==='in_progress'?'В работе':'Запланирован'}</span>${s.status!=='done'&&PROJECT_SCHEDULED_STATUSES.includes(o.status)&&(manage||s.installerIds.includes(currentUser()?.id))?`<button class="btn-ghost" onclick="projectSetStageProgress('${o.id}','${s.id}','${s.status==='planned'?'in_progress':'done'}')">${s.status==='planned'?'Начать':'Выполнено'}</button>`:''}${s.ownEarnings!==undefined?`<span>Начислено: ${fmtMoney(s.ownEarnings)}</span>`:''}</div></div>`;
  }).join('')}${manage?`<button class="btn-ghost mt-2" onclick="projectAddStage('${o.id}','${jsQuote(key)}')">+ Добавить этап</button>`:''}</section>`;
}


// #577 follow-up (Codex review): a collapsed staged service still shows each stage
// with its status and the same «Начать»/«Выполнено» button as the open card, so a
// worker does not have to expand every service to move a stage.
function projectStagesCompactHtml(o,key) {
  const stages=projectStages(o,key);
  if(!stages.length||(!projectScopeApproved(o,key)&&projectCardInProduction(o)))return '';
  const manage=projectCardCanPlan(o),me=currentUser()?.id,live=PROJECT_SCHEDULED_STATUSES.includes(o.status);
  return `<div class="project-service-progress-inline" data-stages-compact>Этапы${stages.map(s=>`<span class="flex flex-wrap items-center gap-1" data-stage-id="${s.id}"><span class="tag">${academyEsc(s.title)} · ${s.status==='done'?'✓ Выполнен':s.status==='in_progress'?'В работе':'Запланирован'}</span>${s.status!=='done'&&live&&(manage||s.installerIds.includes(me))?`<button class="btn-ghost" onclick="projectSetStageProgress('${o.id}','${s.id}','${s.status==='planned'?'in_progress':'done'}')">${s.status==='planned'?'Начать':'Выполнено'}</button>`:''}</span>`).join('')}</div>`;
}

function orderInstallerPayoutForUser(o, userId) {
  if (projectStages(o).length && getUser(userId)?.payConfig?.type === 'per_sqft') return projectStages(o).reduce((sum,s) => sum + projectStageEmployeeAmount(o,s,userId),0) * installerSeniorFactor(getUser(userId)) + orderInstallerPayoutForUser(projectStageUnstagedOrder(o),userId);
  const historicalUser = getUser(userId);
  if ((typeof historyPayrollProject === 'function' ? historyPayrollProject(o) : o?.quickProjectImportedCompleted === true) && typeof historicalProjectInstallerAccruals === 'function') {
    const historical = historicalProjectInstallerAccruals(o, historicalUser);
    if (historical.length && !(typeof installerServiceShareLines === 'function' && installerServiceShareLines(o, userId).length)) return historical.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  }
  const installerIds = [...new Set((o?.installerIds || []).filter(Boolean))];
  if (!installerIds.includes(userId)) return 0;
  const user = historicalUser;
  const pc = user?.payConfig || {};
  if (pc.type === 'fixed_per_job') return Math.max(0, Number(pc.fixedPerJob) || 0);
  if (pc.type === 'commission') return (typeof managerCommissionAmount === 'function' ? managerCommissionAmount(o, user) : orderRevenue(o) * Math.max(0, Number(pc.commissionPct) || 0) / 100) / installerIds.length;
  if (pc.type !== 'per_sqft') return 0;
  let base = typeof installerServiceShare === 'function' ? installerServiceShare(o, userId) : 0;
  // A stage is a share of its service budget; the visit minimum and the road
  // are paid once, on the project (Owner, 2026-10-30).
  if (o._stageScope) return base * installerSeniorFactor(user);
  const extra = typeof installerVisitExtras === 'function' ? installerVisitExtras(o) : { topUp: 0, travel: { perPerson: 0 } };
  base += extra.topUp / installerIds.length;
  return base * installerSeniorFactor(user) + extra.travel.perPerson;
}

/** Owner, 2026-12-21: the crew's pay for one service typed by the owner («Монтажникам за услугу, $»);
 *  null while it is not typed — then the service pays its quantity × the rate. */
function projectLineManualInstallerPay(line) {
  const value = line?.installerPayManual;
  if (value === undefined || value === null || value === '') return null;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}
/** Owner, 2026-12-20: «если я пишу услуги, за что платим, то они должны отображаться» — a project entered
 *  on the history card pays every service on its own work date, also before the project is closed. */
function historyPayrollProject(o) {
  return o?.quickProjectImportedCompleted === true || o?.quickEntry === true || o?.historyMode === true;
}
/**
 * A completed historical import is a container of independently completed
 * services.  Payroll must follow the completion date and crew of each service,
 * not the latest date copied to the order header when the import is closed.
 * A project still open on the history card pays the services already done: with
 * `payrollNow` a service dated later (planned work) waits for its day.
 */
function historicalProjectInstallerAccruals(o, user, payrollNow) {
  const pc = user?.payConfig || {};
  const historicalLines = typeof projectHistoricalEntryLines === 'function' ? projectHistoricalEntryLines(o) : projectQuickLines(o);
  if (!(typeof historyPayrollProject === 'function' ? historyPayrollProject(o) : o?.quickProjectImportedCompleted === true) || !historicalLines.length || (pc.type === 'fixed_per_job' && o.measurerId === user?.id) || !['per_sqft', 'fixed_per_job'].includes(pc.type)) return [];
  const closedProject = o.quickProjectImportedCompleted === true || (typeof CLOSED_PROJECT_STATUSES !== 'undefined' && CLOSED_PROJECT_STATUSES.includes(o.status));
  const lines = projectLines(o).filter(line => (line.installerIds || []).length);
  const completedLines = lines.map(line => {
    const sourceDates = (line.sources || []).map(source => projectQuickDateValue(source?.endDate)).filter(Boolean).sort();
    const completedOn = sourceDates[sourceDates.length - 1] || '';
    // A broken date such as «T12:00:00.000Z» fell into every pay period (#900, Dec 2026): take the first real date.
    const date = completedOn ? `${completedOn}T12:00:00.000Z` : [line.installationAt, o.installationDoneAt, o.installationAt].find(value => value && !Number.isNaN(new Date(value).getTime())) || '';
    const visitDates = new Set();
    (line.sources || []).forEach(source => {
      const startValue = projectQuickDateValue(source?.startDate) || projectQuickDateValue(source?.endDate);
      const endValue = projectQuickDateValue(source?.endDate) || startValue;
      const start = startValue ? new Date(`${startValue}T12:00:00.000Z`) : null;
      const end = endValue ? new Date(`${endValue}T12:00:00.000Z`) : start;
      if (!start || Number.isNaN(start.getTime()) || !end || Number.isNaN(end.getTime())) return;
      const cursor = new Date(start);
      while (cursor <= end) {
        visitDates.add(cursor.toISOString().slice(0, 10));
        cursor.setUTCDate(cursor.getUTCDate() + 1);
      }
    });
    if (!visitDates.size && date) visitDates.add(String(date).slice(0, 10));
    return { line, date, visitDates: [...visitDates] };
  }).filter(item => {
    if (closedProject) return Boolean(item.date);
    // An open project: its whole planned pay for the project's own figures, only the done work in payroll.
    if (!payrollNow) return true;
    const day = item.date ? new Date(item.date) : null;
    return Boolean(day) && !Number.isNaN(day.getTime()) && day <= payrollNow;
  });
  const userLines = completedLines.filter(item => (item.line.installerIds || []).includes(user.id));
  if (pc.type === 'fixed_per_job') {
    const latest = userLines.sort((a, b) => String(a.date).localeCompare(String(b.date))).at(-1);
    const amount = Math.max(0, Number(pc.fixedPerJob) || 0);
    if (!latest || amount <= 0) return [];
    return [{
      kind: pc.type,
      orderId: o.id,
      orderNumber: o.number,
      accrualId: `historical-fixed:${user.id}`,
      label: `Фикс за проект · $${Number(pc.fixedPerJob) || 0}`,
      amount,
      date: latest.date,
    }];
  }
  const seniorFactor = installerSeniorFactor(user);
  const accruals = userLines.map(({ line, date }) => {
    const crewCount = Math.max(1, new Set(line.installerIds || []).size);
    const amount = Math.max(0, Number(line.installerPay) || 0) / crewCount * seniorFactor;
    return {
      kind: pc.type,
      orderId: o.id,
      orderNumber: o.number,
      accrualId: line.key,
      label: `${line.name} · ${projectLineQtyText(line)}`,
      amount,
      date,
    };
  }).filter(item => item.amount > 0);

  // A historical project may contain services from different weeks or months.
  // The minimum and road belong to each real visit, not to the latest service.
  // Split every line's labor budget across its visit days only for calculating
  // the brigade floor; the line accrual itself still follows completion date.
  const visits = new Map();
  completedLines.forEach(item => {
    if (!item.date && !item.visitDates.length) return;
    const dates = item.visitDates.length ? item.visitDates : [String(item.date).slice(0, 10)];
    dates.forEach(date => {
      if (!visits.has(date)) visits.set(date, { date, crew: new Set(), brigadeBase: 0 });
      const visit = visits.get(date);
      (item.line.installerIds || []).forEach(id => visit.crew.add(id));
      visit.brigadeBase += Math.max(0, Number(item.line.installerPay) || 0) / Math.max(1, dates.length);
    });
  });
  const rules = typeof installerPayRules === 'function' ? installerPayRules() : { minimumPerVisit: 0, travelPerHour: 0 };
  const travel = typeof installerTravel === 'function' ? installerTravel(o) : { paid: false, hours: 0 };
  const travelPerVisit = travel.paid ? Math.max(0, Number(travel.hours) || 0) * Math.max(0, Number(rules.travelPerHour) || 0) : 0;
  visits.forEach(visit => {
    if (!visit.crew.has(user.id)) return;
    const topUp = Math.max(0, Math.max(0, Number(rules.minimumPerVisit) || 0) - visit.brigadeBase);
    const amount = topUp / Math.max(1, visit.crew.size) * seniorFactor + travelPerVisit;
    if (amount <= 0) return;
    accruals.push({
      kind: pc.type,
      orderId: o.id,
      orderNumber: o.number,
      accrualId: `historical-visit:${visit.date}:${user.id}`,
      label: `Выезд · ${visit.date}`,
      amount,
      date: `${visit.date}T12:00:00.000Z`,
    });
  });
  return accruals;
}

// ---------- ГАРАНТИРОВАННЫЙ МИНИМУМ И БОНУС (Owner, 2026-12-03, пункт 10) ----------
// «Гарантированный минимум + сделка: Ренат $5000/мес (~$1154/нед), младший монтажник $4500/мес
// (~$1038/нед); формула мес×12/52. Если сделка за неделю меньше — доплата компании до минимума,
// больше — платим сделку. Ручной бонус владельца, виден в кабинете сотрудника отдельной строкой
// «бонус сверх сделки»».
// A week runs Monday to Sunday and belongs to the period that holds its Sunday, so a month or a
// custom period never counts one week twice. The top-up is accrued once the week is over; while it
// runs, the shortfall is shown as preliminary and is not paid.
function payrollGuaranteedWeekly(user) {
  const pc = user?.payConfig || {};
  if (!['per_sqft', 'fixed_per_job', 'commission'].includes(pc.type)) return 0;
  const monthly = Number(pc.guaranteedMonthly) || 0;
  return monthly > 0 ? Number((monthly * 12 / 52).toFixed(2)) : 0;
}
function payrollWeekMonday(value) {
  const day = new Date(value); day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
  return day;
}
function payrollDayKey(value) {
  const d = new Date(value);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function payrollIsExtraAccrual(accrualId) {
  return /^(bonus|wkmin):/.test(String(accrualId || ''));
}
/** What was already paid against one bonus or one week's top-up. */
function payrollPaidForAccrual(userId, accrualId) {
  return Number((db.payrollPayments || []).filter(p => p.userId === userId).reduce((sum, p) =>
    sum + (Array.isArray(p.allocations) ? p.allocations : []).filter(x => x.accrualId === accrualId).reduce((s, x) => s + (Number(x.amount) || 0), 0), 0).toFixed(2));
}
function payrollWeeklyMinimumItems(user, startDate, endDate, now = new Date()) {
  const weekly = payrollGuaranteedWeekly(user);
  if (!(weekly > 0)) return [];
  const sinceKey = String(user.payConfig.guaranteedSince || '').slice(0, 10);
  const since = /^\d{4}-\d{2}-\d{2}$/.test(sinceKey) ? payrollWeekMonday(`${sinceKey}T12:00:00`) : null;
  const first = payrollWeekMonday(startDate);
  const last = payrollWeekMonday(endDate); last.setDate(last.getDate() + 6); last.setHours(23, 59, 59, 999);
  // Piece pay of every week at once: a copy of the list makes the call skip these extras.
  const piece = {};
  calcUserPayoutForPeriod(user.id, first, last, (db.orders || []).slice()).breakdown.forEach(item => {
    if (!item.date) return;
    const key = payrollDayKey(payrollWeekMonday(item.date));
    piece[key] = (piece[key] || 0) + (Number(item.amount) || 0);
  });
  const items = [];
  const monday = new Date(first);
  for (let guard = 0; monday <= endDate && guard < 600; guard += 1, monday.setDate(monday.getDate() + 7)) {
    const sunday = new Date(monday); sunday.setDate(sunday.getDate() + 6); sunday.setHours(12, 0, 0, 0);
    if (sunday < startDate || sunday > endDate) continue;
    if (since && monday < since) continue;
    const key = payrollDayKey(monday);
    const earned = Number((piece[key] || 0).toFixed(2));
    const shortfall = Number(Math.max(0, weekly - earned).toFixed(2));
    if (!(shortfall > 0)) continue;
    const weekEnd = new Date(sunday); weekEnd.setHours(23, 59, 59, 999);
    const span = `${fmtDate(monday.toISOString())} – ${fmtDate(sunday.toISOString())}`;
    if (weekEnd >= now) {
      items.push({ kind: 'weekly_minimum', orderId: null, accrualId: null, preliminary: true, week: key, amount: 0, pendingAmount: shortfall,
        label: `Неделя ${span} ещё идёт: по сделке ${fmtMoney(earned)}, до минимума ${fmtMoney(weekly)} не хватает ${fmtMoney(shortfall)} — доплата начислится после воскресенья`,
        date: sunday.toISOString() });
      continue;
    }
    items.push({ kind: 'weekly_minimum', orderId: null, accrualId: `wkmin:${user.id}:${key}`, week: key, amount: shortfall, earned,
      label: `Доплата до гарантированного минимума ${fmtMoney(weekly)}/нед (${span}): по сделке ${fmtMoney(earned)}`,
      date: sunday.toISOString() });
  }
  return items;
}
function payrollBonusItems(user, startDate, endDate) {
  return (db.payrollBonuses || []).filter(b => b && b.userId === user.id && Number(b.amount) > 0).map(b => {
    const at = new Date(`${String(b.date || '').slice(0, 10)}T12:00:00`);
    return { b, at };
  }).filter(({ at }) => !Number.isNaN(at.getTime()) && at >= startDate && at <= endDate).map(({ b, at }) => ({
    kind: 'bonus', orderId: null, accrualId: `bonus:${b.id}`, bonusId: b.id, amount: Number(Number(b.amount).toFixed(2)),
    label: `Бонус${b.note ? `: ${b.note}` : ''}`, date: at.toISOString(), weekStart: b.weekStart || '',
  }));
}
/** Adds the week's top-up to the guaranteed minimum and the owner's bonuses to a payout. */
function payrollAddExtras(user, startDate, endDate, orders, result) {
  // Only the whole-company count has them: a call for one project or a copy of the list does not.
  if (!user || orders !== db.orders) return result;
  const extras = [...payrollWeeklyMinimumItems(user, startDate, endDate), ...payrollBonusItems(user, startDate, endDate)];
  if (!extras.length) return result;
  extras.forEach(item => { if (item.accrualId) item.paid = payrollPaidForAccrual(user.id, item.accrualId) >= item.amount - 0.005; });
  const total = Number(((Number(result.total) || 0) + extras.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)).toFixed(2));
  return { total, breakdown: [...(result.breakdown || []), ...extras] };
}
function openPayrollBonus(userId, fromCard = false) {
  if (currentUser()?.role !== 'owner') return alert('Бонус назначает только владелец.');
  const user = getUser(userId);
  if (!user) return;
  const week = state.payrollRange?.startYmd && state.payrollRange?.endYmd
    ? state.payrollRange
    : (typeof payrollPeriodBounds === 'function' ? payrollPeriodBounds('week', 0) : { startYmd: '', endYmd: payrollDayKey(new Date()) });
  state.modal = `
  <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content p-6" style="max-width:26rem" data-payroll-bonus="${user.id}">
      <h3 class="font-semibold text-lg mb-1">🎁 Бонус: ${academyEsc(user.name)}</h3>
      <p class="text-xs text-gray-500 mb-3">Бонус вносится вручную за неделю ${academyEsc(week.startYmd || '')} — ${academyEsc(week.endYmd || '')}. В ведомости он стоит отдельной строкой. Автоматического бонуса нет.</p>
      <label>Сумма ($)</label><input id="payroll-bonus-amount" type="number" min="0" step="1">
      <input id="payroll-bonus-date" type="hidden" value="${academyEsc(week.endYmd || payrollDayKey(new Date()))}">
      <label class="mt-2">Комментарий</label><input id="payroll-bonus-note" type="text" placeholder="за что бонус">
      <div class="flex gap-2 mt-5 justify-end">
        <button class="btn-ghost" onclick="closeModal()">${T('cancel')}</button>
        <button class="btn-primary" onclick="savePayrollBonus('${user.id}', ${fromCard ? 'true' : 'false'})">${T('save')}</button>
      </div>
    </div>
  </div>`;
  render();
}
function savePayrollBonus(userId, fromCard = false) {
  if (currentUser()?.role !== 'owner') return;
  const amount = Number(Number(document.getElementById('payroll-bonus-amount')?.value).toFixed(2));
  const date = String(document.getElementById('payroll-bonus-date')?.value || '').slice(0, 10);
  const note = String(document.getElementById('payroll-bonus-note')?.value || '').trim().slice(0, 200);
  if (!(amount > 0)) return alert('Укажите сумму бонуса.');
  if (!note) return alert('Напишите комментарий к бонусу.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return alert('Укажите неделю бонуса.');
  const weekStart = state.payrollRange?.startYmd || date;
  db.payrollBonuses = db.payrollBonuses || [];
  db.payrollBonuses.push({ id: 'bonus_' + uid(), userId, amount, date, weekStart, note, createdBy: state.currentUserId, createdAt: new Date().toISOString() });
  save(); closeModal();
  if (fromCard) return openEmployeeCard(userId, state.employeeCard?.mode, state.employeeCard?.shift);
  render();
}
function payrollRemoveBonus(bonusId, fromCard = false) {
  if (currentUser()?.role !== 'owner') return;
  const bonus = (db.payrollBonuses || []).find(b => b.id === bonusId);
  if (!bonus) return;
  if (payrollPaidForAccrual(bonus.userId, `bonus:${bonus.id}`) > 0) return alert('Этот бонус уже выплачен — убрать его нельзя.');
  if (!confirm(`Убрать бонус ${fmtMoney(bonus.amount)}?`)) return;
  db.payrollBonuses = db.payrollBonuses.filter(b => b.id !== bonusId);
  save();
  if (fromCard) return openEmployeeCard(bonus.userId, state.employeeCard?.mode, state.employeeCard?.shift);
  render();
}

// The employee's own cabinet: the week's minimum and the owner's bonuses, each on its own line.
// The cabinet counts the piece pay the specialist already sees here (their share of each finished
// installation); the owner's «Зарплата» is what is paid.
function installerPayExtras(user, now = new Date(), weeksBack = 8) {
  const weekly = payrollGuaranteedWeekly(user);
  const bonuses = (db.payrollBonuses || []).filter(b => b && b.userId === user.id && Number(b.amount) > 0)
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const weeks = [];
  if (weekly > 0) {
    const sinceKey = String(user.payConfig?.guaranteedSince || '').slice(0, 10);
    const since = /^\d{4}-\d{2}-\d{2}$/.test(sinceKey) ? payrollWeekMonday(`${sinceKey}T12:00:00`) : null;
    const done = (typeof installerVisibleOrders === 'function' ? installerVisibleOrders(user.id) : []).filter(o => o.installationDoneAt);
    const monday = payrollWeekMonday(now);
    for (let i = 0; i <= weeksBack; i += 1) {
      if (since && monday < since) break;
      const sunday = new Date(monday); sunday.setDate(sunday.getDate() + 6); sunday.setHours(23, 59, 59, 999);
      const piece = Number(done.filter(o => { const at = new Date(o.installationDoneAt); return at >= monday && at <= sunday; })
        .reduce((sum, o) => sum + (Number(orderInstallerPayoutPerPerson(o, user.id)) || 0), 0).toFixed(2));
      weeks.push({ monday: new Date(monday), sunday, piece, topUp: Number(Math.max(0, weekly - piece).toFixed(2)), finished: sunday < now });
      monday.setDate(monday.getDate() - 7);
    }
  }
  return { weekly, monthly: Number(user.payConfig?.guaranteedMonthly) || 0, weeks, bonuses };
}
function installerBonusThisMonth(user, now = new Date()) {
  const key = payrollDayKey(now).slice(0, 7);
  return (db.payrollBonuses || []).filter(b => b && b.userId === user.id && String(b.date || '').slice(0, 7) === key)
    .reduce((sum, b) => sum + (Number(b.amount) || 0), 0);
}
function renderInstallerPayExtras(user) {
  const x = installerPayExtras(user);
  if (!(x.weekly > 0) && !x.bonuses.length) return '';
  const span = w => `${fmtDate(w.monday.toISOString())} – ${fmtDate(w.sunday.toISOString())}`;
  return `
  <div class="card mb-6" data-installer-pay-extras>
    <h3 class="font-semibold">🛡 Гарантированный минимум и бонусы</h3>
    ${x.weekly > 0 ? `
      <p class="text-sm text-gray-600 mt-1">Ваш минимум — <b>${fmtMoney(x.weekly)} в неделю</b> (${fmtMoney(x.monthly)} в месяц × 12 / 52). Если по сделке за неделю (пн–вс) вышло меньше, компания доплачивает до минимума; если больше — платится сделка.</p>
      <table class="w-full text-sm mt-2"><thead><tr class="text-xs text-gray-500"><th class="text-left p-1">Неделя</th><th class="text-right p-1">По сделке</th><th class="text-right p-1">Доплата до минимума</th></tr></thead><tbody>
        ${x.weeks.map(w => `<tr class="border-t"><td class="p-1.5 text-xs">${span(w)}${w.finished ? '' : ' · идёт'}</td><td class="p-1.5 text-right">${fmtMoney(w.piece)}</td><td class="p-1.5 text-right ${w.topUp > 0 ? 'font-semibold text-emerald-700' : 'text-gray-500'}">${w.topUp > 0 ? `${w.finished ? '' : 'пока '}${fmtMoney(w.topUp)}` : 'сделка выше минимума'}</td></tr>`).join('')}
      </tbody></table>` : ''}
    ${x.bonuses.length ? `
      <h4 class="font-semibold mt-4 mb-1">Бонус сверх сделки</h4>
      <table class="w-full text-sm"><tbody>
        ${x.bonuses.map(b => `<tr class="border-t"><td class="p-1.5 text-xs">${fmtDate(`${String(b.date).slice(0, 10)}T12:00:00`)}</td><td class="p-1.5">Бонус сверх сделки${b.note ? ` · ${academyEsc(b.note)}` : ''}</td><td class="p-1.5 text-right font-semibold text-emerald-700">${fmtMoney(b.amount)}</td></tr>`).join('')}
      </tbody></table>` : ''}
  </div>`;
}

// ---------- ЗАРПЛАТА МЕНЕДЖЕРА: ОКЛАД, ПРОЦЕНТ ОТ ВАЛОВОЙ ПРИБЫЛИ, ПЛАН ПРОДАЖ ----------
// Owner, 2026-12-18 (про Данила): «оклад у него $2000, и 5% от валовой прибыли… И план у него
// счётчик… просто нужно математику, чтобы он видел свою зарплату». План — $50,000 продаж в месяц.
// Each manager has his own terms: base salary a month, a percent, what the percent is taken from
// (the project price or its gross profit) and a monthly sales plan.
function managerCommissionBase(user) {
  return user?.payConfig?.commissionBase === 'gross' ? 'gross' : 'revenue';
}
function managerCommissionPct(user) {
  const pc = user?.payConfig || {};
  return pc.type === 'commission' ? Math.max(0, Number(pc.commissionPct) || 0) : 0;
}
function managerBaseSalary(user) {
  const pc = user?.payConfig || {};
  return pc.type === 'commission' ? Math.max(0, Number(pc.baseSalary) || 0) : 0;
}
function managerSalesPlan(user) {
  return Math.max(0, Number(user?.payConfig?.salesPlan) || 0);
}
/** Gross profit a manager's percent is taken from: the project price minus its direct costs. */
function orderGrossProfitForCommission(o) {
  // A project entered in the completed-projects card is paid from the same «Валовая прибыль» the card shows.
  if (typeof projectIsHistory === 'function' && projectIsHistory(o) && typeof historyEconomics === 'function') {
    try { return Number(historyEconomics(o).gross) || 0; } catch (error) { /* falls back to the project cost below */ }
  }
  const part = fn => { try { return typeof fn === 'function' ? Number(fn(o)) || 0 : 0; } catch (error) { return 0; } };
  const cost = [orderFilmCost, orderInstallerPayout, orderGasExpense, orderConsumablesExpense, orderExtraServicesCost, orderManualExpensesTotal]
    .reduce((sum, fn) => sum + part(fn), 0);
  return (Number(orderRevenue(o)) || 0) - cost;
}
function managerCommissionAmount(o, user, gross) {
  const pct = managerCommissionPct(user);
  if (!(pct > 0)) return 0;
  if (managerCommissionBase(user) === 'gross') {
    const base = gross === undefined || gross === null ? orderGrossProfitForCommission(o) : Number(gross) || 0;
    // A project at a loss pays no percent; it never takes money back from the manager.
    return Math.round(Math.max(0, base) * pct) / 100;
  }
  return (Number(orderRevenue(o)) || 0) * pct / 100;
}
function managerCommissionLabel(o, user, gross) {
  const pct = managerCommissionPct(user);
  if (managerCommissionBase(user) === 'gross') {
    const base = gross === undefined || gross === null ? orderGrossProfitForCommission(o) : Number(gross) || 0;
    return `${pct}% от валовой прибыли ${fmtMoney(base)} · проект ${fmtMoney(orderRevenue(o))}`;
  }
  return `${pct}% от ${fmtMoney(orderRevenue(o))}`;
}
/** «Оклад $2,000 / мес + 5% от валовой прибыли · план $50,000» */
function managerPayTermsText(user) {
  const pct = managerCommissionPct(user);
  const parts = [];
  if (managerBaseSalary(user) > 0) parts.push(`Оклад ${fmtMoney(managerBaseSalary(user))} / мес`);
  parts.push(`${pct}% ${managerCommissionBase(user) === 'gross' ? 'от валовой прибыли' : 'от выручки'} проекта`);
  const plan = managerSalesPlan(user);
  return parts.join(' + ') + (plan > 0 ? ` · план ${fmtMoney(plan)} / мес` : '');
}
/** Sales plan of the month that holds `day`: paid projects of this manager against his plan. */
function managerPlanProgress(user, day = new Date(), orders = db.orders) {
  const at = new Date(day);
  const start = new Date(at.getFullYear(), at.getMonth(), 1);
  const end = new Date(at.getFullYear(), at.getMonth() + 1, 0, 23, 59, 59, 999);
  let sold = 0, projects = 0, gross = 0;
  (orders || []).forEach(o => {
    if (!o || o.managerId !== user?.id || !o.paidAt) return;
    const paid = new Date(o.paidAt);
    if (!(paid >= start && paid <= end)) return;
    sold += Number(orderRevenue(o)) || 0;
    gross += orderGrossProfitForCommission(o);
    projects += 1;
  });
  const plan = managerSalesPlan(user);
  return { start, end, plan, sold, gross, projects, pct: plan > 0 ? sold / plan : 0, left: Math.max(0, plan - sold) };
}
/** What a manager sees in «Зарплата» and on his home screen: the terms, the plan counter and the sum. */
function managerPayStatementHtml(user, start, end, breakdown) {
  const pc = user?.payConfig || {};
  if (pc.type !== 'commission') return '';
  const items = Array.isArray(breakdown) ? breakdown : calcUserPayoutForPeriod(user.id, start, end).breakdown || [];
  const sum = list => list.reduce((total, item) => total + (Number(item.amount) || 0), 0);
  const salary = sum(items.filter(item => item.kind === 'salary'));
  const commission = sum(items.filter(item => item.kind === 'commission'));
  const other = sum(items.filter(item => !['salary', 'commission'].includes(item.kind)));
  const plan = managerPlanProgress(user, end);
  const month = plan.start.toLocaleDateString('ru-RU', { month: 'long' });
  const pctText = `${Math.round(plan.pct * 100)}%`;
  const math = [
    salary > 0 ? `оклад ${fmtMoney(salary)}` : '',
    `${managerCommissionPct(user)}% ${managerCommissionBase(user) === 'gross' ? 'от валовой прибыли' : 'от выручки'} ${fmtMoney(commission)}`,
    other > 0 ? `бонусы ${fmtMoney(other)}` : '',
  ].filter(Boolean).join(' + ');
  return `<div class="mgr-pay" data-manager-pay="${academyEsc(user.id)}">
    <div class="mgr-pay-terms">${academyEsc(managerPayTermsText(user))}</div>
    ${plan.plan > 0 ? `<div class="mgr-plan" data-manager-plan>
      <div class="mgr-plan-head"><span>План на ${academyEsc(month)}</span><b>${fmtMoney(plan.sold)} из ${fmtMoney(plan.plan)} · ${pctText}</b></div>
      <div class="mgr-plan-track"><i style="width:${Math.min(100, Math.round(plan.pct * 100))}%"></i></div>
      <div class="mgr-plan-foot">${plan.left > 0 ? `Осталось продать ${fmtMoney(plan.left)}` : 'План выполнен'} · ${plan.projects} оплаченных проектов · валовая прибыль ${fmtMoney(plan.gross)}</div>
    </div>` : ''}
    <div class="mgr-pay-math">За период: ${academyEsc(math)} = <b>${fmtMoney(salary + commission + other)}</b></div>
  </div>`;
}
/** Owner, 2026-12-18: «в кабинете монтажника — каждая строка проекта». The installer's own list of what
 *  the CRM accrued him this month: project, service with its sq ft or zones, amount, paid or not. */
function installerAccrualStatementHtml(user, day = new Date()) {
  if (!user?.id) return '';
  const at = new Date(day);
  const start = new Date(at.getFullYear(), at.getMonth(), 1);
  const end = new Date(at.getFullYear(), at.getMonth() + 1, 0, 23, 59, 59, 999);
  const items = (calcUserPayoutForPeriod(user.id, start, end).breakdown || []).filter(item => !item.preliminary && Number(item.amount) > 0);
  if (!items.length) return '';
  const total = items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const month = start.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  return `<div class="card" data-installer-accruals><h3 class="font-semibold mb-1">Начислено в CRM за ${academyEsc(month)}: ${fmtMoney(total)}</h3>
    <p class="text-xs text-gray-500 mb-2">Каждая строка — проект и услуга, которую вы делали. Цена клиента скрыта.</p>
    ${items.map(item => `<div class="border-t py-2 flex justify-between gap-3"><div><div class="font-semibold">${academyEsc(item.label || '')}</div><div class="text-xs text-gray-500">${academyEsc(item.orderNumber || (item.kind === 'bonus' ? 'Бонус' : item.kind === 'weekly_minimum' ? 'Доплата до минимума' : ''))}${item.date ? ` · ${academyEsc(fmtDate(item.date))}` : ''}</div></div><div class="text-right"><div class="font-bold text-emerald-700">${fmtMoney(item.amount)}</div><div class="text-xs text-gray-500">${item.paid ? 'Выплачено' : 'К выплате'}</div></div></div>`).join('')}
  </div>`;
}
/** The first value that is a real date. «T12:00:00.000Z» or garbage is not a date: comparing an
 *  Invalid Date with a period is always false, so it used to land in every week (Owner, 2026-12-20). */
function payrollDateValue(...values) {
  for (const value of values) {
    if (!value) continue;
    const date = new Date(value);
    if (!Number.isNaN(date.getTime())) return typeof value === 'string' ? value : date.toISOString();
  }
  return '';
}
/** Work marked done keeps counting when its own date is broken: the next real date of that work is used. */
function payrollDoneDate(doneAt, ...fallbacks) {
  return doneAt ? payrollDateValue(doneAt, ...fallbacks) : '';
}
/** Projects of this employee marked done with no real date anywhere: they fall into no pay period,
 *  so the owner sees them and puts the date in the project. */
function payrollUndatedWork(userId, orders = db.orders || []) {
  return (orders || []).filter(o => {
    if (!o || ['cancelled', 'lost'].includes(o.status)) return false;
    const userLines = projectLines(o).filter(line => (line.installerIds || []).includes(userId));
    if (!(o.installerIds || []).includes(userId) && !userLines.length) return false;
    // A project closed from history without work dates keeps both done fields empty: it is still done work (review of PR #853).
    if (o.quickProjectImportedCompleted === true) {
      const lineDates = userLines.flatMap(line => [...(line.sources || []).map(source => source?.endDate), line.installationAt]);
      return !payrollDateValue(...lineDates, o.installationDoneAt, o.installationAt);
    }
    return Boolean(o.installationDoneAt || o.actSignedAt)
      && !payrollDoneDate(o.installationDoneAt || o.actSignedAt, o.installationDoneAt, o.actSignedAt, o.installationAt);
  });
}
function payrollUndatedWorkHtml(userId) {
  const list = payrollUndatedWork(userId);
  if (!list.length) return '';
  return `<div class="text-xs text-amber-800 bg-amber-50 rounded-lg p-2 mb-2" data-payroll-undated>⚠ Нет даты выполнения, поэтому не попадает ни в одну неделю: ${list.map(o => `<a class="text-blue-600 underline cursor-pointer" onclick="openOrder('${o.id}')">${academyEsc(o.number || o.id)}</a>`).join(', ')}. Поставьте дату в проекте.</div>`;
}
/** What the installer's line was paid for when the project has no measured sq ft (services, stages, minimum). */
function payrollWorkLabel(o) {
  const area = typeof orderActualAreaSqft === 'function' ? orderActualAreaSqft(o) : 0;
  if (area > 0) return `${area.toFixed(1)} sqft × ставки`;
  const names = [...new Set((typeof projectLines === 'function' ? projectLines(o) : []).map(line => String(line.name || '').trim()).filter(Boolean))];
  return names.length ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` и ещё ${names.length - 3}` : '') : 'Работы по проекту';
}
function calcUserPayoutForPeriod(userId, startDate, endDate, orders = db.orders) {
  const u = getUser(userId);
  if (!u || !u.payConfig) return { total: 0, breakdown: [] };
  const pc = u.payConfig;
  const breakdown = [];
  let total = 0;
  // Owner, 2026-12-20: a broken date («T12:00:00.000Z») compared with a period is never «outside»
  // it, so old work landed in every week. Only a real date counts; work marked done with a
  // broken date falls back to the next real date of that work.
  const realDate = (...values) => { for (const value of values) { if (!value) continue; const date = new Date(value); if (!Number.isNaN(date.getTime())) return typeof value === 'string' ? value : date.toISOString(); } return ''; };
  const doneDate = (doneAt, ...fallbacks) => (doneAt ? realDate(doneAt, ...fallbacks) : '');
  const inPeriod = value => { const date = new Date(value); return !Number.isNaN(date.getTime()) && date >= startDate && date <= endDate; };
  if (pc.type === 'salary') {
    const accruals = payrollSalaryAccruals(u, startDate, endDate);
    total = Number(accruals.reduce((sum, x) => sum + x.amount, 0).toFixed(2));
    breakdown.push({ kind: 'salary', label: 'Оклад за выбранные дни', amount: total });
    return typeof payrollAddExtras === 'function' ? payrollAddExtras(u, startDate, endDate, orders, { total, breakdown }) : { total, breakdown };
  }
  // Owner, 2026-12-18: a manager on a percent may also have a base salary, accrued day by day like any salary.
  if (pc.type === 'commission' && managerBaseSalary(u) > 0 && orders === db.orders) {
    const base = Number(payrollSalaryAccruals(u, startDate, endDate).reduce((sum, x) => sum + x.amount, 0).toFixed(2));
    if (base > 0) {
      breakdown.push({ kind: 'salary', label: `Оклад ${fmtMoney(managerBaseSalary(u))} / мес за выбранные дни`, amount: base });
      total += base;
    }
  }
  // Commission / per-sqft / fixed-per-job — based on orders in period
  orders.forEach(original => {
    let o = original;
    if (pc.type === 'per_sqft' && projectStages(o).length) {
      projectStages(o).filter(s => s.status === 'done' && (s.installerIds || []).includes(userId) && inPeriod(s.doneAt)).forEach(s => {
        const amount = projectStageEmployeeAmount(o,s,userId);
        if (amount > 0) { breakdown.push({kind:'per_sqft',orderId:o.id,orderNumber:o.number,stageId:s.id,label:s.title,amount,date:s.doneAt}); total += amount; }
      });
      o = projectStageUnstagedOrder(o);
    }
    const historicalAccruals = typeof historicalProjectInstallerAccruals === 'function' ? historicalProjectInstallerAccruals(o, u, new Date()) : [];
    if (historicalAccruals.length) {
      historicalAccruals.forEach(item => {
        if (!inPeriod(item.date)) return;
        const paid = (original.payouts || []).filter(p => p.userId === u.id && p.paid && (p.accrualId || null) === item.accrualId).reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
        breakdown.push({ ...item, paid: paid >= item.amount });
        total += item.amount;
      });
      return;
    }
    let trigger, dateField;
    if (pc.type === 'commission') { trigger = (u.id === o.managerId); dateField = realDate(o.paidAt); }
    else if (pc.type === 'per_sqft') { trigger = (o.installerIds||[]).includes(u.id); dateField = doneDate(o.installationDoneAt, o.actSignedAt, o.installationAt); }
    else if (pc.type === 'fixed_per_job') {
      // Assignment is the source of truth: the owner may also perform a survey
      // without creating a duplicate employee card with the measurer role.
      // Owner, 2026-12-10: paid for a measurement made on site, not for sizes the manager typed from the client's words.
      if (u.id === o.measurerId) { dateField = typeof orderMeasurerSurveyAt === 'function' ? orderMeasurerSurveyAt(o) : o.measurementDoneAt; trigger = Boolean(dateField); }
      else { trigger = (o.installerIds||[]).includes(u.id); dateField = doneDate(o.installationDoneAt, o.actSignedAt, o.installationAt); }
    } else return;
    if (!trigger || !dateField) return;
    if (!inPeriod(dateField)) return;
    let amount = 0, label = '';
    if (pc.type === 'commission') {
      const gross = managerCommissionBase(u) === 'gross' ? orderGrossProfitForCommission(o) : null;
      amount = managerCommissionAmount(o, u, gross);
      label = managerCommissionLabel(o, u, gross);
    } else if (pc.type === 'per_sqft') {
      const installersCount = (o.installerIds||[]).length || 1;
      amount = orderInstallerPayoutForUser(o, u.id);
      const extra = typeof installerVisitExtras === 'function' ? installerVisitExtras(o) : { topUp: 0, travel: { perPerson: 0 } };
      const k = typeof installerComplexityFactor === 'function' ? installerComplexityFactor(o) : 1;
      label = `${typeof payrollWorkLabel === 'function' ? payrollWorkLabel(o) : `${orderActualAreaSqft(o).toFixed(1)} sqft × ставки`}${k !== 1 ? ' ×' + k : ''}${installersCount>1?' ÷'+installersCount:''}${extra.topUp > 0 ? ' · минимум за выезд' : ''}${extra.travel.perPerson > 0 ? ` · дорога ${extra.travel.hours} ч × ${extra.travel.trips}` : ''}`;
    } else if (pc.type === 'fixed_per_job') {
      amount = pc.fixedPerJob || 0;
      label = `Фикс $${pc.fixedPerJob}`;
    }
    if (amount > 0) {
      const isPaid = (o.payouts || []).filter(p => p.userId === u.id && p.paid).reduce((sum, p) => sum + (Number(p.amount) || 0), 0) >= amount;
      breakdown.push({ kind: pc.type, orderId: o.id, orderNumber: o.number, label, amount, date: dateField, paid: isPaid });
      total += amount;
    }
  });
  return typeof payrollAddExtras === 'function' ? payrollAddExtras(u, startDate, endDate, orders, { total, breakdown }) : { total, breakdown };
}

function markPayoutPaid(userId, startISO, endISO) {
  const u = getUser(userId);
  const start = new Date(startISO), end = new Date(endISO);
  const calc = calcUserPayoutForPeriod(userId, start, end);
  const amountDue = Math.max(0, calc.total - payrollPaidForPeriod(userId, start, end));
  if (amountDue <= 0) return alert('За выбранный период всё уже выплачено.');
  if (!confirm(`Подтвердить выплату ${fmtMoney(amountDue)} для ${u.name}?\n\nВ хронологию каждого заказа добавится запись.`)) return;
  const paymentBatchId = 'pay_' + uid();
  const paidAt = new Date().toISOString();
  db.payrollPayments = db.payrollPayments || [];
  const allocations = calc.breakdown.flatMap(b => {
    if (b.kind === 'salary' && !b.orderId) {
      return payrollSalaryAccruals(u, start, end).map(x => {
        const first = new Date(x.date), last = new Date(x.date); last.setHours(23, 59, 59, 999);
        return { ...x, amount: Number(Math.max(0, x.amount - payrollPaidForPeriod(userId, first, last, { skipExtras: true })).toFixed(2)) };
      });
    }
    // A bonus or a week's top-up to the minimum has no project: what is paid is counted by its own id.
    if (!b.orderId && b.accrualId) {
      return { stageId: null, accrualId: b.accrualId, orderId: null, kind: b.kind, amount: Number(Math.max(0, b.amount - payrollPaidForAccrual(userId, b.accrualId)).toFixed(2)), date: b.date || null, periodStart: startISO, periodEnd: endISO };
    }
    const alreadyPaid = b.orderId ? (getOrder(b.orderId)?.payouts || []).filter(p => p.userId === userId && p.paid && (p.stageId || null) === (b.stageId || null) && (p.accrualId || null) === (b.accrualId || null)).reduce((sum, p) => sum + (Number(p.amount) || 0), 0) : payrollPaidForPeriod(userId, start, end);
    return { stageId: b.stageId || null, accrualId: b.accrualId || null, orderId: b.orderId || null, kind: b.kind, amount: Math.max(0, b.amount - alreadyPaid), date: b.date || null, periodStart: startISO, periodEnd: endISO };
  }).filter(x => x.amount > 0);
  if (Math.abs(allocations.reduce((sum, x) => sum + x.amount, 0) - amountDue) > 0.01) {
    return alert('Выплата не записана: исторические суммы не совпадают с начислениями. Сверьте выплаты сотрудника.');
  }
  db.payrollPayments.push({
    id: paymentBatchId, userId, amount: amountDue, paidAt,
    periodStart: startISO, periodEnd: endISO,
    allocations,
    createdBy: state.currentUserId,
  });
  calc.breakdown.forEach(b => {
    if (!b.orderId) return;
    const allocation = allocations.find(x => x.orderId === b.orderId && (x.stageId || null) === (b.stageId || null) && (x.accrualId || null) === (b.accrualId || null));
    if (!allocation) return;
    const o = getOrder(b.orderId);
    if (!o) return;
    o.payouts = o.payouts || [];
    o.payouts.push({
      id: uid(), userId, stageId: b.stageId || null, accrualId: b.accrualId || null, amount: allocation.amount, accruedAt: b.date,
      type: b.kind, label: b.label,
      paid: true, paidAt, paymentBatchId,
    });
    o.timeline = o.timeline || [];
    o.timeline.push({ at: new Date().toISOString(), key: 'payout_paid', by: state.currentUserId, note: `Выплачено ${u.name}: ${fmtMoney(allocation.amount)} (${b.label})` });
  });
  save();
  alert(`Выплачено ${fmtMoney(amountDue)} → ${u.name}`);
  render();
}

function projectServiceProgressCell(o, line, user = currentUser()) {
  if (projectStages(o,line.key).length) return projectStagesHtml(o,line.key);
  const entry = projectServiceProgress(o, line.key);
  const chip = entry.status === 'done'
    ? `<span class="tag bg-emerald-50 text-emerald-700">✓ выполнена${entry.doneAt ? ` ${fmtDate(entry.doneAt)}` : ''}</span>`
    : entry.status === 'in_progress' ? '<span class="tag bg-blue-50 text-blue-700">в работе</span>' : '<span class="tag">запланирована</span>';
  if (!projectCanMarkService(o, line, user)) return chip;
  const manager = orderUserCanManage(user) && orderUserCanSeeMoney(o, user);
  const act = (status, label) => `<button class="btn-ghost text-xs" onclick="projectSetServiceProgress('${o.id}','${jsQuote(line.key)}','${status}')">${label}</button>`;
  return `${chip}<div class="flex flex-wrap gap-1 mt-1">${entry.status === 'planned' ? act('in_progress', 'Начать') : ''}${entry.status !== 'done' ? act('done', 'Выполнено') : manager ? act('in_progress', 'Вернуть в работу') : ''}</div>`;
}

function projectSetServiceProgress(oid, key, status) {
  if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return; // Owner, 2026-11-22: closed project needs the owner's approval.
  const o = getOrder(oid);
  if (projectStages(o,key).length) return alert('Отметьте выполнение каждого этапа услуги.');
  const user = currentUser();
  const line = projectLines(o).find(item => item.key === key);
  if (!SERVICE_PROGRESS_LABELS[status] || !projectCanMarkService(o, line, user)) return;
  // Reopening a done service is the manager's call.
  if (projectServiceProgress(o, key).status === 'done' && status !== 'done' && !(orderUserCanManage(user) && orderUserCanSeeMoney(o, user))) return;
  // Same check as the base CRM: no photo or a future date asks first (Owner, 2026-10-23).
  if (status === 'done' && projectServiceProgress(o, key).status !== 'done' && typeof projectConfirmServicesDone === 'function' && !projectConfirmServicesDone(o, [line])) return;
  projectWriteServiceProgress(o, line, status, user);
  save();
  projectSyncStatusFromServices(o);
  preservePositionForNextRender(); render();
}

function projectLineDirectionInfo(line) {
  const offering = serviceOffering(line?.offeringId);
  const category = offering?.direction || serviceOfferingDirection(line?.direction || 'solar_film');
  const service = ORDER_PRIMARY_SERVICES.find(item => canonicalCatalogCategory(item.catalogCategory) === category)
    || primaryServiceInfo(line?.direction || 'solar_film');
  return { key: service.id, category, icon: service.icon, title: service.title, short: service.short };
}
function projectDirectionKeyFromScope(scope, offeringId = '') {
  return projectLineDirectionInfo({ direction: scope, offeringId }).key;
}
function projectDirectionExcluded(o, directionKey) {
  return (o.excludedProjectDirections || []).includes(directionKey);
}
function projectIncludedDirectionOrder(o) {
  if (!o || !o.excludedProjectDirections?.length) return o;
  const keep = (scope, offeringId = '') => !projectDirectionExcluded(o, projectDirectionKeyFromScope(scope || o.serviceType, offeringId));
  return {
    ...o,
    measurements: { ...o.measurements, rooms: (o.measurements?.rooms || []).map(room => ({ ...room, windows: (room.windows || []).filter(win => keep(win.measureScope, win.offeringId)) })) },
    extraServices: (o.extraServices || []).filter(line => keep(line.serviceType, line.offeringId)),
    offeringIds: (o.offeringIds || []).filter(id => keep(offeringServiceType(serviceOffering(id)), id)),
    serviceTypes: (o.serviceTypes || []).filter(scope => keep(scope)),
  };
}
function projectToggleDirectionIncluded(oid, directionKey, included) {
  const o=getOrder(oid);if(!o||!orderUserCanManage(currentUser())||CLOSED_PROJECT_STATUSES.includes(o.status))return;
  const values=new Set(o.excludedProjectDirections||[]);
  if(included)values.delete(directionKey);else values.add(directionKey);
  o.excludedProjectDirections=[...values];
  projectEstimateMarkChanged(o,`${included?'Возвращено в расчёт':'Исключено из расчёта'} направление «${primaryServiceInfo(directionKey).title}»`);
  save();preservePositionForNextRender();render();
}
function projectDirectionGroups(o, lines = projectLines(o), pending = projectPendingSizedServices(o)) {
  const groups = new Map();
  const ensure = info => {
    if (!groups.has(info.key)) groups.set(info.key, { ...info, lines: [], pending: [] });
    return groups.get(info.key);
  };
  lines.forEach(line => ensure(projectLineDirectionInfo(line)).lines.push(line));
  pending.forEach(offering => ensure(projectLineDirectionInfo({ offeringId: offering.id, direction: offeringServiceType(offering) })).pending.push(offering));
  return [...groups.values()];
}
function projectDirectionExpenseTotals(o, directionKey, lineKeys = []) {
  const expenses = (o.extraExpenses || []).filter(expense => expense.direction === directionKey || (expense.serviceId && lineKeys.includes(expense.serviceId)));
  return {
    planned: expenses.reduce((sum, expense) => sum + (Number(expense.plannedAmount ?? expense.amount) || 0), 0),
    actual: expenses.reduce((sum, expense) => sum + (Number(expense.actualAmount) || (expense.actual ? Number(expense.amount) || 0 : 0)), 0),
  };
}
function projectDirectionOfferingPickerHtml(o, directionKey) {
  const direction = serviceOfferingDirection(directionKey);
  const used = new Set(projectLines(o).map(line => line.offeringId).filter(Boolean));
  const pending = new Set(projectPendingSizedServices(o).map(offering => offering.id));
  const options = serviceOfferingsFor(direction).filter(offering => !used.has(offering.id) && !pending.has(offering.id));
  if (!options.length) return '<span class="text-xs text-gray-500">Все услуги направления добавлены</span>';
  // One way to add a service: the cashier, opened at this direction (Owner, 2026-10-23:
  // «услуги имеют два варианта — зачем?» — a dropdown here and the cashier above).
  return `<button type="button" class="btn-ghost text-sm project-direction-add" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(directionKey)}','services')">+ Услуга в направление</button>`;
}
function projectLineNoteValue(o, key) {
  return String(o.serviceLineNotes?.[key] || '');
}
function projectCardSetLineNote(oid, key, value) {
  const o = getOrder(oid);
  if (!o || !orderUserCanManage(currentUser())) return;
  o.serviceLineNotes ||= {};
  const note = String(value || '').trim().slice(0, 2000);
  if (note) o.serviceLineNotes[key] = note; else delete o.serviceLineNotes[key];
  projectEstimateMarkChanged(o, `Изменён комментарий к услуге «${projectLines(o).find(line => line.key === key)?.name || 'услуга'}»`);
  save();
}
function projectCardMoveLine(oid, key, delta) {
  const o=getOrder(oid);if(!o||!orderUserCanManage(currentUser()))return;
  const keys=projectLines(o).map(line=>line.key),index=keys.indexOf(key),next=index+Number(delta);
  if(index<0||next<0||next>=keys.length)return;
  [keys[index],keys[next]]=[keys[next],keys[index]];o.projectLineOrder=keys;
  save();preservePositionForNextRender();render();
}
function projectRecommendations(o) {
  const lines = projectLines(o);
  const selected = new Set([...lines.map(line=>line.offeringId),...projectPendingSizedServices(o).map(offering=>offering.id)].filter(Boolean));
  const dismissed = new Set(o.dismissedProjectRecommendations || []);
  const suggestions = [];
  const addOffering = (key, direction, pattern, title, reason) => {
    const offering = serviceOfferingsFor(direction).find(item => !selected.has(item.id) && pattern.test(`${item.name} ${item.description || ''}`));
    if (offering && !dismissed.has(key)) suggestions.push({key,title,reason,offeringId:offering.id});
  };
  const directions = new Set(lines.map(line=>projectLineDirectionInfo(line).category));
  const windows = measureAllWindows(o).map(item=>item.win);
  if (directions.has('smart')) {
    addOffering('smart-zone','smart',/zone|зон|подключ/i,'Добавить подключение зон','Для Smart-плёнки каждая зона должна попасть в расчёт и заказ-наряд.');
    addOffering('smart-power','smart',/power|блок.*питан|controller|контрол/i,'Добавить блок питания / управление','Проверьте питание, контроллеры и количество зон до формирования КП.');
    addOffering('smart-electric','smart',/electric|электр/i,'Добавить электрика','Электрика планируется отдельной услугой со своей датой и исполнителем.');
  }
  if (directions.has('protective') || windows.some(win=>win.side==='out')) {
    addOffering('protective-attachment','protective',/silicon|силикон|attachment|wet.?glaze|креплен/i,'Добавить силиконовое крепление','Защитная плёнка и наружный монтаж могут требовать отдельного второго этапа.');
  }
  // The measurement is already the card's main «next step» button; a second
  // «Создать или связать замер» here was one more way to the same place (Owner, 2026-10-23).
  return suggestions;
}
function projectRecommendationAction(oid, key, offeringId = '', measure = false) {
  const o=getOrder(oid);if(!o||!orderUserCanManage(currentUser()))return;
  if(measure)return openManagerMeasureModal(oid);
  if(offeringId)projectCardAddService(oid,offeringId);
}
function projectRecommendationDismiss(oid,key) {
  const o=getOrder(oid);if(!o||!orderUserCanManage(currentUser()))return;
  o.dismissedProjectRecommendations=[...new Set([...(o.dismissedProjectRecommendations||[]),key])];
  save();preservePositionForNextRender();render();
}
function projectRecommendationsHtml(o) {
  const rows=projectRecommendations(o);if(!rows.length)return '';
  return `<section class="project-recommendations"><div><h4 class="font-bold">Подсказки по составу проекта</h4><div class="text-xs text-gray-500">CRM предлагает только услуги из вашего справочника. Ничего не добавляется без решения менеджера.</div></div><div class="project-recommendation-list">${rows.map(item=>`<div class="project-recommendation"><div><b>${academyEsc(item.title)}</b><span>${academyEsc(item.reason)}</span></div><div class="flex gap-1"><button class="btn-primary text-xs" onclick="projectRecommendationAction('${o.id}','${item.key}','${item.offeringId||''}',${item.measure?'true':'false'})">${item.measure?'Открыть замер':'Добавить'}</button><button class="btn-ghost text-xs" onclick="projectRecommendationDismiss('${o.id}','${item.key}')">Не нужно</button></div></div>`).join('')}</div></section>`;
}

/**
 * The project is a cashier, not a wizard: all chosen directions stay visible
 * together, while measurement, calculation and the work order remain views of
 * the same projectLines. This is the navigation map approved in the three-screen
 * project / measurement / work-order concept (Owner, 2026-10-21).
 */
function projectCardFocusDirection(oid, directionKey) {
  const o = getOrder(oid);
  if (!o) return;
  const direction = projectDirectionGroups(o).find(item => item.key === directionKey);
  const line = direction?.lines?.find(item => item.kind !== 'included') || direction?.lines?.[0];
  if (line) state.projectCardSelection = { ...(state.projectCardSelection || {}), [oid]: line.key };
  preservePositionForNextRender();
  render();
  requestAnimationFrame(() => document.querySelector(`[data-project-direction="${CSS.escape(directionKey)}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
}
function projectCashierToggleAdd(oid) {
  state.projectCashierAdding = { ...(state.projectCashierAdding || {}), [oid]: !(state.projectCashierAdding?.[oid] === true) };
  preservePositionForNextRender();
  render();
}
/** Large direction cards on an empty project. Each card opens that direction's own window. */
function projectEmptyDirectionCardsHtml(o) {
  const options = ORDER_PRIMARY_SERVICES.filter(direction => serviceOfferingsFor(serviceOfferingDirection(direction.id)).some(offering => offering.active !== false && !serviceOfferingIsDraft(offering)));
  if (!options.length) return '';
  const cards = options.map(direction => {
    const tone = typeof rpDir === 'function' ? rpDir(direction.id) : null;
    const color = tone?.color || '#167ca6';
    return `<button type="button" class="rp-dir-pos-card" style="--dir-color:${academyEsc(color)}" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(direction.id)}','services')"><b>${direction.icon || ''} ${academyEsc(direction.title)}</b><span>${academyEsc(direction.desc || 'Услуги и расчёт этого направления')}</span></button>`;
  }).join('');
  return `<div class="rp-dir-pos" data-project-direction-cards>${cards}</div>`;
}
function projectCashierMapHtml(o, directions, { money = false, edit = false } = {}) {
  // Keep the order local: production-stages.js is composed into the legacy page
  // as functions only, so top-level constants disappear in the production build.
  const directionOrder = ['smart_film', 'solar_film', 'protective_film', 'decorative_film', 'privacy_film'];
  const included = directions.filter(direction => !projectDirectionExcluded(o, direction.key));
  const primaryKey = included[0]?.key || '';
  // Owner, 2026-10-26 («как касса: карточки, тап, итог собирается сам»): the
  // project opens on the same five direction tiles as the new-project cashier.
  // A direction in the project is filled with its colour; one not in the project
  // is a tinted «+ добавить» tile. Either tap opens the direction's own window,
  // where services are added and removed — no picker in between. Directions
  // outside the five (general works) stay as their cards below.
  const byKey = new Map(directions.map(direction => [direction.key, direction]));
  // Owner, 2026-10-28: «нужно убрать другие ненужные окна по направлениям, это
  // создаёт лишний шум; изменить состав — через кнопку». Only the directions in
  // the project are tiles; the rest hide behind «+ Добавить направление».
  const missing = [];
  const tiles = directionOrder.map(key => {
    const service = ORDER_PRIMARY_SERVICES.find(item => item.id === key);
    if (!service) return '';
    const direction = byKey.get(key);
    const token = typeof rpDir === 'function' ? rpDir(key) : null;
    const color = token?.color || '#2563eb', tint = token?.tint || '#eff6ff', deep = token?.deep || color;
    const icon = typeof rpDirIcon === 'function' ? rpDirIcon(key, 18) : service.icon;
    if (!direction) {
      if (!(money && edit)) return '';
      missing.push(key);
      return '';
    }
    const count = direction.lines.length + direction.pending.length;
    const total = direction.lines.filter(line => !line.excluded).reduce((sum, line) => sum + (Number(line.price) || 0), 0);
    const excluded = projectDirectionExcluded(o, direction.key);
    const windows = measureAllWindows(o).filter(({ win }) => projectDirectionKeyFromScope(win.measureScope || orderMeasureScope(o), win.offeringId) === key).length;
    return `<button type="button" class="project-cashier-direction on ${excluded ? 'excluded' : ''}" style="--direction-color:${academyEsc(color)};--direction-tint:${academyEsc(tint)};--direction-deep:${academyEsc(deep)}" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(direction.key)}')" aria-label="Открыть направление ${academyEsc(direction.title)}"><span class="project-cashier-direction-icon">${icon}</span><span><b>${academyEsc(service.short || direction.title)}</b><span>${count} ${projectPlural(count, 'услуга', 'услуги', 'услуг')}${windows ? ` · ${windows} ок.` : ''}${money && total ? ` · ${fmtMoney(total)}` : ''}${excluded ? ' · вне расчёта' : ''}</span></span>${direction.key === primaryKey && included.length > 1 ? '<span class="project-cashier-primary">основное</span>' : ''}</button>`;
  }).join('');
  const active = (tiles.match(/project-cashier-direction on/g) || []).length;
  // #577 (Owner, 2026-11-21: «пять больших плиток не нужны, одна маленькая кнопка
  // + услуга»): no tile grid for the missing directions. One small button opens the
  // direction picker; a project made from a lead offers that lead's direction first.
  // «Пусто» counts every direction, general works included, not only the five tiles.
  const empty = !directions.length;
  // Only a project really made from a lead (the lead → project path stamps these) gets «из заявки».
  const fromLead = !o.quickEntry && (Boolean(o.canonicalLeadId) || ['from_lead', 'auto_from_ad'].includes(o.leadIntentConfidence));
  const leadKey = fromLead ? String(o.leadIntentServiceType || '') : '';
  const leadService = empty && money && edit && directionOrder.includes(leadKey) ? ORDER_PRIMARY_SERVICES.find(item => item.id === leadKey) : null;
  const leadSource = leadService && typeof sourceDisplayLabel === 'function' && o.leadSource ? sourceDisplayLabel(o.leadSource) : '';
  const leadHtml = leadService ? `<button type="button" class="project-cashier-lead" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(leadKey)}','services')" aria-label="Добавить услуги направления ${academyEsc(leadService.title)}"><span class="project-cashier-lead-kicker">из заявки${leadSource ? ` · ${academyEsc(leadSource)}` : ''}</span><b>${academyEsc(leadService.title)}</b><span>+ выбрать услуги</span></button>` : '';
  const addHtml = money && edit && missing.length && !empty
    ? `<button type="button" class="project-cashier-add-toggle" onclick="openProjectDirectionPicker('${o.id}')">+ Направление / услуга</button>`
    : '';
  const posHtml = empty && money && edit ? projectEmptyDirectionCardsHtml(o) : '';
  // The service list below already says «В проекте пока нет услуг», so this row
  // carries no second copy of it.
  const rooms = o.measurements?.rooms?.length || 0;
  const windows = measureAllWindows(o).length;
  const area = orderActualAreaSqft(o);
  // The three buttons that stood here (Замер, Расчёт / КП, Заказ-наряд) repeated
  // the feed sections below; only the facts stay, so the square footage is
  // always in view (Owner, 2026-10-26: «нет метража, сто кнопок»).
  // Owner, 2026-11-10 («солнцезащитную можно компактно? архитектура не ложится»):
  // the direction was shown twice — a coloured cashier tile here and its own card
  // below, both opening the same window. One place now: the card below carries the
  // colour. This strip keeps only the facts and «+ Добавить направление».
  return `<div class="project-cashier-map ${active ? 'compact' : ''}" data-project-cashier-map>
    <div class="project-cashier-flow"><div class="project-cashier-flow-facts"><span><b>${rooms}</b> ${projectPlural(rooms, 'помещение', 'помещения', 'помещений')}</span><span><b>${windows}</b> ${projectWindowsWord(windows)}</span><span><b>${area.toFixed(1)}</b> sq ft</span></div></div>
    ${leadHtml || posHtml || addHtml ? `<div class="project-cashier-add-row ${posHtml ? 'is-pos' : 'compact'}">${leadHtml}${posHtml || addHtml}</div>` : ''}
  </div>`;
}

function projectCardLineCalculation(o, line) {
  const offering = serviceOffering(line.offeringId);
  if (offering && serviceOfferingNeedsSizes(offering)) {
    const mode = typeof projectServiceMeasurementMode === 'function'
      ? projectServiceMeasurementMode(o, offering)
      : line.kind === 'quick' ? 'quick' : line.kind === 'windows' ? 'detailed' : '';
    if (mode === 'quick') return { mode, label: 'Быстро · общая площадь' };
    if (mode === 'detailed') return { mode, label: 'Подробно · комнаты и окна' };
  }
  if (line.kind === 'quick') return { mode: 'quick', label: 'Быстро · общая площадь' };
  if (line.kind === 'windows') return { mode: 'detailed', label: 'Подробно · комнаты и окна' };
  if (line.kind === 'included') return { mode: 'included', label: 'Входит в пакет' };
  if (line.kind === 'quantity') return { mode: 'quantity', label: `По количеству · ${line.unitShort || 'ед.'}` };
  return { mode: 'fixed', label: line.unitPriced ? `По объёму · ${line.unitShort || 'ед.'}` : 'Фиксированная сумма' };
}

function renderProjectCardServices(o, { money = false, economics = false, manage = false } = {}) {
  const lines = projectLines(o);
  const pending = projectPendingSizedServices(o);
  const directions = projectDirectionGroups(o, lines, pending);
  const production = projectCardInProduction(o);
  const plan = production && manage && money && PROJECT_PLANNING_STATUSES.includes(o.status);
  // Owner, 2026-11-22: «не могу удалить ту или иную услугу, редактировать — непонятно как».
  // The owner corrects a closed project right in the card (as in «Редактировать проект»).
  const edit = money && (!CLOSED_PROJECT_STATUSES.includes(o.status) || currentUser()?.role === 'owner');
  const removable = typeof projectEditorCanEdit === 'function' ? projectEditorCanEdit(o) : edit;
  const tracking = PROJECT_SCHEDULED_STATUSES.includes(o.status) || CLOSED_PROJECT_STATUSES.includes(o.status);
  // Owner/coordinator, 2026-11-21 (#577 follow-up): with two or more services the card
  // must fit one 1920 screen, so every service row starts collapsed and opens on
  // «Настроить». A project with one service still opens it straight away.
  const chosen = projectCardExpandedLine(o, lines);
  const total = field => lines.filter(line => !line.excluded).reduce((sum, line) => sum + (Number(line[field]) || 0), 0);
  const row = line => {
    const selected = chosen?.key === line.key;
    const crew = projectLineCrewText(line);
    const status = projectServiceProgress(o, line.key).status;
    const statusLabel = status === 'done' ? 'Выполнено' : status === 'in_progress' ? 'В работе' : line.installationAt ? 'Назначено' : line.kind === 'included' ? 'В пакете' : 'В проекте';
    const source = line.sources[0];
    const date = line.installationAt ? datetimeLocalValue(line.installationAt) : '';
    const offering = serviceOffering(line.offeringId);
    const sizedOffering = offering && serviceOfferingNeedsSizes(offering) ? offering : null;
    const calculation = projectCardLineCalculation(o, line);
    const materials = projectLineMaterialNames(line);
    const range = projectServicePriceRange(offering);
    const coefficient = Number(db.settings.complexityCoefs?.[o.complexity || 'standard'] ?? 1) || 1;
    const unitPrice = line.kind === 'windows' ? (line.qty > 0 ? line.price / line.qty / coefficient : Number(line.windows[0]?.pricePerSqft) || 0) : line.kind === 'quantity' || line.unitPriced ? Number(source?.unitPrice) || 0 : Number(line.price) || 0;
    // UI stage 1 (b1): a fixed work and a quick row are typed as their sum («Сумма, $»); a window
    // or counted service as its rate. The corridor hint is per unit, the input bounds only for a rate.
    // Review r1: one rule of units and labels for the card, the KP wizard and the direction window.
    const priceMode = projectLinePriceInputMode(line);
    const sumInput = priceMode.sum;
    const priceUnit = sumInput ? priceMode.label : `${priceMode.label}${line.kind === 'windows' && coefficient !== 1 ? ` × ${coefficient} сложность` : ''}`;
    // Review r1: an excluded direction's line is not priced from the card.
    const priceEditable = edit && !line.excluded && line.kind !== 'included' && (line.kind === 'windows' || line.kind === 'work' || line.kind === 'quick' || line.kind === 'quantity');
    // Owner, 2026-12-17: min/max is a marker for the owner's statistics, never a bound on the input.
    const priceInput = cls => `<input type="number" ${cls ? `class="${cls}" ` : ''}min="0" step="0.25" inputmode="decimal" value="${Math.round(unitPrice * 100) / 100}" aria-label="${sumInput ? 'Сумма' : 'Цена'}: ${academyEsc(line.name)}" onchange="projectCardSetPrice('${o.id}','${jsQuote(line.key)}',this.value)">`;
    const rangeHint = range && range.min > 0 ? `<span class="block text-xs text-gray-500">ориентир: минимум ${fmtMoney(range.min)}${sumInput && line.unitShort ? ` за ${academyEsc(line.unitShort)}` : ''}</span>` : '';
    const priceField = `<label>${sumInput ? 'Сумма' : 'Цена'}${priceEditable ? `${priceInput('')} <span class="text-xs text-gray-500">${academyEsc(priceUnit)}</span>${rangeHint}${projectLinePriceResultHtml(o.id, line.key)}` : `<div class="project-service-value">${line.kind === 'included' ? 'в пакете' : fmtMoney(unitPrice)}</div>`}</label>`;
    // The price is changed right in the collapsed row too — no «Изменить направление → замер → цена».
    const inlinePrice = priceEditable && !CLOSED_PROJECT_STATUSES.includes(o.status);
    return `<div data-project-line="${academyEsc(line.key)}">
      <div class="project-service-row ${selected ? 'selected' : ''}" data-service-row="${academyEsc(line.key)}">
        <div class="project-service-summary">
          <div class="project-service-heading"><div class="project-service-name">${line.kind === 'included' ? '↳ ' : projectCardServiceIcon(line) + ' '}${academyEsc(line.name)}</div><span class="project-service-status">${academyEsc(statusLabel)}</span></div>
          <div class="project-service-meta">${academyEsc(projectLineNote(line))}${selected ? '' : ` · ${academyEsc(projectLineQtyText(line))} · ${academyEsc(crew.people)} · ${academyEsc(crew.date)}`}</div>
          ${selected ? `<div class="project-service-material">Материал: <b>${materials.length ? materials.map(academyEsc).join(', ') : 'не выбран'}</b></div>
          <div class="project-service-facts">
            <span class="project-service-fact mode"><small>Расчёт</small><b>${academyEsc(calculation.label)}</b></span>
            <span class="project-service-fact"><small>Объём · ставка</small><b>${academyEsc(projectLineQtyText(line))}${projectLineRateText(o, line)}</b></span>
            ${money ? `<span class="project-service-fact"><small>Цена клиенту</small><b>${line.kind === 'included' ? 'в пакете' : fmtMoneyCents(line.price)}</b></span>` : ''}
            <span class="project-service-fact"><small>Исполнитель</small><b>${academyEsc(crew.people)}</b></span>
            <span class="project-service-fact"><small>Дата</small><b>${academyEsc(crew.date)}</b></span>
          </div>` : ''}
        </div>
        ${!selected && money ? (inlinePrice
          ? `<label class="project-service-price project-service-price-edit" data-inline-price="${academyEsc(line.key)}"><span class="text-xs text-gray-500">${academyEsc(priceUnit)}</span>${priceInput('project-service-price-input')}${sumInput ? '' : `<b>${fmtMoney(line.price)}</b>`}</label>`
          : `<span class="project-service-price">${line.kind === 'included' ? 'в пакете' : fmtMoneyCents(line.price)}</span>`) : ''}
        <span class="project-service-buttons">
          <button type="button" class="project-service-arrow" onclick="projectCardSelectLine('${o.id}','${jsQuote(line.key)}')" aria-expanded="${selected ? 'true' : 'false'}" aria-label="${selected ? 'Свернуть' : 'Открыть'} услугу ${academyEsc(line.name)}">${selected ? '← Все услуги' : `${edit || plan ? '✏️ Изменить' : 'Подробнее'} ›`}</button>
          ${removable && line.kind !== 'included' ? `<button type="button" class="project-service-remove" title="Удалить услугу" aria-label="Удалить услугу ${academyEsc(line.name)}" onclick="projectCardRemoveLine('${o.id}','${jsQuote(line.key)}')">🗑</button>` : ''}
        </span>
      </div>
      ${!selected && inlinePrice && money ? projectLinePriceResultHtml(o.id, line.key) : ''}
      ${!selected && tracking && (edit || plan) && !projectStages(o,line.key).length ? `<label class="project-service-progress-inline">Ход работ<div class="flex flex-wrap items-center gap-1">${projectServiceProgressCell(o, line)}</div></label>` : ''}
      ${!selected && tracking ? projectStagesCompactHtml(o,line.key) : ''}
      ${!selected && production && !projectScopeApproved(o,line.key) ? projectScopePendingHtml(o,line.key) : ''}
      ${selected ? projectStagesHtml(o,line.key) : ''}
      ${selected && (edit || plan) ? `<div class="project-service-edit">
        ${sizedOffering && typeof projectServiceMeasurementModeHtml === 'function' ? `<div class="project-card-service-measurement">${projectServiceMeasurementModeHtml(o, sizedOffering, projectLineDirectionInfo(line).key, edit)}</div>` : ''}
        ${!sizedOffering ? (line.kind === 'windows' ? `<label>Окна и размеры<button type="button" class="btn-primary w-full mt-1" onclick="openManagerMeasureModal('${o.id}')">📐 ${line.windows.length} ${projectWindowsWord(line.windows.length)} · изменить размеры</button></label>` : edit && source ? `<label>Количество<input type="number" min="0" step="${line.unit === 'lft' ? '0.5' : '1'}" value="${Number(line.qty) || 0}" onchange="projectCardSetQty('${o.id}','${jsQuote(source.id)}',this.value)"></label>` : '<span></span>') : ''}
        ${edit && (!sizedOffering || calculation.mode === 'detailed') ? priceField : ''}
        ${plan ? `<label>Исполнитель${projectCardCrewPicker(o, line)}</label><label>Дата<input type="datetime-local" class="${date ? '' : 'project-card-missing'}" value="${date}" onchange="projectCardSetDate('${o.id}','${jsQuote(line.key)}',this.value)"></label>` : `<label>Состояние<div class="project-service-value">${academyEsc(statusLabel)}</div></label>`}
        <label>${tracking ? 'Ход работ' : 'Действия'}<div class="flex flex-wrap gap-1 mt-1">${tracking ? projectServiceProgressCell(o, line) : ''}<button class="btn-ghost" title="Выше" onclick="projectCardMoveLine('${o.id}','${jsQuote(line.key)}',-1)">↑</button><button class="btn-ghost" title="Ниже" onclick="projectCardMoveLine('${o.id}','${jsQuote(line.key)}',1)">↓</button></div></label>
        <details style="grid-column:1/-1" ${projectLineNoteValue(o,line.key) ? 'open' : ''}><summary class="text-xs font-semibold text-slate-500 cursor-pointer">Комментарий по услуге${projectLineNoteValue(o,line.key) ? '' : ' +'}</summary><textarea rows="2" placeholder="Что важно учесть при расчёте, замере или монтаже" onchange="projectCardSetLineNote('${o.id}','${jsQuote(line.key)}',this.value)">${academyEsc(projectLineNoteValue(o,line.key))}</textarea></details>
      </div>` : ''}
    </div>`;
  };
  const pendingRow = offering => { const film = getCatalogItem(projectOfferingCatalogId(o, offering.id)); const directionKey = projectLineDirectionInfo({ offeringId: offering.id, direction: offeringServiceType(offering) }).key; return `<div class="project-service-pending" data-project-pending="${academyEsc(offering.id)}"><div class="project-service-pending-main"><div><b>${academyEsc(offering.name)}</b><span>Материал: ${film ? academyEsc(catalogLabel(film)) : 'не выбран'} · добавьте комнаты и окна</span></div>${edit ? `<button class="btn-ghost text-xs text-red-600" onclick="projectCardRemovePending('${o.id}','${jsQuote(offering.id)}')">Убрать</button>` : ''}</div>${edit ? `<div class="project-service-pending-actions"><button class="btn-primary text-xs" onclick="projectChooseDetailedService('${o.id}','${jsQuote(offering.id)}','${jsQuote(directionKey)}')">▦ Комнаты и окна</button></div>` : ''}</div>`; };
  const directionCards = directions.map(direction => {
    const directionLines = direction.lines;
    const excluded = projectDirectionExcluded(o,direction.key);
    const amount = field => excluded ? 0 : directionLines.reduce((sum, line) => sum + (Number(line[field]) || 0), 0);
    const expenses = projectDirectionExpenseTotals(o, direction.key, directionLines.map(line => line.key));
    const dates = directionLines.map(line => line.installationAt).filter(Boolean).sort();
    const done = directionLines.length && directionLines.every(line => projectServiceProgress(o,line.key).status === 'done');
    const working = directionLines.some(line => projectServiceProgress(o,line.key).status === 'in_progress');
    const status = done ? 'Выполнено' : working ? 'В работе' : dates.length ? 'Запланировано' : 'Расчёт';
    // Owner, 2026-10-25: «понятный механизм: выбираешь направление — открывается
    // отдельное окно, и уже в нём добавляешь и удаляешь лишнее». The card shows
    // each direction as one tile; services are added and removed in its window.
    const tone = typeof rpDir === 'function' ? rpDir(direction.key) : null;
    const count = directionLines.length + direction.pending.length;
    const open = `openProjectDirectionWindow('${o.id}','${jsQuote(direction.key)}')`;
    return `<section class="project-direction-card ${excluded?'excluded':''}" data-project-direction="${academyEsc(direction.key)}" style="--direction-color:${academyEsc(tone?.color || '#2563eb')}">
      <button type="button" class="project-direction-tile" onclick="${open}" aria-label="Открыть направление ${academyEsc(direction.title)}">
        <span class="project-direction-tile-icon">${direction.icon}</span>
        <span class="project-direction-tile-text"><b>${academyEsc(direction.title)}</b><span>${count} ${projectPlural(count, 'услуга', 'услуги', 'услуг')}${excluded ? ' · Не входит в расчёт и КП' : ` · ${academyEsc(status)}`}${!excluded && dates.length ? ` · ${academyEsc(fmtDateTime(dates[0]))}` : ''}${economics && !excluded ? ` · материал+работа ${fmtMoney(amount('materialCost') + amount('installerPay'))}` : ''}</span></span>
        ${money ? `<span class="project-direction-tile-sum">${fmtMoneyCents(amount('price'))}</span>` : ''}
        <span class="project-direction-tile-arrow">›</span>
      </button>
      <div class="project-direction-services">${directionLines.map(row).join('') + direction.pending.map(pendingRow).join('')}${!directionLines.length && !direction.pending.length ? `<button type="button" class="project-direction-line pending" onclick="${open}"><span>Услуг пока нет</span><span>добавить →</span></button>` : ''}</div>
    </section>`;
  }).join('');
  return `<section class="project-service-ledger" data-project-card-services>
    <div class="project-service-ledger-head"><div><div class="project-service-ledger-title">Состав проекта <span class="tag">${lines.length + pending.length}</span></div><div class="project-service-ledger-sub">Проект может включать несколько направлений. У каждой услуги — свой объём, цена, дата, исполнитель, этапы и расходы.</div></div></div>
    ${money && typeof projectWizDirectionNoticeHtml === 'function' ? projectWizDirectionNoticeHtml(o) : ''}
    ${typeof projectCashierMapHtml === 'function' ? projectCashierMapHtml(o, directions, { money, edit }) : ''}
    <div class="project-service-list">${directionCards || '<div class="p-4 text-sm text-gray-500">В проекте пока нет услуг.</div>'}</div>
    ${production && typeof projectScopeRemovedServices === 'function' ? projectScopeRemovedServices(o).map(item => `<div class="project-service-row" data-scope-removed="${academyEsc(item.key)}"><b>${academyEsc(item.name)}</b>${money ? ` · утверждено ${typeof fmtMoneyCents === 'function' ? fmtMoneyCents(item.approvedAmount) : fmtMoney(item.approvedAmount)}` : ''}${projectScopePendingHtml(o, item.key)}</div>`).join('') : ''}
    <div class="project-service-footer"><span>${economics ? `Материал ${fmtMoney(total('materialCost'))} · работа ${fmtMoney(total('installerPay'))}` : `${lines.length} позиций`}</span>${money ? (edit && lines.length ? projectTotalEditHtml(o) : `<strong>Клиенту ${fmtMoneyCents(orderRevenue(o))}</strong>`) : ''}</div>
    ${manage ? projectRecommendationsHtml(o) : ''}
    ${manage && money ? projectDirectExpensesHtml(o) : ''}
    ${production ? renderProjectCardSchedule(o, projectCardUnplanned(o), plan) : ''}
  </section>`;
}

function projectCardUnplanned(o) {
  return projectLines(o).filter(line => projectStages(o,line.key).length ? projectStages(o,line.key).some(s => !s.startsAt || !s.endsAt || (!s.installerIds?.length && !s.contractors?.length) || (s.installerIds?.length && !s.responsibleId)) : !line.installerIds.length || !line.installationAt);
}

function projectCardVisits(o, lines = projectLines(o)) {
  lines = lines.flatMap(line => projectStages(o,line.key).length ? projectStages(o,line.key).filter(s=>s.status!=='done').map(s=>({...line,name:line.name+' · '+s.title,installationAt:s.startsAt,installerIds:s.installerIds || [],externalExecutor:s.contractors?.map(c=>c.name).join(', ')})) : [line]);
  const byVisit = new Map();
  lines.filter(line => (line.installerIds.length || line.externalExecutor) && line.installationAt).forEach(line => {
    const key = `${line.installationAt.slice(0, 16)}|${[...line.installerIds].sort().join(',')}`;
    if (!byVisit.has(key)) byVisit.set(key, { at: line.installationAt, installerIds: line.installerIds, lines: [] });
    byVisit.get(key).lines.push(line);
  });
  return [...byVisit.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)));
}

// Owner, 2026-12-18 («СРМ тормозит», «Делай все»): a save sends only what changed since the
// copy the server last confirmed (cloudBaseSnapshot), not the whole base of every project. The
// server puts the changes onto that copy and saves through the same checks
// (src/features/legacy-crm/workspace-patch.ts); when it cannot, the browser sends everything.
function cloudPatchRecordId(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (typeof value.id === 'string' && value.id !== '') return value.id;
  if (typeof value.id === 'number' && Number.isFinite(value.id)) return String(value.id);
  return null;
}
function cloudPatchRecordIds(list) {
  if (!Array.isArray(list)) return null;
  const ids = [];
  const seen = new Set();
  for (const item of list) {
    const id = cloudPatchRecordId(item);
    if (id === null || seen.has(id)) return null;
    seen.add(id);
    ids.push(id);
  }
  return ids;
}
function cloudPatchIsObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function cloudWorkspacePatch(base, next) {
  if (!cloudPatchIsObject(base) || !cloudPatchIsObject(next)) return null;
  const has = (value, key) => Object.prototype.hasOwnProperty.call(value, key);
  const text = value => JSON.stringify(value === undefined ? null : value);
  const patch = { keys: Object.keys(next), set: {}, arrays: {}, objects: {} };
  if (patch.keys.some(key => key === '__proto__' || key === 'constructor' || key === 'prototype')) return null;
  for (const key of patch.keys) {
    const after = next[key];
    if (!has(base, key)) { patch.set[key] = after; continue; }
    const before = base[key];
    const afterIds = cloudPatchRecordIds(after);
    const beforeIds = afterIds && cloudPatchRecordIds(before);
    if (afterIds && beforeIds) {
      const was = new Map(before.map((item, index) => [beforeIds[index], item]));
      const upsert = after.filter((item, index) => !was.has(afterIds[index]) || text(was.get(afterIds[index])) !== text(item));
      const sameOrder = afterIds.length === beforeIds.length && afterIds.every((id, index) => id === beforeIds[index]);
      if (upsert.length || !sameOrder) patch.arrays[key] = { ids: afterIds, upsert };
      continue;
    }
    if (cloudPatchIsObject(after) && cloudPatchIsObject(before)) {
      const set = {};
      const del = Object.keys(before).filter(entry => !has(after, entry));
      let changed = del.length > 0;
      for (const entry of Object.keys(after)) {
        if (entry === '__proto__') return null;
        if (!has(before, entry) || text(before[entry]) !== text(after[entry])) { set[entry] = after[entry]; changed = true; }
      }
      if (changed) patch.objects[key] = { set, del };
      continue;
    }
    if (text(before) !== text(after)) patch.set[key] = after;
  }
  return patch;
}

async function cloudPersist(options = {}) {
  if (!cloudReady) return false;
  if (cloudSaveInFlight) {
    cloudSaveQueued = true;
    return false;
  }
  // A new edit or an explicit confirmation supersedes a waiting backoff.
  cloudCancelRetry(false);
  cloudSaveInFlight = true;
  cloudStatus('Сохраняем…');
  let snapshot = JSON.parse(JSON.stringify(db));
  let sendWhole = false;
  try {
    for (let attempt = 0; attempt < 4; attempt++) {
      const patch = !sendWhole && typeof cloudWorkspacePatch === 'function' && !cloudWorkspacePatch.paused && !cloudWorkspacePatch.off ? cloudWorkspacePatch(cloudBaseSnapshot, snapshot) : null;
      const response = await fetch('/api/v1/legacy-crm/state', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch ? { revision: cloudRevision, patch } : { revision: cloudRevision, payload: snapshot }),
      });
      const result = await response.json();
      if (response.status === 401) {
        location.assign('/login');
        return false;
      }
      // The server could not rebuild this save from the changes alone (or an older server
      // version): the same save goes again with the whole workspace.
      const patchCode = String(result?.errors?.[0]?.code || '');
      if (patch && ((response.status === 422 && patchCode.startsWith('patch_')) || (response.status === 400 && patchCode === 'invalid_payload'))) {
        sendWhole = true;
        // Until this device next takes the workspace from the server, it saves whole.
        if (patchCode === 'patch_base_mismatch' || patchCode === 'invalid_payload') cloudWorkspacePatch.paused = true;
        // A field employee's or «view as employee» session always saves whole.
        if (patchCode === 'patch_unavailable') cloudWorkspacePatch.off = true;
        attempt--;
        continue;
      }
      if (response.status === 409 && result?.errors?.[0]?.code === 'duplicate_client') {
        // The server refuses a second card for an existing phone/email. Undo
        // only that card and keep every other queued edit in this snapshot.
        const resolved = resolveRejectedDuplicateClient(result?.meta || {});
        cloudStatus('Дубль клиента заблокирован', 'red');
        alert(resolved === 'merged'
          ? 'Клиент с таким телефоном или email уже существует. Новая карточка не создана — заказы привязаны к существующему клиенту.'
          : 'Этот телефон или email уже принадлежит другому клиенту. Контакт в карточке возвращён к прежнему значению.');
        if (!resolved) {
          cloudReady = false;
          location.reload();
          return false;
        }
        snapshot = JSON.parse(JSON.stringify(db));
        render();
        continue;
      }
      if (response.status === 409) {
        cloudStatus('Объединяем изменения…');
        const latestResponse = await fetch('/api/v1/legacy-crm/state', { cache: 'no-store' });
        if (latestResponse.status === 401) {
          location.assign('/login');
          return false;
        }
        const latestResult = await latestResponse.json();
        if (!latestResponse.ok) throw new Error(latestResult?.errors?.[0]?.message || 'workspace refresh failed');
        const remotePayload = latestResult.data.payload;
        projectYieldTakenFollowUps(remotePayload);
        snapshot = mergeCloudWorkspaceSnapshots(cloudBaseSnapshot, JSON.parse(JSON.stringify(db)), remotePayload);
        db = cloneCloudWorkspaceValue(snapshot);
        projectSettleChangedServices(false);
        // The other crew may have finished the last open service meanwhile.
        if (projectCloseFinishedProjects().length + projectClaimServiceFollowUps()) snapshot = JSON.parse(JSON.stringify(db));
        cloudRevision = latestResult.data.revision;
        cloudBaseSnapshot = cloneCloudWorkspaceValue(remotePayload);
        if (typeof cloudWorkspacePatch === 'function') cloudWorkspacePatch.paused = false;
        localStorage.setItem('rolanpro_crm', JSON.stringify(db));
        continue;
      }
      // Owner, 2026-11-27: one refused project must not block every other save. The
      // server names the project it refuses; only that project's change is set aside
      // (kept on the device and shown once), the rest is saved at once.
      if (!response.ok && result?.meta?.refused_project_id && typeof projectSetAsideRefused === 'function'
        && projectSetAsideRefused(String(result.meta.refused_project_id), String(result?.errors?.[0]?.message || ''))) {
        snapshot = JSON.parse(JSON.stringify(db));
        if (typeof renderBackground === 'function') renderBackground(); else render();
        continue;
      }
      if (!response.ok) {
        const error = new Error(result?.errors?.[0]?.message || 'save failed');
        error.retryable = response.status === 429 || response.status >= 500;
        throw error;
      }
      for (const update of result.data.production_stage_updates || []) {
        const saved = snapshot.orders?.find(o=>o.id===update.id), local = db.orders?.find(o=>o.id===update.id);
        if (!saved) continue;
        const fields = {productionStages:update.productionStages,serviceScopeApprovals:update.serviceScopeApprovals,status:update.status,installationDoneAt:update.installationDoneAt,serviceProgress:update.serviceProgress,serviceSchedules:update.serviceSchedules,installerIds:update.installerIds,installationAt:update.installationAt,servicesClosedNotice:update.servicesClosedNotice,timeline:update.timeline};
        // Round 10 (Codex review 9, blocker 5): the approved amounts the server stored (owner/manager).
        if (Object.prototype.hasOwnProperty.call(update, 'serviceApprovedAmounts')) fields.serviceApprovedAmounts = update.serviceApprovedAmounts ?? undefined;
        for (const [field,value] of Object.entries(fields)) {
          if (local) local[field]=mergeCloudWorkspaceSnapshots(saved[field],local[field],value);
          saved[field]=cloneCloudWorkspaceValue(value);
        }
        const expenses=(saved.extraExpenses||[]).filter(e=>!e.stageDerived).concat(update.stageExpenses||[]);
        if(local && JSON.stringify(local.extraExpenses)===JSON.stringify(saved.extraExpenses))local.extraExpenses=cloneCloudWorkspaceValue(expenses);
        saved.extraExpenses=expenses;
      }
      // P0 review #1, 2026-12-06: the server's answer to a field act signing attempt, for that
      // project and attempt only. A final answer ends the attempt; the act itself is the
      // server's stamped copy (accepted, or already signed by an earlier attempt).
      // P0 review #10: a client approval the server did not take because the volume changed.
      for (const refusal of result.data.service_approval_refusals || []) {
        state._scopeApprovalRefusals ||= {};
        state._scopeApprovalRefusals[`${refusal.id}|${refusal.serviceId}`] = refusal.reason;
      }
      for (const answer of result.data.act_signature_results || []) {
        if (typeof actSignatureResults === 'object' && actSignatureResults) actSignatureResults[answer.id] = answer;
        for (const target of [snapshot.orders?.find(o=>o.id===answer.id), db.orders?.find(o=>o.id===answer.id)]) {
          if (!target) continue;
          if (target.actSignatureAttempt?.attemptId === answer.attemptId) delete target.actSignatureAttempt;
          if (answer.actSignature) {
            target.actSignature = cloneCloudWorkspaceValue(answer.actSignature);
            if (answer.actSignedAt) target.actSignedAt = answer.actSignedAt;
          }
        }
      }
      // P0 review #8 (round 5): the edit requests the server stored (its dedupe may keep another
      // tab's request). The server-saved copy takes them, and a request is confirmed from this
      // answer only (cloudServerEditRequests), never from the copy this tab sent.
      const editRequestUpdates = Array.isArray(result.data.edit_request_updates) ? result.data.edit_request_updates : null;
      for (const update of editRequestUpdates || []) {
        const saved = snapshot.orders?.find(o=>o.id===update.id);
        if (saved) saved.editRequests = cloneCloudWorkspaceValue(update.editRequests || []);
      }
      cloudServerEditRequests = editRequestUpdates
        ? new Map(editRequestUpdates.map(update => [update.id, cloneCloudWorkspaceValue(update.editRequests || [])]))
        : null;
      if (projectClaimServiceFollowUps()) cloudSaveQueued = true;
      cloudRevision = result.data.revision;
      cloudBaseSnapshot = cloneCloudWorkspaceValue(snapshot);
      cloudCancelRetry();
      cloudStatus('Сохранено', 'green');
      projectRunClaimedFollowUps(snapshot).catch(error => console.warn('Project follow-ups failed', error));
      return true;
    }
    cloudSaveQueued = true;
    cloudStatus('Сохраняем повторно…');
    return false;
  } catch (error) {
    console.error('[Cloud CRM] save failed', error);
    if (error?.retryable !== false) {
      cloudScheduleRetry();
      cloudStatus('Связь прервалась — сохранено на устройстве, повторяем автоматически', 'red');
    } else {
      const reason = String(error?.message || '').trim();
      cloudStatus(`${reason ? `Не сохранено: ${reason}. ` : 'Сервер отклонил сохранение. '}Данные остались на устройстве. Обновите страницу, чтобы вернуться к сохранённой версии`, 'red');
    }
    if (options.throwOnFailure) throw error;
    return false;
  } finally {
    cloudSaveInFlight = false;
    if (cloudSaveQueued) {
      cloudSaveQueued = false;
      cloudScheduleSave();
    }
  }
}

// ---------- Отклонённая правка проекта (Owner, 2026-11-27) ----------
// «Это реально невозможно работать так»: правка по закрытому R-261122-165, которую
// сервер отклонил вечером, осталась в телефоне и уходила с каждым сохранением, так что
// утром не сохранялся замер нового проекта R-261127-179. Теперь отклонённая правка
// одного проекта откладывается: проект возвращается к версии с сервера, правка хранится
// на устройстве и один раз показывается текстом (скопировать или сбросить).
function projectSetAsideStorageKey() { return 'rolanpro_crm_set_aside'; }
function projectFindInWorkspace(payload, id) {
  for (const list of ['orders', 'archivedOrders']) {
    const rows = Array.isArray(payload?.[list]) ? payload[list] : [];
    const index = rows.findIndex(row => String(row?.id ?? '') === id);
    if (index >= 0) return { list, index, row: rows[index] };
  }
  return null;
}
function projectSetAsideEntries() {
  try { const kept = JSON.parse(localStorage.getItem(projectSetAsideStorageKey()) || '[]'); return Array.isArray(kept) ? kept : []; } catch (_) { return []; }
}
function projectSetAsideStore(entries) {
  try { localStorage.setItem(projectSetAsideStorageKey(), JSON.stringify(entries.slice(-20))); } catch (_) {}
}
/** Set the refused change of one project aside; false when there is nothing of ours to set aside. */
function projectSetAsideRefused(id, reason) {
  const local = projectFindInWorkspace(db, id);
  if (!local) return false;
  const saved = projectFindInWorkspace(cloudBaseSnapshot, id);
  if (saved && saved.list === local.list && JSON.stringify(saved.row) === JSON.stringify(local.row)) return false;
  const entry = { key: `${id}:${Date.now()}`, id, number: String(local.row?.number || ''), reason, at: new Date().toISOString(),
    project: JSON.parse(JSON.stringify(local.row)) };
  projectSetAsideStore([...projectSetAsideEntries(), entry]);
  db[local.list].splice(local.index, 1);
  if (saved) {
    if (!Array.isArray(db[saved.list])) db[saved.list] = [];
    db[saved.list].splice(Math.min(saved.index, db[saved.list].length), 0, JSON.parse(JSON.stringify(saved.row)));
  }
  try { localStorage.setItem('rolanpro_crm', JSON.stringify(db)); } catch (_) {}
  if (typeof cloudStatus === 'function') cloudStatus(`${entry.number || 'Проект'}: правка не принята и отложена. Остальное сохраняем`, 'red');
  projectShowSetAside(entry.key);
  return true;
}
/** What was entered, as text a person can keep: rooms, windows and sizes, notes. */
function projectSetAsideText(entry) {
  const o = entry?.project || {};
  const client = typeof getClient === 'function' ? getClient(o.clientId) : null;
  const lines = [`${entry?.number || 'Проект'} — не сохранено`, String(entry?.reason || '')];
  if (client?.name) lines.push(`Клиент: ${client.name}`);
  (o.measurements?.rooms || []).forEach(room => {
    const windows = Array.isArray(room?.windows) ? room.windows : [];
    if (!windows.length) return;
    lines.push('', `${room.name || 'Помещение'}:`);
    windows.forEach(win => {
      const qty = Number(win?.qty) > 1 ? ` × ${win.qty} шт.` : '';
      const note = String(win?.notes || win?.note || '').trim();
      lines.push(`• ${win?.name || win?.type || 'Окно'} — ${win?.width ?? '?'} × ${win?.height ?? '?'}${qty}${note ? ` (${note})` : ''}`);
    });
  });
  const notes = String(o.notes || o.measurementNotes || '').trim();
  if (notes) lines.push('', `Заметки: ${notes}`);
  return lines.filter((line, index) => index < 2 ? line : true).join('\n');
}
function projectShowSetAside(key) {
  if (typeof document === 'undefined') return;
  const entry = projectSetAsideEntries().find(item => item.key === key);
  let layer = document.getElementById('rp-set-aside-layer');
  if (!entry) { if (layer) layer.remove(); return; }
  if (!layer) { layer = document.createElement('div'); layer.id = 'rp-set-aside-layer'; document.body.appendChild(layer); }
  const text = projectSetAsideText(entry);
  layer.innerHTML = `<div class="modal-backdrop" style="z-index:1300" role="dialog" aria-modal="true" aria-label="Правка не сохранена">
    <div class="modal-content workspace-modal p-6" style="max-width:34rem" onclick="event.stopPropagation()">
      <div class="text-xs font-black text-red-700">НЕ СОХРАНЕНО</div>
      <h3 class="font-black text-xl">${academyEsc(entry.number || 'Проект')}</h3>
      <p class="text-sm text-gray-600 mt-2">${academyEsc(entry.reason || 'Сервер не принял правку.')}</p>
      <p class="text-sm text-gray-600 mt-2">Остальные проекты сохраняются как обычно. Правки по этому проекту отменены на телефоне, вот они:</p>
      <textarea class="w-full mt-3 text-sm" rows="8" readonly>${academyEsc(text)}</textarea>
      <div class="flex gap-2 mt-4">
        <button type="button" class="btn-primary flex-1" onclick="projectCopySetAside('${academyEsc(key)}')">Скопировать</button>
        <button type="button" class="btn-ghost flex-1" onclick="projectDropSetAside('${academyEsc(key)}')">Сбросить</button>
      </div>
    </div>
  </div>`;
}
function projectCopySetAside(key) {
  const entry = projectSetAsideEntries().find(item => item.key === key);
  if (!entry) return projectShowSetAside(key);
  const text = projectSetAsideText(entry);
  const done = () => { if (typeof cloudStatus === 'function') cloudStatus('Скопировано', 'green'); projectDropSetAside(key); };
  if (navigator?.clipboard?.writeText) navigator.clipboard.writeText(text).then(done).catch(() => alert(text));
  else alert(text);
}
function projectDropSetAside(key) {
  projectSetAsideStore(projectSetAsideEntries().filter(item => item.key !== key));
  const layer = typeof document !== 'undefined' ? document.getElementById('rp-set-aside-layer') : null;
  if (layer) layer.remove();
}

/**
 * Scope approvals are about changes after the client accepted the proposal. Before
 * that every service counts: the estimate and the proposal are being built
 * (Owner, 2026-11-23, Zakaz #908: the card showed $2 079, the estimate «сумма равна нулю»).
 */
function projectScopeApprovalsGateMoney(o) {
  return Array.isArray(o?.serviceScopeApprovals) && projectCardInProduction(o);
}
/**
 * P0, 2026-12-06 (test run, bug 2): after «КП принято» the manager changed a quick line from
 * 30 to 40 sq ft, and while the client had not confirmed it the project showed $0 everywhere
 * (header, «Состав проекта», the estimate, «сумма проекта равна нулю»). A service whose volume
 * waits keeps counting the amount the client last approved.
 * Round 7 (Codex review 6, blocker 1): that amount is frozen when the volume is approved —
 * at «КП принято» (projectFreezeAcceptedAmounts) and after the server records the client's
 * confirmation (projectApproveScope) — in o.serviceApprovedAmounts[serviceId] = { amount,
 * scope, at, source }. It is valid only for the approval of the same volume (scope). It is not
 * recomputed from the new volume: a fixed total, a paid part, a percent deposit, a zero area or
 * a deleted last window do not change it before the client agrees.
 * A project accepted before this change has no frozen amount: the approved volume is priced at
 * the current rate only when that is provably the same thing (no manual total, every approved
 * window and line still there, no fixed-sum line, quantity above 0); otherwise the service keeps
 * its current amount, and an approved service never falls to $0 while anything of it is priced.
 * A service the client never approved counts 0, as before.
 */
function projectServicesOnlyOrder(o, ids) {
  return {...o,measurements:{...o.measurements,rooms:(o.measurements?.rooms||[]).map(r=>({...r,windows:(r.windows||[]).filter(w=>ids.has(w.offeringId?'offering:'+w.offeringId:'direction:'+(w.measureScope||o.serviceType||'solar_film')))}))},extraServices:(o.extraServices||[]).filter(l=>ids.has('line:'+l.id))};
}
/** The current customer amount of one service of the project (the same sum orderRevenue adds). */
function projectServiceGroupAmount(o, group) {
  const only = projectServicesOnlyOrder(o, new Set([group?.id]));
  return Math.round(((Number(orderFilmRevenue(only)) || 0) + (Number(orderExtraServicesRevenue(only)) || 0)) * 100) / 100;
}
/** The server's latest approval of one service's volume. */
function projectLatestScopeApproval(o, serviceId) {
  return [...(o?.serviceScopeApprovals || [])].reverse().find(a => a?.serviceId === serviceId && a.requestApproval !== true && typeof a.scope === 'string') || null;
}
/**
 * Round 8 (Codex review 7, blocker 1): which work a service is, beyond its id — «offering:<id>»
 * or «direction:<scope>». A quick line («line:<id>») and the windows measured for the same
 * service are the same work (projectQuickLineIsActive: the windows replace the quick line).
 * Other rows have no such identity (''). Kept in the frozen record, so a deleted line is still known.
 */
function projectServiceIdentity(o, serviceId) {
  const id = String(serviceId || '');
  if (id.startsWith('offering:') || id.startsWith('direction:')) return id;
  if (!id.startsWith('line:')) return '';
  const line = (o?.extraServices || []).find(item => `line:${item?.id}` === id);
  if (line) return line.quickProjectLine ? (line.offeringId ? `offering:${line.offeringId}` : `direction:${line.serviceType || o.serviceType || 'solar_film'}`) : '';
  const saved = o?.serviceApprovedAmounts?.[id];
  return typeof saved?.identity === 'string' ? saved.identity : '';
}
/** Freezes the amount the client approved for this service at this volume. */
function projectFreezeApprovedAmount(o, serviceId, scope, amount, source, name = '') {
  const value = Math.round((Number(amount) || 0) * 100) / 100;
  if (!o || !serviceId || typeof scope !== 'string' || !(value >= 0)) return false;
  const saved = o.serviceApprovedAmounts && typeof o.serviceApprovedAmounts === 'object' && !Array.isArray(o.serviceApprovedAmounts) ? o.serviceApprovedAmounts : {};
  const identity = projectServiceIdentity(o, serviceId) || saved[serviceId]?.identity || '';
  o.serviceApprovedAmounts = { ...saved, [serviceId]: { amount: value, scope, name: String(name || saved[serviceId]?.name || '').slice(0, 160), at: new Date().toISOString(), source: source || '', ...(identity ? { identity } : {}) } };
  return true;
}
/**
 * Round 8 (Codex review 7, blocker 2): the amounts of the KP version the client signed online,
 * per service (the server's items carry project_line_key; a film variant carries its window ids).
 * An item counts when it is not optional or the client selected it. A service the signed items
 * do not name is left out (null): its current amount is frozen, as before.
 */
function projectSignedProposalAmounts(o, items) {
  if (!Array.isArray(items) || !items.length) return null;
  const groups = projectServiceGroups(o);
  const byWindow = new Map();
  groups.forEach(group => (group.windows || []).forEach(win => byWindow.set(String(win.id ?? ''), group.id)));
  const amounts = {};
  items.forEach(item => {
    if (!item || typeof item !== 'object') return;
    if (item.is_optional === true && item.client_selected !== true) return;
    const price = Number(item.line_price);
    if (!Number.isFinite(price) || price < 0) return;
    const fields = item.dynamic_fields && typeof item.dynamic_fields === 'object' ? item.dynamic_fields : {};
    // Owner, 2026-12-21: one KP item «Electrical Installation» stands for the Smart block and wiring lines;
    // its signed price goes back to those lines in the shares they had in the KP.
    const shares = fields.project_line_amounts && typeof fields.project_line_amounts === 'object' && !Array.isArray(fields.project_line_amounts)
      ? Object.entries(fields.project_line_amounts).filter(([k, v]) => groups.some(group => group.id === k) && Number(v) >= 0) : [];
    if (shares.length) {
      const base = shares.reduce((sum, [, v]) => sum + Number(v), 0);
      let left = price;
      shares.forEach(([k, v], index) => {
        const part = index === shares.length - 1 ? left : Math.round((base > 0 ? price * Number(v) / base : price / shares.length) * 100) / 100;
        left = Math.round((left - part) * 100) / 100;
        amounts[k] = Math.round(((amounts[k] || 0) + part) * 100) / 100;
      });
      return;
    }
    let key = typeof fields.project_line_key === 'string' ? fields.project_line_key : '';
    if (!key && Array.isArray(fields.window_ids)) {
      const keys = [...new Set(fields.window_ids.map(id => byWindow.get(String(id ?? ''))).filter(Boolean))];
      if (keys.length === 1) key = keys[0];
    }
    if (!key || !groups.some(group => group.id === key)) return;
    amounts[key] = Math.round(((amounts[key] || 0) + price) * 100) / 100;
  });
  return Object.keys(amounts).length ? amounts : null;
}
/**
 * «КП принято» (by the manager, the client's link, the portal or the offline agreement): the
 * server approves every service at its current volume; the browser freezes the same services'
 * current amounts beside it. Earlier frozen amounts are replaced: the accepted proposal is the new base.
 * Round 8: the client's online signature freezes the amounts of the signed KP version
 * (signedItems = the server's items of that version) where they name the service.
 */
function projectFreezeAcceptedAmounts(o, signedItems = null) {
  if (!o) return false;
  const at = new Date().toISOString();
  const signed = projectSignedProposalAmounts(o, signedItems);
  o.serviceApprovedAmounts = Object.fromEntries(projectServiceGroups(o).map(group => {
    const identity = projectServiceIdentity(o, group.id);
    const fromKp = signed && Object.prototype.hasOwnProperty.call(signed, group.id);
    return [group.id, { amount: fromKp ? signed[group.id] : projectServiceGroupAmount(o, group), scope: projectServiceScope(o, group), name: String(group.name || '').slice(0, 160), at, source: fromKp ? 'signed_proposal' : 'accepted_proposal', ...(identity ? { identity } : {}) }];
  }));
  return true;
}
/**
 * Round 8 (Codex review 7, blocker 3): «Подтвердить расчёт» makes the current amounts of the
 * services whose volume the client approved their new approved amounts (until then a changed
 * price is not money: orderRevenue keeps the frozen amount). Also gives an older project its
 * first frozen amounts.
 */
function projectRefreezeConfirmedAmounts(o) {
  if (!o || !projectScopeApprovalsGateMoney(o)) return false;
  let changed = false;
  projectServiceGroups(o).forEach(group => {
    if (!projectScopeApproved(o, group.id)) return;
    const entry = projectLatestScopeApproval(o, group.id);
    if (!entry) return;
    // Round 9 (blocker 2): the signed KP amount of the same volume stays — the client signed it.
    if (projectSignedFrozenAmount(o, group.id) !== null) return;
    changed = projectFreezeApprovedAmount(o, group.id, entry.scope, projectServiceGroupAmount(o, group), 'estimate_confirmed', group.name) || changed;
  });
  return changed;
}
/** The frozen amount of the service's latest approval, or null when there is none for that volume. */
function projectFrozenApprovedAmount(o, serviceId) {
  const entry = projectLatestScopeApproval(o, serviceId);
  const frozen = o?.serviceApprovedAmounts?.[serviceId];
  if (!entry || !frozen || typeof frozen !== 'object' || frozen.scope !== entry.scope) return null;
  const amount = Number(frozen.amount);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * 100) / 100 : null;
}
/** The volume of the service's latest approval (sq ft of its windows, or its lines' quantity); null when it cannot be told. */
function projectScopeApprovedQty(o, group) {
  const entry = projectLatestScopeApproval(o, group?.id);
  let items;
  try { items = entry ? JSON.parse(entry.scope) : null; } catch (_) { return null; }
  if (!Array.isArray(items)) return null;
  const windowsNow = new Map((group.windows || []).map(win => [String(win.id ?? ''), win]));
  let qty = 0;
  for (const item of items) {
    if (!item || typeof item !== 'object') continue;
    if (Object.prototype.hasOwnProperty.call(item, 'roomId')) {
      const win = windowsNow.get(String(item.id ?? ''));
      if (!win) return null;
      const sized = { ...win };
      PROJECT_SCOPE_WINDOW_FIELDS.forEach(field => { delete sized[field]; });
      Object.entries(item).forEach(([field, value]) => { if (field !== 'roomId') sized[field] = value; });
      qty += Number(windowActualAreaSqft(sized)) || 0;
    } else qty += Number(item.qty) || 0;
  }
  return qty;
}
function projectScopeApprovedAmount(o, group) {
  const entry = projectLatestScopeApproval(o, group?.id);
  if (!entry) return 0;
  // Round 9 (blocker 1): an approval older than a removed sibling's (the same work) is not the
  // approved amount any more — the removed sibling's amount counts instead.
  if (projectScopeStaleBySibling(o, group.id)) return 0;
  const frozen = projectFrozenApprovedAmount(o, group.id);
  if (frozen !== null) return frozen;
  // Legacy project (accepted before the amount was frozen).
  const current = projectServiceGroupAmount(o, group);
  let items;
  try { items = JSON.parse(entry.scope); } catch (_) { return current; }
  if (!Array.isArray(items)) return current;
  const approvedWindows = new Map(), approvedLines = new Map();
  items.forEach(item => {
    if (!item || typeof item !== 'object') return;
    (Object.prototype.hasOwnProperty.call(item, 'roomId') ? approvedWindows : approvedLines).set(String(item.id ?? ''), item);
  });
  const windowsNow = new Map((group.windows || []).map(win => [String(win.id ?? ''), win]));
  const linesNow = new Map((group.lines || []).map(line => [String(line.id ?? ''), line]));
  let safe = !(Number(o.manualProjectTotal) > 0);
  const cx = o.complexity || 'standard';
  let total = 0;
  approvedWindows.forEach((approved, id) => {
    const win = windowsNow.get(id);
    if (!win) { safe = false; return; }
    const sized = { ...win };
    PROJECT_SCOPE_WINDOW_FIELDS.forEach(field => { delete sized[field]; });
    Object.entries(approved).forEach(([field, value]) => { if (field !== 'roomId') sized[field] = value; });
    total += windowRetailPrice(sized, cx, o.priceOverridePerSqft) || 0;
  });
  approvedLines.forEach((approved, id) => {
    const line = linesNow.get(id);
    if (!line) { safe = false; return; }
    const price = Number(line.price) || 0;
    const qtyNow = Number(line.qty) || 0;
    const qtyApproved = Number(approved.qty) || 0;
    if (qtyNow === qtyApproved) { total += price; return; }
    // A fixed sum has no rate the approved quantity could be priced at; a zero quantity only
    // its unit price.
    if (line.pricingMode === 'total') { safe = false; return; }
    const rate = qtyNow > 0 ? price / qtyNow : Number(line.unitPrice) || 0;
    if (!(rate > 0)) { safe = false; return; }
    total += qtyApproved * rate;
  });
  total = Math.round(total * 100) / 100;
  if (safe) return total;
  return current > 0 ? current : total;
}
/**
 * Round 8 (Codex review 7, blocker 2): an approval without a frozen amount (a project accepted
 * before the amounts were frozen) of a service that is gone: priced from the approved volume
 * itself — its windows' sizes and film or service at today's rate, a line still kept (an
 * inactive quick line) at its own price or rate. 0 only when nothing of it can be priced.
 */
function projectLegacyRemovedAmount(o, serviceId, entry) {
  let items;
  try { items = JSON.parse(entry?.scope || '[]'); } catch (_) { return 0; }
  // Round 10: a removal the client confirmed («[]») counts nothing — not the snapshot's price.
  if (!Array.isArray(items) || !items.length) return 0;
  const cx = o.complexity || 'standard';
  let total = 0;
  items.forEach(item => {
    if (!item || typeof item !== 'object') return;
    if (Object.prototype.hasOwnProperty.call(item, 'roomId')) {
      const sized = {};
      Object.entries(item).forEach(([field, value]) => { if (field !== 'roomId') sized[field] = value; });
      const offering = sized.offeringId && typeof serviceOffering === 'function' ? serviceOffering(sized.offeringId) : null;
      if (Number(offering?.pricePerSqft) > 0) sized.pricePerSqft = Number(offering.pricePerSqft);
      total += Number(windowRetailPrice(sized, cx, o.priceOverridePerSqft)) || 0;
      return;
    }
    const line = (o.extraServices || []).find(row => String(row?.id ?? '') === String(item.id ?? ''));
    if (!line) {
      // Round 9 (Codex review 8, blocker 3): the line itself is deleted — its approved quantity
      // at the service's rate from the directory (today's rate, like a window).
      const offering = item.offeringId && typeof serviceOffering === 'function' ? serviceOffering(item.offeringId) : null;
      const rate = Number(offering?.pricePerSqft ?? offering?.price) || 0;
      if (rate > 0) total += (Number(item.qty) || 0) * rate;
      return;
    }
    const price = Number(line.price) || 0;
    const qtyNow = Number(line.qty) || 0;
    const qtyApproved = Number(item.qty) || 0;
    if (qtyNow === qtyApproved || line.pricingMode === 'total') { total += price; return; }
    const rate = qtyNow > 0 ? price / qtyNow : Number(line.unitPrice) || 0;
    total += qtyApproved * rate;
  });
  total = Math.round(total * 100) / 100;
  if (total > 0) return total;
  // Round 9 (blocker 3): nothing of it can be priced (a deleted quick line without a directory
  // rate) — the service's price in the last confirmed calculation (projectEstimateSnapshot).
  // Round 10 (Codex review 9, blocker 3): the deletion itself reopens the calculation and clears
  // the snapshot; the last confirmed one (projectEstimateLastSnapshot) is used then.
  const confirmed = Array.isArray(o.projectEstimateSnapshot?.lines) ? o.projectEstimateSnapshot
    : Array.isArray(o.projectEstimateLastSnapshot?.lines) ? o.projectEstimateLastSnapshot : null;
  const snap = (confirmed ? confirmed.lines : []).find(row => row?.key === serviceId);
  const snapPrice = Number(snap?.clientPrice) || 0;
  return snapPrice > 0 ? Math.round(snapPrice * 100) / 100 : 0;
}
/**
 * Round 8 (Codex review 7, blocker 1): a removed service whose work is now another service of
 * the same identity (the quick line → the windows measured for it, or back). Once that other
 * service has an approval at least as recent as the removed one's, the removed service is
 * superseded: its frozen amount no longer counts (no $300 + $400). Until then it is «replaced»:
 * it keeps counting while the new volume waits for the client (the new service counts 0).
 */
function projectScopeReplacement(o, serviceId, groups = projectServiceGroups(o)) {
  const identity = projectServiceIdentity(o, serviceId);
  if (!identity) return null;
  const mine = projectLatestScopeApproval(o, serviceId);
  const others = groups.filter(group => group.id !== serviceId && projectServiceIdentity(o, group.id) === identity);
  if (!others.length) return null;
  const newer = others.find(group => {
    const theirs = projectLatestScopeApproval(o, group.id);
    if (!theirs) return false;
    if (!mine?.approvedAt || !theirs.approvedAt) return true;
    return String(theirs.approvedAt) >= String(mine.approvedAt);
  });
  return newer ? { by: newer.id, name: newer.name, superseded: true } : { by: others[0].id, name: others[0].name, superseded: false };
}
/**
 * Services the client approved and that are gone from the project since (the last window
 * deleted, the line removed): their approved amount still counts until the client's
 * confirmation of the removal is recorded (projectApproveScope, the volume «[]»).
 * Round 8: an approval without a frozen amount is priced from its approved volume
 * (projectLegacyRemovedAmount) in an open project, so it no longer falls to $0 and asks for the
 * client's confirmation like any other; a closed project keeps counting such a service as 0
 * (its balance is not reopened). A service superseded by another service of the same work
 * (projectScopeReplacement) does not count; one replaced by a service still waiting counts
 * and is marked «replacedBy» (its confirmation is the new service's own).
 */
function projectScopeRemovedServices(o) {
  if (!projectScopeApprovalsGateMoney(o)) return [];
  // The whole project: a service of an excluded direction is still there, not removed.
  const groups = projectServiceGroups(o);
  const present = new Set(groups.map(g => g.id));
  const closed = typeof CLOSED_PROJECT_STATUSES !== 'undefined' && Array.isArray(CLOSED_PROJECT_STATUSES) && CLOSED_PROJECT_STATUSES.includes(o.status);
  return [...new Set((o.serviceScopeApprovals || []).filter(a => a?.requestApproval !== true && typeof a?.serviceId === 'string' && !present.has(a.serviceId)).map(a => a.serviceId))]
    .map(serviceId => {
      const saved = o.serviceApprovedAmounts?.[serviceId] || {};
      let amount = projectFrozenApprovedAmount(o, serviceId);
      let legacy = false;
      let unpriced = false;
      if (amount === null) {
        if (closed) return null;
        const entry = projectLatestScopeApproval(o, serviceId);
        amount = projectLegacyRemovedAmount(o, serviceId, entry);
        legacy = true;
        // Round 9 (blocker 3): an approved volume (not «[]») that cannot be priced still waits for
        // the client's confirmation of the removal: the row and its button stay (amount unknown).
        unpriced = !(amount > 0) && typeof entry?.scope === 'string' && entry.scope !== '[]';
      }
      if (!(amount > 0) && !unpriced) return null;
      const replacement = projectScopeReplacement(o, serviceId, groups);
      if (replacement?.superseded) return null;
      const id = serviceId.slice(serviceId.indexOf(':') + 1);
      const fallbackName = serviceId.startsWith('offering:') && typeof serviceOffering === 'function' ? serviceOffering(id)?.name
        : serviceId.startsWith('direction:') && typeof primaryServiceInfo === 'function' ? primaryServiceInfo(id)?.title
        : (o.extraServices || []).find(line => String(line?.id ?? '') === id)?.label;
      return { key: serviceId, name: saved.name || fallbackName || 'Удалённая услуга', price: 0, approvedAmount: amount, kind: 'removed', removed: true,
        ...(legacy ? { legacy: true } : {}), ...(unpriced ? { unpriced: true } : {}), ...(replacement ? { replacedBy: replacement.by, replacedByName: replacement.name } : {}) };
    })
    .filter(Boolean);
}
/**
 * Round 8 (Codex review 7, blocker 3): a service whose volume the client approved counts its
 * frozen approved amount — not today's price — while the calculation is not confirmed. The
 * client agreed to 40 sq ft for $400; the price became $500 meanwhile: the total, the balance,
 * the invoice and the deposit stay at $400 until «Подтвердить расчёт» (which freezes $500).
 * null: the current price counts (the calculation is confirmed, or there is no frozen amount).
 */
function projectFrozenOverride(o, group) {
  if (!projectScopeApprovalsGateMoney(o)) return null;
  if (!group || !projectScopeApproved(o, group.id)) return null;
  // Round 9 (Codex review 8, blocker 2): the amount of the KP version the client signed online
  // is money even while the calculation is confirmed (snapshot $280, card $360, paid $100:
  // balance and invoice $180, not $260). It is valid for the signed volume only.
  if (projectSignedFrozenAmount(o, group.id) !== null) return projectSignedFrozenAmount(o, group.id);
  if (projectEstimateIsApproved(o)) return null;
  return projectFrozenApprovedAmount(o, group.id);
}
/** The frozen amount of the signed KP version for the service's latest approved volume, or null. */
function projectSignedFrozenAmount(o, serviceId) {
  const frozen = o?.serviceApprovedAmounts?.[serviceId];
  if (!frozen || frozen.source !== 'signed_proposal') return null;
  return projectFrozenApprovedAmount(o, serviceId);
}
function orderRevenue(o) {
  const whole=o;
  o=projectIncludedDirectionOrder(o);
  if (projectScopeApprovalsGateMoney(o)) {
    const groups = projectServiceGroups(o);
    const approved = new Set(groups.filter(g=>projectScopeApproved(o,g.id)).map(g=>g.id));
    // Round 8: an approved service at a changed price counts its frozen amount until «Подтвердить расчёт».
    let frozen = 0;
    const overridden = new Set();
    groups.forEach(g=>{ if(!approved.has(g.id)) return; const value=projectFrozenOverride(o,g); if(value!==null){ frozen+=value; approved.delete(g.id); overridden.add(g.id); } });
    const filtered = projectServicesOnlyOrder(o, approved);
    const waiting = groups.filter(g=>!approved.has(g.id)&&!overridden.has(g.id)).reduce((sum,g)=>sum+projectScopeApprovedAmount(o,g),0);
    const removed = projectScopeRemovedServices(whole).reduce((sum,item)=>sum+item.approvedAmount,0);
    return orderFilmRevenue(filtered)+orderExtraServicesRevenue(filtered)+frozen+waiting+removed;
  }
  return orderFilmRevenue(o) + orderExtraServicesRevenue(o);
}

function orderActualAreaSqft(o) {
  o=projectIncludedDirectionOrder(o);
  return (o.measurements?.rooms || []).reduce((sum, room) => sum + roomActualAreaSqft(room), 0);
}
function orderExtraServicesCost(o) {
  o=projectIncludedDirectionOrder(o);
  return projectOfferingLines(o).reduce((sum, line) => sum + (Number(line.qty) || 0) * serviceOfferingMaterialCost(line), 0);
}
function orderFilmCost(o) {
  o=projectIncludedDirectionOrder(o);
  if (o?.quickProjectImportedCompleted === true && Number.isFinite(o._historicalMaterialCost)) return Math.max(0, Number(o._historicalMaterialCost));
  if (o._inventoryDeducted && Number.isFinite(o._inventoryMaterialCost)) return o._inventoryMaterialCost;
  const cutCost = orderFilmCutMaterialCost(o);
  if (cutCost != null) return cutCost;
  return orderQuickLineMaterialCost(o) + (o.measurements?.rooms || []).reduce((sum, room) => sum + (room.windows || []).reduce((part,win)=>part+windowFilmCost(win),0),0);
}
function orderInstallerPayout(o) {
  return orderInstallerPayoutBreakdown(projectIncludedDirectionOrder(o)).total;
}

function projectQuickAddExpense(oid, type = 'delivery') {
  const o = getOrder(oid);
  if (!o || !(orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser()))) return;
  o.extraExpenses = o.extraExpenses || [];
  o.extraExpenses.push({ id: uid(), type, label: projectEstimateExpenseLabel(type), amount: 0, projectDirect: true, createdAt: new Date().toISOString() });
  projectEstimateMarkChanged(o, 'Добавлен прямой расход в быстром вводе');
  save(); refreshQuickProjectEntry(oid);
}

function projectQuickUpdateExpense(oid, expenseId, field, value) {
  const o = getOrder(oid);
  const expense = (o?.extraExpenses || []).find(item => item.id === expenseId);
  if (expense?.stageDerived) return alert('Измените подрядчика в этапе услуги.');
  if (!o || !expense || !(orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser()))) return;
  if (field === 'amount') expense.amount = Math.max(0, Number(value) || 0);
  if (field === 'type') {
    expense.type = value;
    expense.label = projectEstimateExpenseLabel(value);
  }
  if (field === 'label') expense.label = String(value || '').trim();
  projectEstimateMarkChanged(o, 'Изменён прямой расход в быстром вводе');
  save(); refreshQuickProjectEntry(oid);
}

function projectQuickDeleteExpense(oid, expenseId) {
  const o = getOrder(oid);
  if (!o || !(orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser()))) return;
  o.extraExpenses = (o.extraExpenses || []).filter(item => item.id !== expenseId);
  projectEstimateMarkChanged(o, 'Удалён прямой расход в быстром вводе');
  save(); refreshQuickProjectEntry(oid);
}

function projectEstimateAddExpense(oid, type = 'other') {
  const o = getOrder(oid);
  if (!o || !(orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser()))) return;
  o.extraExpenses = o.extraExpenses || [];
  o.extraExpenses.push({ id: uid(), type, label: projectEstimateExpenseLabel(type), amount: 0, projectDirect: true, createdAt: new Date().toISOString() });
  projectEstimateMarkChanged(o, 'Добавлен прямой расход проекта');
  save(); refreshProjectEstimateWorkspace(oid);
}

function projectEstimateUpdateExpense(oid, eid, field, value) {
  const o = getOrder(oid);
  const line = (o?.extraExpenses || []).find(e => e.id === eid);
  if (line?.stageDerived) return alert('Измените подрядчика в этапе услуги.');
  if (!o || !line || !(orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser()))) return;
  if (field === 'amount') line[field] = Math.max(0, parseFloat(value) || 0);
  else line[field] = value;
  if (field === 'type') line.label = projectEstimateExpenseLabel(value);
  projectEstimateMarkChanged(o, 'Изменён прямой расход проекта');
  save(); refreshProjectEstimateWorkspace(oid);
}

function projectEstimateDeleteExpense(oid, eid) {
  const o = getOrder(oid);
  if (!o || !(orderUserCanSeeMoney(o,currentUser()) && orderUserCanManage(currentUser()))) return;
  o.extraExpenses = (o.extraExpenses || []).filter(e => e.id !== eid);
  projectEstimateMarkChanged(o, 'Удалён прямой расход проекта');
  save(); refreshProjectEstimateWorkspace(oid);
}

function orderInstallerPayoutBreakdown(o) {
  if (projectStages(o).length) {
    const ids=[...new Set([...(o.installerIds||[]),...projectStages(o).flatMap(s=>s.installerIds||[])])];
    const byInstaller=ids.map(userId=>({userId,name:getUser(userId)?.name || 'Специалист',amount:orderInstallerPayoutForUser(o,userId)}));
    return {total:byInstaller.reduce((sum,p)=>sum+p.amount,0)+projectStages(o).reduce((sum,s)=>sum+projectStageReferenceAmount(o,s),0),byInstaller,source:'SERVICE_STAGES'};
  }
  const installerIds = [...new Set((o?.installerIds || []).filter(Boolean))];
  if (!installerIds.length) {
    const windows = measureAllWindows(o);
    const total = (windows.reduce((sum, { win }) => sum + windowInstallerPayout(win), 0)
      + projectActiveQuickLines(o).filter(line => line.unit === 'sqft').reduce((sum, line) => {
        return sum + (Number(line.qty) || 0) * installerRateForQuickLine(null, line);
      }, 0)) * installerComplexityFactor(o);
    const work = orderAdditionalWorkPayoutForUser(o, null, 1);
    return { total: total + work, byInstaller: [], source: 'REFERENCE_DEFAULT' };
  }
  const byInstaller = installerIds.map(userId => {
    const user = getUser(userId);
    return { userId, name: user?.name || 'Исполнитель', amount: orderInstallerPayoutForUser(o, userId) };
  });
  return { total: byInstaller.reduce((sum, row) => sum + row.amount, 0), byInstaller, source: 'EMPLOYEE_REFERENCE' };
}

function projectFinanceDirectCost(o) {
  const payments=(db.finance?.transactions||[]).filter(t=>t.type==='expense'&&t.scope!=='personal'&&t.orderId===o.id&&t.category==='project_expense');
  // Owner, 2026-12-20: «Выезд» and «Расходники» rows are counted by orderGasExpense and
  // orderConsumablesExpense; here only what was paid above their plan, so neither counts twice.
  const ownFormula=e=>e.type==='gas'||e.type==='consumables';
  const expenses=(o.extraExpenses||[]).filter(e=>!ownFormula(e));
  const planned=expenses.reduce((sum,e)=>sum+Math.max(Number(e.amount)||0,payments.filter(t=>t.projectExpenseId===e.id).reduce((n,t)=>n+(Number(t.amount)||0),0)),0);
  const legacy=payments.filter(t=>t.projectExpenseId===undefined).reduce((sum,t)=>sum+(Number(t.amount)||0),0);
  const newCosts=payments.filter(t=>t.projectExpenseId!==undefined&&!(o.extraExpenses||[]).some(e=>e.id===t.projectExpenseId)).reduce((sum,t)=>sum+(Number(t.amount)||0),0);
  const gasSurplus=(o.extraExpenses||[]).filter(ownFormula).reduce((sum,e)=>sum+Math.max(0,payments.filter(t=>t.projectExpenseId===e.id).reduce((n,t)=>n+(Number(t.amount)||0),0)-(Number(e.amount)||0)),0);
  return Math.max(planned,legacy)+newCosts+gasSurplus;
}
function orderManualExpensesTotal(o) {
  return projectFinanceDirectCost(o);
}
function financeProjectExpenseOptions() {
  const select=document.getElementById('fin-project-expense'),oid=document.getElementById('fin-order')?.value;
  if(!select)return;
  select.innerHTML='<option value="">Новый расход</option>'+(getOrder(oid)?.extraExpenses||[]).map(e=>`<option value="${academyEsc(e.id)}">${academyEsc(e.label || 'Расход')} · ${fmtMoney(e.amount)}</option>`).join('');
}
function financeVoiceDraft(text) {
  const amount=String(text||'').match(/(?:\$\s*|сумм[ауы]\s*|расход\s*|потратил[аи]?\s*)(\d+(?:[.,]\d{1,2})?)/i) || String(text||'').match(/(\d+(?:[.,]\d{1,2})?)\s*(?:доллар|usd|бакс)/i);
  const matches=(db.orders||[]).filter(o=>o.number&&new RegExp('(?:проект|заказ|project)\\s*(?:номер\\s*)?'+String(o.number).replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\w-])','i').test(text));
  return {amount:amount?Number(amount[1].replace(',','.')):null,orderId:matches.length===1?matches[0].id:'',note:String(text||'').trim()};
}
function financeApplyVoiceDraft(text) {
  const draft=financeVoiceDraft(text);
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.value=value;};
  set('fin-type','expense');set('fin-category','project_expense');set('fin-amount',draft.amount||'');set('fin-order',draft.orderId);set('fin-note',draft.note);
  financeProjectExpenseOptions();
  const status=document.getElementById('fin-voice-status');if(status)status.textContent='Черновик готов. Проверьте сумму, проект, счёт и сохраните операцию.';
}
function financeStartVoiceDraft() {
  const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
  if(!Recognition){const text=prompt('Продиктуйте через микрофон клавиатуры или введите расход, сумму и номер проекта');if(text)financeApplyVoiceDraft(text);return;}
  const r=new Recognition();r.lang='ru-RU';r.interimResults=false;
  const status=document.getElementById('fin-voice-status');if(status)status.textContent='Слушаю…';
  r.onresult=e=>financeApplyVoiceDraft(e.results[0][0].transcript);
  r.onerror=()=>{if(status)status.textContent='Не удалось распознать. Введите данные в форме или повторите запись.';};
  r.start();
}

function financeOpenTransactionModal() {
  const accounts = financeData().accounts.filter(a => a.active !== false && a.id !== 'fin_unallocated');
  if (!accounts.length) { financeOpenAccountModal(); return; }
  const accountOptions = accounts.map(a => `<option value="${a.id}">${academyEsc(a.name)}</option>`).join('');
  const categoryOptions = FINANCE_CATEGORY_OPTIONS.map(([key, label]) => `<option value="${key}">${academyEsc(label)}</option>`).join('');
  const orderOptions = (db.orders || []).slice().sort((a,b) => financeDate(b.createdAt)-financeDate(a.createdAt))
    .map(o => `<option value="${o.id}">${academyEsc(o.number || o.id)} · ${academyEsc(getClient(o.clientId)?.name || '')}</option>`).join('');
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content p-6" style="max-width:38rem">
    <div class="flex items-center justify-between gap-3 mb-3"><div><h3 class="font-semibold text-lg">Новая операция</h3><p class="text-xs text-gray-500">Только фактическое движение денег</p></div><button class="btn-ghost" onclick="closeModal()">✕</button></div>
    <button class="btn-ghost mb-2" onclick="financeStartVoiceDraft()">🎙 Продиктовать расход</button><p id="fin-voice-status" class="text-xs text-gray-500"></p><div class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div><label>Тип</label><select id="fin-type" onchange="financeTransactionTypeChanged()"><option value="income">Приход</option><option value="expense">Расход</option><option value="transfer">Перевод</option></select></div>
      <div><label>Сумма ($)</label><input id="fin-amount" type="number" min="0" step="0.01" placeholder="0.00"></div>
      <div><label>Дата</label><input id="fin-date" type="date" value="${new Date().toISOString().slice(0,10)}"></div>
      <div><label>Счёт / касса</label><select id="fin-account">${accountOptions}</select></div>
      <div id="fin-to-wrap" style="display:none"><label>На счёт</label><select id="fin-to-account">${accountOptions}</select></div>
      <div id="fin-category-wrap"><label>Категория</label><select id="fin-category" onchange="financeTransactionCategoryChanged()">${categoryOptions}</select></div>
      <div><label>Связать с заказом</label><select id="fin-order" onchange="financeProjectExpenseOptions()"><option value="">Без заказа</option>${orderOptions}</select></div>
      <div><label>Оплата существующего расхода проекта<select id="fin-project-expense"><option value="">Новый расход</option></select></label></div><div><label>Чьи деньги</label><select id="fin-scope"><option value="business">Бизнес</option><option value="personal">Личное / изъятие владельца</option></select></div>
      <div><label>Характер расхода</label><select id="fin-behavior"><option value="variable">Переменный</option><option value="fixed">Постоянный</option></select></div>
      <div><label>Поставщик / получатель</label><input id="fin-vendor" placeholder="Например, Sunbelt или Google"></div>
      <div><label>Теги</label><input id="fin-tags" placeholder="smart, склад, срочно"></div>
      <div class="md:col-span-2"><label>Комментарий</label><input id="fin-note" placeholder="Назначение платежа"></div>
    </div>
    <div class="flex justify-end gap-2 mt-4"><button class="btn-ghost" onclick="closeModal()">Отмена</button><button class="btn-primary" onclick="financeSaveTransaction()">Сохранить операцию</button></div>
  </div></div>`;
  render();
}

function financeSaveTransaction() {
  const type = document.getElementById('fin-type')?.value;
  const amount = Math.abs(Number(document.getElementById('fin-amount')?.value) || 0);
  const accountId = document.getElementById('fin-account')?.value;
  const toAccountId = type === 'transfer' ? document.getElementById('fin-to-account')?.value : '';
  if (!['owner','manager'].includes(currentUser()?.role)) return;
  if (!Number.isFinite(amount)) return alert('Некорректная сумма');
  if (!amount) return alert('Укажите сумму больше нуля');
  if (!accountId) return alert('Выберите счёт');
  if (type === 'transfer' && (!toAccountId || toAccountId === accountId)) return alert('Для перевода выберите другой счёт');
  financeData().transactions.push({
    id: 'fin_' + uid(), type, amount,
    date: document.getElementById('fin-date')?.value || new Date().toISOString().slice(0,10),
    accountId, toAccountId: toAccountId || null,
    category: type === 'transfer' ? 'transfer' : (document.getElementById('fin-category')?.value || 'other'),
    projectExpenseId: document.getElementById('fin-project-expense')?.value || null,
    orderId: document.getElementById('fin-order')?.value || null,
    scope: document.getElementById('fin-scope')?.value || 'business',
    costBehavior: document.getElementById('fin-behavior')?.value || 'variable',
    vendor: document.getElementById('fin-vendor')?.value?.trim() || '',
    tags: financeTags(document.getElementById('fin-tags')?.value || ''),
    note: document.getElementById('fin-note')?.value?.trim() || '',
    source: 'manual', createdAt: new Date().toISOString(), createdBy: state.currentUserId,
  });
  save(); closeModal(); render();
}

function financeSystemRows() {
  const manual = financeManualRows();
  const rows = [];
  const unallocated = 'fin_unallocated';

  ensureWarehouseReceipts().forEach(receipt => {
    rows.push({
      id: `sys_warehouse_receipt_${receipt.id}`, type: 'expense', amount: Math.max(0, Number(receipt.total) || 0),
      date: receipt.date || receipt.createdAt, accountId: receipt.accountId || unallocated,
      category: receipt.kind === 'tool' ? 'tools' : 'inventory_purchase',
      inventoryId: receipt.inventoryId || null, warehouseReceiptId: receipt.id,
      scope: 'business', costBehavior: 'variable', tags: ['склад', receipt.kind === 'tool' ? 'инструмент' : 'закупка'],
      vendor: db.vendors?.find(v => v.id === receipt.vendorId)?.name || '',
      note: `Приход · ${receipt.itemName || 'склад'}${receipt.reference ? ` · ${receipt.reference}` : ''}`,
      source: 'warehouse_receipts', sourceLabel: 'Склад', editable: false,
    });
  });

  // Client money: the order is authoritative. A linked manual bank operation
  // allocates that receipt to an account and reduces the unallocated remainder.
  (db.orders || []).forEach(o => {
    const paid = Math.max(0, Number(o.paid) || 0);
    const linked = financeLinkedAmount(manual, t => t.type === 'income' && t.orderId === o.id);
    const remainder = Math.max(0, paid - linked);
    if (remainder > 0) rows.push({
      id: `sys_order_${o.id}`, type: 'income', amount: remainder,
      date: o.paidAt || o.stripe?.paidAt || o.depositReceivedAt || o.updatedAt || o.createdAt,
      accountId: unallocated, category: 'client_payment', orderId: o.id,
      scope: 'business', costBehavior: 'variable', tags: ['клиент', 'заказ'],
      note: `Оплата клиента · ${o.number || o.id}`, source: 'orders', sourceLabel: 'Заказы', editable: false,
    });
  });

  // Stock receipts represent actual purchases. Material consumption remains a
  // project-cost metric and is not charged to cash a second time.
  (db.inventory || []).forEach(r => {
    if (ensureWarehouseReceipts().some(receipt => receipt.inventoryId === r.id)) return;
    const cost = Math.max(0, Number(r.costTotal) || 0);
    const linked = financeLinkedAmount(manual, t => t.type === 'expense' && t.inventoryId === r.id);
    const remainder = Math.max(0, cost - linked);
    if (remainder > 0) rows.push({
      id: `sys_inventory_${r.id}`, type: 'expense', amount: remainder,
      date: r.dateReceived || r.createdAt, accountId: unallocated,
      category: 'inventory_purchase', inventoryId: r.id,
      scope: 'business', costBehavior: 'variable', tags: ['склад', 'материал'],
      note: `Закупка рулона${r.lotNumber ? ` · ${r.lotNumber}` : ''}`,
      source: 'inventory', sourceLabel: 'Склад', editable: false,
    });
  });

  // Only confirmed payouts are cash out. New payouts have a batch record so
  // fixed salary (which is not tied to an order) is also captured correctly.
  (db.payrollPayments || []).forEach(p => {
    const linked = financeLinkedAmount(manual, t => t.type === 'expense' && t.payrollPaymentId === p.id);
    const remainder = Math.max(0, (Number(p.amount) || 0) - linked);
    if (remainder > 0) rows.push({
      id: `sys_payroll_payment_${p.id}`, type: 'expense', amount: remainder,
      date: p.paidAt, accountId: unallocated, category: 'payroll', payrollPaymentId: p.id,
      scope: 'business', costBehavior: 'variable', tags: ['зарплата'],
      note: `Выплата · ${getUser(p.userId)?.name || 'сотрудник'}`,
      source: 'payroll', sourceLabel: 'Зарплата', editable: false,
    });
  });

  // Compatibility with payouts created before payment batches existed.
  (db.orders || []).forEach(o => {
    const paidPayouts = (o.payouts || []).filter(p => p.paid && !p.paymentBatchId);
    const total = paidPayouts.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    const linked = financeLinkedAmount(manual, t => t.type === 'expense' && t.orderId === o.id && t.category === 'payroll');
    const remainder = Math.max(0, total - linked);
    if (remainder > 0) rows.push({
      id: `sys_payroll_${o.id}`, type: 'expense', amount: remainder,
      date: paidPayouts.map(p => p.paidAt).filter(Boolean).sort().pop() || o.installationDoneAt || o.createdAt,
      accountId: unallocated, category: 'payroll', orderId: o.id,
      scope: 'business', costBehavior: 'variable', tags: ['зарплата', 'заказ'],
      note: `Выплаченная зарплата · ${o.number || o.id}`,
      source: 'payroll', sourceLabel: 'Зарплата', editable: false,
    });
  });

  // Costs accrue on completion; only paid obligations create cash rows.
  (db.orders || []).forEach(o => {
    const paid=(o.extraExpenses||[]).filter(e=>e.paid===true||e.paidAt);
    const manualPayments=manual.filter(t=>t.type==='expense'&&t.orderId===o.id&&t.category==='project_expense');
    const total=paid.reduce((sum,e)=>sum+Math.max(0,(Number(e.amount)||0)-manualPayments.filter(t=>t.projectExpenseId===e.id).reduce((n,t)=>n+(Number(t.amount)||0),0)),0);
    const legacy=manualPayments.filter(t=>t.projectExpenseId===undefined).reduce((sum,t)=>sum+(Number(t.amount)||0),0);
    const remainder=Math.max(0,total-legacy);
    if(remainder>0)rows.push({id:`sys_expense_${o.id}`,type:'expense',amount:remainder,date:paid.map(e=>e.paidAt||e.date||e.createdAt).filter(Boolean).sort().pop()||o.updatedAt||o.createdAt,accountId:unallocated,category:'project_expense',orderId:o.id,scope:'business',costBehavior:'variable',tags:['заказ'],note:`Расходы по объекту · ${o.number||o.id}`,source:'orders',sourceLabel:'Заказы',editable:false});
  });
  return rows;
}

// Owner, 2026-11-27: «у монтажников не должно быть "Электромонтажа 300" — 300 в день
// они не должны видеть». A price typed into a service name is dropped for anyone who does
// not see the project's money; the installer sees his own payout on his task card.
function calendarServiceName(name) {
  const text = String(name || '').trim();
  let role = '';
  try { role = currentUser()?.role || ''; } catch (_) { role = ''; }
  if (['owner', 'manager'].includes(role)) return text;
  const cleaned = text.replace(/(^|\s)\$?\d+(?:[.,]\d+)?\s*\$?(?=\s|$)/g, '$1').replace(/\s{2,}/g, ' ').trim();
  return cleaned || 'Работы по проекту';
}
// Owner, 2026-11-27: one visit showed four times on the 12th. Services of one project
// booked for the same moment with the same crew are one trip: one card, names joined.
function calendarMergeSameVisit(events) {
  const merged = new Map();
  for (const ev of events) {
    const crew = [...(ev.o?.installerIds || []), ...(ev.o?.hiredNames || [])].map(String).sort().join(',');
    // Owner, 2026-12-23: several services of one project on the same day stay separate cards.
    const service = String(ev.service?.name || ev.id || '');
    const key = `${ev.dt.getTime()}|${crew}|${service}`;
    const first = merged.get(key);
    if (!first) { merged.set(key, { ...ev, service: ev.service ? { ...ev.service } : ev.service }); continue; }
    const names = new Set(String(first.service?.name || first.note || '').split(' · ').filter(Boolean));
    String(ev.service?.name || ev.note || '').split(' · ').filter(Boolean).forEach(n => names.add(n));
    const joined = [...names].join(' · ');
    first.note = joined;
    if (first.service) {
      first.service.name = joined;
      first.service.days = Math.max(first.service.days || 1, ev.service?.days || 1);
      if (ev.service?.kind && ev.service.kind !== 'film') first.service.kind = ev.service.kind;
    }
  }
  return [...merged.values()];
}

function calendarEventsForOrder(o, type) {
  const info = orderEventInfo(type);
  if(type==='install' && projectStages(o).length && o.status!=='proposal_accepted') {
    const stageServices=new Set(projectStages(o).map(s=>s.serviceId));
    const staged=projectStages(o).filter(s=>s.startsAt).map(s=>({o:{...o,installerIds:s.installerIds || [],installationAt:s.startsAt,installationDurationMinutes:Math.max(1,(Date.parse(s.endsAt)-Date.parse(s.startsAt))/60000),stageId:s.id,stageTitle:s.title},dt:new Date(s.startsAt),kind:type,info,id:o.id+'_stage_'+s.id,note:s.title,stageId:s.id,title:s.title}));
    const unstaged={...projectStageUnstagedOrder(o),serviceSchedules:(o.serviceSchedules||[]).filter(p=>!stageServices.has(p.id))};
    return staged.concat(unstaged.serviceSchedules.length?calendarEventsForOrder(unstaged,type):[]);
  }
  // A plan at «КП принято» is a draft until «Подтвердить монтаж».
  if (type === 'install' && o.status === 'proposal_accepted' && o.serviceSchedules?.length) return [];
  if (type === 'install' && o.serviceSchedules?.length) {
    return calendarMergeSameVisit(projectServiceGroups(o).flatMap(group => {
      const assignment = projectServiceAssignment(o, group);
      const dt = new Date(assignment.installationAt);
      if (!assignment.installationAt || Number.isNaN(dt.getTime())) return [];
      const scoped = { ...o, installerIds: assignment.installerIds || [], hiredNames: assignment.hiredNames || [], installationAt: assignment.installationAt };
      // A service that runs several days shows on each of them (Owner, 2026-10-25).
      const kind = typeof installWorkKind === 'function' ? installWorkKind(group) : 'film';
      const end = typeof installPlanEnd === 'function' ? installPlanEnd(assignment) : null;
      const dayKey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
      const days = [new Date(dt)];
      const cursor = new Date(dt);
      while (end && days.length < 14) {
        cursor.setDate(cursor.getDate() + 1);
        cursor.setHours(dt.getHours(), dt.getMinutes(), 0, 0);
        if (dayKey(cursor) > dayKey(end)) break;
        days.push(new Date(cursor));
      }
      const name = calendarServiceName(group.name);
      return days.map((day, index) => ({ id: `${o.id}_service_${group.id}${index ? `_${index}` : ''}`, o: scoped, kind: type, dt: day, info, note: name, service: { name, kind, end, day: index + 1, days: days.length } }));
    }));
  }
  return calendarEventDatesForOrder(o, type).map((x, idx) => ({
    id: `${o.id}_${type}_${x.source || idx}`,
    o,
    kind: type,
    dt: new Date(x.at),
    info,
    note: x.note || '',
  })).filter(ev => !Number.isNaN(ev.dt.getTime()));
}

function projectCardUpcomingVisits(o, now = Date.now()) {
  return projectCardVisits(o,projectLines(o).filter(l=>projectStages(o,l.key).length || projectServiceProgress(o,l.key).status!=='done')).filter(v=>Date.parse(v.at)>=now);
}

function projectExpenseTypes() {
  return [
    ['material','Материалы'],['labor','Работа'],['equipment','Оборудование'],['rent','Аренда'],
    ['subcontractor','Субподрядчик'],['delivery','Доставка'],['consumables','Расходники'],
    ['customs','Таможня'],['gas','Бензин'],['other','Другое'],
  ];
}
function projectExpenseScopeValue(expense) {
  if (expense.serviceId) return `service:${expense.serviceId}`;
  if (expense.direction) return `direction:${expense.direction}`;
  return 'project';
}
function projectExpenseScopeOptions(o, expense) {
  const directions = projectDirectionGroups(o);
  return `<option value="project" ${projectExpenseScopeValue(expense)==='project'?'selected':''}>Весь проект</option>${directions.map(direction=>`<option value="direction:${academyEsc(direction.key)}" ${projectExpenseScopeValue(expense)===`direction:${direction.key}`?'selected':''}>${direction.icon} ${academyEsc(direction.title)}</option>`).join('')}${directions.flatMap(direction=>direction.lines.map(line=>`<option value="service:${academyEsc(line.key)}" ${projectExpenseScopeValue(expense)===`service:${line.key}`?'selected':''}>↳ ${academyEsc(line.name)}</option>`)).join('')}`;
}
function projectDirectExpensesHtml(o) {
  const rows=(o.extraExpenses||[]).map(e=>{
    const planned=Number(e.plannedAmount ?? e.amount)||0;
    const actual=Number(e.actualAmount)||(e.actual?Number(e.amount)||0:0);
    return `<div class="project-expense-row" data-project-expense="${e.id}">
      <label>Категория<select onchange="projectEditDirectExpense('${o.id}','${e.id}','type',this.value)" ${e.stageDerived?'disabled':''}>${projectExpenseTypes().map(([value,label])=>`<option value="${value}" ${e.type===value?'selected':''}>${label}</option>`).join('')}</select></label>
      <label>Расход<input value="${academyEsc(e.label||'')}" onchange="projectEditDirectExpense('${o.id}','${e.id}','label',this.value)" ${e.stageDerived?'disabled':''}></label>
      <label>План, $<input type="number" min="0" value="${planned}" onchange="projectEditDirectExpense('${o.id}','${e.id}','plannedAmount',this.value)" ${e.stageDerived?'disabled':''}></label>
      <label>Факт, $<input type="number" min="0" value="${actual}" onchange="projectEditDirectExpense('${o.id}','${e.id}','actualAmount',this.value)" ${e.stageDerived?'disabled':''}></label>
      <label>Отнести к<select onchange="projectEditDirectExpense('${o.id}','${e.id}','scope',this.value)" ${e.stageDerived?'disabled':''}>${projectExpenseScopeOptions(o,e)}</select></label>
      ${!e.stageDerived?`<button class="btn-ghost text-red-600" onclick="projectEditDirectExpense('${o.id}','${e.id}','delete','')">Удалить</button>`:'<span class="text-xs">Из этапа</span>'}
    </div>`;
  }).join('');
  const planned=(o.extraExpenses||[]).reduce((sum,e)=>sum+(Number(e.plannedAmount??e.amount)||0),0);
  const actual=(o.extraExpenses||[]).reduce((sum,e)=>sum+(Number(e.actualAmount)||(e.actual?Number(e.amount)||0:0)),0);
  return `<section class="project-expenses" data-project-direct-expenses><div class="project-expenses-head"><div><h4 class="font-bold">Расходы проекта</h4><div class="text-xs text-gray-500">План и факт учитываются один раз; расход можно закрепить за проектом, направлением или услугой.</div></div><strong>${fmtMoney(planned)} план · ${fmtMoney(actual)} факт</strong></div>${rows||'<div class="text-sm text-gray-500 mt-2">Прямых расходов пока нет.</div>'}<button class="btn-ghost mt-2" onclick="projectEditDirectExpense('${o.id}','','add','')">+ Добавить расход</button></section>`;
}
function projectEditDirectExpense(oid,eid,field,value) {
  const o=getOrder(oid);if(!o||!orderUserCanManage(currentUser())||!orderUserCanSeeMoney(o,currentUser()))return;
  o.extraExpenses||=[];const e=o.extraExpenses.find(e=>e.id===eid);if(e?.stageDerived)return;
  if(field==='add')o.extraExpenses.push({id:uid(),type:'other',label:'Прямой расход',plannedAmount:0,actualAmount:0,amount:0,actual:false,projectDirect:true,createdAt:new Date().toISOString()});
  else if(field==='delete')o.extraExpenses=o.extraExpenses.filter(e=>e.id!==eid);
  else if(e&&field==='scope'){
    delete e.serviceId;delete e.direction;
    if(String(value).startsWith('service:'))e.serviceId=String(value).slice(8);
    if(String(value).startsWith('direction:'))e.direction=String(value).slice(10);
  } else if(e&&['plannedAmount','actualAmount'].includes(field)){
    e[field]=Math.max(0,Number(value)||0);
    e.actual=Number(e.actualAmount)>0;
    e.amount=e.actual?Number(e.actualAmount):Number(e.plannedAmount);
  } else if(e&&['label','type'].includes(field))e[field]=String(value).slice(0,160);
  projectEstimateMarkChanged(o,'Изменены расходы проекта');
  save();if(['add','delete','scope'].includes(field)){preservePositionForNextRender();render();}
}

function projectServiceScope(o, group) {
  const bases = { actualWidth:'width',actualHeight:'height',actualQty:'qty' };
  const pick = (item, fields) => Object.fromEntries(fields.filter(field => item?.[field] !== undefined && !(bases[field] && (Number(item[field])<=0 || Number(item[field])===Number(item[bases[field]])))).map(field=>[field,item[field]]));
  // Each window with its room (where the work is); their order is not part of it.
  const rooms = new Map(measureAllWindows(o).map(({ room, win }) => [win, room?.id ?? null]));
  const byId = (a, b) => String(a.id ?? '').localeCompare(String(b.id ?? ''));
  return JSON.stringify([...group.windows.map(win => ({ ...pick(win, PROJECT_SCOPE_WINDOW_FIELDS), roomId: rooms.get(win) ?? null })).sort(byId), ...group.lines.map(line => pick(line, PROJECT_SCOPE_LINE_FIELDS))], (_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
}

// ---------- DIRECTION WINDOW (Owner, 2026-10-24) ----------
// «Когда выбираешь направление, оно должно открываться в окне отдельно и
// добавлять свои услуги». Each direction of a project opens in its own window
// with three steps — Услуги → Замер → Цена — showing only that direction's
// services, windows and money, in the direction's colour. The CRM's look stays
// as it is: the window reuses the calculation workspace frame.
function projectDirectionWindowSteps() {
  return [{ id: 'services', label: 'Услуги' }, { id: 'measure', label: 'Замер' }, { id: 'price', label: 'Цена' }];
}
function projectDirectionWindowData(o, directionKey) {
  const lines = projectLines(o);
  const pending = projectPendingSizedServices(o);
  const direction = projectDirectionGroups(o, lines, pending).find(item => item.key === directionKey)
    || { ...projectLineDirectionInfo({ direction: directionKey }), lines: [], pending: [] };
  const windows = measureAllWindows(o).filter(({ win }) => projectLineDirectionInfo({ direction: win.measureScope || o.serviceType, offeringId: win.offeringId }).key === directionKey);
  const sized = direction.lines.filter(line => line.kind === 'windows').length + direction.pending.length;
  const unsized = windows.filter(({ win }) => typeof windowSizeEntered === 'function' && !windowSizeEntered(win)).length;
  const total = projectDirectionExcluded(o, directionKey) ? 0 : direction.lines.filter(line => !line.excluded && line.kind !== 'included').reduce((sum, line) => sum + (Number(line.price) || 0), 0);
  const done = {
    services: direction.lines.length + direction.pending.length > 0,
    measure: !sized || (windows.length > 0 && !unsized && !direction.pending.length),
    price: total > 0 && !direction.pending.length,
  };
  return { direction, windows, total, done, unsized };
}
function openProjectDirectionWindow(oid, directionKey, step = '') {
  const o = getOrder(oid);
  if (!o) return;
  const prev = state._directionWindow;
  const current = step || (prev && prev.oid === oid && prev.key === directionKey ? prev.step : '') || 'services';
  const pick = prev && prev.oid === oid && prev.key === directionKey ? prev.pick || '' : '';
  state._directionWindow = { oid, key: directionKey, step: current, pick };
  state.modal = projectDirectionWindowHtml(o, directionKey, current);
  render();
}
function closeProjectDirectionWindow() {
  state._directionWindow = null;
  closeModal();
}
function returnToProjectDirectionWindow() {
  const w = state._directionWindow;
  if (!w || !getOrder(w.oid)) return false;
  openProjectDirectionWindow(w.oid, w.key, w.step);
  return true;
}
function projectDirectionWindowAddService(oid, directionKey) {
  state._directionWindow = { ...(state._directionWindow || {}), oid, key: directionKey, step: 'services' };
  openServiceCashier(oid, 'direction');
  serviceCashierPick('direction', directionKey);
}
function projectDirectionWindowMeasure(oid, directionKey) {
  state._directionWindow = { ...(state._directionWindow || {}), oid, key: directionKey, step: 'measure' };
  openManagerMeasureModal(oid);
  const o = getOrder(oid);
  if (o && orderMeasureScopes(o).includes(directionKey)) managerSelectMeasureScope(oid, directionKey);
}
/** What the ✕ in the direction window may take out: not a package part, not finished work. */
function projectDirectionLineRemovable(o, line) {
  if (!line || line.kind === 'included' || line.kind === 'quick') return false;
  if (projectServiceProgress(o, line.key).status === 'done') return false;
  return ['quantity', 'work'].includes(line.kind) ? !!line.sources?.[0]?.id && !line.sources[0].includedBy : line.kind === 'windows' && !!line.offeringId;
}
function projectDirectionRemoveLine(oid, directionKey, lineKey) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  const line = projectLines(o).find(item => item.key === lineKey);
  if (!projectDirectionLineRemovable(o, line)) return;
  if (line.kind === 'windows') {
    const count = line.windows.length;
    if (!confirm(`Убрать «${line.name}» из проекта? Размеры ${count} ${projectWindowsWord(count)} останутся в замере — им можно выбрать другую услугу.`)) return;
    measureAllWindows(o).forEach(({ win }) => { if (win.offeringId === line.offeringId) { win.offeringId = ''; win.catalogId = ''; } });
    projectForgetOffering(o, line.offeringId);
    syncProjectIncludedServices(o);
    projectPrunePlans(o);
    projectCardSyncCrew(o);
    projectEstimateMarkChanged(o, `Убрана услуга «${line.name}»`);
    save();
  } else {
    if (!confirm(`Убрать «${line.name}» из проекта?`)) return;
    projectCardDeleteService(oid, line.sources[0].id);
  }
  openProjectDirectionWindow(oid, directionKey, 'services');
}
function projectDirectionRemovePending(oid, directionKey, offeringId) {
  const o = getOrder(oid);
  if (!o) return;
  if (!confirm(`Убрать «${serviceOffering(offeringId)?.name || 'услугу'}» из проекта?`)) return;
  o.extraServices = (o.extraServices || []).filter(line => !(line.quickProjectLine && line.offeringId === offeringId));
  if (o.offeringMeasurementModes) delete o.offeringMeasurementModes[offeringId];
  projectCardRemovePending(oid, offeringId);
  openProjectDirectionWindow(oid, directionKey, 'services');
}

function projectServiceMeasurementMode(o, offering) {
  const explicit = o?.offeringMeasurementModes?.[offering.id] || '';
  if (explicit === 'quick' || explicit === 'detailed') return explicit;
  if (projectActiveQuickLines(o).some(line => line.offeringId === offering.id)) return 'quick';
  if (measureAllWindows(o).some(({ win }) => win.offeringId === offering.id)) return 'detailed';
  return '';
}

function projectChooseDetailedService(oid, offeringId, directionKey) {
  state._managerOfferingByOrder = state._managerOfferingByOrder || {};
  state._managerOfferingByOrder[oid] = offeringId;
  projectSetServiceMeasurementMode(oid, offeringId, 'detailed');
  projectDirectionWindowMeasure(oid, directionKey);
}

// «Быстро · общая площадь» is no longer offered for a new service (owner,
// 2026-12-17: «убери быструю площадь, это не нужно»): area comes from rooms and
// windows only, so there is no method to choose. A service that an older project
// already prices by total area keeps its quick editor, so no data is lost.
function projectServiceMeasurementModeHtml(o, offering, directionKey, edit) {
  const mode = projectServiceMeasurementMode(o, offering) || 'detailed';
  const line = projectQuickLines(o).find(item => item.offeringId === offering.id);
  const windows = measureAllWindows(o).filter(({ win }) => win.offeringId === offering.id);
  const area = windows.reduce((sum, { win }) => sum + windowActualAreaSqft(win), 0);
  const catalog = line ? projectQuickLineFilms(line) : [];
  const selected = line?.catalogId ? getCatalogItem(line.catalogId) : getCatalogItem(projectOfferingCatalogId(o, offering.id));
  const quickEditor = mode === 'quick' && line ? `<div class="rp-service-quick-grid">
      <label>Плёнка${typeof filmBrandPickerHtml === 'function' ? filmBrandPickerHtml(catalog, line.catalogId || '', projectFilmDraft(o.id, 'line:' + line.id, line.catalogId ? getCatalogItem(line.catalogId) : null), { category: `projectSetFilmDraft('${o.id}','line:${line.id}','category'`, brand: `projectSetFilmDraft('${o.id}','line:${line.id}','brand'`, query: `projectSetFilmDraft('${o.id}','line:${line.id}','query',this.value)`, pick: `projectEstimateUpdateQuickLine('${o.id}','${line.id}','catalogId'` }) : `<select aria-label="Плёнка для быстрого расчёта" onchange="projectEstimateUpdateQuickLine('${o.id}','${line.id}','catalogId',this.value)"><option value="">Выберите плёнку</option>${catalog.map(item => `<option value="${academyEsc(item.id)}" ${line.catalogId===item.id?'selected':''}>${academyEsc(catalogLabel(item))}</option>`).join('')}</select>`}</label>
      <label>Общая площадь, sq ft<input aria-label="Общая площадь услуги" type="number" min="0" step="0.01" value="${Number(line.qty)||0}" onchange="projectEstimateUpdateQuickLine('${o.id}','${line.id}','qty',this.value)"></label>
      <label>Цена / sq ft<input aria-label="Цена за квадратный фут" type="number" min="0" step="0.01" value="${Number(line.unitPrice)||0}" onchange="projectEstimateUpdateQuickLine('${o.id}','${line.id}','unitPrice',this.value)"></label>
      <label>Итого клиенту<input aria-label="Итого по услуге" type="number" min="0" step="0.01" value="${Number(line.price)||0}" onchange="projectEstimateUpdateQuickLine('${o.id}','${line.id}','price',this.value)"></label>
    </div><div class="rp-service-mode-note">${selected ? `Материал: ${academyEsc(catalogLabel(selected))}. ` : ''}Быстрый расчёт хранится как строка этой услуги и остаётся в проекте, даже если другая услуга рассчитана подробно.</div>` : '';
  const detailedEditor = mode === 'detailed' ? `<div class="rp-service-mode-note"><b>${windows.length} ${projectWindowsWord(windows.length)} · ${area.toFixed(2)} sq ft.</b> Плёнку можно задать для всей услуги, комнаты или отдельного окна.</div><button type="button" class="btn-ghost w-full" onclick="projectChooseDetailedService('${o.id}','${jsQuote(offering.id)}','${jsQuote(directionKey)}')">${windows.length ? 'Открыть комнаты и окна' : '+ Добавить комнату и окна'}</button>` : '';
  return `<section class="rp-service-mode" data-offering-mode="${academyEsc(offering.id)}">
    <div class="rp-service-mode-head"><div><b>${academyEsc(offering.name)}</b><span>${mode === 'quick' ? 'Расчёт по общей площади (сохранён в проекте)' : 'Комнаты и окна'}</span></div>${edit ? `<button type="button" class="rp-dirwin-remove" onclick="projectDirectionRemovePending('${o.id}','${jsQuote(directionKey)}','${jsQuote(offering.id)}')" aria-label="Убрать ${academyEsc(offering.name)}">✕</button>` : ''}</div>
    ${quickEditor}${detailedEditor}
  </section>`;
}

// Owner, 2026-12-17 (voice): «вопрос замера — это кто идёт: либо менеджер вносит замер, либо …». Asked once, while
// the direction has no windows yet.
// Owner, 2026-12-18 (voice): «я хотел выбрать замер, но он мне не дал и назначил только консультацию… если мы
// создаём проект вручную — человека уже проконсультировали, назначаем не консультацию, а замер». The consultation
// belongs to «Новые лиды»; here the second choice is always the measurer's visit.
function projectDirectionWhoMeasuresHtml(o, directionKey) {
  return `<div class="rp-dirwin-whomeasures" data-who-measures><div class="rp-dirwin-group">Кто делает замер?</div>
    <button type="button" class="rp-dirwin-who" data-who="manager" onclick="projectDirectionWindowMeasure('${o.id}','${jsQuote(directionKey)}')"><b>📏 Внесу размеры сам</b><span>Замер уже сделан или размеры есть — откроются окна и размеры.</span></button>
    <button type="button" class="rp-dirwin-who" data-who="visit" onclick="state._directionWindow=null; scheduleMeasurementPrompt('${o.id}')"><b>📐 Назначить замер</b><span>Дата, время и замерщик. Клиент получит уведомление.</span></button></div>`;
}
function projectDirectionWindowHtml(o, directionKey, step) {
  const tone = rpDir(directionKey);
  const money = orderUserCanSeeMoney(o, currentUser());
  const owner = currentUser()?.role === 'owner';
  const edit = money && !CLOSED_PROJECT_STATUSES.includes(o.status);
  const { direction, windows, total, done, unsized } = projectDirectionWindowData(o, directionKey);
  const steps = projectDirectionWindowSteps();
  const index = Math.max(0, steps.findIndex(item => item.id === step));
  const tabs = steps.map((item, i) => `<button type="button" class="rp-dirwin-step ${i === index ? 'current' : done[item.id] ? 'done' : ''}" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(directionKey)}','${item.id}')">${done[item.id] && i !== index ? '✓' : i + 1} ${item.label}</button>`).join('');
  const removeBtn = (onclick, name) => (edit && step === 'services' ? `<button type="button" class="rp-dirwin-remove" onclick="${onclick}" aria-label="Убрать ${academyEsc(name)}" title="Убрать из проекта">✕</button>` : '');
  const lineRemove = line => (projectDirectionLineRemovable(o, line) ? removeBtn(`projectDirectionRemoveLine('${o.id}','${jsQuote(directionKey)}','${jsQuote(line.key)}')`, line.name) : '');
  const lineRow = line => `<div class="rp-dirwin-row"><div><b>${line.kind === 'included' ? '↳ ' : ''}${academyEsc(line.name)}</b><span>${academyEsc(projectLineNote(line))}</span></div><div class="rp-dirwin-num">${academyEsc(projectLineQtyText(line))}${money ? `<b>${line.kind === 'included' ? 'в пакете' : fmtMoney(line.price)}</b>` : ''}</div>${lineRemove(line)}</div>`;
  const pendingRow = offering => { const film = getCatalogItem(projectOfferingCatalogId(o, offering.id)); return `<div class="rp-dirwin-row pending"><div><b>${academyEsc(offering.name)}</b><span>${film ? academyEsc(catalogLabel(film)) : 'материал уточним на замере'}</span></div>${(typeof offeringWindowCandidates === 'function' && offeringWindowCandidates(o, offering).length) ? `<button type="button" class="btn-ghost text-xs" onclick="openOfferingWindowsPicker('${o.id}','${jsQuote(offering.id)}','direction')">Выбрать окна</button>` : '<div class="rp-dirwin-num">нужен замер</div>'}${removeBtn(`projectDirectionRemovePending('${o.id}','${jsQuote(directionKey)}','${jsQuote(offering.id)}')`, offering.name)}</div>`; };
  const sizedOfferings = projectSelectedSizedOfferings(o, directionKey);
  const sizedIds = new Set(sizedOfferings.map(offering => offering.id));
  let body = '';
  if (step === 'measure') {
    const rooms = new Map();
    windows.forEach(({ room, win }) => { if (!rooms.has(room.id)) rooms.set(room.id, { room, list: [] }); rooms.get(room.id).list.push(win); });
    const unit = db.settings?.inputUnits === 'inches' ? 'in' : 'mm';
    const size = win => (typeof windowSizeEntered === 'function' && !windowSizeEntered(win)) ? 'размер не внесён' : `${measureMmToInput(win.width)} × ${measureMmToInput(win.height)} ${unit}${Number(win.qty) > 1 ? ` · ${win.qty} шт.` : ''} · ${windowAreaSqft(win).toFixed(1)} sq ft`;
    body = `<p class="rp-dirwin-hint">Только окна этого направления. Окна других направлений — в их окнах.</p>
      ${[...rooms.values()].map(({ room, list }) => `<div class="rp-dirwin-group">${academyEsc(room.name || 'Помещение')} · ${list.length} ${projectWindowsWord(list.length)}</div>${list.map(win => `<div class="rp-dirwin-row"><div><b>${academyEsc(win.name || 'Окно')}</b><span>${academyEsc(size(win))}</span></div><div class="rp-dirwin-num">${windowMeasurementIsVerified(win) ? '<span class="rp-dirwin-ok">✓ точно</span>' : '<span class="rp-dirwin-wait">от клиента</span>'}</div></div>`).join('')}`).join('') || '<div class="rp-dirwin-empty">Окон этого направления пока нет.</div>'}
      ${unsized ? `<div class="rp-dirwin-warn">Без размеров: ${unsized} ${projectWindowsWord(unsized)}</div>` : ''}
      ${windows.length || !edit ? `<button type="button" class="btn-ghost w-full mt-2" onclick="projectDirectionWindowMeasure('${o.id}','${jsQuote(directionKey)}')">${windows.length ? 'Открыть замер этого направления' : '+ Внести окна этого направления'}</button>` : projectDirectionWhoMeasuresHtml(o, directionKey)}`;
  } else if (step === 'price') {
    const cost = direction.lines.reduce((sum, line) => sum + (Number(line.materialCost) || 0) + (Number(line.installerPay) || 0), 0);
    // Owner, 2026-10-26: the manager sees the price sheet and types a price by hand.
    body = `<p class="rp-dirwin-hint">${edit ? 'Цена из прайса — её можно поменять вручную: впишите цену за единицу, сумма пересчитается.' : 'Цена посчитана из услуг и замера этого направления.'}</p>
      ${direction.lines.map(line => (edit && money && !line.excluded ? projectPriceRowHtml(o, directionKey, line) : lineRow(line))).join('')}${direction.pending.map(pendingRow).join('')}
      ${money ? `<div class="rp-dirwin-total"><span>Итого направление</span><b>${fmtMoney(total)}</b></div>` : ''}
      ${owner && total > 0 ? `<div class="rp-dirwin-owner"><div class="rp-dirwin-group">Видит только владелец</div><div class="rp-dirwin-row"><div><b>Материал и специалисты по установке</b><span>по строкам направления</span></div><div class="rp-dirwin-num"><b>${fmtMoney(cost)}</b></div></div><div class="rp-dirwin-row"><div><b>Прямая маржа</b><span>без общих расходов проекта</span></div><div class="rp-dirwin-num"><b>${fmtMoney(total - cost)} · ${total ? Math.round((total - cost) / total * 100) : 0}%</b></div></div></div>` : ''}
      ${money ? `<button type="button" class="btn-ghost w-full mt-2" onclick="state._directionWindow=null;openProjectEstimateWorkspace('${o.id}')">Полный расчёт проекта и КП</button>` : ''}`;
  } else {
    const excludedDir = projectDirectionExcluded(o, directionKey);
    body = `<div class="rp-dirwin-sub">В проекте</div>
      ${sizedOfferings.length && primaryServiceInfo(directionKey)?.catalogCategory && typeof projectFilmBarHtml === 'function' ? projectFilmBarHtml(o, directionKey, edit) : ''}
      ${sizedOfferings.map(offering => projectServiceMeasurementModeHtml(o, offering, directionKey, edit)).join('')}
      ${direction.lines.filter(line => !['quick','windows'].includes(line.kind)).map(lineRow).join('')}${direction.pending.filter(offering => !sizedIds.has(offering.id)).map(pendingRow).join('')}
      ${!direction.lines.length && !direction.pending.length ? '<div class="rp-dirwin-empty">Услуг пока нет — добавьте ниже.</div>' : ''}
      ${edit ? projectDirectionAddHtml(o, directionKey) : ''}
      ${projectDirectionCanMove(o) ? projectDirectionMoveHtml(o, directionKey) : ''}
      ${edit && money ? `<label class="rp-dirwin-toggle"><input type="checkbox" ${excludedDir ? '' : 'checked'} onchange="projectToggleDirectionIncluded('${o.id}','${jsQuote(directionKey)}',this.checked); openProjectDirectionWindow('${o.id}','${jsQuote(directionKey)}','services')"> Направление входит в расчёт и КП</label>` : ''}`;
  }
  const next = index < steps.length - 1
    ? `<button type="button" class="btn-primary rp-dirwin-next" style="background:var(--dir-color) !important;border-color:var(--dir-color) !important;color:#fff !important" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(directionKey)}','${steps[index + 1].id}')">Далее: ${steps[index + 1].label.toLowerCase()} →</button>`
    : `<button type="button" class="btn-primary rp-dirwin-next" style="background:var(--dir-color) !important;border-color:var(--dir-color) !important;color:#fff !important" onclick="closeProjectDirectionWindow()">✓ Готово — к проекту</button>`;
  return `<div class="modal-backdrop order-workspace-backdrop" onclick="if(event.target===this) closeProjectDirectionWindow()">
    <div class="modal-content workspace-modal order-workspace-modal rp-dirwin" style="--workspace-color:${academyEsc(tone.color)};--dir-color:${academyEsc(tone.color)};--dir-tint:${academyEsc(tone.tint)};--dir-deep:${academyEsc(tone.deep)}" onclick="event.stopPropagation()" role="dialog" aria-modal="true" aria-label="Направление ${academyEsc(direction.title)}">
      <header class="order-workspace-modal-head rp-dirwin-head">
        <button type="button" class="workspace-back" onclick="closeProjectDirectionWindow()">← К проекту</button>
        <div class="order-workspace-modal-heading"><span class="order-workspace-modal-icon rp-dirwin-icon">${rpIcon(tone, 20)}</span><div><div class="order-workspace-modal-kicker">${academyEsc(o.number)}${money ? ` · <span class="rp-dirwin-sum">${fmtMoney(total)}</span>` : ''}</div><h3>${academyEsc(direction.title)}</h3></div></div>
      </header>
      <div class="rp-dirwin-steps">${tabs}</div>
      <div class="order-workspace-modal-body rp-dirwin-body">${body}</div>
      <div class="rp-dirwin-foot">${next}</div>
    </div>
  </div>`;
}

// ---------- KP WINDOW (Owner, 2026-10-24: «и КП тоже самое») ----------
// One window, three steps — Состав → Как увидит клиент → Отправить — on top of
// the existing calculation and Proposal Studio (both still reachable).
/**
 * UI stage 1 review r1 (b4): the one test «КП сформировано» — the client can open it. A
 * published draft (link ready, not yet sent) or any version past «Draft»: an old KP sent before
 * publishedAt existed, or a new version that newPremiumProposalVersion creates already «Sent».
 * A KP without a server version (no canonicalProposalId) counts too: it is accepted locally.
 */
function premiumProposalFormed(prop) {
  if (!prop || prop.status === 'Cancelled') return false;
  // Review r2 (b4): also the stage-transition check in changeStatus (publishedPremiumProposalForOrder),
  // so an old local «Draft» with publishedAt passes both; a server link counts as published.
  return !!prop.publishedAt || !!prop.canonicalPublicUrl || (!!prop.status && prop.status !== 'Draft');
}
// Owner, 2026-12-17: «две кнопки: отправить и отправить. Зачем это дубль?» The step tab and the
// preview's «Всё верно» only open the last step; the one button that sends is «Отправить клиенту».
// So the step is named «Отправка» and the preview leads «к отправке», and «Отправить» means sending.
function proposalWizardSteps() {
  return [{ id: 'compose', label: 'Состав' }, { id: 'preview', label: 'Как увидит' }, { id: 'send', label: 'Отправка' }];
}
function proposalWizardActive(oid) {
  const w = state._proposalWizard;
  if (!w || w.oid !== oid) return false;
  return !!w.pending || String(state.modal || '').includes('data-proposal-wizard');
}
function openProposalWizard(oid, step = 'compose') {
  const o = getOrder(oid);
  if (!o || (step === 'send' && state._proposalWizardDepositSaves?.has(oid))) return;
  if (!orderUserCanViewProposal(o)) { alert('КП доступно только владельцу и назначенному менеджеру'); return; }
  if (typeof projectFilmVariantsEnsureWindows === 'function' && projectFilmVariantsEnsureWindows(o)) save();
  const prop = getPremiumProposalByOrder(oid);
  const ready = projectEstimateIsApproved(o) && premiumProposalFormed(prop);
  // Owner's full test run, 2026-12-18: «Состав» showed ✓ and let the manager on, then the send failed on
  // cost lines hidden behind it. While anything is missing the window stays on «Состав», where it shows.
  const current = ready && !proposalWizardIssues(o).length ? step : 'compose';
  if (typeof document !== 'undefined') document.body.classList.remove('rp-kpwin-full-open');
  state._proposalWizard = { oid, step: current, pending: false };
  state.modal = proposalWizardHtml(o, current);
  render();
}
// One send, with the answer shown in the window (Owner, 2026-12-12).
async function proposalWizardSendNow(oid) {
  const prop = getPremiumProposalByOrder(oid);
  if (!prop || (state._proposalSend && state._proposalSend.oid === oid && state._proposalSend.sending)) return;
  state._proposalSend = { oid, sending: true, result: null };
  openProposalWizard(oid, 'send');
  let result;
  try { result = await premiumSendCanonicalProposal(prop.token, { quiet: true, anyContact: true }); }
  catch (error) { result = { ok: false, text: 'Не отправлено: ' + (error?.message || error) }; }
  // A changed estimate goes out as a new version, which reports by itself; then the КП status below is the answer.
  state._proposalSend = { oid, sending: false, result: result ? { ...result, at: new Date().toISOString() } : null };
  if (state._proposalWizard && state._proposalWizard.oid === oid) openProposalWizard(oid, 'send');
}
async function proposalWizardCopyLink(oid) {
  const prop = getPremiumProposalByOrder(oid);
  if (!prop) return;
  try { await navigator.clipboard.writeText(premiumProposalUrl(prop)); }
  catch (error) { state._proposalSend = { oid, sending: false, result: { ok: false, text: 'Ссылка не скопировалась — браузер не дал доступ к буферу.' } }; openProposalWizard(oid, 'send'); return; }
  premiumMarkProposalSent(prop.token, 'ссылка скопирована');
  state._proposalSend = { oid, sending: false, result: null, copiedAt: new Date().toISOString() };
  if (state._proposalWizard && state._proposalWizard.oid === oid) openProposalWizard(oid, 'send');
}
// Owner, 2026-12-18: «клиент говорит, дайте мне два предложения. На весь дом и без фасадной части … если
// фасадная часть, у нас метраж уменьшается, и там действует повышенный коэффициент. А на весь дом мы даем
// хорошую скидку». «Кнопка сформировать ещё предложение … он просто удаляет какую-то комнату и получает
// метраж». The send step lists the project's options; «+ Ещё вариант КП» copies the КП, the manager switches
// rooms off and sets the coefficient, the footage and the price recount live, and the option gets its own link.
function proposalVariantDraftCalc(o, draft) {
  const main = getPremiumProposalByOrder(o.id);
  if (!main) return null;
  const selections = JSON.parse(JSON.stringify(main.selections || {}));
  selections.rooms = selections.rooms || {};
  (o.measurements?.rooms || []).forEach(r => { selections.rooms[r.id] = draft.rooms[r.id] !== false; });
  return premiumProposalCalc({ orderId: o.id, selections, priceCoef: draft.coef, discount: 0, taxPct: main.taxPct || 0 });
}
function proposalVariantStatusRu(prop, group) {
  if (prop.variantChosen || (premiumProposalLocked(prop) && prop.status !== 'Superseded')) return '✓ клиент выбрал';
  if (prop.status === 'Superseded' || group.some(other => other !== prop && (other.variantChosen || premiumProposalLocked(other)))) return 'закрыт — выбран другой';
  if (prop.status === 'Viewed') return 'клиент открыл';
  if (prop.status && prop.status !== 'Draft') return 'отправлен';
  return prop.canonicalProposalId ? 'ссылка готова' : 'черновик';
}
function proposalWizardVariantsHtml(o, prop) {
  if (!prop?.canonicalProposalId || typeof premiumProposalVariants !== 'function') return '';
  const group = premiumProposalVariants(o.id);
  const closed = group.some(p => p.variantChosen || premiumProposalLocked(p));
  const draft = state._proposalVariantDraft && state._proposalVariantDraft.oid === o.id ? state._proposalVariantDraft : null;
  const rows = group.map((p, index) => {
    const calc = premiumProposalCalc(p);
    const coef = premiumIsVariant(p) ? ` · ×${premiumVariantCoef(p)}` : '';
    const live = !closed && p.canonicalProposalId && p.status !== 'Superseded';
    return `<div class="rp-kpwin-variant" data-kp-variant="${academyEsc(p.token)}">
      <div><b>${academyEsc(premiumVariantLabel(p, index))}</b><small>${Math.round(calc.area)} sq ft${coef} · ${academyEsc(proposalVariantStatusRu(p, group))}</small></div>
      <strong>${fmtMoney(calc.total)}</strong>
      ${premiumIsVariant(p) && live ? `<span class="rp-kpwin-variant-actions"><button type="button" onclick="proposalVariantCopyLink('${o.id}','${jsQuote(p.token)}')">Ссылка</button><button type="button" onclick="proposalVariantSend('${o.id}','${jsQuote(p.token)}')">Отправить</button></span>` : ''}
    </div>`;
  }).join('');
  let editor = '';
  if (draft && !closed) {
    const calc = proposalVariantDraftCalc(o, draft);
    const rooms = (o.measurements?.rooms || []).map(r => {
      const area = (r.windows || []).reduce((sum, w) => sum + (Number(windowActualAreaSqft(w)) || 0), 0);
      return `<label class="rp-kpwin-variant-room"><input type="checkbox" ${draft.rooms[r.id] !== false ? 'checked' : ''} onchange="proposalVariantDraftRoom('${o.id}','${jsQuote(r.id)}',this.checked)"> ${academyEsc(r.name || 'Комната')} <small>${Math.round(area)} sq ft</small></label>`;
    }).join('');
    editor = `<div class="rp-kpwin-variant-editor" data-kp-variant-editor>
      <label class="rp-kpwin-variant-field"><span>Название для клиента (по-английски)</span><input type="text" maxlength="80" value="${academyEsc(draft.label)}" placeholder="Without the facade" onchange="proposalVariantDraftSet('${o.id}','label',this.value)"></label>
      <div class="rp-kpwin-variant-rooms"><span>Что входит — снимите галочку с комнаты, которую убираем</span>${rooms || '<small>В замере нет комнат.</small>'}</div>
      <label class="rp-kpwin-variant-field"><span>Коэффициент цены плёнки: меньше 1 — скидка (весь дом), больше 1 — наценка (маленький метраж)</span><input type="number" min="0.5" max="2" step="0.05" value="${draft.coef}" onchange="proposalVariantDraftSet('${o.id}','coef',this.value)"></label>
      <div class="rp-kpwin-total"><div><span>Метраж варианта</span><b>${Math.round(calc?.area || 0)} sq ft</b></div><div><span>Цена варианта</span><b>${fmtMoneyCents(calc?.total || 0)}</b></div></div>
      <button type="button" class="rp-kpwin-send" ${draft.saving ? 'disabled' : ''} onclick="proposalVariantCreate('${o.id}')">${draft.saving ? 'Публикуем…' : 'Создать КП и получить ссылку'}</button>
      <div class="rp-kpwin-more"><button type="button" onclick="proposalVariantDraftCancel('${o.id}')">Отмена</button></div>
    </div>`;
  }
  const add = !closed && !draft ? `<button type="button" class="rp-kpwin-variant-add" onclick="proposalVariantDraftStart('${o.id}')">+ Ещё КП по проекту</button>` : '';
  const hint = group.length > 1
    ? (closed ? 'Клиент одобрил одно КП — остальные закрыты.' : 'Каждое КП — полноценное, со своей ссылкой и отправкой; клиент видит только то, что ему отправили. Когда клиент одобрит одно, остальные КП проекта закроются: по проекту один договор.')
    : 'Нужно второе полноценное КП по этому проекту (например, без фасада)? Уберите комнаты и задайте коэффициент — получите отдельное КП со своей ссылкой.';
  return `<section class="rp-kpwin-variants" data-kp-variants>
      <div class="rp-kpwin-variants-head"><b>КП по проекту</b><small>${academyEsc(hint)}</small></div>
      ${group.length > 1 ? rows : ''}
      ${editor}${add}
    </section>`;
}
function proposalVariantDraftStart(oid) {
  const o = getOrder(oid);
  if (!o) return;
  const rooms = {};
  (o.measurements?.rooms || []).forEach(r => { rooms[r.id] = true; });
  state._proposalVariantDraft = { oid, label: '', rooms, coef: 1, saving: false };
  openProposalWizard(oid, 'send');
}
function proposalVariantDraftRoom(oid, roomId, on) {
  const draft = state._proposalVariantDraft;
  if (!draft || draft.oid !== oid) return;
  draft.rooms[roomId] = !!on;
  openProposalWizard(oid, 'send');
}
function proposalVariantDraftSet(oid, key, value) {
  const draft = state._proposalVariantDraft;
  if (!draft || draft.oid !== oid) return;
  if (key === 'label') draft.label = String(value || '').slice(0, 80);
  if (key === 'coef') draft.coef = premiumVariantCoef({ priceCoef: Number(value) });
  openProposalWizard(oid, 'send');
}
function proposalVariantDraftCancel(oid) {
  state._proposalVariantDraft = null;
  openProposalWizard(oid, 'send');
}
async function proposalVariantCreate(oid) {
  const draft = state._proposalVariantDraft;
  if (!draft || draft.oid !== oid || draft.saving) return;
  draft.saving = true;
  openProposalWizard(oid, 'send');
  const variant = await createPremiumProposalVariant(oid, { label: draft.label, rooms: draft.rooms, priceCoef: draft.coef });
  state._proposalVariantDraft = variant ? null : { ...draft, saving: false };
  if (variant && typeof cloudStatus === 'function') cloudStatus(`Вариант «${premiumVariantLabel(variant)}» готов — у него своя ссылка`, 'green');
  if (state._proposalWizard && state._proposalWizard.oid === oid) openProposalWizard(oid, 'send');
}
async function proposalVariantCopyLink(oid, token) {
  const variant = getPremiumProposalByToken(token);
  if (!variant || variant.orderId !== oid) return;
  try { await navigator.clipboard.writeText(premiumProposalUrl(variant)); }
  catch (error) { alert('Ссылка не скопировалась — браузер не дал доступ к буферу.'); return; }
  premiumMarkProposalSent(token, 'ссылка на вариант скопирована');
  if (typeof cloudStatus === 'function') cloudStatus('Ссылка на вариант КП скопирована', 'green');
  if (state._proposalWizard && state._proposalWizard.oid === oid) openProposalWizard(oid, 'send');
}
async function proposalVariantSend(oid, token) {
  const variant = getPremiumProposalByToken(token);
  if (!variant || variant.orderId !== oid) return;
  const result = await premiumSendCanonicalProposal(token, { quiet: true, anyContact: true });
  state._proposalSend = { oid, sending: false, result: result ? { ...result, text: `Вариант «${premiumVariantLabel(variant)}»: ${result.text || ''}`, at: new Date().toISOString() } : null };
  if (state._proposalWizard && state._proposalWizard.oid === oid) openProposalWizard(oid, 'send');
}
function closeProposalWizard() {
  state._proposalVariantDraft = null;
  state._proposalSend = null;
  if (typeof document !== 'undefined') document.body.classList.remove('rp-kpwin-full-open');
  state._proposalWizard = null;
  closeModal();
}
function proposalWizardLockedTap(oid) {
  const o = getOrder(oid);
  const issues = o ? proposalWizardIssues(o) : [];
  const text = issues.length
    ? `Шаги откроются после сборки КП. Сначала: ${issues.join(', ')}`
    : 'Шаги откроются после сборки КП — нажмите «Собрать КП →» внизу';
  if (typeof cloudStatus === 'function') cloudStatus(text, 'blue'); else alert(text);
  const btn = document.querySelector('[data-proposal-wizard] .rp-dirwin-foot .rp-dirwin-next');
  if (btn) { btn.classList.add('rp-dirwin-pulse'); setTimeout(() => btn.classList.remove('rp-dirwin-pulse'), 1600); }
}
function proposalWizardBuild(oid) {
  const o = getOrder(oid);
  if (!o) return;
  state._proposalWizard = { oid, step: 'preview', pending: true };
  if (projectEstimateIsApproved(o)) openProfessionalKP(oid); else approveProjectEstimateAndOpenProposal(oid);
  // Refused (issues, low-margin «нет»): the flag must not hijack a later studio.
  setTimeout(() => { const w = state._proposalWizard; if (w && w.pending && !String(state.modal || '').includes('data-proposal-wizard')) w.pending = false; }, 15000);
}
// Owner, 2026-12-13: «как увидит клиент — должно открываться в полном объёме, а не в маленьком
// окошке». The preview is the real client page (/proposal/token) at full width by default, with a
// computer/phone switch and a full-screen view. The choice is kept for the next КП.
function proposalWizardPreviewMode() {
  const saved = (typeof state !== 'undefined' && state._proposalPreviewMode) || (typeof localStorage !== 'undefined' && localStorage.getItem('rp-kp-preview-mode'));
  return saved === 'phone' ? 'phone' : 'desktop';
}
// Owner, 2026-12-20: «как увидит клиент… в админ-режиме отключить подтверждение и оплату, он ведь
// просто смотрит КП». The frame opens the client page in its team preview: approve, selection,
// visit and payment are off there, and the look is not counted as the client's visit.
function proposalWizardTeamPreviewUrl(url) {
  const text = String(url || '');
  if (!text) return '';
  const [base, hash] = text.split('#');
  return `${base}${base.includes('?') ? '&' : '?'}preview=team${hash !== undefined ? `#${hash}` : ''}`;
}
function proposalWizardPreviewHtml(url) {
  url = proposalWizardTeamPreviewUrl(url);
  const mode = proposalWizardPreviewMode();
  const btn = (id, label) => `<button type="button" class="rp-kpwin-view-btn${mode === id ? ' on' : ''}" data-kp-view="${id}" aria-pressed="${mode === id}" onclick="proposalWizardSetPreviewMode('${id}')">${label}</button>`;
  return `<div class="rp-kpwin-preview" data-kp-preview data-mode="${mode}">
      <div class="rp-kpwin-viewbar">
        <span class="rp-kpwin-viewlabel">Так клиент увидит КП. Это просмотр: согласовать и оплатить может только клиент.</span>
        <div class="rp-kpwin-views" role="group" aria-label="Вид предпросмотра">${btn('desktop', '🖥 Компьютер')}${btn('phone', '📱 Телефон')}</div>
        <button type="button" class="rp-kpwin-view-btn rp-kpwin-full-btn" onclick="proposalWizardTogglePreviewFull()">⛶ <span data-kp-full-label>На весь экран</span></button>
      </div>
      <div class="rp-kpwin-frame"><iframe src="${academyEsc(url)}" title="КП глазами клиента" loading="lazy"></iframe></div>
    </div>`;
}
function proposalWizardSetPreviewMode(mode) {
  const next = mode === 'phone' ? 'phone' : 'desktop';
  state._proposalPreviewMode = next;
  try { localStorage.setItem('rp-kp-preview-mode', next); } catch (_) {}
  const box = document.querySelector('[data-kp-preview]');
  if (!box) return;
  box.setAttribute('data-mode', next);
  box.querySelectorAll('[data-kp-view]').forEach(el => {
    const on = el.getAttribute('data-kp-view') === next;
    el.classList.toggle('on', on);
    el.setAttribute('aria-pressed', String(on));
  });
}
function proposalWizardTogglePreviewFull(force) {
  const box = document.querySelector('[data-kp-preview]');
  if (!box) return;
  const full = typeof force === 'boolean' ? force : !box.classList.contains('is-full');
  box.classList.toggle('is-full', full);
  document.body.classList.toggle('rp-kpwin-full-open', full);
  const label = box.querySelector('[data-kp-full-label]');
  if (label) label.textContent = full ? 'Свернуть' : 'На весь экран';
  if (full) {
    const onKey = event => { if (event.key === 'Escape') { proposalWizardTogglePreviewFull(false); document.removeEventListener('keydown', onKey); } };
    document.addEventListener('keydown', onKey);
  }
}
function proposalWizardHtml(o, step) {
  const steps = proposalWizardSteps();
  const index = Math.max(0, steps.findIndex(item => item.id === step));
  const prop = getPremiumProposalByOrder(o.id);
  const approved = projectEstimateIsApproved(o);
  const ready = approved && premiumProposalFormed(prop);
  const client = getClient(o.clientId) || {};
  const groups = projectDirectionGroups(o).filter(direction => !projectDirectionExcluded(o, direction.key));
  const total = orderRevenue(o);
  const calc = prop ? premiumProposalCalc(prop) : null;
  // Codex merge review (MAJOR 2): «Итого» is the project's approved amount, so the deposit beside it
  // is the project's rule — orderExpectedDeposit (P0 round 9/10: the KP's payment rule applied to the
  // approved amount while a change waits: approved $300 / new $400 → $30, not $40). A KP that asks
  // nothing at signing (financing, after completion) stays $0.
  const deposit = calc
    ? (Number(calc.paymentDue) > 0 && typeof orderExpectedDeposit === 'function' ? orderExpectedDeposit(o) : Number(calc.paymentDue) || 0)
    : o.paymentTerms === 'after_completion' ? 0
    : typeof premiumPercentDepositFor === 'function' ? premiumPercentDepositFor(o, Math.round((Number(total) || 0) * 100) / 100, proposalWizardDepositPercent(o, null))
    : (typeof companyDepositFor === 'function' ? companyDepositFor(total) : 0);
  // The KP rebuilt from the card can carry a new calculation that still waits for the client: both
  // sums are shown, each labelled, and the deposit says which one it is taken from.
  const kpTotal = calc ? Math.round((Number(calc.total) || 0) * 100) / 100 : null;
  const totals = { newTotal: kpTotal !== null && Math.abs(kpTotal - total) >= 0.01 ? kpTotal : null };
  // Owner, 2026-11-10 (iPad): «кнопки „Как увидит“ и „Отправить“ не реагируют». Until the
  // proposal is built they were silently disabled and looked like live tabs. Now a locked
  // step is visibly locked and a tap explains what to do — build the proposal below.
  const wizardIssues = proposalWizardIssues(o);
  const tabs = steps.map((item, i) => {
    const open = (ready && !wizardIssues.length) || i === 0;
    const done = i < index && !wizardIssues.length;
    const cls = `rp-dirwin-step ${i === index ? 'current' : done ? 'done' : ''} ${open ? '' : 'locked'}`;
    const onclick = open ? `openProposalWizard('${o.id}','${item.id}')` : `proposalWizardLockedTap('${o.id}')`;
    const mark = i === 0 && wizardIssues.length ? '!' : done ? '✓' : open ? i + 1 : '🔒';
    return `<button type="button" class="${cls}" onclick="${onclick}" ${open ? '' : `aria-disabled="true" title="${wizardIssues.length ? 'Сначала заполните «Состав»' : 'Сначала соберите КП — кнопка внизу'}"`}>${mark} ${item.label}</button>`;
  }).join('');
  let body = '';
  let foot = '';
  if (step === 'preview' && ready) {
    const url = premiumProposalUrl(prop);
    body = `${proposalWizardSummaryHtml(o, groups, total, deposit, client, totals)}
      ${prop.canonicalProposalId && totals.newTotal === null ? proposalWizardDepositEditor(o, prop, calc, deposit) : ''}
      ${prop.canonicalProposalId ? proposalWizardSizesToggle(o, prop) : ''}
      ${proposalWizardPreviewHtml(url)}
      <a class="btn-ghost w-full mt-2 text-center" href="${academyEsc(url)}" target="_blank" rel="noopener">Открыть как клиент ↗</a>`;
    foot = `<button type="button" class="btn-primary rp-dirwin-next" onclick="proposalWizardSendNow('${o.id}')">Отправить КП клиенту</button>`;
  } else if (step === 'send' && ready) {
    // Owner, 2026-12-12: «нажимаю кнопку и не понимаю, ушло оно или нет … просто кнопка „Отправить“ после
    // проверки и пусть написано „Отправлено“ … „Клиент согласен“ убери, эта логика устарела». One button: the
    // server sends by the client's contacts (e-mail, WhatsApp or SMS) and the window says what happened.
    const url = premiumProposalUrl(prop);
    const sent = prop.status && prop.status !== 'Draft';
    const run = state._proposalSend && state._proposalSend.oid === o.id ? state._proposalSend : null;
    const when = iso => { try { return new Date(iso).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }); } catch (_) { return ''; } };
    const contacts = [client.phone, client.email].filter(Boolean).map(academyEsc).join(' · ');
    const status = run?.result
      ? (run.result.ok
        ? `<div class="rp-kpwin-sent" role="status">✓ Отправлено${run.result.at ? ' · ' + when(run.result.at) : ''}<small>${academyEsc(run.result.text || '')}</small></div>`
        : `<div class="rp-kpwin-failed" role="alert">Не отправлено<small>${academyEsc(run.result.text || 'Попробуйте ещё раз.')}</small></div>`)
      : sent
        ? `<div class="rp-kpwin-sent" role="status">✓ ${academyEsc(premiumStatusLabelRu(prop.status, prop))}${prop.sentAt ? '<small>отправлено ' + when(prop.sentAt) + '</small>' : ''}</div>`
        : '<p class="rp-dirwin-hint">КП ещё не отправлено. Нажмите «Отправить клиенту» — здесь появится «Отправлено».</p>';
    const copied = run?.copiedAt ? `<div class="rp-kpwin-sent" role="status">✓ Ссылка скопирована${sent ? '' : ' · КП отмечено отправленным'}</div>` : '';
    const to = `<div class="rp-kpwin-to"><b>Кому</b>${academyEsc(client.name || 'Клиент')}${contacts ? ' · ' + contacts : ' · <span style="color:#b42318">нет телефона и email</span>'}</div>`;
    const done = `<button type="button" class="btn-primary rp-dirwin-next" style="background:var(--dir-color) !important;border-color:var(--dir-color) !important;color:#fff !important" onclick="closeProposalWizard()">✓ Готово — к проекту</button>`;
    // Owner, 2026-12-20: «у нас 10 кнопок, который путает… отправить — зачем этот повторять». The step
    // shows only what its state needs: a КП the client accepted has nothing left to send; a sent one
    // offers a quiet «Отправить ещё раз» and the link; settings and a second КП wait under «Ещё».
    const accepted = typeof premiumProposalSignedOrApproved === 'function' ? premiumProposalSignedOrApproved(o, prop) : premiumProposalLocked(prop);
    if (accepted) {
      body = `<div class="rp-kpwin-sent" role="status" data-kp-accepted>✓ Клиент согласовал КП${['Payment Pending', 'Deposit Paid', 'Paid in Full', 'Financing Submitted', 'Financing Approved'].includes(prop.status) ? ' · ' + academyEsc(premiumStatusLabelRu(prop.status, prop)) : ''}<small>Отправлять его снова не нужно. Аванс и монтаж — в карточке проекта.</small></div>
      ${to}`;
      foot = done;
    } else {
      const sendLabel = run?.sending ? 'Отправляем…' : sent || run?.result?.ok ? 'Отправить ещё раз' : 'Отправить клиенту';
      body = `${status}${copied}
      ${to}
      <button type="button" class="rp-kpwin-send${sent || run?.result?.ok ? ' again' : ''}" ${run?.sending ? 'disabled' : ''} onclick="proposalWizardSendNow('${o.id}')">${sendLabel}</button>
      <div class="rp-kpwin-more">
        <button type="button" onclick="proposalWizardCopyLink('${o.id}')">Скопировать ссылку</button>
      </div>
      <details class="rp-kpwin-extra"><summary>Ещё: настройки КП, второе КП</summary>
        <div class="rp-kpwin-more"><button type="button" onclick="state._proposalWizard=null; openPremiumProposalManagerModal('${prop.token}')">Все настройки КП: оплата, версии</button></div>
        ${proposalWizardVariantsHtml(o, prop)}
      </details>`;
      foot = sent || run?.result?.ok ? done : `<button type="button" class="btn-ghost rp-dirwin-next" style="background:#fff !important;border:1px solid #cbd5e1 !important;color:#002E32 !important" onclick="closeProposalWizard()">Закрыть — отправлю позже</button>`;
    }
  } else {
    // UI stage 1 (b1): the price is typed right here, through the same projectSetLinePrice as the card.
    const priceEditable = orderUserCanSeeMoney(o, currentUser()) && !CLOSED_PROJECT_STATUSES.includes(o.status);
    const linePrice = line => {
      if (line.kind === 'included') return '<span>в пакете</span>';
      if (!priceEditable || line.excluded || !['windows', 'quantity', 'work', 'quick'].includes(line.kind)) return `<span>${fmtMoneyCents(line.price)}</span>`;
      const { sum: sumInput, label: unit } = projectLinePriceInputMode(line);
      const value = Math.round(projectLineUnitPrice(o, line) * 100) / 100;
      return `<span class="rp-kpwin-price" data-wizard-price="${academyEsc(line.key)}"><label><small>${academyEsc(unit)}</small><input type="number" min="0" step="0.25" inputmode="decimal" value="${value}" aria-label="${sumInput ? 'Сумма' : 'Цена'}: ${academyEsc(line.name)}" onchange="proposalWizardSetPrice('${o.id}','${jsQuote(line.key)}',this.value)"></label>${sumInput ? '' : `<b>${fmtMoney(line.price)}</b>`}${projectLinePriceResultHtml(o.id, line.key)}</span>`;
    };
    const row = direction => {
      const tone = rpDir(direction.key);
      const sum = direction.lines.filter(line => !line.excluded && line.kind !== 'included').reduce((s, line) => s + (Number(line.price) || 0), 0);
      return `<div class="rp-kpwin-dir" style="--dir-color:${academyEsc(tone.color)};--dir-tint:${academyEsc(tone.tint)};--dir-deep:${academyEsc(tone.deep)}">
        <div class="rp-kpwin-dir-head"><span class="rp-kpwin-dot"></span><b>${academyEsc(direction.title)}</b><span class="rp-kpwin-dir-sum">${fmtMoney(sum)}</span></div>
        ${direction.lines.map(line => `<div class="rp-kpwin-line"><span>${line.kind === 'included' ? '↳ ' : ''}${academyEsc(line.name)} · ${academyEsc(projectLineQtyText(line))}${projectLinePriceIsManual(o, line) ? ' · <b class="rp-price-manual">цена вручную</b>' : ''}</span>${linePrice(line)}</div>`).join('')}
        ${direction.pending.map(offering => `<div class="rp-kpwin-line warn"><span>${academyEsc(offering.name)}</span><span>нужен замер</span></div>`).join('')}
        <button type="button" class="rp-kpwin-edit" onclick="state._proposalWizard=null; openProjectDirectionWindow('${o.id}','${jsQuote(direction.key)}')">Изменить направление</button>
      </div>`;
    };
    const estimateIssues = projectEstimateReadiness(o);
    const issues = estimateIssues;
    body = `<p class="rp-dirwin-hint">КП собирается из посчитанных направлений. Цену строки можно поменять здесь; услуги и замер — в окне направления.</p>
      ${groups.map(row).join('') || '<div class="rp-dirwin-empty">В проекте пока нет услуг.</div>'}
      ${projectProposalOptionsHtml(o)}
      ${projectFilmVariantsHtml(o)}
      ${proposalSmartBaseNoteHtml(o)}
      ${proposalCostLinesHtml(o)}
      ${proposalWizardDepositPercentHtml(o, prop)}
      <div class="rp-kpwin-total"><div><span>${totals.newTotal !== null ? 'Итого (утверждено)' : 'Итого'}</span><b>${fmtMoneyCents(total)}</b></div>${totals.newTotal !== null ? `<div data-kpwin-new-total><span>Новый расчёт — ждёт подтверждения клиента</span><b>${fmtMoneyCents(totals.newTotal)}</b></div>` : ''}<div><span>${totals.newTotal !== null ? 'Аванс при подписи (от утверждённой суммы)' : 'Аванс при подписи'}</span><b>${fmtMoneyCents(deposit)}</b></div></div>
      ${issues.length ? `<div class="rp-dirwin-warn">Чего не хватает: ${academyEsc(issues.join(', '))}</div>` : ''}`;
    foot = estimateIssues.length
      ? `<button type="button" class="btn-primary rp-dirwin-next" style="background:var(--dir-color) !important;border-color:var(--dir-color) !important;color:#fff !important" onclick="state._proposalWizard=null; openProjectEstimateWorkspace('${o.id}')">Показать, чего не хватает</button>`
      : ready
        ? `<button type="button" class="btn-primary rp-dirwin-next" style="background:var(--dir-color) !important;border-color:var(--dir-color) !important;color:#fff !important" onclick="openProposalWizard('${o.id}','preview')">Далее: как увидит клиент →</button>`
        : `<button type="button" class="btn-primary rp-dirwin-next" style="background:var(--dir-color) !important;border-color:var(--dir-color) !important;color:#fff !important" onclick="proposalWizardBuild('${o.id}')">Собрать КП →</button>`;
  }
  return `<div class="modal-backdrop order-workspace-backdrop" data-proposal-wizard onclick="if(event.target===this) closeProposalWizard()">
    <div class="modal-content workspace-modal order-workspace-modal rp-dirwin rp-kpwin${step === 'preview' && ready ? ' rp-kpwin-wide' : ''}" style="--workspace-color:#2563eb;--dir-color:#2563eb;--dir-tint:#e9efff;--dir-deep:#1d4ed8" onclick="event.stopPropagation()" role="dialog" aria-modal="true" aria-label="Коммерческое предложение">
      <header class="order-workspace-modal-head rp-dirwin-head">
        <button type="button" class="workspace-back" onclick="closeProposalWizard()">← К проекту</button>
        <div class="order-workspace-modal-heading"><span class="order-workspace-modal-icon rp-dirwin-icon">📄</span><div><div class="order-workspace-modal-kicker">${academyEsc(o.number)} · ${academyEsc(client.name || '')}</div><h3>Коммерческое предложение</h3></div></div>
        <div class="rp-dirwin-sum">${fmtMoneyCents(total)}</div>
      </header>
      <div class="rp-dirwin-steps">${tabs}</div>
      <div class="order-workspace-modal-body rp-dirwin-body">${body}</div>
      <div class="rp-dirwin-foot">${foot}</div>
    </div>
  </div>`;
}

// ---------- СЧЁТ (INVOICE) ДЛЯ КОММЕРЧЕСКИХ КЛИЕНТОВ (Owner, 2026-10-24) ----------
// «Хочу отправить инвойс коммерческим клиентам, чтобы они платили по счёту, и
// снять зависимость от Stripe». A numbered invoice from the project: lines in
// English, what is paid, balance due, due date (Net 15/30), and how to pay —
// bank transfer, Zelle, check — from «Настройки → Как клиент платит». It opens
// as a printable page (Save as PDF) and is kept in the project.
// Only functions are composed into the CRM page (production-ui.ts), so the terms are a function.
function invoiceTerms() {
  return [
    { id: 'receipt', label: 'Due on receipt', days: 0 },
    { id: 'net15', label: 'Net 15', days: 15 },
    { id: 'net30', label: 'Net 30', days: 30 },
  ];
}
function invoiceTerm(id) { return invoiceTerms().find(t => t.id === id) || invoiceTerms()[1]; }
function invoiceNextNumber(o) {
  const n = (o.invoices || []).length + 1;
  return `INV-${String(o.number || o.id).replace(/^R-/, '')}${n > 1 ? '-' + n : ''}`;
}
function invoiceAddDays(dateKey, days) {
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return localDateKey(new Date(y, (m || 1) - 1, (d || 1) + days));
}
function invoiceUsDate(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-');
  return y && m && d ? `${m}/${d}/${y}` : '';
}
function invoicePaymentMethods() {
  const cp = db.settings?.clientPayments || {};
  const company = db.settings?.companyName || 'ROLANPRO';
  const out = [];
  const bank = String(cp.achInstructions || cp.bankTransferInstructions || '').trim();
  if (bank && cp.achEnabled !== false) out.push({ key: 'bank', title: 'Bank transfer (ACH / wire)', text: bank });
  const zelle = String(cp.zelleRecipient || '').trim();
  if (zelle && cp.zelleEnabled !== false) out.push({ key: 'zelle', title: 'Zelle', text: `${zelle}${cp.zelleRecipientName ? ` (${cp.zelleRecipientName})` : ''}` });
  const mail = String(cp.checkMailingAddress || db.settings?.officeAddress || '').trim();
  if (cp.checkEnabled !== false) out.push({ key: 'check', title: 'Check', text: `Payable to ${company}${mail ? `\nMail to: ${mail}` : ''}` });
  return out;
}
function invoiceDraft(o, form = {}) {
  const c = getClient(o.clientId) || {};
  // P0 round 7 (Codex review 6, minor): a service whose new volume still waits for the client is
  // invoiced at its approved volume and amount (not the new volume with a fake «Discount»);
  // a service never approved is not invoiced; an approved service removed since stays until
  // the client confirms the removal.
  const gate = typeof projectScopeApprovalsGateMoney === 'function' && projectScopeApprovalsGateMoney(o);
  const lines = projectLines(o).filter(line => !line.excluded).flatMap(line => {
    const title = (typeof projectProposalLineTitle === 'function' && projectProposalLineTitle(line)) || line.name || 'Service';
    const unit = line.unitShort || line.unit || '';
    if (gate && line.kind !== 'included' && !projectScopeApproved(o, line.key)) {
      if (!projectLatestScopeApproval(o, line.key)) return [];
      const group = { id: line.key, name: line.name, windows: line.windows || [], lines: line.sources || [] };
      const qty = projectScopeApprovedQty(o, group);
      return [{ title, qty: qty === null ? 0 : Math.round(qty * 100) / 100, unit: qty === null ? '' : unit, amount: Math.round(projectScopeApprovedAmount(projectIncludedDirectionOrder(o), group) * 100) / 100 }];
    }
    // Round 8 (blocker 3): an approved volume at a changed price is invoiced at its frozen amount until «Подтвердить расчёт».
    const frozen = gate && line.kind !== 'included' ? projectFrozenOverride(o, { id: line.key }) : null;
    return [{ title, qty: Math.round((Number(line.qty) || 0) * 100) / 100, unit, amount: Math.round((frozen !== null ? frozen : Number(line.price) || 0) * 100) / 100 }];
  }).concat(gate ? projectScopeRemovedServices(o).map(item => ({ title: item.name, qty: 0, unit: '', amount: item.approvedAmount })) : []);
  const total = Math.round(orderRevenue(o) * 100) / 100;
  const linesSum = lines.reduce((sum, line) => sum + line.amount, 0);
  if (Math.abs(total - linesSum) >= 0.01) lines.push({ title: total < linesSum ? 'Discount' : 'Adjustment', qty: 0, unit: '', amount: Math.round((total - linesSum) * 100) / 100 });
  const paid = Math.round(Math.max(orderPaidTotal(o), Number(o.paid) || 0) * 100) / 100;
  const balance = Math.max(0, Math.round((total - paid) * 100) / 100);
  const mode = form.mode || 'balance';
  const deposit = Math.min(balance, orderExpectedDeposit(o));
  const amount = mode === 'deposit' ? deposit : mode === 'custom' ? Math.min(balance, Math.max(0, Number(form.custom) || 0)) : balance;
  const issued = form.issued || localDateKey();
  const term = invoiceTerm(form.terms || (orderSiteType(o) === 'COMMERCIAL' ? 'net15' : 'receipt'));
  return {
    number: form.number || invoiceNextNumber(o),
    issued, due: invoiceAddDays(issued, term.days), terms: term.id, termsLabel: term.label,
    mode, amount: Math.round(amount * 100) / 100, total, paid, balance, deposit,
    poNumber: String(form.po || '').trim().slice(0, 60),
    billTo: { name: String(form.billName ?? c.companyName ?? c.name ?? '').trim() || c.name || 'Client', attn: c.companyName && c.name !== c.companyName ? c.name : '', email: c.email || '', phone: c.phone || '', address: orderAddress(o, c) || '' },
    lines, methods: invoicePaymentMethods(), project: o.number || '', note: String(form.note || '').trim().slice(0, 500),
  };
}
function invoiceFormValues() {
  const v = id => document.getElementById(id)?.value;
  return { number: v('inv-number'), issued: v('inv-issued'), terms: v('inv-terms'), mode: v('inv-mode'), custom: v('inv-custom'), po: v('inv-po'), billName: v('inv-bill'), note: v('inv-note') };
}
function openProjectInvoice(oid) {
  if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return; // Owner, 2026-11-22: closed project needs the owner's approval.
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  const inv = invoiceDraft(o, state._invoiceForm?.oid === oid ? state._invoiceForm : {});
  // Money documents keep the company navy, not a direction colour.
  const d = { color: '#0F2440', tint: '#EEF2F8', deep: '#0F2440' };
  const methods = inv.methods;
  const noBank = !methods.some(m => m.key === 'bank');
  state.modal = `
  <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content workspace-modal p-5 rp-invoice-modal" style="max-width:40rem;border-top:4px solid ${d.color}" onclick="event.stopPropagation()" data-rp-keep-layout>
      <button type="button" class="workspace-back mb-2" onclick="closeModal()">← К проекту</button>
      <div class="flex items-start justify-between gap-3">
        <div><div class="text-xs font-bold" style="color:${d.deep}">СЧЁТ · INVOICE</div><h3 class="font-black text-xl">${academyEsc(inv.number)} · ${fmtMoney(inv.amount)}</h3>
        <p class="text-sm text-gray-600">${academyEsc(inv.billTo.name)} · проект ${academyEsc(inv.project)} · оплатить до ${academyEsc(invoiceUsDate(inv.due))}</p></div>
      </div>
      <div class="grid grid-cols-2 gap-3 mt-3">
        <label>Номер счёта<input id="inv-number" value="${academyEsc(inv.number)}" oninput="invoiceFormChanged('${o.id}', false)"></label>
        <label>Дата<input id="inv-issued" type="date" value="${inv.issued}" onchange="invoiceFormChanged('${o.id}')"></label>
        <label>Срок оплаты<select id="inv-terms" onchange="invoiceFormChanged('${o.id}')">${invoiceTerms().map(t => `<option value="${t.id}" ${t.id === inv.terms ? 'selected' : ''}>${t.label}</option>`).join('')}</select></label>
        <label>PO / номер заказа клиента<input id="inv-po" value="${academyEsc(inv.poNumber)}" placeholder="если клиент дал" oninput="invoiceFormChanged('${o.id}', false)"></label>
        <label class="col-span-2">Кому (компания)<input id="inv-bill" value="${academyEsc(inv.billTo.name)}" oninput="invoiceFormChanged('${o.id}', false)"></label>
        <label>Сумма счёта<select id="inv-mode" onchange="invoiceFormChanged('${o.id}')">
          <option value="balance" ${inv.mode === 'balance' ? 'selected' : ''}>Остаток ${fmtMoney(inv.balance)}</option>
          <option value="deposit" ${inv.mode === 'deposit' ? 'selected' : ''}>Аванс ${fmtMoney(inv.deposit)}</option>
          <option value="custom" ${inv.mode === 'custom' ? 'selected' : ''}>Другая сумма</option></select></label>
        <label style="${inv.mode === 'custom' ? '' : 'visibility:hidden'}">Сумма, $<input id="inv-custom" type="number" min="0" step="0.01" value="${inv.mode === 'custom' ? inv.amount : ''}" oninput="invoiceFormChanged('${o.id}', false)"></label>
        <label class="col-span-2">Примечание для клиента<input id="inv-note" value="${academyEsc(inv.note)}" placeholder="необязательно" oninput="invoiceFormChanged('${o.id}', false)"></label>
      </div>
      <div class="rounded-lg border mt-3 p-3 text-sm">
        <div class="flex justify-between"><span>Проект</span><b>${fmtMoney(inv.total)}</b></div>
        <div class="flex justify-between"><span>Оплачено</span><b>${fmtMoney(inv.paid)}</b></div>
        <div class="flex justify-between"><span>Остаток</span><b>${fmtMoney(inv.balance)}</b></div>
      </div>
      <div class="rounded-lg mt-3 p-3 text-sm" style="background:${d.tint}">
        <b>Как клиент заплатит:</b> ${methods.map(m => academyEsc(m.title)).join(' · ') || '—'}
        ${noBank ? `<div class="text-amber-800 mt-1">Банковские реквизиты не заполнены — впишите их сами в «Настройки → Как клиент платит → Банковский перевод». В чат и сообщения их не отправляйте.</div>` : ''}
      </div>
      <div class="flex gap-2 flex-wrap mt-4">
        <button class="btn-primary flex-1" style="background:${d.color}!important;border-color:${d.color}!important" onclick="issueProjectInvoice('${o.id}')">🧾 Открыть счёт (PDF)</button>
        <button class="btn-ghost" onclick="copyProjectInvoiceText('${o.id}')">Текст для письма</button>
        ${inv.balance > 0.01 ? `<button class="btn-ghost" onclick="closeModal(); openPaymentModal('${o.id}',{kind:'final'})">Отметить оплату</button>` : ''}
      </div>
      ${(o.invoices || []).length ? `<div class="mt-4 text-sm"><b>Выставленные счета</b>${o.invoices.slice().reverse().map(i => `<div class="flex justify-between border-t py-1 mt-1"><span>${academyEsc(i.number)} · ${academyEsc(invoiceUsDate(i.issued))} · до ${academyEsc(invoiceUsDate(i.due))}</span><b>${fmtMoney(i.amount)}</b></div>`).join('')}</div>` : ''}
    </div>
  </div>`;
  render();
}
function invoiceFormChanged(oid, rerender = true) {
  state._invoiceForm = { oid, ...invoiceFormValues() };
  if (rerender) openProjectInvoice(oid);
}
function invoiceDocumentHtml(inv) {
  const esc = academyEsc;
  const company = db.settings?.companyName || 'ROLANPRO';
  const from = [db.settings?.officeAddress, db.settings?.companyPhone, db.settings?.companyEmail].filter(Boolean).map(esc).join('<br>');
  const money = v => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(inv.number)}</title>
<style>body{font-family:Inter,Arial,sans-serif;color:#0f172a;max-width:780px;margin:28px auto;padding:0 22px;font-size:14px}h1{font-size:30px;margin:0;letter-spacing:.02em}.muted{color:#64748b}.top{display:flex;justify-content:space-between;gap:24px;align-items:flex-start;border-bottom:3px solid #0f2440;padding-bottom:14px}.meta td{padding:2px 0 2px 14px;text-align:right}.grid{display:flex;justify-content:space-between;gap:24px;margin:18px 0}table.items{width:100%;border-collapse:collapse;margin-top:8px}table.items th{text-align:left;font-size:12px;text-transform:uppercase;color:#475569;border-bottom:1px solid #cbd5e1;padding:8px 6px}table.items td{border-bottom:1px solid #e2e8f0;padding:8px 6px;vertical-align:top}.r{text-align:right;white-space:nowrap}.totals{margin-left:auto;width:300px;margin-top:10px}.totals div{display:flex;justify-content:space-between;padding:4px 0}.due{font-size:18px;font-weight:800;border-top:2px solid #0f2440;padding-top:8px!important}.pay{margin-top:22px;padding:14px 16px;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc}.pay pre{font-family:inherit;white-space:pre-wrap;margin:2px 0 10px}@media print{button{display:none}body{margin:0 auto}}</style></head><body>
<div class="top"><div><h1>INVOICE</h1><div style="font-weight:800;font-size:16px;margin-top:6px">${esc(company)}</div><div class="muted">${from}</div></div>
<table class="meta"><tr><td class="muted">Invoice #</td><td><b>${esc(inv.number)}</b></td></tr><tr><td class="muted">Date</td><td>${esc(invoiceUsDate(inv.issued))}</td></tr><tr><td class="muted">Terms</td><td>${esc(inv.termsLabel)}</td></tr><tr><td class="muted">Due date</td><td><b>${esc(invoiceUsDate(inv.due))}</b></td></tr>${inv.poNumber ? `<tr><td class="muted">PO #</td><td>${esc(inv.poNumber)}</td></tr>` : ''}<tr><td class="muted">Project</td><td>${esc(inv.project)}</td></tr></table></div>
<div class="grid"><div><div class="muted" style="font-size:12px;text-transform:uppercase">Bill to</div><b>${esc(inv.billTo.name)}</b>${inv.billTo.attn ? `<br>Attn: ${esc(inv.billTo.attn)}` : ''}<br>${esc(inv.billTo.address)}${inv.billTo.email ? `<br>${esc(inv.billTo.email)}` : ''}${inv.billTo.phone ? `<br>${esc(inv.billTo.phone)}` : ''}</div>
<div style="text-align:right"><div class="muted" style="font-size:12px;text-transform:uppercase">Amount due</div><div style="font-size:28px;font-weight:800">${money(inv.amount)}</div><div class="muted">by ${esc(invoiceUsDate(inv.due))}</div></div></div>
<table class="items"><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Amount</th></tr></thead><tbody>
${inv.lines.map(l => `<tr><td>${esc(l.title)}</td><td class="r">${l.qty ? `${l.qty} ${esc(l.unit)}` : ''}</td><td class="r">${money(l.amount)}</td></tr>`).join('')}
</tbody></table>
<div class="totals"><div><span>Project total</span><b>${money(inv.total)}</b></div>${inv.paid > 0 ? `<div><span>Paid to date</span><b>−${money(inv.paid).replace('−','')}</b></div>` : ''}<div><span>Balance</span><b>${money(inv.balance)}</b></div>${Math.abs(inv.amount - inv.balance) >= 0.01 ? `<div><span>${inv.mode === 'deposit' ? 'Deposit due now' : 'Due now'}</span><b>${money(inv.amount)}</b></div>` : ''}<div class="due"><span>Amount due</span><span>${money(inv.amount)}</span></div></div>
<div class="pay"><b>How to pay</b> <span class="muted">— no processing fee. Please include invoice # ${esc(inv.number)} in the payment memo.</span>
${inv.methods.map(m => `<div style="margin-top:8px"><b>${esc(m.title)}</b><pre>${esc(m.text)}</pre></div>`).join('')}</div>
${inv.note ? `<p style="margin-top:16px">${esc(inv.note)}</p>` : ''}
<p class="muted" style="margin-top:22px">Thank you for your business.</p>
<p><button onclick="print()" style="padding:10px 16px;font-weight:700">Print / Save as PDF</button></p></body></html>`;
}
function issueProjectInvoice(oid) {
  const o = getOrder(oid);
  if (!o) return;
  const inv = invoiceDraft(o, { ...(state._invoiceForm?.oid === oid ? state._invoiceForm : {}), ...invoiceFormValues() });
  if (inv.amount <= 0) { alert('Сумма счёта 0 — проект уже оплачен.'); return; }
  rpOpenPrintableDocument(`Invoice ${inv.number}`, invoiceDocumentHtml(inv));
  o.invoices = Array.isArray(o.invoices) ? o.invoices : [];
  const existing = o.invoices.find(i => i.number === inv.number);
  const record = { number: inv.number, issued: inv.issued, due: inv.due, terms: inv.terms, amount: inv.amount, mode: inv.mode, po: inv.poNumber, by: state.currentUserId || null, at: new Date().toISOString() };
  if (existing) Object.assign(existing, record); else o.invoices.push(record);
  o.timeline = o.timeline || [];
  o.timeline.push({ at: record.at, key: 'invoice_issued', by: state.currentUserId, note: `Счёт ${inv.number} на ${fmtMoney(inv.amount)}, оплатить до ${invoiceUsDate(inv.due)}` });
  state._invoiceForm = null;
  save();
  openProjectInvoice(oid);
}
function invoiceEmailText(inv) {
  return `Hello${inv.billTo.attn ? ' ' + inv.billTo.attn : ''},\n\nPlease find attached invoice ${inv.number} for project ${inv.project}.\nAmount due: $${inv.amount.toFixed(2)} — due ${invoiceUsDate(inv.due)} (${inv.termsLabel}).\n\nHow to pay (no processing fee; please reference ${inv.number}):\n${inv.methods.map(m => `\n${m.title}:\n${m.text}`).join('\n')}\n\nThank you,\n${db.settings?.companyName || 'ROLANPRO'}`;
}
async function copyProjectInvoiceText(oid) {
  const o = getOrder(oid);
  if (!o) return;
  const text = invoiceEmailText(invoiceDraft(o, { ...(state._invoiceForm?.oid === oid ? state._invoiceForm : {}), ...invoiceFormValues() }));
  try { await navigator.clipboard.writeText(text); alert('Текст письма скопирован. Приложите PDF счёта и отправьте клиенту.'); }
  catch (_) { prompt('Скопируйте текст письма:', text); }
}

// ---------- ПЛЁНКИ НЕТ НА СКЛАДЕ — ДОБАВИТЬ И ЗАКАЗАТЬ ПРЯМО ИЗ ОКНА (Owner, 2026-10-24) ----------
// «Логика была такой: при выборе плёнки, если её нет на складе, можно добавить
// плёнку самому, и от этого формируется заказ-наряд на закупку». The film list
// of a window ends with «Нет в списке — добавить и заказать»; the film is written
// into the catalog as «ожидает закупки», linked to the service, put on the
// windows of that service, and a purchase request for this project is drafted.
function windowManualFilmReturn(oid, inMeasurement) {
  if (inMeasurement && typeof refreshManagerMeasureModal === 'function') refreshManagerMeasureModal(oid);
  else if (typeof refreshProjectEstimateWorkspace === 'function') refreshProjectEstimateWorkspace(oid);
  else render();
}
function openWindowManualFilmForm(oid, rid, wid, inMeasurement = false) {
  const o = getOrder(oid);
  const win = o?.measurements?.rooms?.find(room => room.id === rid)?.windows?.find(item => item.id === wid);
  if (!o || !win || !orderUserCanManage(currentUser()) || !orderUserCanSeeMoney(o, currentUser())) return;
  const category = primaryServiceInfo(win.measureScope || o.serviceType)?.catalogCategory || 'solar';
  const offering = serviceOffering(win.offeringId);
  const widths = db.settings.filmRolls?.widths || [1524, 1829];
  const vendors = (db.vendors || []).filter(vendor => vendor.active !== false);
  const same = measureAllWindows(o).filter(({ win: item }) => item.offeringId && item.offeringId === win.offeringId);
  const back = `windowManualFilmReturn('${oid}',${inMeasurement ? 'true' : 'false'})`;
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) ${back}"><div class="modal-content workspace-modal p-6" style="max-width:40rem" onclick="event.stopPropagation()">
    <button type="button" class="workspace-back mb-2" onclick="${back}">← Назад к замеру</button>
    <h3 class="font-semibold text-lg">Плёнки нет в списке — добавить и заказать</h3>
    <p class="text-xs text-gray-500 mb-4">Плёнка появится в каталоге со статусом «ожидает закупки»${offering ? ` и в услуге «${academyEsc(offering.name)}»` : ''}, встанет на окна и сразу создастся заявка на закупку под этот проект. Когда рулон придёт — его принимают на склад как обычно.</p>
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div><label>Направление</label><input value="${academyEsc(catLabel(category))}" disabled></div>
      <div><label>Тип плёнки${category === 'solar' ? ' *' : ''}</label>${category === 'solar'
        ? `<select id="wmf-type"><option value="">Выберите тип</option>${SOLAR_FILM_SUBTYPES.map(type => `<option value="${academyEsc(type)}">${academyEsc(type)}</option>`).join('')}</select>`
        : `<input id="wmf-type" placeholder="Например: прозрачная 8 mil">`}</div>
      <div class="md:col-span-2"><label>Бренд и модель *</label><input id="wmf-name" placeholder="Как у поставщика, например 3M Prestige 70"></div>
      <div><label>Поставщик</label><select id="wmf-vendor"><option value="">Не выбран</option>${vendors.map(vendor => `<option value="${academyEsc(vendor.id)}">${academyEsc(vendor.name)}</option>`).join('')}</select></div>
      <div><label>Ширина рулона</label><select id="wmf-width">${widths.map(width => `<option value="${Number(width)}">${(Number(width) / 25.4).toFixed(0)}" · ${Number(width)} мм</option>`).join('')}</select></div>
      <div class="md:col-span-2"><label>Комментарий для закупки</label><input id="wmf-note" placeholder="Цвет, плотность, сроки"></div>
      ${same.length > 1 ? `<label class="md:col-span-2 flex items-center gap-2"><input id="wmf-all" type="checkbox" checked style="width:18px;height:18px"> На все окна услуги «${academyEsc(offering?.name || '')}» без плёнки (${same.length})</label>` : ''}
    </div>
    <div id="wmf-error" class="text-sm text-red-600 mt-3 hidden"></div>
    <div class="flex gap-2 mt-5"><button class="btn-primary flex-1" onclick="saveWindowManualFilm('${oid}','${rid}','${wid}',${inMeasurement ? 'true' : 'false'})">Добавить плёнку и создать заявку</button><button class="btn-ghost" onclick="${back}">Отмена</button></div>
  </div></div>`;
  render();
}
function saveWindowManualFilm(oid, rid, wid, inMeasurement = false) {
  const o = getOrder(oid);
  const win = o?.measurements?.rooms?.find(room => room.id === rid)?.windows?.find(item => item.id === wid);
  if (!o || !win || !orderUserCanManage(currentUser()) || !orderUserCanSeeMoney(o, currentUser())) return;
  const fail = message => { const box = document.getElementById('wmf-error'); if (box) { box.textContent = message; box.classList.remove('hidden'); } else alert(message); };
  const category = primaryServiceInfo(win.measureScope || o.serviceType)?.catalogCategory || 'solar';
  const filmType = String(document.getElementById('wmf-type')?.value || '').trim();
  const name = String(document.getElementById('wmf-name')?.value || '').trim().slice(0, 120);
  const vendorId = String(document.getElementById('wmf-vendor')?.value || '');
  const widthMm = Number(document.getElementById('wmf-width')?.value) || 1524;
  const note = String(document.getElementById('wmf-note')?.value || '').trim().slice(0, 300);
  const all = document.getElementById('wmf-all') ? document.getElementById('wmf-all').checked : false;
  if (!name) return fail('Впишите бренд и модель плёнки.');
  if (category === 'solar' && !filmType) return fail('Выберите тип солнцезащитной плёнки.');
  // The same film written in again is reused, never duplicated in the catalog.
  let catalog = (db.settings.catalog || []).find(item => !item.archived && item.category === category && String(item.model || '').trim().toLowerCase() === name.toLowerCase()) || null;
  if (!catalog) {
    catalog = { id: 'film_' + uid(), brand: '', filmCategory: filmType, productName: name, modelCode: '', model: name, category, retailPerSqft: 0, vendorId: vendorId || null, pendingPurchase: true, addedManuallyBy: currentUser()?.id || null, addedManuallyAt: new Date().toISOString() };
    db.settings.catalog.push(catalog);
  } else if (warehouseCatalogStockStats(catalog.id).availableSqft <= 0) {
    catalog.pendingPurchase = true;
    if (vendorId && !catalog.vendorId) catalog.vendorId = vendorId;
  }
  catalog.manualRollWidthMm = widthMm;
  const offering = serviceOffering(win.offeringId);
  if (offering) offering.filmIds = [...new Set([...serviceOfferingFilmIds(offering), catalog.id])];
  const targets = all ? measureAllWindows(o).map(({ win: item }) => item).filter(item => item.id === win.id || (item.offeringId === win.offeringId && !item.catalogId)) : [win];
  targets.forEach(item => { item.catalogId = catalog.id; item.filmType = catalogLabel(catalog); });
  const sqft = Math.round(measureAllWindows(o).filter(({ win: item }) => item.catalogId === catalog.id).reduce((sum, { win: item }) => sum + (windowActualAreaSqft(item) || 0), 0) * 100) / 100;
  let request = manualFilmPurchaseRequest(o.id, catalog.id) || activeProjectFilmPurchaseRequest(o.id, catalog.id);
  if (!request && warehouseCatalogStockStats(catalog.id).availableSqft < sqft) {
    request = createManualFilmDraft(o, catalog, sqft || 1, { widthMm, vendorId, note });
  } else if (request && request.status === 'draft' && request.source === 'manual_project_film') {
    const metres = manualFilmMetres(sqft, widthMm);
    request.qty = metres; request.sqftSnapshot = sqft; request.widthMm = widthMm;
    request.requirements = [{ widthMm, requiredM: metres, availableM: 0, shortageM: metres }];
    request.note = manualFilmRequestNote(o, sqft, note || request.manualNote);
    request.updatedAt = new Date().toISOString();
  }
  if (typeof invalidateProjectEstimate === 'function') invalidateProjectEstimate(o, `Плёнка «${name}» добавлена вручную`);
  o.timeline = o.timeline || [];
  o.timeline.push({ at: new Date().toISOString(), key: 'manual_film_added', by: state.currentUserId, note: `Плёнка «${name}» — нет на складе${request ? `, заявка ${request.number}` : ''}` });
  save();
  windowManualFilmReturn(oid, inMeasurement);
  if (request && typeof crmNotice === 'function') crmNotice(`Плёнка «${name}» добавлена. Заявка на закупку ${request.number} создана — её видно в «Закупки».`);
}

// ---------- УСЛУГА «ЗА КВ. ФУТ» В ЗАМЕРЕННЫЙ ПРОЕКТ: НА КАКИЕ ОКНА (Owner, 2026-10-24) ----------
// «Можно добавить услугу из списка, но она не добавляется в проект, не считается».
// A per-sq-ft service is priced by the windows that carry it. In a project whose
// windows are already measured (all with another service) it waited for a
// measurement that had already happened — $0 forever. Now the owner picks the
// windows right away; a window has one film service, so it is moved over.
// Owner, 2026-11-22: «удалил приватную, внёс размеры — декоративная их не видит».
// Windows and sizes belong to the project, not to a direction: a service sees the
// windows of its own direction plus every window that has no film service yet.
function offeringWindowCandidates(o, offering) {
  const scope = offeringServiceType(offering);
  return measureAllWindows(o).filter(({ win }) => (win.measureScope || o.serviceType) === scope || !win.offeringId);
}
function openOfferingWindowsPicker(oid, offeringId, returnTo = 'card') {
  const o = getOrder(oid);
  const offering = serviceOffering(offeringId);
  if (!o || !offering || !orderUserCanSeeMoney(o, currentUser())) return;
  const rows = offeringWindowCandidates(o, offering);
  if (!rows.length) return;
  const d = rpDir(offeringServiceType(offering));
  const free = rows.filter(({ win }) => !win.offeringId);
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content workspace-modal p-5" style="max-width:36rem;border-top:4px solid ${d.color}" onclick="event.stopPropagation()" data-rp-keep-layout>
    <button type="button" class="workspace-back mb-2" onclick="closeModal()">← К проекту</button>
    <div class="text-xs font-bold" style="color:${d.deep}">УСЛУГА ПО ЗАМЕРУ · ${academyEsc(measureScopeInfo(offeringServiceType(offering)).short || '')}</div>
    <h3 class="font-black text-xl">${academyEsc(offering.name)} — на какие окна?</h3>
    <p class="text-sm text-gray-600 mt-1">Цена считается по площади окон с этой услугой. У окна одна плёночная услуга — отмеченные окна перейдут на «${academyEsc(offering.name)}».</p>
    <div class="mt-3 grid gap-2">${rows.map(({ room, win }) => `<label class="flex items-center gap-3 rounded-lg border p-3" style="border-color:${win.offeringId === offering.id ? d.color : '#e2e8f0'}">
      <input type="checkbox" data-offering-window="${academyEsc(win.id)}" ${win.offeringId === offering.id || (!win.offeringId && free.length) ? 'checked' : ''} style="width:20px;height:20px">
      <span class="flex-1"><b>${academyEsc(room.name || 'Помещение')} · ${academyEsc(win.name || 'Окно')}</b><span class="block text-xs text-gray-500">${(windowActualAreaSqft(win) || 0).toFixed(1)} sq ft · ${win.offeringId ? (win.offeringId === offering.id ? 'уже эта услуга' : 'сейчас: ' + academyEsc(serviceOffering(win.offeringId)?.name || '—')) : 'без услуги'}</span></span></label>`).join('')}</div>
    <div class="flex gap-2 mt-4"><button class="btn-primary flex-1" style="background:${d.color}!important;border-color:${d.color}!important" onclick="saveOfferingWindows('${oid}','${jsQuote(offering.id)}','${returnTo}')">Поставить на отмеченные окна</button><button class="btn-ghost" onclick="closeModal()">Позже</button></div>
  </div></div>`;
  render();
}
function saveOfferingWindows(oid, offeringId, returnTo = 'card') {
  const o = getOrder(oid);
  const offering = serviceOffering(offeringId);
  if (!o || !offering || !orderUserCanSeeMoney(o, currentUser())) return;
  const checked = new Set([...document.querySelectorAll('[data-offering-window]')].filter(box => box.checked).map(box => box.dataset.offeringWindow));
  const film = projectOfferingCatalogId(o, offering.id);
  projectCardEdit(() => {
    const left = new Set();
    offeringWindowCandidates(o, offering).forEach(({ win }) => {
      if (!checked.has(win.id) || win.offeringId === offering.id) return;
      left.add(win.measureScope || o.serviceType);
      win.measureScope = offeringServiceType(offering) || win.measureScope;
      applyWindowOffering(win, offering);
      if (film && !win.catalogId) { win.catalogId = film; win.filmType = catalogLabel(getCatalogItem(film)); }
    });
    o.offeringIds = [...new Set([...(o.offeringIds || []), offering.id])];
    left.forEach(scope => { if (scope && scope !== offeringServiceType(offering)) projectReleaseDirection(o, scope); });
    projectEstimateMarkChanged(o, `Услуга «${offering.name}» поставлена на окна: ${checked.size}`);
    save();
  });
  closeModal();
  if (returnTo === 'direction' && typeof returnToProjectDirectionWindow === 'function') returnToProjectDirectionWindow();
  else if (returnTo === 'editor' && typeof openProjectEditor === 'function') openProjectEditor(oid);
  else render();
}

// ---------- ЛЕНТА ПРОЕКТА (Owner, 2026-10-24: approved mock-up «Лента проекта») ----------
// One project page. The stage bar and «Следующий шаг» already explain the
// sequence, therefore the content below is grouped by business object instead
// of repeating the funnel with numbered technical sections.
function projectFeedSection(title, body, { chip = '', button = '', id = '' } = {}) {
  return `<section class="project-feed-section" ${id ? `data-project-feed="${id}"` : ''}>
    <div class="project-feed-head"><h3>${academyEsc(title)}</h3>${chip}</div>
    <div class="project-feed-body">${body}</div>
    ${button ? `<div class="project-feed-actions">${button}</div>` : ''}
  </section>`;
}
function projectFeedChip(text, tone = 'quiet') {
  return `<span class="project-feed-chip ${tone}">${academyEsc(text)}</span>`;
}
function projectFeedRow(left, right = '', tone = '') {
  return `<div class="project-feed-row ${tone}"><span>${left}</span><b>${right}</b></div>`;
}
function projectFeedBtn(label, onclick, kind = 'ghost') {
  return `<button type="button" class="${kind === 'primary' ? 'btn-primary' : 'btn-ghost'} project-feed-btn" onclick="${onclick}">${academyEsc(label)}</button>`;
}
function projectFeedFilmRows(o) {
  const need = new Map();
  measureAllWindows(o).forEach(({ win }) => {
    if (!win.catalogId) return;
    need.set(win.catalogId, (need.get(win.catalogId) || 0) + (windowActualAreaSqft(win) || 0));
  });
  projectQuickLines(o).forEach(line => { if (line.catalogId && line.unit === 'sqft') need.set(line.catalogId, (need.get(line.catalogId) || 0) + (Number(line.qty) || 0)); });
  return [...need.entries()].map(([id, sqft]) => {
    const film = getCatalogItem(id);
    const stock = warehouseCatalogStockStats(id).availableSqft || 0;
    const request = typeof activeProjectFilmPurchaseRequest === 'function' ? activeProjectFilmPurchaseRequest(o.id, id) : null;
    const status = stock >= sqft ? '<span class="good">✓ на складе</span>' : request ? `<span class="warn">заявка ${academyEsc(request.number || '')}</span>` : '<span class="bad">нужна закупка</span>';
    return projectFeedRow(`${academyEsc(film ? catalogLabel(film) : 'Плёнка')} · нужно ${Math.round(sqft)} sq ft`, status);
  });
}
// Owner, 2026-10-24: «логика оплаты из КП не работает». The client signed the KP
// online and chose Zelle; the project still waited for «Отправить КП». Opening
// the project reads the KP from the server: viewed, signed, payment chosen, paid.
function premiumSyncClientProposal(oid) {
  const o = getOrder(oid);
  const prop = o && typeof getPremiumProposalByOrder === 'function' ? getPremiumProposalByOrder(oid) : null;
  if (!prop?.canonicalProposalId || typeof fetch !== 'function' || !orderUserCanSeeMoney(o, currentUser())) return;
  if (o.depositReceived && o.kpOnline?.depositStatus === 'paid') return;
  state._kpSyncAt = state._kpSyncAt || {};
  if (Date.now() - (state._kpSyncAt[oid] || 0) < 60000) return;
  state._kpSyncAt[oid] = Date.now();
  const requestedId = prop.canonicalProposalId;
  fetch(`/api/v1/proposals/${encodeURIComponent(requestedId)}`, { credentials: 'include' })
    .then(response => (response.ok ? response.json() : null))
    .then(payload => { const server = payload?.data?.proposal; if (server) premiumApplyServerProposalState(oid, server, requestedId); })
    .catch(() => {});
  premiumSyncClientVariants(oid);
}
// Owner, 2026-12-18: several КП options of one project. The client approves one option on his page: the CRM
// reads each open option from the server, and the approved one becomes the project's КП (the others close).
function premiumSyncClientVariants(oid) {
  if (typeof premiumProposalVariants !== 'function') return;
  const group = premiumProposalVariants(oid);
  if (group.length < 2 || group.some(p => p.variantChosen)) return;
  group.filter(p => premiumIsVariant(p) && p.canonicalProposalId && p.status !== 'Superseded').forEach(variant => {
    const requestedId = variant.canonicalProposalId;
    fetch(`/api/v1/proposals/${encodeURIComponent(requestedId)}`, { credentials: 'include' })
      .then(response => (response.ok ? response.json() : null))
      .then(payload => {
        const server = payload?.data?.proposal;
        if (!server || String(server.proposal_id || '') !== requestedId) return;
        const status = String(server.status || '').toLowerCase();
        if (status === 'superseded') {
          if (variant.status !== 'Superseded') { variant.status = 'Superseded'; variant.supersededAt = new Date().toISOString(); save(); render(); }
          return;
        }
        if (server.client_viewed_at && ['Draft', 'Sent'].includes(variant.status)) { variant.status = 'Viewed'; variant.viewedAt = variant.viewedAt || server.client_viewed_at; save(); }
        if (!['agreement_signed', 'approved'].includes(status)) return;
        if (!premiumApplyChosenVariant(oid, variant)) return;
        save();
        premiumApplyServerProposalState(oid, server, requestedId);
        render();
      })
      .catch(() => {});
  });
}
function premiumApplyServerProposalState(oid, server, requestedId = '') {
  const o = getOrder(oid);
  const prop = typeof getPremiumProposalByOrder === 'function' ? getPremiumProposalByOrder(oid) : null;
  if (!o || !prop || !server) return false;
  // P0 review #4: the answer is applied only to the KP version it was asked for, and only
  // while that version is still the project's current one (a late answer for an older KP
  // does not touch the newer version's state).
  const answeredId = String(server.proposal_id || requestedId || '');
  if (requestedId && answeredId && answeredId !== requestedId) return false;
  if ((requestedId || server.proposal_id) && prop.canonicalProposalId !== answeredId) return false;
  const dep = server.deposit || null;
  const agreement = server.agreement || null;
  const kp = {
    // The KP this deposit belongs to (the server links the deposit to this proposal).
    ...(answeredId ? { proposalId: answeredId } : {}),
    depositId: dep?.deposit_id || '',
    depositStatus: dep?.status || '',
    amount: Number(dep?.amount) || 0,
    method: dep?.payment_method || '',
    signedAt: agreement?.status === 'signed' ? agreement.signed_at || '' : '',
    signer: agreement?.signer_name || '',
  };
  let changed = JSON.stringify(o.kpOnline || {}) !== JSON.stringify(kp);
  o.kpOnline = kp;
  o.timeline = o.timeline || [];
  if (server.client_viewed_at && ['Draft', 'Sent'].includes(prop.status)) {
    prop.status = 'Viewed';
    prop.viewedAt = prop.viewedAt || server.client_viewed_at;
    changed = true;
  }
  if (kp.signedAt && ['new', 'consultation_scheduled', 'measurement_scheduled', 'measurement_done', 'proposal_sent'].includes(o.status)) {
    o.timeline.push({ at: kp.signedAt, key: 'proposal_signed_online', by: null, note: `Клиент подписал КП онлайн${kp.signer ? ' · ' + kp.signer : ''}` });
    // The client's signature is the acceptance; no manager confirmation is asked.
    // P0, 2026-12-06: it is already the server's acceptance — no extra /approve.
    // Round 8 (Codex review 7, blocker 2): the amounts frozen at the signature are the signed KP version's.
    changeStatus(oid, 'proposal_accepted', null, { skipWorkflowGuard: true, openWorkspace: false, openMeasurement: false, openPayment: false, proposalSignedOnline: true, signedProposalItems: Array.isArray(server.items) ? server.items : null });
    changed = true;
  }
  // The server's own word on the KP: signed online or approved.
  const serverStatus = String(server.status || '').toLowerCase();
  const serverAccepted = !!kp.signedAt || ['approved', 'agreement_signed'].includes(serverStatus);
  if (serverAccepted && prop.canonicalProposalId && prop.serverApproval?.status !== 'confirmed') {
    prop.serverApproval = { status: 'confirmed', serverStatus: serverStatus || 'agreement_signed', at: new Date().toISOString() };
    changed = true;
  }
  // A deposit marked in the CRM before the server could take it is sent again — only
  // once the server has the KP approved or signed (otherwise /pay answers 409 again).
  if (serverAccepted && o.depositReceived && dep?.deposit_id && dep.status !== 'paid' && typeof syncServerDepositPaid === 'function') setTimeout(() => syncServerDepositPaid(o), 0);
  // Owner, 2026-12-18: an approved КП waits for the deposit; unpaid after the validity period, the server annuls it.
  const tagsNow = Array.isArray(o.statusTags) ? o.statusTags.filter(Boolean) : [];
  let tagsNext = tagsNow;
  if (serverStatus === 'expired') {
    if (prop.status !== 'Expired') { prop.status = 'Expired'; prop.expiredAt = new Date().toISOString(); changed = true; }
    tagsNext = [...tagsNext.filter(tag => tag !== 'deposit_wait'), ...(tagsNext.includes('kp_expired') ? [] : ['kp_expired'])];
  } else if (dep?.status === 'paid') {
    tagsNext = tagsNext.filter(tag => tag !== 'deposit_wait');
  } else if (serverAccepted && dep && Number(dep.amount) > 0) {
    tagsNext = [...tagsNext.filter(tag => tag !== 'kp_expired'), ...(tagsNext.includes('deposit_wait') ? [] : ['deposit_wait'])];
  }
  if (tagsNext.length !== tagsNow.length || tagsNext.some(tag => !tagsNow.includes(tag))) {
    o.statusTags = tagsNext;
    o.statusTagsUpdatedAt = new Date().toISOString();
    changed = true;
  }
  if (dep?.status === 'paid' && !o.depositReceived) {
    const amount = Number(dep.amount) || 0;
    const date = String(dep.paid_at || new Date().toISOString()).slice(0, 10);
    if (amount > 0 && !orderPayments(o).some(pay => pay.kpDepositId === dep.deposit_id)) {
      addOrderPayment(oid, { amount, method: kpOnlinePaymentMethod(dep.payment_method) || 'card', date, note: 'Аванс по КП — оплачен онлайн' });
      const last = orderPayments(o)[orderPayments(o).length - 1];
      if (last) last.kpDepositId = dep.deposit_id;
    }
    markOrderDepositReceived(o, amount);
    changed = true;
  }
  if (changed) { save(); render(); }
  return changed;
}

// Owner, 2026-10-24: «и снова не могу назначить монтаж». R-261025-057 was paid in
// full by Zelle; the CRM still asked to make and send a KP before installation.
// Money received is the client's yes: the project goes on to installation.
// Audit, 2026-11-17: a quick project (one total area, no windows) never reads its
// measurement as finished, so it stayed «Новый» with the KP published and the
// deposit paid. Money received is the client's yes before the measurement too.
function projectPaidShortcutStatuses() { return ['new', 'consultation_scheduled', 'measurement_scheduled', 'measurement_done', 'proposal_sent']; }
function projectPaidWithoutProposal(o) {
  if (!o || !projectPaidShortcutStatuses().includes(o.status) || o.paymentTerms === 'after_completion') return false;
  const revenue = orderRevenue(o);
  const paid = orderPaidTotal(o);
  if (!(revenue > 0) || !(paid > 0)) return false;
  return !!o.depositReceived || paid + 0.01 >= Math.min(companyDepositFor(revenue), revenue);
}
// The card offers the paid shortcut only when it can go through: a paid project with
// pending services or missing sizes keeps its measurement step (Codex review on #617).
function projectPaidShortcutReady(o) {
  if (!projectPaidWithoutProposal(o)) return false;
  return !(typeof projectEstimateReadiness === 'function' && projectEstimateReadiness(o).length);
}
function projectPaidWithoutProposalAction(o) {
  return { icon: '💵', title: 'Оплачено → к монтажу', sub: `Клиент уже оплатил ${fmtMoney(orderPaidTotal(o))}. КП не нужно: расчёт подтвердится, дальше — точные размеры, производство и монтаж.`, variant: 'primary', onclick: `projectAcceptPaidWithoutProposal('${o.id}')` };
}
function projectAcceptPaidWithoutProposal(oid) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser()) || !projectPaidWithoutProposal(o)) return;
  const issues = typeof projectEstimateReadiness === 'function' ? projectEstimateReadiness(o) : [];
  if (issues.length) { alert('Сначала поправьте расчёт: ' + issues.join(', ') + '.'); return; }
  const at = new Date().toISOString();
  o.timeline = o.timeline || [];
  if (!projectEstimateIsApproved(o)) {
    const internal = orderUserCanSeeInternalEconomics(o, currentUser());
    o.projectEstimateApprovedAt = at;
    o.projectEstimateApprovedBy = state.currentUserId;
    o.projectEstimateUpdatedAt = at;
    o.projectEstimateSnapshot = projectEstimateApprovalSnapshot(o, at, internal);
    o.projectEstimateFingerprint = projectEstimatePriceFingerprint(o);
    o.timeline.push({ at, key: 'project_estimate_approved', by: state.currentUserId, note: `Расчёт подтверждён оплатой: ${fmtMoney(orderRevenue(o))}` });
  }
  markOrderDepositReceived(o, orderPaidTotal(o));
  o.timeline.push({ at, key: 'accepted_by_payment', by: state.currentUserId, note: `Клиент оплатил ${fmtMoney(orderPaidTotal(o))} без КП — проект принят` });
  save();
  changeStatus(oid, 'proposal_accepted', state.currentUserId, { skipWorkflowGuard: true, openWorkspace: false, openMeasurement: false, openPayment: false });
  render();
}

// ---------- «НАЗНАЧИТЬ МОНТАЖ» ВСЕГДА НА КАРТОЧКЕ (Owner, 2026-11-17) ----------
// Audit: «Назначить монтаж» appeared only on «КП принято», and the offline accept
// was hidden in step 3 of the KP wizard. Until the crew is booked the card keeps
// one button: it records the client's yes the way the project allows (payment
// received, or the published KP agreed directly) and opens the installation window.
function projectInstallShortcutStatuses() { return [...projectPaidShortcutStatuses(), 'proposal_accepted']; }
function projectInstallShortcutVisible(o, primary) {
  if (!o || !projectInstallShortcutStatuses().includes(o.status)) return false;
  if (!orderUserCanSeeMoney(o, currentUser()) || !projectLines(o).length) return false;
  const next = String(primary?.onclick || '');
  return !/scheduleInstallationPrompt|projectAcceptPaidWithoutProposal|projectStartInstallation/.test(next);
}
function projectInstallShortcutHtml(o, primary) {
  if (!projectInstallShortcutVisible(o, primary)) return '';
  return `<button type="button" class="btn-ghost project-feed-btn project-feed-install" data-project-install-shortcut onclick="projectStartInstallation('${o.id}')">👷 Назначить монтаж</button>`;
}
function projectStartInstallation(oid) {
  const o = getOrder(oid);
  if (!o || !projectInstallShortcutStatuses().includes(o.status) || !orderUserCanSeeMoney(o, currentUser())) return;
  if (o.status !== 'proposal_accepted') {
    if (projectPaidWithoutProposal(o)) projectAcceptPaidWithoutProposal(oid);
    else if (premiumProposalFormed(getPremiumProposalByOrder(oid))) projectAcceptProposalOffline(oid, { openDeposit: false });
    // «Режим наладки» (owner, 2026-12-17): the crew is booked without a KP or a payment first.
    else if (typeof crmImportMode === 'function' && crmImportMode()) changeStatus(oid, 'proposal_accepted', state.currentUserId, { openWorkspace: false, openMeasurement: false, openPayment: false });
    else { alert('Монтаж назначают после согласия клиента: сформируйте КП или отметьте оплату.'); return; }
    if (getOrder(oid)?.status !== 'proposal_accepted') return;
  }
  scheduleInstallationPrompt(oid);
}

/** The estimate the client signed for is approved again — without reopening the KP. */
function projectReapproveEstimate(o, note) {
  if (!o) return false;
  const at = new Date().toISOString();
  const internal = orderUserCanSeeInternalEconomics(o, currentUser());
  o.projectEstimateApprovedAt = at;
  o.projectEstimateApprovedBy = state.currentUserId;
  o.projectEstimateUpdatedAt = at;
  o.projectEstimateSnapshot = projectEstimateApprovalSnapshot(o, at, internal);
  o.projectEstimateFingerprint = projectEstimatePriceFingerprint(o);
  // Round 8 (blocker 3): the confirmed prices become the approved amounts of the approved volumes.
  projectRefreezeConfirmedAmounts(o);
  o.timeline = o.timeline || [];
  o.timeline.push({ at, key: 'project_estimate_approved', by: state.currentUserId, note: `${note || 'Расчёт подтверждён'}: ${fmtMoney(orderRevenue(o))}` });
  return true;
}
function projectReapproveEstimateFromProduction(oid) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  // P0, 2026-12-06: «Расчёт подтверждён при подготовке производства: $0». While a changed
  // volume waits for the client, the estimate is not approved (no snapshot, no fingerprint).
  const pending = projectScopePendingLines(o);
  if (pending.length) {
    alert(`Сначала запишите подтверждение клиента для изменённых услуг: ${pending.map(line => line.name).join(', ')}.`);
    openProjectProductionWorkspace(oid);
    return;
  }
  projectReapproveEstimate(o, 'Расчёт подтверждён при подготовке производства');
  save();
  openProjectProductionWorkspace(oid);
}
/**
 * Owner's walkthrough, 2026-10-25: «Подтвердить готовность» stayed grey on
 * «недостаточно материала». The film is bought for the project (from China, cut
 * to size): a purchase request for the shortage lets production go on, and the
 * installation date is set after the film arrives.
 */
function projectOrderShortFilm(oid, catalogId) {
  const o = getOrder(oid);
  const catalog = getCatalogItem(catalogId);
  if (!o || !catalog || !orderUserCanManage(currentUser())) return;
  if (activeProjectFilmPurchaseRequest(o.id, catalogId)) { openProjectProductionWorkspace(oid); return; }
  projectShortFilmRequest(o, catalogId);
  // Owner, 2026-12-17: the request goes straight to the person who orders film, with a task.
  projectFilmOrderSync(o);
  save();
  openProjectProductionWorkspace(oid);
}

// ---------- ПРОШЛЫЕ ПРОЕКТЫ КЛИЕНТА (Owner, 2026-12-17) ----------
// «Нашёл клиента, повторного. Хочу создать проект» — the card of a repeat client's project shows
// what was done for this client before: date, service, film and sum, each row opens that project.
function projectPastDate(p) {
  return String(p?.installationDoneAt || p?.installationAt || p?.createdAt || '');
}
function projectClientPastProjects(o) {
  if (!o?.clientId) return [];
  const mine = String(o.createdAt || '');
  return (db?.orders || []).filter(p => p && p.id !== o.id && p.clientId === o.clientId
    && !(typeof orderIsHistoricalDraft === 'function' && orderIsHistoricalDraft(p))
    && (!mine || String(p.createdAt || '') <= mine))
    .sort((a, b) => projectPastDate(b).localeCompare(projectPastDate(a)));
}
function projectPastServices(p) {
  let titles = [];
  try { titles = projectDirectionGroups(p).map(group => group.title).filter(Boolean); } catch (error) { titles = []; }
  if (!titles.length && p?.leadIntentServiceLabel) titles = [p.leadIntentServiceLabel];
  return [...new Set(titles)];
}
function projectPastFilms(p) {
  const ids = new Set();
  (p?.measurements?.rooms || []).forEach(room => (room.windows || []).forEach(win => { if (win?.catalogId) ids.add(win.catalogId); }));
  Object.values(p?.offeringCatalogIds || {}).forEach(id => { if (id) ids.add(id); });
  Object.values(p?.projectFilmByScope || {}).forEach(id => { if (id) ids.add(id); });
  (p?.extraServices || []).forEach(line => { if (line?.catalogId) ids.add(line.catalogId); });
  return [...ids].map(id => getCatalogItem(id)).filter(Boolean).map(film => catalogLabel(film));
}
function projectPastProjectsHtml(o, money) {
  const past = projectClientPastProjects(o);
  if (!past.length) return '';
  const shown = past.slice(0, 5);
  const row = p => {
    const services = projectPastServices(p).join(', ') || 'Услуги не указаны';
    const films = projectPastFilms(p).join(', ');
    return `<button type="button" class="project-past-row" data-past-project="${academyEsc(p.id)}" onclick="openOrder('${jsQuote(p.id)}')">
      <span class="project-past-top"><b>${academyEsc(fmtDate(projectPastDate(p)))}</b><span>${academyEsc(p.number || '')}</span>${money && orderUserCanSeeMoney(p, currentUser()) ? `<b class="project-past-sum">${fmtMoney(orderRevenue(p))}</b>` : ''}</span>
      <span class="project-past-what">${academyEsc(services)}${films ? ` · ${academyEsc(films)}` : ''}</span>
    </button>`;
  };
  // Owner, 2026-12-17: «выбрал того же клиента, создал новый проект, а в нём подтягивается старое
  // наполнение из истории заказа — так не должно быть». A new project shows nothing of the old ones:
  // one closed line says the client is a repeat one; the old services, films and sums open only on a tap.
  const n = past.length, tens = n % 100, ones = n % 10;
  const count = ones === 1 && tens !== 11 ? `${n} прошлый проект` : ones >= 2 && ones <= 4 && (tens < 12 || tens > 14) ? `${n} прошлых проекта` : `${n} прошлых проектов`;
  return `<details class="project-feed-section project-past" data-project-feed="past"><summary class="project-past-summary">Повторный клиент · ${count}</summary>
    ${shown.map(row).join('')}${past.length > shown.length ? `<div class="project-feed-empty">Ещё ${past.length - shown.length} — в карточке клиента</div>` : ''}</details>`;
}
function projectFeedHtml(o, c, u, ctx) {
  setTimeout(() => premiumSyncClientProposal(o.id), 0);
  const { canManage, canSeeMoney, measureAction, recentTimeline } = ctx;
  // #577 (Owner, 2026-11-21): an empty project needs no big «Следующий шаг: Добавить
  // услуги проекта» bar — «Состав проекта» already says «В проекте пока нет услуг»
  // and carries the one «+ Направление / услуга» button.
  const primary = ctx.primary?.key === 'add_services' ? null : ctx.primary;
  const money = canSeeMoney;
  const lines = projectLines(o);
  const totals = money ? projectCardLineTotals(o) : null;
  // Merge P0 + UI stage 1: «Сумма по строкам» with the approved amount and the waiting part beside it (projectCardTotalView).
  const totalView = money ? projectCardTotalView(o, totals) : null;
  const rooms = o.measurements?.rooms || [];
  const windows = measureAllWindows(o);
  const site = projectSiteInfo(o, c);
  const events = orderScheduledEvents(o).filter(ev => ev.type !== 'complaint' || o.status === 'complaint_open');
  const proposal = getPremiumProposalByOrder(o.id);
  const invoices = Array.isArray(o.invoices) ? o.invoices : [];
  const groups = projectServiceGroups(o);

  // Owner, 2026-10-26: «клиент и адрес объекта заводятся в карточке клиента, в
  // шапке адрес уже виден — зачем лишний шум». The client/site block is gone; the
  // client name in the command header links to the client card instead.
  // Owner, 2026-10-26: rooms are tiles like the cashier — name, windows, sq ft,
  // and whether the sizes are still the client's (базовый) or the measurer's
  // (полный). A tap opens the one measurement window; «+ Помещение» too.
  const roomTile = room => { const rw = (room.windows || []); const sq = rw.reduce((sum, win) => sum + (windowActualAreaSqft(win) || 0), 0); const full = rw.length && rw.every(win => !win.quickMeasure); return `<button type="button" class="project-room-tile ${full ? 'full' : ''}" onclick="${measureAction}"><span class="project-room-tile-name">${academyEsc(room.name || 'Помещение')}</span><span class="project-room-tile-meta">${rw.length} ${projectWindowsWord(rw.length)} · ${sq.toFixed(1)} sq ft</span><span class="project-room-tile-chip">${rw.length ? (full ? 'полный ✓' : 'базовый') : 'без окон'}</span></button>`; };
  const measurementEvent = events.find(ev => ev.type === 'measure');
  const measurementEventRow = measurementEvent ? projectFeedRow('Выезд замерщика', `${new Date(measurementEvent.at) < new Date() ? '✓ ' : ''}${fmtDateTime(measurementEvent.at)}`) : '';
  const measureBody = measurementEventRow + (rooms.length
    ? `<div class="project-room-tiles">${rooms.map(roomTile).join('')}${canManage ? `<button type="button" class="project-room-tile add" onclick="${measureAction}"><span class="project-room-tile-name">+ Помещение</span><span class="project-room-tile-meta">или размеры с рулетки</span></button>` : ''}</div>` + projectFeedRow('Всего', `${windows.length} ${projectWindowsWord(windows.length)} · ${orderActualAreaSqft(o).toFixed(1)} sq ft`, 'total')
    : `<div class="project-feed-empty">${orderNeedsMeasurements(o) ? 'Размеры ещё не внесены' : 'Для выбранных услуг размеры не нужны'}</div>`);
  const measureChip = !windows.length ? '' : orderMeasurementVerificationIssues(o).length ? projectFeedChip('размеры клиента', orderClientSizesSettled(o) ? 'quiet' : 'warn') : projectFeedChip('точные размеры', 'good');
  const filmRows = projectFeedFilmRows(o);
  const proposalStatus = proposal ? (proposal.status || 'Draft') : '';
  const proposalChip = !proposal ? projectFeedChip('не собрано') : ['Accepted', 'Deposit Paid', 'Paid in Full'].includes(proposalStatus) ? projectFeedChip('подписано', 'good') : ['Sent', 'Viewed'].includes(proposalStatus) ? projectFeedChip(proposalStatus === 'Viewed' ? 'клиент смотрел' : 'отправлено', 'info') : projectFeedChip('черновик');
  const paid = Math.max(orderPaidTotal(o), Number(o.paid) || 0);
  const proposalBody = (proposal ? projectFeedRow(`КП ${academyEsc(proposal.number || '')}`, fmtMoney(premiumProposalCalc(proposal)?.total || orderRevenue(o))) : '<div class="project-feed-empty">КП ещё не собрано</div>') + (projectProposalOptionalOfferings(o).length ? projectFeedRow(`<span class="quiet">Опции для клиента: ${projectProposalOptionalOfferings(o).map(item => academyEsc(item.offering.name)).join(', ')}</span>`) : '') + ((o.kpClientOptions || []).length ? projectFeedRow(`Клиент выбрал: ${o.kpClientOptions.map(item => academyEsc(item.title)).join(', ')}`, '') : '');
  const payBody = `${proposalBody}<div class="project-feed-divider"></div>${projectFeedRow('Аванс', o.depositReceived ? `✓ ${fmtMoneyCents(orderExpectedDeposit(o) || 0)}` : fmtMoneyCents(orderExpectedDeposit(o)))}${projectFeedRow('Оплачено', fmtMoneyCents(paid))}${projectFeedRow('Остаток', fmtMoneyCents(orderDebt(o)),orderDebt(o) > 0 ? 'total' : '')}${invoices.length ? projectFeedRow(`Invoice: ${invoices.map(inv => academyEsc(inv.number)).join(', ')}`, '') : ''}`;
  const installBody = groups.length
    ? groups.map(group => { const plan = projectServiceAssignment(o, group); const crew = (plan?.installerIds || []).map(id => getUser(id)?.name).filter(Boolean).join(', '); return projectFeedRow(academyEsc(group.name), plan?.installationAt ? `${installRangeText(plan) || fmtDateTime(plan.installationAt)}${crew ? ' · ' + academyEsc(crew) : ''}` : '<span class="quiet">не назначено</span>'); }).join('')
    : '<div class="project-feed-empty">Сначала добавьте услуги</div>';
  const docs = `<div class="project-feed-chips">
      <button type="button" class="project-feed-doc" onclick="projectCardOpenWorkspace('documents')">${money ? 'КП и документы' : 'Документы'}</button>
      ${money ? `<button type="button" class="project-feed-doc" onclick="openProjectInvoice('${o.id}')">Invoice</button>` : ''}
      ${money && proposal?.canonicalProposalId && proposal.status !== 'Draft' ? projectFeedBtn('Забрать выбор клиента', `premiumApplyClientOptions('${o.id}')`) : ''}
      <button type="button" class="project-feed-doc" onclick="openWorkOrder('${o.id}')">Заказ-наряд</button>
      <button type="button" class="project-feed-doc" onclick="printTechnicalSheet('${o.id}')">ТЗ-лист</button>
      ${o.actSignature ? `<button type="button" class="project-feed-doc" onclick="openSignedActDocument('${o.id}')">Акт ✓</button>` : '<span class="project-feed-doc muted">Акт — после монтажа</span>'}
    </div>`;
  const history = recentTimeline.slice(0, 3).map(ev => `<div class="project-feed-row quiet"><span>${fmtDateTime(ev.at)} · ${academyEsc(T(ev.key))}${ev.note ? ' — ' + academyEsc(String(ev.note).slice(0, 60)) : ''}</span></div>`).join('') || '<div class="project-feed-empty">История пока пустая</div>';

  return `<div class="project-feed">
    ${o.canonicalLeadId ? `<div data-project-website-updates="${academyEsc(o.canonicalLeadId)}">${websiteLeadUpdatesHtml(o.canonicalLeadId)}</div>` : ''}
    ${primary || money ? `<div class="project-feed-top">${primary ? `<div class="project-feed-next"><div class="project-feed-next-kicker">Следующий шаг</div>${renderOrderActionCard(primary)}</div>` : ''}${money ? projectCardGateChecklist(o, { canManage, owner: u?.role === 'owner' }) : ''}</div>` : ''}
    ${projectPastProjectsHtml(o, money)}
    ${projectRunningDepositHtml(o, { canManage, money })}
    ${typeof materialReadinessTrackerHtml === 'function' ? materialReadinessTrackerHtml(o) : ''}
    ${typeof projectFilmOrdersFeedHtml === 'function' ? projectFilmOrdersFeedHtml(o, { money }) : ''}
    ${money && typeof premiumKpSyncNoticeHtml === 'function' ? premiumKpSyncNoticeHtml(o, proposal) : ''}
    ${lines.length || projectPendingSizedServices(o).length || canManage ? `<div class="project-feed-services" data-project-feed="services"><div class="project-feed-head"><h3>Состав проекта</h3>${money ? `<b>${fmtMoneyCents(totalView.amount)}</b>${totalView.noteHtml}` : ''}</div>${renderProjectCardServices(o, { money, economics: ctx.canSeeInternalEconomics, manage: canManage })}</div>` : ''}
    <!-- Owner, 2026-11-06: секции «Замер / Материалы / КП и оплата / Монтаж / Документы» убраны — кнопки этапов сверху открывают каждый шаг и несут его сводку. -->
    <div class="project-feed-docs">${docs}</div>
    ${money && (lines.length || projectPendingSizedServices(o).length) ? projectFeedCheckHtml(o, lines, proposal) : ''}
  </div>`;
}
/**
 * The cashier receipt: the total and what it is made of, pinned to the bottom on a phone
 * (Owner, 2026-10-26). UI stage 1 (2026-12-06): it is a summary only — the one next button
 * is «Следующий шаг» at the top of the card.
 */
function projectFeedCheckHtml(o, lines, proposal) {
  const count = lines.filter(line => !line.excluded && line.kind !== 'included').length;
  const pending = projectPendingSizedServices(o).length;
  const totals = projectCardLineTotals(o);
  const view = projectCardTotalView(o, totals);
  return `<div class="project-feed-check" data-project-feed="check"><div><div class="project-feed-check-kicker">Чек проекта</div><div class="project-feed-check-total">${fmtMoneyCents(view.amount)}<small>${count} ${projectPlural(count, 'позиция', 'позиции', 'позиций')}${pending ? ` · ${pending} без замера` : ''}</small></div>${view.noteHtml}</div></div>`;
}
// ---------- ЧЕК-ЛИСТ «ДО МОНТАЖА» + РАЗБЛОКИРОВКА ВЛАДЕЛЬЦУ (Owner, 2026-10-26) ----------
// «Не могу начать монтаж, вечно что-то блокирует». The chain КП→аванс→размеры is
// right, but the card never said in one place what is left. This checklist shows
// the four steps before installation and, for the owner, a «Начать монтаж всё
// равно» button that records a risk and bypasses the gates (system warns, does
// not hold). Once the project is scheduled or closed, the checklist disappears.
function projectInstallGateSteps(o) {
  const proposal = getPremiumProposalByOrder(o.id);
  const status = proposal ? (proposal.status || 'Draft') : '';
  const kpSigned = ['Accepted', 'Deposit Paid', 'Paid in Full'].includes(status);
  const expectedDeposit = orderExpectedDeposit(o);
  const noDeposit = o.paymentTerms === 'after_completion' || (proposal?.selections?.paymentMode === 'custom' && expectedDeposit === 0);
  const deposit = noDeposit || !!o.depositReceived || (orderPaidTotal(o) > 0 && orderPaidTotal(o) >= expectedDeposit);
  // Owner, 2026-12-20: a KP accepted on client sizes settles them — the manager answers for them.
  const clientSizes = orderMeasurementVerificationIssues(o).length > 0;
  const sizesOk = !orderMeasurementBlockingIssues(o).length;
  return [
    { k: 'services', t: 'Услуги и замер добавлены', done: projectLines(o).length > 0, sub: '' },
    { k: 'kp', t: 'КП собрано и принято клиентом', done: kpSigned, sub: 'клиент подтверждает онлайн' },
    { k: 'deposit', t: noDeposit ? 'Аванс не требуется' : 'Аванс получен', done: deposit, sub: noDeposit ? '' : 'после принятия КП' },
    { k: 'sizes', t: clientSizes && sizesOk ? 'Размеры клиента приняты в КП' : 'Точные размеры подтверждены', done: sizesOk, sub: 'или «по размерам клиента»' },
  ];
}
function projectCardGateChecklist(o, { canManage = false, owner = false } = {}) {
  if (!o || !canManage) return '';
  if (PROJECT_SCHEDULED_STATUSES.includes(o.status) || CLOSED_PROJECT_STATUSES.includes(o.status)) return '';
  const steps = projectInstallGateSteps(o);
  const left = steps.filter(step => !step.done).length;
  if (!left) return ''; // всё готово — обычная кнопка «Назначить монтаж» уже доступна
  let activeMarked = false;
  const rows = steps.map((step, index) => {
    let cls = 'done', mk = '✓';
    if (!step.done) { if (!activeMarked) { cls = 'todo'; activeMarked = true; } else cls = 'wait'; mk = String(index + 1); }
    return `<div class="gate-step ${cls}"><span class="gate-mk">${mk}</span><span class="gate-x">${academyEsc(step.t)}${step.sub ? ` <small>${academyEsc(step.sub)}</small>` : ''}</span></div>`;
  }).join('');
  const forced = o.installationForced
    ? `<div class="gate-forced">⚠ Монтаж запущен владельцем без полной готовности — в заказ-наряде это помечено как риск.</div>`
    : owner
      ? `<div class="gate-owner"><button type="button" class="project-feed-btn gate-force" onclick="projectForceInstallation('${o.id}')">Начать монтаж всё равно →</button><div class="gate-owner-note">Доступно владельцу. Система предупредит, но не остановит.</div></div>`
      : '';
  // Owner, 2026-11-05: компактно — свёрнутая строка «До монтажа N из M», список по клику.
  return `<details class="project-feed-gate" data-project-feed="gate"><summary class="project-feed-gate-head"><span>До монтажа осталось · <b>${left}</b> ${projectPlural(left, 'шаг', 'шага', 'шагов')}</span><span class="project-feed-gate-cnt">${steps.length - left} из ${steps.length} · показать</span></summary><div class="project-feed-gate-list">${rows}</div>${forced}</details>`;
}
function projectForceInstallation(oid) {
  const o = getOrder(oid);
  if (!o || currentUser()?.role !== 'owner') return;
  if (!confirm('Начать монтаж без принятого КП, аванса или точных размеров?\n\nВ заказ-наряде это отметится как риск, ответственность на владельце. Продолжить?')) return;
  o.installationForced = { at: new Date().toISOString(), by: state.currentUserId };
  o.timeline = o.timeline || [];
  o.timeline.push({ at: o.installationForced.at, key: 'installation_forced', by: state.currentUserId, note: 'Монтаж начат без полной готовности — решение владельца' });
  save();
  scheduleInstallationPrompt(oid);
}

// ---------- ОПЦИИ В КП: КЛИЕНТ ОТМЕЧАЕТ САМ (Owner, 2026-10-24) ----------
// «На замере подбираем плёнку, а в КП добавляем допы, и клиент сам выбирает»:
// smart standard = power supply with remotes; the KP offers voice control, a
// wall switch, a second remote, a 10-year warranty at $5/month. Services marked
// «Опция в КП» in the directory go to the KP unticked; the client ticks them on
// his page; «Забрать выбор клиента» puts the ticked ones into the project.
// Owner, 2026-12-17: «зачем у нас ставится Silicon day, если его не выбирали — бред». An option goes to
// the KP only when the manager ticks it. A project whose KP already went out with the old
// «all ticked» rule keeps it (kpOptionsExcluded), so a KP sent before is rebuilt the same.
function projectProposalOptionsOptIn(o) {
  if (Array.isArray(o?.kpOptionsOffered)) return true;
  const sent = typeof getPremiumProposalByOrder === 'function' ? getPremiumProposalByOrder(o?.id) : null;
  return !sent?.canonicalProposalId;
}
function projectProposalOptionOffered(o, offeringId) {
  return projectProposalOptionsOptIn(o) ? (o?.kpOptionsOffered || []).includes(offeringId) : !(o?.kpOptionsExcluded || []).includes(offeringId);
}
// Owner, 2026-12-18: «Silicon Day… зачем? Силикон предлагается на месте клиенту, а не в коммерческом
// предложении». Silicone (and its day rate) is never an option of the КП; the measurer offers it on
// site and the manager adds it to the project as a service when the client agrees.
function proposalOptionNeverInKp(offering) {
  return /silicon|силикон/i.test(`${offering?.name || ''} ${offering?.nameEn || ''} ${offering?.id || ''}`);
}
function projectProposalOptionalOfferings(o, { all = false } = {}) {
  const inProject = new Set([o?.offeringId, ...(o?.offeringIds || []), ...projectLines(o).map(line => line.offeringId)].filter(Boolean));
  const directions = projectDirectionGroups(o).filter(direction => !projectDirectionExcluded(o, direction.key)).map(direction => direction.key);
  const seen = new Set();
  const out = [];
  directions.forEach(key => serviceOfferingsFor(serviceOfferingDirection(key)).forEach(offering => {
    if (seen.has(offering.id) || !offering.proposalOptional || proposalOptionNeverInKp(offering) || offering.active === false || serviceOfferingIsDraft(offering) || !(Number(offering.pricePerSqft) > 0) || serviceOfferingNeedsSizes(offering) || inProject.has(offering.id)) return;
    seen.add(offering.id);
    if (all || projectProposalOptionOffered(o, offering.id)) out.push({ offering, direction: key });
  }));
  return out;
}
function projectProposalOptionToggle(oid, offeringId, offered) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  if (projectProposalOptionsOptIn(o)) {
    const set = new Set(o.kpOptionsOffered || []);
    if (offered) set.add(offeringId); else set.delete(offeringId);
    o.kpOptionsOffered = [...set];
  } else {
    const set = new Set(o.kpOptionsExcluded || []);
    if (offered) set.delete(offeringId); else set.add(offeringId);
    o.kpOptionsExcluded = [...set];
  }
  save();
  if (typeof openProposalWizard === 'function' && state._proposalWizard?.oid === oid) openProposalWizard(oid, 'compose');
}
function projectProposalOptionPriceText(offering) {
  const price = Number(offering.pricePerSqft) || 0;
  return offering.monthly ? `${fmtMoney(price)} / мес` : fmtMoney(price);
}
function projectProposalOptionsHtml(o) {
  const rows = projectProposalOptionalOfferings(o, { all: true });
  if (!rows.length) return `<div class="rp-kpwin-options"><div class="rp-kpwin-options-head">Опции для клиента</div><div class="rp-dirwin-hint">Отметьте в «Услугах и ценах» услуги как «Опция в КП» — например, голосовое управление, выключатель, второй пульт, расширенную гарантию. Клиент выберет их сам в КП.</div></div>`;
  return `<div class="rp-kpwin-options"><div class="rp-kpwin-options-head">Опции для клиента — он отмечает сам</div>
    ${rows.map(({ offering, direction }) => { const tone = rpDir(direction); return `<label class="rp-kpwin-option" style="--dir-color:${academyEsc(tone.color)}"><input type="checkbox" ${projectProposalOptionOffered(o, offering.id) ? 'checked' : ''} onchange="projectProposalOptionToggle('${o.id}','${jsQuote(offering.id)}',this.checked)"><span class="rp-kpwin-dot"></span><span class="flex-1">${academyEsc(offering.name)}</span><b>${projectProposalOptionPriceText(offering)}</b></label>`; }).join('')}
    <div class="rp-dirwin-hint">Ничего не добавляется само: отметьте опцию — она попадёт в КП без галочки, клиент добавит то, что ему нужно, сумма и аванс пересчитаются.</div></div>`;
}
/** KP lines for the options: optional, unticked; a subscription shows its monthly price and adds $0 now. */
function projectProposalOptionItems(o) {
  return projectProposalOptionalOfferings(o).map(({ offering, direction }) => {
    const price = Math.round((Number(offering.pricePerSqft) || 0) * 100) / 100;
    const title = offering.nameEn || serviceOfferingEnglishGuess(offering) || offering.name;
    return {
      service_code: canonicalServiceCodeForOrderService(direction) || 'SOLAR_FILM',
      title_en: offering.monthly ? `${title} — $${price}/month` : title,
      description_ru: offering.description || null,
      description_en: offering.descriptionEn || (/\p{Script=Cyrillic}/u.test(offering.description || '') ? '' : offering.description)
        || (offering.monthly ? 'Monthly subscription, billed separately.' : 'Optional upgrade.'),
      quantity: 1,
      unit_label: offering.monthly ? 'month' : (serviceOfferingUnitShort(offering) || 'item'),
      line_price: offering.monthly ? 0 : price,
      item_kind: 'addon',
      is_optional: true,
      client_selected: false,
      dynamic_fields: { offering_id: offering.id, optional: true, billing: offering.monthly ? 'monthly' : 'one_time', monthly_price: offering.monthly ? price : null, direction },
    };
  });
}
/** The options the client ticked on his KP page come into the project as its lines. */
async function premiumApplyClientOptions(oid, { quiet = false } = {}) {
  const o = getOrder(oid);
  const prop = getPremiumProposalByOrder(oid);
  if (!o || !prop?.canonicalProposalId || !orderUserCanSeeMoney(o, currentUser())) { if (!quiet) alert('КП ещё не опубликовано — клиент пока ничего не выбирал.'); return 0; }
  try {
    const response = await fetch(`/api/v1/proposals/${encodeURIComponent(prop.canonicalProposalId)}`, { credentials: 'same-origin', cache: 'no-store' });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.errors?.[0]?.message || `КП ${response.status}`);
    const items = Array.isArray(payload?.data?.proposal?.items) ? payload.data.proposal.items : [];
    const chosen = items.filter(item => item.is_optional && item.client_selected && item.dynamic_fields?.offering_id);
    const fresh = getOrder(oid);
    const filmChosen = projectApplyClientFilmChoice(fresh, items);
    const have = new Set([...(fresh.offeringIds || []), ...projectLines(fresh).map(line => line.offeringId), ...(fresh.subscriptions || []).map(sub => sub.offeringId)].filter(Boolean));
    // Owner's walkthrough, 2026-10-25: the options the client ticked reopened the
    // estimate after he signed, and production refused «расчёт не подтверждён».
    // What the client signed for is the approved estimate.
    const wasApproved = projectEstimateIsApproved(fresh);
    let added = 0;
    projectCardEdit(() => chosen.forEach(item => {
      const id = item.dynamic_fields.offering_id;
      if (have.has(id) || !serviceOffering(id)) return;
      if (item.dynamic_fields.billing === 'monthly') {
        // A subscription is billed monthly: not a line, no crew, not in the price.
        fresh.subscriptions = fresh.subscriptions || [];
        fresh.subscriptions.push({ offeringId: id, name: serviceOffering(id).name, monthlyPrice: Number(item.dynamic_fields.monthly_price) || Number(serviceOffering(id).pricePerSqft) || 0, since: new Date().toISOString() });
      } else {
        projectAddOfferingLine(oid, id, item.dynamic_fields.direction || '');
      }
      have.add(id); added++;
    }));
    if (added && (wasApproved || projectProposalAccepted(fresh))) projectReapproveEstimate(fresh, 'Клиент выбрал опции в КП');
    fresh.kpClientOptions = chosen.map(item => ({ offeringId: item.dynamic_fields.offering_id, title: item.title_en, billing: item.dynamic_fields.billing || 'one_time', monthly: item.dynamic_fields.monthly_price || null }));
    fresh.kpClientOptionsAt = new Date().toISOString();
    if (added) { fresh.timeline = fresh.timeline || []; fresh.timeline.push({ at: fresh.kpClientOptionsAt, key: 'kp_client_options', by: state.currentUserId, note: `Клиент выбрал в КП: ${chosen.map(item => item.title_en).join(', ')}` }); }
    save(); render();
    if (!quiet && filmChosen) alert(`Клиент выбрал плёнку: ${catalogLabel(getCatalogItem(fresh.filmVariantChosenId))}. Окна и расчёт обновлены.`);
    if (!quiet) alert(added ? `Добавлено в проект: ${added}. ${chosen.map(item => item.title_en).join(', ')}` : chosen.length ? 'Выбранные клиентом опции уже в проекте.' : 'Клиент пока не отметил ни одной опции.');
    return added;
  } catch (error) {
    if (!quiet) alert('Не удалось забрать выбор клиента: ' + (error?.message || error));
    return 0;
  }
}

// ---------- УСЛУГИ ДОБАВЛЯЮТСЯ ПРЯМО В ОКНЕ НАПРАВЛЕНИЯ (Owner, 2026-10-24) ----------
// «Выбираем направление — оно открывается в отдельном окне, и тут же внутри
// добавляешь услуги, чтобы не прыгало туда-сюда». The services step lists the
// direction's services as cards; a tap adds it (a film is picked right there,
// in stock first); a new direction is chosen from a short list and opens its
// window. The cashier stays for the new-project form only.
function projectDirectionAddableOfferings(o, directionKey) {
  const inProject = new Set([o?.offeringId, ...(o?.offeringIds || []), ...projectLines(o).map(line => line.offeringId)].filter(Boolean));
  return serviceOfferingsFor(serviceOfferingDirection(directionKey)).filter(offering => offering.active !== false && !serviceOfferingIsDraft(offering) && !inProject.has(offering.id));
}
function projectDirectionPickService(oid, directionKey, offeringId) {
  const offering = serviceOffering(offeringId);
  const o = getOrder(oid);
  if (!o || !offering) return;
  const films = serviceCashierFilms(offering);
  if (films.length && serviceOfferingNeedsSizes(offering)) {
    state._directionWindow = { ...(state._directionWindow || {}), oid, key: directionKey, step: 'services', pick: offeringId };
    openProjectDirectionWindow(oid, directionKey, 'services');
    return;
  }
  projectDirectionAddService(oid, directionKey, offeringId, '');
}
// Owner, 2026-12-17 (screenshot): «направление Солнцезащитная, услуга Солнцезащитная и Magnetron —
// что за тупость». The direction's empty blank — a per-sq-ft film service with no film chosen yet —
// is replaced by the film service picked later: it takes the blank's windows and area, not a second row.
function projectDirectionBlankOffering(o, directionKey, exceptId = '') {
  if (!o) return null;
  const home = serviceOfferingDirection(directionKey);
  const windows = typeof measureAllWindows === 'function' ? measureAllWindows(o) : [];
  const blanks = [...new Set([o.offeringId, ...(o.offeringIds || [])].filter(Boolean))].map(serviceOffering)
    .filter(offering => offering && offering.id !== exceptId && serviceOfferingNeedsSizes(offering) && serviceOfferingInDirection(offering, home)
      && serviceCashierFilms(offering).length && !(o.offeringCatalogIds || {})[offering.id]
      && !windows.some(({ win }) => win.offeringId === offering.id && win.catalogId));
  return blanks.length === 1 ? blanks[0] : null;
}
function projectDirectionNameKey(value) {
  return String(value || '').toLowerCase().replace(/ё/g, 'е').replace(/пленка|film/g, '').replace(/\s+/g, ' ').trim();
}
/** The film service a direction is sold by: its only one, or the one named like the direction. */
function projectDirectionMainOffering(o, directionKey) {
  const list = projectDirectionAddableOfferings(o, directionKey).filter(offering => serviceOfferingNeedsSizes(offering) && serviceCashierFilms(offering).length);
  if (list.length === 1) return list[0];
  const title = projectDirectionNameKey(primaryServiceInfo(directionKey)?.title);
  const named = list.filter(offering => title && projectDirectionNameKey(offering.name) === title);
  return named.length === 1 ? named[0] : null;
}
function projectDirectionAddService(oid, directionKey, offeringId, catalogId = '') {
  const o = getOrder(oid);
  const offering = serviceOffering(offeringId);
  if (!o || !offering || !orderUserCanSeeMoney(o, currentUser())) return;
  const film = catalogId && serviceCashierFilms(offering).some(item => item.id === catalogId) ? getCatalogItem(catalogId) : null;
  const blank = serviceOfferingNeedsSizes(offering) ? projectDirectionBlankOffering(o, directionKey, offering.id) : null;
  projectCardEdit(() => {
    if (film) o.offeringCatalogIds = { ...(o.offeringCatalogIds || {}), [offering.id]: film.id };
    // The blank's windows are freed first, so the new service takes them (and their sq ft).
    if (blank) measureAllWindows(o).forEach(({ win }) => { if (win.offeringId === blank.id) win.offeringId = ''; });
    projectAddOfferingLine(oid, offering.id, directionKey);
    if (blank) {
      projectForgetOffering(o, blank.id);
      o.timeline = o.timeline || [];
      o.timeline.push({ at: new Date().toISOString(), key: 'service_replaced', by: state.currentUserId, note: `«${blank.name}» заменена на «${offering.name}»${film ? ` · ${catalogLabel(film)}` : ''}` });
    }
    if (film) (o.measurements?.rooms || []).forEach(room => (room.windows || []).forEach(win => {
      if (win.offeringId === offering.id && !win.catalogId) { win.catalogId = film.id; win.filmType = catalogLabel(film); }
    }));
    save();
  });
  state._directionWindow = { ...(state._directionWindow || {}), oid, key: directionKey, step: 'services', pick: '' };
  openProjectDirectionWindow(oid, directionKey, 'services');
}
// Owner, 2026-12-17 (voice): «когда после направления плёнку выберем на замере — система сразу
// предлагает назначить дату замера; и такая же кнопка, что клиент выберет на месте — тогда сразу
// окно внести замеры». The service goes in without a film, then the next step opens by itself.
function projectDirectionAddFilmLater(oid, directionKey, offeringId, mode) {
  projectDirectionAddService(oid, directionKey, offeringId, '');
  const o = getOrder(oid);
  if (!o || !projectLines(o).concat(projectPendingSizedServices(o)).some(item => (item.offeringId || item.id) === offeringId)) return;
  if (mode === 'onsite') { projectDirectionWindowMeasure(oid, directionKey); return; }
  state._directionWindow = null;
  scheduleMeasurementPrompt(oid);
}
function projectDirectionAddHtml(o, directionKey) {
  const w = state._directionWindow || {};
  const picked = w.oid === o.id && w.key === directionKey && w.pick ? serviceOffering(w.pick) : null;
  if (picked) {
    const films = serviceCashierFilms(picked);
    const stock = films.filter(film => warehouseCatalogStockStats(film.id).availableSqft > 0);
    const order = films.filter(film => !(warehouseCatalogStockStats(film.id).availableSqft > 0));
    const filmBtn = film => `<button type="button" class="rp-dirwin-pick" onclick="projectDirectionAddService('${o.id}','${jsQuote(directionKey)}','${jsQuote(picked.id)}','${jsQuote(film.id)}')"><b>${academyEsc(catalogLabel(film))}</b><span>${warehouseCatalogStockStats(film.id).availableSqft > 0 ? `${warehouseCatalogStockStats(film.id).availableSqft.toFixed(0)} sq ft на складе` : 'под заказ'}</span></button>`;
    return `<div class="rp-dirwin-adder"><div class="rp-dirwin-group">${academyEsc(picked.name)} — какая плёнка?</div>
      <button type="button" class="rp-dirwin-pick soft" data-film-later="visit" onclick="projectDirectionAddFilmLater('${o.id}','${jsQuote(directionKey)}','${jsQuote(picked.id)}','visit')"><b>Уточним на замере</b><span>плёнку выберет замер — сразу назначим дату замера</span></button>
      <button type="button" class="rp-dirwin-pick soft" data-film-later="onsite" onclick="projectDirectionAddFilmLater('${o.id}','${jsQuote(directionKey)}','${jsQuote(picked.id)}','onsite')"><b>Клиент выберет на месте</b><span>сразу откроется окно замера — внесите размеры</span></button>
      ${stock.length ? `<div class="rp-dirwin-sub">На складе</div>${stock.map(filmBtn).join('')}` : ''}
      ${order.length ? `<div class="rp-dirwin-sub">Нет на складе — под заказ</div>${order.map(filmBtn).join('')}` : ''}
      <button type="button" class="btn-ghost w-full mt-2" onclick="state._directionWindow.pick=''; openProjectDirectionWindow('${o.id}','${jsQuote(directionKey)}','services')">← Другая услуга</button></div>`;
  }
  const list = projectDirectionAddableOfferings(o, directionKey);
  if (!list.length) return '<div class="rp-dirwin-hint">Все услуги направления уже в проекте.</div>';
  const blank = projectDirectionBlankOffering(o, directionKey);
  const replaces = offering => (blank && serviceOfferingNeedsSizes(offering) ? ` · встанет вместо «${academyEsc(blank.name)}»` : '');
  return `<div class="rp-dirwin-adder"><div class="rp-dirwin-group">Добавить услугу</div>
    ${list.map(offering => `<button type="button" class="rp-dirwin-pick" onclick="projectDirectionPickService('${o.id}','${jsQuote(directionKey)}','${jsQuote(offering.id)}')"><b>${academyEsc(offering.name)}${offering.proposalOptional ? ' <small>опция в КП</small>' : ''}</b><span>${fmtMoney(Number(offering.pricePerSqft) || 0)} / ${offering.monthly ? 'мес' : academyEsc(serviceOfferingUnitShort(offering))}${serviceOfferingNeedsSizes(offering) ? ' · по замеру' : ''}${replaces(offering)}</span></button>`).join('')}
  </div>`;
}
/** «+ Добавить направление»: a short list; the chosen direction opens its own window. */
// Owner, 2026-12-17 (phone, voice): «нажал кнопку, и у меня сразу должны быть направления
// выбрать… условно плёнку… и далее кнопка замера». A direction with one service that is
// sold by the film opens straight on «какая плёнка?», so the manager taps direction → film.
function projectDirectionPickerChoose(oid, directionKey) {
  closeModal();
  const o = getOrder(oid);
  if (!o) return;
  // Owner, 2026-12-17: no «услуга» step named like the direction — its main film service opens on films.
  const main = projectDirectionMainOffering(o, directionKey);
  if (main) state._directionWindow = { oid, key: directionKey, step: 'services', pick: main.id };
  openProjectDirectionWindow(oid, directionKey, 'services');
}
function openProjectDirectionPicker(oid) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  const have = new Set(projectDirectionGroups(o).map(direction => direction.key));
  const options = ORDER_PRIMARY_SERVICES.filter(direction => !have.has(direction.id) && serviceOfferingsFor(serviceOfferingDirection(direction.id)).some(offering => offering.active !== false && !serviceOfferingIsDraft(offering)));
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content workspace-modal p-5" style="max-width:56rem" onclick="event.stopPropagation()" data-rp-keep-layout>
    <button type="button" class="workspace-back mb-2" onclick="closeModal()">← К проекту</button>
    <h3 class="font-black text-xl">Какое направление?</h3>
    <div class="rp-dir-pos mt-3">${options.map(direction => { const tone = rpDir(direction.id); return `<button type="button" class="rp-dir-pos-card" style="--dir-color:${academyEsc(tone.color)}" onclick="projectDirectionPickerChoose('${o.id}','${jsQuote(direction.id)}')"><b>${direction.icon} ${academyEsc(direction.title)}</b><span>${academyEsc(direction.desc || 'Услуги и расчёт этого направления')}</span></button>`; }).join('') || '<div class="rp-dirwin-hint">Все направления уже в проекте.</div>'}</div>
  </div></div>`;
  render();
}

// ---------- ТЕГИ ПРОЕКТОВ (Owner, 2026-11-27/28) ----------
// «У проектов должны быть теги: в списке проектов напротив каждого — тег, и его можно
// менять, чтобы понимать, на какой стадии клиент». The tags are the team's own words
// about the client (горячий, думает, не отвечает…), kept apart from the service tags in
// o.tags; one shared list in settings, any employee who sees the project can set them.
// Owner, 2026-11-28 (voice): «напротив каждого проекта тег… то есть не дозвонился» —
// the defaults are the client states the follow-up touches start from (15 touches).
function projectTagDefaults() {
  return [
    { id: 'hot', label: 'Горячий', color: '#dc2626' },
    { id: 'no_answer', label: 'Не дозвонился', color: '#64748b' },
    { id: 'call_back', label: 'Перезвонить', color: '#7c3aed' },
    { id: 'waiting', label: 'Ждём ответа', color: '#2563eb' },
    { id: 'thinking', label: 'Думает', color: '#d97706' },
    { id: 'price', label: 'Дорого', color: '#b45309' },
    { id: 'postponed', label: 'Отложил', color: '#0891b2' },
    { id: 'lost', label: 'Отказ', color: '#334155' },
    { id: 'vip', label: 'VIP', color: '#059669' },
    // Owner, 2026-12-17: a new project of a client who already has one is tagged «Повторный» by itself.
    projectRepeatTag(),
  ];
}
function projectRepeatTag() { return { id: 'repeat', label: 'Повторный', color: '#4f46e5' }; }
// Owner, 2026-12-18: the server sets these two on the project itself (src/features/proposals/deposit-wait.ts):
// the client approved the КП and the deposit is not paid yet; the КП was annulled after the validity period.
function projectSystemTags() {
  return [
    { id: 'deposit_wait', label: 'Одобрено, ждёт аванс', color: '#d97706' },
    { id: 'kp_expired', label: 'КП аннулировано', color: '#dc2626' },
  ];
}
/** Owner and manager set a client's tags; the field workspace of a measurer or an installer only shows them. */
function projectTagsEditable() {
  if (typeof currentUser !== 'function') return true;
  return ['owner', 'manager'].includes(currentUser()?.role);
}
function projectTagDictionary() {
  const own = Array.isArray(db?.settings?.projectTags) ? db.settings.projectTags : null;
  const list = (own && own.length ? own : projectTagDefaults()).filter(tag => tag && tag.id && tag.label);
  // A team that keeps its own list still sees «Повторный», since the CRM sets it itself.
  const withRepeat = list.some(tag => tag.id === 'repeat') ? list : [...list, projectRepeatTag()];
  return [...withRepeat, ...projectSystemTags().filter(tag => !withRepeat.some(item => item.id === tag.id))];
}
function projectTagInfo(id) {
  return projectTagDictionary().find(tag => tag.id === id) || { id, label: id, color: '#64748b' };
}
function projectStatusTags(o) {
  return Array.isArray(o?.statusTags) ? o.statusTags.filter(Boolean) : [];
}
function projectTagsHtml(o, opts = {}) {
  const tags = projectStatusTags(o).map(projectTagInfo);
  const chips = tags.map(tag => `<span class="project-tag" style="--tag:${tag.color}">${academyEsc(tag.label)}</span>`).join('');
  const edit = opts.readOnly || !projectTagsEditable() ? '' : `<button type="button" class="project-tag-edit" title="Теги клиента" onpointerdown="event.stopPropagation()" onclick="event.stopPropagation(); event.preventDefault(); openProjectTags('${o.id}')">${tags.length ? '✎' : '🏷 тег'}</button>`;
  return `<span class="project-tags" data-project-tags="${o.id}">${chips}${edit}</span>`;
}
function openProjectTags(oid) {
  const o = getOrder(oid);
  if (!o || !projectTagsEditable()) return;
  const active = new Set(projectStatusTags(o));
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content p-5" style="max-width:26rem;width:100%">
    <h3 class="font-semibold text-lg mb-1">Теги клиента</h3>
    <p class="text-xs text-gray-500 mb-3">${academyEsc(o.number || '')} · ${academyEsc(getClient(o.clientId)?.name || '')}</p>
    <div class="flex flex-wrap gap-2 mb-3">${projectTagDictionary().map(tag => `<button type="button" class="project-tag ${active.has(tag.id) ? 'is-on' : 'is-off'}" style="--tag:${tag.color}" onclick="toggleProjectTag('${oid}','${tag.id}')">${active.has(tag.id) ? '✓ ' : ''}${academyEsc(tag.label)}</button>`).join('')}</div>
    <div class="flex gap-2"><input id="project-tag-new" placeholder="Свой тег, например «Ремонт до весны»" onkeydown="if(event.key==='Enter'){addProjectTag('${oid}',this.value)}"><button type="button" class="btn-ghost" onclick="addProjectTag('${oid}',document.getElementById('project-tag-new').value)">Добавить</button></div>
    <div class="flex justify-end mt-4"><button type="button" class="btn-primary" onclick="closeModal()">Готово</button></div>
  </div></div>`;
  render();
}
function toggleProjectTag(oid, id) {
  const o = getOrder(oid);
  if (!o || !projectTagsEditable()) return;
  const tags = new Set(projectStatusTags(o));
  if (tags.has(id)) tags.delete(id); else tags.add(id);
  o.statusTags = [...tags];
  o.statusTagsUpdatedAt = new Date().toISOString();
  save();
  openProjectTags(oid);
}
function addProjectTag(oid, label) {
  if (!projectTagsEditable()) return;
  const text = String(label || '').trim().slice(0, 40);
  if (!text) return;
  const dictionary = projectTagDictionary();
  let tag = dictionary.find(item => item.label.toLowerCase() === text.toLowerCase());
  if (!tag) {
    const palette = ['#0891b2', '#be185d', '#4d7c0f', '#9333ea', '#ea580c'];
    tag = { id: 'tag_' + uid(), label: text, color: palette[dictionary.length % palette.length] };
    db.settings.projectTags = [...dictionary, tag];
  }
  const o = getOrder(oid);
  if (o && !projectStatusTags(o).includes(tag.id)) { o.statusTags = [...projectStatusTags(o), tag.id]; o.statusTagsUpdatedAt = new Date().toISOString(); }
  save();
  openProjectTags(oid);
}
/**
 * Owner, 2026-12-06: «нажал на тег — у меня открывается страница старой версии». The new interface (/crm)
 * sets a client's tags right in its own list: it hands over the whole set (and, if typed, an own tag) and
 * no window of this CRM opens. Returns what is now on the project and the shared list of tags.
 */
function projectTagsSet(oid, ids, newLabel) {
  // The copy kept on the device is not saved: nothing is changed until the server's data is loaded.
  if (typeof cloudWorkspaceReady === 'function' && !cloudWorkspaceReady()) return null;
  const o = getOrder(oid);
  if (!o || !projectTagsEditable()) return null;
  let dictionary = projectTagDictionary();
  const next = new Set((Array.isArray(ids) ? ids : []).map(String).filter(id => dictionary.some(tag => tag.id === id)));
  const text = String(newLabel || '').trim().slice(0, 40);
  if (text) {
    let tag = dictionary.find(item => item.label.toLowerCase() === text.toLowerCase());
    if (!tag) {
      const palette = ['#0891b2', '#be185d', '#4d7c0f', '#9333ea', '#ea580c'];
      tag = { id: 'tag_' + uid(), label: text, color: palette[dictionary.length % palette.length] };
      dictionary = [...dictionary, tag];
      db.settings.projectTags = dictionary;
    }
    next.add(tag.id);
  }
  o.statusTags = [...next];
  o.statusTagsUpdatedAt = new Date().toISOString();
  save();
  const plain = tag => ({ id: String(tag.id), label: String(tag.label || ''), color: String(tag.color || '') });
  return { tagIds: [...o.statusTags], tags: o.statusTags.map(projectTagInfo).map(plain), tagList: dictionary.map(plain) };
}

// ---------- БЫСТРЫЙ КАЛЬКУЛЯТОР (Owner, 2026-11-28) ----------
// «Калькулятор переделать в единый шаблон с CRM; по смарту нет зон и блока — это
// обязательно в расчёте; силикон в защитных плёнках; и доп. услуги». The calculator
// now lives in the CRM itself, on the same «Услуги и цены» catalog: the film service of
// a direction by sq ft, then what that direction always needs (smart — zones and power
// blocks, required; protective — silicone), then the size-free extras of the direction.
function quickCalcCoefs() { return [[1, '1.00 · обычный'], [1.15, '1.15 · лестница'], [1.25, '1.25 · lift'], [1.35, '1.35 · scaffold'], [1.5, '1.50 · высокая сложность']]; }
function quickCalcState() {
  if (!state.quickCalc) state.quickCalc = { lines: [quickCalcNewLine()] };
  return state.quickCalc;
}
function quickCalcDirections() {
  return SERVICE_OFFERING_DIRECTIONS.filter(dir => dir !== 'general' && serviceOfferingsFor(dir).some(o => serviceOfferingNeedsSizes(o) && !serviceOfferingNoFilm(o)));
}
function quickCalcNewLine(direction) {
  const dir = direction || quickCalcDirections()[0] || 'solar';
  const film = serviceOfferingsFor(dir).find(o => serviceOfferingNeedsSizes(o) && !serviceOfferingNoFilm(o));
  return { id: `qc${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, direction: dir, offeringId: film?.id || '', sqft: 0, price: Number(film?.pricePerSqft) || 0, coef: 1, zones: 0, blocks: 1, multizone: false, silicone: null, extras: {} };
}
/** The direction's own pieces: zone connection, power block, multizone, silicone. */
function quickCalcParts(direction) {
  const all = serviceOfferingsFor(direction);
  const named = re => all.find(o => re.test(String(o.name || '')));
  return {
    zone: all.find(o => serviceOfferingUnit(o) === 'zone') || named(/зон/i),
    block: named(/блок/i),
    multizone: named(/мульти/i),
    silicone: named(/силикон|silicone/i) || serviceOfferingsAll().find(o => /силикон|silicone/i.test(String(o.name || '')) && o.active !== false),
  };
}
function quickCalcExtras(direction) {
  const parts = quickCalcParts(direction);
  const skip = new Set(Object.values(parts).filter(Boolean).map(o => o.id));
  return serviceOfferingsFor(direction).filter(o => !serviceOfferingNeedsSizes(o) && !skip.has(o.id) && !serviceOfferingIsDraft(o));
}
function quickCalcLineTotals(line) {
  const film = serviceOffering(line.offeringId);
  const parts = quickCalcParts(line.direction);
  const sqft = Math.max(0, Number(line.sqft) || 0);
  const coef = Math.max(0.1, Number(line.coef) || 1);
  const rows = [];
  if (film) rows.push({ label: `${film.name} · ${sqft} sq ft${coef !== 1 ? ` × ${coef}` : ''}`, sum: sqft * (Number(line.price) || 0) * coef, min: Number(film.minPricePerUnit) || 0, price: Number(line.price) || 0 });
  const errors = [];
  if (line.direction === 'smart') {
    const zones = Math.max(0, Math.round(Number(line.zones) || 0));
    const blocks = Math.max(0, Math.round(Number(line.blocks) || 0));
    if (!zones) errors.push('Укажите количество зон (одна зона = одно стекло).');
    if (!blocks) errors.push('Укажите количество блоков питания.');
    if (parts.zone && zones) rows.push({ label: `${parts.zone.name} · ${zones} шт`, sum: zones * (Number(parts.zone.pricePerSqft) || 0) });
    if (parts.block && blocks) rows.push({ label: `${parts.block.name} · ${blocks} шт`, sum: blocks * (Number(parts.block.pricePerSqft) || 0) });
    if (line.multizone && parts.multizone) rows.push({ label: parts.multizone.name, sum: Number(parts.multizone.pricePerSqft) || 0 });
  }
  if (line.direction === 'protective' && parts.silicone) {
    // Silicone is agreed with the client on site (Owner, 2026-12-18), so it starts at 0, not at the film area.
    const siliconeSqft = Math.max(0, Number(line.silicone) || 0);
    if (siliconeSqft) rows.push({ label: `${parts.silicone.name} · ${siliconeSqft} sq ft`, sum: siliconeSqft * (Number(parts.silicone.pricePerSqft) || 0) });
  }
  quickCalcExtras(line.direction).forEach(o => {
    const qty = Math.max(0, Number(line.extras?.[o.id]) || 0);
    if (qty) rows.push({ label: `${o.name}${qty !== 1 ? ` · ${qty}` : ''}`, sum: qty * (Number(o.pricePerSqft) || 0) });
  });
  return { rows, errors, total: rows.reduce((s, r) => s + r.sum, 0) };
}
function quickCalcSet(lineId, field, value) {
  const calc = quickCalcState();
  const line = calc.lines.find(l => l.id === lineId);
  if (!line) return;
  if (field === 'direction') Object.assign(line, quickCalcNewLine(value), { id: line.id });
  else if (field === 'offeringId') { line.offeringId = value; line.price = Number(serviceOffering(value)?.pricePerSqft) || 0; }
  else if (field.startsWith('extra:')) line.extras = { ...(line.extras || {}), [field.slice(6)]: value };
  else line[field] = field === 'multizone' ? !!value : value;
  quickCalcRender();
}
function quickCalcRender() {
  const box = document.getElementById('quick-calc-body');
  if (box) box.innerHTML = quickCalcBodyHtml(); else render();
}
function quickCalcBodyHtml() {
  const calc = quickCalcState();
  const dirs = quickCalcDirections();
  let total = 0;
  const allErrors = [];
  const lines = calc.lines.map((line, index) => {
    const t = quickCalcLineTotals(line);
    total += t.total;
    allErrors.push(...t.errors);
    const films = serviceOfferingsFor(line.direction).filter(o => serviceOfferingNeedsSizes(o) && !serviceOfferingNoFilm(o));
    const parts = quickCalcParts(line.direction);
    const film = serviceOffering(line.offeringId);
    const belowMin = film && Number(film.minPricePerUnit) > 0 && Number(line.price) < Number(film.minPricePerUnit);
    const field = (label, html) => `<label class="block text-sm"><span class="text-xs text-gray-500">${label}</span>${html}</label>`;
    const num = (fieldName, value, step = '1') => `<input type="number" min="0" step="${step}" value="${value ?? ''}" onchange="quickCalcSet('${line.id}','${fieldName}',this.value)">`;
    const extras = quickCalcExtras(line.direction);
    return `<div class="card mb-3" data-quick-line="${line.id}">
      <div class="flex items-center justify-between mb-2"><b>Услуга ${index + 1}</b>${calc.lines.length > 1 ? `<button type="button" class="btn-ghost text-xs" onclick="state.quickCalc.lines=state.quickCalc.lines.filter(l=>l.id!=='${line.id}');quickCalcRender()">Удалить</button>` : ''}</div>
      <div class="grid grid-cols-1 md:grid-cols-5 gap-2">
        ${field('Направление', `<select onchange="quickCalcSet('${line.id}','direction',this.value)">${dirs.map(d => `<option value="${d}" ${d === line.direction ? 'selected' : ''}>${academyEsc(serviceOfferingDirectionTitle(d))}</option>`).join('')}</select>`)}
        ${field('Плёнка', `<select onchange="quickCalcSet('${line.id}','offeringId',this.value)">${films.map(o => `<option value="${o.id}" ${o.id === line.offeringId ? 'selected' : ''}>${academyEsc(o.name)}</option>`).join('')}</select>`)}
        ${field('Площадь, sq ft', num('sqft', line.sqft || ''))}
        ${field(`Цена / sq ft${film?.pricePerSqft ? ` (прайс ${fmtMoney(film.pricePerSqft)})` : ''}`, `<input type="number" min="0" step="0.5" value="${line.price}" class="${belowMin ? 'border-red-500' : ''}" onchange="quickCalcSet('${line.id}','price',this.value)">`)}
        ${field('Сложность', `<select onchange="quickCalcSet('${line.id}','coef',Number(this.value))">${quickCalcCoefs().map(([v, l]) => `<option value="${v}" ${Number(line.coef) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>`)}
      </div>
      ${belowMin ? `<div class="text-xs text-red-700 mt-1">Ниже минимума ${fmtMoney(film.minPricePerUnit)} / sq ft.</div>` : ''}
      ${line.direction === 'smart' ? `<div class="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2" data-quick-smart>
        ${field(`Зон (стёкол) *${parts.zone ? ` · ${fmtMoney(parts.zone.pricePerSqft)} за зону` : ''}`, num('zones', line.zones || ''))}
        ${field(`Блоков питания *${parts.block ? ` · ${fmtMoney(parts.block.pricePerSqft)}` : ''}`, num('blocks', line.blocks || ''))}
        ${parts.multizone ? `<label class="flex items-center gap-2 text-sm mt-4"><input type="checkbox" ${line.multizone ? 'checked' : ''} onchange="quickCalcSet('${line.id}','multizone',this.checked)"> ${academyEsc(parts.multizone.name)} · ${fmtMoney(parts.multizone.pricePerSqft)}</label>` : ''}
      </div>` : ''}
      ${line.direction === 'protective' && parts.silicone ? `<div class="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2" data-quick-silicone>${field(`${academyEsc(parts.silicone.name)}, sq ft · ${fmtMoney(parts.silicone.pricePerSqft)} / sq ft`, num('silicone', line.silicone == null ? '' : line.silicone))}</div>` : ''}
      ${extras.length ? `<details class="mt-2" ${Object.values(line.extras || {}).some(v => Number(v) > 0) ? 'open' : ''}><summary class="text-sm cursor-pointer">Доп. услуги (${extras.length})</summary><div class="grid grid-cols-1 md:grid-cols-3 gap-2 mt-2">${extras.map(o => field(`${academyEsc(o.name)} · ${fmtMoney(o.pricePerSqft)}${serviceOfferingUnitShort(o) ? ` / ${serviceOfferingUnitShort(o)}` : ''}`, num(`extra:${o.id}`, line.extras?.[o.id] || ''))).join('')}</div></details>` : ''}
      <div class="text-sm mt-2">${t.rows.map(r => `<div class="flex justify-between"><span>${academyEsc(r.label)}</span><span>${fmtMoney(r.sum)}</span></div>`).join('')}</div>
      ${t.errors.length ? `<div class="text-xs text-red-700 mt-1">${t.errors.join(' ')}</div>` : ''}
    </div>`;
  }).join('');
  return `${lines}
    <button type="button" class="btn-ghost text-sm mb-3" onclick="state.quickCalc.lines.push(quickCalcNewLine());quickCalcRender()">+ Добавить услугу</button>
    <div class="card flex items-center justify-between gap-3 flex-wrap" data-quick-total>
      <div><div class="text-xs text-gray-500">Итого клиенту</div><div class="text-2xl font-bold">${fmtMoney(total)}</div>${allErrors.length ? '<div class="text-xs text-red-700">Заполните обязательные поля смарт-плёнки.</div>' : ''}</div>
      <button type="button" class="btn-primary" ${allErrors.length || !total ? 'disabled' : ''} onclick="quickCalcCopy()">Скопировать расчёт</button>
    </div>`;
}
function quickCalcCopy() {
  const calc = quickCalcState();
  let total = 0;
  const text = calc.lines.map(line => { const t = quickCalcLineTotals(line); total += t.total; return t.rows.map(r => `${r.label}: ${fmtMoney(r.sum)}`).join('\n'); }).join('\n') + `\nИтого: ${fmtMoney(total)}`;
  try { navigator.clipboard.writeText(text); } catch (_) {}
  const button = document.querySelector('[data-quick-total] .btn-primary');
  if (button) button.textContent = 'Скопировано';
}
function openQuickCalculator() {
  if (!['owner', 'manager'].includes(currentUser()?.role)) return;
  quickCalcState();
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content workspace-modal p-5" style="max-width:62rem;width:100%">
    <div class="flex items-center justify-between mb-3"><div><div class="text-xs text-gray-500">Быстрый расчёт по прайсу «Услуги и цены»</div><h3 class="font-semibold text-lg">Калькулятор</h3></div><button class="btn-ghost" onclick="closeModal()" aria-label="Закрыть">×</button></div>
    <div id="quick-calc-body">${quickCalcBodyHtml()}</div>
  </div></div>`;
  render();
}

// ---------- GOOGLE ADS → CRM: КЛЮЧ И СКРИПТ (Owner, 2026-10-25) ----------
// «Сделай API ключ нашей CRM, чтобы подключить Google Ads для аналитики». The
// owner creates a CRM key here and pastes a ready script into Google Ads
// (Tools → Scripts). Every night the script sends campaign costs; this block
// sets them against the projects that came from Google.
function googleAdsCrmScriptText(key) {
  // Built line by line: a «}» alone on a line would end this function for the page composer.
  const url = `${location.origin}/api/public/google-ads/costs`;
  return [
    '// RolanPRO CRM — расходы Google Ads в CRM. Расписание: ежедневно.',
    `var CRM_URL = '${url}';`,
    `var CRM_KEY = '${key}';`,
    '',
    'function main() {',
    '  var report = AdsApp.report(',
    '    "SELECT segments.date, campaign.id, campaign.name, metrics.cost_micros, metrics.clicks, metrics.impressions " +',
    '    "FROM campaign WHERE segments.date DURING LAST_30_DAYS");',
    '  var rows = [];',
    '  var it = report.rows();',
    '  while (it.hasNext()) {',
    '    var r = it.next();',
    '    rows.push({',
    "      date: r['segments.date'],",
    "      campaign_id: String(r['campaign.id']),",
    "      campaign_name: r['campaign.name'],",
    "      cost_micros: Number(r['metrics.cost_micros']) || 0,",
    "      clicks: Number(r['metrics.clicks']) || 0,",
    "      impressions: Number(r['metrics.impressions']) || 0",
    '    });',
    '  }',
    '  var account = AdsApp.currentAccount();',
    '  var response = UrlFetchApp.fetch(CRM_URL, {',
    "    method: 'post',",
    "    contentType: 'application/json',",
    "    headers: { Authorization: 'Bearer ' + CRM_KEY },",
    '    payload: JSON.stringify({ customer_id: account.getCustomerId(), currency: account.getCurrencyCode(), rows: rows }),',
    '    muteHttpExceptions: true',
    '  });',
    "  if (response.getResponseCode() < 200 || response.getResponseCode() >= 300) throw new Error('CRM HTTP ' + response.getResponseCode() + ': ' + response.getContentText());",
    "  Logger.log('CRM ответила ' + response.getResponseCode() + ': ' + response.getContentText());",
    '}',
    '',
  ].join('\n');
}
async function loadGoogleAdsCrm(force = false) {
  if (currentUser()?.role !== 'owner') return;
  const s = state.googleAdsCrm || {};
  if (s.loading || (!force && s.loadedAt && Date.now() - s.loadedAt < 60000)) return;
  state.googleAdsCrm = { ...s, loading: true };
  try {
    const filters = s.filters || '';
    const [keyRes, sumRes, reportRes] = await Promise.all([
      fetch('/api/v1/settings/integration-keys?integration=google_ads', { credentials: 'same-origin', cache: 'no-store' }),
      fetch('/api/v1/integrations/google-ads/summary?days=30', { credentials: 'same-origin', cache: 'no-store' }),
      fetch('/api/v1/integrations/google-ads/report' + filters, { credentials: 'same-origin', cache: 'no-store' }),
    ]);
    const key = keyRes.ok ? (await keyRes.json())?.data : null;
    const summary = sumRes.ok ? (await sumRes.json())?.data : null;
    const reportPayload = await reportRes.json().catch(() => null);
    state.googleAdsCrm = { ...s, key, summary, report: reportRes.ok ? reportPayload?.data : null, loadedAt: Date.now(), loading: false, error: !reportRes.ok ? reportPayload?.errors?.[0]?.message || `Отчёт: ${reportRes.status}` : !keyRes.ok || !sumRes.ok ? `Сервер ответил ${keyRes.status}/${sumRes.status}` : '' };
  } catch (error) {
    state.googleAdsCrm = { ...s, loading: false, loadedAt: Date.now(), error: error?.message || String(error) };
  }
  render();
}
function googleAdsCrmPanelHtml() {
  if (currentUser()?.role !== 'owner') return '';
  const g = state.googleAdsCrm;
  if (!g || (!g.loadedAt && !g.loading)) setTimeout(() => loadGoogleAdsCrm(), 0);
  const key = g?.key;
  const sum = g?.summary;
  const connected = key?.active;
  const lastImport = sum?.last_imported_at ? new Date(sum.last_imported_at).toLocaleString('ru-RU') : '';
  return `<div class="p-4 border ${connected && lastImport ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}" data-google-ads-crm>
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div class="font-semibold text-sm mb-1">📈 Google Ads — расходы и окупаемость в CRM</div>
        <p class="text-xs text-gray-600">${connected ? `Ключ CRM активен (${academyEsc(key.key_prefix || '')}…)${key.last_used_at ? ` · скрипт присылал данные ${academyEsc(new Date(key.last_used_at).toLocaleString('ru-RU'))}` : ' · скрипт ещё не присылал данные'}` : 'Не подключено. Создайте ключ — CRM покажет готовый скрипт для Google Ads.'}</p>
        ${g?.error ? `<p class="text-xs text-red-700 mt-1">${academyEsc(g.error)}</p>` : ''}
      </div>
      <div class="flex gap-2 flex-wrap">
        <button class="btn-primary text-sm" onclick="googleAdsCrmCreateKey()">${connected ? 'Новый ключ и скрипт' : 'Создать ключ и скрипт'}</button>
        ${connected ? `<button class="btn-ghost text-sm text-red-600" onclick="googleAdsCrmRevokeKey()">Отключить</button>` : ''}
        <button class="btn-ghost text-sm" onclick="loadGoogleAdsCrm(true)">Обновить</button>
      </div>
    </div>
    ${googleAdsCampaignReportHtml(g?.report)}
    ${lastImport ? `<p class="text-xs text-gray-500 mt-2">Расходы обновлены: ${academyEsc(lastImport)}</p>` : '<p class="text-xs text-gray-500 mt-2">Ожидаем первый импорт расходов из Google Ads.</p>'}
    ${googleAdsConversionsPanelHtml()}
  </div>`;
}
async function googleAdsCrmCreateKey() {
  if (currentUser()?.role !== 'owner') return;
  if (state.googleAdsCrm?.key?.active && !confirm('Создать новый ключ? Старый перестанет работать — скрипт в Google Ads нужно будет заменить.')) return;
  try {
    const response = await fetch('/api/v1/settings/integration-keys', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ integration: 'google_ads' }) });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.data?.key) throw new Error(payload?.errors?.[0]?.message || `Сервер ответил ${response.status}`);
    googleAdsCrmShowScript(payload.data.key);
    state.googleAdsCrm = { ...(state.googleAdsCrm || {}), loadedAt: 0 };
    loadGoogleAdsCrm(true);
  } catch (error) {
    alert('Не удалось создать ключ: ' + (error?.message || error));
  }
}
/** The key is shown once, inside the script; it is not kept in the CRM page. */
function googleAdsCrmShowScript(key) {
  const script = googleAdsCrmScriptText(key);
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content workspace-modal p-6" style="max-width:46rem">
    <h3 class="font-semibold text-lg mb-1">Скрипт для Google Ads</h3>
    <p class="text-sm text-gray-600 mb-3">Ключ CRM уже вставлен в скрипт. Он показан один раз: скопируйте скрипт сейчас.</p>
    <ol class="text-sm list-decimal ml-5 space-y-1 mb-3">
      <li>Google Ads → <b>Инструменты → Массовые действия → Скрипты</b> → <b>+</b> → Новый скрипт.</li>
      <li>Удалите всё в редакторе, вставьте скрипт ниже, нажмите <b>Авторизовать</b> и <b>Выполнить</b>.</li>
      <li>В журнале должно быть «CRM ответила 200». Поставьте расписание <b>Ежедневно</b> и сохраните.</li>
    </ol>
    <textarea id="google-ads-crm-script" readonly style="width:100%;height:16rem;font-family:monospace;font-size:12px">${academyEsc(script)}</textarea>
    <div class="flex gap-2 mt-3 justify-end"><button class="btn-primary" onclick="navigator.clipboard.writeText(document.getElementById('google-ads-crm-script').value); this.textContent='Скопировано'">Скопировать скрипт</button><button class="btn-ghost" onclick="closeModal()">Готово</button></div>
  </div></div>`;
  render();
}
async function googleAdsCrmRevokeKey() {
  if (currentUser()?.role !== 'owner' || !confirm('Отключить ключ? Скрипт в Google Ads перестанет присылать расходы.')) return;
  await fetch('/api/v1/settings/integration-keys?integration=google_ads', { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
  loadGoogleAdsCrm(true);
}

async function aiAssistantLoad() {
  const box = document.getElementById('ai-assistant-clients');
  const toggle = document.getElementById('ai-assistant-enabled');
  if (!box) return;
  const response = await fetch('/api/v1/settings/ai-assistant', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  const data = payload?.data;
  if (!data) { box.textContent = 'Не удалось загрузить подключения.'; return; }
  if (toggle) toggle.checked = data.enabled === true;
  const clients = Array.isArray(data.clients) ? data.clients : [];
  box.innerHTML = clients.length ? clients.map(client => `<div class="flex justify-between gap-2 border-t py-1"><span>${academyEsc(client.client_name)} · ${(client.scopes || []).join(', ')}${client.last_used_at ? ` · ${academyEsc(new Date(client.last_used_at).toLocaleString('ru-RU'))}` : ' · ещё не обращался'}</span><button type="button" class="btn-ghost text-xs" onclick="aiAssistantRevoke('${academyEsc(client.client_id)}')">Отозвать</button></div>`).join('') : 'Подключённых клиентов пока нет.';
}
async function aiAssistantSetEnabled(enabled) {
  await fetch('/api/v1/settings/ai-assistant', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: !!enabled }) });
  aiAssistantLoad();
}
async function aiAssistantCreateToken() {
  const name = prompt('Имя клиента', 'Grok Bot');
  if (!name) return;
  const response = await fetch('/api/v1/settings/ai-assistant', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_name: name, allow_writes: false }) });
  const payload = await response.json().catch(() => null);
  const once = document.getElementById('ai-assistant-once');
  if (once) once.textContent = payload?.data?.token ? `Ключ показывается один раз: ${payload.data.token}` : 'Ключ не создан.';
  aiAssistantLoad();
}
async function aiAssistantRevoke(clientId) {
  if (!confirm('Отозвать это подключение?')) return;
  await fetch('/api/v1/settings/ai-assistant?client_id=' + encodeURIComponent(clientId), { method: 'DELETE', credentials: 'same-origin' });
  aiAssistantLoad();
}
if (typeof document !== 'undefined' && typeof setTimeout === 'function') setTimeout(() => { if (document.getElementById('ai-assistant-clients')) aiAssistantLoad(); }, 0);

// ---------- КЛЮЧ ДЛЯ БОТА-АССИСТЕНТА (Owner, 2026-11-22 21:55) ----------
// «Дай API ключ нашей CRM для бота-ассистента», «полный доступ». The key acts as
// the owner on every /api/v1 route; it is shown once and can be switched off here.
async function loadAssistantKey(force = false) {
  if (currentUser()?.role !== 'owner') return;
  const s = state.assistantKey || {};
  if (s.loading || (!force && s.loadedAt)) return;
  state.assistantKey = { ...s, loading: true };
  const response = await fetch('/api/v1/settings/integration-keys?integration=assistant', { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
  const payload = response?.ok ? await response.json().catch(() => null) : null;
  state.assistantKey = { key: payload?.data || null, loadedAt: Date.now(), loading: false, error: response?.ok ? '' : `Сервер ответил ${response?.status || 'нет ответа'}` };
  render();
}
function assistantKeyPanelHtml() {
  if (currentUser()?.role !== 'owner') return '';
  const a = state.assistantKey;
  if (!a || (!a.loadedAt && !a.loading)) setTimeout(() => loadAssistantKey(), 0);
  const key = a?.key;
  return `<div class="p-4 border ${key?.active ? 'border-emerald-200 bg-emerald-50' : 'border-slate-200 bg-white'}" data-assistant-key>
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div>
        <div class="font-semibold text-sm mb-1">🤖 API-ключ для бота-ассистента</div>
        <p class="text-xs text-gray-600">${key?.active ? `Ключ активен (${academyEsc(key.key_prefix || '')}…)${key.last_used_at ? ` · бот обращался ${academyEsc(new Date(key.last_used_at).toLocaleString('ru-RU'))}` : ' · бот ещё не обращался'}` : 'Не создан.'} Полный доступ владельца ко всем данным CRM — храните ключ только в настройках бота.</p>
        ${a?.error ? `<p class="text-xs text-red-700 mt-1">${academyEsc(a.error)}</p>` : ''}
      </div>
      <div class="flex gap-2 flex-wrap">
        <button class="btn-primary text-sm" onclick="assistantKeyCreate()">${key?.active ? 'Новый ключ' : 'Создать ключ'}</button>
        ${key?.active ? `<button class="btn-ghost text-sm text-red-600" onclick="assistantKeyRevoke()">Отключить</button>` : ''}
      </div>
    </div>
  </div>`;
}
async function assistantKeyCreate() {
  if (currentUser()?.role !== 'owner') return;
  if (state.assistantKey?.key?.active && !confirm('Создать новый ключ? Старый сразу перестанет работать — в боте нужно будет заменить ключ.')) return;
  try {
    const response = await fetch('/api/v1/settings/integration-keys', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ integration: 'assistant' }) });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.data?.key) throw new Error(payload?.errors?.[0]?.message || `Сервер ответил ${response.status}`);
    const base = location.origin;
    state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content workspace-modal p-6" style="max-width:40rem">
      <h3 class="font-semibold text-lg mb-1">Ключ для бота-ассистента</h3>
      <p class="text-sm text-gray-600 mb-3">Показан один раз — скопируйте сейчас и вставьте в настройки бота. Бот отправляет его в заголовке <code>Authorization: Bearer …</code> на адреса <code>${academyEsc(base)}/api/v1/…</code>.</p>
      <textarea id="assistant-key-value" readonly style="width:100%;height:4.5rem;font-family:monospace;font-size:13px">${academyEsc(payload.data.key)}</textarea>
      <div class="flex gap-2 mt-3 justify-end"><button class="btn-primary" onclick="navigator.clipboard.writeText(document.getElementById('assistant-key-value').value); this.textContent='Скопировано'">Скопировать ключ</button><button class="btn-ghost" onclick="closeModal()">Готово</button></div>
    </div></div>`;
    state.assistantKey = { ...(state.assistantKey || {}), loadedAt: 0 };
    loadAssistantKey(true);
  } catch (error) {
    alert('Не удалось создать ключ: ' + (error?.message || error));
  }
}
async function assistantKeyRevoke() {
  if (currentUser()?.role !== 'owner' || !confirm('Отключить ключ? Бот-ассистент сразу потеряет доступ к CRM.')) return;
  await fetch('/api/v1/settings/integration-keys?integration=assistant', { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
  loadAssistantKey(true);
}

// ---------- ШЛЮЗ ДЛЯ CLAUDE И CHATGPT (Owner, 2026-12-07) ----------
// «Давай так сделаем, чтобы тебе CRM была доступна… ты просто даёшь ему
// информацию, и он загружает». Each assistant gets its own connector address
// (MCP) with its own key. Reading is always on; writing (only: add companies to
// the cold-call base) is a separate switch. The key is shown once, never stored
// in the browser, and can be switched off here.
function aiGatewayAssistants() {
  return [
    { id: 'claude', title: 'Claude', where: 'claude.ai → Настройки → Коннекторы → «Добавить свой коннектор»' },
    { id: 'chatgpt', title: 'ChatGPT', where: 'ChatGPT → Настройки → Приложения и коннекторы → «Создать» (режим разработчика)' },
  ];
}
async function loadAiGatewayKeys(force = false) {
  if (currentUser()?.role !== 'owner') return;
  const s = state.aiGateway || {};
  if (s.loading || (!force && s.loadedAt)) return;
  state.aiGateway = { ...s, loading: true };
  const results = await Promise.all(aiGatewayAssistants().map(async a => {
    const response = await fetch(`/api/v1/settings/integration-keys?integration=${a.id}`, { credentials: 'same-origin', cache: 'no-store' }).catch(() => null);
    const payload = response?.ok ? await response.json().catch(() => null) : null;
    return [a.id, { key: payload?.data || null, error: response?.ok ? '' : `Сервер ответил ${response?.status || 'нет ответа'}` }];
  }));
  state.aiGateway = { ...Object.fromEntries(results), loadedAt: Date.now(), loading: false };
  render();
}
function aiGatewayPanelHtml() {
  if (currentUser()?.role !== 'owner') return '';
  const g = state.aiGateway;
  if (!g || (!g.loadedAt && !g.loading)) setTimeout(() => loadAiGatewayKeys(), 0);
  const rows = aiGatewayAssistants().map(a => {
    const entry = g?.[a.id] || {};
    const key = entry.key;
    const used = key?.last_used_at ? ` · обращался ${academyEsc(new Date(key.last_used_at).toLocaleString('ru-RU'))}` : ' · ещё не обращался';
    const actorWarning = key?.active && key.service_actor_ready === false
      ? '<p class="text-xs text-red-700 mt-1">Служебный пользователь шлюза не найден: коннектор ответит ошибкой, пока его не создаст установка обновления.</p>' : '';
    return `<div class="flex flex-wrap items-start justify-between gap-3 py-2 border-t first:border-t-0 border-slate-200">
      <div>
        <div class="font-semibold text-sm">${a.title}</div>
        <p class="text-xs text-gray-600">${key?.active ? `Подключён (${academyEsc(key.key_prefix || '')}…)${used}. ${key.allow_writes ? '<b>Может добавлять компании в холодную базу.</b>' : 'Только чтение.'}` : 'Не подключён.'}</p>
        ${entry.error ? `<p class="text-xs text-red-700 mt-1">${academyEsc(entry.error)}</p>` : ''}${actorWarning}
      </div>
      <div class="flex gap-2 flex-wrap items-center">
        ${key?.active ? `<label class="text-xs flex items-center gap-1"><input type="checkbox" ${key.allow_writes ? 'checked' : ''} onchange="aiGatewaySetWrites('${a.id}', this.checked)"> Разрешить запись</label>` : ''}
        <button class="btn-primary text-sm" onclick="aiGatewayCreate('${a.id}')">${key?.active ? 'Новый адрес' : 'Подключить'}</button>
        ${key?.active ? `<button class="btn-ghost text-sm text-red-600" onclick="aiGatewayRevoke('${a.id}')">Отключить</button>` : ''}
      </div>
    </div>`;
  }).join('');
  return `<div class="p-4 border border-slate-200 bg-white" data-ai-gateway>
    <div class="font-semibold text-sm mb-1">🧠 Шлюз для Claude и ChatGPT</div>
    <p class="text-xs text-gray-600 mb-2">Ассистент видит проекты, клиентов, заявки с сайта и холодную базу. Запись — только добавление компаний в холодную базу, без дублей, и только если вы её разрешили. Удалять, платить, писать клиентам, менять цены и зарплаты шлюз не может. Каждое обращение записывается в журнал.</p>
    ${rows}
  </div>`;
}
async function aiGatewayCreate(integration) {
  if (currentUser()?.role !== 'owner') return;
  const assistant = aiGatewayAssistants().find(a => a.id === integration);
  if (!assistant) return;
  const current = state.aiGateway?.[integration]?.key;
  if (current?.active && !confirm(`Создать новый адрес для ${assistant.title}? Старый сразу перестанет работать.`)) return;
  const allowWrites = current?.active ? Boolean(current.allow_writes) : confirm(`Разрешить ${assistant.title} добавлять компании в холодную базу?\n\nОК — чтение и добавление компаний.\nОтмена — только чтение (можно включить позже).`);
  try {
    const response = await fetch('/api/v1/settings/integration-keys', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ integration, allow_writes: allowWrites }) });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload?.data?.key) throw new Error(payload?.errors?.[0]?.message || `Сервер ответил ${response.status}`);
    const url = `${location.origin}/api/mcp/${payload.data.key}`;
    state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content workspace-modal p-6" style="max-width:42rem">
      <h3 class="font-semibold text-lg mb-1">Адрес коннектора для ${assistant.title}</h3>
      <p class="text-sm text-gray-600 mb-3">Показан один раз. Адрес — это и есть ключ: не пересылайте его и не вставляйте в чаты. Вставьте его в ${academyEsc(assistant.where)}, поле «URL», без авторизации (OAuth не нужен).</p>
      <textarea id="ai-gateway-url" readonly style="width:100%;height:5rem;font-family:monospace;font-size:13px">${academyEsc(url)}</textarea>
      <div class="flex gap-2 mt-3 justify-end"><button class="btn-primary" onclick="navigator.clipboard.writeText(document.getElementById('ai-gateway-url').value); this.textContent='Скопировано'">Скопировать адрес</button><button class="btn-ghost" onclick="closeModal()">Готово</button></div>
    </div></div>`;
    loadAiGatewayKeys(true);
  } catch (error) {
    alert('Не удалось подключить: ' + (error?.message || error));
  }
}
async function aiGatewaySetWrites(integration, allowWrites) {
  if (currentUser()?.role !== 'owner') return;
  const response = await fetch('/api/v1/settings/integration-keys', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ integration, allow_writes: allowWrites }) }).catch(() => null);
  if (!response?.ok) alert('Не удалось сохранить: сервер ответил ' + (response?.status || 'нет ответа'));
  loadAiGatewayKeys(true);
}
async function aiGatewayRevoke(integration) {
  const assistant = aiGatewayAssistants().find(a => a.id === integration);
  if (currentUser()?.role !== 'owner' || !assistant || !confirm(`Отключить ${assistant.title}? Он сразу потеряет доступ к CRM.`)) return;
  await fetch(`/api/v1/settings/integration-keys?integration=${integration}`, { method: 'DELETE', credentials: 'same-origin' }).catch(() => null);
  loadAiGatewayKeys(true);
}

// ---------- GOOGLE ADS: КОНВЕРСИИ ИЗ CRM (Owner, 2026-10-25, спецификация) ----------
// «Вот что нужно делать» (Google Ads CRM integration spec): qualified leads and
// sales with their value go from the CRM to Google Ads through Data Manager
// API. The owner pastes the service-account key and the conversion IDs here;
// the server sends every 10 minutes, test mode first, live after confirmation.
function googleAdsReportMoney(value, currency) {
  if (!/^[A-Z]{3}$/.test(String(currency || 'USD'))) return new Intl.NumberFormat('ru-RU').format(Number(value) || 0) + ' (валюта не указана)';
  return new Intl.NumberFormat('ru-RU', { style: 'currency', currency: currency || 'USD' }).format(Number(value) || 0);
}
function googleAdsCampaignReportHtml(report) {
  if (!report) return '';
  const esc = academyEsc;
  const issue = key => ({ project_not_completed: 'Проект ещё не завершён', material_cost_not_verified: 'Нужно проверить списание плёнки и себестоимость комплектующих', work_not_completed: 'Не все этапы завершены', expenses_not_actual: 'Есть неподтверждённые фактические расходы', invalid_cost_records: 'Нужно исправить неполные суммы затрат', payroll_not_settled: 'Нужно сверить выплату комиссии и работ без этапов в разделе «Зарплата»', unsupported_installer_commission: 'Комиссия монтажника не начисляется действующим расчётом зарплаты. Владелец должен сверить обязательство и настроить поддерживаемую схему оплаты', expense_links_not_reviewed: 'Нужно сверить оплаты с учтённым материалом и расходами проекта' }[key] || key);
  return `<div class="mt-3" data-google-ads-profitability>
    <div class="flex flex-wrap gap-2 items-end">${(report.available_accounts || []).length > 1 ? `<label class="text-xs">Аккаунт Google Ads<select id="gads-report-account"><option value="">Выберите аккаунт</option>${report.available_accounts.map(id => `<option value="${esc(id)}" ${id === report.customer_id ? 'selected' : ''}>${esc(id)}</option>`).join('')}</select></label>` : ''}<label class="text-xs">Лиды с<input type="date" id="gads-report-start" value="${esc(report.start_date)}"></label><label class="text-xs">по<input type="date" id="gads-report-end" value="${esc(report.end_date)}"></label><button class="btn-ghost text-sm" onclick="googleAdsReportRange()">Показать</button><button class="btn-ghost text-sm" onclick="googleAdsBindProject()">Привязать исходную кампанию проекта</button></div>
    <p class="text-xs text-gray-600 mt-2">Когорты по дате первого привлечения · Pacific. Расходы за выбранные даты; оплаты этих проектов — на текущий момент. ROAS: полученные деньги за закрытые проекты / реклама. ROI учитывает подтверждённые прямые затраты; общие расходы компании и налоги не включены. Пока проект открыт или затраты не сверены, ROI не показывается.</p>
    ${report.unattributed_projects ? `<p class="text-xs text-amber-800 mt-2">Проектов Google без подтверждённой кампании: ${Number(report.unattributed_projects)}. Их выручка не распределяется по догадке.</p>` : ''}
    ${(report.campaigns || []).map(c => `<div class="p-3 border bg-white mt-2" style="min-width:0;overflow-wrap:anywhere">
      <div class="font-semibold text-sm">${esc(c.campaign_name)} <span class="text-xs text-gray-500">${esc(c.customer_id)} / ${esc(c.campaign_id)} · ${esc(c.currency)}</span></div>
      <div class="grid grid-cols-2 md:grid-cols-4 gap-2 mt-2 text-sm"><div>Реклама<br><b>${googleAdsReportMoney(c.ad_spend, c.currency)}</b></div><div>Лиды / продажи<br><b>${Number(c.leads)} / ${Number(c.won)}</b></div><div>Оплаты закрытых проектов<br><b>${googleAdsReportMoney(c.realized_revenue, c.currency)}</b></div><div>ROAS / ROI<br><b>${c.roas == null ? '—' : esc(c.roas) + '×'} / ${c.roi_percent == null ? 'нужна сверка затрат' : esc(c.roi_percent) + '%'}</b></div></div>
      <p class="text-xs text-gray-500 mt-1">Цена лида ${c.cost_per_lead == null ? '—' : googleAdsReportMoney(c.cost_per_lead, c.currency)} · ${esc(c.clicks)} кликов · все полученные оплаты ${googleAdsReportMoney(c.received, c.currency)}${c.pending_cost_reviews ? ` · проектов до завершения / сверки: ${Number(c.pending_cost_reviews)}` : ''}</p>
      ${(c.projects || []).length ? `<details class="mt-2"><summary class="text-xs cursor-pointer">Проверить проекты и фактические затраты</summary>${c.projects.map(p => `<div class="text-xs border-t py-2"><b>${esc(p.number)}</b> · получено ${googleAdsReportMoney(p.received, c.currency)} · прямые затраты ${googleAdsReportMoney(p.direct_cost, c.currency)}<div>${(p.issues || []).map(key => esc(issue(key))).join(' · ')}</div>${(p.expense_links || []).map(t => `<label class="block mt-2">Банковский расход ${googleAdsReportMoney(t.amount, c.currency)} · ${esc(financeCategoryLabel(t.category))}<select onchange="googleAdsLinkExpense('${esc(jsQuote(p.order_id))}','${esc(jsQuote(t.transaction_id))}',this.value)"><option value="">Сверьте, где учтена эта оплата</option>${t.warehouse_available ? '<option value="warehouse">Оплата списанной плёнки (превышение добавится к затратам)</option>' : ''}${t.service_material_available ? '<option value="service_material">Оплата учтённых комплектующих (превышение добавится к затратам)</option>' : ''}<option value="separate">Отдельный расход, не записанный выше</option>${(p.expense_choices || []).map(e => `<option value="${esc(e.expense_id)}">${esc(e.label)} · ${googleAdsReportMoney(e.amount, c.currency)}</option>`).join('')}</select></label>`).join('')}${(p.issues || []).includes('payroll_not_settled') ? `<button class="btn-ghost text-xs" onclick="googleAdsConfirmProjectPayroll('${esc(jsQuote(p.order_id))}','${esc(jsQuote(p.cost_fingerprint))}')">Сверить выплату начислений</button>` : ''}${p.costs_confirmed ? '✓ Затраты сверены владельцем' : !(p.issues || []).length ? `<button class="btn-ghost text-xs" onclick="googleAdsConfirmProjectCosts('${esc(jsQuote(p.order_id))}','${esc(jsQuote(p.cost_fingerprint))}','${esc(jsQuote(p.direct_cost))}','${esc(jsQuote(c.currency))}')">Подтвердить полноту фактических затрат</button>` : ''}</div>`).join('')}</details>` : ''}
    </div>`).join('') || '<p class="text-xs text-gray-500 mt-2">Нет данных за выбранный период.</p>'}
  </div>`;
}
function googleAdsReportRange() {
  const start = document.getElementById('gads-report-start')?.value || '';
  const end = document.getElementById('gads-report-end')?.value || '';
  const customer = document.getElementById('gads-report-account')?.value || state.googleAdsCrm?.report?.customer_id || '';
  state.googleAdsCrm = { ...(state.googleAdsCrm || {}), filters: '?' + new URLSearchParams({ start_date: start, end_date: end, ...(customer ? { customer_id: customer } : {}) }) };
  loadGoogleAdsCrm(true);
}
async function googleAdsLinkExpense(orderId, transactionId, expenseId) {
  if (!expenseId || currentUser()?.role !== 'owner') return;
  try {
    await googleAdsConvRequest('/api/v1/integrations/google-ads/project', 'POST', { operation: 'link_expense', order_id: orderId, transaction_id: transactionId, expense_id: ['separate', 'warehouse', 'service_material'].includes(expenseId) ? null : expenseId, ...(['warehouse', 'service_material'].includes(expenseId) ? { inventory_cost_treatment: expenseId } : {}) });
    loadGoogleAdsCrm(true);
  } catch (error) { alert(error.message); }
}
async function googleAdsConfirmProjectPayroll(orderId, fingerprint) {
  if (currentUser()?.role !== 'owner') return;
  const project = (state.googleAdsCrm?.report?.campaigns || []).flatMap(c => c.projects || []).find(p => p.order_id === orderId);
  const order = getOrder(orderId) || (db.archivedOrders || []).find(o => o.id === orderId);
  if (!project || !order || !project.payroll_review_user_ids?.length) return;
  const unsettled = project.payroll_review_user_ids.some(userId => {
    const earned = calcUserPayoutForPeriod(userId, new Date(0), new Date('9999-12-31'), [order]).breakdown
      .filter(b => b.orderId === orderId && !b.stageId).reduce((sum, b) => sum + Number(b.amount), 0);
    const paid = (order.payouts || []).filter(p => p.userId === userId && p.paid === true && !p.stageId).reduce((sum, p) => sum + Number(p.amount), 0);
    return !Number.isFinite(earned) || !Number.isFinite(paid) || paid + 0.005 < earned;
  });
  if (unsettled) return alert('Есть невыплаченные начисления. Сверьте и завершите выплату в разделе «Зарплата», затем обновите отчёт.');
  if (!confirm('Подтвердить: комиссия и работы без этапов полностью начислены и выплачены в разделе «Зарплата», данные проекта и ставки актуальны? Это отдельная проверка владельца, без создания новых сумм или выплат.')) return;
  try {
    await googleAdsConvRequest('/api/v1/integrations/google-ads/project', 'POST', { operation: 'confirm_payroll', order_id: orderId, cost_fingerprint: fingerprint, confirmation: 'PAYROLL_SETTLED' });
    loadGoogleAdsCrm(true);
  } catch (error) { alert(error.message); }
}
async function googleAdsConfirmProjectCosts(orderId, fingerprint, amount, currency) {
  if (currentUser()?.role !== 'owner' || !confirm(`Подтвердить, что все прямые затраты проекта внесены и сверены: ${googleAdsReportMoney(amount, currency)}? Сверьте материалы, начисления, комиссии и расходы. Отсутствующие затраты завышают ROI.`)) return;
  try {
    await googleAdsConvRequest('/api/v1/integrations/google-ads/project', 'POST', { operation: 'confirm_costs', order_id: orderId, cost_fingerprint: fingerprint });
    loadGoogleAdsCrm(true);
  } catch (error) { alert(error.message); }
}
function googleAdsBindProject() {
  if (currentUser()?.role !== 'owner') return;
  const report = state.googleAdsCrm?.report || {};
  const campaigns = report.campaigns || [];
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content workspace-modal p-5" style="max-width:38rem"><h3 class="font-semibold">Исходная кампания Google Ads</h3>
    <p class="text-xs text-gray-600 mt-2">Выберите кампанию по проверенным данным формы или коллтрекинга. Телефон сам по себе не определяет рекламный источник. Исходная привязка сохраняется один раз.</p>
    <label class="block text-sm mt-2">Проект<select id="gads-bind-project">${(report.projects_without_campaign || []).map(p => `<option value="${academyEsc(p.order_id)}">${academyEsc(p.number)}</option>`).join('')}</select></label>
    <label class="block text-sm mt-2">Кампания<select id="gads-bind-campaign">${campaigns.map(c => `<option value="${academyEsc(c.customer_id + '|' + c.campaign_id)}">${academyEsc(c.campaign_name)} · ${academyEsc(c.customer_id)}</option>`).join('')}</select></label>
    <label class="block text-sm mt-2">Канал<select id="gads-bind-channel"><option value="WEB">Форма сайта</option><option value="PHONE">Телефонный звонок</option></select></label>
    <label class="block text-sm mt-2">GCLID, если передан коллтрекингом / формой<input id="gads-bind-gclid" autocomplete="off"></label>
    <label class="block text-sm mt-2"><input id="gads-bind-consent" type="checkbox"> Есть записанное согласие клиента на передачу контактных данных Google Ads для измерения рекламы</label>
    <label class="block text-sm mt-2">Где записано согласие<input id="gads-bind-evidence" placeholder="Форма и версия текста / запись согласия"></label>
    <p class="text-xs text-gray-500 mt-2">Без согласия CRM не передаёт хешированные контакты. Эта отметка не даёт согласия на рекламные аудитории.</p>
    <div class="flex gap-2 mt-3"><button class="btn-primary" onclick="googleAdsSaveProjectBinding()">Сохранить привязку</button><button class="btn-ghost" onclick="closeModal()">Отмена</button></div></div></div>`;
  render();
}
async function googleAdsSaveProjectBinding() {
  const value = id => document.getElementById(id)?.value || '';
  const parts = value('gads-bind-campaign').split('|');
  try {
    await googleAdsConvRequest('/api/v1/integrations/google-ads/project', 'POST', { operation: 'bind_campaign', order_id: value('gads-bind-project'), customer_id: parts[0], campaign_id: parts[1], gclid: value('gads-bind-gclid'), source_channel: value('gads-bind-channel'), ad_user_data: document.getElementById('gads-bind-consent')?.checked ? 'GRANTED' : 'UNKNOWN', consent_evidence: value('gads-bind-evidence') });
    closeModal(); loadGoogleAdsCrm(true);
  } catch (error) { alert(error.message); }
}
async function googleAdsConvToggleDelivery() {
  try {
    const enabled = state.googleAdsConv?.settings?.upload_enabled === true;
    await googleAdsConvRequest('/api/v1/integrations/google-ads/settings', 'PATCH', { upload_enabled: !enabled, ...(!enabled ? { validate_only: true } : {}) });
    loadGoogleAdsConversions(true);
  } catch (error) { alert(error.message); }
}
async function loadGoogleAdsConversions(force = false) {
  if (currentUser()?.role !== 'owner') return;
  const s = state.googleAdsConv || {};
  if (s.loading || (!force && s.loadedAt && Date.now() - s.loadedAt < 60000)) return;
  state.googleAdsConv = { ...s, loading: true };
  const get = async url => { const r = await fetch(url, { credentials: 'same-origin', cache: 'no-store' }); return r.ok ? (await r.json())?.data : null; };
  try {
    const [settings, status, access] = await Promise.all([get('/api/v1/integrations/google-ads/settings'), get('/api/v1/integrations/google-ads/status'), get('/api/v1/integrations/google-ads/credentials')]);
    state.googleAdsConv = { settings, status, access, loadedAt: Date.now(), loading: false };
  } catch (error) {
    state.googleAdsConv = { ...s, loading: false, loadedAt: Date.now(), error: error?.message || String(error) };
  }
  render();
}
function googleAdsConversionsPanelHtml() {
  if (currentUser()?.role !== 'owner') return '';
  const g = state.googleAdsConv;
  if (!g || (!g.loadedAt && !g.loading)) setTimeout(() => loadGoogleAdsConversions(), 0);
  const st = g?.settings || {};
  const access = g?.access || {};
  const status = g?.status || {};
  const outbox = status.conversions?.outbox || {};
  const waiting = status.conversions?.awaiting_configuration || {};
  const problems = status.conversions?.recent_problems || [];
  const ids = st.conversion_owner_customer_id && st.converted_lead_action_id;
  const live = status.upload_enabled && status.validate_only === false;
  const step = (done, n, title, body) => `<div class="p-3 border bg-white mt-2" style="border-left:4px solid ${done ? '#16a34a' : '#d97706'}"><div class="text-sm font-semibold">${done ? '✓' : n} ${title}</div>${body}</div>`;
  const field = (id, label, value, hint) => `<label class="block text-xs mt-2">${label}<input id="${id}" value="${academyEsc(value || '')}" placeholder="${academyEsc(hint || '')}" inputmode="numeric"></label>`;
  const counts = Object.entries(outbox).map(([k, v]) => `${academyEsc(k)}: ${Number(v)}`).join(' · ') || 'пока пусто';
  return `<div class="p-4 border border-slate-200 bg-slate-50 mt-3" data-google-ads-conversions>
    <div class="font-semibold text-sm">🎯 Конверсии в Google Ads — квалифицированные лиды и продажи с суммой</div>
    <p class="text-xs text-gray-600 mt-1">CRM отправляет квалифицированный лид на выбранном ниже этапе и подтверждённую продажу с суммой. Продажа фиксируется после подписи и аванса либо после сохранённого принятия проекта по оплате. Данные позволяют оценивать рекламу; их использование для ставок зависит от выбранных целей кампаний.</p>
    ${g?.error ? `<p class="text-xs text-red-700 mt-1">${academyEsc(g.error)}</p>` : ''}
    ${step(access.configured, '1', 'Доступ CRM к Google', access.configured
      ? `<p class="text-xs text-gray-600 mt-1">Сервисный аккаунт: <code>${academyEsc(access.service_account_email || 'задан на сервере')}</code>. Он должен быть добавлен пользователем в Google Ads (Админ → Доступ и безопасность → «+», роль «Стандартный»).</p>${access.source === 'crm' ? `<button class="btn-ghost text-xs text-red-600 mt-1" onclick="googleAdsConvClearAccess()">Удалить ключ</button>` : ''}`
      : `<ol class="text-xs list-decimal ml-4 mt-1 space-y-1"><li>console.cloud.google.com → создайте проект → «APIs & Services» → включите <b>Data Manager API</b>.</li><li>«IAM & Admin → Service Accounts» → создайте аккаунт → «Keys → Add key → JSON» — скачается файл.</li><li>Выберите скачанный JSON-файл ниже. Содержимое ключа не показывается.</li><li>В Google Ads: Админ → Доступ и безопасность → «+» → email сервисного аккаунта, роль «Стандартный».</li></ol>
        <label class="block text-xs mt-2">JSON-файл ключа (до 64 КБ)<input id="gads-sa-file" type="file" accept=".json,application/json"></label>
        <button class="btn-primary text-sm mt-1" onclick="googleAdsConvSaveAccess()">Сохранить доступ</button><p class="text-xs text-gray-500 mt-1">Ключ уходит прямо на сервер и хранится зашифрованным; в CRM и чате его больше не видно.</p>`)}
    ${step(ids, '2', 'ID аккаунта и конверсий', `<p class="text-xs text-gray-600 mt-1">В Google Ads: Цели → Конверсии → «+ Новое действие» → «Импорт» → «CRM, файлы и другие источники» → «Отслеживать конверсии по кликам». Создайте два действия: <b>CRM – Qualified Lead</b> (категория «Квалифицированный лид», ценность одна, учитывать одну) и <b>CRM – Converted Lead</b> (категория «Конвертированный лид», ценность из CRM, учитывать каждую). Пока ставьте их «вторичными». ID действия — число в адресе страницы действия (ctId=…).</p>
      ${field('gads-customer', 'Customer ID аккаунта Google Ads (123-456-7890)', st.conversion_owner_customer_id, '1234567890')}
      ${field('gads-login', 'Login customer ID — только если вход через управляющий аккаунт (MCC)', st.login_customer_id, 'необязательно')}
      ${field('gads-project', 'ID проекта Google Cloud', st.cloud_project_id, 'rolanpro-ads')}
      ${field('gads-qualified', 'ID действия «CRM – Qualified Lead»', st.qualified_lead_action_id, 'число')}
      ${field('gads-converted', 'ID действия «CRM – Converted Lead»', st.converted_lead_action_id, 'число')}
      <label class="block text-xs mt-2">Когда лид считается квалифицированным<select id="gads-stage"><option value="" ${st.qualification_pipeline_status_code ? '' : 'selected'}>Не отправлять квалифицированных</option><option value="QUALIFIED" ${st.qualification_pipeline_status_code === 'QUALIFIED' ? 'selected' : ''}>Менеджер отметил «Квалифицирован»</option><option value="CONSULTATION_SCHEDULED" ${st.qualification_pipeline_status_code === 'CONSULTATION_SCHEDULED' ? 'selected' : ''}>Консультация назначена</option><option value="PROPOSAL_SENT" ${st.qualification_pipeline_status_code === 'PROPOSAL_SENT' ? 'selected' : ''}>КП отправлено клиенту</option></select></label>
      <button class="btn-primary text-sm mt-2" onclick="googleAdsConvSaveSettings()">Сохранить</button>`)}
    ${step(live, '3', live ? 'Живая отправка включена' : 'Тестовый режим → живая отправка', live
      ? '<p class="text-xs text-gray-600 mt-1">Живая отправка разрешена: подходящие события CRM отправляются автоматически. Приём и сопоставление проверяйте по состоянию очереди и результатам в Google Ads; включение режима само по себе их не подтверждает. Цели и стратегию ставок меняйте только после проверки реальных результатов и отдельного решения владельца.</p>'
      : `<p class="text-xs text-gray-600 mt-1">Сейчас Google только проверяет события и ничего не записывает. Для живой отправки владелец сервера должен разрешить её в конфигурации. Когда в «Состоянии» появятся «validated» без ошибок — включайте живую отправку.</p><button class="btn-ghost text-sm mt-1" ${access.configured && ids && status.environment_live_enabled ? '' : 'disabled'} onclick="googleAdsConvGoLive()">Включить живую отправку</button>`)}
    <div class="p-3 border bg-white mt-2"><div class="flex justify-between items-center gap-2"><div class="text-sm font-semibold">Состояние</div><div class="flex gap-2"><button class="btn-ghost text-xs" onclick="googleAdsConvToggleDelivery()">${st.upload_enabled ? 'Приостановить отправку' : 'Включить проверку'}</button><button class="btn-ghost text-xs" onclick="googleAdsConvSyncNow()">Отправить сейчас</button><button class="btn-ghost text-xs" onclick="loadGoogleAdsConversions(true)">Обновить</button></div></div>
      <p class="text-xs text-gray-600 mt-1">Очередь: ${counts}.${Number(waiting.converted_lead) || Number(waiting.qualified_lead) ? ` Ждут настройки ID: продажи ${Number(waiting.converted_lead) || 0}, квалифицированные ${Number(waiting.qualified_lead) || 0}.` : ''} Отправка идёт сама каждые 10 минут.</p>
      ${problems.length ? `<div class="text-xs text-red-700 mt-1">${problems.slice(0, 3).map(p => academyEsc(String(p.last_error?.message || p.processing_status || 'ошибка').slice(0, 140))).join('<br>')}</div>` : ''}
    </div>
  </div>`;
}
async function googleAdsConvRequest(url, method, body) {
  const response = await fetch(url, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.errors?.[0]?.message || `Сервер ответил ${response.status}`);
  return payload?.data;
}
async function googleAdsConvSaveAccess() {
  const box = document.getElementById('gads-sa-file');
  let file = null;
  let json = null;
  try {
    if (currentUser()?.role !== 'owner') return;
    file = box?.files?.[0];
    if (!file) return alert('Выберите JSON-файл ключа.');
    if (file.size <= 0 || file.size > 64 * 1024) return alert('Выберите JSON-файл ключа размером до 64 КБ.');
    json = JSON.parse(await file.text());
    if (!json || typeof json !== 'object' || Array.isArray(json)) return alert('Выберите корректный JSON-файл ключа.');
    await googleAdsConvRequest('/api/v1/integrations/google-ads/credentials', 'PUT', { service_account_json: json });
    loadGoogleAdsConversions(true);
  } catch { alert('Ключ не сохранён. Проверьте JSON-файл и повторите попытку.'); }
  finally { file = null; json = null; if (box) box.value = ''; }
}
async function googleAdsConvClearAccess() {
  if (!confirm('Удалить ключ доступа к Google? Отправка конверсий остановится.')) return;
  await googleAdsConvRequest('/api/v1/integrations/google-ads/credentials', 'DELETE').catch(error => alert(error.message));
  loadGoogleAdsConversions(true);
}
async function googleAdsConvSaveSettings() {
  const value = id => (document.getElementById(id)?.value || '').trim();
  try {
    await googleAdsConvRequest('/api/v1/integrations/google-ads/settings', 'PATCH', {
      conversion_owner_customer_id: value('gads-customer') || null,
      login_customer_id: value('gads-login') || null,
      cloud_project_id: value('gads-project') || null,
      qualified_lead_action_id: value('gads-qualified') || null,
      converted_lead_action_id: value('gads-converted') || null,
      qualification_pipeline_status_code: value('gads-stage') || null,
    });
    loadGoogleAdsConversions(true);
  } catch (error) { alert('Не сохранено: ' + (error?.message || error)); }
}
async function googleAdsConvGoLive() {
  const customer = state.googleAdsConv?.settings?.conversion_owner_customer_id || '';
  const typed = prompt(`Включить живую отправку конверсий в Google Ads ${customer}? Введите Customer ID аккаунта для подтверждения.`, '');
  if (typed === null) return;
  try {
    await googleAdsConvRequest('/api/v1/integrations/google-ads/live/activate', 'POST', { confirmation: 'ENABLE_LIVE_GOOGLE_ADS_UPLOADS', customer_id: typed });
    loadGoogleAdsConversions(true);
  } catch (error) { alert('Не включено: ' + (error?.message || error)); }
}
async function googleAdsConvSyncNow() {
  try {
    const result = await googleAdsConvRequest('/api/v1/integrations/google-ads/sync-now', 'POST');
    const why = { not_enabled: 'отправка приостановлена — включите проверку или заполните ID на шаге 2', no_credentials: 'сначала сохраните доступ на шаге 1', already_running: 'отправка уже идёт' };
    alert(result?.skipped ? `Не отправлено: ${why[result.skipped] || result.skipped}.` : `Готово: отправлено ${result?.uploads || 0}, проверено статусов ${result?.statuses || 0}.`);
    loadGoogleAdsConversions(true);
  } catch (error) { alert('Ошибка отправки: ' + (error?.message || error)); }
}

// ---------- НАЗНАЧИТЬ МОНТАЖ ПО УСЛУГАМ (Owner, 2026-10-25, макет 12–14) ----------
// «Назначить монтаж» opens its own window: the project's services in order,
// each with its specialists, a start and an end. What is known now is planned
// now; the rest stays «не назначено» and is planned when its time comes. The
// calendar and the kanban show each service as a coloured stripe.
function installWorkKind(group) {
  const offering = serviceOffering(group?.lines?.[0]?.offeringId || '');
  const text = `${group?.name || ''} ${offering?.name || ''}`.toLowerCase();
  if (group?.windows?.length) return 'film';
  if (/силикон|silicon|герметик|sealant/.test(text) || offering?.unit === 'lft') return 'silicone';
  if (/блок|питан|электр|провод|power|wiring|electric/.test(text)) return 'electric';
  if (/строит|отделк|construction|finish|отделоч|маляр/.test(text)) return 'finish';
  // Removing old film is preparation, not «Монтаж плёнки» (Owner's screenshot, 2026-11-13).
  if (/снят|удален|демонтаж|removal/.test(text)) return 'other';
  if (/плёнк|пленк|film|монтаж/.test(text)) return 'film';
  return 'other';
}
function installWorkKindMeta(kind) {
  return ({
    film: { color: '#DC2626', label: 'Монтаж плёнки' },
    electric: { color: '#2563EB', label: 'Электрика' },
    finish: { color: '#7C3AED', label: 'Стройка и отделка' },
    silicone: { color: '#6B7280', label: 'Силикон' },
    other: { color: '#475569', label: 'Работа' },
  })[kind] || { color: '#475569', label: 'Работа' };
}
/** The planned end: saved, else the start plus 8 hours. */
function installPlanEnd(plan) {
  const end = Date.parse(plan?.endsAt || '');
  if (!Number.isNaN(end)) return new Date(end);
  const start = Date.parse(plan?.installationAt || '');
  return Number.isNaN(start) ? null : new Date(start + 8 * 3600 * 1000);
}
function installPlanComplete(plan) {
  return !!plan?.installationAt && ((plan.installerIds || []).length > 0 || (plan.hiredNames || []).length > 0);
}
/** Services in order with their plan, kind and state. */
function installWindowRows(o) {
  const plans = projectPlannedSchedules(o);
  const rows = projectServiceGroups(o).map(group => {
    const plan = plans.find(item => item.id === group.id) || { id: group.id, installationAt: '', installerIds: [] };
    const kind = installWorkKind(group);
    const done = projectServiceProgress(o, group.id).status === 'done';
    return { group, plan, kind, meta: installWorkKindMeta(kind), done, planned: installPlanComplete(plan) };
  });
  // Owner, 2026-10-26: Smart goes electrician first, then the film.
  const smart = measureAllWindows(o).some(({ win }) => win.measureScope === 'smart_film');
  const rank = row => (smart && row.kind === 'electric' ? 0 : 1);
  return rows.map((row, i) => ({ row, i })).sort((a, b) => rank(a.row) - rank(b.row) || a.i - b.i).map(({ row }, index) => ({ ...row, index }));
}
function installRangeText(plan) {
  const start = plan?.installationAt ? new Date(plan.installationAt) : null;
  const end = installPlanEnd(plan);
  if (!start || Number.isNaN(start.getTime())) return '';
  const day = d => d.toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
  const time = d => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (!end) return `${day(start)} ${time(start)}`;
  return start.toDateString() === end.toDateString() ? `${day(start)} ${time(start)}–${time(end)}` : `${day(start)} ${time(start)} → ${day(end)} ${time(end)}`;
}
function installCrewText(plan) {
  const staff = (plan?.installerIds || []).map(id => getUser(id)?.name).filter(Boolean);
  const hired = (plan?.hiredNames || []).map(name => `${name} · наёмный`);
  return [...staff, ...hired].join(', ');
}
/** Other jobs of this specialist that overlap the given time. */
function installBusyWith(userId, startIso, endIso, skipOrderId, skipKey) {
  const start = Date.parse(startIso || '');
  const end = Date.parse(endIso || '') || (start + 8 * 3600 * 1000);
  if (Number.isNaN(start)) return [];
  return (db.orders || []).flatMap(order => (order.serviceSchedules || [])
    .filter(plan => (plan.installerIds || []).includes(userId) && !(order.id === skipOrderId && (skipKey === installWholeProjectKey() || plan.id === skipKey)) && !CLOSED_PROJECT_STATUSES.includes(order.status) && order.status !== 'cancelled')
    .filter(plan => { const s = Date.parse(plan.installationAt || ''); const e = installPlanEnd(plan)?.getTime(); return !Number.isNaN(s) && e && s < end && e > start; })
    .map(() => order.number));
}
// Owner, 2026-11-13: «нужна возможность выбрать исполнителей на весь проект» —
// one crew and one date for every service still to do, instead of opening each.
// (A function, not a constant: only functions of this module are composed into the page.)
function installWholeProjectKey() { return '*'; }
function openInstallWindow(oid, key = '') {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  state._installWindow = { oid, key, draft: null };
  if (key === installWholeProjectKey()) {
    // Start from what is already planned, so «на весь проект» extends a first choice instead of erasing it.
    const seed = installWindowRows(o).find(item => !item.done && item.planned)?.plan || {};
    state._installWindow.draft = { installerIds: [...(seed.installerIds || [])], hiredNames: [...(seed.hiredNames || [])], installationAt: seed.installationAt || '', endsAt: seed.endsAt || installPlanEnd(seed)?.toISOString() || '', note: seed.note || '' };
  } else if (key) {
    const row = installWindowRows(o).find(item => item.group.id === key);
    if (row) state._installWindow.draft = { installerIds: [...(row.plan.installerIds || [])], hiredNames: [...(row.plan.hiredNames || [])], installationAt: row.plan.installationAt || '', endsAt: row.plan.endsAt || installPlanEnd(row.plan)?.toISOString() || '', note: row.plan.note || '' };
  }
  historyLoadContractors();
  state.modal = installWindowHtml(o);
  render();
  if (!key) projectTravelRefresh(oid);
}
function closeInstallWindow() {
  state._installWindow = null;
  closeModal();
}
function installWindowHtml(o) {
  const w = state._installWindow || {};
  const rows = installWindowRows(o);
  const plannedCount = rows.filter(row => row.planned).length;
  const readinessIssues = o.status === 'proposal_accepted' && typeof projectProductionReadiness === 'function' && !(typeof crmImportMode === 'function' && crmImportMode())
    ? projectProductionReadiness(o)
    : [];
  const readinessBox = readinessIssues.length ? `<div class="rp-dirwin-warn" style="background:#eff6ff;border-color:#60a5fa;color:#1e3a8a">
      <b>План можно сохранить уже сейчас.</b>
      <div style="margin-top:6px">До публикации дат в календарь нужно: ${readinessIssues.slice(0, 5).map(academyEsc).join('; ')}${readinessIssues.length > 5 ? `; и ещё ${readinessIssues.length - 5}` : ''}.</div>
      <div style="margin-top:6px">Исполнитель и даты не потеряются — закончите проверку и вернитесь к подтверждению.</div>
    </div>` : '';
  const technicalWarnings = typeof orderInstallationTechnicalWarnings === 'function'
    ? orderInstallationTechnicalWarnings(o)
    : [];
  const warningBox = technicalWarnings.length ? `<div class="rp-dirwin-warn" style="background:#fff7ed;border-color:#fb923c;color:#9a3412">
      <b>⚠ Монтаж можно назначить, но на объекте нужно уточнить:</b>
      <ul style="margin:6px 0 0 18px">${technicalWarnings.slice(0, 5).map(item => `<li>${academyEsc(item)}</li>`).join('')}${technicalWarnings.length > 5 ? `<li>И ещё ${technicalWarnings.length - 5}</li>` : ''}</ul>
      <div style="margin-top:6px">Это попадёт в заказ-наряд как обязательное уточнение до начала работ.</div>
    </div>` : '';
  const head = (kicker, title, sub, back) => `<header class="order-workspace-modal-head rp-dirwin-head">
      <button type="button" class="workspace-back" onclick="${back}">${back.startsWith('closeInstallWindow') ? '← К проекту' : '← Все услуги'}</button>
      <div class="order-workspace-modal-heading"><div><div class="order-workspace-modal-kicker">${kicker}</div><h3>${title}</h3>${sub ? `<div class="text-xs text-gray-500">${sub}</div>` : ''}</div></div>
    </header>`;
  const shell = (color, inner) => `<div class="modal-backdrop order-workspace-backdrop" onclick="if(event.target===this) closeInstallWindow()">
    <div class="modal-content workspace-modal order-workspace-modal rp-dirwin install-window" style="--workspace-color:${color};--dir-color:${color}" onclick="event.stopPropagation()" role="dialog" aria-modal="true" aria-label="Назначить монтаж">${inner}</div></div>`;
  const openRows = rows.filter(item => !item.done);
  const whole = w.key === installWholeProjectKey();
  const row = whole
    ? (openRows.length ? { index: -1, group: { id: installWholeProjectKey(), name: 'Весь проект', windows: [] }, meta: { color: '#0F2440', label: 'Все услуги' }, done: false, planned: false } : null)
    : rows.find(item => item.group.id === w.key);
  if (row && w.draft) {
    const d = w.draft;
    const users = usersByRole('installer').filter(user => user.active !== false);
    const prev = rows[row.index - 1];
    const chips = users.map(user => {
      const on = d.installerIds.includes(user.id);
      const busy = installBusyWith(user.id, d.installationAt, d.endsAt, o.id, row.group.id);
      return `<button type="button" class="install-chip ${on ? 'on' : ''}" aria-pressed="${on}" onclick="installDraftToggle('${user.id}')">${on ? '✓ ' : ''}${academyEsc(user.name)}${user.installerLevel === 'senior' ? ' ★' : ''}${busy.length ? `<small>занят: ${academyEsc(busy[0])}</small>` : ''}</button>`;
    }).join('') || '<div class="text-sm text-gray-500">В команде нет специалистов по установке — добавьте их в «Команде».</div>';
    const hiredChips = historyServiceProviders().map(person => {
      const on = (d.hiredNames || []).includes(person.name);
      return `<button type="button" class="install-chip ${on ? 'on' : ''}" data-install-hired="${academyEsc(person.name)}" aria-pressed="${on}" onclick="installDraftToggleHired('${jsQuote(person.name)}')">${on ? '✓ ' : ''}${academyEsc(person.name)}<small>наёмный</small></button>`;
    }).join('');
    const quick = [['4 часа', 4, 0], ['1 день', 0, 1], ['2 дня', 0, 2], ['3 дня', 0, 3]].map(([label, hours, days]) => `<button type="button" class="install-quick" onclick="installDraftDuration(${hours}, ${days})">${label}</button>`).join('')
      + (prev?.planned ? `<button type="button" class="install-quick" onclick="installDraftAfterPrevious()">После услуги ${prev.index + 1}</button>` : '');
    return shell(row.meta.color, `${head(whole ? `ВЕСЬ ПРОЕКТ · ${openRows.length} ${projectPlural(openRows.length, 'услуга', 'услуги', 'услуг')}` : `УСЛУГА ${row.index + 1} ИЗ ${rows.length} · ${academyEsc(row.meta.label)}`, academyEsc(row.group.name), `${academyEsc(o.number)} · ${academyEsc(getClient(o.clientId)?.name || '')}`, `openInstallWindow('${o.id}')`)}
      <div class="order-workspace-modal-body rp-dirwin-body">
        ${whole ? `<div class="install-hint">Одни исполнители и одна дата на все услуги проекта: ${openRows.map(item => academyEsc(item.group.name)).join(', ')}. Потом любую услугу можно поправить отдельно.</div>` : ''}
        ${row.done ? '<div class="rp-dirwin-warn">Услуга выполнена — её даты и исполнители остаются как история.</div>' : ''}
        ${readinessBox}
        ${typeof materialReadinessGuardHtml === 'function' ? materialReadinessGuardHtml(o) : ''}
        ${warningBox}
        <div class="rp-dirwin-sub">Исполнители</div>
        <div class="install-chips">${chips}${hiredChips}</div>
        <div class="text-xs text-gray-500">Штатные — из «Команды». Наёмные — из списка поставщиков услуг, оплата идёт в расходы проекта, не в зарплату.</div>
        ${installDateTimeHtml(d)}
        <div class="install-quicks">${quick}</div>
        ${d.installationAt ? `<div class="install-span" data-install-span>Монтажник увидит срок: <b>${academyEsc(installRangeText(d))}</b>${installSpanDays(d) > 1 ? ` · ${installSpanDays(d)} ${projectPlural(installSpanDays(d), 'день', 'дня', 'дней')}` : ''}</div>` : ''}
        <label class="install-note">Заметка бригаде<input value="${academyEsc(d.note || '')}" placeholder="доступ, парковка, что взять" onchange="installDraftSet('note', this.value)"></label>
      </div>
      <div class="rp-dirwin-foot install-foot">
        ${row.done ? '' : `<button type="button" class="btn-primary rp-dirwin-next" style="background:${row.meta.color} !important;border-color:${row.meta.color} !important;color:#fff !important" onclick="installSaveService('${o.id}','${jsQuote(row.group.id)}')">${whole ? 'Назначить на весь проект' : 'Назначить эту услугу'}</button>`}
        <button type="button" class="btn-ghost w-full" onclick="openInstallWindow('${o.id}')">Пока не назначать</button>
        ${row.planned && !row.done && !PROJECT_SCHEDULED_STATUSES.includes(o.status) ? `<button type="button" class="btn-ghost w-full text-red-600" onclick="installClearService('${o.id}','${jsQuote(row.group.id)}')">Снять назначение</button>` : ''}
      </div>`);
  }
  const list = rows.map(item => {
    const state_ = item.done ? ['ВЫПОЛНЕНО', '#15803D', '#DCFCE7'] : item.planned ? ['НАЗНАЧЕНО', '#15803D', '#DCFCE7'] : ['НЕ НАЗНАЧЕНО', '#92400E', '#FEF3C7'];
    return `<button type="button" class="install-row ${item.planned || item.done ? '' : 'open'}" style="--work-color:${item.meta.color}" onclick="openInstallWindow('${o.id}','${jsQuote(item.group.id)}')">
      <span class="install-row-top"><b>${item.index + 1} · ${academyEsc(item.group.name)}</b><span class="install-state" style="color:${state_[1]};background:${state_[2]}">${state_[0]}</span></span>
      <span class="install-row-meta">${academyEsc(item.meta.label)}${item.group.windows.length ? ` · ${item.group.windows.length} ${projectWindowsWord(item.group.windows.length)}` : ''}</span>
      ${item.planned ? `<span class="install-row-when">📅 ${academyEsc(installRangeText(item.plan))}</span><span class="install-row-who">👷 ${academyEsc(installCrewText(item.plan))}</span>` : '<span class="install-row-go">Назначить исполнителя и даты →</span>'}
    </button>`;
  }).join('');
  const draft = o.status === 'proposal_accepted';
  const footer = draft
    ? (plannedCount ? `<button type="button" class="btn-primary rp-dirwin-next" style="background:#0F2440 !important;border-color:#0F2440 !important;color:#fff !important" onclick="installConfirm('${o.id}')">${readinessIssues.length ? 'Проверить готовность и опубликовать' : 'Опубликовать монтаж'}: ${plannedCount} ${projectPlural(plannedCount, 'услуга', 'услуги', 'услуг')}</button>` : '<div class="text-sm text-gray-500 text-center">Назначьте хотя бы одну услугу — остальные можно позже.</div>')
    : `<button type="button" class="btn-primary rp-dirwin-next" style="background:#0F2440 !important;border-color:#0F2440 !important;color:#fff !important" onclick="closeInstallWindow()">Готово</button>`;
  return shell('#DC2626', `${head(`НАЗНАЧИТЬ МОНТАЖ · ${academyEsc(o.number)}`, academyEsc(getClient(o.clientId)?.name || 'Проект'), `Назначено ${plannedCount} из ${rows.length} · остальные можно назначить позже`, 'closeInstallWindow()')}
    <div class="install-progress"><span style="width:${rows.length ? Math.round(plannedCount / rows.length * 100) : 0}%"></span></div>
    <div class="order-workspace-modal-body rp-dirwin-body">
      ${readinessBox}
      ${typeof materialReadinessGuardHtml === 'function' ? materialReadinessGuardHtml(o) : ''}
      ${warningBox}
      ${openRows.length > 1 && projectCardCanPlan(o) ? `<button type="button" class="install-row open" data-install-whole style="--work-color:#0F2440" onclick="openInstallWindow('${o.id}','${installWholeProjectKey()}')"><span class="install-row-top"><b>👷 Исполнители на весь проект</b></span><span class="install-row-meta">Одна бригада и одна дата сразу на ${openRows.length} ${projectPlural(openRows.length, 'услугу', 'услуги', 'услуг')}</span><span class="install-row-go">Назначить всё сразу →</span></button>` : ''}
      <div class="rp-dirwin-sub">Услуги проекта по порядку</div>
      ${list || '<div class="rp-dirwin-empty">В проекте нет услуг.</div>'}
      ${installTravelHtml(o)}
      <div class="install-hint">Назначайте то, что известно сейчас. Остальные услуги останутся «не назначено» — назначите, когда подойдёт время. Клиент получит сообщение о датах.</div>
    </div>
    <div class="rp-dirwin-foot">${footer}</div>`);
}
function installRerender() {
  const o = getOrder(state._installWindow?.oid);
  if (!o) return;
  preservePositionForNextRender();
  state.modal = installWindowHtml(o);
  render();
}
function installDraftToggle(userId) {
  const d = state._installWindow?.draft;
  if (!d) return;
  d.installerIds = d.installerIds.includes(userId) ? d.installerIds.filter(id => id !== userId) : [...d.installerIds, userId];
  installRerender();
}
function installDraftToggleHired(name) {
  const d = state._installWindow?.draft;
  if (!d) return;
  const clean = String(name || '').trim();
  if (!clean) return;
  d.hiredNames = d.hiredNames || [];
  d.hiredNames = d.hiredNames.includes(clean) ? d.hiredNames.filter(item => item !== clean) : [...d.hiredNames, clean];
  installRerender();
}
function installDraftSet(field, value) {
  const d = state._installWindow?.draft;
  if (!d) return;
  if (field === 'note') { d.note = String(value || '').slice(0, 300); return; }
  if (d._parts) { delete d._parts[field === 'installationAt' ? 'start' : 'end']; if (field === 'installationAt') delete d._parts.end; }
  const wall = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(String(value || ''));
  const at = wall && typeof officeWallIso === 'function' ? officeWallIso(wall[1], wall[2]) : (value ? new Date(value).toISOString() : '');
  // Owner, 2026-12-17: moving the start keeps how long the work takes, so a 3-day job stays 3 days.
  const lasted = Date.parse(d.endsAt || '') - Date.parse(d.installationAt || '');
  d[field] = at && !Number.isNaN(Date.parse(at)) ? at : '';
  if (field === 'installationAt' && d.installationAt && lasted > 0) d.endsAt = new Date(Date.parse(d.installationAt) + lasted).toISOString();
  if (field === 'installationAt' && d.installationAt && (!d.endsAt || Date.parse(d.endsAt) <= Date.parse(d.installationAt))) d.endsAt = new Date(Date.parse(d.installationAt) + 8 * 3600 * 1000).toISOString();
  installRerender();
}
/** «4 часа» from the start; «2 дня» = the start day and the next one, 8 working hours each. */
function installDraftDuration(hours, days = 0) {
  const d = state._installWindow?.draft;
  if (!d) return;
  // Owner, 2026-10-25: the time is always chosen, never guessed.
  if (!d.installationAt) return alert('Сначала укажите дату и время начала.');
  const start = Date.parse(d.installationAt);
  const span = days > 0 ? (days - 1) * 24 * 3600 * 1000 + 8 * 3600 * 1000 : hours * 3600 * 1000;
  d.endsAt = new Date(start + span).toISOString();
  installRerender();
}
/** Calendar days the work spans, start day included. */
function installSpanDays(plan) {
  const start = Date.parse(plan?.installationAt || '');
  const end = installPlanEnd(plan);
  if (Number.isNaN(start) || !end) return 0;
  const day = value => { const date = new Date(value); return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()); };
  return Math.round((day(end) - day(start)) / 86400000) + 1;
}
function installDraftAfterPrevious() {
  const w = state._installWindow;
  const o = getOrder(w?.oid);
  const rows = o ? installWindowRows(o) : [];
  const index = rows.findIndex(item => item.group.id === w.key);
  const prev = rows[index - 1];
  const end = prev ? installPlanEnd(prev.plan) : null;
  if (!end || !w.draft) return;
  const next = new Date(end);
  next.setDate(next.getDate() + 1); next.setHours(9, 0, 0, 0);
  w.draft.installationAt = next.toISOString();
  w.draft.endsAt = new Date(next.getTime() + 8 * 3600 * 1000).toISOString();
  installRerender();
}
function installSaveService(oid, key) {
  const o = getOrder(oid);
  const d = state._installWindow?.draft;
  if (!o || !d) return;
  if (!projectCardCanPlan(o)) return alert('План монтажа можно сохранять после принятия КП. До этого завершите расчёт и согласование с клиентом.');
  if (typeof marginGuardBlocks === 'function' && marginGuardBlocks(o)) return alert('Чистая маржа ниже порога. Монтаж можно назначить после утверждения владельца.');
  if (!d.installerIds.length && !(d.hiredNames || []).length) return alert('Выберите хотя бы одного исполнителя.');
  if (!d.installationAt) return alert('Укажите дату и время начала — без времени монтаж не назначается.');
  // Owner, 2026-12-18: the film's delivery date plus a day is the earliest installation.
  if (typeof filmOrderInstallTooEarlyOk === 'function' && !filmOrderInstallTooEarlyOk(o, d.installationAt)) return;
  if (typeof materialReadinessInstallOk === 'function' && !materialReadinessInstallOk(o, d.installationAt)) return;
  const endsAt = d.endsAt && Date.parse(d.endsAt) > Date.parse(d.installationAt) ? d.endsAt : new Date(Date.parse(d.installationAt) + 8 * 3600 * 1000).toISOString();
  // «На весь проект» writes the same crew and dates to every service still to do; done ones keep their history.
  const whole = key === installWholeProjectKey();
  const keys = whole ? installWindowRows(o).filter(item => !item.done).map(item => item.group.id) : [key];
  if (!keys.length) return;
  const changes = keys.map(id => { const entry = projectCardSchedule(o, id); return { entry, next: { ...entry, installerIds: [...d.installerIds], hiredNames: [...(d.hiredNames || [])], installationAt: d.installationAt, endsAt, note: d.note || '' } }; });
  (d.hiredNames || []).forEach(name => historyEnsureHiredCost(o, name));
  if (!changes.every(({ entry, next }) => projectCardKeepsPlan(o, entry, next))) return;
  const newlyPlanned = changes.some(({ entry }) => !installPlanComplete(entry));
  changes.forEach(({ entry, next }) => Object.assign(entry, next));
  projectCardSyncCrew(o);
  // Owner, 2026-12-17: film the project lacks is ordered now, with a task due the day before the installation.
  if (typeof projectFilmOrderSync === 'function') projectFilmOrderSync(o, { createMissing: true });
  o.timeline = o.timeline || [];
  const first = changes[0].entry;
  o.timeline.push({ at: new Date().toISOString(), key: 'service_planned', by: state.currentUserId, note: `${whole ? `Весь проект (${keys.length})` : projectServiceGroups(o).find(group => group.id === key)?.name || 'Услуга'}: ${installRangeText(first)} · ${installCrewText(first)}` });
  save();
  // Once the project is scheduled, a newly planned service is the client's news too.
  if (PROJECT_SCHEDULED_STATUSES.includes(o.status) && newlyPlanned && typeof notifyClientEventScheduled === 'function') notifyClientEventScheduled(oid, 'install');
  openInstallWindow(oid);
}
function installClearService(oid, key) {
  const o = getOrder(oid);
  if (!o || !projectCardCanPlan(o) || PROJECT_SCHEDULED_STATUSES.includes(o.status)) return;
  const entry = projectCardSchedule(o, key);
  entry.installerIds = []; entry.installationAt = ''; delete entry.endsAt;
  projectCardSyncCrew(o);
  save();
  openInstallWindow(oid);
}
/** «Подтвердить монтаж» with what is planned; the rest stays to plan later. */
function installConfirm(oid) {
  const o = getOrder(oid);
  if (!o) return;
  state._installWindow = null;
  closeModal();
  projectCardConfirmInstallation(oid);
}
/** Coloured stripes of a project's services for the kanban card. */
function installStripesHtml(o) {
  const rows = installWindowRows(o);
  if (!rows.length || !['proposal_accepted', ...PROJECT_PLANNING_STATUSES, ...CLOSED_PROJECT_STATUSES].includes(o.status)) return '';
  // One labelled colour stripe per service: «Монтаж плёнки · Ceramic · пн, 2 нояб.» red, «Силикон — не назначено» grey dashed.
  const stripes = rows.map(row => {
    const when = row.done ? '✓ готово' : row.planned ? installRangeText(row.plan).split(' ').slice(0, 3).join(' ') : 'не назначено';
    const label = row.meta.label === row.group.name ? row.group.name : `${row.meta.label} · ${row.group.name}`;
    const style = row.planned || row.done ? `background:${row.meta.color};color:#fff` : `border:1.5px dashed ${row.meta.color};color:#475569;background:#fff`;
    return `<div class="install-stripe" style="${style}"><span>${academyEsc(label)}</span><b>${academyEsc(when)}</b></div>`;
  }).join('');
  return `<div class="install-stripes" data-install-stripes>${stripes}</div>`;
}

// ---------- СТАВКИ И РАСХОДЫ — ОДИН ИСТОЧНИК ПРАВДЫ (Owner, 2026-10-25) ----------
// «Один источник правды, где пишем ставки и зарплаты, постоянные и переменные
// расходы». Every number has one home and this section edits that home:
// people's pay lives in the employee (payConfig), the per-unit installer rate
// and material in the service, fixed and variable payments in db.opex, the
// percentages in pricingDefaults. Salaries are mirrored into fixed costs
// automatically (opx_salary_<userId>), so break-even always sees them.
function ratesMonthlySalary(user) {
  const pc = user?.payConfig || {};
  return Math.max(0, Number(pc.monthlySalary) || Math.round((Number(pc.weeklySalary) || 0) * 4.33) || 0);
}
/** Mirrors every salaried employee into the fixed costs; retires the old owner/measurer plans. */
function syncTeamSalaryPlans() {
  if (!db || !Array.isArray(db.users)) return false;
  try { if (currentUser()?.role !== 'owner') return false; } catch (_) { return false; }
  db.opex = Array.isArray(db.opex) ? db.opex : [];
  let changed = false;
  const set = (plan, values) => Object.entries(values).forEach(([key, value]) => { if (plan[key] !== value) { plan[key] = value; changed = true; } });
  [['opx_owner_salary', 'owner'], ['opx_measurer_salary', 'measurer']].forEach(([id, role]) => {
    const plan = db.opex.find(item => item.id === id);
    if (!plan || plan.retiredBy) return;
    const people = (db.users || []).filter(user => user && user.active !== false && user.role === role);
    if (people.length !== 1) return; // nobody or several people: it stays a manual plan
    const user = people[0];
    user.payConfig = user.payConfig || {};
    if ((user.payConfig.type !== 'salary' || !(ratesMonthlySalary(user) > 0)) && plan.active !== false && Number(plan.amount) > 0) {
      user.payConfig.type = 'salary';
      user.payConfig.monthlySalary = Number(plan.amount) || 0;
    }
    set(plan, { active: false, retiredBy: 'team', retiredAt: plan.retiredAt || new Date().toISOString(), userId: user.id });
  });
  db.users.forEach(user => {
    if (!user?.id) return;
    // A manager on a percent with a base salary: the base is a fixed cost of the month too.
    const amount = user.payConfig?.type === 'salary' ? ratesMonthlySalary(user) : user.payConfig?.type === 'commission' && typeof managerBaseSalary === 'function' ? managerBaseSalary(user) : 0;
    const id = 'opx_salary_' + user.id;
    let plan = db.opex.find(item => item.id === id);
    if (!plan && !(amount > 0 && user.active !== false)) return;
    if (!plan) { plan = { id, addedAt: new Date().toISOString() }; db.opex.push(plan); changed = true; }
    set(plan, { name: `Оклад — ${user.name || 'сотрудник'}`, amount, frequency: 'monthly', category: 'payroll', scope: 'business', costBehavior: 'fixed', active: amount > 0 && user.active !== false, autoFrom: 'team', userId: user.id });
  });
  return changed;
}
function ratesPayText(user) {
  const pc = user?.payConfig || {};
  if (pc.type === 'salary') return { text: `Оклад ${fmtMoney(ratesMonthlySalary(user))} / мес`, ok: ratesMonthlySalary(user) > 0 };
  if (pc.type === 'commission') return { text: managerPayTermsText(user), ok: Number(pc.commissionPct) > 0 };
  if (pc.type === 'per_sqft') return { text: 'Сдельно — ставка из услуги', ok: true };
  if (pc.type === 'fixed_per_job') return { text: `${fmtMoney(Number(pc.fixedPerJob) || 0)} за заказ`, ok: Number(pc.fixedPerJob) > 0 };
  if (pc.type === 'hourly') return { text: `${fmtMoney(Number(pc.hourlyRate) || 0)} / час`, ok: Number(pc.hourlyRate) > 0 };
  if (pc.type === 'none') return { text: 'Не оплачивается через CRM', ok: true };
  return { text: 'Оплата не настроена', ok: false };
}
/** Services with their own rate: active, filled in, edited in their home direction. */
function ratesWorkServices() {
  return serviceOfferingsAll().filter(item => item.active !== false && !serviceOfferingIsDraft(item));
}
function ratesBusinessPlans(behavior) {
  return (db.opex || []).map((plan, index) => ({ plan, index }))
    .filter(({ plan }) => !plan.retiredBy && !(plan.autoFrom === 'team' && plan.active === false) && plan.scope !== 'personal' && plan.category !== 'tax' && (behavior === 'variable' ? plan.costBehavior === 'variable' : plan.costBehavior !== 'variable'));
}
function ratesCostsSummary() {
  const people = activeUsers();
  const salaried = people.filter(user => user.payConfig?.type === 'salary');
  const services = ratesWorkServices();
  const pd = db.settings.pricingDefaults || {};
  return {
    people: people.length,
    unpaid: people.filter(user => !ratesPayText(user).ok).length,
    salaries: salaried.reduce((sum, user) => sum + ratesMonthlySalary(user), 0),
    services: services.length,
    noRate: services.filter(item => !(Number(item.installerRatePerSqft) > 0)).length,
    fixed: companyFixedMonthlyBurn(),
    fixedCount: ratesBusinessPlans('fixed').filter(({ plan }) => plan.active !== false).length,
    managerPct: Number(pd.managerPct) || 0,
    marketingPct: Number(pd.marketingPct) || 0,
  };
}
function openRatesTab(tab = '') {
  state.ratesTab = tab;
  if (state.view !== 'ratesCosts') state.view = 'ratesCosts';
  try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {}
  render();
}
function ratesSetDefault(field, value) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.pricingDefaults = db.settings.pricingDefaults || {};
  db.settings.pricingDefaults[field] = Math.max(0, Number(value) || 0);
  save();
}
function ratesSetCommission(userId, value) {
  const user = getUser(userId);
  if (!user || currentUser()?.role !== 'owner') return;
  user.payConfig = user.payConfig || {};
  user.payConfig.type = 'commission';
  user.payConfig.commissionPct = Math.max(0, Number(value) || 0);
  save();
}
function ratesUpdateOffering(id, field, value, control) {
  updateServiceOffering(id, field, value, control);
  if (field === 'installerRatePerSqft') control?.closest('.rates-row')?.classList.toggle('rates-row-missing', !(Number(serviceOffering(id)?.installerRatePerSqft) > 0));
}
function ratesHeadHtml(icon, title, sub) {
  return `<div class="rates-head"><button type="button" class="rates-back" onclick="openRatesTab('')">← Ставки и расходы</button><div class="rates-head-title"><span>${icon}</span><div><h2>${title}</h2><p>${sub}</p></div></div></div>`;
}
function ratesPlanRowHtml({ plan, index }) {
  const auto = plan.autoFrom === 'team';
  const open = auto ? `openUserPayConfig('${plan.userId}')` : `financeOpenPlanModal(${index},'${plan.costBehavior === 'variable' ? 'company-variable' : 'company-fixed'}')`;
  const freq = ({ daily: 'каждый день', weekly: 'каждую неделю', monthly: 'каждый месяц', quarterly: 'каждый квартал', yearly: 'каждый год' })[plan.frequency] || 'каждый месяц';
  return `<button type="button" class="rates-row ${plan.active === false ? 'rates-row-off' : ''}" onclick="${open}"><div class="rates-row-main"><b>${academyEsc(plan.name || 'Без названия')}</b><small>${auto ? '👷 из «Люди и оплата» — меняется у сотрудника' : `${academyEsc(financeCategoryLabel(plan.category))} · ${freq}${plan.active === false ? ' · выключен' : ''}`}</small></div><div class="rates-row-sum">${fmtMoney(opexMonthly({ ...plan, active: true }))}<small>в месяц</small></div></button>`;
}
function renderRatesCosts() {
  if (currentUser()?.role !== 'owner') return '<div class="card">Доступ только владельцу</div>';
  if (syncTeamSalaryPlans()) save();
  const sum = ratesCostsSummary();
  const tab = state.ratesTab || '';
  const pd = db.settings.pricingDefaults || {};
  if (tab === 'people') {
    const rows = activeUsers().map(user => {
      const pay = ratesPayText(user);
      return `<button type="button" class="rates-row ${pay.ok ? '' : 'rates-row-missing'}" onclick="openUserPayConfig('${user.id}')"><div class="rates-row-main"><b>${academyEsc(user.name || '—')}</b><small>${academyEsc(({ owner: 'Владелец', manager: 'Менеджер', installer: 'Монтажник', measurer: 'Замерщик' })[user.role] || T(user.role))}</small></div><div class="rates-row-sum">${academyEsc(pay.text)}<small>изменить →</small></div></button>`;
    }).join('') || '<div class="rates-empty">В команде пока никого — добавьте сотрудников в «Команде».</div>';
    return `<div class="rates-page">${ratesHeadHtml('👷', 'Люди и оплата', 'Оклад, процент, фикс за заказ или сдельно — у каждого сотрудника одна запись')}
      <div class="rates-list">${rows}</div>
      ${ratesPayRulesHtml()}
      <div class="rates-note">Оклады сами попадают в «Постоянные расходы»: сейчас <b>${fmtMoney(sum.salaries)}</b> в месяц. Сдельная оплата монтажника — ставка услуги во вкладке <button type="button" class="rates-link" onclick="openRatesTab('work')">«За единицу работы»</button>.</div></div>`;
  }
  if (tab === 'work') {
    const groups = SERVICE_OFFERING_DIRECTIONS.map(direction => {
      const items = ratesWorkServices().filter(item => item.direction === direction);
      if (!items.length) return '';
      const rows = items.map(item => {
        const per = serviceOfferingUnitShort(item);
        const sized = serviceOfferingNeedsSizes(item);
        const missing = !(Number(item.installerRatePerSqft) > 0);
        return `<div class="rates-row rates-row-edit ${missing ? 'rates-row-missing' : ''}"><div class="rates-row-main"><b>${academyEsc(item.name)}</b><small>клиенту ${fmtMoney(Number(item.pricePerSqft) || 0)} / ${academyEsc(per)}</small></div>
          <label>Монтажнику, $ / ${academyEsc(per)}<input type="number" min="0" step="0.25" inputmode="decimal" value="${Number(item.installerRatePerSqft) || ''}" placeholder="0" onchange="ratesUpdateOffering('${item.id}','installerRatePerSqft',this.value,this)"></label>
          ${sized ? '' : `<label>Минимум за день, $<input type="number" min="0" step="10" inputmode="decimal" value="${Number(item.installerDayMinimum) || ''}" placeholder="нет" onchange="ratesUpdateOffering('${item.id}','installerDayMinimum',this.value,this)"></label>`}
          ${sized ? '<label>Материал<span class="rates-muted">по плёнке со склада</span></label>' : `<label>Материал, $ / ${academyEsc(per)}<input type="number" min="0" step="0.5" inputmode="decimal" value="${Number(item.materialCostPerUnit) || ''}" placeholder="0" onchange="ratesUpdateOffering('${item.id}','materialCostPerUnit',this.value,this)"></label>`}</div>`;
      }).join('');
      return `<div class="rates-group"><div class="rates-group-title">${serviceOfferingDirectionTitle(direction)}</div>${rows}</div>`;
    }).join('') || '<div class="rates-empty">Услуг пока нет — добавьте их в «Услуги и цены».</div>';
    return `<div class="rates-page">${ratesHeadHtml('🔧', 'За единицу работы', 'Сколько платим монтажнику и сколько стоит материал за sq ft, штуку или зону')}
      ${sum.noRate ? `<div class="rates-warn">Без ставки монтажнику: ${sum.noRate} — по ним начислится $0.</div>` : ''}
      ${groups}
      <div class="rates-note">Это те же поля, что в «Услуги и цены» — меняете здесь или там, значение одно. Если на объекте несколько монтажников, сумма по услуге делится поровну. «Минимум за день» — для работ вроде силикона: ставка за единицу или минимум за каждый день работы, что больше.</div></div>`;
  }
  if (tab === 'fixed') {
    const analysis = breakEvenAnalysis();
    const plans = ratesBusinessPlans('fixed');
    return `<div class="rates-page">${ratesHeadHtml('🏠', 'Постоянные расходы', 'Платим каждый месяц, даже без заказов: аренда, страховка, сервисы, оклады')}
      <div class="rates-kpis"><div><small>В месяц</small><b>${fmtMoney(analysis.burn)}</b></div><div><small>В день</small><b>${fmtMoney(analysis.burn / 30)}</b></div><div><small>Заказов / мес. до нуля</small><b>${analysis.ordersToBreakEven > 0 ? analysis.ordersToBreakEven.toFixed(1) : '—'}</b></div><div><small>sq ft / мес. до нуля</small><b>${analysis.sqftToBreakEven > 0 ? Math.ceil(analysis.sqftToBreakEven).toLocaleString() : '—'}</b></div></div>
      <div class="rates-list">${plans.map(ratesPlanRowHtml).join('') || '<div class="rates-empty">Добавьте аренду, страховку, сервисы и другие обязательные платежи.</div>'}</div>
      <button type="button" class="btn-primary rates-add" onclick="financeOpenPlanModal(-1,'company-fixed')">+ Постоянный расход</button>
      <div class="rates-note">Это управленческий план, а не списание денег со счёта. Оклады меняются у сотрудника во вкладке <button type="button" class="rates-link" onclick="openRatesTab('people')">«Люди и оплата»</button>.</div></div>`;
  }
  if (tab === 'variable') {
    const managers = activeUsers(['manager']);
    const plans = ratesBusinessPlans('variable');
    const field = (label, key, step, hint = '') => `<label class="rates-field">${label}<input type="number" min="0" step="${step}" inputmode="decimal" value="${Number(pd[key]) || 0}" onchange="ratesSetDefault('${key}',this.value)">${hint ? `<small>${hint}</small>` : ''}</label>`;
    return `<div class="rates-page">${ratesHeadHtml('📦', 'Переменные расходы', 'Растут вместе с продажами: проценты, бензин, расходники, хелпер')}
      <div class="rates-group"><div class="rates-group-title">От выручки</div>
        ${managers.map(user => `<label class="rates-field">Комиссия — ${academyEsc(user.name)}, %<input type="number" min="0" step="0.5" inputmode="decimal" value="${user.payConfig?.type === 'commission' ? Number(user.payConfig.commissionPct) || 0 : ''}" placeholder="не на проценте" onchange="ratesSetCommission('${user.id}',this.value)"></label>`).join('')}
        ${field('Комиссия менеджера по умолчанию, %', 'managerPct', '0.5', 'Для проектов без назначенного менеджера.')}
        ${field('Реклама, % от выручки прошлого месяца', 'marketingPct', '0.5')}
        ${typeof companyAdBudgetHint === 'function' ? companyAdBudgetHint() : ''}
      </div>
      <div class="rates-group"><div class="rates-group-title">На каждый проект</div>
        ${field('Бензин, $ / км', 'gasPerKm', '0.05')}
        ${field('Расходники, $ / sq ft', 'consumablesPerSqft', '0.05')}
        ${kpCostAllocationOn() ? `<div class="rates-note" data-small-consumables>Мелкие расходники за 3 месяца: ${fmtMoney(smallConsumablePurchasesTotal())} · установлено ${smallConsumableInstalledSqft().toFixed(0)} sq ft · ставка ${smallConsumablesRateNow().source === 'rolling' ? 'по закупкам' : 'ручная'}.</div>${currentUser()?.role === 'owner' ? `<label class="rates-field">Закупка мелких расходников, $<input id="small-consumable-amount" type="number" min="0" step="1" inputmode="decimal"></label><button type="button" class="btn-ghost" onclick="saveSmallConsumablePurchase()">Записать «Мелкие расходники»</button>` : ''}` : ''}
        ${field('Хелпер, $ / заказ', 'helperPerJob', '5')}
        <div class="rates-note">Монтажник и материал — во вкладке <button type="button" class="rates-link" onclick="openRatesTab('work')">«За единицу работы»</button>.</div>
      </div>
      <div class="rates-group"><div class="rates-group-title">Регулярные переменные платежи</div>
        <div class="rates-list">${plans.map(ratesPlanRowHtml).join('') || '<div class="rates-empty">Нет — например, комиссия платёжной системы или подписка, которая растёт с заказами.</div>'}</div>
        <button type="button" class="btn-ghost rates-add" onclick="financeOpenPlanModal(-1,'company-variable')">+ Переменный платёж</button>
      </div></div>`;
  }
  const tile = (key, icon, title, value, sub, warn = '') => `<button type="button" class="rates-tile ${warn ? 'rates-tile-warn' : ''}" onclick="openRatesTab('${key}')"><span class="rates-tile-icon">${icon}</span><span class="rates-tile-title">${title}</span><b>${value}</b><small>${warn || sub}</small><span class="rates-tile-go">→</span></button>`;
  return `<div class="rates-page">
    <div class="rates-hero"><small>Нужно покрыть в месяц</small><b>${fmtMoney(sum.fixed)}</b><span>постоянные расходы вместе с окладами · переменные считаются в каждом проекте</span></div>
    <div class="rates-tiles">
      ${tile('people', '👷', 'Люди и оплата', `${sum.people} чел.`, `оклады ${fmtMoney(sum.salaries)} / мес`, sum.unpaid ? `не настроено: ${sum.unpaid}` : '')}
      ${tile('work', '🔧', 'За единицу работы', `${sum.services} услуг`, 'ставка монтажнику и материал', sum.noRate ? `без ставки: ${sum.noRate}` : '')}
      ${tile('fixed', '🏠', 'Постоянные расходы', fmtMoney(sum.fixed), `${sum.fixedCount} платежей в месяц`)}
      ${tile('variable', '📦', 'Переменные расходы', `${sum.managerPct}% · ${sum.marketingPct}%`, 'менеджер · реклама · бензин · расходники')}
    </div>
    <div class="rates-note">Одно место для всех ставок и расходов. Здесь и в «Команде», «Услугах и ценах», «Деньгах» — одни и те же цифры: меняете в одном месте — меняются везде.</div>
  </div>`;
}

// ---------- ДАТА И ВРЕМЯ ОБЯЗАТЕЛЬНЫ (Owner, 2026-10-25) ----------
// «Когда назначается монтаж или консультация, обязательно нужно указать время.»
// Date and time are two separate fields plus quick time chips; nothing is
// saved, and no time is guessed, until both are chosen.
/** Office clock. A typed 11:00 is 11:00 in Los Angeles, even when the device itself is on UTC. */
function officeWallParts(iso) {
  const at = iso ? new Date(iso) : null;
  if (!at || Number.isNaN(at.getTime())) return { date: '', time: '' };
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
  const get = type => parts.find(part => part.type === type)?.value || '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, time: `${get('hour')}:${get('minute')}` };
}
function officeWallIso(date, time) {
  const clock = `${date}T${time}`;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(clock)) return '';
  const asUtc = Date.parse(`${clock}:00Z`);
  if (Number.isNaN(asUtc)) return '';
  let guess = asUtc;
  for (let pass = 0; pass < 2; pass++) {
    const shown = officeWallParts(new Date(guess).toISOString());
    guess += asUtc - Date.parse(`${shown.date}T${shown.time}:00Z`);
  }
  return new Date(guess).toISOString();
}
function scheduleLocalParts(iso) {
  return officeWallParts(iso);
}
function scheduleTimeChips() { return ['08:00', '09:00', '10:00', '12:00', '14:00', '16:00']; }
/** Date + time fields for a schedule modal; read them back with scheduleReadDateTime(id, what). */
function scheduleDateTimeHtml(id, iso, label = 'Когда') {
  const p = scheduleLocalParts(iso);
  const chips = scheduleTimeChips().map(t => `<button type="button" class="sched-chip ${p.time === t ? 'on' : ''}" onclick="scheduleSetTimeChip('${id}','${t}')">${t}</button>`).join('');
  return `<div class="sched-dt" data-sched-dt="${id}">
    <div class="sched-dt-label">${label} <span class="sched-req">дата и время обязательны</span></div>
    <div class="sched-dt-row"><label>Дата<input type="date" id="${id}-date" value="${p.date}" oninput="scheduleClearError('${id}')"></label><label>Время<input type="time" id="${id}-time" step="900" value="${p.time}" oninput="scheduleClearError('${id}')"></label></div>
    <div class="sched-dt-chips">${chips}</div>
    <div class="sched-error" id="${id}-error" hidden></div>
  </div>`;
}
function scheduleSetTimeChip(id, time) {
  const input = document.getElementById(id + '-time');
  if (input) input.value = time;
  document.querySelectorAll(`[data-sched-dt="${id}"] .sched-chip`).forEach(chip => chip.classList.toggle('on', chip.textContent === time));
  scheduleClearError(id);
}
function scheduleClearError(id) {
  const box = document.getElementById(id + '-error');
  if (box) box.hidden = true;
  ['date', 'time'].forEach(part => document.getElementById(`${id}-${part}`)?.classList.remove('sched-missing'));
}
/** The chosen moment as ISO, or null with the missing field marked red. */
function scheduleReadDateTime(id, what = '') {
  const date = document.getElementById(id + '-date')?.value || '';
  const time = document.getElementById(id + '-time')?.value || '';
  const iso = date && time ? officeWallIso(date, time) : '';
  if (iso) return iso;
  const missing = !date && !time ? 'дату и время' : !date ? 'дату' : 'время';
  const box = document.getElementById(id + '-error');
  if (box) { box.textContent = `Укажите ${missing}${what ? ' ' + what : ''}.`; box.hidden = false; }
  if (!date) document.getElementById(id + '-date')?.classList.add('sched-missing');
  if (!time) document.getElementById(id + '-time')?.classList.add('sched-missing');
  (document.getElementById(`${id}-${!date ? 'date' : 'time'}`))?.focus?.();
  if (!box) alert(`Укажите ${missing}${what ? ' ' + what : ''}.`);
  return null;
}
/** Start and end of a service in the install window: date + time each, chips for the start time. */
function installDateTimeHtml(d) {
  const part = (which, iso) => ({ ...scheduleLocalParts(iso), ...((d._parts || {})[which] || {}) });
  const sp = part('start', d.installationAt);
  const ep = part('end', d.endsAt);
  const chips = scheduleTimeChips().map(t => `<button type="button" class="sched-chip ${sp.time === t ? 'on' : ''}" onclick="installDraftPart('start','time','${t}')">${t}</button>`).join('');
  const hint = sp.date && !sp.time ? 'Выберите время начала' : !sp.date && sp.time ? 'Выберите дату начала' : '';
  return `<div class="rp-dirwin-sub">Начало <span class="sched-req">дата и время обязательны</span></div>
    <div class="sched-dt-row"><label>Дата<input type="date" class="${!sp.date && sp.time ? 'sched-missing' : ''}" value="${sp.date}" onchange="installDraftPart('start','date',this.value)"></label><label>Время<input type="time" step="900" class="${sp.date && !sp.time ? 'sched-missing' : ''}" value="${sp.time}" onchange="installDraftPart('start','time',this.value)"></label></div>
    <div class="sched-dt-chips">${chips}</div>
    ${hint ? `<div class="sched-error">${hint}</div>` : ''}
    <div class="rp-dirwin-sub">Окончание</div>
    <div class="sched-dt-row"><label>Дата<input type="date" value="${ep.date}" onchange="installDraftPart('end','date',this.value)"></label><label>Время<input type="time" step="900" value="${ep.time}" onchange="installDraftPart('end','time',this.value)"></label></div>`;
}
function installDraftPart(which, part, value) {
  const d = state._installWindow?.draft;
  if (!d) return;
  const field = which === 'start' ? 'installationAt' : 'endsAt';
  d._parts = d._parts || {};
  const parts = { ...scheduleLocalParts(d[field]), ...(d._parts[which] || {}), [part]: String(value || '') };
  if (parts.date && parts.time) {
    delete d._parts[which];
    return installDraftSet(field, `${parts.date}T${parts.time}`);
  }
  d._parts[which] = parts;
  d[field] = '';
  installRerender();
}

// ---------- ЦЕНА ВРУЧНУЮ (Owner, 2026-10-26) ----------
// «Менеджер видит лист расчёта, и у него должна быть возможность писать цену
// вручную.» Every line of the «Цена» step has its unit price: per sq ft for
// windows, per unit for a quantity service, the sum for other work. The list
// price stays visible; a changed price is marked «вручную» and can be reset.
// The owner's «минимум / максимум» in the directory still bounds the price.
/**
 * UI stage 1, review r1 (b1): how a line's price is typed — the one rule of the card, the KP
 * wizard, the direction window and the KP summary. A quick row and a fixed work take their sum
 * («Сумма, $»); a window line, a counted service and a work priced by volume take the rate.
 * projectLineUnitPrice shows the same value and projectApplyLineUnitPrice writes it back.
 */
function projectLinePriceInputMode(line) {
  const sum = line?.kind === 'quick' || (line?.kind === 'work' && !line.unitPriced);
  const unit = sum ? '' : line?.kind === 'windows' ? 'sq ft' : (line?.unitShort || 'ед.');
  return { sum, unit, label: sum ? 'Сумма, $' : `$ / ${unit}` };
}
function projectLineUnitPrice(o, line) {
  const coefficient = Number(db.settings.complexityCoefs?.[o.complexity || 'standard'] ?? 1) || 1;
  if (line.kind === 'windows') return line.qty > 0 ? line.price / line.qty / coefficient : Number(line.windows?.[0]?.pricePerSqft) || 0;
  if (line.kind === 'quantity' || line.unitPriced) return Number(line.sources?.[0]?.unitPrice) || 0;
  return Number(line.price) || 0;
}
/** The directory price of a line, or null when it has none (custom work). */
function projectLineListPrice(line) {
  const offering = serviceOffering(line.offeringId);
  // Old film removal has its list rate in «Услуги и цены», not a directory service.
  if (line.unitPriced && line.sources?.[0]?.autoWindowRemoval && typeof removalPricePerSqft === 'function') return removalPricePerSqft();
  if (!offering || !['windows', 'quantity'].includes(line.kind)) return null;
  return Number(offering.pricePerSqft) || 0;
}
function projectLinePriceIsManual(o, line) {
  const list = projectLineListPrice(line);
  return list != null && Math.abs(projectLineUnitPrice(o, line) - list) > 0.004;
}
function projectPriceRowHtml(o, directionKey, line) {
  if (line.kind === 'included') return `<div class="rp-dirwin-row"><div><b>↳ ${academyEsc(line.name)}</b><span>${academyEsc(projectLineNote(line))}</span></div><div class="rp-dirwin-num">${academyEsc(projectLineQtyText(line))}<b>в пакете</b></div></div>`;
  // Review r1 (b1): a quick row is typed as its sum here too — never under a «$ / sq ft» label.
  const { unit, label: inputLabel, sum: sumInput } = projectLinePriceInputMode(line);
  const list = projectLineListPrice(line);
  const manual = projectLinePriceIsManual(o, line);
  const range = projectServicePriceRange(serviceOffering(line.offeringId));
  const bound = range && range.min > 0 ? `ориентир: минимум ${fmtMoney(range.min)}` : '';
  const value = Math.round(projectLineUnitPrice(o, line) * 100) / 100;
  return `<div class="rp-dirwin-row rp-price-row ${manual ? 'manual' : ''}" data-price-line="${academyEsc(line.key)}">
    <div class="rp-price-main"><b>${academyEsc(line.name)}</b><span>${academyEsc(projectLineQtyText(line))}${list != null ? ` · прайс ${unit ? fmtSqftPrice(list) : fmtMoney(list)}${unit ? ' / ' + academyEsc(unit) : ''}` : ''}${bound ? ` · ${bound}` : ''}</span></div>
    <label class="rp-price-input"><span>${sumInput ? inputLabel : `Цена, ${academyEsc(inputLabel)}`}</span><input type="number" min="0" step="0.25" inputmode="decimal" value="${value}" aria-label="${sumInput ? 'Сумма' : 'Цена'}: ${academyEsc(line.name)}" onchange="projectDirectionSetPrice('${o.id}','${jsQuote(directionKey)}','${jsQuote(line.key)}',this.value)"></label>
    <div class="rp-price-total"><b>${fmtMoney(line.price)}</b>${manual ? `<span class="rp-price-manual">вручную</span><button type="button" class="rp-price-reset" onclick="projectDirectionSetPrice('${o.id}','${jsQuote(directionKey)}','${jsQuote(line.key)}','${list}')">↺ прайс</button>` : ''}</div>
  </div>`;
}
/** Writes a line's unit price to its windows or its row; the sum of a counted row follows its quantity. */
function projectApplyLineUnitPrice(line, price) {
  const source = line.sources?.[0];
  if (line.kind === 'windows') line.windows.forEach(win => { win.pricePerSqft = price; });
  else if ((line.kind === 'quantity' || line.unitPriced) && source) {
    source.unitPrice = price;
    source.price = Math.round(price * (Number(source.qty) || 0) * 100) / 100;
  } else if (line.kind === 'quick' && source) {
    // A quick-entry row keeps its total; its unit price is derived from it.
    source.price = Math.round(price * 100) / 100;
    if (Number(source.qty) > 0) source.unitPrice = source.price / Number(source.qty);
  } else if (source) source.price = price;
  else return false;
  return true;
}
/**
 * One price setter for the card, the KP wizard and the direction window. Returns true when saved.
 * UI stage 1 (a4/b1, 2026-12-06): every refusal says why (alert + a note at the row); a quick
 * row takes its sum («Сумма, $») and keeps the derived rate; the price corridor is checked per
 * unit — a quick row's sum is divided by its quantity first.
 */
function projectSetLinePrice(oid, key, value, opts = {}) {
  const o = getOrder(oid);
  const refuse = message => {
    if (typeof projectLinePriceResult === 'function') projectLinePriceResult(oid, key, 'error', message);
    alert(message);
    return false;
  };
  if (!o) return refuse('Проект не найден. Обновите страницу CRM.');
  if (!orderUserCanSeeMoney(o, currentUser())) return refuse('Цена не сохранена: цены этого проекта видят и меняют владелец и ответственный менеджер.');
  // opts.history: the entry card of a finished project edits its facts (Owner, 2026-11-30).
  if (CLOSED_PROJECT_STATUSES.includes(o.status) && !(opts.history && historyCardEditable(o))) return refuse('Цена не сохранена: проект закрыт, цены закрытого проекта из карточки не меняются.');
  const line = projectLines(o).find(item => item.key === key);
  if (!line) return refuse('Цена не сохранена: услуга уже изменилась или удалена. Обновите карточку проекта.');
  if (!['windows', 'quantity', 'work', 'quick'].includes(line.kind)) return refuse(line.kind === 'included' ? `«${line.name}» входит в пакет: отдельной цены у неё нет.` : `Цена «${line.name}» здесь не меняется.`);
  // Review r1 (b1): an excluded direction is out of the estimate and the KP — its price is not edited.
  if (line.excluded) return refuse(`Цена «${line.name}» не сохранена: направление исключено из расчёта и КП. Сначала верните его в расчёт.`);
  const text = String(value ?? '').trim().replace(',', '.');
  const price = text === '' ? NaN : Number(text);
  if (!Number.isFinite(price) || price < 0) return refuse(`Цена «${line.name}» не сохранена: введите число от 0${line.kind === 'quick' ? ' — сумму в долларах' : ''}.`);
  const offering = serviceOffering(line.offeringId);
  const range = projectServicePriceRange(offering);
  // Owner, 2026-12-17: the minimum is a marker for his statistics, not a block. A quick row is
  // typed as its sum; the rate is per unit. A price under the minimum is saved and noted.
  const rate = line.kind === 'quick' ? (Number(line.qty) > 0 ? price / Number(line.qty) : null) : price;
  const belowMin = range && rate != null && range.min > 0 && rate < range.min - 0.005;
  if (!projectApplyLineUnitPrice(line, price)) return refuse(`Цена «${line.name}» не сохранена: у услуги нет строки для цены. Откройте услугу и проверьте её.`);
  // Review r1 (b1): no amount in the history line — field roles read the project's history.
  projectEstimateMarkChanged(o, `Изменена цена «${line.name}»`);
  save();
  // save() puts the change in the queue; the cloud indicator shows when the server has it.
  if (typeof projectLinePriceResult === 'function') projectLinePriceResult(oid, key, 'ok', `Цена принята в CRM: ${fmtMoney(price)}${line.kind === 'quick' ? ' за услугу' : ''}.${belowMin ? ` Это ниже минимума ${fmtMoney(range.min)}${line.unitShort ? ` за ${line.unitShort}` : ''}, владелец увидит это в статистике.` : ''} Перед отправкой КП подтвердите расчёт заново. Запись на сервере показывает индикатор синхронизации.`);
  if (typeof cloudStatus === 'function') cloudStatus('Цена принята в CRM', 'green');
  return true;
}
/** The last price answer for one line, shown right under that line's price. */
function projectLinePriceResult(oid, key, status, message) {
  if (typeof state === 'undefined') return null;
  state._linePriceResults ||= {};
  if (status) state._linePriceResults[`${oid}|${key}`] = { status, message, at: Date.now() };
  return state._linePriceResults[`${oid}|${key}`] || null;
}
function projectLinePriceResultHtml(oid, key) {
  const result = projectLinePriceResult(oid, key);
  if (!result?.message || Date.now() - result.at > 120000) return '';
  return `<span class="block text-xs mt-1" data-line-price-result="${academyEsc(result.status)}" style="grid-column:1/-1;color:${result.status === 'error' ? '#991b1b' : '#166534'}">${academyEsc(result.message)}</span>`;
}
/** « × $2.50 / sq ft» after a line's volume — the rate the sum is made of (Owner, 2026-11-13: «цена за sq ft и общая»). */
function projectLineRateText(o, line) {
  if (line.kind === 'included' || !(Number(line.qty) > 0)) return '';
  const unit = line.kind === 'windows' ? 'sq ft' : line.kind === 'quantity' || line.unitPriced ? line.unitShort : '';
  return unit ? ` × ${fmtSqftPrice(projectLineUnitPrice(o, line))} / ${academyEsc(unit)}` : '';
}
// ---------- ИТОГ ПРОЕКТА ВРУЧНУЮ (Owner, 2026-11-13) ----------
// «Внизу общее поле — сумма, и её можно поменять.» The total is never a second
// number beside the lines: a typed total moves every priced line by the same
// share, so the card, the proposal, the invoice and the payroll keep reading one
// set of prices. «↺ по прайсу» puts the directory prices back.
function projectTotalAdjustableLines(o) {
  // The same set orderRevenue() counts: quick-entry rows only while the project has no measured
  // windows, and — once scope approvals exist — only the approved services.
  const quickCounts = !measureAllWindows(o).length;
  const approved = line => !projectScopeApprovalsGateMoney(o) || projectScopeApproved(o, line.key);
  return projectLines(o).filter(line => !line.excluded && approved(line) && (['windows', 'quantity', 'work'].includes(line.kind) || (line.kind === 'quick' && quickCounts)) && Number(line.price) > 0);
}
function projectTotalIsManual(o) {
  return Number(o?.manualProjectTotal) > 0 && Math.abs(orderRevenue(o) - Number(o.manualProjectTotal)) < 0.01;
}
function projectTotalEditHtml(o) {
  const total = Math.round(orderRevenue(o) * 100) / 100;
  // P0, 2026-12-06 (#3d): the line total and the part waiting for the client are shown too.
  const pendingNote = typeof projectPendingTotalNoteHtml === 'function' ? projectPendingTotalNoteHtml(o) : '';
  // Codex merge review (MINOR 3): to the cent, like the header and the client KP ($749.67, not $750).
  if (currentUser()?.role !== 'owner') return `<strong>Клиенту ${fmtMoneyCents(total)}</strong>${pendingNote}`;
  const manual = projectTotalIsManual(o);
  return `<span class="project-total-edit" data-project-total style="display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;justify-content:flex-end">
    ${pendingNote}
    ${manual ? `<span class="rp-price-manual">итог вручную</span><button type="button" class="rp-price-reset" onclick="projectCardResetTotal('${o.id}')">↺ вернуть цены</button>` : ''}
    <label style="display:flex;align-items:center;gap:.4rem;font-weight:800;font-size:.85rem;color:#0f172a">Итог проекта, $<input type="number" min="0" step="1" inputmode="decimal" value="${total}" aria-label="Итог проекта" title="Поменяйте сумму — цены услуг подстроятся пропорционально" style="width:7.5rem;min-height:40px;font-weight:900;text-align:right" onchange="projectCardSetTotal('${o.id}',this.value)"></label>
  </span>`;
}
/** The rate a window is sold at now: its own, else what the order or the catalog gives it. */
function projectWindowRate(o, win) {
  if (win.pricePerSqft != null && win.pricePerSqft !== '') return parseFloat(win.pricePerSqft) || 0;
  const coefficient = Number(db.settings.complexityCoefs?.[o.complexity || 'standard'] ?? 1) || 1;
  const area = windowActualAreaSqft(win) || 0;
  return area > 0 ? windowRetailPrice(win, o.complexity || 'standard', o.priceOverridePerSqft) / area / coefficient : 0;
}
/** Moves one line by a share. Every window keeps its own rate relative to the others. */
function projectScaleLinePrice(o, line, factor) {
  if (line.kind === 'windows') line.windows.forEach(win => { win.pricePerSqft = projectWindowRate(o, win) * factor; });
  else projectApplyLineUnitPrice(line, projectLineUnitPrice(o, line) * factor);
}
/** Sets the project total by moving every priced line proportionally. Returns true when saved. */
function projectSetTotal(oid, value, opts = {}) {
  const o = getOrder(oid);
  // opts.force: the CRM itself keeps an imported project's price (wizImportCleanup), whatever its stage.
  if (!o || (!opts.force && (currentUser()?.role !== 'owner' || !orderUserCanSeeMoney(o, currentUser()) || CLOSED_PROJECT_STATUSES.includes(o.status)))) return false;
  const target = Math.round(Math.max(0, parseFloat(value) || 0) * 100) / 100;
  const current = orderRevenue(o);
  if (Math.abs(target - current) < 0.005) return false;
  const adjustable = projectTotalAdjustableLines(o);
  const movable = adjustable.reduce((sum, line) => sum + Number(line.price), 0);
  const fixed = current - movable;
  if (!(target > 0) || !(movable > 0) || target <= fixed) {
    if (opts.force) return false;
    alert(movable > 0 ? `Итог не может быть меньше ${fmtMoney(Math.max(fixed, 0))}.` : 'Сначала добавьте услуги с ценой — менять пока нечего.');
    return false;
  }
  const factor = (target - fixed) / movable;
  // Owner, 2026-12-17: the min/max of «Услуги и цены» is a marker for statistics, not a block.
  // The prices before the first manual total are kept, so «↺ вернуть цены» restores exactly them:
  // each window's own value (also «no own rate») and each row's price, custom work included.
  // A total that is no longer the manual one (a line was repriced or added since) starts a fresh snapshot.
  if (!o.manualProjectTotalBase || !projectTotalIsManual(o)) {
    const base = { windows: {}, lines: {} };
    adjustable.forEach(line => {
      if (line.kind === 'windows') line.windows.forEach(win => { base.windows[win.id] = win.pricePerSqft != null && win.pricePerSqft !== '' ? parseFloat(win.pricePerSqft) || 0 : null; });
      else base.lines[line.key] = projectLineUnitPrice(o, line);
    });
    o.manualProjectTotalBase = base;
  }
  adjustable.forEach(line => projectScaleLinePrice(o, line, factor));
  // Counted rows round to cents; the remainder goes to one line so the saved total is the typed one.
  const rest = target - orderRevenue(o);
  if (Math.abs(rest) >= 0.005) {
    const coefficient = Number(db.settings.complexityCoefs?.[o.complexity || 'standard'] ?? 1) || 1;
    const lines = projectTotalAdjustableLines(o).sort((a, b) => b.price - a.price);
    const anchor = lines.find(line => line.kind === 'windows' && line.qty > 0);
    const row = lines.find(line => line.kind !== 'windows' && line.sources?.[0]);
    const area = anchor ? anchor.windows.reduce((part, win) => part + (windowActualAreaSqft(win) || 0), 0) : 0;
    if (area > 0) anchor.windows.forEach(win => { win.pricePerSqft = projectWindowRate(o, win) + rest / area / coefficient; });
    else if (row) {
      // A counted row takes the cents on its sum, and its rate follows, so a later
      // «rate × quantity» sync (Smart services, old film removal) rebuilds the same sum.
      const source = row.sources[0];
      source.price = Math.round((Number(source.price) + rest) * 100) / 100;
      if ((row.kind !== 'work' || row.unitPriced) && Number(source.qty) > 0) source.unitPrice = source.price / Number(source.qty);
    }
  }
  o.manualProjectTotal = Math.round(orderRevenue(o) * 100) / 100;
  projectEstimateMarkChanged(o, `Итог проекта задан вручную: ${fmtMoney(current)} → ${fmtMoney(o.manualProjectTotal)}`);
  save();
  return true;
}
/** Back to the prices the lines had before the manual total (the directory price for a line added later). */
function projectResetTotal(oid) {
  const o = getOrder(oid);
  if (!o || currentUser()?.role !== 'owner' || !orderUserCanSeeMoney(o, currentUser()) || CLOSED_PROJECT_STATUSES.includes(o.status)) return false;
  const base = o.manualProjectTotalBase || {};
  projectTotalAdjustableLines(o).forEach(line => {
    const list = projectLineListPrice(line);
    if (line.kind === 'windows') {
      line.windows.forEach(win => {
        if (base.windows && win.id in base.windows) win.pricePerSqft = base.windows[win.id];
        else if (list != null && list > 0) win.pricePerSqft = list;
      });
      return;
    }
    const before = Number(base.lines?.[line.key]);
    if (before > 0) projectApplyLineUnitPrice(line, before);
    else if (list != null && list > 0) projectApplyLineUnitPrice(line, list);
  });
  delete o.manualProjectTotal;
  delete o.manualProjectTotalBase;
  projectEstimateMarkChanged(o, `Ручной итог снят, цены возвращены: ${fmtMoney(orderRevenue(o))}`);
  save();
  return true;
}
function projectEstimateSetTotal(oid, value) {
  projectSetTotal(oid, value);
  refreshProjectEstimateWorkspace(oid);
}
function projectEstimateResetTotal(oid) {
  projectResetTotal(oid);
  refreshProjectEstimateWorkspace(oid);
}
function projectCardSetTotal(oid, value) {
  projectSetTotal(oid, value);
  preservePositionForNextRender(); render();
}
function projectCardResetTotal(oid) {
  projectResetTotal(oid);
  preservePositionForNextRender(); render();
}
function projectCardSetPrice(oid, key, value) {
  projectSetLinePrice(oid, key, value);
  preservePositionForNextRender(); render();
}
function projectDirectionSetPrice(oid, directionKey, key, value) {
  projectSetLinePrice(oid, key, value);
  openProjectDirectionWindow(oid, directionKey, 'price');
}
/** UI stage 1 (b1): a price typed in the KP wizard's «Состав» redraws that same step with the new total. */
function proposalWizardSetPrice(oid, key, value) {
  const o = getOrder(oid);
  // Review r1 (b1): the right is checked before anything — a refused user never gets the
  // wizard (prices, totals) drawn again.
  if (!o || !orderUserCanSeeMoney(o, currentUser())) {
    alert(o ? 'Цена не сохранена: цены этого проекта видят и меняют владелец и ответственный менеджер.' : 'Проект не найден. Обновите страницу CRM.');
    if (state._proposalWizard?.oid === oid) closeProposalWizard();
    return false;
  }
  const saved = projectSetLinePrice(oid, key, value);
  state._proposalWizard = { oid, step: 'compose', pending: false };
  state.modal = proposalWizardHtml(o, 'compose');
  render();
  return saved;
}

// Owner, 2026-12-18: «при создании КП у менеджера … галочка … какой депозит заложить» — 10% or 50%,
// by the agreement with the client. The pick lives on the order until the КП exists, then on the КП.
// The server recounts the amount from the selected scope; a house keeps the 10% / $1 000 legal ceiling.
function proposalWizardDepositPercent(o, prop) {
  const fromProp = typeof premiumPickedDepositPercent === 'function' ? premiumPickedDepositPercent(prop?.selections?.paymentMode) : null;
  if (fromProp !== null) return fromProp;
  const fromOrder = Number(o?.depositPercent);
  if ([10, 50].includes(fromOrder)) return fromOrder;
  return typeof proposalDefaultDepositPercent === 'function' ? proposalDefaultDepositPercent() : 50;
}

function proposalWizardDepositPercentEditable(o, prop) {
  if (!o || o.paymentTerms === 'after_completion' || !orderUserCanSeeMoney(o, currentUser()) || CLOSED_PROJECT_STATUSES.includes(o.status)) return false;
  if (prop && premiumProposalLocked(prop)) return false;
  const mode = prop?.selections?.paymentMode;
  return !mode || mode === 'deposit50' || /^pct\d+$/.test(mode);
}

// ---------- РАСХОДЫ КП (Owner, 2026-12-18; 2026-12-20) ----------
// «Чтобы проект посчитать рентабельность, он должен посчитать себестоимость.» The КП window keeps
// the project's internal cost lines next to the composition. They are ordinary project expenses
// (o.extraExpenses with kpCostLine), so the cost price and the profitability count them; they never
// reach the client: the КП snapshot carries no expenses. No KPI is built on them.
// Owner, 2026-12-20: «убавь расходы как обязательные поля… парковка редкость, доставка тоже… он должен
// добавлять доп расходы, а зарплата и плёнка считаются автоматически… делаем мягко». No line is
// required and nothing in the КП waits on them. «Расходники» and «Выезд» are always shown (with the
// calculation's figure when there is one); anything else is added with «+ Расход»: электрик,
// подъёмник / допуск, аренда, доставка, парковка or a line with its own name.
function proposalCostLineDefs() {
  return [
    { key: 'consumables', type: 'consumables', label: 'Расходники', always: true },
    { key: 'trip', type: 'gas', label: 'Выезд', always: true },
    { key: 'delivery', type: 'delivery', label: 'Доставка' },
    { key: 'parking', type: 'parking', label: 'Парковка' },
    { key: 'other', type: 'other', label: 'Прочее' },
  ];
}
// What «+ Расход» offers. Доставка and Парковка open their own line; the rest add a free line the
// manager can rename. «Аренда» is a plain project expense here (type other), so the cost price counts
// it once and the rent formula of the settings is not doubled.
function proposalCostExtraPresets() {
  return [
    { label: 'Электрик', type: 'other' },
    { label: 'Подъёмник / допуск', type: 'other' },
    { label: 'Аренда', type: 'other' },
    { label: 'Доставка', key: 'delivery' },
    { label: 'Парковка', key: 'parking' },
    { label: 'Другой расход', type: 'other' },
  ];
}
function proposalCostLine(o, key) {
  return (o?.extraExpenses || []).find(expense => expense && expense.kpCostLine === key) || null;
}
function proposalCostExtraLines(o) {
  return (o?.extraExpenses || []).filter(expense => expense && expense.kpCostLine === 'extra');
}
// Owner's full test run, 2026-12-18: the calculation already counts «Расходники $3» from the area, and
// the КП asked for «Расходники» again. When the calculation has that figure, it is the answer; the КП
// box shows it and the manager types a number only to change it.
function proposalCostLineAuto(o, def) {
  if (def?.key !== 'consumables' || !o) return null;
  const perSqft = Number(db.settings?.pricingDefaults?.consumablesPerSqft) || 0;
  const area = typeof orderActualAreaSqft === 'function' ? Number(orderActualAreaSqft(o)) || 0 : 0;
  const auto = Math.round(area * perSqft * 100) / 100;
  return auto > 0 ? auto : null;
}
function proposalCostLinesTotal(o) {
  if (typeof kpCostAllocationOn === 'function' && kpCostAllocationOn()) {
    const extras = proposalKpExtraRows(o).reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0);
    return Math.round((proposalKpConsumablesAmount(o) + extras) * 100) / 100;
  }
  const fixed = proposalCostLineDefs().reduce((sum, def) => sum + (Number(proposalCostLine(o, def.key)?.amount ?? proposalCostLineAuto(o, def)) || 0), 0);
  return fixed + proposalCostExtraLines(o).reduce((sum, row) => sum + (Number(row.amount) || 0), 0);
}
function kpCostAllocationOn() {
  return db.settings?.automations?.kpCostAllocation === true;
}
function smallConsumableWindowStart(now = new Date()) {
  const start = new Date(now.getTime());
  start.setMonth(start.getMonth() - 3);
  return start;
}
function supplyCountsInSmallPool(supply) {
  if (!supply) return false;
  if (/силикон/i.test(String(supply.name || ''))) return false;
  const category = String(supply.category || 'installation');
  return category === 'installation' || category === 'cleaning';
}
function smallConsumablePurchasesTotal(now = new Date()) {
  const start = smallConsumableWindowStart(now).getTime();
  const supplies = typeof ensureSupplies === 'function' ? ensureSupplies() : (db.supplies || []);
  const receipts = (db.warehouseReceipts || []).reduce((sum, row) => {
    if (row?.kind !== 'supply') return sum;
    const supply = supplies.find(item => item.id === row.supplyId || item.id === row.itemId);
    if (!supplyCountsInSmallPool(supply || { name: row.itemName, category: row.category })) return sum;
    const at = Date.parse(row.date || row.createdAt || '');
    if (!Number.isFinite(at) || at < start) return sum;
    return sum + (Number(row.total) || 0);
  }, 0);
  const manual = (db.smallConsumablePurchases || []).reduce((sum, row) => {
    const at = Date.parse(row?.date || row?.createdAt || '');
    if (!Number.isFinite(at) || at < start) return sum;
    return sum + (Number(row.total ?? row.amount) || 0);
  }, 0);
  return receipts + manual;
}
function smallConsumableInstalledSqft(now = new Date()) {
  const start = smallConsumableWindowStart(now).getTime();
  return (db.orders || []).reduce((sum, order) => {
    const at = Date.parse(order?.installationDoneAt || '');
    if (!Number.isFinite(at) || at < start) return sum;
    const area = typeof orderActualAreaSqft === 'function' ? Number(orderActualAreaSqft(order)) || 0 : 0;
    return sum + area;
  }, 0);
}
function smallConsumablesRateNow(now = new Date()) {
  const purchases = smallConsumablePurchasesTotal(now);
  const installedSqft = smallConsumableInstalledSqft(now);
  const manualRate = Number(db.settings?.pricingDefaults?.consumablesPerSqft) || 0;
  if (purchases > 0 && installedSqft >= 50) return { rate: purchases / installedSqft, source: 'rolling', purchases, installedSqft };
  return { rate: manualRate, source: 'manual', purchases, installedSqft };
}
function proposalKpConsumablesAmount(o) {
  const explicit = typeof orderExplicitExpense === 'function' ? orderExplicitExpense(o, 'consumables') : proposalCostLine(o, 'consumables');
  if (explicit) return Number(explicit.amount) || 0;
  const area = typeof orderActualAreaSqft === 'function' ? Number(orderActualAreaSqft(o)) || 0 : 0;
  return Math.round(area * smallConsumablesRateNow().rate * 100) / 100;
}
function proposalKpSiliconeCost(o) {
  if (typeof projectHistoricalEntryLines !== 'function' || typeof ensureSupplies !== 'function') return 0;
  return projectHistoricalEntryLines(o).reduce((total, line) => total + (line.supplyItems || []).reduce((sum, item) => {
    const supply = ensureSupplies().find(candidate => candidate.id === item.supplyId);
    if (!/силикон/i.test(String(supply?.name || item.name || ''))) return sum;
    return sum + (Number(item.qty) || 0) * (Number(supply?.costPerUnit) || 0);
  }, 0), 0);
}
function proposalKpExtraRows(o) {
  return (o?.extraExpenses || []).filter(expense => expense && (expense.kpExtra === true || (expense.kpCostLine && expense.kpCostLine !== 'consumables')));
}
function proposalKpMargin(o) {
  const price = typeof orderRevenue === 'function' ? Number(orderRevenue(o)) || 0 : 0;
  const film = typeof orderFilmCost === 'function' ? Number(orderFilmCost(o)) || 0 : 0;
  const consumables = proposalKpConsumablesAmount(o);
  const silicone = proposalKpSiliconeCost(o);
  const labor = typeof orderInstallerPayout === 'function' ? Number(orderInstallerPayout(o)) || 0 : 0;
  const commission = typeof orderPSS === 'function' ? Number(orderPSS(o)?.manager) || 0 : 0;
  const extras = proposalKpExtraRows(o).filter(expense => expense.type !== 'gas').reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0)
    + (typeof orderGasExpense === 'function' ? Number(orderGasExpense(o)) || 0 : 0);
  const direct = Math.round((film + consumables + silicone + labor + commission + extras) * 100) / 100;
  const preTax = Math.round((price - direct) * 100) / 100;
  const tax = preTax > 0 ? Math.round(preTax * 0.25 * 100) / 100 : 0;
  const net = Math.round((preTax - tax) * 100) / 100;
  const marginPct = price > 0 ? Math.round((net / price) * 10000) / 100 : 0;
  return { price, film, consumables, silicone, labor, commission, extras, direct, preTax, tax, net, marginPct, redFlag: price > 0 && marginPct < 20 };
}
function proposalKpAutoCostsHtml(o) {
  const area = typeof orderActualAreaSqft === 'function' ? Number(orderActualAreaSqft(o)) || 0 : 0;
  const rate = smallConsumablesRateNow();
  const film = typeof orderFilmCost === 'function' ? Number(orderFilmCost(o)) || 0 : 0;
  const labor = typeof orderInstallerPayout === 'function' ? Number(orderInstallerPayout(o)) || 0 : 0;
  const consumables = proposalKpConsumablesAmount(o);
  const silicone = proposalKpSiliconeCost(o);
  const extras = proposalKpExtraRows(o);
  const draft = state._kpCostDraft?.oid === o.id;
  // Owner, 2026-12-20: «менеджер не должен видеть зарплату монтажников». Film cost and crew pay are the
  // owner's lines; the manager sees consumables and the extra expenses he adds himself.
  const ownerView = orderUserCanSeeInternalEconomics(o, currentUser());
  let economics = '';
  if (ownerView) {
    const margin = proposalKpMargin(o);
    economics = `<div class="rp-kpwin-costs-sum" data-kp-economics>
      <span>Прямые затраты: <b>${fmtMoney(margin.direct)}</b></span>
      <span>Комиссия: <b>${fmtMoney(margin.commission)}</b></span>
      <span>Налог 25%: <b>${fmtMoney(margin.tax)}</b></span>
      <span>Чистая маржа: <b>${fmtMoney(margin.net)}</b> · ${margin.marginPct.toFixed(1)}%</span>
      ${margin.redFlag ? '<span class="rp-kpwin-flag">Маржа ниже 20%</span>' : ''}
    </div>`;
  }
  return `<div class="rp-kpwin-costs" data-kp-costs data-kp-auto-costs>
      <div class="rp-kpwin-costs-head"><span>Себестоимость проекта</span><small>Видит только команда, клиенту не показываются.</small></div>
      <div class="rp-kpwin-auto">
        ${ownerView ? `<div><span>Плёнка <small>склад × sq ft</small></span><b>${fmtMoney(film)}</b></div>
        <div><span>Зарплата монтажа <small>по ставкам проекта</small></span><b>${fmtMoney(labor)}</b></div>` : ''}
        <div><span>Мелкие расходники <small>${rate.source === 'rolling' ? `$${rate.rate.toFixed(2)}/sq ft за 3 месяца` : 'ставка из настроек, данных мало'} · ${area.toFixed(0)} sq ft</small></span><b>${fmtMoney(consumables)}</b></div>
        ${silicone > 0 ? `<div><span>Силикон <small>материал услуги, не из пула</small></span><b>${fmtMoney(silicone)}</b></div>` : ''}
      </div>
      ${extras.map(expense => `<div class="rp-kpwin-extra" data-kp-extra="${academyEsc(expense.id)}"><span>${academyEsc(expense.label || 'Расход')}${expense.note ? ` · ${academyEsc(expense.note)}` : ''}</span><b>${fmtMoney(expense.amount)}</b></div>`).join('')}
      ${draft ? `<div class="rp-kpwin-add" data-kp-cost-form>
        <select id="kp-cost-type" aria-label="Тип расхода"><option value="delivery">Доставка</option><option value="parking">Парковка</option><option value="trip">Выезд</option><option value="other">Прочее</option></select>
        <input id="kp-cost-amount" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Сумма, $" aria-label="Сумма расхода">
        <input id="kp-cost-note" placeholder="Комментарий" aria-label="Комментарий к расходу">
        <button type="button" class="btn-primary" onclick="proposalWizardAddCost('${jsQuote(o.id)}')">Добавить</button>
      </div>` : `<button type="button" class="btn-ghost" data-kp-add-cost onclick="proposalWizardOpenCostForm('${jsQuote(o.id)}')">+ Расход</button>`}
      ${economics}
    </div>`;
}
function proposalWizardOpenCostForm(oid) {
  state._kpCostDraft = { oid };
  if (state._proposalWizard?.oid === oid) openProposalWizard(oid, state._proposalWizard.step || 'compose');
}
function proposalWizardAddCost(oid) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser()) || !kpCostAllocationOn()) return;
  const typeKey = document.getElementById('kp-cost-type')?.value || 'other';
  const def = proposalCostLineDefs().find(item => item.key === typeKey) || proposalCostLineDefs().find(item => item.key === 'other');
  const amount = Math.round(Number(String(document.getElementById('kp-cost-amount')?.value || '').replace(',', '.')) * 100) / 100;
  const note = String(document.getElementById('kp-cost-note')?.value || '').trim().slice(0, 200);
  if (!def || !Number.isFinite(amount) || amount < 0) { if (typeof cloudStatus === 'function') cloudStatus('Сумма расхода — число от 0', 'red'); return; }
  o.extraExpenses = o.extraExpenses || [];
  o.extraExpenses.push({ id: uid(), type: def.type, label: def.label, amount, note, projectDirect: true, kpExtra: true, kpCostLine: def.key, createdAt: new Date().toISOString() });
  state._kpCostDraft = null;
  save();
  if (state._proposalWizard?.oid === oid) openProposalWizard(oid, state._proposalWizard.step || 'compose');
}
function saveSmallConsumablePurchase() {
  if (currentUser()?.role !== 'owner' || !kpCostAllocationOn()) return;
  const amount = Math.round(Number(document.getElementById('small-consumable-amount')?.value || 0) * 100) / 100;
  if (!(amount > 0)) return;
  db.smallConsumablePurchases = db.smallConsumablePurchases || [];
  db.smallConsumablePurchases.unshift({ id: uid(), category: 'small_consumables', total: amount, date: new Date().toISOString(), createdBy: state.currentUserId });
  save();
  render();
}
// Owner, 2026-12-18: «в КП формируется база… плёнка, электрика, блок питания,
// чтобы клиент видел, за что он платит». A smart room sent without its power
// supply or electrical line shows the client a base with a hole in it, so the
// manager sees which part is missing before sending. A note, not a block: some
// rooms really reuse an existing block.
function proposalSmartBaseMissing(o) {
  if (!o || typeof smartProjectRooms !== 'function') return [];
  const rooms = smartProjectRooms(o) || [];
  if (!rooms.length) return [];
  const missing = [];
  const noBlock = rooms.filter(item => !item.system?.powerBlockNeeded).map(item => item.room?.name || 'Помещение');
  if (noBlock.length) missing.push(`блок питания (${noBlock.join(', ')})`);
  if (!rooms.some(item => item.system?.electricianNeeded)) missing.push('электрические работы');
  return missing;
}
function proposalSmartBaseNoteHtml(o) {
  const missing = proposalSmartBaseMissing(o);
  if (!missing.length) return '';
  return `<div class="rp-dirwin-warn" data-kp-smart-base style="background:#fff7ed;border-color:#fb923c;color:#9a3412"><b>База смарт-КП неполная:</b> нет строки «${academyEsc(missing.join('», «'))}». Клиент видит плёнку, электрику, блок питания и схему подключения отдельными строками. Если это не нужно на объекте, отправляйте как есть.</div>`;
}
function proposalWizardIssues(o) {
  if (!o) return [];
  return typeof projectEstimateReadiness === 'function' ? projectEstimateReadiness(o) : [];
}
function proposalCostLinesHtml(o) {
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return '';
  if (typeof kpCostAllocationOn === 'function' && kpCostAllocationOn()) return proposalKpAutoCostsHtml(o);
  const oid = jsQuote(o.id);
  const field = def => {
    const line = proposalCostLine(o, def.key);
    const auto = line ? null : proposalCostLineAuto(o, def);
    const value = line ? String(Number(line.amount) || 0) : '';
    return `<label data-kp-cost="${def.key}"><span>${academyEsc(def.label)}${auto !== null ? ` <small>(из расчёта ${fmtMoney(auto)})</small>` : ''}</span><input type="number" min="0" step="1" inputmode="decimal" value="${value}" placeholder="${auto !== null ? `${auto}` : '$'}" aria-label="Расход КП: ${academyEsc(def.label)}" onfocus="this.select()" onchange="proposalWizardSetCostLine('${oid}','${def.key}',this.value)"></label>`;
  };
  const extra = row => `<div class="rp-kpwin-costs-extra" data-kp-cost-extra="${academyEsc(row.id)}"><input type="text" value="${academyEsc(row.label || '')}" placeholder="Название расхода" aria-label="Название расхода" onchange="proposalWizardSetCostExtra('${oid}','${jsQuote(row.id)}','label',this.value)"><input type="number" min="0" step="1" inputmode="decimal" value="${String(Number(row.amount) || 0)}" placeholder="$" aria-label="Сумма: ${academyEsc(row.label || 'расход')}" onfocus="this.select()" onchange="proposalWizardSetCostExtra('${oid}','${jsQuote(row.id)}','amount',this.value)"><button type="button" class="rp-kpwin-costs-del" title="Убрать расход" aria-label="Убрать расход ${academyEsc(row.label || '')}" onclick="proposalWizardRemoveCostExtra('${oid}','${jsQuote(row.id)}')">✕</button></div>`;
  const shown = proposalCostLineDefs().filter(def => def.always || proposalCostLine(o, def.key));
  const presets = proposalCostExtraPresets().filter(preset => !preset.key || !proposalCostLine(o, preset.key));
  const extras = proposalCostExtraLines(o);
  let economics = '';
  if (orderUserCanSeeInternalEconomics(o, currentUser())) {
    const revenue = orderRevenue(o);
    const cost = orderPSS(o).total;
    const margin = revenue - cost;
    economics = `<div class="rp-kpwin-costs-sum" data-kp-economics><span>Себестоимость проекта: <b>${fmtMoney(cost)}</b></span><span>Маржа: <b>${fmtMoney(margin)}</b></span><span>Рентабельность: <b>${revenue > 0 ? Math.round(margin / revenue * 1000) / 10 : 0}%</b></span></div>`;
  }
  return `<div class="rp-kpwin-costs" data-kp-costs>
      <div class="rp-kpwin-costs-head"><span>Доп. расходы по проекту</span><small>Плёнка и монтаж считаются сами. Добавьте, если на объекте есть свои расходы. Клиент их не видит.</small></div>
      <div class="rp-kpwin-costs-grid">${shown.map(field).join('')}</div>
      ${extras.length ? `<div class="rp-kpwin-costs-extras">${extras.map(extra).join('')}</div>` : ''}
      <div class="rp-kpwin-costs-add" data-kp-cost-add><span>+ Расход:</span>${presets.map(preset => `<button type="button" class="rp-kpwin-costs-chip" onclick="proposalWizardAddCostLine('${oid}','${jsQuote(preset.label)}')">${academyEsc(preset.label)}</button>`).join('')}</div>
      <div class="rp-kpwin-costs-sum"><span>Итого доп. расходы: <b>${fmtMoney(proposalCostLinesTotal(o))}</b></span></div>
      ${economics}
    </div>`;
}
function proposalWizardCostRedraw(oid) {
  save();
  if (state._proposalWizard?.oid === oid) openProposalWizard(oid, state._proposalWizard.step || 'compose');
  else proposalEstimateWorkspaceRedraw(oid);
}
// Owner, 2026-12-20: the same deposit and costs sit at the top of «Расчёт проекта перед КП»;
// a change made there redraws that window in place.
function proposalEstimateWorkspaceRedraw(oid) {
  if (typeof document === 'undefined' || typeof refreshProjectEstimateWorkspace !== 'function') return;
  if (document.querySelector('.order-workspace-modal-body[data-workspace="project-estimate"]')) refreshProjectEstimateWorkspace(oid);
}
function proposalCostAmount(value) {
  const text = String(value ?? '').trim().replace(',', '.');
  if (text === '') return '';
  const amount = Math.round(Number(text) * 100) / 100;
  if (!Number.isFinite(amount) || amount < 0) { if (typeof cloudStatus === 'function') cloudStatus('Сумма расхода — число от 0', 'red'); return null; }
  return amount;
}
function proposalWizardSetCostLine(oid, key, value) {
  const o = getOrder(oid);
  const def = proposalCostLineDefs().find(item => item.key === key);
  if (!o || !def || !orderUserCanSeeMoney(o, currentUser())) return;
  const amount = proposalCostAmount(value);
  if (amount === null) return;
  const existing = proposalCostLine(o, key);
  o.extraExpenses = o.extraExpenses || [];
  if (amount === '') {
    if (!existing) return;
    o.extraExpenses = o.extraExpenses.filter(expense => expense !== existing);
  } else if (existing) {
    if (Number(existing.amount) === amount) return;
    existing.amount = amount;
    existing.updatedAt = new Date().toISOString();
  } else {
    o.extraExpenses.push({ id: uid(), type: def.type, label: def.label, amount, projectDirect: true, kpCostLine: key, createdAt: new Date().toISOString() });
  }
  proposalWizardCostRedraw(oid);
}
function proposalWizardAddCostLine(oid, label) {
  const o = getOrder(oid);
  const preset = proposalCostExtraPresets().find(item => item.label === label);
  if (!o || !preset || !orderUserCanSeeMoney(o, currentUser())) return;
  o.extraExpenses = o.extraExpenses || [];
  let focus;
  if (preset.key) {
    const def = proposalCostLineDefs().find(item => item.key === preset.key);
    if (!proposalCostLine(o, preset.key)) o.extraExpenses.push({ id: uid(), type: def.type, label: def.label, amount: 0, projectDirect: true, kpCostLine: preset.key, createdAt: new Date().toISOString() });
    focus = `[data-kp-cost="${preset.key}"] input`;
  } else {
    const id = uid();
    o.extraExpenses.push({ id, type: preset.type, label: preset.label === 'Другой расход' ? '' : preset.label, amount: 0, projectDirect: true, kpCostLine: 'extra', createdAt: new Date().toISOString() });
    focus = `[data-kp-cost-extra="${id}"] input[type="${preset.label === 'Другой расход' ? 'text' : 'number'}"]`;
  }
  proposalWizardCostRedraw(oid);
  if (typeof document === 'undefined') return;
  const input = document.querySelector(focus);
  if (input) { input.scrollIntoView({ block: 'center' }); input.focus(); }
}
function proposalWizardSetCostExtra(oid, id, field, value) {
  const o = getOrder(oid);
  const row = proposalCostExtraLines(o).find(item => item.id === id);
  if (!o || !row || !orderUserCanSeeMoney(o, currentUser())) return;
  if (field === 'label') {
    const label = String(value ?? '').trim().slice(0, 80);
    if (label === (row.label || '')) return;
    row.label = label;
  } else {
    const amount = proposalCostAmount(value);
    if (amount === null) return;
    const next = amount === '' ? 0 : amount;
    if (Number(row.amount) === next) return;
    row.amount = next;
  }
  row.updatedAt = new Date().toISOString();
  proposalWizardCostRedraw(oid);
}
function proposalWizardRemoveCostExtra(oid, id) {
  const o = getOrder(oid);
  if (!o || !orderUserCanSeeMoney(o, currentUser())) return;
  const before = (o.extraExpenses || []).length;
  o.extraExpenses = (o.extraExpenses || []).filter(expense => !(expense && expense.kpCostLine === 'extra' && expense.id === id));
  if (o.extraExpenses.length !== before) proposalWizardCostRedraw(oid);
}

function proposalWizardDepositPercentHtml(o, prop) {
  if (!proposalWizardDepositPercentEditable(o, prop)) return '';
  const current = proposalWizardDepositPercent(o, prop);
  // Owner, 2026-12-18: «пока просто делаем аванс 10 и 50 на выбор менеджера». The California note
  // shows only once the house ceiling is switched on (residentialDepositLegalCapOn, after the license).
  const legalCap = orderSiteType(o) !== 'COMMERCIAL' && typeof residentialDepositLegalCapOn === 'function' && residentialDepositLegalCapOn();
  // Owner, 2026-12-20: «только дизайн этого бланка нужно улучшить». Two big choices with the sum the
  // client pays, in the CRM's own colours; the phone layout no longer hides them (.rp-kpwin-views is
  // hidden on narrow screens, so the deposit has its own classes).
  const total = Math.round((Number(typeof orderRevenue === 'function' ? orderRevenue(o) : 0) || 0) * 100) / 100;
  const amount = pct => typeof premiumPercentDepositFor === 'function' ? premiumPercentDepositFor(o, total, pct) : Math.round(total * pct) / 100;
  const money = value => typeof fmtMoneyCents === 'function' ? fmtMoneyCents(value) : fmtMoney(value);
  const option = pct => `<button type="button" class="rp-kp-deposit-opt${current === pct ? ' on' : ''}" data-kp-deposit-pct="${pct}" aria-pressed="${current === pct}" onclick="proposalWizardSetDepositPercent('${jsQuote(o.id)}', ${pct})"><b>${pct}%</b><span>${total > 0 ? `${money(amount(pct))} при согласовании` : 'от суммы проекта'}</span></button>`;
  return `<div class="rp-kpwin-deposit-pick rp-kp-deposit" role="group" aria-label="Аванс по КП">
      <div class="rp-kp-deposit-head"><b>Аванс</b><small>Сколько клиент платит, когда согласует КП</small></div>
      <div class="rp-kp-deposit-opts">${option(10)}${option(50)}</div>
      ${legalCap && current > 10 ? '<small class="rp-dirwin-hint">Жилой объект: по закону Калифорнии аванс не больше 10% и не больше $1 000, клиенту уйдёт эта сумма.</small>' : ''}
    </div>`;
}

async function proposalWizardSetDepositPercent(oid, pct) {
  const o = getOrder(oid);
  const prop = getPremiumProposalByOrder(oid);
  if (!o || ![10, 50].includes(Number(pct)) || !proposalWizardDepositPercentEditable(o, prop) || state._proposalWizardDepositSaves?.has(oid)) return;
  o.depositPercent = Number(pct);
  if (!prop) {
    save();
    if (state._proposalWizard?.oid === oid) openProposalWizard(oid, state._proposalWizard.step || 'compose');
    else proposalEstimateWorkspaceRedraw(oid);
    return;
  }
  const mode = 'pct' + Number(pct);
  if (prop.selections?.paymentMode === mode) return;
  const shared = premiumProposalShared(prop);
  // A КП the client already has is not changed under them: a new version goes out.
  const updated = shared
    ? { id: 'pp_' + uid(), token: 'pp_' + uid() + uid(), orderId: oid, version: (prop.version || 1) + 1,
        previousProposalId: prop.id, status: 'Draft', createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 14 * 86400000).toISOString(), taxPct: prop.taxPct, discount: prop.discount }
    : prop;
  const previous = prop.selections;
  updated.selections = {
    ...prop.selections,
    ...(shared ? { signature: '', drawnSignature: '', agreements: {} } : {}),
    paymentMode: mode, customDeposit: null,
  };
  const pending = state._proposalWizardDepositSaves ||= new Set();
  pending.add(oid);
  try {
    if (prop.canonicalProposalId || shared) await premiumPublishCanonicalProposal(updated);
    if (shared) {
      updated.publishedAt = updated.lastPublishedAt;
      db.proposals.push(updated);
    }
    save();
    if (typeof cloudStatus === 'function') cloudStatus(`Аванс ${pct}% сохранён`, 'green');
  } catch (error) {
    if (!shared) prop.selections = previous;
    alert('Аванс не сохранён: ' + (error?.message || error));
  } finally {
    pending.delete(oid);
    if (state._proposalWizard?.oid === oid) openProposalWizard(oid, state._proposalWizard.step || 'compose');
    else proposalEstimateWorkspaceRedraw(oid);
  }
}

function proposalWizardCanEditDeposit(o, prop) {
  return !!prop?.canonicalProposalId && !premiumProposalLocked(prop)
    && orderUserCanSeeMoney(o, currentUser()) && !CLOSED_PROJECT_STATUSES.includes(o.status)
    && o.paymentTerms !== 'after_completion'
    && ['deposit50', 'custom'].includes(prop.selections?.paymentMode || 'deposit50');
}

// Owner, 2026-12-18: «сделай кнопку „Скрыть размеры в коммерческом предложении“ … клиенты наши размеры
// пересылают конкурентам … пока они approve не дадут нам, мы размеры им не показываем». The switch changes
// only what the client's page shows (films, specs, total sq ft and price stay); the server takes the sizes
// out of the page until the client approves. The choice is the project's and carries to new versions.
function proposalWizardSizesToggle(o, prop) {
  const on = o.kpHideSizes === true;
  const busy = state._proposalSizesSaving === o.id;
  const smart = typeof smartProjectRooms === 'function' && (smartProjectRooms(o) || []).length > 0;
  return `<label class="rp-kpwin-sizes" data-kp-hide-sizes>
    <input type="checkbox" ${on ? 'checked' : ''} ${busy ? 'disabled' : ''} onchange="proposalWizardSetHideSizes('${jsQuote(o.id)}','${jsQuote(prop.token)}',this.checked)">
    <span><b>Скрыть размеры в КП</b><small>${on ? 'Клиент видит плёнку, характеристики, общую площадь и цену. Размеры и чертежи — после согласования.' + (smart ? ' По смарт-плёнке сразу видна общая схема подключения на примере одного офиса, без размеров.' : '') : 'Сейчас клиент видит размеры окон и чертежи.'}</small></span>
  </label>`;
}

async function proposalWizardSetHideSizes(oid, token, hide) {
  const o = getOrder(oid);
  const prop = getPremiumProposalByOrder(oid);
  if (!o || prop?.token !== token || state._proposalSizesSaving) return;
  state._proposalSizesSaving = oid;
  try {
    const response = await fetch('/api/v1/legacy-crm/proposals/sizes', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, hide: !!hide }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.errors?.[0]?.message || 'Сервер не сохранил выбор.');
    o.kpHideSizes = payload?.data?.proposal?.hide_sizes === true;
    save();
    if (typeof cloudStatus === 'function') cloudStatus(o.kpHideSizes ? 'Размеры в КП скрыты' : 'Размеры в КП показаны', 'green');
  } catch (error) {
    alert('Не сохранено: ' + (error?.message || error));
  } finally {
    state._proposalSizesSaving = null;
    if (state._proposalWizard?.oid === oid && state._proposalWizard.step === 'preview') openProposalWizard(oid, 'preview');
  }
}

function proposalWizardDepositEditor(o, prop, calc, deposit) {
  if (!proposalWizardCanEditDeposit(o, prop)) return '';
  const max = premiumCustomDepositLimit(o, calc);
  const shared = premiumProposalShared(prop);
  return `<form class="rp-kpwin-price" onsubmit="event.preventDefault(); proposalWizardSaveDeposit('${jsQuote(o.id)}','${jsQuote(prop.token)}',this)">
    <label>Аванс, $ <input name="amount" type="number" min="0" max="${max}" step="0.01" inputmode="decimal" required value="${Math.min(deposit, max).toFixed(2)}"></label>
    <button class="btn-ghost" type="submit">${shared ? 'Сохранить новой версией' : 'Сохранить аванс'}</button>
  </form>`;
}

async function proposalWizardSaveDeposit(oid, token, form) {
  const o = getOrder(oid);
  const prop = getPremiumProposalByOrder(oid);
  if (!o || prop?.token !== token || !proposalWizardCanEditDeposit(o, prop) || state._proposalWizardDepositSaves?.has(oid)) return;
  const calc = premiumProposalCalc(prop);
  if (Math.abs(calc.total - orderRevenue(o)) >= 0.01) {
    alert('Сначала подтвердите изменившийся расчёт проекта.');
    return;
  }
  const amount = form.elements.amount.valueAsNumber;
  const max = premiumCustomDepositLimit(o, calc);
  if (!Number.isFinite(amount) || amount < 0 || amount > max) {
    alert(`Укажите сумму аванса от $0 до ${fmtMoneyCents(max)}.`);
    return;
  }
  const shared = premiumProposalShared(prop);
  // Keep a failed revision out of the workspace and keep a shared version intact.
  const updated = shared
    ? { id: 'pp_' + uid(), token: 'pp_' + uid() + uid(), orderId: oid, version: (prop.version || 1) + 1,
        previousProposalId: prop.id, status: 'Draft', createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 14 * 86400000).toISOString(), taxPct: prop.taxPct, discount: prop.discount }
    : { ...prop };
  updated.selections = {
    ...prop.selections,
    ...(shared ? { signature: '', drawnSignature: '', agreements: {} } : {}),
    paymentMode: 'custom', customDeposit: amount,
  };
  const pending = state._proposalWizardDepositSaves ||= new Set();
  pending.add(oid);
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    if (shared) {
      await premiumPublishCanonicalProposal(updated);
      updated.publishedAt = updated.lastPublishedAt;
      db.proposals.push(updated);
    } else {
      const response = await fetch('/api/v1/legacy-crm/proposals/publish', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, amount }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.errors?.[0]?.message || 'Сервер не сохранил аванс.');
      prop.selections = updated.selections;
      if (payload?.data?.deposit?.deposit_id) {
        o.kpOnline = { ...o.kpOnline, proposalId: prop.canonicalProposalId, depositId: payload.data.deposit.deposit_id, depositStatus: 'pending', amount };
      }
    }
    save();
    if (state._proposalWizard?.oid === oid && state._proposalWizard.step === 'preview') openProposalWizard(oid, 'preview');
    if (typeof cloudStatus === 'function') cloudStatus('Аванс сохранён', 'green');
  } catch (error) {
    alert('Аванс не сохранён: ' + (error?.message || error));
  } finally {
    button.disabled = false;
    pending.delete(oid);
  }
}

/** Owner, 2026-10-26: before sending, the manager sees everything the client gets — to whom, every line with its price, total, deposit and terms. */
function proposalWizardSummaryHtml(o, groups, total, deposit, client, { newTotal = null } = {}) {
  const unitText = line => {
    if (line.kind === 'included') return 'в пакете';
    // UI stage 1 (b1): one rule of units — projectLinePriceInputMode. Merge with P0 (B): the
    // preview is not an editor, so a quick line (typed as its sum) still shows its rate per unit
    // (total / qty) beside the total on the right; other «sum» rows read «сумма».
    const mode = projectLinePriceInputMode(line);
    const unit = line.kind === 'quick' ? line.unitShort : mode.sum ? '' : mode.unit;
    // P0, 2026-12-06 (test run, B): a quick line read «30 sq ft · $300 / sq ft» — for a quick
    // row projectLineUnitPrice() is its total (the «Цена» step edits the total). The rate shown
    // is the total per sq ft; the total stays on the right.
    // Round 7 (Codex review 6, minor): a measured line's rate is its total per sq ft too —
    // projectLineUnitPrice() leaves out the difficulty coefficient (×1.2: $360 / 30 sq ft is $12, not $10).
    const rate = line.kind === 'quick'
      ? (Number(line.qty) > 0 ? (Number(line.price) || 0) / Number(line.qty) : Number(line.sources?.[0]?.unitPrice) || 0)
      : line.kind === 'windows' && Number(line.qty) > 0 ? (Number(line.price) || 0) / Number(line.qty)
      : projectLineUnitPrice(o, line);
    return unit ? `${typeof fmtSqftPrice === 'function' ? fmtSqftPrice(rate) : fmtMoney(rate)} / ${unit}` : 'сумма';
  };
  // Owner, 2026-12-21: the client's Smart KP — film, «Электромонтаж» (block and wiring together), zones, wall switch.
  const clientLines = list => (typeof smartKpFoldLines === 'function' ? smartKpFoldLines(list) : list);
  const lines = groups.flatMap(direction => clientLines(direction.lines.filter(line => !line.excluded)).map(line => line.smartMerged ? `<div class="rp-kpsum-line">
      <span><b>${academyEsc(line.name)}</b><small>${academyEsc(direction.title)} · ${academyEsc(line.parts.map(part => part.name).join(' + '))}</small></span>
      <b>${fmtMoneyCents(line.price)}</b></div>` : `<div class="rp-kpsum-line">
      <span><b>${line.kind === 'included' ? '↳ ' : ''}${academyEsc(line.name)}</b><small>${academyEsc(direction.title)} · ${academyEsc(projectLineQtyText(line))} · ${academyEsc(unitText(line))}${projectLinePriceIsManual(o, line) ? ' · <em class="rp-price-manual">цена вручную</em>' : ''}</small></span>
      <b>${line.kind === 'included' ? '$0' : fmtMoneyCents(line.price)}</b></div>`)).join('');
  const pending = groups.reduce((n, direction) => n + direction.pending.length, 0);
  const terms = o.paymentTerms === 'after_completion' ? 'Оплата после выполнения' : 'Аванс до производства';
  const contact = (label, value, missing) => `<div class="rp-kpsum-contact ${value ? '' : 'missing'}"><span>${label}</span><b>${academyEsc(value || missing)}</b></div>`;
  return `<div class="rp-kpsum" data-kp-summary>
    <div class="rp-kpsum-title">Проверьте перед отправкой — это получит клиент</div>
    <div class="rp-kpsum-contacts">${contact('Клиент', client.name, 'без имени')}${contact('Телефон', client.phone, 'нет телефона')}${contact('Email', client.email, 'нет email')}</div>
    <div class="rp-kpsum-lines">${lines || '<div class="rp-kpsum-empty">В КП нет позиций</div>'}</div>
    ${pending ? `<div class="rp-dirwin-warn">Без замера: ${pending} — в КП не попадут.</div>` : ''}
    <div class="rp-kpsum-totals"><div><span>${newTotal !== null ? 'Итого (утверждено)' : 'Итого'}</span><b>${fmtMoneyCents(total)}</b></div>${newTotal !== null ? `<div data-kp-summary-new-total><span>Новый расчёт — ждёт подтверждения клиента</span><b>${fmtMoneyCents(newTotal)}</b></div>` : ''}<div><span>${o.paymentTerms === 'after_completion' ? 'При подписи' : 'Аванс при подписи'}${newTotal !== null ? ' (от утверждённой суммы)' : ''}</span><b>${fmtMoneyCents(deposit)}</b></div><div><span>Условия</span><b>${terms}</b></div></div>
  </div>`;
}

// ---------- SMART ПРОЩЕ (Owner, 2026-10-26) ----------
// «В смарте выбираешь услугу и окна — значит подключение зон: одно окно = одна
// зона, это должно идти сразу.» A service missing in the price list never blocks
// the project: the owner creates it right here.
// Owner, 2026-12-20: «смарт-плёнка состоит: подключение зоны, электромонтаж (блок и разводка),
// монтаж плёнки, силикон»; «силикон… перечислить мы в перечне работ должны, чтобы клиент понимал,
// из чего стоит проект». The room card lists all four: the film install by area, zones (one per
// panel), the wiring and the block (ticked from the start, either can be unticked) and silicone,
// which is in the package at $0.
function smartRoleDefaults(role, capacityW = 0) {
  return ({
    zone: { name: 'Подключение зоны', unit: 'zone' },
    power: { name: capacityW ? `Блок питания ${capacityW}W` : 'Блок питания', unit: 'piece' },
    multi: { name: 'Блок питания мультизона', unit: 'piece' },
    electric: { name: 'Электрические работы', unit: 'piece' },
    // Owner, 2026-11-06: silicone is counted by area and has no film of its own.
    silicone: { name: 'Силикон', unit: 'sqft', noFilm: true },
    // Owner, 2026-12-21: the extra wall switch beside the remote, and the slide window / door connection by panels.
    switch: { name: 'Wall Switch', unit: 'piece' },
    slide: { name: 'Подключение слайд-окна / двери', unit: 'piece', pricedByPanels: true },
  })[role] || null;
}
function smartCreateOffering(oid, rid, role, capacityW = 0, inputId = '') {
  if (typeof serviceOfferingCanEdit === 'function' && !serviceOfferingCanEdit()) return;
  const base = smartRoleDefaults(role, Number(capacityW) || 0);
  if (!base) return;
  const input = document.getElementById(inputId || `smart-new-${rid}-${role}`);
  const price = Math.max(0, Number(input?.value) || 0);
  if (!(price > 0)) { input?.classList.add('sched-missing'); input?.focus?.(); return; }
  db.settings.serviceOfferings = Array.isArray(db.settings.serviceOfferings) ? db.settings.serviceOfferings : [];
  const sort = Math.max(0, ...serviceOfferingsAll().map(item => Number(item.sort) || 0)) + 1;
  // Silicone is in the package: the client pays $0, so the number typed is the installer's rate per sq ft.
  const fields = role === 'silicone'
    ? { pricePerSqft: 0, installerRatePerSqft: price, noFilm: true }
    : { pricePerSqft: price, installerRatePerSqft: 0 };
  db.settings.serviceOfferings.push({ id: 'svc_' + uid(), direction: 'smart', name: base.name, unit: base.unit, ...fields, ...(base.pricedByPanels ? { pricedByPanels: true, panelTiers: {} } : {}), active: true, sort, createdFrom: 'smart-measure' });
  const o = getOrder(oid);
  if (o && typeof syncSmartCashierServices === 'function') syncSmartCashierServices(o);
  if (o) invalidateProjectEstimate(o, `Создана услуга «${base.name}»`);
  save();
  refreshManagerMeasureModal(oid);
}
function managerSmartRoomFieldsHtml(oid, room) {
  const system = syncSmartRoomPlan(room);
  if (!system) return '';
  const canCreate = currentUser()?.role === 'owner'; // the directory check alerts, so a render asks the role directly
  const order = typeof getOrder === 'function' ? getOrder(oid) : null;
  const row = (role, label, qty, capacityW = 0, qtyText = String(qty)) => {
    const offering = smartCashierOffering(role, capacityW, order);
    const priced = offering && Number(offering.pricePerSqft) > 0;
    if (offering && role === 'silicone') {
      const unit = serviceOfferingUnit(offering);
      const amount = unit === 'lft'
        ? `${smartWindowsInRoom(room).reduce((sum, win) => sum + windowPerimeterLinearFt(win), 0).toFixed(1)} lin ft`
        : unit === 'sqft' ? qtyText : `${system.zones} ${serviceOfferingUnitShort(offering) || 'шт.'}`;
      return `<div class="smart-kp-row ready"><span>${academyEsc(label)}</span><b>${academyEsc(offering.name)} · ${academyEsc(amount)} · в пакете, клиенту $0</b></div>`;
    }
    if (priced) return `<div class="smart-kp-row ready"><span>${academyEsc(label)}</span><b>${academyEsc(offering.name)} · ${qty} × ${fmtMoney(Number(offering.pricePerSqft) || 0)} = ${fmtMoney(qty * (Number(offering.pricePerSqft) || 0))}</b></div>`;
    if (offering) return `<div class="smart-kp-row missing"><span>${academyEsc(label)}</span><b>«${academyEsc(offering.name)}» без цены — укажите её в «Услугах и ценах»</b></div>`;
    const name = smartRoleDefaults(role, capacityW)?.name || label;
    return `<div class="smart-kp-row missing"><span>${academyEsc(label)} · ${qty}</span>${canCreate ? `<div class="smart-kp-create"><b>«${academyEsc(name)}» нет в прайсе</b><input id="smart-new-${room.id}-${role}" type="number" min="0" step="${role === 'silicone' ? '0.01' : '1'}" inputmode="decimal" placeholder="${role === 'silicone' ? 'Монтажнику, $ / sq ft' : 'Цена, $'}"><button type="button" class="btn-primary" onclick="smartCreateOffering('${oid}','${room.id}','${role}',${Number(capacityW) || 0})">Создать услугу</button></div>` : `<b>«${academyEsc(name)}» нет в прайсе — в КП не войдёт. Попросите владельца добавить.</b>`}</div>`;
  };
  // The film install itself: the service on the room's Smart windows, priced by their area.
  const filmOfferingId = typeof smartRoomFilmOfferingId === 'function' ? smartRoomFilmOfferingId(room) : '';
  const filmName = (filmOfferingId && typeof serviceOffering === 'function' ? serviceOffering(filmOfferingId)?.name : '') || 'Монтаж смарт-плёнки';
  const filmRow = `<div class="smart-kp-row ${filmOfferingId ? 'ready' : 'missing'}"><span>Монтаж плёнки</span><b>${academyEsc(filmName)} · ${system.areaSqft.toFixed(1)} sq ft${filmOfferingId ? ' · по цене услуги за sq ft' : ' · выберите услугу у окон'}</b></div>`;
  // Owner, 2026-12-21: a slide window or door adds its slide connection by the number of panels.
  const slideCounts = new Map();
  smartWindowsInRoom(room).forEach(win => {
    const panels = typeof smartSlidePanelCount === 'function' ? smartSlidePanelCount(win) : 0;
    if (panels) slideCounts.set(panels, (slideCounts.get(panels) || 0) + Math.max(1, parseInt(win.qty) || 1));
  });
  const slideOffering = slideCounts.size ? smartCashierOffering('slide', 0, order) : null;
  const slideRows = [...slideCounts.entries()].sort((a, b) => a[0] - b[0]).map(([panels, count]) => {
    const label = `Слайд · ${panels} ${projectPlural(panels, 'полотно', 'полотна', 'полотен')}`;
    if (!slideOffering) return row('slide', label, count);
    const tier = smartSlideTier(slideOffering, panels);
    if (!tier.priced) return `<div class="smart-kp-row missing"><span>${academyEsc(label)}</span><b>«${academyEsc(slideOffering.name)}»: нет цены на ${panels} ${projectPlural(panels, 'полотно', 'полотна', 'полотен')} — укажите её в «Услугах и ценах»</b></div>`;
    return `<div class="smart-kp-row ready"><span>${academyEsc(label)}</span><b>${academyEsc(slideOffering.name)} · ${count} × ${fmtMoney(tier.price)} = ${fmtMoney(count * tier.price)}${tier.pay > 0 ? ` · монтажникам ${fmtMoney(tier.pay)}` : ''}</b></div>`;
  }).join('');
  const toggle = (field, on, title, sub, next = String(!on)) => `<button type="button" class="smart-toggle ${on ? 'on' : ''}" aria-pressed="${on}" onclick="managerUpdateSmartRoom('${oid}','${room.id}','${field}',${next})"><span class="smart-toggle-box">${on ? '✓' : ''}</span><span><b>${title}</b><small>${sub}</small></span></button>`;
  return `<section class="manager-smart-room-system">
    <div class="manager-smart-room-head"><div><span>SMART · ${academyEsc(room.name || 'Помещение')}</span><h4>${system.zones} ${projectPlural(system.zones, 'зона', 'зоны', 'зон')} · 1 окно = 1 зона</h4></div><b>${system.areaSqft.toFixed(1)} sq ft</b></div>
    <div class="smart-toggles">
      ${toggle('electricianNeeded', system.electricianNeeded, '⚡ Электромонтаж: разводка', 'Входит в смарт-проект. Снимите, если провод к зонам уже есть')}
      ${toggle('powerBlockNeeded', system.powerBlockNeeded, '🔌 Электромонтаж: блок питания', system.powerSupplyModel ? `Входит в смарт-проект · подходит ${academyEsc(system.powerSupplyModel)} · ${system.requiredW}W` : 'Входит в смарт-проект · модель после ввода размеров')}
      ${toggle('wallSwitchNeeded', system.wallSwitchNeeded === true, '🎛 Доп. выключатель на стену', 'К пульту, который идёт с блоком. Снимите, если клиенту не нужен')}
    </div>
    ${system.powerBlockNeeded ? `<div class="qm-chips smart-block-type"><span>Тип блока:</span><button type="button" class="${system.controlMode !== 'multi' ? 'on' : ''}" onclick="managerUpdateSmartRoom('${oid}','${room.id}','controlMode','group')">Обычный${system.powerSupplyModel ? ` · ${academyEsc(system.powerSupplyModel)}` : ''}</button><button type="button" class="${system.controlMode === 'multi' ? 'on' : ''}" onclick="managerUpdateSmartRoom('${oid}','${room.id}','controlMode','multi')">Мультизона — каждая зона отдельно</button></div>` : ''}
    ${system.powerBlockNeeded && system.engineeringRequired ? '<div class="alert alert-warning mt-3">Нагрузка больше 1000W — разделите питание или подтвердите инженерное решение.</div>' : ''}
    <div class="smart-kp">
      <div class="smart-kp-title">Попадёт в КП</div>
      ${filmRow}
      ${row('zone', 'Подключение зон', system.zones)}
      ${system.powerBlockNeeded && system.controlMode === 'multi' ? row('multi', 'Электромонтаж · блок мультизона', 1) : system.powerBlockNeeded && system.capacityW ? row('power', 'Электромонтаж · блок питания', 1, system.capacityW) : ''}
      ${system.electricianNeeded ? row('electric', 'Электромонтаж · разводка', 1) : ''}
      ${system.wallSwitchNeeded ? row('switch', 'Доп. выключатель на стену', 1) : ''}
      ${slideRows}
      ${(system.powerBlockNeeded || system.electricianNeeded) ? '<div class="smart-kp-row ready"><span>Клиент видит</span><b>Блок и разводка — одной строкой «Электромонтаж»; силикон — работа бригады, в КП не идёт</b></div>' : ''}
      ${filmOfferingId ? row('silicone', 'Силикон', 0, 0, `${system.areaSqft.toFixed(1)} sq ft`) : '<div class="smart-kp-row missing"><span>Силикон</span><b>Войдёт в работу бригады, когда у окон выбрана услуга монтажа плёнки</b></div>'}
    </div>
    ${system.powerBlockNeeded || system.electricianNeeded ? `<details class="manager-smart-technical mt-3">
      <summary>Где блок и как тянем провод</summary>
      <div class="manager-window-fields mt-3">
        <div class="manager-window-field"><label>Размещение блока</label><select onchange="managerUpdateSmartRoom('${oid}','${room.id}','blockPlacement',this.value)">${SMART_BLOCK_PLACEMENTS.map(item => `<option value="${item.id}" ${system.blockPlacement === item.id ? 'selected' : ''}>${academyEsc(item.label)}</option>`).join('')}</select></div>
        <div class="manager-window-field"><label>Точное место</label><input value="${academyEsc(system.powerSupplyLocation || '')}" placeholder="Шкаф, потолок, серверная…" onchange="managerUpdateSmartRoom('${oid}','${room.id}','powerSupplyLocation',this.value)"></div>
        <div class="manager-window-field wide"><label>Трасса</label><input value="${academyEsc(system.wirePath || '')}" placeholder="Окна → блок → управление" onchange="managerUpdateSmartRoom('${oid}','${room.id}','wirePath',this.value)"></div>
      </div>
    </details>` : ''}
  </section>`;
}

// ---------- ЗАМЕР: ОДНО ОКНО (Owner, 2026-10-27) ----------
// «Быстрый замер не нужен отдельным окном — пусть будет одно окно, но с
// возможностью выбирать поля, которые знает менеджер.» The separate quick window
// was removed; the measurement window shows only the fields each person picks.
/** Client sizes do not block production and installation: one explicit «по размерам клиента». */
function projectAcceptClientSizes(oid, reopen = 'production') {
  const o = getOrder(oid);
  if (!o || !orderUserCanManage(currentUser())) return false;
  const issues = orderMeasurementVerificationIssues(o);
  if (!issues.length) return true;
  if (!confirm(`Размеры от клиента ещё не уточнил замерщик (${issues.length}). Продолжить по размерам клиента? Замерщик уточнит позже — бригада увидит, какие размеры точные.`)) return false;
  o.clientSizesAcceptedAt = new Date().toISOString();
  o.clientSizesAcceptedBy = state.currentUserId;
  o.timeline = o.timeline || [];
  o.timeline.push({ at: o.clientSizesAcceptedAt, key: 'client_sizes_accepted', by: state.currentUserId, note: `Продолжили по размерам клиента: ${issues.length}` });
  save();
  if (reopen === 'production') openProjectProductionWorkspace(oid);
  return true;
}

// ---------- КЛИЕНТ УЖЕ СОГЛАСЕН (Owner, 2026-10-27) ----------
// «Я внёс замер, сформировал КП, у нас был договор — а монтаж не назначить»:
// a formed KP stayed «не отправлено», so the project stood at «Замер». An offline
// agreement (contract, call, message) marks the KP sent and accepted in one step.
// UI stage 1 (b4/a4, 2026-12-06): both manual-consent buttons («🤝 Клиент уже согласен» and the
// card's «Отметить КП принятым») come here. The «Sent» marks are written only after changeStatus's
// checks pass; the deposit form opens once, after the server confirmed the current KP version.
async function projectAcceptProposalOffline(oid, opts = {}) {
  const o = getOrder(oid);
  if (!o) { alert('Проект не найден. Обновите страницу CRM.'); return false; }
  if (!orderUserCanSeeMoney(o, currentUser())) { alert('Согласие клиента по КП отмечают владелец или ответственный менеджер.'); return false; }
  const prop = getPremiumProposalByOrder(oid);
  // Review r1 (b4): the one «КП сформировано» test — an old sent KP or a new version without
  // publishedAt is accepted too; a KP without a server version keeps the local path below.
  if (!premiumProposalFormed(prop)) {
    // A project already at «КП отправлено» with no KP in this CRM (sent another way): the plain step, as before.
    if (!prop && o.status === 'proposal_sent') {
      if (!confirm('Клиент подтвердил КП (по телефону, в переписке)?')) return false;
      return !!changeStatus(oid, 'proposal_accepted');
    }
    alert('Сначала сформируйте КП.'); return false;
  }
  state._offlineAcceptBusy ||= {};
  if (state._offlineAcceptBusy[oid]) {
    if (typeof cloudStatus === 'function') cloudStatus('Согласие клиента уже отправляется на сервер — дождитесь ответа', 'blue');
    return false;
  }
  if (!confirm('Клиент уже согласился (договор, звонок, переписка)?\n\nКП отметится отправленным и принятым. Подписанное КП нельзя будет изменить — только новой версией.')) return false;
  const pinnedId = prop.canonicalProposalId || '';
  const markSent = order => {
    if (prop.status === 'Draft' && !premiumProposalLocked(prop)) {
      prop.status = 'Sent';
      prop.sentAt = new Date().toISOString();
      order.proposalSentAt = order.proposalSentAt || prop.sentAt;
      order.timeline = order.timeline || [];
      order.timeline.push({ at: prop.sentAt, key: 'premium_proposal_sent', by: state.currentUserId, note: 'КП согласовано с клиентом напрямую (договор)' });
    }
  };
  state._offlineAcceptBusy[oid] = true;
  try {
    if (typeof premiumManualApprovalRuns !== 'undefined') premiumManualApprovalRuns.delete(oid);
    if (typeof closeProposalWizard === 'function') closeProposalWizard(); else closeModal();
    // Review r2 (b4): a project already accepted (a new KP version for it) keeps its status —
    // changeStatus would only answer «already there». The current KP version itself is accepted and
    // sent to /approve; the deposit below follows that answer.
    const alreadyAccepted = typeof PROJECT_PROPOSAL_ACCEPTED_STATUSES !== 'undefined' && PROJECT_PROPOSAL_ACCEPTED_STATUSES.includes(o.status);
    if (alreadyAccepted) {
      if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return false;
      if (!ensureOrderWorkflowTransition(o, 'proposal_accepted')) return false; // the check said why; nothing written
      markSent(o);
      premiumMarkLatestProposalAccepted(o);
      if (prop.status === 'Accepted') {
        o.timeline = o.timeline || [];
        o.timeline.push({ at: new Date().toISOString(), key: 'premium_proposal_version_accepted', by: state.currentUserId, note: `КП v${prop.version || 1} согласовано с клиентом напрямую` });
      }
      save();
    }
    const accepted = alreadyAccepted || changeStatus(oid, 'proposal_accepted', state.currentUserId, { beforeCommit: markSent });
    if (!accepted) return false; // the check said why; statuses and history are unchanged
    const handoff = typeof premiumManualApprovalRuns !== 'undefined' ? premiumManualApprovalRuns.get(oid) : null;
    if (typeof premiumManualApprovalRuns !== 'undefined') premiumManualApprovalRuns.delete(oid);
    if (!handoff?.run) {
      // An old KP without a server version: the local acceptance is the whole step.
      delete state._offlineAcceptBusy[oid];
      alert(pinnedId
        ? 'КП принято в CRM. Сервер не получил согласие: это не текущая версия КП. Откройте актуальное КП.'
        : 'КП принято в CRM. У этого КП нет версии на сервере, поэтому подтверждение сервера не нужно. Следующий шаг — аванс по проекту.');
      render();
      return true;
    }
    if (typeof cloudStatus === 'function') cloudStatus('КП принято в CRM. Отправляем согласие на сервер…', 'blue');
    render();
    let result;
    try { result = await handoff.run; } catch (error) { result = { ok: false, code: 'network', message: String(error?.message || '') }; }
    // The server answered: the card's next step is live again before it is drawn below.
    delete state._offlineAcceptBusy[oid];
    if (!result?.ok) {
      // premiumConfirmManualAcceptance has already said why (missing_selection, network…), except a version change.
      if (result?.code === 'proposal_superseded' && typeof premiumApprovalErrorText === 'function') alert(premiumApprovalErrorText(result));
      render();
      return false;
    }
    // The project may have been replaced by a sync meanwhile: read it again and check the KP version.
    const live = getOrder(oid);
    const current = live ? getPremiumProposalByOrder(oid) : null;
    if (!live || !current || current.canonicalProposalId !== handoff.proposalId || handoff.proposalId !== pinnedId) {
      alert('Согласие подтверждено сервером, но версия КП изменилась. Откройте актуальное КП — форма аванса не открыта.');
      render();
      return false;
    }
    // opts.openDeposit === false: «Назначить монтаж» in the installation window keeps its own window open.
    if (opts.openDeposit !== false && (live.status === 'proposal_accepted' || alreadyAccepted) && projectDepositExpected(live)) {
      // Review r1 (b4): a deposit form already open keeps what was typed in it.
      if (projectDepositFormOpen(oid)) {
        if (typeof cloudStatus === 'function') cloudStatus('Согласие по КП подтверждено сервером. Форма аванса уже открыта.', 'green');
      } else {
        if (typeof cloudStatus === 'function') cloudStatus('Согласие по КП подтверждено сервером. Отметьте аванс.', 'green');
        markDepositReceived(oid, { afterApproval: true });
      }
    } else {
      if (typeof cloudStatus === 'function') cloudStatus('Согласие по КП подтверждено сервером', 'green');
      render();
    }
    return true;
  } finally {
    delete state._offlineAcceptBusy[oid];
  }
}
/** Review r1 (b4): the deposit form (openPaymentModal kind «deposit») of this project is on screen. */
function projectDepositFormOpen(oid) {
  return state._paymentModal?.orderId === oid && state._paymentModal?.kind === 'deposit' && String(state.modal || '').includes('id="pay-amount"');
}
/** Review r1 (b4): the manual consent is waiting for the server's /approve answer. */
function projectOfflineAcceptPending(oid) {
  return !!(typeof state !== 'undefined' && state._offlineAcceptBusy?.[oid]);
}

// ---------- ПОЛЯ ЗАМЕРА ПО ВЫБОРУ (Owner, 2026-10-27) ----------
// One measurement window; each person picks which extra fields to see. Sizes,
// quantity, service and film are always there; the rest is optional (the
// measurer sees everything by default, the manager only the basics).
function measureFieldGroups() {
  return [['direction', 'Направление плёнки'], ['tech', 'Стекло и доступ'], ['notes', 'Примечания и фото'], ['smart', 'Smart: зона и подключение']];
}
// ---------- ЗАМЕР: У ЗАМЕРЩИКА — МОДУЛЬ, У ОСТАЛЬНЫХ — «РАЗМЕРЫ ОТ КЛИЕНТА» (Owner, 2026-12-10) ----------
/**
 * Owner, 2026-12-10: «вот эта карточка открывается у менеджера, у овнера, а она должна открываться у
 * замерщика. Менеджер из своей панели нажимает „внести размеры“ — у него своя форма: размеры от клиента,
 * а полноценный модуль замера открывается у замерщика. Исходя из этого идёт начисление зарплаты».
 * (Owner, 2026-10-26, the same: «замерщик вносит замеры через модуль замера, а менеджер — только базовые».)
 *
 * The window is one piece of code with two faces. The measurer's: the steps, the on-site fields, «Выехал» /
 * «Я на объекте», confirming exact sizes, handing the measurement in. Everyone else's: rooms, windows, size
 * and quantity as the client gave them — enough to count the project and send the proposal.
 */
function measureClientSizesForm(user = currentUser()) {
  return !user || user.role !== 'measurer';
}
// Owner, 2026-12-20: «зачем внутри назначить замер, глупо, это шум, убери это» — the measure window has no block
// that asks to assign a measurer; the measurer is assigned from the project card.
/** The manager finished typing the client's sizes: the project is counted by them, nobody measured on site. */
function measureMarkClientSizes(o) {
  if (!o) return;
  // A measurement the measurer already handed in stays theirs, whoever opens the form afterwards.
  if (o.measurementBy === 'survey') return;
  const at = new Date().toISOString();
  o.measurementBy = 'client';
  o.clientSizesEnteredAt = at;
  o.clientSizesEnteredBy = state.currentUserId;
  o.timeline = o.timeline || [];
  o.timeline.push({ at, key: 'client_sizes_entered', by: state.currentUserId, note: 'Размеры внесены со слов клиента — замерщик на объекте не был' });
}
/** The measurer handed the measurement in. */
function measureMarkSurvey(o) {
  if (!o) return;
  o.measurementBy = 'survey';
  o.measurementSurveyAt = new Date().toISOString();
  o.measurementSurveyBy = state.currentUserId;
}
/**
 * When the measurer earned this project's measurement: null while it was not made on site. Sizes the manager
 * typed from the client's words pay nothing (Owner, 2026-12-10) until the measurer comes: finishes the visit
 * or confirms exact sizes. A project measured before this rule (no `measurementBy`) is counted as before.
 */
function orderMeasurerSurveyAt(o) {
  if (!o || !o.measurerId || !o.measurementDoneAt) return null;
  if (o.measurementBy !== 'client') return o.measurementSurveyAt || o.measurementDoneAt;
  const visit = typeof measureVisit === 'function' ? measureVisit(o) : {};
  if (visit.finishedAt && visit.finishedBy === o.measurerId) return visit.finishedAt;
  let confirmed = [];
  try {
    confirmed = measureAllWindows(o).map(({ win }) => win)
      .filter(win => windowMeasurementIsVerified(win) && win.measurementVerifiedBy === o.measurerId && win.measurementVerifiedAt)
      .map(win => String(win.measurementVerifiedAt)).sort();
  } catch (_) { confirmed = []; }
  return confirmed.length ? confirmed[confirmed.length - 1] : null;
}

// ---------- ЗАКРЫТ БЕЗ ЗАМЕРА (Owner, 2026-12-17) ----------
// «Если менеджер удалённо закрыл… он должен внести все равно информацию клиента, внести замеры, и на
// основании замеров у него должно сформироваться коммерческое предложение». «Не, пометку не надо, просто
// нужно какой-то маркер по данному заказу, для статистики, и чтобы я понимал, что данный заказ закрыт без
// замера». Nothing goes to the client and nobody is sent to measure again: the order only carries the mark.
/** The order was counted from sizes the manager typed, and no measurer measured it on site. */
function orderClosedWithoutMeasure(o) {
  if (!o || o.measurementBy !== 'client') return false;
  let visit = {};
  try { visit = (typeof measureVisit === 'function' ? measureVisit(o) : null) || {}; } catch (_) { visit = {}; }
  if (visit.finishedAt) return false;
  let measured = false;
  try {
    measured = measureAllWindows(o).some(({ win }) => windowMeasurementIsVerified(win) && win.measurementVerifiedBy && win.measurementVerifiedBy === o.measurerId);
  } catch (_) { measured = false; }
  return !measured;
}
/**
 * Statistics of «Закрыт без замера» beside the measured orders: how many, for how much, and how many of them
 * the client agreed to (conversion). A measured order is one whose sizes a measurer handed in.
 */
function closedWithoutMeasureStats(orders) {
  const revenue = o => { try { return Number(orderKanbanRevenue(o)) || 0; } catch (_) { return 0; } };
  const agreedStatuses = ['proposal_accepted', 'installation_scheduled', 'installation_accepted', 'installation_en_route', 'installation_in_progress',
    'installation_done', 'act_signed', 'payment_received', 'completed', 'review_received'];
  const agreed = o => agreedStatuses.includes(o.status);
  const remote = (orders || []).filter(orderClosedWithoutMeasure);
  const measured = (orders || []).filter(o => o && !orderClosedWithoutMeasure(o) && (o.measurementBy === 'survey' || (o.measurementBy !== 'client' && o.measurementDoneAt)));
  const pct = (part, all) => (all.length ? Math.round((100 * part.length) / all.length) : null);
  const remoteAgreed = remote.filter(agreed);
  return {
    count: remote.length,
    sum: remote.reduce((sum, o) => sum + revenue(o), 0),
    agreed: remoteAgreed.length,
    agreedSum: remoteAgreed.reduce((sum, o) => sum + revenue(o), 0),
    conversionPct: pct(remoteAgreed, remote),
    measuredCount: measured.length,
    measuredConversionPct: pct(measured.filter(agreed), measured),
  };
}
/**
 * Owner, 2026-12-17: «чтобы замер поставить, он должен карточку доработать… имя, фамилию обязательно, адрес
 * электронной почты тоже обязательно… адрес объекта… если это компания… название компании… юридический
 * адрес». The same card is required when the manager closes remotely and types the sizes himself. This is a
 * rule about the data, not an access block, so «Режим наладки» does not lift it.
 */
function orderClientCardGaps(o) {
  if (!o) return [];
  const c = getClient(o.clientId) || {};
  const b2b = clientAccountType(c) === 'b2b';
  const parsed = splitClientName(b2b ? (c.contactName || '') : (c.name || ''));
  const first = String(c.firstName || parsed.firstName || '').trim();
  const email = String(c.email || '').trim();
  const gaps = [];
  if (!first) gaps.push('имя');
  // Owner, 2026-12-18: «убери запрет на заведение карточки без фамилии» — the first name alone is enough.
  if (!email) gaps.push('email');
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) gaps.push('правильный email');
  let address = '';
  try { address = orderAddress(o, c) || ''; } catch (_) { address = o.address || ''; }
  if (!String(address).trim()) gaps.push('адрес объекта');
  if (b2b) {
    if (!String(c.companyName || '').trim()) gaps.push('название компании');
    if (!String(c.legalAddress || c.legal_address || '').trim()) gaps.push('юридический адрес');
  }
  return gaps;
}
/** The mark in the project card: internal, never in the proposal or anything the client sees. */
function orderClosedWithoutMeasureHtml(o) {
  if (!orderClosedWithoutMeasure(o)) return '';
  const by = o.clientSizesEnteredBy && typeof getUser === 'function' ? (getUser(o.clientSizesEnteredBy) || {}).name : '';
  return `<div class="order-clean-note" data-without-measure role="status" style="border-color:#c4b5fd;background:#f5f3ff;color:#5b21b6"><b>Закрыт без замера.</b> Размеры внесены со слов клиента${by ? ` (${academyEsc(by)})` : ''}, замерщик на объекте не был.</div>`;
}
/** What the manager sees when the card is not full yet: the list, and the client's card opens to fill it. */
function openClientCardGapsPrompt(o, gaps, purpose) {
  const goal = purpose === 'measure' ? 'Чтобы назначить замер' : 'Чтобы рассчитать КП по размерам клиента';
  const text = `${goal}, дозаполните карточку клиента: ${gaps.join(', ')}.`;
  const onlyAddress = gaps.length === 1 && gaps[0] === 'адрес объекта';
  if (onlyAddress) { alert(text + '\n\nАдрес объекта вносится в проекте.'); return; }
  if (confirm(text + '\n\nОткрыть карточку клиента?') && typeof openClientContactProfile === 'function') openClientContactProfile(o.clientId, o.id);
}

function measureFieldPrefsKey() { return 'rp_measure_fields_' + (currentUser()?.id || ''); }
function measureFieldPrefs() {
  // The short form «Размеры от клиента» has no on-site fields, whatever was switched on before.
  if (measureClientSizesForm()) return new Set();
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(measureFieldPrefsKey()) || 'null'); } catch (_) { saved = null; }
  if (Array.isArray(saved)) return new Set(saved);
  return new Set(currentUser()?.role === 'measurer' ? measureFieldGroups().map(([key]) => key) : []);
}
function measureToggleField(oid, key) {
  const on = measureFieldPrefs();
  if (on.has(key)) on.delete(key); else on.add(key);
  try { localStorage.setItem(measureFieldPrefsKey(), JSON.stringify([...on])); } catch (_) {}
  refreshManagerMeasureModal(oid);
}
function measureHiddenClasses() {
  const on = measureFieldPrefs();
  return measureFieldGroups().filter(([key]) => !on.has(key)).map(([key]) => 'mm-hide-' + key).join(' ');
}
function measureFieldsBarHtml(oid) {
  if (measureClientSizesForm()) return '';
  const on = measureFieldPrefs();
  return `<div class="qm-chips mm-fields-bar"><span>Поля:</span><button type="button" class="on" disabled>✓ Размеры и количество</button>${measureFieldGroups().map(([key, label]) => `<button type="button" class="${on.has(key) ? 'on' : ''}" aria-pressed="${on.has(key)}" onclick="measureToggleField('${oid}','${key}')">${on.has(key) ? '✓ ' : '+ '}${label}</button>`).join('')}</div>`;
}

// ---------- КАРТОЧКА ВВОДА ВЫПОЛНЕННОГО ПРОЕКТА (Owner, 2026-11-30) ----------
// Owner, 2026-12-18: «обязательно нужна кнопка „Добавить замеры“. Размеры» — плёнку покупали, so a past job
// takes window sizes from the card itself (section «Услуги»), not only from inside an added film service.
// «Когда вносим задним числом или редактируем проект — открывается карточка ввода, в рамках одной
// карточки меняем или удаляем: направление, плёнку, метраж (размеры — если есть, если нет — ставим,
// что нет, и считаем как есть), исполнителей, расходы по проекту — все нужные значения. Этапы воронки
// — только при создании нового проекта. Карточка перегружена, много шума — сделай по-человечески».
// A finished, imported or after-the-fact project opens this one card instead of the sales funnel.
/** A past job entered after the fact. It can be saved without sizes. */
function projectEnteredRetroactively(o) {
  return !!(o && (o.quickEntry === true || o.quickEntryDraft === true || o.quickProjectImportedCompleted === true || o.historyMode === true || o._imported === true));
}
/**
 * What still has no size on a live project. Empty means it may start work.
 * A measurement visit is optional; the numbers themselves are not. A measurer's
 * later visit writes over these numbers (measureMarkSurvey).
 */
function projectDimensionGaps(o) {
  if (!o || projectEnteredRetroactively(o)) return [];
  const names = [];
  const pending = typeof projectPendingSizedServices === 'function' ? projectPendingSizedServices(o) : [];
  pending.forEach(offering => names.push(offering.name || 'Услуга по площади'));
  const quick = typeof projectActiveQuickLines === 'function' ? projectActiveQuickLines(o) : [];
  quick.forEach(line => {
    if (line.unit === 'sqft') {
      const width = Number(line.widthIn) || 0;
      const height = Number(line.heightIn) || 0;
      const count = Number(line.count) || 0;
      if (!(width > 0 && height > 0 && count > 0) && !(Number(line.qty) > 0)) names.push(line.label || line.offeringName || 'Услуга');
    } else if (!(Number(line.qty) > 0)) names.push(line.label || line.offeringName || 'Услуга');
  });
  try {
    measureAllWindows(o).forEach(({ win }) => {
      if (!(Number(win.width) > 0 && Number(win.height) > 0)) names.push(win.name || 'Окно без размера');
    });
  } catch (_) { /* the window list is not ready */ }
  const lines = typeof projectLines === 'function' ? projectLines(o) : [];
  if (!lines.length && !pending.length && !quick.length) names.push('В проекте нет услуг');
  return [...new Set(names)];
}
function projectDimensionGapsHtml(o) {
  if (!o || o.status !== 'new') return '';
  const gaps = projectDimensionGaps(o);
  if (!gaps.length) return '';
  return `<div class="order-clean-note" data-dimension-gaps role="status" style="border-color:#fcd34d;background:#fffbeb;color:#92400e"><b>Размеры нужны до запуска в работу.</b> Не хватает: ${academyEsc(gaps.join(', '))}. Замер на объекте не обязателен.</div>`;
}
function projectIsHistory(o) {
  if (!o) return false;
  return o.quickEntry === true || o._imported === true || o.quickProjectImportedCompleted === true || o.historyMode === true || CLOSED_PROJECT_STATUSES.includes(o.status);
}
// Owner, 2026-12-02: «я же просил — отключи воронку. Если готово, я жму — значит, всё получилось:
// и монтаж состоялся, и клиент оплатил. Давай так сделаем, иначе будем вечно возиться».
// 1) Any project is taken out of the funnel by the owner with one button: it then opens as the
//    entry card (historyMode), with no stages, no «следующий шаг» and nothing sent to the client.
// 2) «Готово» in the entry card means exactly that: installed AND paid in full. No questions.
function historyTakeOutOfFunnel(oid) {
  const o = getOrder(oid);
  if (!o || currentUser()?.role !== 'owner') return;
  o.historyMode = true;
  o.timeline = o.timeline || [];
  o.timeline.push({ at: new Date().toISOString(), key: 'history_mode', by: state.currentUserId || null, note: 'Проект выведен из воронки: вносится карточкой ввода' });
  if (state.historyFullCard) delete state.historyFullCard[oid];
  save(); render();
}
// ---------- «ГОТОВО» СПИСЫВАЕТ ПЛЁНКУ (Owner, 2026-12-04) ----------
// «Я жму готово — карточка должна сразу учитывать все параметры расхода: расходники, расход
// материала, зарплата монтажника, зарплата менеджера… Если этой плёнки нету на складе, должно в склад
// приходить информация, чтобы я это приход делал… исходя даты монтажа».
// Pay is already counted from the closed project (calcUserPayoutForPeriod). Here the film of each
// service is written off the warehouse, dated by the installation; what the warehouse lacks becomes a
// purchase draft for this project, and is written off when that purchase is received.
function historyTakeFilmFromRolls(o, catId, sqftNeeded, at, reason) {
  const catalog = getCatalogItem(catId);
  const catalogCost = Number(catalog?.costPerSqft) || 0;
  const log = [];
  let remaining = Math.max(0, Number(sqftNeeded) || 0);
  const rolls = inventoryByCatalogId(catId).filter(roll => Number(roll.remainingLengthM) > 0 && Number(roll.widthMm) > 0)
    .sort((a, b) => String(a.dateReceived || '').localeCompare(String(b.dateReceived || '')) || String(a.id).localeCompare(String(b.id)));
  for (const roll of rolls) {
    if (remaining <= 0.01) break;
    const sqftPerM = mm2_to_sqft(Number(roll.widthMm) * 1000);
    if (!(sqftPerM > 0)) continue;
    const takeM = Math.min(Number(roll.remainingLengthM), remaining / sqftPerM);
    if (!(takeM > 0)) continue;
    const originalM = Number(roll.originalLengthM) || 0;
    const lotCost = Number(roll.costTotal) || 0;
    const materialCost = originalM > 0 && lotCost > 0 ? takeM * lotCost / originalM : takeM * sqftPerM * catalogCost;
    const entry = { catId, rollId: roll.id, widthMm: Number(roll.widthMm), lengthM: Number(takeM.toFixed(3)), materialCost };
    roll.remainingLengthM = Number((Number(roll.remainingLengthM) - takeM).toFixed(6));
    roll._consumed = roll._consumed || [];
    roll._consumed.push({ orderId: o.id, ...entry, at });
    recordInventoryMovement({ at, kind: 'film', itemId: roll.id, itemName: catalogLabel(catalog), direction: 'issue', qty: entry.lengthM, unit: 'м', orderId: o.id, materialCost, reason });
    log.push(entry);
    remaining -= takeM * sqftPerM;
  }
  return { log, remaining: remaining > 0.5 ? remaining : 0, catalogCost };
}
/** Actual cost of what was written off, plus the purchase price of what still waits for a receipt. */
function historyFilmMaterialCost(o) {
  const issued = (o._inventoryLog || []).reduce((sum, entry) => sum + (Number(entry.materialCost) || 0), 0);
  const waiting = (o._historyFilmShortages || []).filter(item => !item.issuedAt).reduce((sum, item) => sum + (Number(item.sqft) || 0) * (Number(getCatalogItem(item.catId)?.costPerSqft) || 0), 0);
  return issued + waiting;
}
/** Owner, 2026-12-18: «если на складе нет плёнки, только мне приходит уведомление… я сделаю приход по плёнке, и тогда
 *  будут данные полные, но это не должно мешать создать проект и закрыть для менеджера. За расход по плёнке я отвечаю».
 *  What the card's film needs beyond what the warehouse holds, per film. */
function historyFilmName(catalogId) {
  const item = getCatalogItem(catalogId);
  const label = item && typeof catalogLabel === 'function' ? catalogLabel(item) : item?.name;
  return label && label !== '—' ? label : 'плёнка';
}
function historyFilmShortageList(o) {
  const rows = historyRows(o);
  const use = historyFilmUse(o, rows);
  const need = {};
  rows.forEach(row => {
    const sqft = Number(use[row.key]?.sqft) || 0;
    if (row.catalogId && sqft > 0) need[row.catalogId] = (need[row.catalogId] || 0) + sqft;
  });
  return Object.entries(need).map(([catId, sqft]) => ({ catId, sqft: Number(Math.max(0, sqft - historyStockSqft(catId)).toFixed(1)) })).filter(item => item.sqft >= 0.5);
}
/** One notice per owner (not the one pressing the button): which film is short and by how much. Never blocks. */
function historyNotifyFilmShortage(o, shortages) {
  if (!o || !shortages?.length || !Array.isArray(db.notifications)) return 0;
  const owners = (db.users || []).filter(user => user.role === 'owner' && user.active !== false && user.id !== state.currentUserId);
  const what = shortages.map(item => `${historyFilmName(item.catId)} — ${Number(item.sqft).toFixed(0)} sq ft`).join(', ');
  owners.forEach(user => db.notifications.push({
    id: uid(), userId: user.id, kind: 'film_shortage', orderId: o.id,
    title: `Не хватает плёнки: ${o.number || ''}`.trim(),
    body: `На складе не хватило: ${what}. Сделайте приход плёнки — расход проекта посчитается полностью.`,
    link: `#/order/${o.id}`, readAt: null, createdAt: new Date().toISOString(),
  }));
  return owners.length;
}
function historyIssueFilm(o, endDate) {
  // Once per project: a project that already took its film (the funnel's own write-off) is left alone.
  if (!o || o._inventoryDeducted || o._historyFilmIssuedAt) return null;
  const date = historyDateValue(endDate) || new Date().toISOString().slice(0, 10);
  const at = `${date}T12:00:00.000Z`;
  const rows = historyRows(o);
  const use = historyFilmUse(o, rows);
  const need = {};
  rows.forEach(row => {
    const sqft = Number(use[row.key]?.sqft) || 0;
    if (row.catalogId && sqft > 0) need[row.catalogId] = (need[row.catalogId] || 0) + sqft;
  });
  if (!Object.keys(need).length) return null;
  const log = [], shortages = [];
  Object.entries(need).forEach(([catId, sqft]) => {
    const taken = historyTakeFilmFromRolls(o, catId, sqft, at, 'Списание по «Готово» в карточке ввода');
    log.push(...taken.log);
    if (!taken.remaining) return;
    const catalog = getCatalogItem(catId);
    let request = activeProjectFilmPurchaseRequest(o.id, catId);
    if (!request && catalog) {
      request = createManualFilmDraft(o, catalog, taken.remaining, { note: `Монтаж ${date}: на складе не хватило` });
      request.neededBy = date;
      o.purchaseRequestIds = Array.from(new Set([...(o.purchaseRequestIds || []), request.id]));
    }
    shortages.push({ catId, sqft: Number(taken.remaining.toFixed(1)), requestId: request?.id || null, date });
  });
  o._inventoryLog = [...(o._inventoryLog || []), ...log];
  o._inventoryDeducted = true;
  o._historyFilmIssuedAt = at;
  o._historyFilmShortages = shortages;
  o._inventoryMaterialCost = historyFilmMaterialCost(o);
  o.timeline = o.timeline || [];
  const issuedM = log.reduce((sum, entry) => sum + entry.lengthM, 0);
  const note = [issuedM > 0 ? `списано ${issuedM.toFixed(1)} м плёнки` : '', shortages.length ? `не хватило ${shortages.map(item => `${item.sqft} sq ft`).join(', ')} — черновик закупки` : ''].filter(Boolean).join('; ');
  o.timeline.push({ at: new Date().toISOString(), key: 'inventory_deducted', by: state.currentUserId || null, note: `Склад по «Готово»: ${note}` });
  if (shortages.length && !o._historyShortageNotifiedAt) historyNotifyFilmShortage(o, shortages);
  return { log, shortages };
}
/** A purchase drafted for a shortage was received: its film is written off this project, on the install date. */
function historyIssueFilmShortage(o, request) {
  const shortage = (o?._historyFilmShortages || []).find(item => !item.issuedAt && (item.requestId === request?.id || item.catId === request?.itemId));
  if (!shortage) return null;
  const at = `${shortage.date || new Date().toISOString().slice(0, 10)}T12:00:00.000Z`;
  const taken = historyTakeFilmFromRolls(o, shortage.catId, shortage.sqft, at, `Списание после прихода по ${request?.number || 'закупке'}`);
  if (!taken.log.length) return null;
  o._inventoryLog = [...(o._inventoryLog || []), ...taken.log];
  shortage.issuedAt = new Date().toISOString();
  if (taken.remaining) o._historyFilmShortages.push({ catId: shortage.catId, sqft: Number(taken.remaining.toFixed(1)), requestId: null, date: shortage.date });
  o._inventoryMaterialCost = historyFilmMaterialCost(o);
  return taken;
}
// Owner, 2026-12-18: «я захожу в проект, нажимаю редактировать… и он мне сразу предлагает „готово, смонтировано
// и оплачено". Я же просто редактирую — мы даже монтаж не назначили». «Редактировать» on a live project (still in
// the funnel) opens this card only to fix its facts: it never offers to close the project, never marks it
// installed and moves no stage. Closing from this card stays for finished and after-the-fact projects.
function historyLiveEdit(o) {
  return !!o && typeof state !== 'undefined' && !!state?.plainEditOrderId && state.plainEditOrderId === o.id && !projectIsHistory(o);
}
function historyFinish(oid) {
  const o = getOrder(oid);
  if (!o || currentUser()?.role !== 'owner' || historyLiveEdit(o)) return;
  const range = projectQuickDateRange(o);
  const method = document.getElementById('hist-close-method-' + oid)?.value || 'zelle';
  const accountId = document.getElementById('hist-close-account-' + oid)?.value || null;
  closeQuickProjectAsCompletedWith(o, { requestedPaid: orderRevenue(o), paidDate: historyDateValue(o.paidAt) || range.endDate, method, accountId, confirmed: true });
  historyIssueFilm(o, range.endDate);
  save();
  historyRefresh(oid);
}
function historyCardEditable(o) {
  const u = currentUser();
  return !!o && !!u && ['owner', 'manager'].includes(u.role) && orderUserCanSeeMoney(o, u);
}
function historyRefresh(oid) {
  if (document.querySelector('.order-workspace-modal-body[data-workspace="quick-project"]')) refreshQuickProjectEntry(oid);
  else { preservePositionForNextRender(); render(); }
}
function historyDateValue(value) {
  return value ? String(value).slice(0, 10) : '';
}
/** Owner, 2026-12-16: «проблема с вводом даты, нужна возможность выбора». A half-typed year was saved as
 *  0002. Every date in this card opens the calendar on click, and a year outside 2015…next year is not saved. */
function historyDateLimits() {
  const max = new Date();
  max.setFullYear(max.getFullYear() + 1);
  return { min: '2015-01-01', max: max.toISOString().slice(0, 10) };
}
function historyDateInRange(value) {
  if (!value) return true;
  const { min, max } = historyDateLimits();
  return /^\d{4}-\d{2}-\d{2}$/.test(String(value)) && value >= min && value <= max;
}
function historyDateAttrs(oid) {
  const { min, max } = historyDateLimits();
  return `min="${min}" max="${max}" onclick="historyOpenDatePicker(this)" onblur="historyDateBlur('${oid}',this)"`;
}
function historyOpenDatePicker(input) {
  try { if (input && !input.disabled && typeof input.showPicker === 'function') input.showPicker(); } catch (error) { /* the field still takes typing */ }
}
/** While the year is being typed the field passes 0002, 0020, 0202…: those are marked, not saved. */
function historyDateOk(input) {
  const ok = historyDateInRange(String(input?.value || ''));
  input?.classList?.toggle('hist-date-bad', !ok);
  if (input) { const { min, max } = historyDateLimits(); input.title = ok ? '' : `Год от ${min.slice(0, 4)} до ${max.slice(0, 4)}`; }
  return ok;
}
/** Leaving the field with a wrong year puts back the saved date. */
function historyDateBlur(oid, input) {
  if (input?.classList?.contains('hist-date-bad')) historyRefresh(oid);
}
function historyLineFilmOptions(o, line, serviceType, catalogId, offeringId) {
  const films = projectQuickLineFilms({ serviceType, catalogId, offeringId, unit: 'sqft' }, { allowOutOfStock: true });
  const list = films.some(film => film.id === catalogId) || !catalogId ? films : [getCatalogItem(catalogId), ...films].filter(Boolean);
  if (typeof filmBrandPickerHtml !== 'function') return `<option value="">— плёнка не указана —</option>${list.map(film => `<option value="${film.id}" ${film.id === catalogId ? 'selected' : ''}>${academyEsc(catalogLabel(film))}</option>`).join('')}`;
  const key = line?.id || line?.key || serviceType || 'film';
  return filmBrandPickerHtml(list, catalogId || '', projectFilmDraft(o.id, 'hist:' + key, catalogId ? getCatalogItem(catalogId) : null), {
    category: `projectSetFilmDraft('${o.id}','hist:${key}','category'`,
    brand: `projectSetFilmDraft('${o.id}','hist:${key}','brand'`,
    query: `projectSetFilmDraft('${o.id}','hist:${key}','query',this.value)`,
    pick: line?.type === 'windows' || !line?.id ? `historySetWindowsFilm('${o.id}','${jsQuote(key)}'` : `projectEstimateUpdateQuickLine('${o.id}','${line.id}','catalogId'`,
  });
}
function historyGroupFor(o, predicate) {
  return projectServiceGroups(o).find(predicate) || null;
}
function historyRows(o) {
  const quick = projectHistoricalEntryLines(o);
  const quickIds = new Set(quick.map(line => line.id));
  const groups = projectServiceGroups(o);
  const rows = [];
  projectLines(o).forEach(line => {
    if (line.kind === 'included' || line.excluded) return;
    if ((line.sources || []).some(source => quickIds.has(source.id))) return;
    const group = groups.find(item => item.id === line.key) || null;
    const assignment = group ? projectServiceAssignment(o, group) : {};
    const base = { groupId: group?.id || '', installerIds: assignment.installerIds || [], date: historyDateValue(assignment.installationAt) };
    if (line.kind === 'windows') {
      const first = line.windows?.[0];
      const serviceType = first?.measureScope || line.direction || orderMeasureScope(o);
      const films = [...new Set((line.windows || []).map(win => win.catalogId).filter(Boolean))];
      rows.push({ ...base, type: 'windows', key: line.key, name: line.name, serviceType, catalogId: films.length === 1 ? films[0] : '', mixedFilm: films.length > 1, qty: line.qty, unit: 'sq ft', price: line.price, count: (line.windows || []).length, offeringId: line.offeringId });
    } else {
      rows.push({ ...base, type: 'other', key: line.key, id: line.sources?.[0]?.id || '', name: line.name, qty: line.qty, unit: line.unitShort || '', price: line.price, auto: line.sources?.[0]?.autoWindowRemoval === true });
    }
  });
  quick.forEach(line => {
    const group = groups.find(item => item.lines.includes(line)) || null;
    const assignment = group ? projectServiceAssignment(o, group) : { installerIds: line.installerIds || [], installationAt: line.startDate || '' };
    rows.push({ type: 'quick', key: line.id, id: line.id, groupId: group?.id || '', installerIds: assignment.installerIds || line.installerIds || [], date: historyDateValue(assignment.installationAt || line.startDate), name: line.label || serviceOffering(line.offeringId)?.name || 'Услуга', serviceType: line.serviceType, offeringId: line.offeringId, catalogId: line.catalogId || '', qty: Number(line.qty) || 0, unit: serviceOfferingUnitShort(line) || 'sq ft', price: Number(line.price) || 0, usesFilm: projectLineUsesFilm(line), measures: historyLineMeasures(line) });
  });
  return rows;
}
/** Each service keeps its own date and crew (o.serviceSchedules). The first edit seeds every service's
 *  current plan, so the others keep theirs (a project with schedules leaves unlisted services empty). */
function historySchedule(o, groupId) {
  if (!groupId) return null;
  if (!Array.isArray(o.serviceSchedules) || !o.serviceSchedules.length) {
    o.serviceSchedules = projectServiceGroups(o).map(group => {
      const plan = projectServiceAssignment(o, group);
      return { id: group.id, installerIds: [...(plan.installerIds || [])], installationAt: plan.installationAt || '', endsAt: plan.endsAt || '' };
    });
  }
  let plan = o.serviceSchedules.find(item => item.id === groupId);
  if (!plan) { plan = { id: groupId, installerIds: [], installationAt: '', endsAt: '' }; o.serviceSchedules.push(plan); }
  return plan;
}
function historySetServiceDate(oid, groupId, lineId, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || !historyDateInRange(value)) return;
  const plan = historySchedule(o, groupId);
  if (plan) { plan.installationAt = value ? `${value}T09:00:00` : ''; plan.endsAt = value ? `${value}T17:00:00` : ''; }
  const line = lineId ? projectHistoricalEntryLines(o).find(item => item.id === lineId) : null;
  if (line) { line.startDate = value || ''; line.endDate = value || ''; }
  projectEstimateMarkChanged(o, 'Дата услуги изменена в карточке ввода');
  save(); historyRefresh(oid);
}
/** What the crew earns for this service by the rates (quantity × rate × complexity), without a typed sum. */
function historyLineRatePay(o, line) {
  if (!o || !line) return 0;
  if (typeof installerWorkLinePay !== 'function') return 0;
  const copy = { ...line };
  delete copy.installerPayManual;
  if (copy.quickProjectLine && copy.unit === 'sqft') return (Number(copy.qty) || 0) * installerRateForQuickLine(null, copy) * installerComplexityFactor(o);
  return installerWorkLinePay(o, copy);
}
/** Owner, 2026-12-21: «если я пишу услуги, за что платим, то они должны отображаться… у нас есть пункты, за что
 *  мы платим». The owner types what the crew gets for one service; it goes to payroll as its own line, split
 *  between the people who did the service. Empty — the service pays quantity × the rate. */
function historyInstallerPayFieldHtml(o, row, dis) {
  const line = projectHistoricalEntryLines(o).find(item => item.id === row.id);
  if (!line) return '';
  const manual = typeof projectLineManualInstallerPay === 'function' ? projectLineManualInstallerPay(line) : null;
  let byRate = 0;
  try { byRate = historyLineRatePay(o, line); } catch { byRate = 0; }
  return `<div class="hist-g2" data-hist-installer-pay><label class="hist-f">Монтажникам за услугу, $<input ${dis} type="number" min="0" step="1" value="${manual == null ? '' : manual}" placeholder="по ставке ${fmtMoney(byRate)}" onchange="historySetLineInstallerPay('${o.id}','${row.id}',this.value)"></label><small class="hist-muted">${manual == null ? `По ставке: ${fmtMoney(byRate)} на всех, кто делал. Впишите сумму — в «Зарплату» пойдёт она.` : `В «Зарплату» идёт ${fmtMoney(manual)} на всех, кто делал, по ставке было бы ${fmtMoney(byRate)}. Сотрите — снова по ставке.`}</small></div>`;
}
function historySetLineInstallerPay(oid, lineId, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || currentUser()?.role !== 'owner') return;
  const line = projectHistoricalEntryLines(o).find(item => item.id === lineId);
  if (!line) return;
  const text = String(value ?? '').trim();
  const amount = Number(text);
  if (!text) delete line.installerPayManual;
  else if (Number.isFinite(amount) && amount >= 0) line.installerPayManual = Math.round(amount * 100) / 100;
  else return;
  projectEstimateMarkChanged(o, text ? `Монтажникам за услугу: ${fmtMoney(line.installerPayManual)}` : 'Оплата монтажникам за услугу — снова по ставке');
  save(); historyRefresh(oid);
}
function historyToggleServiceInstaller(oid, groupId, lineId, userId, enabled) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || getUser(userId)?.role !== 'installer') return;
  // The project's crew is fixed before this service's own ticks change what it would infer.
  if (!Array.isArray(o.historyCrewIds)) o.historyCrewIds = historyProjectCrew(o);
  const plan = historySchedule(o, groupId);
  const apply = list => { const set = new Set(list || []); if (enabled) set.add(userId); else set.delete(userId); return [...set]; };
  if (plan) plan.installerIds = apply(plan.installerIds);
  const line = lineId ? projectHistoricalEntryLines(o).find(item => item.id === lineId) : null;
  if (line) line.installerIds = apply(line.installerIds);
  // A tick on the service itself makes its crew its own: the project's crew no longer overwrites it.
  o.historyOwnCrew = { ...(o.historyOwnCrew || {}), [lineId || groupId]: true };
  // The project's crew is everyone who worked on any of its services.
  o.installerIds = [...new Set((o.serviceSchedules || []).flatMap(item => item.installerIds || []))];
  projectEstimateMarkChanged(o, `${enabled ? 'Добавлен' : 'Убран'} монтажник: ${getUser(userId)?.name || ''}`);
  save(); historyRefresh(oid);
}
/** Owner, 2026-12-18: «выбираем исполнителей — они должны автоматически ставиться на весь проект. А если
 *  в проекте несколько услуг и одну делал кто-то другой, я просто в этой услуге выбираю, кто именно делал.
 *  Это могут быть штатные или наёмные». The project's crew goes on every service; a service picked on its
 *  own («Другой исполнитель») keeps its own crew, and a hired person is paid in that service's costs. */
function historyRowCrewKey(row) {
  return row?.type === 'quick' ? row.id : (row?.groupId || row?.key || '');
}
function historyRowOwnCrew(o, row) {
  return !!(o?.historyOwnCrew || {})[historyRowCrewKey(row)];
}
function historyProjectCrew(o) {
  if (Array.isArray(o?.historyCrewIds)) return o.historyCrewIds;
  const rows = historyRows(o).filter(row => (row.groupId || row.type === 'quick') && !historyRowOwnCrew(o, row) && (row.installerIds || []).length);
  if (!rows.length) return [];
  return [...new Set(rows.flatMap(row => row.installerIds || []))].filter(id => rows.every(row => (row.installerIds || []).includes(id)));
}
/** A service that has nobody yet and follows the project gets the project's crew (a service added later). */
function historyFillProjectCrew(o) {
  const crew = historyProjectCrew(o);
  if (!crew.length) return false;
  const lines = projectHistoricalEntryLines(o);
  let changed = false;
  historyRows(o).filter(row => (row.groupId || row.type === 'quick') && !historyRowOwnCrew(o, row)).forEach(row => {
    const line = row.type === 'quick' ? lines.find(item => item.id === row.id) : null;
    // A service's crew is on its line; the schedule may show the project's by default.
    if ((line ? line.installerIds || [] : row.installerIds || []).length) return;
    const plan = historySchedule(o, row.groupId);
    if (plan) plan.installerIds = [...crew];
    if (line) line.installerIds = [...crew];
    changed = true;
  });
  if (changed) o.installerIds = [...new Set((o.serviceSchedules || []).flatMap(item => item.installerIds || []))];
  return changed;
}
/** «Другой исполнитель» on a service (own = true), or «Как у проекта» back (own = false). */
function historySetRowCrewOwn(oid, key, own) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || !key) return;
  // Keep the project's crew as it was before this service joins or leaves it.
  if (!Array.isArray(o.historyCrewIds)) o.historyCrewIds = historyProjectCrew(o);
  const next = { ...(o.historyOwnCrew || {}) };
  if (own) next[key] = true; else delete next[key];
  o.historyOwnCrew = next;
  if (!own) {
    const crew = historyProjectCrew(o);
    const row = historyRows(o).find(item => historyRowCrewKey(item) === key);
    const plan = row ? historySchedule(o, row.groupId) : null;
    if (plan) plan.installerIds = [...crew];
    const line = row?.type === 'quick' ? projectHistoricalEntryLines(o).find(item => item.id === row.id) : null;
    if (line) line.installerIds = [...crew];
    o.installerIds = [...new Set((o.serviceSchedules || []).flatMap(item => item.installerIds || []))];
  }
  projectEstimateMarkChanged(o, own ? 'У услуги свой исполнитель' : 'Исполнители услуги — как у проекта');
  save(); historyRefresh(oid);
}
/** Owner, 2026-12-16: «либо логика, что мы на весь проект назначаем одних исполнителей» — one tick puts
 *  the installer on every service of the project; each service still keeps its own chips. */
function historyToggleProjectInstaller(oid, userId, enabled) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || getUser(userId)?.role !== 'installer') return;
  const apply = list => { const set = new Set(list || []); if (enabled) set.add(userId); else set.delete(userId); return [...set]; };
  const lines = projectHistoricalEntryLines(o);
  o.historyCrewIds = apply(historyProjectCrew(o));
  // Owner, 2026-12-18: a service whose crew was picked on the service itself keeps it.
  historyRows(o).filter(row => (row.groupId || row.type === 'quick') && !historyRowOwnCrew(o, row)).forEach(row => {
    const plan = historySchedule(o, row.groupId);
    if (plan) plan.installerIds = apply(plan.installerIds);
    const line = row.type === 'quick' ? lines.find(item => item.id === row.id) : null;
    if (line) line.installerIds = apply(line.installerIds);
  });
  o.installerIds = [...new Set((o.serviceSchedules || []).flatMap(item => item.installerIds || []))];
  projectEstimateMarkChanged(o, `${enabled ? 'На весь проект добавлен' : 'Со всего проекта убран'} монтажник: ${getUser(userId)?.name || ''}`);
  save(); historyRefresh(oid);
}
/** Sq ft of a film on the warehouse now (all its rolls). */
function historyStockSqft(catalogId) {
  if (!catalogId || typeof warehouseCatalogStockStats !== 'function') return 0;
  return Math.max(0, Number(warehouseCatalogStockStats(catalogId)?.availableSqft) || 0);
}
/** Under a film service: what the warehouse holds; when it is short, the purchase draft and the back-dated
 *  receipt take over on «Добавить проект» (historyIssueFilm → historyIssueFilmShortage). */
function historyStockLineHtml(row, use) {
  if (!row?.catalogId || !use || !(Number(use.sqft) > 0)) return '';
  const stock = historyStockSqft(row.catalogId);
  const need = Number(use.sqft) || 0;
  if (stock + 0.5 >= need) return `<div class="hist-use hist-ok" data-hist-stock="ok">На складе: <b>${stock.toFixed(0)} sq ft</b> — плёнка спишется со склада при «Добавить проект».</div>`;
  return `<div class="hist-use hist-warn" data-hist-stock="short">На складе ${stock.toFixed(0)} sq ft, нужно ${need.toFixed(0)}: не хватает ${(need - stock).toFixed(0)} sq ft. Проект добавится как обычно — владельцу придёт уведомление, он сделает приход плёнки, и расход посчитается полностью.</div>`;
}
function historyFilmUse(o, rows) {
  // Sizes: what the cut plan takes, shared between services of the same film by area.
  // No sizes: the typed sq ft plus the margin (quickFilmAllowanceFactor).
  const use = {};
  let usage = {};
  try { usage = filmPlanUsageByCatalog(o, calcFilmPlan(o)); } catch (error) { usage = {}; }
  const byCatalog = {};
  rows.filter(row => row.type === 'windows' && row.catalogId).forEach(row => { byCatalog[row.catalogId] = (byCatalog[row.catalogId] || 0) + (Number(row.qty) || 0); });
  rows.forEach(row => {
    if (row.type === 'windows' && row.catalogId && usage[row.catalogId] && byCatalog[row.catalogId] > 0) use[row.key] = { sqft: usage[row.catalogId].consumedSqft * (Number(row.qty) || 0) / byCatalog[row.catalogId], how: 'по раскрою' };
    else if (row.type === 'quick' && row.usesFilm && /sq ?ft/.test(row.unit) && historyMeasuresComplete(row.measures)) use[row.key] = { sqft: Number(row.qty) || 0, how: `по замерам: ${historyMeasureCount(row.measures)} ${historyWindowsWord(historyMeasureCount(row.measures))}` };
    else if (row.type === 'quick' && row.usesFilm && /sq ?ft/.test(row.unit)) use[row.key] = { sqft: (Number(row.qty) || 0) * quickFilmAllowanceFactor(), how: `${Number(row.qty || 0)} + ${Math.round((quickFilmAllowanceFactor() - 1) * 100)}% запас` };
  });
  return use;
}
function historySetAddress(oid, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  const address = String(value || '').trim();
  o.address = address; o.addressId = null; o.addressStreet = ''; o.addressCity = ''; o.addressState = ''; o.addressZip = ''; o.addressUnit = '';
  o.distanceSource = ''; o.distanceKm = 0; o.distanceFor = '';
  save(); historyRefresh(oid);
  historyComputeDistance(oid);
}
/** Owner, 2026-12-16: «CA west 615» was counted as 296 miles from the office. The distance is counted only
 *  for an address picked from the suggestions, or typed with its ZIP code. */
function historyAddressReadyForDistance(o, address) {
  if (!address) return false;
  return Boolean(String(o?.addressZip || '').trim() || String(o?.addressStreet || '').trim() || /\b\d{5}(?:-\d{4})?\b/.test(String(address)));
}
/** Owner, 2026-12-16: «адрес умный поиск». The card's address uses the CRM's address search (Google Places
 *  or the free OpenStreetMap lookup). A picked suggestion fills the hidden parts below; they arrive as several
 *  change events in one go, so they are saved once, on the next tick. */
function historyAddressTyped(oid, input) {
  if (String(input?.dataset?.suggestToken || '').startsWith('picked_')) return;
  historySetAddress(oid, input?.value);
}
/** A picked suggestion with no street or ZIP fires no change: save it when the field is left. */
function historyAddressBlur(oid, input) {
  if (!String(input?.dataset?.suggestToken || '').startsWith('picked_')) return;
  const full = String(document.getElementById(`hist-addr-full-${oid}`)?.value || input.value || '').trim();
  if (full && full !== String(getOrder(oid)?.address || '').trim()) historyAddressPartsChanged(oid);
}
function historyAddressPartsChanged(oid) {
  state._historyAddressTimers = state._historyAddressTimers || {};
  clearTimeout(state._historyAddressTimers[oid]);
  state._historyAddressTimers[oid] = setTimeout(() => {
    const o = getOrder(oid);
    if (!historyCardEditable(o)) return;
    const value = key => String(document.getElementById(`hist-addr-${key}-${oid}`)?.value || '').trim();
    const full = value('full') || String(document.getElementById(`hist-addr-${oid}`)?.value || '').trim();
    if (!full) return;
    o.address = full; o.addressId = null;
    o.addressStreet = value('street'); o.addressUnit = value('unit'); o.addressCity = value('city'); o.addressState = value('state'); o.addressZip = value('zip');
    o.distanceSource = ''; o.distanceKm = 0; o.distanceFor = '';
    save(); historyRefresh(oid);
    historyComputeDistance(oid);
  }, 0);
}
function historyAddressFieldHtml(o, address, editable) {
  if (!editable || typeof addressSuggestSearch !== 'function') return `<label class="hist-f">Адрес объекта<input ${editable ? '' : 'disabled'} value="${academyEsc(address)}" placeholder="Улица, город, штат, ZIP" onchange="historySetAddress('${o.id}',this.value)"></label>`;
  const id = `hist-addr-${o.id}`;
  const part = key => `<input type="hidden" id="hist-addr-${key}-${o.id}" onchange="historyAddressPartsChanged('${o.id}')">`;
  return `<div class="hist-f">Адрес объекта
    <div class="addr-autocomplete-wrap" data-hist-address>
      <div class="addr-autocomplete-row">
        <input id="${id}" class="addr-search-input" autocomplete="off" value="${academyEsc(address)}" placeholder="Начните вводить адрес и выберите из подсказок"
          data-street="hist-addr-street-${o.id}" data-unit="hist-addr-unit-${o.id}" data-city="hist-addr-city-${o.id}" data-state="hist-addr-state-${o.id}" data-zip="hist-addr-zip-${o.id}" data-full="hist-addr-full-${o.id}"
          oninput="addressSuggestSearch(this)"
          onkeydown="if(event.key==='Enter'){event.preventDefault(); addressQuickPick('${id}')}"
          onblur="addressSuggestHideLater('${id}');historyAddressBlur('${o.id}',this)"
          onchange="historyAddressTyped('${o.id}',this)">
        <button type="button" class="addr-search-button" onclick="addressQuickPick('${id}')">Найти</button>
      </div>
      <div id="${id}-suggest" class="addr-suggest-box hidden"></div>
      ${['street', 'unit', 'city', 'state', 'zip'].map(part).join('')}<input type="hidden" id="hist-addr-full-${o.id}">
    </div>
  </div>`;
}
/** Owner, 2026-11-30: «при вводе адреса чтобы он сам определял расстояние от нашего офиса Westlake».
 *  Both addresses are geocoded (the CRM's free OpenStreetMap lookup); road distance ≈ straight line × 1.25. */
async function projectGoogleMiles(office, address) {
  if (typeof loadGoogleMapsLibrary !== 'function') return null;
  const ready = await loadGoogleMapsLibrary();
  if (!ready || !window.google?.maps?.DistanceMatrixService) return null;
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(null), 8000);
    try {
      new google.maps.DistanceMatrixService().getDistanceMatrix({
        origins: [office], destinations: [address],
        travelMode: google.maps.TravelMode.DRIVING,
        unitSystem: google.maps.UnitSystem.IMPERIAL,
      }, (response, status) => {
        clearTimeout(timer);
        const meters = status === 'OK' ? response?.rows?.[0]?.elements?.[0]?.distance?.value : null;
        resolve(meters > 0 ? meters / 1609.344 : null);
      });
    } catch (error) { clearTimeout(timer); console.warn('[distance] google', error); resolve(null); }
  });
}
function projectGeodesicMiles(from, to) {
  const rad = deg => deg * Math.PI / 180;
  const dLat = rad(to.lat - from.lat), dLon = rad(to.lon - from.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.sqrt(h));
}
function projectStoreDistance(o, address, office, miles, method) {
  o.distanceKm = Math.round(miles * 1.609344 * 10) / 10;
  o.distanceMiles = Math.round(miles * 10) / 10;
  o.distanceSource = 'auto';
  o.distanceMethod = method;
  o.distanceFor = address;
  o.distanceOffice = office;
}
async function historyComputeDistance(oid) {
  const o = getOrder(oid);
  if (!o || o.distanceSource === 'manual') return;
  const address = orderAddress(o, getClient(o.clientId));
  const office = officeOriginAddress();
  if (!address || !office || !historyAddressReadyForDistance(o, address)) return;
  try {
    const googleMiles = await projectGoogleMiles(office, address);
    if (googleMiles > 0) { projectStoreDistance(o, address, office, googleMiles, 'google'); save(); projectDistanceRefresh(oid); return; }
    if (typeof geocodeAddress !== 'function') return;
    const from = await projectGeocode(office);
    const to = await projectGeocode(address);
    if (!from || !to) { o.distanceSource = 'not_found'; o.distanceFor = address; o.distanceOffice = office; save(); projectDistanceRefresh(oid); return; }
    projectStoreDistance(o, address, office, projectGeodesicMiles(from, to), 'geodesic');
    save(); projectDistanceRefresh(oid);
  } catch (error) { console.warn('[distance]', error); }
}
/** The forbidden Hampshire street is never shown or used as the office origin. */
function officeOriginAddress() {
  const fallback = '5320 Derry Ave Ste N, Agoura Hills, CA 91301';
  const raw = String(db.settings?.officeAddress || '').trim();
  if (!raw || /hampshire/i.test(raw)) return fallback;
  return raw;
}
function officeAddressChanged(value) {
  const next = String(value || '').trim();
  db.settings.officeAddress = !next || /hampshire/i.test(next) ? '5320 Derry Ave Ste N, Agoura Hills, CA 91301' : next;
  save();
  projectDistanceBackfill(true);
}
function projectDistanceBackfill(forceOffice = false) {
  if (!['owner', 'manager'].includes(currentUser()?.role)) return;
  const office = officeOriginAddress();
  if (!office || typeof setTimeout !== 'function') return;
  state._distanceQueue = state._distanceQueue || [];
  (db.orders || []).forEach(o => {
    if (!o || ['cancelled', 'lost'].includes(o.status) || o.distanceSource === 'manual') return;
    const address = orderAddress(o, getClient(o.clientId));
    if (!address || !historyAddressReadyForDistance(o, address)) return;
    const current = o.distanceFor === address && o.distanceOffice === office && ['auto', 'not_found'].includes(o.distanceSource);
    if (!forceOffice && current) return;
    if (!forceOffice && Number(o.distanceKm) > 0 && !o.distanceFor) return;
    if (!state._distanceQueue.includes(o.id)) state._distanceQueue.push(o.id);
  });
  projectDistanceBackfillNext();
}
function projectDistanceBackfillNext() {
  if (state._distanceBusy || !state._distanceQueue?.length) return;
  const id = state._distanceQueue.shift();
  state._distanceBusy = true;
  Promise.resolve(historyComputeDistance(id)).finally(() => {
    state._distanceBusy = false;
    setTimeout(projectDistanceBackfillNext, 400);
  });
}
function projectOneWayMiles(o) {
  if (Number(o?.distanceMiles) > 0) return Number(o.distanceMiles);
  if (Number(o?.travel?.miles) > 0) return Number(o.travel.miles);
  if (Number(o?.distanceKm) > 0) return Number(o.distanceKm) / 1.609344;
  return 0;
}
/** The CRM's free map lookup (OpenStreetMap), then the free Photon lookup when it finds nothing. */
async function projectGeocode(address) {
  const hit = await geocodeAddress(address);
  if (hit && !hit.notFound && Number.isFinite(Number(hit.lat)) && Number.isFinite(Number(hit.lon))) return { lat: Number(hit.lat), lon: Number(hit.lon) };
  try {
    const r = await fetch('https://photon.komoot.io/api/?limit=1&lang=en&q=' + encodeURIComponent(address));
    const [lon, lat] = r.ok ? ((await r.json())?.features?.[0]?.geometry?.coordinates || []) : [];
    if (Number.isFinite(lat) && Number.isFinite(lon)) return { lat, lon };
  } catch (error) { console.warn('[distance] photon', error); }
  return null;
}
function projectDistanceRefresh(oid) {
  if (document.querySelector('.order-workspace-modal-body[data-workspace="quick-project"]')) return refreshQuickProjectEntry(oid);
  if (document.querySelector('.manager-measure-modal')) return;
  if (typeof refreshProjectEstimateWorkspace === 'function' && document.querySelector('[data-workspace="project-estimate"]')) return refreshProjectEstimateWorkspace(oid);
  historyRefresh(oid);
}
/** Counts the distance once per address when a project is opened (new projects from the short form included):
 *  only for an address that can be found (picked or with its ZIP), never over a distance typed by hand. */
function projectEnsureDistance(o) {
  if (!o || !['owner', 'manager'].includes(currentUser()?.role)) return;
  const address = orderAddress(o, getClient(o.clientId));
  if (!address || !historyAddressReadyForDistance(o, address)) return;
  const office = officeOriginAddress();
  if (o.distanceFor === address && (!o.distanceOffice || o.distanceOffice === office) && ['auto', 'not_found', 'manual'].includes(o.distanceSource)) return;
  if (Number(o.distanceKm) > 0 && !o.distanceFor) return;
  state._distanceTried = state._distanceTried || {};
  const key = `${o.id}|${address}|${office}`;
  if (state._distanceTried[key]) return;
  state._distanceTried[key] = true;
  setTimeout(() => historyComputeDistance(o.id), 0);
}
function historySetProjectDate(oid, edge, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || !historyDateInRange(value)) return;
  const iso = value ? new Date(`${value}T12:00:00`).toISOString() : null;
  if (edge === 'start') o.projectStartedAt = iso;
  // A draft keeps its end date apart: the install dates become real only on «Добавить проект».
  // A live project edited from «Редактировать» keeps it apart too: its installation is the funnel's.
  else if (historyIsDraft(o) || historyLiveEdit(o)) o.projectEndedAt = iso;
  else { o.installationDoneAt = iso; o.installationAt = o.installationAt || iso; o.projectEndedAt = iso; }
  projectEstimateMarkChanged(o, `${edge === 'start' ? 'Начало' : 'Конец'} проекта изменён в карточке ввода`);
  save(); historyRefresh(oid);
}
function historySetWindowsFilm(oid, key, catalogId) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  const line = projectLines(o).find(item => item.key === key);
  const film = getCatalogItem(catalogId);
  (line?.windows || []).forEach(win => {
    win.catalogId = film ? film.id : null;
    win.filmType = film ? `${film.brand} · ${film.model}` : '';
    win.filmFrom = film ? 'manual' : '';
  });
  projectEstimateMarkChanged(o, `Плёнка «${line?.name || 'услуга'}»: ${film ? catalogLabel(film) : 'не указана'}`);
  save(); historyRefresh(oid);
}
function historySetPrice(oid, key, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  projectSetLinePrice(oid, key, value, { history: true });
  historyRefresh(oid);
}
function historySetTotal(oid, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  // Owner, 2026-12-18: «пишу сумму проекта — система сама распределяет цену за квадратный фут».
  // Services with prices move by one share (projectSetTotal); services with no price yet share the sum by sq ft.
  const priced = projectTotalAdjustableLines(o).reduce((sum, line) => sum + (Number(line.price) || 0), 0);
  if (priced > 0) projectSetTotal(oid, value, { force: true });
  else historyDistributeTotal(o, value);
  historyRefresh(oid);
}
function historyRemoveLine(oid, type, id) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  const costs = historyServiceCosts(o, `line:${id}`);
  const costNote = costs.length ? ` Её расходы (${fmtMoney(costs.reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0))}) уйдут вместе с ней.` : '';
  if (type === 'quick') {
    if (costs.length && !confirm('Убрать эту услугу из проекта?' + costNote)) return;
    return projectEstimateDeleteQuickLine(oid, id);
  }
  if (!confirm('Убрать эту услугу из проекта?' + costNote)) return;
  o.extraServices = (o.extraServices || []).filter(line => line.id !== id);
  o.extraExpenses = (o.extraExpenses || []).filter(expense => expense.serviceId !== `line:${id}`);
  projectEstimateMarkChanged(o, 'Услуга убрана в карточке ввода');
  save(); historyRefresh(oid);
}
function historySetField(oid, field, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  const draft = historyIsDraft(o);
  if (['workDate', 'paidAt', 'measurementDate'].includes(field) && !historyDateInRange(value)) return;
  if (field === 'workDate') {
    const iso = value ? new Date(`${value}T12:00:00`).toISOString() : null;
    if (!draft) {
      o.installationAt = iso;
      if (CLOSED_PROJECT_STATUSES.includes(o.status) || o.installationDoneAt) o.installationDoneAt = iso;
    }
    projectHistoricalEntryLines(o).forEach(line => { line.startDate = value || ''; line.endDate = value || ''; });
  } else if (field === 'paid') {
    if (draft) o.historyPaid = Math.max(0, Number(value) || 0);
    else o.paid = Math.max(0, Number(value) || 0);
  } else if (field === 'paidAt') {
    if (draft) o.historyPaidDate = value || '';
    else o.paidAt = value ? new Date(`${value}T12:00:00`).toISOString() : null;
  } else if (field === 'measurementDate') {
    // «нужна фактическая дата замера» had no field in this card: a project with a measurer could not be closed.
    o.historicalMeasurementDate = value || null;
  } else if (field === 'managerId' || field === 'measurerId') {
    if (field === 'managerId' && currentUser()?.role !== 'owner') return;
    o[field] = value || null;
  } else if (field === 'notes') {
    o.notes = String(value || '');
  } else return;
  projectEstimateMarkChanged(o, 'Изменено в карточке ввода');
  save(); historyRefresh(oid);
}
function historyToggleInstaller(oid, userId, enabled) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || getUser(userId)?.role !== 'installer') return;
  const set = new Set(o.installerIds || []);
  if (enabled) set.add(userId); else set.delete(userId);
  o.installerIds = [...set];
  projectHistoricalEntryLines(o).forEach(line => {
    const ids = new Set(line.installerIds || []);
    if (enabled) ids.add(userId); else ids.delete(userId);
    line.installerIds = [...ids];
  });
  projectEstimateMarkChanged(o, `${enabled ? 'Добавлен' : 'Убран'} исполнитель: ${getUser(userId)?.name || ''}`);
  save(); historyRefresh(oid);
}
function historyMarkDone(oid) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || CLOSED_PROJECT_STATUSES.includes(o.status) || historyLiveEdit(o)) return;
  const at = o.installationAt || new Date().toISOString();
  o.status = Number(o.paid) >= orderRevenue(o) - 0.005 && orderRevenue(o) > 0 ? 'completed' : 'installation_done';
  o.installationDoneAt = o.installationDoneAt || at;
  o.timeline = o.timeline || [];
  o.timeline.push({ at: new Date().toISOString(), key: o.status, by: state.currentUserId || null, note: 'Отмечен выполненным в карточке ввода' });
  historyIssueFilm(o, projectQuickDateRange(o).endDate);
  save(); historyRefresh(oid);
}
function historyDone() {
  if (state.modal) { closeModal(); return; }
  if (state.view === 'quickEntry') { quickEntryState().openId = ''; render(); return; }
  if (state.plainEditOrderId) {
    state.plainEditOrderId = null;
    if (/\/edit\/?$/.test(location.hash) && history.replaceState) history.replaceState(null, '', `${location.pathname}${location.search}`);
  }
  state.view = 'orders'; state.openOrderId = null; render();
}
function historyOpenFullCard(oid) {
  state.historyFullCard = state.historyFullCard || {};
  state.historyFullCard[oid] = true;
  // The full card is the funnel again: leave the plain edit (and its address) behind.
  if (state.plainEditOrderId === oid) {
    state.plainEditOrderId = null;
    if (/\/edit\/?$/.test(location.hash) && history.replaceState) history.replaceState(null, '', `${location.pathname}${location.search}#/order/${oid}`);
  }
  closeModal();
  state.view = 'orderDetails'; state.openOrderId = oid;
  render();
}
// ---------- «ВЫПОЛНЕННЫЕ ПРОЕКТЫ» = ТА ЖЕ КАРТОЧКА ВВОДА (Owner, 2026-12-01) ----------
// «А где наша карточка ввода выполненных проектов… что-то это не то»: страница раздела
// открывает утверждённую карточку, а не старую длинную форму. Новый проект — черновик
// (в зарплату, склад и аналитику не идёт), «Сохранить как выполненный» закрывает его
// тем же кодом, что и раньше (closeQuickProjectAsCompletedWith).
function historySetClient(oid, field, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || !o.quickEntry) return;
  const client = getClient(o.clientId);
  if (!client) return;
  const text = String(value || '').trim();
  if (field === 'name') client.name = text || 'Новый клиент';
  else if (field === 'phone') { client.phone = text; client.whatsappPhone = text; }
  else if (field === 'firstName' || field === 'lastName' || field === 'companyName') {
    client[field] = text;
    // The list and every report show client.name: keep it the person's (B2C) or the company's (B2B) name.
    client.name = (typeof clientDisplayName === 'function' ? clientDisplayName(client) : [client.firstName, client.lastName].filter(Boolean).join(' ')) || 'Новый клиент';
  } else if (field === 'email') client.email = text;
  else if (field === 'accountType') {
    client.accountType = typeof normalizeAccountType === 'function' ? normalizeAccountType(text) : (text === 'b2b' ? 'b2b' : 'b2c');
    client.type = client.accountType === 'b2b' ? 'commercial' : 'residential';
    client.name = (typeof clientDisplayName === 'function' ? clientDisplayName(client) : client.name) || 'Новый клиент';
  } else if (field === 'source') { client.source = text || 'direct'; o.source = client.source; }
  else return;
  save();
  if (['accountType'].includes(field)) historyRefresh(oid);
}
/** Тип недвижимости проекта: жилой или коммерческий (order.siteType, как в обычной карточке). */
function historySetSiteType(oid, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  const site = String(value || '').trim().toUpperCase();
  if (!['RESIDENTIAL', 'COMMERCIAL'].includes(site)) return;
  o.siteType = site;
  save();
}
function historySourceOptions() {
  return ['direct', 'ad', 'google', 'facebook', 'instagram', 'yelp', 'referral', 'repeat', 'other'];
}
function historyCreateProject() {
  if (!quickEntryCanUse()) return;
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  const client = {
    id: 'c' + uid(), name: 'Новый клиент', phone: '', email: '', address: '', whatsappPhone: '',
    accountType: 'b2c', type: 'residential', relationshipType: 'one_time',
    preferredChannel: 'phone', preferredLanguage: 'en', smsConsent: false, emailOptOut: false, whatsappConsent: false,
    source: 'direct', primaryAddressId: null, addresses: [],
    addressStreet: '', addressUnit: '', addressCity: '', addressState: 'CA', addressZip: '',
    referralCode: 'CLI-' + Math.floor(Math.random() * 9000 + 1000), referredBy: null, createdAt: now, quickEntry: true,
  };
  db.clients.push(client);
  const o = quickEntryNewOrder({ site: 'RESIDENTIAL', source: 'direct', complexity: 'standard' }, client, null, { managerId: state.currentUserId, date: today, measurementDate: null });
  db.orders.push(o);
  save();
  const s = quickEntryState();
  s.openId = o.id;
  s.notice = '';
  state.historyLegacyForm = false;
  render();
}
function historySectionOpen(oid) {
  const s = quickEntryState();
  s.openId = s.openId === oid ? '' : oid;
  s.notice = '';
  state.historyLegacyForm = false;
  render();
}
/** «Добавить проект» of the owner. The server closes only a draft it already holds and may refuse the
 *  close: so the draft is saved and confirmed first, then the close, and a refused close puts the
 *  saved draft back (the same order as the old long form, #587). Returns true once the server took it. */
async function historyCloseDraft(oid) {
  const o = getOrder(oid);
  if (!historyIsDraft(o) || currentUser()?.role !== 'owner') return false;
  if (typeof projectQuickFillLineDates === 'function') projectQuickFillLineDates(o);
  const issues = projectQuickCompletionIssues(o);
  if (issues.length) { alert('Чтобы добавить проект, заполните: ' + issues.join(', ') + '.'); return false; }
  const revenue = orderRevenue(o);
  const requestedPaid = Math.min(revenue, historyDraftPaid(o));
  const range = projectQuickDateRange(o);
  const paidDate = historyDraftPaidDate(o) || range.endDate;
  const method = document.getElementById('hist-close-method-' + oid)?.value || 'zelle';
  const accountId = document.getElementById('hist-close-account-' + oid)?.value || null;
  if (requestedPaid > 0 && !accountId) { alert('Выберите, куда пришли деньги.'); return false; }
  if (!confirm(`Добавить ${o.number}? Оплачено ${fmtMoney(requestedPaid)} из ${fmtMoney(revenue)}${requestedPaid < revenue - 0.5 ? ` — останется долг ${fmtMoney(revenue - requestedPaid)}` : ''}. Проект попадёт в зарплату, склад, расходы и отчёты.`)) return false;
  const cloud = typeof cloudReady !== 'undefined' && cloudReady && typeof cloudPersistConfirmed === 'function';
  const s = quickEntryState();
  s.committing = true;
  try {
    save();
    if (cloud && !await cloudPersistConfirmed()) { alert('Черновик ещё не сохранён на сервере, проект не добавлен. Когда вверху появится «Сохранено», нажмите «Добавить проект» ещё раз.'); return false; }
    // A revision conflict may replace db with a merged copy: close the project as it is now.
    const current = getOrder(oid);
    if (!historyIsDraft(current)) return false;
    const persistedDraft = cloud && typeof cloneCloudWorkspaceValue === 'function' ? cloneCloudWorkspaceValue(cloudBaseSnapshot?.orders?.find(item => item.id === oid) || null) : null;
    // The paid amount typed in the draft is what was paid: an older stray o.paid must not add to it.
    if (current.historyPaid !== undefined && !orderPayments(current).length) current.paid = 0;
    if (!current.installationDoneAt && current.projectEndedAt) current.installationDoneAt = current.projectEndedAt;
    closeQuickProjectAsCompletedWith(current, { requestedPaid, paidDate, method, accountId, confirmed: true });
    if (cloud && !await cloudPersistConfirmed()) {
      if (persistedDraft) {
        const index = db.orders.findIndex(item => item.id === oid);
        if (index >= 0) db.orders[index] = persistedDraft; else db.orders.push(persistedDraft);
        save();
      }
      alert(`Сервер не принял ${current.number}: проект остался черновиком, ничего не посчитано. Проверьте карточку и нажмите «Добавить проект» ещё раз.`);
      historyRefresh(oid);
      return false;
    }
    // Taken by the server: now its film leaves the warehouse. A revision conflict during the
    // confirmation can replace db with a merged copy, so take the order from db again.
    const closed = getOrder(oid);
    if (closed && historyIssueFilm(closed, range.endDate)) save();
    return true;
  } finally {
    s.committing = false;
  }
}
/** Owner, 2026-12-02: «ты снова убрал возможность удалять проект… я просил повесить кнопку „удалить проект“».
 *  The new list (2026-12-01) kept ✕ only on empty drafts and the entry card had no delete at all.
 *  Every row and the card carry it again, for the owner: an empty draft is removed outright,
 *  any other project goes to the archive (nothing is erased, «Архив» restores it). */
function historyDeleteProject(oid) {
  const o = getOrder(oid);
  if (!o || currentUser()?.role !== 'owner') return;
  if (o.quickEntryDraft && !o.quickProjectImportedCompleted && !projectHistoricalEntryLines(o).length && orderRevenue(o) <= 0) { historyDeleteEmptyDraft(oid); return; }
  openArchiveProjectModal(o.id);
}
function historyDeleteEmptyDraft(oid) {
  const o = getOrder(oid);
  if (!o || !o.quickEntryDraft || o.quickProjectImportedCompleted || !quickEntryCanUse()) return;
  if (projectHistoricalEntryLines(o).length || orderRevenue(o) > 0) { quickEntryRemove(oid); return; }
  if (!confirm(`Удалить пустой черновик ${o.number}?`)) return;
  db.orders = db.orders.filter(order => order.id !== oid);
  const client = getClient(o.clientId);
  if (client?.quickEntry && !db.orders.some(order => order.clientId === client.id)) db.clients = db.clients.filter(c => c.id !== client.id);
  const s = quickEntryState();
  if (s.openId === oid) s.openId = '';
  save(); render();
}
/** Раздел «Выполненные проекты»: кнопка нового проекта, открытая карточка, черновики и проекты месяца. */
function renderQuickEntry() {
  if (!quickEntryCanUse()) return '<div class="card">Доступ только владельцу и менеджерам</div>';
  const s = quickEntryState();
  const months = []; for (let i = 0; i < 12; i++) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(quickEntryMonthKey(d)); }
  const open = s.openId ? getOrder(s.openId) : null;
  if (s.openId && !open) s.openId = '';
  // Drafts a manager handed over come first: they only wait for the owner's «Добавить проект».
  // Owner, 2026-12-16: a draft the manager handed over sits in its own list «Внести расходы» —
  // the owner adds what the manager could not know (costs, payment) and presses «Добавить проект».
  const allDrafts = quickEntryDraftOrders();
  const submitted = allDrafts.filter(o => o.historySubmittedAt).sort((a, b) => String(b.historySubmittedAt).localeCompare(String(a.historySubmittedAt)));
  const drafts = allDrafts.filter(o => !o.historySubmittedAt);
  const isOwner = currentUser()?.role === 'owner';
  const orders = quickEntryOrders(s.month).filter(o => orderUserCanSeeMoney(o, currentUser()));
  const row = (o, draft) => {
    const c = getClient(o.clientId);
    const lines = projectHistoricalEntryLines(o);
    const label = lines.length ? lines.map(l => l.label).filter(Boolean).join(', ') : (typeof orderServiceSummaryLabel === 'function' ? orderServiceSummaryLabel(o) : '');
    const range = projectQuickDateRange(o);
    const when = range.startDate ? fmtDate(range.startDate) + (range.endDate && range.endDate !== range.startDate ? ' → ' + fmtDate(range.endDate) : '') : fmtDate(o.installationDoneAt || o.installationAt || o.createdAt);
    const debt = Math.max(0, orderRevenue(o) - (Number(o.paid) || 0));
    const empty = draft && !lines.length && orderRevenue(o) <= 0;
    return `<div class="hist-list-row ${s.openId === o.id ? 'is-open' : ''}" onclick="historySectionOpen('${o.id}')">
      <span class="hist-list-when">${academyEsc(when)}</span>
      <span class="hist-list-who"><b>${academyEsc(c?.name || 'Без клиента')}</b><small>${academyEsc(o.number || '')}${label ? ' · ' + academyEsc(label) : ''}</small></span>
      <span class="hist-list-sum"><b>${fmtMoney(orderRevenue(o))}</b>${debt > 0.5 ? `<small class="hist-warn">долг ${fmtMoney(debt)}</small>` : ''}</span>
      <span class="hist-list-tag ${draft ? (o.historySubmittedAt ? (isOwner ? 'costs' : 'wait') : 'draft') : ''}">${draft ? (o.historySubmittedAt ? (isOwner ? 'внести расходы' : 'у владельца') : 'черновик') : (o._importSource === 'wiz' ? 'TintWiz' : 'выполнен')}</span>
      ${currentUser()?.role === 'owner' ? `<button type="button" class="hist-link hist-danger" title="${empty ? 'Удалить пустой черновик' : 'Удалить проект в архив'}" aria-label="Удалить проект ${academyEsc(o.number || '')}" onclick="event.stopPropagation();historyDeleteProject('${o.id}')">${empty ? '✕' : '🗑'}</button>` : '<span></span>'}
    </div>`;
  };
  return `<div class="qe hist-section">
    <div class="qe-top">
      <div><span class="qe-kicker">Выполненные проекты</span><h2 class="qe-title">Карточка ввода выполненного проекта</h2><div class="qe-muted">Задним числом, из TintWiz или уже сделанный: без этапов, клиенту ничего не уходит. Данные идут в зарплату, склад и аналитику.</div></div>
      <button type="button" class="btn-primary" onclick="historyCreateProject()">+ Новый выполненный проект</button>
    </div>
    ${s.notice && !open ? `<div class="qe-notice" data-hist-notice>✓ ${academyEsc(s.notice)}</div>` : ''}
    ${open ? `<div class="order-workspace-modal-body hist-page hist-inline" data-workspace="quick-project">${renderHistoryEntryCard(open)}</div>` : ''}
    ${historyStatsHtml(s.month, allDrafts)}
    ${submitted.length ? `<section class="card hist-list hist-costs-list" data-hist-costs-list><div class="hist-list-head"><b>${isOwner ? 'Внести расходы' : 'Переданы владельцу'} · ${submitted.length}</b><span class="qe-muted">${isOwner ? 'менеджер заполнил проект — впишите расходы и нажмите «Добавить проект»' : 'владелец впишет расходы и добавит проект в учёт'}</span></div>${submitted.map(o => row(o, true)).join('')}</section>` : ''}
    ${drafts.length ? `<section class="card hist-list"><div class="hist-list-head"><b>Черновики · ${drafts.length}</b><span class="qe-muted">в зарплату и отчёты не входят, пока не нажато «Добавить проект»</span></div>${drafts.map(o => row(o, true)).join('')}</section>` : ''}
    <section class="card hist-list">
      <div class="hist-list-head"><b>${quickEntryMonthLabel(s.month)} · ${orders.length} ${projectPlural(orders.length, 'проект', 'проекта', 'проектов')}</b>
        <label class="qe-month">Месяц<select onchange="quickEntryState().month=this.value;render()">${months.map(m => `<option value="${m}" ${m === s.month ? 'selected' : ''}>${academyEsc(quickEntryMonthLabel(m))}</option>`).join('')}</select></label></div>
      ${orders.map(o => row(o, false)).join('') || `<div class="qe-muted" style="padding:14px 4px">За ${quickEntryMonthLabel(s.month).toLowerCase()} выполненных проектов нет.</div>`}
    </section>
  </div>`;
}
// ---------- РАСХОДЫ У КАЖДОЙ УСЛУГИ (Owner, 2026-12-16) ----------
// «Мы выбираем услугу, и там пишется „без плёнки". У каждой услуги есть свой расход: у блока питания —
// закупка, у плёнки — плёнка, а возможности ввести расходы нет… Мы должны учесть все затраты по каждой услуге».
// A service's own cost is an ordinary direct expense of the project tied to that service (serviceId is the
// service's key, the same one the server checks), so cost, margin and reports count it with no second formula.
// Gas, rent and consumables stay project-wide: they have their own formula.
function historyServiceCostTypes() {
  return historyExpenseTypes().filter(type => type !== 'labor');
}
function historyIsDraft(o) {
  return !!(o && o.quickEntry && o.quickEntryDraft && !o.quickProjectImportedCompleted && !CLOSED_PROJECT_STATUSES.includes(o.status));
}
// A draft keeps what was paid and when in its own fields: the server keeps a draft's paid / paidAt /
// installation dates as they were until the owner closes it (service-solutions.ts), so a draft that
// wrote them lost them on reload. «Добавить проект» turns them into the real payment and dates.
function historyDraftPaid(o) {
  return Math.max(0, Number(o?.historyPaid !== undefined ? o.historyPaid : o?.paid) || 0);
}
function historyDraftPaidDate(o) {
  return o?.historyPaidDate || historyDateValue(o?.paidAt);
}
function historyServiceCostId(row) {
  // Quick rows and ordinary extra-service rows ('other') are extra services: the server keys them line:<id>.
  if ((row?.type === 'quick' || row?.type === 'other') && row.id) return `line:${row.id}`;
  return String(row?.groupId || '');
}
/** The service keys the server accepts on an expense (project-direct-expenses.ts). */
function historyKnownServiceIds(o) {
  const ids = new Set((o?.extraServices || []).map(line => `line:${line.id}`));
  (o?.measurements?.rooms || []).forEach(room => (room.windows || []).forEach(win => {
    ids.add(win.offeringId ? `offering:${win.offeringId}` : `direction:${win.measureScope || o.serviceType || 'solar_film'}`);
  }));
  return ids;
}
function historyServiceCosts(o, serviceId) {
  return (o?.extraExpenses || []).filter(expense => serviceId && expense.serviceId === serviceId && !expense.stageDerived);
}
function historyServiceCostLabel(type) {
  if (type === 'labor') return 'Оплата исполнителю';
  return type === 'material_purchase' ? 'Закупка материала' : projectEstimateExpenseLabel(type);
}
function historyServiceCostEditable(o) {
  return historyCardEditable(o) && (currentUser()?.role === 'owner' || o.managerId === state.currentUserId || historyIsDraft(o));
}
function historyNewServiceCost(o, serviceId, type, extra = {}) {
  o.extraExpenses = o.extraExpenses || [];
  const expense = { id: uid(), type, label: historyServiceCostLabel(type), amount: 0, projectDirect: true, serviceId, createdAt: new Date().toISOString(), ...extra };
  // The older rule «у каждой услуги нужен исполнитель» accepts a hired specialist written on the line.
  if (serviceId.startsWith('line:')) expense.lineId = serviceId.slice(5);
  o.extraExpenses.push(expense);
  return expense;
}
function historyAddServiceCost(oid, serviceId, type = 'material_purchase') {
  const o = getOrder(oid);
  if (!historyServiceCostEditable(o) || !historyKnownServiceIds(o).has(serviceId)) return;
  historyNewServiceCost(o, serviceId, historyServiceCostTypes().includes(type) ? type : 'other');
  projectEstimateMarkChanged(o, 'Добавлен расход услуги');
  save(); historyRefresh(oid);
}
/** The «Закупка» field of a service without film: creates, changes or (at 0) removes its purchase. */
function historyUpdateServiceCost(oid, expenseId, field, value) {
  const o = getOrder(oid);
  const expense = (o?.extraExpenses || []).find(item => item.id === expenseId);
  if (!historyServiceCostEditable(o) || !expense || expense.stageDerived) return;
  if (field === 'amount') expense.amount = Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
  else if (field === 'type' && historyExpenseTypes().includes(value) && value !== 'labor' && !historyIsLabor(expense)) {
    const keepLabel = expense.label && expense.label !== historyServiceCostLabel(expense.type);
    expense.type = value;
    if (!keepLabel) expense.label = historyServiceCostLabel(value);
  } else if (field === 'label') expense.label = String(value || '').trim() || historyServiceCostLabel(expense.type);
  else return;
  // A cost whose service is gone stays a cost of the project (the server refuses a dead link).
  if (expense.serviceId && !historyKnownServiceIds(o).has(expense.serviceId)) { delete expense.serviceId; delete expense.lineId; }
  projectEstimateMarkChanged(o, 'Изменён расход услуги');
  save(); historyRefresh(oid);
}
function historyDeleteServiceCost(oid, expenseId) {
  const o = getOrder(oid);
  if (!historyServiceCostEditable(o)) return;
  o.extraExpenses = (o.extraExpenses || []).filter(item => item.id !== expenseId);
  projectEstimateMarkChanged(o, 'Удалён расход услуги');
  save(); historyRefresh(oid);
}
/** What a service's film costs at the warehouse purchase price (≈: the write-off happens on «Добавить проект»). */
function historyRowFilmCost(o, row, use) {
  const sqft = Number(use?.sqft) || 0;
  if (!row?.catalogId || sqft <= 0 || typeof warehouseCatalogCostPerSqft !== 'function') return 0;
  return sqft * (Number(warehouseCatalogCostPerSqft(row.catalogId, o?.quickEntry === true)) || 0);
}
// ---------- ВСЕ РАСХОДЫ ВНИЗУ КАРТОЧКИ (Owner, 2026-12-18) ----------
// «Расход должен быть в самом низу: кнопка „Добавить расход", а дальше из списка — какой расход, и комментарий
// к нему. Плёнку мы не указываем: при внесении замеров система сама считает расход по проекту, а цена плёнки
// берётся со склада». One list for the whole project: the film and the consumables count themselves, every other
// cost is a row picked from the list, with a comment and, when the project has several services, its service.
function historyExpenseTypes() {
  return ['material_purchase', 'gas', 'electric', 'subcontractor', 'labor', 'helper', 'delivery', 'tools', 'rental', 'permit', 'other'];
}
function historyExpenseServices(o, rows) {
  const known = historyKnownServiceIds(o);
  const seen = new Set();
  return (rows || historyRows(o)).map(row => ({ id: historyServiceCostId(row), name: row.name || 'Услуга' }))
    .filter(item => item.id && known.has(item.id) && !seen.has(item.id) && seen.add(item.id));
}
function historyAddExpense(oid) {
  const o = getOrder(oid);
  if (!historyServiceCostEditable(o)) return;
  const services = historyExpenseServices(o);
  const serviceId = services.length === 1 ? services[0].id : '';
  if (serviceId) historyNewServiceCost(o, serviceId, 'material_purchase');
  else {
    o.extraExpenses = o.extraExpenses || [];
    o.extraExpenses.push({ id: uid(), type: 'material_purchase', label: historyServiceCostLabel('material_purchase'), amount: 0, projectDirect: true, createdAt: new Date().toISOString() });
  }
  projectEstimateMarkChanged(o, 'Добавлен расход');
  save(); historyRefresh(oid);
}
/** Picking «Оплата исполнителю» turns the row into a payment (who, for what, rate); picking anything else turns it back. */
function historySetExpenseType(oid, expenseId, type) {
  const o = getOrder(oid);
  const expense = (o?.extraExpenses || []).find(item => item.id === expenseId);
  if (!historyServiceCostEditable(o) || !expense || expense.stageDerived || !historyExpenseTypes().includes(type) || expense.type === type) return;
  const comment = historyIsLabor(expense) ? String(expense.workLabel || '').trim() : (expense.label && expense.label !== historyServiceCostLabel(expense.type) ? expense.label : '');
  if (type === 'labor') {
    Object.assign(expense, { type, workLabel: comment, performerKind: 'freelance', performerName: '', laborUnit: 'fixed', laborRate: Number(expense.amount) || 0, laborQty: 1 });
    expense.label = `Оплата: ${historyLaborWho(expense)}${comment ? ' — ' + comment : ''}`;
  } else {
    ['workLabel', 'performerKind', 'performerName', 'laborUnit', 'laborRate', 'laborQty'].forEach(key => delete expense[key]);
    expense.type = type;
    expense.label = comment || historyServiceCostLabel(type);
  }
  projectEstimateMarkChanged(o, 'Изменён расход');
  save(); historyRefresh(oid);
}
/** «К услуге»: a cost of one service counts in that service's profit; «Весь проект» leaves it to the whole site. */
function historySetExpenseService(oid, expenseId, serviceId) {
  const o = getOrder(oid);
  const expense = (o?.extraExpenses || []).find(item => item.id === expenseId);
  if (!historyServiceCostEditable(o) || !expense || expense.stageDerived) return;
  if (serviceId && !historyKnownServiceIds(o).has(serviceId)) return;
  delete expense.serviceId; delete expense.lineId;
  if (serviceId) {
    expense.serviceId = serviceId;
    if (serviceId.startsWith('line:')) expense.lineId = serviceId.slice(5);
  }
  projectEstimateMarkChanged(o, 'Изменена услуга расхода');
  save(); historyRefresh(oid);
}
function historyExpenseRowHtml(o, expense, services, editable) {
  const dis = editable ? '' : 'disabled';
  const typeSelect = `<label class="hist-f">Расход<select ${dis} onchange="historySetExpenseType('${o.id}','${expense.id}',this.value)">${historyExpenseTypes().map(type => `<option value="${type}" ${expense.type === type ? 'selected' : ''}>${academyEsc(historyServiceCostLabel(type))}</option>`).join('')}${historyExpenseTypes().includes(expense.type) ? '' : `<option selected>${academyEsc(projectEstimateExpenseLabel(expense.type))}</option>`}</select></label>`;
  const serviceSelect = services.length > 1 || (expense.serviceId && !services.some(item => item.id === expense.serviceId))
    ? `<label class="hist-f">К услуге<select ${dis} onchange="historySetExpenseService('${o.id}','${expense.id}',this.value)"><option value="">Весь проект</option>${services.map(item => `<option value="${academyEsc(item.id)}" ${expense.serviceId === item.id ? 'selected' : ''}>${academyEsc(item.name)}</option>`).join('')}</select></label>` : '';
  const remove = editable ? `<button type="button" class="hist-link hist-danger hist-x" aria-label="Удалить расход" onclick="historyDeleteServiceCost('${o.id}','${expense.id}')">✕</button>` : '<span></span>';
  if (historyIsLabor(expense)) return `<div class="hist-exp-item" data-hist-expense="${academyEsc(expense.id)}"><div class="hist-exp hist-exp-labor">${typeSelect}${serviceSelect}</div>${historyLaborRowHtml(o, expense, editable)}</div>`;
  const comment = expense.label && expense.label !== historyServiceCostLabel(expense.type) ? expense.label : '';
  return `<div class="hist-exp-item" data-hist-expense="${academyEsc(expense.id)}"><div class="hist-exp ${serviceSelect ? 'with-service' : ''}">
      ${typeSelect}
      <label class="hist-f">Комментарий<input ${dis} value="${academyEsc(comment)}" placeholder="например, блок питания 24V" onchange="historyUpdateServiceCost('${o.id}','${expense.id}','label',this.value)"></label>
      ${serviceSelect}
      <label class="hist-f">Сумма, $<input ${dis} type="number" min="0" step="0.01" value="${Number(expense.amount || 0)}" onchange="historyUpdateServiceCost('${o.id}','${expense.id}','amount',this.value)"></label>
      ${remove}
    </div></div>`;
}
/** The film each service takes, at the warehouse price: counted by itself from the measures, never typed. */
function historyFilmCostLinesHtml(o, rows, filmUse, owner) {
  return rows.filter(row => row.catalogId && Number(filmUse[row.key]?.sqft) > 0).map(row => {
    const use = filmUse[row.key];
    const cost = historyRowFilmCost(o, row, use);
    const film = historyFilmName(row.catalogId);
    const priced = cost > 0 ? (owner ? `<b>${fmtMoney(cost)}</b>` : '') : '<span class="hist-warn">цена появится после прихода плёнки на склад</span>';
    return `<div class="hist-auto" data-hist-film-cost="${academyEsc(row.key)}"><span>Плёнка · ${academyEsc(row.name || 'Услуга')} · ${academyEsc(film)} · ${Number(use.sqft).toFixed(0)} sq ft ${academyEsc(use.how ? '(' + use.how + ')' : '')}</span>${priced}</div>`;
  }).join('');
}
function historyExpensesSectionHtml(o, rows, filmUse, number) {
  const editable = historyServiceCostEditable(o);
  if (editable) historyLoadContractors();
  const owner = currentUser()?.role === 'owner';
  const services = historyExpenseServices(o, rows);
  const film = historyFilmCostLinesHtml(o, rows, filmUse, owner);
  const filmTotal = rows.reduce((sum, row) => sum + historyRowFilmCost(o, row, filmUse[row.key]), 0);
  const supplies = rows.map(row => {
    const html = historySuppliesHtml(o, row, editable);
    return html && rows.length > 1 ? html.replace('Расходники со склада', `Расходники со склада · ${academyEsc(row.name || 'Услуга')}`) : html;
  }).join('');
  const supplyTotal = rows.reduce((sum, row) => sum + historyRowSupplyCost(o, row), 0);
  const manual = (o.extraExpenses || []).filter(expense => !expense.stageDerived);
  const manualTotal = manual.reduce((sum, expense) => sum + (Number(expense.amount) || 0), 0);
  const total = filmTotal + supplyTotal + manualTotal;
  return `<section class="hist-sec hist-expenses" data-hist-expenses>
      <h4><span class="hist-num">${number}</span>Расходы${owner && total > 0 ? `<span class="hist-sec-sum">${fmtMoney(total)}</span>` : ''}</h4>
      ${film ? `<div class="hist-auto-list">${film}<small class="hist-muted">Плёнку не вписываем: расход считается сам по замерам, цена — со склада. Не хватает на складе — уведомление владельцу, проект это не держит.</small></div>` : ''}
      ${supplies}
      ${manual.map(expense => historyExpenseRowHtml(o, expense, services, editable)).join('') || (film || supplies ? '' : '<div class="hist-empty">Расходов пока нет.</div>')}
      ${editable ? '<button type="button" class="hist-add" data-hist-add-expense onclick="historyAddExpense(\'' + o.id + '\')">+ Добавить расход</button>' : ''}
      ${editable ? historyHiredNamesDatalist() : ''}
    </section>`;
}

// ---------- «ДОБАВИТЬ ПРОЕКТ» В КОНЦЕ КАРТОЧКИ ВВОДА (Owner, 2026-12-16) ----------
// «Я ввожу данные, а дальше что? После ввода нужна кнопка „добавить проект", чтобы всё посчиталось —
// это ведь раздел ввода». The owner's press closes the draft (closeQuickProjectAsCompletedWith): payroll,
// warehouse, costs and reports. The server lets only the owner close a project with money, so a
// manager's press hands the filled card to the owner, who confirms it with the same button.
/** Owner, 2026-12-16: «те данные, которые менеджер не может внести… мне как владельцу приходят уведомления,
 *  и эти заказы встают в отдельную категорию — внести расходы». One notice per owner and handover. */
function historyNotifyOwners(o) {
  if (!o || !Array.isArray(db.notifications)) return 0;
  const client = getClient(o.clientId);
  const who = getUser(o.historySubmittedBy)?.name || 'Менеджер';
  const owners = (db.users || []).filter(user => user.role === 'owner' && user.active !== false && user.id !== state.currentUserId);
  owners.forEach(user => db.notifications.push({
    id: uid(), userId: user.id, kind: 'history_costs', orderId: o.id,
    title: `Внести расходы: ${o.number || ''}`.trim(),
    body: `${who} заполнил выполненный проект${client?.name ? ' · ' + client.name : ''}. Впишите расходы и нажмите «Добавить проект».`,
    link: `#/order/${o.id}`, readAt: null, createdAt: new Date().toISOString(),
  }));
  return owners.length;
}
async function historyAddProject(oid) {
  const o = getOrder(oid);
  if (!historyIsDraft(o) || !historyCardEditable(o)) return;
  const s = quickEntryState();
  if (s.committing) return;
  if (currentUser()?.role === 'owner') {
    if (!await historyCloseDraft(oid)) return;
    const done = getOrder(oid);
    if (!done?.quickProjectImportedCompleted) return;
    s.notice = `${done.number} добавлен: учтён в зарплате, складе, расходах и отчётах.`;
  } else {
    if (typeof projectQuickFillLineDates === 'function') projectQuickFillLineDates(o);
    const issues = projectQuickCompletionIssues(o);
    if (issues.length) { alert('Чтобы добавить проект, заполните: ' + issues.join(', ') + '.'); return; }
    o.historySubmittedAt = new Date().toISOString();
    o.historySubmittedBy = state.currentUserId || null;
    o.timeline = o.timeline || [];
    o.timeline.push({ at: o.historySubmittedAt, key: 'history_submitted', by: state.currentUserId || null, note: 'Выполненный проект заполнен и передан владельцу на подтверждение' });
    historyNotifyOwners(o);
    const shortages = historyFilmShortageList(o);
    if (shortages.length && historyNotifyFilmShortage(o, shortages)) o._historyShortageNotifiedAt = o.historySubmittedAt;
    save();
    s.notice = `${o.number} передан владельцу. После его подтверждения проект попадёт в зарплату, склад и отчёты.`;
  }
  if (s.openId === oid) s.openId = '';
  if (state.modal) closeModal();
  if (state.view !== 'quickEntry') alert(s.notice);
  render();
}
/** Owner, 2026-12-16: «имя, фамилия, электронная почта, номер телефона… клиент B2B, B2C… откуда пришёл»
 *  and the property type. The same client fields as the client card, written straight to the client. */
function historyClientFieldsHtml(o, client) {
  const b2b = (typeof clientAccountType === 'function' ? clientAccountType(client) : client?.accountType) === 'b2b';
  const named = client?.name === 'Новый клиент' ? { firstName: '', lastName: '' } : (typeof splitClientName === 'function' ? splitClientName(client?.name) : { firstName: client?.name || '', lastName: '' });
  const first = client?.firstName !== undefined && client?.firstName !== '' ? client.firstName : (client?.lastName ? '' : named.firstName);
  const last = client?.lastName !== undefined && client?.lastName !== '' ? client.lastName : (client?.firstName ? '' : named.lastName);
  const site = (typeof orderSiteType === 'function' ? orderSiteType(o) : o.siteType) || (b2b ? 'COMMERCIAL' : 'RESIDENTIAL');
  const source = String(client?.source || o.source || 'direct');
  const sourceLabel = value => typeof sourceDisplayLabel === 'function' ? sourceDisplayLabel(value) : value;
  const sources = historySourceOptions().includes(source) ? historySourceOptions() : [...historySourceOptions(), source];
  return `<div class="hist-client" data-hist-client>
      <div class="hist-g2">
        <label class="hist-f">Имя<input value="${academyEsc(first)}" placeholder="Имя" onchange="historySetClient('${o.id}','firstName',this.value)"></label>
        <label class="hist-f">Фамилия<input value="${academyEsc(last)}" placeholder="Фамилия" onchange="historySetClient('${o.id}','lastName',this.value)"></label>
      </div>
      <div class="hist-g2">
        <label class="hist-f">Email<input type="email" value="${academyEsc(client?.email || '')}" placeholder="name@mail.com" onchange="historySetClient('${o.id}','email',this.value)"></label>
        <label class="hist-f">Телефон<input type="tel" value="${academyEsc(client?.phone || '')}" placeholder="+1 …" onchange="historySetClient('${o.id}','phone',this.value)"></label>
      </div>
      <div class="hist-g3">
        <label class="hist-f">Клиент<select onchange="historySetClient('${o.id}','accountType',this.value)"><option value="b2c" ${b2b ? '' : 'selected'}>B2C · частный</option><option value="b2b" ${b2b ? 'selected' : ''}>B2B · компания</option></select></label>
        <label class="hist-f">Тип недвижимости<select onchange="historySetSiteType('${o.id}',this.value)"><option value="RESIDENTIAL" ${site === 'RESIDENTIAL' ? 'selected' : ''}>🏠 Жилой</option><option value="COMMERCIAL" ${site === 'COMMERCIAL' ? 'selected' : ''}>🏢 Коммерческий</option></select></label>
        <label class="hist-f">Откуда пришёл<select onchange="historySetClient('${o.id}','source',this.value)">${sources.map(value => `<option value="${academyEsc(value)}" ${value === source ? 'selected' : ''}>${academyEsc(sourceLabel(value))}</option>`).join('')}</select></label>
      </div>
      ${b2b ? `<label class="hist-f">Компания<input value="${academyEsc(client?.companyName || '')}" placeholder="Название компании" onchange="historySetClient('${o.id}','companyName',this.value)"></label>` : ''}
    </div>`;
}
function renderHistoryEntryCard(o) {
  const owner = currentUser()?.role === 'owner';
  const client = getClient(o.clientId);
  const editable = historyCardEditable(o);
  const dis = editable ? '' : 'disabled';
  const rows = historyRows(o);
  const filmUse = historyFilmUse(o, rows);
  const revenue = orderRevenue(o);
  const installers = usersByRole('installer');
  const managers = db.users.filter(user => user.active !== false && ['manager', 'owner'].includes(user.role));
  const measurers = db.users.filter(user => user.active !== false && (['measurer', 'owner'].includes(user.role) || (typeof userHasRole === 'function' && userHasRole(user, 'measurer'))));
  const closed = CLOSED_PROJECT_STATUSES.includes(o.status) || o.quickProjectImportedCompleted;
  const address = orderAddress(o, client);
  const serviceDates = rows.map(row => row.date).filter(Boolean).sort();
  const startDate = historyDateValue(o.projectStartedAt) || serviceDates[0] || '';
  const endDate = historyDateValue(o.installationDoneAt || o.projectEndedAt) || serviceDates[serviceDates.length - 1] || '';
  const miles = typeof projectOneWayMiles === 'function' ? projectOneWayMiles(o) : (Number(o.distanceKm) > 0 ? Number(o.distanceKm) / 1.609 : 0);
  const distanceReady = historyAddressReadyForDistance(o, address);
  if (editable) { projectEnsureDistance(o); historyLoadContractors(); globalThis.__histOpenId = o.id; }
  const distanceLine = address && !distanceReady ? '<span class="hist-warn">Выберите адрес из подсказок или впишите его с ZIP — тогда расстояние от офиса посчитается само.</span>'
    : o.distanceSource === 'not_found' ? '<span class="hist-warn">Адрес не найден на карте — проверьте написание.</span>'
    : miles > 0 && (!o.distanceFor || o.distanceFor === address) ? `<span class="hist-ok">от офиса ${academyEsc(officeOriginAddress())}: ${miles.toFixed(0)} миль · ~${Math.max(5, Math.round(miles / 40 * 60))} мин${o.distanceSource === 'auto' ? ' — посчитано само' : ''}</span>`
    : address ? `<button type="button" class="hist-link" onclick="historyComputeDistance('${o.id}')">Посчитать расстояние от офиса</button>` : '';
  const directionTitle = type => { const info = primaryServiceInfo(type); return info ? info.title : '—'; };
  const crew = row => {
    const plan = (o.serviceSchedules || []).find(item => item.id === row.groupId);
    const hired = plan?.hiredNames || [];
    const trade = state.contractorTradeFilter || 'all';
    const contractors = historyServiceProviders().filter(person => trade === 'all' || (person.trades || []).includes(trade));
    return `<div class="hist-f" data-hist-crew-own>Кто делал эту услугу<div class="hist-chips">${installers.length ? installers.map(user => {
      const on = (row.installerIds || []).includes(user.id);
      return `<label class="hist-chip ${on ? 'on' : ''}"><input ${dis} type="checkbox" ${on ? 'checked' : ''} onchange="historyToggleServiceInstaller('${o.id}','${jsQuote(row.groupId)}','${row.type === 'quick' ? row.id : ''}','${user.id}',this.checked)"> ${academyEsc(user.name)}</label>`;
    }).join('') : '<small>Монтажников нет в «Сотрудниках».</small>'}${contractors.map(person => {
      const on = hired.some(name => name.toLowerCase() === person.name.toLowerCase());
      return `<label class="hist-chip hist-chip-hired ${on ? 'on' : ''}"><input ${dis} type="checkbox" ${on ? 'checked' : ''} onchange="historyToggleServiceHired('${o.id}','${jsQuote(row.groupId)}','${jsQuote(person.name)}',this.checked)"> ${academyEsc(person.name)} · наёмный</label>`;
    }).join('')}</div><label class="hist-f">Специальность<select ${dis} onchange="historyContractorTrade(this.value)"><option value="all" ${trade === 'all' ? 'selected' : ''}>Все специальности</option>${historyContractorTrades().map(([code, label]) => `<option value="${code}" ${code === trade ? 'selected' : ''}>${label}</option>`).join('')}</select></label><small class="hist-muted">Штатные и наёмные из справочника — в одном списке, не больше двух. Оплата наёмного идёт в расходы услуги, не в зарплату.</small></div>`;
  };
  const dateField = row => `<label class="hist-f">Дата работ<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${row.date || ''}" onchange="if(historyDateOk(this))historySetServiceDate('${o.id}','${jsQuote(row.groupId)}','${row.type === 'quick' ? row.id : ''}',this.value)"></label>`;
  const useLine = row => filmUse[row.key] ? `<div class="hist-use">Плёнка уйдёт: <b>${filmUse[row.key].sqft.toFixed(0)} sq ft</b> — ${academyEsc(filmUse[row.key].how)}</div>${historyStockLineHtml(row, filmUse[row.key])}` : '';
  // Item 14: each service carries its own executors. The shared project row is gone.
  const projectCrew = '';
  const serviceBlock = (row, index) => {
    if (row.type === 'windows') return `<div class="hist-svc" data-hist-row="${academyEsc(row.key)}">
      <div class="hist-svc-head"><b>Услуга ${index + 1}</b><span class="hist-pill ok">по размерам · ${row.count} ${row.count === 1 ? 'окно' : 'окон'}</span></div>
      <div class="hist-g2">
        <label class="hist-f">Направление<input disabled value="${academyEsc(directionTitle(row.serviceType))}"></label>
        <label class="hist-f">Услуга<input disabled value="${academyEsc(row.name)}"></label>
      </div>
      <div class="hist-g2">
        <div class="hist-f">Плёнка${row.mixedFilm ? '<input disabled value="разные по окнам">' : typeof filmBrandPickerHtml === 'function' ? historyLineFilmOptions(o, row, row.serviceType, row.catalogId, row.offeringId) : `<select ${dis} onchange="historySetWindowsFilm('${o.id}','${jsQuote(row.key)}',this.value)">${historyLineFilmOptions(o, row, row.serviceType, row.catalogId, row.offeringId)}</select>`}</div>
        <label class="hist-f">Метраж, sq ft<input disabled value="${Number(row.qty || 0).toFixed(2)}"></label>
      </div>
      <div class="hist-g2">
        <label class="hist-f">Цена, $<input ${dis} type="number" min="0" step="1" value="${Math.round(Number(row.price || 0) * 100) / 100}" onchange="historySetPrice('${o.id}','${jsQuote(row.key)}',this.value)"></label>
        ${dateField(row)}
      </div>
      ${crew(row)}
      ${historyContractorPayoutHtml(o, row, dis)}
      ${useLine(row)}
      ${historyRateNoteHtml(row)}
      <button type="button" class="hist-link" onclick="openManagerMeasureModal('${o.id}', { historyEntry: true })">Изменить размеры</button>
    </div>`;
    if (row.type === 'quick') {
      // Owner, 2026-12-17: a new service has no direction until the manager picks one (it used to show «Смарт»).
      const offerings = row.serviceType ? serviceOfferingsFor(serviceOfferingDirection(row.serviceType), { includeId: row.offeringId }) : [];
      return `<div class="hist-svc" data-hist-row="${academyEsc(row.id)}">
      <div class="hist-svc-head"><b>Услуга ${index + 1}</b><span class="hist-pill man">без размеров</span></div>
      <div class="hist-g2">
        <label class="hist-f">Направление<select ${dis} onchange="projectEstimateUpdateQuickLine('${o.id}','${row.id}','serviceType',this.value)">${row.serviceType ? '' : '<option value="" selected disabled>— выберите направление —</option>'}${filmDirections().map(service => `<option value="${service.id}" ${row.serviceType === service.id ? 'selected' : ''}>${academyEsc(service.title)}</option>`).join('')}</select></label>
        <label class="hist-f">Услуга<select ${dis} onchange="projectEstimateUpdateQuickLine('${o.id}','${row.id}','offeringId',this.value)"><option value="">${row.serviceType ? '— выберите —' : 'сначала направление'}</option>${offerings.map(offering => `<option value="${offering.id}" ${offering.id === row.offeringId ? 'selected' : ''}>${academyEsc(offering.name)}</option>`).join('')}</select></label>
      </div>
      <div class="hist-g2">
        ${!row.serviceType ? '<label class="hist-f">Плёнка<input disabled value="сначала выберите направление"></label>' : row.usesFilm ? `<div class="hist-f">Плёнка${typeof filmBrandPickerHtml === 'function' ? historyLineFilmOptions(o, row, row.serviceType, row.catalogId, row.offeringId) : `<select ${dis} onchange="projectEstimateUpdateQuickLine('${o.id}','${row.id}','catalogId',this.value)">${historyLineFilmOptions(o, row, row.serviceType, row.catalogId, row.offeringId)}</select>`}</div>` : '<label class="hist-f">Плёнка<input disabled value="не нужна · закупка — в «Расходах» внизу"></label>'}
        ${row.measures.length
          ? `<label class="hist-f">Метраж по замерам, ${academyEsc(row.unit)}<input disabled value="${Number(row.qty || 0).toFixed(2)}" title="Считается из замеров ниже"></label>`
          : `<label class="hist-f">${row.usesFilm ? 'Квадратура (замеров нет)' : 'Метраж вручную'}, ${academyEsc(row.unit)}<input ${dis} type="number" min="0" step="0.01" value="${row.qty}" onchange="projectEstimateUpdateQuickLine('${o.id}','${row.id}','qty',this.value)"></label>`}
      </div>
      ${row.usesFilm || row.measures.length ? historyMeasuresHtml(o, row, editable) : ''}
      <div class="hist-g2">
        <label class="hist-f">Цена, $<input ${dis} type="number" min="0" step="1" value="${row.price}" onchange="projectEstimateUpdateQuickLine('${o.id}','${row.id}','price',this.value)"></label>
        ${dateField(row)}
      </div>
      ${owner && typeof historyInstallerPayFieldHtml === 'function' ? historyInstallerPayFieldHtml(o, row, dis) : ''}
      ${crew(row)}
      ${historyContractorPayoutHtml(o, row, dis)}
      ${useLine(row)}
      ${historyRateNoteHtml(row)}
      <div class="hist-svc-foot"><span></span>${editable ? `<button type="button" class="hist-link hist-danger" onclick="historyRemoveLine('${o.id}','quick','${row.id}')">✕ Убрать услугу</button>` : ''}</div>
    </div>`;
    }
    return `<div class="hist-svc" data-hist-row="${academyEsc(row.key)}">
      <div class="hist-svc-head"><b>${academyEsc(row.name)}</b><span class="hist-pill">${row.auto ? 'с отмеченных окон' : 'доп. работа'}</span></div>
      <div class="hist-g2">
        <label class="hist-f">Количество<input disabled value="${Number(row.qty || 0).toLocaleString('ru-RU')} ${academyEsc(row.unit)}"></label>
        <label class="hist-f">Цена, $<input ${dis} type="number" min="0" step="1" value="${Math.round(Number(row.price || 0) * 100) / 100}" onchange="historySetPrice('${o.id}','${jsQuote(row.key)}',this.value)"></label>
      </div>
      ${row.groupId ? `<div class="hist-g2">${dateField(row)}<span></span></div>${crew(row)}${historyContractorPayoutHtml(o, row, dis)}` : ''}
      ${editable && row.id && !row.auto ? `<div class="hist-svc-foot"><span></span><button type="button" class="hist-link hist-danger" onclick="historyRemoveLine('${o.id}','other','${row.id}')">✕ Убрать</button></div>` : ''}
    </div>`;
  };
  const draft = historyIsDraft(o);
  const paidShown = draft ? historyDraftPaid(o) : (Number(o.paid) || 0);
  const issues = draft && editable && typeof projectQuickCompletionIssues === 'function' ? projectQuickCompletionIssues(o) : [];
  const liveEdit = historyLiveEdit(o);
  // Owner, 2026-12-20: «карточка проекта отличается от этапов CRM, мы вообще не применяем овальные окна (поля)… тени».
  // The entry card wears the stage card's own parts: the header panel (kicker «Проект R-…», the client's name,
  // three fact cells) and the same panels below it; the client's fields get their own panel.
  return `<div class="hist-card" data-history-card="${o.id}">
    <div class="hist-hero project-command-hero" data-hist-hero>
      <div class="project-command-kicker hist-kicker">Проект ${academyEsc(o.number || '')} · ${closed ? 'выполнен' : 'ввод задним числом'} · без этапов · клиенту ничего не уходит</div>
      <h1 class="project-command-title hist-title">${academyEsc(client?.name && client.name !== 'Новый клиент' ? client.name : 'Без клиента')}</h1>
      ${address ? `<div class="project-command-meta">${academyEsc(address)}</div>` : ''}
      <div class="project-command-facts hist-facts">
        <label class="project-command-fact hist-fact hist-total">Итог проекта, $<input ${editable && owner ? '' : 'disabled'} title="${owner ? '' : 'Итог складывается из цен услуг; вручную его меняет владелец'}" type="number" min="0" step="0.01" value="${Math.round(revenue * 100) / 100}" onchange="historySetTotal('${o.id}',this.value)"></label>
        <div class="project-command-fact hist-fact"><span>Оплачено</span><strong>${fmtMoney(paidShown)}</strong></div>
        <div class="project-command-fact hist-fact"><span>Остаток</span><strong>${fmtMoney(Math.max(0, revenue - paidShown))}</strong></div>
      </div>
    </div>
    ${o.quickEntry && editable ? `<section class="hist-sec" data-hist-client-sec>
      <h4>Клиент</h4>
      ${historyClientFieldsHtml(o, client)}
    </section>` : ''}
    ${typeof projectWizDirectionNoticeHtml === 'function' ? projectWizDirectionNoticeHtml(o) : ''}

    <section class="hist-sec">
      <h4><span class="hist-num">1</span>Объект и сроки</h4>
      ${historyAddressFieldHtml(o, address, editable)}
      <div class="hist-distance">${distanceLine}</div>
      <div class="hist-g2">
        <label class="hist-f">Начало проекта<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${startDate}" onchange="if(historyDateOk(this))historySetProjectDate('${o.id}','start',this.value)"></label>
        <label class="hist-f">Конец проекта<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${endDate}" onchange="if(historyDateOk(this))historySetProjectDate('${o.id}','end',this.value)"></label>
      </div>
      <div class="hist-g2">
        <label class="hist-f">Плёнка заказана<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${historyDateValue(o.filmOrderedAt)}" onchange="if(historyDateOk(this))historySetMilestone('${o.id}','filmOrderedAt',this.value)"></label>
        <label class="hist-f">Плёнка приходит<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${historyDateValue(o.filmArrivesAt)}" onchange="if(historyDateOk(this))historySetMilestone('${o.id}','filmArrivesAt',this.value)"></label>
      </div>
      <div class="hist-g2">
        <label class="hist-f">Монтаж<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${historyDateValue(o.installationAt)}" onchange="if(historyDateOk(this))historySetMilestone('${o.id}','installationAt',this.value)"></label>
        <label class="hist-f"><input ${dis} type="checkbox" style="width:auto" ${o.installationTentative ? 'checked' : ''} onchange="historySetMilestone('${o.id}','installationTentative',this.checked)"> Монтаж предварительно</label>
      </div>
    </section>

    <section class="hist-sec">
      <h4><span class="hist-num">2</span>Услуги</h4>
      ${typeof projectFilmBarHtml === 'function' ? projectFilmBarHtml(o, projectFilmScopes(o), editable) : ''}
      ${projectCrew}
      ${rows.length ? rows.map(serviceBlock).join('') : '<div class="hist-empty">Услуг нет — добавьте услугу ниже или внесите размеры.</div>'}
      ${editable ? `<div class="hist-add-row" data-hist-add-measures><button type="button" class="hist-add hist-add-measures" onclick="historyAddMeasuredService('${o.id}')">📐 Добавить замеры</button><button type="button" class="hist-add" onclick="projectEstimateAddQuickLine('${o.id}')">+ Услуга</button><button type="button" class="hist-add" onclick="historyAddSiliconeService('${o.id}')">+ Силикон</button></div>
      <div class="hist-muted">Есть замеры — «Добавить замеры»: ширина и высота каждого окна, квадратура посчитается сама, плёнка спишется точно. Замеров нет — «+ Услуга» и впишите общую квадратуру.</div>` : ''}
    </section>

    <section class="hist-sec">
      <h4><span class="hist-num">3</span>Кто вёл</h4>
      <div class="hist-g2">
        <label class="hist-f">Менеджер<select ${dis} onchange="historySetField('${o.id}','managerId',this.value)"><option value="">—</option>${managers.map(user => `<option value="${user.id}" ${o.managerId === user.id ? 'selected' : ''}>${academyEsc(user.name)}</option>`).join('')}</select></label>
        <label class="hist-f">Замерщик<select ${dis} onchange="historySetField('${o.id}','measurerId',this.value)"><option value="">—</option>${measurers.map(user => `<option value="${user.id}" ${o.measurerId === user.id ? 'selected' : ''}>${academyEsc(user.name)}</option>`).join('')}</select></label>
      </div>
      ${o.measurerId ? `<div class="hist-g2"><label class="hist-f">Дата замера<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${historyDateValue(o.historicalMeasurementDate)}" onchange="if(historyDateOk(this))historySetField('${o.id}','measurementDate',this.value)"></label><span></span></div>` : ''}
    </section>

    ${(() => { const crewIds = [...new Set(rows.flatMap(row => row.installerIds || []))]; return crewIds.length ? `<section class="hist-sec" data-hist-hours>
      <h4>Часы на объекте</h4>
      <div class="hist-g2">${crewIds.map(id => `<label class="hist-f">${academyEsc(getUser(id)?.name || 'Монтажник')}, часов<input ${dis} type="number" min="0" step="0.5" value="${Number(o.laborHours?.[id]) || ''}" placeholder="например 6" onchange="historySetLaborHours('${o.id}','${id}',this.value)"></label>`).join('')}</div>
      <div class="hist-muted">Идёт в карточку сотрудника: sq ft в час и заработок в час.</div>
    </section>` : ''; })()}

    <section class="hist-sec">
      <h4><span class="hist-num">4</span>Оплата</h4>
      <div class="hist-g2">
        <label class="hist-f">Оплачено клиентом, $<input ${dis} type="number" min="0" step="0.01" value="${paidShown}" onchange="historySetField('${o.id}','paid',this.value)"></label>
        <label class="hist-f">Дата оплаты<input ${dis} type="date" ${historyDateAttrs(o.id)} value="${draft ? historyDraftPaidDate(o) : historyDateValue(o.paidAt)}" onchange="if(historyDateOk(this))historySetField('${o.id}','paidAt',this.value)"></label>
      </div>
      ${o.quickEntry && !closed && editable && currentUser()?.role === 'owner' ? `<div class="hist-g2">
        <label class="hist-f">Способ оплаты<select id="hist-close-method-${o.id}">${(typeof PAYMENT_METHODS !== 'undefined' ? PAYMENT_METHODS : []).map(item => `<option value="${item.id}">${academyEsc(item.label)}</option>`).join('')}</select></label>
        <label class="hist-f">Куда пришли деньги${typeof financePaymentAccountSelect === 'function' ? financePaymentAccountSelect('hist-close-account-' + o.id) : ''}</label>
      </div>` : ''}
      <div class="hist-left ${revenue - paidShown > 0.005 ? 'due' : ''}">Осталось: ${fmtMoney(Math.max(0, revenue - paidShown))}</div>
    </section>

    ${owner || historyServiceCostEditable(o) ? historyExpensesSectionHtml(o, rows, filmUse, 5) : ''}

    ${owner ? historyEconomicsHtml(o, editable) : ''}

    ${draft && editable ? `<div class="hist-todo ${issues.length ? '' : 'ok'}" data-hist-todo>${issues.length
      ? `Чтобы добавить проект, осталось: ${academyEsc(issues.join(', '))}.`
      : (owner ? (o.historySubmittedAt ? `Внести расходы: ${academyEsc(getUser(o.historySubmittedBy)?.name || 'менеджер')} передал проект ${fmtDate(o.historySubmittedAt)}. Впишите расходы внизу, проверьте оплату — и «Добавить проект».` : 'Всё заполнено. «Добавить проект» — и он попадёт в зарплату, склад, расходы и отчёты.')
        : (o.historySubmittedAt ? `Передан владельцу ${fmtDate(o.historySubmittedAt)} · ждёт подтверждения. Если что-то поменяли — нажмите «Добавить проект» ещё раз.` : 'Всё заполнено. «Добавить проект» передаст его владельцу на подтверждение.'))}</div>` : ''}
    ${liveEdit ? '<div class="hist-muted" data-hist-live-edit>Правки сохраняются сразу. Этап проекта не меняется: монтаж и оплата идут своим порядком.</div>' : ''}
    <div class="hist-foot">
      <span><button type="button" class="hist-link" onclick="historyOpenFullCard('${o.id}')">Полная карточка</button>${owner ? ` · <button type="button" class="hist-link hist-danger" onclick="historyDeleteProject('${o.id}')">🗑 Удалить проект</button>` : ''}</span>
      <div class="hist-foot-actions">${liveEdit
        ? `<button type="button" class="btn-primary" data-hist-save onclick="historyDone()">✓ Сохранить</button>`
        : draft && editable
        ? `<button type="button" class="btn-ghost" onclick="historyDone()">Закрыть</button><button type="button" class="btn-primary" data-hist-add onclick="historyAddProject('${o.id}')">✓ Добавить проект</button>`
        : `${!closed && editable ? `<button type="button" class="hist-link" onclick="historyMarkDone('${o.id}')">Выполнен, но оплачен не весь</button>` : ''}<button type="button" class="btn-ghost" onclick="historyDone()">Закрыть</button>${editable && owner && !draft && !(o.status === 'completed' && Number(o.paid) >= orderRevenue(o) - 0.5) ? `<button type="button" class="btn-primary" data-hist-finish onclick="historyFinish('${o.id}')">✓ Готово: смонтировано и оплачено</button>` : ''}`}</div>
    </div>
  </div>`;
}

// ---------- ЗАМЕРЫ ПРЯМО В КАРТОЧКЕ ВВОДА (Owner, 2026-12-18) ----------
// «В модуле выполненные заказы надо вводить в рамках одного окна все, никакую воронку. Единственное, обязательно
// добавлять замеры. Кнопка должна быть „Добавить замеры“. Если замеров нету, то мы пишем просто квадратуру».
// The old link «+ Добавить размеры» opened the funnel's measurement window, which refuses a draft, so sizes
// could not be entered at all. Sizes now live on the service itself (line.measures): window, width and height
// in inches, count. The service's sq ft is their sum and its film leaves the warehouse exactly as measured;
// a service with no sizes keeps the typed sq ft and the no-size margin.
function historyLineMeasures(line) {
  return Array.isArray(line?.measures) ? line.measures.filter(m => m && typeof m === 'object') : [];
}
function historyMeasureSqft(m) {
  const w = Math.max(0, Number(m?.w) || 0), h = Math.max(0, Number(m?.h) || 0), n = Math.max(1, Math.round(Number(m?.count) || 1));
  return w * h / 144 * n;
}
function historyMeasuresSqft(list) {
  return Math.round((list || []).reduce((sum, m) => sum + historyMeasureSqft(m), 0) * 100) / 100;
}
function historyMeasureCount(list) {
  return (list || []).reduce((sum, m) => sum + Math.max(1, Math.round(Number(m?.count) || 1)), 0);
}
function historyMeasuresComplete(list) {
  return !!(list || []).length && list.every(m => Number(m?.w) > 0 && Number(m?.h) > 0);
}
function historyWindowsWord(n) {
  const a = Math.abs(n) % 100, b = a % 10;
  if (a > 10 && a < 20) return 'окон';
  if (b === 1) return 'окно';
  if (b >= 2 && b <= 4) return 'окна';
  return 'окон';
}
function historyMeasuresHtml(o, row, editable) {
  const dis = editable ? '' : 'disabled';
  const list = row.measures || [];
  const lineRow = (m, index) => `<div class="hist-measure" data-hist-measure="${academyEsc(m.id)}">
      <label class="hist-f">Окно<input ${dis} value="${academyEsc(m.name || '')}" placeholder="Окно ${index + 1}" onchange="historySetMeasure('${o.id}','${row.id}','${m.id}','name',this.value)"></label>
      <label class="hist-f">Ширина, in<input ${dis} type="number" min="0" step="0.125" value="${Number(m.w) > 0 ? Number(m.w) : ''}" onchange="historySetMeasure('${o.id}','${row.id}','${m.id}','w',this.value)"></label>
      <label class="hist-f">Высота, in<input ${dis} type="number" min="0" step="0.125" value="${Number(m.h) > 0 ? Number(m.h) : ''}" onchange="historySetMeasure('${o.id}','${row.id}','${m.id}','h',this.value)"></label>
      <label class="hist-f">Шт.<input ${dis} type="number" min="1" step="1" value="${Math.max(1, Math.round(Number(m.count) || 1))}" onchange="historySetMeasure('${o.id}','${row.id}','${m.id}','count',this.value)"></label>
      <span class="hist-measure-sqft">${historyMeasureSqft(m).toFixed(2)} sq ft</span>
      ${editable ? `<button type="button" class="hist-link hist-danger" aria-label="Убрать окно" onclick="historyRemoveMeasure('${o.id}','${row.id}','${m.id}')">✕</button>` : '<span></span>'}
    </div>`;
  if (!list.length) return editable ? `<div class="hist-measures" data-hist-measures="${academyEsc(row.id)}"><button type="button" class="hist-add hist-add-measures" onclick="historyAddMeasure('${o.id}','${row.id}')">📐 Добавить замеры</button><small class="hist-muted">Без замеров считаем по квадратуре и списываем плёнку с запасом.</small></div>` : '';
  return `<div class="hist-measures" data-hist-measures="${academyEsc(row.id)}">
      <div class="hist-measures-head"><b>Замеры</b><span>${historyMeasureCount(list)} ${historyWindowsWord(historyMeasureCount(list))} · ${historyMeasuresSqft(list).toFixed(2)} sq ft</span></div>
      ${list.map(lineRow).join('')}
      ${editable ? `<button type="button" class="hist-link" onclick="historyAddMeasure('${o.id}','${row.id}')">+ Ещё окно</button>` : ''}
    </div>`;
}
function historyMeasureLine(oid, lineId) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return null;
  const line = projectHistoricalEntryLines(o).find(item => item.id === lineId);
  return line ? { o, line } : null;
}
/** The service's sq ft follows its sizes; with no sizes left it keeps the last sum, which can be typed over. */
function historyApplyMeasures(oid, line) {
  const list = historyLineMeasures(line);
  if (!list.length) { delete line.measures; projectEstimateMarkChanged(getOrder(oid), 'Замеры услуги убраны'); save(); historyRefresh(oid); return; }
  projectEstimateUpdateQuickLine(oid, line.id, 'measuredQty', historyMeasuresSqft(list));
}
function historyAddMeasure(oid, lineId) {
  const found = historyMeasureLine(oid, lineId);
  if (!found) return;
  const list = historyLineMeasures(found.line);
  found.line.measures = [...list, { id: 'ms_' + uid(), name: '', w: 0, h: 0, count: 1 }];
  projectEstimateMarkChanged(found.o, 'Добавлен замер окна');
  save(); historyRefresh(oid);
}
function historySetMeasure(oid, lineId, measureId, field, value) {
  const found = historyMeasureLine(oid, lineId);
  if (!found || !['name', 'w', 'h', 'count'].includes(field)) return;
  const m = historyLineMeasures(found.line).find(item => item.id === measureId);
  if (!m) return;
  if (field === 'name') m.name = String(value || '').trim().slice(0, 80);
  else if (field === 'count') m.count = Math.max(1, Math.round(Number(value) || 1));
  else m[field] = Math.max(0, Math.round((Number(value) || 0) * 1000) / 1000);
  historyApplyMeasures(oid, found.line);
}
function historyRemoveMeasure(oid, lineId, measureId) {
  const found = historyMeasureLine(oid, lineId);
  if (!found) return;
  found.line.measures = historyLineMeasures(found.line).filter(item => item.id !== measureId);
  historyApplyMeasures(oid, found.line);
}
/** «📐 Добавить замеры» at the services: sizes go to the first film service that has neither sizes nor sq ft;
 *  without one a new service is added (its direction and film are picked in it) and gets the first window. */
function historyAddMeasuredService(oid) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  const free = projectHistoricalEntryLines(o).find(line => projectLineUsesFilm(line) && !historyLineMeasures(line).length && !(Number(line.qty) > 0));
  if (free) { historyAddMeasure(oid, free.id); return; }
  const before = new Set(projectHistoricalEntryLines(o).map(line => line.id));
  projectEstimateAddQuickLine(oid);
  const added = projectHistoricalEntryLines(getOrder(oid)).find(line => !before.has(line.id));
  if (added) historyAddMeasure(oid, added.id);
}
// ---------- СТАТИСТИКА ВЫПОЛНЕННЫХ (Owner, 2026-12-18) ----------
// «У нас куча заказов, а ни одного реализованного заказа нету. Я не вижу статистику». Every completed project
// counts here at once — revenue, paid, debt, sq ft and each direction — for the month and its year.
// A draft is not company money until «Добавить проект» (orderIncludedInFinancialReports), so drafts are
// shown apart with what they would add.
function historyStatsDone() {
  return new Set(['installation_done', 'act_signed', 'payment_received', 'completed', 'review_received']);
}
function historyStatsOrders(start, end) {
  const done = historyStatsDone();
  return (db.orders || []).filter(o => {
    if (!o || !done.has(o.status) || (o.quickEntryDraft && !o.quickProjectImportedCompleted)) return false;
    if (typeof orderUserCanSeeMoney === 'function' && !orderUserCanSeeMoney(o, currentUser())) return false;
    const at = new Date(o.installationDoneAt || o.installationAt || o.paidAt || o.createdAt);
    return at >= start && at <= end;
  });
}
// One render reads the month and its year: each project's service rows are worked out once per tick.
function historyStatsRows(o) {
  if (!historyStatsRows.cache) { historyStatsRows.cache = new Map(); queueMicrotask(() => { historyStatsRows.cache = null; }); }
  const cache = historyStatsRows.cache;
  if (!cache.has(o.id)) {
    let rows = [];
    try { rows = historyRows(o); } catch (error) { rows = []; }
    // An ordinary project switched to detailed measurements keeps its old quick line, but the windows replace it
    // (projectQuickLineIsActive), so revenue counts only the windows; the directions must count them once too.
    if (!o.quickEntry && typeof projectQuickLineIsActive === 'function') {
      const lines = new Map((o.extraServices || []).map(line => [line.id, line]));
      rows = rows.filter(row => row.type !== 'quick' || projectQuickLineIsActive(o, lines.get(row.id)));
    }
    cache.set(o.id, rows);
  }
  return cache.get(o.id);
}
function historyStats(orders) {
  const total = { projects: 0, revenue: 0, paid: 0, sqft: 0, byService: {} };
  (orders || []).forEach(o => {
    const revenue = Number(orderRevenue(o)) || 0;
    total.projects += 1;
    total.revenue += revenue;
    total.paid += Math.min(revenue, Math.max(0, Number(o.paid) || 0));
    const rows = historyStatsRows(o);
    const seen = new Set();
    rows.forEach(row => {
      const key = row.serviceType || (row.type === 'other' ? 'extra' : 'none');
      const bucket = total.byService[key] = total.byService[key] || { key, projects: 0, revenue: 0, sqft: 0 };
      const sqft = row.type === 'windows' || (row.type === 'quick' && /sq ?ft/.test(String(row.unit || ''))) ? Number(row.qty) || 0 : 0;
      bucket.revenue += Number(row.price) || 0;
      bucket.sqft += sqft;
      total.sqft += sqft;
      if (!seen.has(key)) { bucket.projects += 1; seen.add(key); }
    });
  });
  total.debt = Math.max(0, total.revenue - total.paid);
  total.services = Object.values(total.byService).sort((a, b) => b.revenue - a.revenue);
  return total;
}
function historyStatsServiceTitle(key) {
  if (key === 'extra') return 'Доп. работы';
  if (key === 'none') return 'Без направления';
  const info = typeof primaryServiceInfo === 'function' ? primaryServiceInfo(key) : null;
  return info?.title || key;
}
function historyStatsHtml(month, drafts = []) {
  const { start, end } = quickEntryMonthRange(month);
  const yearStart = new Date(start.getFullYear(), 0, 1);
  const yearEnd = new Date(start.getFullYear(), 11, 31, 23, 59, 59, 999);
  const m = historyStats(historyStatsOrders(start, end));
  const y = historyStats(historyStatsOrders(yearStart, yearEnd));
  const sq = n => `${Math.round(n).toLocaleString('ru-RU')} sq ft`;
  const draftMoney = (drafts || []).reduce((sum, o) => sum + (Number(orderRevenue(o)) || 0), 0);
  const tile = (label, value, extra = '') => `<div class="hist-stat"><span>${label}</span><b>${value}</b>${extra ? `<small>${extra}</small>` : ''}</div>`;
  return `<section class="card hist-stats" data-hist-stats>
    <div class="hist-list-head"><b>Статистика выполненных · ${academyEsc(quickEntryMonthLabel(month))}</b><span class="qe-muted">за ${start.getFullYear()} год: ${y.projects} ${projectPlural(y.projects, 'проект', 'проекта', 'проектов')} · ${fmtMoney(y.revenue)} · ${sq(y.sqft)}</span></div>
    <div class="hist-stat-grid">
      ${tile('Проектов', String(m.projects))}
      ${tile('Выручка', fmtMoney(m.revenue))}
      ${tile('Оплачено', fmtMoney(m.paid), m.debt > 0.5 ? `долг ${fmtMoney(m.debt)}` : '')}
      ${tile('Квадратура', sq(m.sqft))}
    </div>
    ${m.services.length ? `<div class="hist-stat-services">${m.services.map(item => `<div class="hist-stat-svc"><b>${academyEsc(historyStatsServiceTitle(item.key))}</b><span>${item.projects} ${projectPlural(item.projects, 'проект', 'проекта', 'проектов')}</span><span>${sq(item.sqft)}</span><span>${fmtMoney(item.revenue)}</span></div>`).join('')}</div>` : `<div class="qe-muted">За этот месяц выполненных проектов нет.</div>`}
    ${drafts.length ? `<div class="hist-warn" data-hist-stats-drafts>В черновиках ${drafts.length} ${projectPlural(drafts.length, 'проект', 'проекта', 'проектов')} на ${fmtMoney(draftMoney)} — в статистику попадут после «Добавить проект».</div>` : ''}
  </section>`;
}
// ---------- РАСХОДНИКИ УСЛУГИ В КАРТОЧКЕ ВВОДА (Owner, 2026-12-18) ----------
// «Расходники, силикон должны через склад идти… у каждой группы свой набор». Under each service: what it took
// from the warehouse (its group's kit fills in by sq ft where a norm is set), and the rest of the kit one tap away.
// A thing bought on the spot stays a service cost with a comment («+ Расход услуги»), without the warehouse.
function historyQuickLine(o, row) {
  return row?.type === 'quick' ? projectHistoricalEntryLines(o).find(line => line.id === row.id) || null : null;
}
function historySupplyById(id) {
  return typeof ensureSupplies === 'function' ? ensureSupplies().find(supply => supply.id === id) || null : null;
}
function historyRowSupplyCost(o, row) {
  return (historyQuickLine(o, row)?.supplyItems || []).reduce((sum, item) => sum + (Number(item.qty) || 0) * (Number(historySupplyById(item.supplyId)?.costPerUnit) || 0), 0);
}
function historySupplyLine(oid, lineId) {
  const o = getOrder(oid);
  const line = projectHistoricalEntryLines(o).find(item => item.id === lineId);
  return historyServiceCostEditable(o) && line ? { o, line } : null;
}
function historyAddSupply(oid, lineId, supplyId) {
  const found = historySupplyLine(oid, lineId);
  if (!found || !historySupplyById(supplyId)) return;
  found.line.supplyItems = Array.isArray(found.line.supplyItems) ? found.line.supplyItems : [];
  found.line.supplyItems.push({ id: 'qsi_' + uid(), supplyId, qty: 1 });
  projectEstimateMarkChanged(found.o, `Расходник услуги: ${historySupplyById(supplyId)?.name || ''}`);
  save(); historyRefresh(oid);
}
function historyUpdateSupply(oid, lineId, itemId, value) {
  const found = historySupplyLine(oid, lineId);
  const item = (found?.line.supplyItems || []).find(entry => entry.id === itemId);
  if (!item) return;
  item.qty = Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
  // Typed by hand, it no longer follows the norm when the sq ft changes.
  delete item.auto;
  projectEstimateMarkChanged(found.o, 'Изменён расходник услуги');
  save(); historyRefresh(oid);
}
function historyDeleteSupply(oid, lineId, itemId) {
  const found = historySupplyLine(oid, lineId);
  if (!found) return;
  found.line.supplyItems = (found.line.supplyItems || []).filter(item => item.id !== itemId);
  projectEstimateMarkChanged(found.o, 'Удалён расходник услуги');
  save(); historyRefresh(oid);
}
function historySuppliesHtml(o, row, editable) {
  const line = historyQuickLine(o, row);
  if (!line) return '';
  const owner = currentUser()?.role === 'owner';
  const items = line.supplyItems || [];
  const used = new Set(items.map(item => item.supplyId));
  const kit = (typeof serviceKit === 'function' ? serviceKit(line.serviceType) : []).filter(item => !used.has(item.supplyId));
  const others = (typeof ensureSupplies === 'function' ? ensureSupplies() : []).filter(supply => !used.has(supply.id) && !kit.some(item => item.supplyId === supply.id));
  if (!items.length && !(editable && (kit.length || others.length))) return '';
  const unit = supply => (typeof supplyUnitLabel === 'function' ? supplyUnitLabel(supply?.unit) : supply?.unit) || 'шт';
  const rows = items.map(item => {
    const supply = historySupplyById(item.supplyId);
    const cost = (Number(item.qty) || 0) * (Number(supply?.costPerUnit) || 0);
    return `<div class="hist-supply" data-hist-supply="${academyEsc(item.id)}">
      <span class="hist-supply-name">${academyEsc(supply?.name || 'Расходник удалён со склада')}${item.auto ? ' <small>по норме</small>' : ''}</span>
      <input ${editable ? '' : 'disabled'} type="number" min="0" step="0.01" value="${Number(item.qty) || 0}" aria-label="Сколько ушло" onchange="historyUpdateSupply('${o.id}','${line.id}','${item.id}',this.value)">
      <span class="hist-muted">${academyEsc(unit(supply))}${owner ? ` · ${fmtMoney(cost)}` : ''}</span>
      ${editable ? `<button type="button" class="hist-link hist-danger" aria-label="Убрать расходник" onclick="historyDeleteSupply('${o.id}','${line.id}','${item.id}')">✕</button>` : '<span></span>'}
    </div>`;
  }).join('');
  return `<div class="hist-supplies" data-hist-supplies="${academyEsc(line.id)}">
      <div class="hist-labor-head">Расходники со склада</div>
      ${rows}
      ${editable && kit.length ? `<div class="hist-add-row" data-hist-kit>${kit.map(item => `<button type="button" class="hist-chip" onclick="historyAddSupply('${o.id}','${line.id}','${jsQuote(item.supplyId)}')">+ ${academyEsc(item.supply.name)}</button>`).join('')}</div>` : ''}
      ${editable && others.length ? `<select class="hist-supply-other" aria-label="Другой расходник со склада" onchange="if(this.value)historyAddSupply('${o.id}','${line.id}',this.value)"><option value="">+ Другой расходник со склада…</option>${others.map(supply => `<option value="${academyEsc(supply.id)}">${academyEsc(supply.name)}</option>`).join('')}</select>` : ''}
    </div>`;
}

// ---------- ИСПОЛНИТЕЛИ, ЦЕНА ЗА SQ FT И ПРИБЫЛЬ ПРОЕКТА (Owner, 2026-12-18) ----------
// «У каждой услуги может быть свой исполнитель… либо на весь проект, либо на каждую услугу.»
// «Когда я пишу сумму проекта, система сама распределяет цену за квадратный фут.»
// «Внизу прибыль, процент менеджеру, резерв на налоги и маржа.»
// Staff installers stay on the service chips and on payroll as before. The owner's own work and a
// freelancer's are a labour cost of the service: one more extraExpenses row (type labor, rate × qty),
// so the card, the project costs and the reports keep reading one list of costs.
function historyLaborUnits() {
  return [['fixed', 'за работу'], ['each', 'за шт.'], ['zone', 'за зону'], ['sqft', 'за sq ft']];
}
function historyIsLabor(expense) {
  return expense?.type === 'labor';
}
function historyLaborAmount(expense) {
  const rate = Math.max(0, Number(expense?.laborRate) || 0);
  const qty = expense?.laborUnit === 'fixed' || !expense?.laborUnit ? 1 : Math.max(0, Number(expense?.laborQty) || 0);
  return Math.round(rate * qty * 100) / 100;
}
function historyLaborWho(expense) {
  return expense?.performerKind === 'owner' ? 'Вы (владелец)' : (String(expense?.performerName || '').trim() || 'Внештатный');
}
// ---------- НАЁМНЫЕ ИСПОЛНИТЕЛИ ПРОЕКТА (Owner, 2026-12-20) ----------
// «Предусмотреть возможность добавления наёмных сотрудников»: a hired person (a silicone man, an electrician)
// is added right next to the staff chips. It is one «Оплата исполнителю» row of the costs (who, for what,
// rate), so the pay counts in the project's cost and never in payroll. The name is picked from «Подрядчики»
// and from people paid on earlier projects, or typed new.
function historyHiredOnProject(o) {
  return (o?.extraExpenses || []).filter(expense => !expense.stageDerived
    && ((historyIsLabor(expense) && expense.performerKind !== 'owner') || expense.type === 'subcontractor'))
    .map(expense => ({
      id: expense.id,
      name: historyIsLabor(expense) ? historyLaborWho(expense) : (String(expense.label || '').trim() && expense.label !== historyServiceCostLabel(expense.type) ? String(expense.label).split(/\s+[—·-]\s+/)[0].trim() : 'Наёмный'),
      amount: Number(expense.amount) || 0,
    }));
}
function historyHiredChipsHtml(o) {
  return historyHiredOnProject(o).map(item => `<button type="button" class="hist-chip on hist-chip-hired" data-hist-hired="${academyEsc(item.id)}" onclick="historyFocusExpense('${academyEsc(item.id)}')">${academyEsc(item.name)} · наёмный${item.amount > 0 ? ' · ' + fmtMoney(item.amount) : ''}</button>`).join('');
}
function historyServiceProviders() {
  const seen = new Set();
  const rows = [];
  const add = (name, id) => {
    const clean = String(name || '').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    rows.push({ id: id || key, name: clean });
  };
  (globalThis.__histContractors || []).forEach(item => {
    const clean = String(item?.name || item?.company || '').trim();
    const key = clean.toLowerCase();
    if (!clean || seen.has(key)) return;
    seen.add(key);
    rows.push({ id: item?.id || key, name: clean, trades: Array.isArray(item?.trades) ? item.trades : [] });
  });
  return rows.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}
function historyContractorTrades() {
  return [['electrician', 'Электрик'], ['painter', 'Маляр'], ['drywall', 'Гипсокартон'], ['plumber', 'Сантехник'], ['handyman', 'Хендимен'], ['glass', 'Стекло и окна'], ['silicone', 'Силикон'], ['hvac', 'Кондиционеры'], ['equipment', 'Техника'], ['cleaning', 'Уборка'], ['company', 'Компания'], ['other', 'Другое']];
}
function historyContractorTrade(value) {
  state.contractorTradeFilter = String(value || 'all');
  if (globalThis.__histOpenId && typeof historyRefresh === 'function') historyRefresh(globalThis.__histOpenId);
}
function historyToggleServiceHired(oid, groupId, name, enabled) {
  const o = getOrder(oid);
  const clean = String(name || '').trim();
  if (!historyCardEditable(o) || !clean || !groupId) return;
  if (!Array.isArray(o.historyCrewIds)) o.historyCrewIds = historyProjectCrew(o);
  const plan = historySchedule(o, groupId);
  const hired = new Set((plan.hiredNames || []).map(item => String(item || '').trim()).filter(Boolean));
  const already = [...hired].some(item => item.toLowerCase() === clean.toLowerCase());
  if (enabled && !already && (plan.installerIds || []).length + hired.size >= 2) return alert('На услуге не больше двух исполнителей.');
  if (enabled) hired.add(clean);
  else [...hired].filter(item => item.toLowerCase() === clean.toLowerCase()).forEach(item => hired.delete(item));
  plan.hiredNames = [...hired];
  o.historyOwnCrew = { ...(o.historyOwnCrew || {}), [groupId]: true };
  if (enabled) {
    historyEnsureHiredCost(o, clean, groupId);
    historyRememberContractor(clean);
  }
  projectEstimateMarkChanged(o, `${enabled ? 'Добавлен' : 'Убран'} наёмный: ${clean}`);
  save(); historyRefresh(oid);
}
function historyContractorPickHtml(o) {
  const hired = new Set(historyHiredOnProject(o).map(item => String(item.name || '').trim().toLowerCase()));
  return historyServiceProviders().filter(person => !hired.has(person.name.toLowerCase())).map(person =>
    `<button type="button" class="hist-chip hist-chip-hired" data-hist-pick-contractor="${academyEsc(person.name)}" onclick="historyPickContractor('${o.id}','${jsQuote(person.name)}')">${academyEsc(person.name)} · наёмный</button>`
  ).join('');
}
function historyPickContractor(oid, name) {
  const o = getOrder(oid);
  if (!historyServiceCostEditable(o)) return;
  const clean = String(name || '').trim();
  if (!clean) return;
  const already = historyHiredOnProject(o).find(item => String(item.name || '').trim().toLowerCase() === clean.toLowerCase());
  if (already) return historyFocusExpense(already.id);
  historyAddHired(oid, clean);
}
function historySetMilestone(oid, field, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  if (field === 'installationTentative') o.installationTentative = value === true;
  else if (historyDateInRange(value)) o[field] = value || '';
  else return;
  if (field === 'installationAt' && value) {
    o.installationAt = `${value}T09:00:00`;
    if (!['installation_scheduled', 'installation_accepted', 'installation_en_route', 'installation_in_progress', 'installation_done', 'act_signed', 'payment_received', 'completed', 'review_received'].includes(o.status)) o.status = 'installation_scheduled';
  }
  projectEstimateMarkChanged(o, 'Срок проекта изменён');
  save(); historyRefresh(oid);
}
function historyAddSiliconeService(oid) {
  const offering = (typeof serviceOfferingsAll === 'function' ? serviceOfferingsAll() : []).find(item => /силикон|silicon/i.test(String(item?.name || '')));
  projectEstimateAddQuickLine(oid, offering ? '' : 'protective_film', offering?.id || '');
}
function historyContractorPayoutHtml(o, row, dis) {
  if (!row?.groupId) return '';
  // Drawing the card must not seed service dates: a closed project cannot save that change.
  const plan = (o.serviceSchedules || []).find(item => item.id === row.groupId);
  const hired = (plan?.hiredNames || []).map(name => String(name || '').trim()).filter(Boolean);
  if (!hired.length) return '';
  const payout = Math.max(0, Number(plan.contractorPayout) || 0);
  const price = Math.max(0, Number(row.price) || 0);
  const margin = Math.round((price - payout) * 100) / 100;
  return `<div class="hist-g2" data-hist-contractor-pay>
    <label class="hist-f">Выплата подрядчику, $<input ${dis} type="number" min="0" step="1" value="${payout || ''}" onchange="historySetContractorPayout('${o.id}','${jsQuote(row.groupId)}',this.value)"></label>
    <div class="hist-f">Маржа услуги<b>${fmtMoney(margin)}</b><small class="hist-muted">${academyEsc(hired.join(', '))} · цена ${fmtMoney(price)} − выплата ${fmtMoney(payout)}</small></div>
  </div>`;
}
function historySetContractorPayout(oid, groupId, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o) || !groupId) return;
  const amount = Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
  const plan = historySchedule(o, groupId);
  if (!plan) return;
  plan.contractorPayout = amount;
  historyLinkContractorPayout(o, groupId, amount);
  projectEstimateMarkChanged(o, `Выплата подрядчику: ${fmtMoney(amount)}`);
  save(); historyRefresh(oid);
}
function historyLinkContractorPayout(o, groupId, amount) {
  const plan = historySchedule(o, groupId);
  const name = String((plan?.hiredNames || [])[0] || '').trim();
  o.extraExpenses = o.extraExpenses || [];
  const linked = o.extraExpenses.find(expense => expense.contractorPayoutFor === groupId || expense.lineId === groupId || expense.serviceId === groupId);
  const apply = expense => {
    expense.contractorPayoutFor = groupId;
    expense.lineId = groupId;
    expense.serviceId = groupId;
    expense.amount = amount;
    expense.laborRate = amount;
    expense.projectDirect = true;
    if (name) { expense.performerKind = 'freelance'; expense.performerName = name; }
  };
  if (linked) { apply(linked); return; }
  const loose = o.extraExpenses.find(expense => !expense.contractorPayoutFor && Math.abs((Number(expense.amount) || 0) - amount) < 0.009 && (expense.type === 'labor' || expense.type === 'subcontractor'));
  if (loose && amount > 0) { apply(loose); return; }
  if (!(amount > 0) || !name) return;
  o.extraExpenses.push({ id: uid(), type: 'labor', label: `Работа: ${name}`, amount, projectDirect: true, performerKind: 'freelance', performerName: name, laborUnit: 'fixed', laborRate: amount, laborQty: 1, lineId: groupId, serviceId: groupId, contractorPayoutFor: groupId });
}
function historyEnsureHiredCost(o, name, serviceId = '') {
  const clean = String(name || '').trim();
  if (!o || !clean) return;
  const same = expense => historyIsLabor(expense) && String(expense.performerName || '').trim().toLowerCase() === clean.toLowerCase() && (!serviceId || expense.lineId === serviceId);
  if ((o.extraExpenses || []).some(same)) return;
  o.extraExpenses = o.extraExpenses || [];
  o.extraExpenses.push({ id: uid(), type: 'labor', label: `Работа: ${clean}`, amount: 0, projectDirect: true, createdAt: new Date().toISOString(), workLabel: '', performerKind: 'freelance', performerName: clean, laborUnit: 'fixed', laborRate: 0, laborQty: 1, lineId: serviceId || undefined });
}
function historyRememberContractor(name) {
  const clean = String(name || '').trim();
  if (!clean || typeof fetch !== 'function') return;
  const known = (globalThis.__histContractors || []).some(item => String(item?.name || item?.company || '').trim().toLowerCase() === clean.toLowerCase());
  if (known) return;
  fetch('/api/v1/contractors', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: clean, trades: ['other'] }) })
    .then(response => response.ok ? response.json() : null)
    .then(json => {
      const items = json?.data?.items || json?.items || [];
      if (!Array.isArray(items) || !items.length) return;
      globalThis.__histContractors = [...(globalThis.__histContractors || []), ...items];
    })
    .catch(() => {});
}
function historyAddHired(oid, name = '') {
  const o = getOrder(oid);
  if (!historyServiceCostEditable(o)) return;
  const services = historyExpenseServices(o);
  const fields = { workLabel: '', performerKind: 'freelance', performerName: String(name || '').trim().slice(0, 80), laborUnit: 'fixed', laborRate: 0, laborQty: 1 };
  let expense;
  if (services.length === 1) expense = historyNewServiceCost(o, services[0].id, 'labor', fields);
  else {
    o.extraExpenses = o.extraExpenses || [];
    expense = { id: uid(), type: 'labor', label: 'Работа: Внештатный', amount: 0, projectDirect: true, createdAt: new Date().toISOString(), ...fields };
    o.extraExpenses.push(expense);
  }
  projectEstimateMarkChanged(o, 'Добавлен наёмный исполнитель');
  save(); historyRefresh(oid);
  historyFocusExpense(expense.id, true);
}
/** Brings the hired person's row into view; a new one gets the cursor in «Имя». */
function historyFocusExpense(expenseId, focusName = false) {
  if (typeof setTimeout !== 'function') return;
  setTimeout(() => {
    const row = document.querySelector(`[data-hist-expense="${expenseId}"]`);
    if (!row) return;
    row.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    if (focusName) row.querySelector('[data-hist-hired-name]')?.focus?.();
  }, 60);
}
/** Names for «Имя»: the «Подрядчики» directory and everyone paid as hired on any project. */
function historyHiredNames() {
  const names = new Map();
  const add = name => { const clean = String(name || '').trim(); if (clean && !names.has(clean.toLowerCase())) names.set(clean.toLowerCase(), clean); };
  (globalThis.__histContractors || []).forEach(item => add(item?.name));
  (db.orders || []).forEach(order => (order.extraExpenses || []).forEach(expense => {
    if (historyIsLabor(expense) && expense.performerKind !== 'owner') add(expense.performerName);
  }));
  return [...names.values()].sort((a, b) => a.localeCompare(b, 'ru'));
}
function historyHiredNamesDatalist() {
  return `<datalist id="hist-hired-names">${historyHiredNames().map(name => `<option value="${academyEsc(name)}"></option>`).join('')}</datalist>`;
}
/** «Подрядчики» are read once per session; the open card's list is refreshed in place when they arrive. */
function historyLoadContractors() {
  if (globalThis.__histContractors || globalThis.__histContractorsLoading || typeof fetch !== 'function') return;
  globalThis.__histContractorsLoading = true;
  fetch('/api/v1/contractors', { credentials: 'same-origin', cache: 'no-store' })
    .then(response => response.ok ? response.json() : null)
    .then(json => {
      const items = json?.data?.items || json?.items || [];
      globalThis.__histContractors = Array.isArray(items) ? items : [];
      const list = document.getElementById('hist-hired-names');
      if (list) list.outerHTML = historyHiredNamesDatalist();
      if (globalThis.__histOpenId && typeof historyRefresh === 'function') historyRefresh(globalThis.__histOpenId);
      else if (state._installWindow?.oid && typeof installRerender === 'function') installRerender();
      else if (typeof document !== 'undefined' && document.querySelector?.('[data-project-card-services]') && typeof render === 'function') render();
    })
    .catch(() => { globalThis.__histContractors = []; })
    .finally(() => { globalThis.__histContractorsLoading = false; });
}
function historyAddLabor(oid, serviceId) {
  const o = getOrder(oid);
  if (!historyServiceCostEditable(o) || !historyKnownServiceIds(o).has(serviceId)) return;
  historyNewServiceCost(o, serviceId, 'labor', { workLabel: '', performerKind: 'freelance', performerName: '', laborUnit: 'fixed', laborRate: 0, laborQty: 1 });
  projectEstimateMarkChanged(o, 'Добавлена оплата исполнителю');
  save(); historyRefresh(oid);
}
function historyUpdateLabor(oid, expenseId, field, value) {
  const o = getOrder(oid);
  const expense = (o?.extraExpenses || []).find(item => item.id === expenseId);
  if (!historyServiceCostEditable(o) || !historyIsLabor(expense)) return;
  if (field === 'performerKind') expense.performerKind = value === 'owner' ? 'owner' : 'freelance';
  else if (field === 'performerName') { expense.performerName = String(value || '').trim().slice(0, 80); historyRememberContractor(expense.performerName); }
  else if (field === 'label') expense.workLabel = String(value || '').trim().slice(0, 160);
  else if (field === 'laborUnit') {
    expense.laborUnit = historyLaborUnits().some(([unit]) => unit === value) ? value : 'fixed';
    if (expense.laborUnit === 'fixed') expense.laborQty = 1;
  } else if (field === 'laborRate') expense.laborRate = Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
  else if (field === 'laborQty') expense.laborQty = Math.max(0, Math.round((Number(value) || 0) * 100) / 100);
  else return;
  expense.amount = historyLaborAmount(expense);
  expense.label = ['Работа', historyLaborWho(expense), expense.workLabel].filter(Boolean).join(': ').slice(0, 200);
  projectEstimateMarkChanged(o, `Оплата исполнителю: ${historyLaborWho(expense)} ${fmtMoney(expense.amount)}`);
  save(); historyRefresh(oid);
}
function historyLaborRowHtml(o, expense, editable) {
  const dis = editable ? '' : 'disabled';
  const call = field => `historyUpdateLabor('${o.id}','${expense.id}','${field}',this.value)`;
  const unit = expense.laborUnit || 'fixed';
  return `<div class="hist-labor" data-hist-labor="${academyEsc(expense.id)}">
      <label class="hist-f">Кто<select ${dis} onchange="${call('performerKind')}"><option value="owner" ${expense.performerKind === 'owner' ? 'selected' : ''}>Вы (владелец)</option><option value="freelance" ${expense.performerKind !== 'owner' ? 'selected' : ''}>Внештатный</option></select></label>
      ${expense.performerKind === 'owner' ? '' : `<label class="hist-f">Имя<input ${dis} data-hist-hired-name list="hist-hired-names" autocomplete="off" value="${academyEsc(expense.performerName || '')}" placeholder="кто делал: из «Подрядчиков» или новый" onchange="${call('performerName')}"></label>`}
      <label class="hist-f">За что<input ${dis} value="${academyEsc(expense.workLabel || '')}" placeholder="например, шпаклёвка стены" onchange="${call('label')}"></label>
      <label class="hist-f">Ставка, $<input ${dis} type="number" min="0" step="0.01" value="${Number(expense.laborRate) || 0}" onchange="${call('laborRate')}"></label>
      <label class="hist-f">Как<select ${dis} onchange="${call('laborUnit')}">${historyLaborUnits().map(([value, label]) => `<option value="${value}" ${unit === value ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      ${unit === 'fixed' ? '' : `<label class="hist-f">Сколько<input ${dis} type="number" min="0" step="0.01" value="${Number(expense.laborQty) || 0}" onchange="${call('laborQty')}"></label>`}
      <b class="hist-labor-sum">= ${fmtMoney(Number(expense.amount) || 0)}</b>
      ${editable ? `<button type="button" class="hist-link hist-danger" aria-label="Удалить оплату" onclick="historyDeleteServiceCost('${o.id}','${expense.id}')">✕</button>` : ''}
    </div>`;
}
function historyRowSqft(row) {
  return /sq ?ft/.test(String(row?.unit || '')) ? Math.max(0, Number(row?.qty) || 0) : 0;
}
function historyRateNoteHtml(row) {
  const sqft = historyRowSqft(row);
  const price = Number(row?.price) || 0;
  if (!(sqft > 0) || !(price > 0)) return '';
  return `<div class="hist-use" data-hist-rate>Цена за sq ft: <b>${fmtMoneyCents(price / sqft)}</b> (${fmtMoney(price)} ÷ ${sqft.toFixed(0)} sq ft)</div>`;
}
/** A typed project sum with no priced services yet: shared between the services by their sq ft
 *  (equally when none has sq ft); the last service takes the cents, so the sum stays the typed one. */
function historyDistributeTotal(o, value) {
  const target = Math.round(Math.max(0, Number(value) || 0) * 100);
  const rows = historyRows(o);
  if (!(target > 0) || !rows.length) return false;
  const sqft = rows.reduce((sum, row) => sum + historyRowSqft(row), 0);
  const weights = rows.map(row => sqft > 0 ? historyRowSqft(row) / sqft : 1 / rows.length);
  const priced = rows.map((row, index) => ({ row, weight: weights[index] })).filter(item => item.weight > 0);
  let left = target;
  priced.forEach((item, index) => {
    const cents = index === priced.length - 1 ? left : Math.round(target * item.weight);
    left -= cents;
    if (item.row.type === 'quick') projectEstimateUpdateQuickLine(o.id, item.row.id, 'price', cents / 100);
    else projectSetLinePrice(o.id, item.row.key, cents / 100, { history: true });
  });
  return true;
}
function historyTaxReservePct() {
  const value = db.settings?.projectTaxReservePct;
  return value !== undefined && value !== null && value !== '' && Number(value) >= 0 ? Math.min(100, Number(value)) : 20;
}
function historySetTaxReservePct(oid, value) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.projectTaxReservePct = Math.min(100, Math.max(0, Math.round((Number(value) || 0) * 10) / 10));
  save(); historyRefresh(oid);
}
/** The project's money from start to end: what it took, what it cost, what is left. */
function historyEconomics(o) {
  const rows = historyRows(o);
  const use = historyFilmUse(o, rows);
  const revenue = Math.max(0, Number(orderRevenue(o)) || 0);
  const film = rows.reduce((sum, row) => sum + historyRowFilmCost(o, row, use[row.key]), 0);
  const costs = (o.extraExpenses || []).filter(expense => !expense.stageDerived);
  const sum = list => list.reduce((total, expense) => total + (Number(expense.amount) || 0), 0);
  const materials = sum(costs.filter(expense => !historyIsLabor(expense)));
  const supplies = rows.reduce((total, row) => total + historyRowSupplyCost(o, row), 0);
  const laborRows = costs.filter(historyIsLabor);
  const labor = sum(laborRows);
  let crew = { total: 0, byInstaller: [] };
  if ((o.installerIds || []).length && typeof orderInstallerPayoutBreakdown === 'function') {
    try { crew = orderInstallerPayoutBreakdown(o); } catch (error) { crew = { total: 0, byInstaller: [] }; }
  }
  const staff = Math.max(0, Number(crew.total) || 0);
  const cost = film + supplies + materials + labor + staff;
  const gross = revenue - cost;
  const manager = getUser(o.managerId);
  const managerPct = manager?.payConfig?.type === 'commission' ? Math.max(0, Number(manager.payConfig.commissionPct) || 0) : 0;
  // Payroll pays the manager the same number the card shows (Зарплата): a percent of the project
  // price, or of this gross profit for a manager paid from it (Owner, 2026-12-18, Данил).
  const managerBase = typeof managerCommissionBase === 'function' && manager ? managerCommissionBase(manager) : 'revenue';
  const managerPay = typeof managerCommissionAmount === 'function' && manager ? managerCommissionAmount(o, manager, gross) : revenue * managerPct / 100;
  const beforeTax = gross - managerPay;
  const taxPct = historyTaxReservePct();
  const tax = Math.max(0, beforeTax) * taxPct / 100;
  const net = beforeTax - tax;
  const sqft = rows.reduce((total, row) => total + historyRowSqft(row), 0);
  return {
    revenue, film, supplies, materials, labor, laborRows, staff, crew: crew.byInstaller || [], cost, gross,
    managerName: manager?.name || '', managerPct, managerBase, managerPay, beforeTax, taxPct, tax, net,
    margin: revenue > 0 ? net / revenue : 0, sqft, perSqft: sqft > 0 ? revenue / sqft : 0,
  };
}
function historyEconomicsHtml(o, editable) {
  const e = historyEconomics(o);
  if (!(e.revenue > 0) && !(e.cost > 0)) return '';
  const line = (label, value, cls = '') => `<div class="hist-econ-row ${cls}"><span>${label}</span><b>${value}</b></div>`;
  const crewNames = e.crew.filter(item => item.amount > 0).map(item => `${academyEsc(item.name)} ${fmtMoney(item.amount)}`).join(', ');
  const laborNames = e.laborRows.filter(item => Number(item.amount) > 0).map(item => `${academyEsc(historyLaborWho(item))} ${fmtMoney(item.amount)}`).join(', ');
  return `<section class="hist-sec hist-econ" data-hist-economics>
      <h4><span class="hist-num">$</span>Прибыль проекта</h4>
      ${line('Сумма проекта', `${fmtMoney(e.revenue)}${e.sqft > 0 ? ` · ${e.sqft.toFixed(0)} sq ft · ${fmtMoneyCents(e.perSqft)} за sq ft` : ''}`)}
      ${e.film > 0 ? line('Плёнка по цене склада', fmtMoney(e.film)) : ''}
      ${e.supplies > 0 ? line('Расходники со склада', fmtMoney(e.supplies)) : ''}
      ${line('Материалы и разовые расходы', fmtMoney(e.materials))}
      ${e.labor > 0 ? line(`Работа: ${laborNames || 'вы и внештатные'}`, fmtMoney(e.labor)) : ''}
      ${e.staff > 0 ? line(`Монтажники по зарплате${crewNames ? `: ${crewNames}` : ''}`, fmtMoney(e.staff)) : ''}
      ${line('Себестоимость', fmtMoney(e.cost), 'sub')}
      ${line('Валовая прибыль', fmtMoney(e.gross), 'sub')}
      ${e.managerPct > 0 ? line(`Менеджеру${e.managerName ? ` ${academyEsc(e.managerName)}` : ''}: ${e.managerPct}% ${e.managerBase === 'gross' ? 'от валовой прибыли' : 'от суммы проекта'}`, fmtMoney(e.managerPay)) : ''}
      <div class="hist-econ-row"><span>Резерв на налоги, <input class="hist-econ-pct" type="number" min="0" max="100" step="0.5" value="${e.taxPct}" ${editable ? '' : 'disabled'} aria-label="Резерв на налоги, %" onchange="historySetTaxReservePct('${o.id}',this.value)"> %</span><b>${fmtMoney(e.tax)}</b></div>
      ${line('Чистыми', `${fmtMoney(e.net)} · маржа ${Math.round(e.margin * 100)}%`, `total ${e.net < 0 ? 'neg' : ''}`)}
      <div class="hist-muted">Плёнка и расходники — по цене закупки склада; монтажники — по их ставкам из «Зарплаты»; ваша работа и внештатные — из «Оплата исполнителю» у каждой услуги.</div>
    </section>`;
}

// ---------- ИМПОРТ TINTWIZ: заглушка уходит, когда проект собран (Owner, 2026-11-29) ----------
// «Зачем тут третья услуга „импорт Wiz“ — я добавил направление, размеры, услуги. Я эти заказы
// редактирую и по итогу вывожу точные данные с TintWiz; на их основе идут учёт плёнки, зарплата».
// The Wiz line only held the project's price until real services arrived. As soon as the project
// has a real service (a window with a service and a size, or a service row), the placeholder line and
// the placeholder «Импорт» window leave, and the real lines take the TintWiz price.
function wizImportHasRealServices(o) {
  const windows = (o?.measurements?.rooms || []).flatMap(room => room.windows || []);
  return windows.some(win => !win.importPlaceholder && win.offeringId && windowActualAreaSqft(win) > 0)
    || (o?.extraServices || []).some(line => line.offeringId && !line.includedBy);
}
function wizImportPlaceholderLine(line) {
  return line && line.type === 'custom' && !line.offeringId && /импорт Wiz/i.test(String(line.label || ''));
}
function wizImportCleanup(o) {
  if (!o || o._importSource !== 'wiz' || o._wizPlaceholderCleared) return false;
  if (!(o.extraServices || []).some(wizImportPlaceholderLine) || !wizImportHasRealServices(o)) return false;
  const target = Number(o._wizPrice) > 0 ? Number(o._wizPrice) : Number(o.manualProjectTotal) || 0;
  o.extraServices = (o.extraServices || []).filter(line => !wizImportPlaceholderLine(line));
  if (o.measurements?.rooms) {
    o.measurements.rooms.forEach(room => { room.windows = (room.windows || []).filter(win => !win.importPlaceholder); });
    o.measurements.rooms = o.measurements.rooms.filter(room => (room.windows || []).length || room.name !== 'Импорт');
  }
  o._wizPlaceholderCleared = new Date().toISOString();
  delete o.manualProjectTotal;
  delete o.manualProjectTotalBase;
  o.timeline = o.timeline || [];
  o.timeline.push({ at: o._wizPlaceholderCleared, key: 'wiz_placeholder_cleared', by: state.currentUserId || null, note: 'Строка «Услуга по проекту (импорт Wiz)» убрана — проект собран из услуг' });
  if (target > 0 && Math.abs(orderRevenue(o) - target) >= 0.005) projectSetTotal(o.id, target, { force: true });
  return true;
}
function wizImportCleanupAll() {
  // Owner only: the cleanup rewrites the project total, and the server refuses
  // a manager's save that changes a manual total, so the manager could not save
  // anything at all, a new project included (owner, 2026-11-30).
  if (currentUser()?.role !== 'owner') return false;
  let changed = false;
  (db?.orders || []).forEach(o => { if (wizImportCleanup(o)) changed = true; });
  return changed;
}

// ---------- РЕЖИМ ВНЕДРЕНИЯ (Owner, 2026-10-27) ----------
// «Мы должны сейчас внедрить CRM и внести задним числом заказы, а CRM мешает».
// While the owner keeps it on, the owner and the manager move projects to any
// stage without the step checks (KP, deposit, exact sizes, production,
// planned services, booking time), no messages go to clients, and closing an
// old project does not take film from today's stock.
function crmImportMode() {
  try { return crmTestingMode() || (db?.settings?.importMode?.on === true && ['owner', 'manager'].includes(currentUser()?.role)); } catch (_) { return false; }
}
// ---------- РЕЖИМ НАЛАДКИ (Owner, 2026-11-27) ----------
// «Пока мы тестируем — сними все ограничения, все. Потом добавим понятный
// блокер с запросом на редактирование». While the owner keeps it on, every
// employee edits any project (closed, paid, imported) and the server accepts
// the save without the business-rule checks; who may sign in and see money is unchanged.
function crmTestingMode() {
  try { return db?.settings?.testingMode?.on === true; } catch (_) { return false; }
}
function setCrmTestingMode(on) {
  if (currentUser()?.role !== 'owner') return;
  if (on && !confirm('Включить режим наладки?\n\nПока он включён, все сотрудники могут менять любые проекты — закрытые, оплаченные, перенесённые — и CRM не отклоняет сохранения проверками. Выключите, когда закончите тестировать.')) return;
  db.settings.testingMode = { on: !!on, at: new Date().toISOString(), by: state.currentUserId };
  save();
  render();
}
function setCrmImportMode(on) {
  if (currentUser()?.role !== 'owner') return;
  if (on && !confirm('Включить режим внедрения?\n\nПока он включён: проекты можно переводить на любой этап без проверок, клиентам ничего не отправляется, склад при закрытии старых проектов не списывается.\n\nВыключите, когда перенесёте старые заказы.')) return;
  db.settings.importMode = { on: !!on, at: new Date().toISOString(), by: state.currentUserId };
  save();
  render();
}
function crmImportBannerHtml() {
  // Owner, 2026-12-15: the yellow stripe is in the way. The mode itself is unchanged
  // (crmImportMode): stage checks are skipped, clients get no messages, and closing
  // an old project does not take film from stock. The owner still switches it in «Настройки».
  return '';
}
function crmImportModePanelHtml() {
  const on = db?.settings?.importMode?.on === true;
  const testing = crmTestingMode();
  return `<div class="crm-import-panel" data-testing-mode><div><b>🧪 Режим наладки — все ограничения сняты</b><p>На время тестирования CRM: все сотрудники меняют любые проекты (закрытые, оплаченные, перенесённые), этапы без проверок, сервер не отклоняет сохранения. Выключите, когда закончите.</p></div><button type="button" class="${testing ? 'btn-ghost' : 'btn-primary'}" onclick="setCrmTestingMode(${!testing})">${testing ? 'Выключить' : 'Включить'}</button></div>
  <div class="crm-import-panel"><div><b>🗂 Режим внедрения — перенос старых заказов</b><p>Для ввода заказов задним числом: любой этап без проверок КП, аванса, размеров и производства; клиентам не уходят SMS и письма; склад при закрытии не списывается. Включите на время переноса и выключите после.</p></div><button type="button" class="${on ? 'btn-ghost' : 'btn-primary'}" onclick="setCrmImportMode(${!on})">${on ? 'Выключить' : 'Включить'}</button></div>`;
}

/* ЗАРПЛАТА МОНТАЖНИКОВ (Owner, 2026-10-30): «смарт $5, защитка $3, солнцезащитная
 * $2.5, за сложность коэффициенты; силикон $1.5 за фут или $200 за день — что
 * больше; подключение зоны $50, блок $400; делится поровну на бригаду, старшему
 * +10%; минимум $200 бригаде за выезд; дальше 30 миль от офиса — $20 за час
 * дороги». Ставки — у услуг («За единицу работы»), правила — в «Люди и оплата».
 * Дорогу CRM считает сама по адресу (туда и обратно), менеджер может поправить. */
function installerPayRules() {
  const r = db.settings?.installerPayRules || {};
  const num = (v, d) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) && n >= 0 ? n : d; };
  return { minimumPerVisit: num(r.minimumPerVisit, 200), travelFreeMiles: num(r.travelFreeMiles, 30), travelPerHour: num(r.travelPerHour, 20) };
}
function installerComplexityFactor(o) {
  const k = Number(db.settings?.complexityCoefs?.[o?.complexity || 'standard']);
  return Number.isFinite(k) && k > 0 ? k : 1;
}
/** Item 10 stays off until the owner turns it on. Existing «includes» packages stay free add-ons. */
function bundleServicesOn() {
  return db.settings?.automations?.bundleServices === true;
}
function expandBundleLine(o, line) {
  if (!bundleServicesOn() || !o || !line) return;
  const offering = typeof serviceOffering === 'function' ? serviceOffering(line.offeringId) : null;
  if (!offering?.bundle || !Array.isArray(offering.bundleComponents) || !offering.bundleComponents.length) return;
  o.extraServices = o.extraServices || [];
  if (o.extraServices.some(item => item.bundleParentId === line.id)) return;
  const catalog = db.settings?.serviceOfferings || [];
  offering.bundleComponents.forEach(row => {
    const child = catalog.find(item => item && item.id === row.offeringId);
    if (!child || child.id === offering.id) return;
    const qty = Math.max(0, Number(line.qty) || 0);
    o.extraServices.push({
      id: uid(), quickProjectLine: true, bundleParentId: line.id, bundleComponent: true,
      serviceType: line.serviceType || '', offeringId: child.id, offeringName: child.name || child.id,
      label: child.name || child.id, qty, unit: child.unit || 'sqft', unitPrice: 0, price: 0,
      installerIds: [], startDate: line.startDate || '', endDate: line.endDate || '',
      offeringInstallerRate: Number(child.installerRatePerSqft) || 0,
    });
  });
}
/** Item 5 stays off until the owner turns it on. Off keeps the current ladder coefficients. */
function payrollPieceRateOn() {
  return db.settings?.automations?.payrollPieceRate === true;
}
function installerFrenchFactor(win) {
  const type = String(win?.winType || win?.type || '');
  return ['french_window', 'french_door_single', 'french_door_double', 'french_door'].includes(type) ? 1.2 : 1;
}
function installerWindowPayFactor(o, win) {
  return payrollPieceRateOn() ? installerFrenchFactor(win) : installerComplexityFactor(o);
}
/** Item 11 stays off until the owner turns it on. */
function marginGuardEnabled() {
  return db.settings?.automations?.marginFlag === true;
}
function marginGuardSettings() {
  const rules = db.settings?.businessRules || {};
  const taxPct = Number(rules.taxPercent);
  const floorPct = Number(rules.marginThresholdPercent);
  return {
    enabled: marginGuardEnabled(),
    taxPct: Number.isFinite(taxPct) && taxPct >= 0 ? taxPct : 25,
    floorPct: Number.isFinite(floorPct) && floorPct >= 0 ? floorPct : 20,
  };
}
function projectNetMargin(o) {
  const price = Math.max(0, Number(typeof orderRevenue === 'function' ? orderRevenue(o) : 0) || 0);
  let costs = { film: 0, consumables: 0, installers: 0, manager: 0, measurer: 0, manual: 0, gas: 0 };
  try { if (typeof orderPSS === 'function') costs = { ...costs, ...orderPSS(o) }; } catch (error) { /* keep zeros */ }
  const directCosts = Math.round(((Number(costs.film) || 0) + (Number(costs.consumables) || 0) + (Number(costs.installers) || 0) + (Number(costs.manager) || 0) + (Number(costs.measurer) || 0) + (Number(costs.manual) || 0) + (Number(costs.gas) || 0)) * 100) / 100;
  const rules = marginGuardSettings();
  const preTax = Math.round((price - directCosts) * 100) / 100;
  const tax = preTax > 0 ? Math.round(preTax * rules.taxPct) / 100 : 0;
  const net = Math.round((preTax - tax) * 100) / 100;
  const marginPct = price > 0 ? Math.round((net / price) * 1000) / 10 : 0;
  return { price, directCosts, preTax, tax, net, marginPct, floorPct: rules.floorPct, taxPct: rules.taxPct, redFlag: price > 0 && marginPct < rules.floorPct };
}
function marginGuardBlocks(o) {
  if (!marginGuardEnabled() || !o) return false;
  if (o.marginApproval?.status === 'approved') return false;
  try { return projectNetMargin(o).redFlag; } catch (error) { return false; }
}
function marginApprove(oid) {
  const o = getOrder(oid);
  if (!o || currentUser()?.role !== 'owner') return;
  o.marginApproval = { status: 'approved', at: new Date().toISOString(), by: currentUser()?.id || '' };
  save();
  if (typeof render === 'function') render();
}
function installPlanDayKeys(plan) {
  const start = new Date(plan?.installationAt || '');
  if (Number.isNaN(start.getTime())) return [];
  const end = installPlanEnd(plan) || start;
  const key = d => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  const keys = [key(start)];
  const cursor = new Date(start);
  while (true) {
    cursor.setDate(cursor.getDate() + 1);
    cursor.setHours(0, 0, 0, 0);
    if (Number.isNaN(cursor.getTime()) || cursor >= end) break;
    keys.push(key(cursor));
  }
  return keys;
}
/** Days the service of this window or line is on site (1 when not planned). */
function installServiceDays(o, item) {
  const group = projectServiceGroups(o).find(g => g.windows.includes(item) || g.lines.includes(item));
  return group ? Math.max(1, installPlanDayKeys(projectServiceAssignment(o, group)).length) : 1;
}
/** Trips to the object: the distinct installation days, at least one. */
function installTripCount(o) {
  const keys = new Set(projectServiceGroups(o).flatMap(group => installPlanDayKeys(projectServiceAssignment(o, group))));
  if (!keys.size) installPlanDayKeys({ installationAt: o?.installationAt }).forEach(k => keys.add(k));
  return Math.max(1, keys.size);
}
/** Whole-crew pay of a work line: units × rate, or the service's day minimum × days. */
function installerWorkLinePay(o, line) {
  const manual = typeof projectLineManualInstallerPay === 'function' ? projectLineManualInstallerPay(line) : null;
  if (manual != null) return manual;
  const rate = line.offeringId ? serviceOfferingInstallerRate(line) : installerAdditionalWorkRate(null, line.type);
  const pay = (Number(line.qty) || 0) * rate;
  const dayMin = Number(serviceOffering(line.offeringId)?.installerDayMinimum) || 0;
  return dayMin > 0 && pay > 0 ? Math.max(pay, dayMin * installServiceDays(o, line)) : pay;
}
function orderAdditionalWorkPayoutForUser(o, user, installerCount = 1) {
  return (o?.extraServices || []).filter(line => !line.quickProjectLine).reduce((sum, line) => {
    const crew = projectServiceCrew(o, line);
    if (user && !crew.includes(user.id)) return sum;
    return sum + installerWorkLinePay(o, line) / (user ? Math.max(1, crew.length) : installerCount);
  }, 0);
}
function orderQuickInstallerPayoutForUser(o, user) {
  const k = installerComplexityFactor(o);
  return projectQuickLines(o)
    .filter(line => line.unit === 'sqft' && (line.installerIds || []).includes(user?.id))
    .reduce((sum, line) => {
      const installerCount = Math.max(1, new Set(line.installerIds || []).size);
      return sum + (Number(line.qty) || 0) * installerRateForQuickLine(user, line) * k / installerCount;
    }, 0);
}
/** The crew's pay for the work, before the senior bonus and the road. */
function orderInstallerBrigadeBase(o) {
  const piece = typeof payrollPieceRateOn === 'function' && payrollPieceRateOn();
  const k = piece ? 1 : installerComplexityFactor(o);
  const film = measureAllWindows(o).length
    ? measureAllWindows(o).reduce((sum, { win }) => sum + windowActualAreaSqft(win) * installerRateForWindow(null, win) * (piece && typeof installerFrenchFactor === 'function' ? installerFrenchFactor(win) : 1), 0)
    : projectQuickLines(o).filter(line => line.unit === 'sqft').reduce((sum, line) => sum + (Number(line.qty) || 0) * installerRateForQuickLine(null, line), 0);
  return film * k + orderAdditionalWorkPayoutForUser(o, null, 1);
}
/** Road: hours there and back from the saved route, or the hours a manager typed. */
function installerTravel(o) {
  const rules = installerPayRules();
  const t = o?.travel || {};
  const miles = t.miles == null || t.miles === '' ? NaN : Number(t.miles);
  const manual = t.hours !== undefined && t.hours !== null && t.hours !== '';
  const hours = manual ? Math.max(0, Number(t.hours) || 0) : (Number(t.minutes) > 0 ? Math.round(Number(t.minutes) * 2 / 30) / 2 : 0);
  const far = Number.isFinite(miles) && miles > rules.travelFreeMiles;
  const paid = hours > 0 && (manual || far);
  const trips = installTripCount(o);
  return { miles: Number.isFinite(miles) ? miles : null, minutes: Number(t.minutes) || 0, hours, manual, far, trips, paid, perPerson: paid ? hours * rules.travelPerHour * trips : 0 };
}
/** Minimum top-up for the crew and the road per person. */
function installerVisitExtras(o) {
  const crew = [...new Set((o?.installerIds || []).filter(Boolean))];
  const travel = installerTravel(o);
  if (!crew.length) return { topUp: 0, travel: { ...travel, perPerson: 0 } };
  const floor = installerPayRules().minimumPerVisit * installTripCount(o);
  return { topUp: Math.max(0, floor - orderInstallerBrigadeBase(o)), travel };
}
/** Road distance and drive time from the office, counted once per address. */
async function projectTravelRefresh(oid, force = false) {
  const o = getOrder(oid);
  if (!o || typeof geocodeAddress !== 'function') return;
  const address = orderAddress(o, calendarClientForOrder(o));
  if (!address) return;
  if (!force && o.travel?.address === address && (o.travel.miles != null || o.travel.failed)) return;
  const done = (fields) => {
    const keepHours = o.travel?.address === address && o.travel?.hours != null ? { hours: o.travel.hours } : {};
    o.travel = { ...keepHours, address, at: new Date().toISOString(), ...fields };
    save();
    if (state._installWindow?.oid === oid && !state._installWindow?.key) installRerender();
  };
  try {
    const from = await geocodeAddress(officeOriginAddress());
    const to = await geocodeAddress(address);
    if (!from || from.notFound || !to || to.notFound) return done({ failed: true });
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=false`);
    const route = r.ok ? (await r.json())?.routes?.[0] : null;
    if (!route) return done({ failed: true });
    done({ miles: Math.round(route.distance / 1609.344 * 10) / 10, minutes: Math.round(route.duration / 60), failed: false });
  } catch (_) { done({ failed: true }); }
}
function projectTravelSetHours(oid, value) {
  const o = getOrder(oid);
  if (!o || !['owner', 'manager'].includes(currentUser()?.role)) return;
  o.travel = { ...(o.travel || {}) };
  if (value === '' || value == null) delete o.travel.hours;
  else o.travel.hours = Math.max(0, Math.round((Number(value) || 0) * 2) / 2);
  save();
  installRerender();
}
function installTravelHtml(o) {
  const t = installerTravel(o);
  const rules = installerPayRules();
  const money = orderUserCanSeeMoney(o, currentUser());
  const where = t.miles != null ? `${t.miles} ${projectPlural(Math.round(t.miles), 'миля', 'мили', 'миль')} от офиса${t.minutes ? ` · ~${t.minutes} мин в одну сторону` : ''}` : o.travel?.failed ? 'Маршрут по адресу не посчитался' : 'Считаем маршрут от офиса…';
  const verdict = t.paid
    ? `Оплачиваем дорогу: <b>${t.hours} ч</b> туда-обратно${t.trips > 1 ? ` × ${t.trips} выезда` : ''}${money ? ` = <b>${fmtMoney(t.perPerson)}</b> каждому` : ''}`
    : t.miles != null && !t.far ? `До ${rules.travelFreeMiles} миль дорога не оплачивается` : `Если объект дальше ${rules.travelFreeMiles} миль — впишите часы дороги`;
  return `<div class="install-travel">
    <div class="install-travel-top">🚗 ${academyEsc(where)}</div>
    <div class="install-travel-pay">${verdict}</div>
    <label class="install-travel-edit">Часы дороги туда-обратно<input type="number" min="0" step="0.5" inputmode="decimal" value="${t.manual ? t.hours : ''}" placeholder="${t.hours || 'авто'}" onchange="projectTravelSetHours('${o.id}', this.value)"></label>
  </div>`;
}
function ratesSetPayRule(key, value) {
  if (currentUser()?.role !== 'owner' || !['minimumPerVisit', 'travelFreeMiles', 'travelPerHour'].includes(key)) return;
  db.settings.installerPayRules = { ...installerPayRules(), [key]: Math.max(0, Number(value) || 0) };
  save();
}
function ratesSetSeniorPct(value) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.seniorInstallerBonusPct = Math.max(0, Math.min(100, Number(value) || 0));
  save();
}
function ratesPayRulesHtml() {
  const r = installerPayRules();
  const coefs = db.settings?.complexityCoefs || {};
  const field = (label, key, step, hint) => `<label class="rates-field">${label}<input type="number" min="0" step="${step}" inputmode="decimal" value="${r[key]}" onchange="ratesSetPayRule('${key}',this.value)">${hint ? `<small>${hint}</small>` : ''}</label>`;
  const coefText = ['ladder', 'tower', 'alpinism'].map(k => `${T('complexity' + k.charAt(0).toUpperCase() + k.slice(1))} ×${Number(coefs[k] ?? 1)}`).join(' · ');
  return `<div class="rates-group"><div class="rates-group-title">Правила для монтажников</div>
    <label class="rates-field">Старшему в бригаде, % сверху<input type="number" min="0" max="100" step="1" inputmode="decimal" value="${Number(db.settings?.seniorInstallerBonusPct ?? 10)}" onchange="ratesSetSeniorPct(this.value)"><small>Бригада делит сумму поровну, старший получает свою долю плюс этот процент.</small></label>
    ${field('Минимум бригаде за выезд, $', 'minimumPerVisit', '10', 'Если по ставкам вышло меньше — доплачиваем до минимума и делим поровну.')}
    ${field('Дорога оплачивается дальше, миль от офиса', 'travelFreeMiles', '1', 'Расстояние CRM считает сама по адресу объекта.')}
    ${field('Дорога, $ за час каждому', 'travelPerHour', '1', 'Часы туда и обратно за каждый день выезда. Менеджер может поправить в окне монтажа.')}
    <div class="rates-note">Сложность объекта умножает оплату за плёнку (sq ft): ${academyEsc(coefText)}. Коэффициенты те же, что в цене для клиента. Силикон, зоны и блоки — по своей ставке.</div>
  </div>`;
}

// ---------- БЫСТРЫЙ ВВОД ЗАКАЗОВ ЗАДНИМ ЧИСЛОМ (Owner, 2026-11-03) ----------
// «Чтобы менеджер мог внести заказ за прошлый месяц: услуга, плёнка,
// исполнитель, адрес, контакт, откуда лид — и на основании этого сформировать
// аналитику по услугам, проверить все формулы и зарплаты». Одна строка = один
// заказ. Ставки и цены берутся только из справочников («Ставки и расходы»,
// «Услуги и цены», склад) — панель ничего своего не считает: она создаёт
// обычный проект с быстрой позицией, закрывает его как выполненный и
// показывает, что по нему насчитали orderPSS / calcUserPayoutForPeriod.
function quickEntryMonthKey(value = new Date()) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function quickEntryMonthRange(key) {
  const [y, m] = String(key || quickEntryMonthKey()).split('-').map(Number);
  return { start: new Date(y, m - 1, 1, 0, 0, 0, 0), end: new Date(y, m, 0, 23, 59, 59, 999) };
}
function quickEntryMonthLabel(key) {
  const [y, m] = String(key).split('-').map(Number);
  const names = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
  return `${names[(m || 1) - 1]} ${y}`;
}
function quickEntryState() {
  if (!state.quickEntry) {
    const prev = new Date(); prev.setMonth(prev.getMonth() - 1);
    state.quickEntry = { month: quickEntryMonthKey(prev), form: quickEntryDefaultForm(), notice: '' };
  }
  return state.quickEntry;
}
// Owner, 2026-11-04/05: один проект = клиент + любое число услуг в ОДНОМ окне
// («+ услуга»). У каждой услуги своя дата, свои исполнители (или наёмный с
// фиксом) и свои расходники со склада. Форма только собирает факты; проект
// создаётся и закрывается тем же кодом, что и редактор исторического проекта
// (quickEntryNewOrder → closeQuickProjectAsCompletedWith), поэтому заморозка
// себестоимости и изоляция исторических проектов (PR #458) сохраняются.
function quickEntryDefaultForm(keep = {}) {
  const managers = quickEntryManagers();
  const currentOfficeUser = managers.find(user => user.id === currentUser()?.id);
  return {
    date: keep.date || localDateKey(), measurementDate: keep.measurementDate || '', manager: keep.manager || currentOfficeUser?.id || managers[0]?.id || '', method: keep.method || 'zelle',
    client: '', clientId: '', clientNewConfirmed: false, phone: '', street: '', city: '', source: 'google', site: 'RESIDENTIAL',
    measurer: keep.measurer || '', notes: '', paid: '', complexity: 'standard',
    // Owner, 2026-11-22: оплата подтверждается и попадает на счёт — баланс и прибыль считаются верно.
    account: keep.account || '', paidConfirmed: false,
    pricingMode: keep.pricingMode || 'auto', manualTotal: keep.manualTotal || '',
    lines: [quickEntryNewLine(keep)],
    // Owner, 2026-11-06: прямые расходы проекта — аренда, доставка, бензин, другое — списываются в этот проект.
    expenses: [],
  };
}
function quickEntryExpenses() { const f = quickEntryState().form; if (!Array.isArray(f.expenses)) f.expenses = []; return f.expenses; }
function quickEntryExpenseTypes() { return [['rent', 'Аренда'], ['delivery', 'Доставка'], ['gas', 'Бензин'], ['equipment', 'Оборудование'], ['other', 'Другое']]; }
function quickEntryAddExpense(type = 'other') {
  quickEntryReadForm();
  quickEntryExpenses().push({ key: uid(), type, label: '', amount: '' });
  preservePositionForNextRender();
  render();
}
function quickEntryRemoveExpense(j) {
  quickEntryReadForm();
  quickEntryExpenses().splice(j, 1);
  preservePositionForNextRender();
  render();
}
function quickEntryExpensesTotal(f = quickEntryState().form) {
  return (Array.isArray(f.expenses) ? f.expenses : []).reduce((sum, e) => sum + Math.max(0, Number(e.amount) || 0), 0);
}
function quickEntryNewLine(keep = {}) {
  return {
    key: uid(), date: keep.date || localDateKey(), endDate: keep.endDate || keep.date || localDateKey(), dir: keep.dir || '', // Owner, 2026-12-17: no direction until the manager picks one (it was the first one, «Смарт»).
    offering: '', film: '', filmManual: '', qty: '', price: '', installers: [], hired: '', hiredName: '', supplies: [],
  };
}
function quickEntryLines() {
  const f = quickEntryState().form;
  if (!Array.isArray(f.lines) || !f.lines.length) f.lines = [quickEntryNewLine({ date: f.date })];
  return f.lines;
}
function quickEntryManagers() {
  return db.users.filter(u => ['manager', 'owner'].includes(u.role) && u.active !== false);
}
function quickEntryMeasurers() {
  // Владелец может сам выезжать на замер. Это не меняет его основную роль и
  // не создаёт вторую карточку сотрудника.
  return db.users.filter(u => (['measurer', 'owner'].includes(u.role) || (typeof userHasRole === 'function' && userHasRole(u, 'measurer'))) && u.active !== false);
}
function quickEntrySources() {
  return [['google', 'Google Ads'], ['facebook', 'Facebook / Instagram'], ['website', 'Сайт'], ['referral', 'Рекомендация'], ['repeat', 'Повторный клиент'], ['cold_call', 'Холодный звонок'], ['direct', 'Прямой / другое']];
}
function quickEntrySourceLabel(key) {
  return (quickEntrySources().find(([id]) => id === key) || [])[1] || (key ? T('source' + key.charAt(0).toUpperCase() + key.slice(1)) : '') || key || '—';
}
function quickEntryCanUse() {
  return ['owner', 'manager'].includes(currentUser()?.role);
}
/** Читает форму из DOM в state, чтобы перерисовка (смена направления) не теряла ввод. */
function quickEntryReadForm() {
  const s = quickEntryState();
  const v = id => document.getElementById(id)?.value;
  const f = s.form;
  const keys = ['date','measurementDate','manager','method','account','client','clientId','phone','street','city','source','site','measurer','notes','paid','complexity','pricingMode','manualTotal'];
  keys.forEach(k => { const val = v('qe-' + k); if (val != null) f[k] = val; });
  const confirmedBox = document.getElementById('qe-paidConfirmed');
  if (confirmedBox) f.paidConfirmed = !!confirmedBox.checked;
  const clientNewConfirmed = v('qe-clientNewConfirmed');
  if (clientNewConfirmed != null) f.clientNewConfirmed = clientNewConfirmed === '1';
  quickEntryLines().forEach((line, i) => {
    ['date','endDate','dir','offering','film','filmManual','qty','price','hired','hiredName'].forEach(k => { const val = v(`qe-l${i}-${k}`); if (val != null) line[k] = val; });
    const boxes = [...document.querySelectorAll(`input[data-qe-installer][data-qe-line="${i}"]`)];
    if (boxes.length) line.installers = boxes.filter(b => b.checked).map(b => b.getAttribute('data-qe-installer'));
    (line.supplies || []).forEach((item, j) => {
      const sid = v(`qe-l${i}-s${j}-supplyId`); if (sid != null) item.supplyId = sid;
      const qty = v(`qe-l${i}-s${j}-qty`); if (qty != null) item.qty = qty;
    });
  });
  quickEntryExpenses().forEach((e, j) => {
    ['type', 'label', 'amount'].forEach(k => { const val = v(`qe-x${j}-${k}`); if (val != null) e[k] = val; });
  });
  return f;
}
function quickEntrySet(field, value) {
  const f = quickEntryReadForm();
  f[field] = value;
  preservePositionForNextRender();
  render();
}

/**
 * Historical entry uses the same client directory as ordinary Project intake.
 * Typing never creates a contact implicitly: the operator either selects one
 * visible existing card or explicitly confirms that this is a new client.
 */
function quickEntryClientInput(value) {
  const f = quickEntryState().form;
  f.client = String(value || '');
  f.clientId = '';
  f.clientNewConfirmed = false;
  const resultsNode = document.getElementById('qe-client-results');
  const newNode = document.getElementById('qe-client-new-state');
  if (newNode) newNode.innerHTML = '';
  if (!resultsNode) return;
  const query = f.client.trim();
  if (!query) { resultsNode.innerHTML = ''; resultsNode.style.display = 'none'; return; }
  const matches = searchClientsFuzzy(query);
  const matchRows = matches.map(client => {
    const address = clientAddressById(client, client.primaryAddressId) || clientAddressBook(client)[0] || null;
    return `<button type="button" class="qe-client-result" onclick="quickEntrySelectClient('${academyEsc(jsQuote(client.id))}')">
      <b>${academyEsc(client.name || 'Без имени')}</b>
      <span>${academyEsc([client.phone, client.email, address?.address].filter(Boolean).join(' · ') || 'контактные данные не заполнены')}</span>
      <em>Выбрать существующего клиента</em>
    </button>`;
  }).join('');
  const createLabel = matchRows
    ? `Не тот контакт? Всё равно создать нового «${academyEsc(query)}»`
    : `+ Создать нового клиента «${academyEsc(query)}»`;
  resultsNode.innerHTML = `${matchRows || '<div class="qe-client-empty">Совпадений не найдено.</div>'}<button type="button" class="qe-client-create" onclick="quickEntryConfirmNewClient()">${createLabel}</button>`;
  resultsNode.style.display = 'block';
}
function quickEntrySelectClient(clientId) {
  const f = quickEntryReadForm();
  const client = visibleClientsForUser().find(item => item.id === clientId);
  if (!client) { alert('Клиент недоступен. Обновите список контактов.'); return; }
  const address = prepareExistingClientForOrder(client);
  f.clientId = client.id;
  f.clientNewConfirmed = false;
  f.client = client.name || '';
  f.phone = client.phone || '';
  f.street = address?.street || client.addressStreet || address?.address || '';
  f.city = address?.city || client.addressCity || '';
  if (quickEntrySources().some(([id]) => id === client.source)) f.source = client.source;
  f.site = clientAccountType(client) === 'b2b' ? 'COMMERCIAL' : 'RESIDENTIAL';
  preservePositionForNextRender();
  render();
}
function quickEntryResetClient() {
  const f = quickEntryReadForm();
  Object.assign(f, { client: '', clientId: '', clientNewConfirmed: false, phone: '', street: '', city: '' });
  preservePositionForNextRender();
  render();
  setTimeout(() => document.getElementById('qe-client')?.focus(), 0);
}
function quickEntryConfirmNewClient() {
  const f = quickEntryReadForm();
  if (!String(f.client || '').trim()) { alert('Сначала введите имя клиента или название компании.'); return; }
  f.clientId = '';
  f.clientNewConfirmed = true;
  preservePositionForNextRender();
  render();
  setTimeout(() => document.getElementById('qe-phone')?.focus(), 0);
}
/**
 * Количество строки для расчёта и сохранения. У услуги без размеров (шт., выезд,
 * услуга) пустое количество при сумме больше нуля — это одна единица; у услуги
 * по площади sq ft обязательны. Owner, 2026-11-21.
 */
/** #577 (Owner, 2026-11-21): the quantity of a fixed-sum service reads «Кол-во, шт.», not «Кол-во, услуга». */
function quickEntryQtyUnit(offering) {
  const unit = offering ? serviceOfferingUnitShort(offering) : '';
  return !unit || unit === 'услуга' ? 'шт.' : unit;
}
function quickEntryEffectiveQty(line, offering = serviceOffering(line?.offering)) {
  const qty = Math.max(0, Number(line?.qty) || 0);
  if (qty > 0) return qty;
  // 1 подставляем только в пустое поле; явный 0 или минус остаётся ошибкой.
  const blank = String(line?.qty ?? '').trim() === '';
  return blank && offering && !serviceOfferingNeedsSizes(offering) && Number(line?.price) > 0 ? 1 : 0;
}
/** Почему строка не попадает в «Итог проекта» — чтобы сумма не пропадала молча. */
function quickEntryLineSkipReason(line) {
  const offering = serviceOffering(line?.offering);
  const anything = offering || Number(line?.price) > 0 || Number(line?.qty) > 0;
  if (!anything) return '';
  if (!offering) return line?.dir ? 'выберите услугу' : 'выберите направление';
  if (!(quickEntryEffectiveQty(line, offering) > 0)) return serviceOfferingNeedsSizes(offering) ? 'укажите sq ft' : 'укажите количество';
  if (!(Number(line.price) > 0)) return 'укажите сумму клиенту';
  const date = projectQuickDateValue(line.date);
  const endDate = projectQuickDateValue(line.endDate || line.date);
  if (!date || !endDate) return 'укажите даты работ';
  if (endDate < date) return 'окончание раньше начала';
  return '';
}
function quickEntrySetLine(i, field, value) {
  const f = quickEntryReadForm();
  const line = quickEntryLines()[i];
  if (!line) return;
  line[field] = value;
  if (field === 'date' && (!line.endDate || line.endDate < value)) line.endDate = value;
  if (field === 'dir') { line.offering = ''; line.film = ''; line.filmManual = ''; }
  if (field === 'offering') {
    // Материал принадлежит услуге, как в кассе: A1 → её плёнка 12 mil, силикон в пакете.
    const offering = serviceOffering(value);
    line.film = offering ? serviceOfferingDefaultFilmId(offering) || '' : '';
  }
  // Owner, 2026-11-21: «написал за электрику 1500… сумма не суммировалась» — у услуги
  // без размеров пустое количество при введённой сумме значит одну единицу.
  // Подставляем 1 только в пустое поле: явный 0 или минус остаются ошибкой.
  if (['offering', 'price'].includes(field) && String(line.qty ?? '').trim() === '') {
    const offering = serviceOffering(line.offering);
    if (offering && !serviceOfferingNeedsSizes(offering) && (field === 'offering' || Number(line.price) > 0)) line.qty = '1';
  }
  if (field === 'offering' || field === 'qty') {
    const offering = serviceOffering(line.offering);
    const range = offering ? projectServicePriceRange(offering) : null;
    const unit = Number(offering?.pricePerSqft) || Number(range?.min) || 0;
    if (unit && Number(line.qty) > 0 && !(Number(line.price) > 0)) line.price = String(Math.round(unit * Number(line.qty)));
    // Расходники по норме услуги (Owner, 2026-11-05): для услуги по замеру — строками
    // со склада под объём; у услуги без размеров норма сидит в её себестоимости.
    if (offering && serviceOfferingNeedsSizes(offering)) {
      line.supplies = serviceOfferingSupplyItemsFor(offering, line.qty, line.supplies).map(item => ({ key: item.id, supplyId: item.supplyId, qty: String(item.qty), auto: !!item.auto }));
    } else if (field === 'offering') {
      line.supplies = (line.supplies || []).filter(item => !item.auto);
    }
  }
  if (f.pricingMode === 'manual' && Number(f.manualTotal) > 0) quickEntryDistributeTotal(f, Number(f.manualTotal), false);
  preservePositionForNextRender();
  render();
}
/**
 * Owner, 2026-11-21: «не могу менять даты». Даты проекта — это самое раннее начало
 * и самое позднее окончание услуг. Новая дата проекта переносит те услуги, у которых
 * дата совпадала со старой (у единственной услуги — её), и не даёт окончанию стать
 * раньше начала.
 */
function quickEntrySetProjectDate(edge, value) {
  quickEntryReadForm();
  const lines = quickEntryLines();
  const next = projectQuickDateValue(value);
  if (!lines.length || !next) { preservePositionForNextRender(); render(); return; }
  const starts = lines.map(l => projectQuickDateValue(l.date)).filter(Boolean).sort();
  const ends = lines.map(l => projectQuickDateValue(l.endDate || l.date)).filter(Boolean).sort();
  const oldStart = starts[0] || '', oldEnd = ends[ends.length - 1] || '';
  const single = lines.length === 1;
  if (edge === 'start') {
    // Двигаем услуги, которые начинали проект, и все, что новая граница
    // «перешагнула» — иначе началом проекта стала бы другая услуга.
    lines.forEach(l => {
      const start = projectQuickDateValue(l.date);
      if (!single && start !== oldStart && !(start && start < next)) return;
      l.date = next;
      if (!l.endDate || projectQuickDateValue(l.endDate) < next) l.endDate = next;
    });
  } else if (edge === 'end') {
    const moved = lines.filter(l => {
      const end = projectQuickDateValue(l.endDate || l.date);
      return single || end === oldEnd || (end && end > next);
    });
    const tooEarly = moved.find(l => projectQuickDateValue(l.date) > next);
    if (tooEarly) {
      alert(`Дата завершения раньше начала услуги ${lines.indexOf(tooEarly) + 1}. Сначала поменяйте её начало.`);
      preservePositionForNextRender(); render(); return;
    }
    moved.forEach(l => { l.endDate = next; });
  }
  preservePositionForNextRender();
  render();
}
function quickEntryAddLine() {
  quickEntryReadForm();
  const lines = quickEntryLines();
  const last = lines[lines.length - 1];
  lines.push(quickEntryNewLine({ date: last?.date, endDate: last?.endDate, dir: last?.dir }));
  preservePositionForNextRender();
  render();
  setTimeout(() => document.getElementById(`qe-l${lines.length - 1}-offering`)?.focus(), 0);
}
function quickEntryRemoveLine(i) {
  quickEntryReadForm();
  const lines = quickEntryLines();
  if (lines.length <= 1) lines[0] = quickEntryNewLine({ date: lines[0].date, dir: lines[0].dir });
  else lines.splice(i, 1);
  preservePositionForNextRender();
  render();
}
function quickEntryAddSupply(i) {
  quickEntryReadForm();
  const line = quickEntryLines()[i];
  if (!line) return;
  const supply = ensureSupplies().find(item => Number(item.qty || 0) > 0) || ensureSupplies()[0] || null;
  line.supplies = Array.isArray(line.supplies) ? line.supplies : [];
  line.supplies.push({ key: uid(), supplyId: supply?.id || '', qty: '1' });
  preservePositionForNextRender();
  render();
}
function quickEntryRemoveSupply(i, j) {
  quickEntryReadForm();
  const line = quickEntryLines()[i];
  if (!line) return;
  line.supplies = (line.supplies || []).filter((_, idx) => idx !== j);
  preservePositionForNextRender();
  render();
}
/**
 * Что по одной услуге насчитают справочники: оплата монтажникам (ставка услуги
 * × объём, поровну на бригаду, старший +%), наёмный фиксом, плёнка с отходом по
 * закупке склада, расходники по их цене. Те же функции, что и в orderPSS —
 * здесь только показ до нажатия «Внести», ничего своего.
 */
function quickEntryLineCalc(line, complexity = quickEntryState().form.complexity) {
  const offeringId = line.offeringId || line.offering || '';
  const offering = serviceOffering(offeringId);
  const sized = offering ? serviceOfferingNeedsSizes(offering) : true;
  const catalogId = line.catalogId || (line.film && line.film !== '__manual' ? line.film : '') || '';
  const qty = quickEntryEffectiveQty(line, offering);
  const price = Number(line.price) || 0;
  const installers = [...new Set(line.installerIds || line.installers || [])].filter(Boolean);
  const ref = { offeringId, catalogId, serviceType: line.serviceType || line.dir, unit: sized ? 'sqft' : serviceOfferingUnit(offering) };
  const rate = sized ? installerRateForQuickLine(null, ref) : (Number(offering?.installerRatePerSqft) || 0);
  const complexityFactor = sized ? (typeof payrollPieceRateOn === 'function' && payrollPieceRateOn() ? 1 : (Number(db.settings?.complexityCoefs?.[complexity || 'standard']) || 1)) : 1;
  const n = Math.max(1, installers.length);
  let payout = 0;
  installers.forEach(id => { const u = getUser(id); if (u?.payConfig?.type === 'per_sqft') payout += qty * rate * complexityFactor / n * installerSeniorFactor(u); });
  const hired = Number(line.hired ?? line.hiredAmount) || 0;
  const catalog = sized && catalogId ? getCatalogItem(catalogId) : null;
  const film = catalog ? qty * quickFilmAllowanceFactor() * warehouseCatalogCostPerSqft(catalogId, true) : 0;
  const supplies = (line.supplyItems || line.supplies || []).reduce((sum, item) => {
    const supply = ensureSupplies().find(candidate => candidate.id === item.supplyId);
    return sum + (Number(item.qty) || 0) * (Number(supply?.costPerUnit) || 0);
  }, 0);
  const unitMaterial = !sized && offering ? qty * serviceOfferingMaterialCost({ offeringId }) : 0;
  const margin = price - payout - hired - film - supplies - unitMaterial;
  return { qty, price, rate, complexityFactor, n, payout, hired, film, supplies: supplies + unitMaterial, margin, marginPct: price > 0 ? margin / price : 0, sized };
}

/** Directory price before an optional project-total override. */
function quickEntryLineBasePrice(line) {
  const offering = serviceOffering(line.offering);
  const qty = Math.max(0, Number(line.qty) || 0);
  if (!offering || !(qty > 0)) return 0;
  const range = projectServicePriceRange(offering);
  const unit = Number(offering.pricePerSqft) || Number(range?.min) || 0;
  return Math.max(0, unit * qty);
}
/**
 * A typed project total is distributed over the service rows, never stored as a
 * second total beside them. The saved row prices therefore remain the only
 * source for proposal, payroll, warehouse cost and project economics.
 */
function quickEntryDistributeTotal(f, value, warn = true) {
  if (currentUser()?.role !== 'owner') {
    if (warn) alert('Итог проекта вручную может менять только владелец.');
    return false;
  }
  const target = Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
  const rows = quickEntryLines();
  if (!(target > 0) || !rows.length) { if (warn) alert('Введите итог проекта больше нуля.'); return false; }
  const bases = rows.map(line => Math.max(0, Number(line.price) || quickEntryLineBasePrice(line)));
  const basis = bases.reduce((sum, price) => sum + price, 0);
  if (!(basis > 0) || rows.some(line => !(quickEntryEffectiveQty(line) > 0) || !serviceOffering(line.offering))) {
    if (warn) alert('Сначала выберите услуги и укажите объём каждой услуги.');
    return false;
  }
  const prices = bases.map(price => Math.round(target * price / basis * 100) / 100);
  const anchor = bases.indexOf(Math.max(...bases));
  prices[anchor] = Math.round((prices[anchor] + target - prices.reduce((sum, price) => sum + price, 0)) * 100) / 100;
  rows.forEach((line, i) => { line.price = String(prices[i]); });
  f.pricingMode = 'manual';
  f.manualTotal = String(target);
  return true;
}
function quickEntryApplyManualTotal() {
  const f = quickEntryReadForm();
  if (!quickEntryDistributeTotal(f, f.manualTotal, true)) return;
  preservePositionForNextRender();
  render();
}
function quickEntrySetPricingMode(mode) {
  const f = quickEntryReadForm();
  if (mode === 'manual' && currentUser()?.role !== 'owner') return false;
  f.pricingMode = mode === 'manual' ? 'manual' : 'auto';
  if (f.pricingMode === 'auto') {
    quickEntryLines().forEach(line => { const price = quickEntryLineBasePrice(line); line.price = price > 0 ? String(Math.round(price * 100) / 100) : ''; });
    f.manualTotal = '';
  } else if (!(Number(f.manualTotal) > 0)) {
    f.manualTotal = String(quickEntryLines().reduce((sum, line) => sum + (Number(line.price) || quickEntryLineBasePrice(line)), 0) || '');
  }
  preservePositionForNextRender();
  render();
}
function quickEntrySetMonth(key) {
  quickEntryReadForm();
  quickEntryState().month = key;
  render();
}
/** Заказы месяца: выполненные (по дате монтажа), включая внесённые здесь. */
function quickEntryOrders(month = quickEntryState().month) {
  const { start, end } = quickEntryMonthRange(month);
  const done = new Set(['installation_done', 'act_signed', 'payment_received', 'completed', 'review_received']);
  return (db.orders || []).filter(o => {
    if (!done.has(o.status)) return false;
    const at = new Date(o.installationDoneAt || o.installationAt || o.paidAt || o.createdAt);
    return at >= start && at <= end;
  }).sort((a, b) => new Date(b.installationDoneAt || b.installationAt || b.createdAt) - new Date(a.installationDoneAt || a.installationAt || a.createdAt));
}
/**
 * Кнопка «удалить» в таблице выполненных проектов (Owner, 2026-11-21: функции не было,
 * кнопка не работала). Проект не стирается, а уходит в архив тем же окном, что и
 * черновики: он пропадает из денег и аналитики и восстанавливается из «Архива».
 */
function quickEntryRemove(oid) {
  if (currentUser()?.role !== 'owner') return;
  const o = getOrder(oid);
  if (!o || !o.quickEntry) return;
  openArchiveProjectModal(o.id);
}
function quickEntryDraftOrders() {
  // A historical draft may be older than the twelve-month analytics picker.
  // Keep every unfinished import reachable until the manager completes it,
  // but never reveal another manager's project in the continuation list.
  return visibleOrdersForUser().filter(o => o.quickEntryDraft && !o.quickProjectImportedCompleted)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}
/** Что CRM насчитала по заказу и что в этом подозрительно. */
function quickEntryEconomics(o) {
  const revenue = orderRevenue(o);
  const pss = orderPSS(o);
  const margin = revenue - pss.total;
  const marginPct = revenue > 0 ? margin / revenue : 0;
  const flags = [];
  const installers = [...new Set(o.installerIds || [])];
  if (installers.length && pss.installers <= 0) flags.push('монтажникам насчитано $0 — у услуги нет ставки или у человека не задана схема оплаты');
  installers.forEach(id => { const u = getUser(id); if (u && !u.payConfig?.type) flags.push(`${u.name}: схема оплаты не задана`); });
  const manager = getUser(o.managerId);
  if (manager && manager.payConfig?.type === 'commission' && !(Number(manager.payConfig.commissionPct) > 0)) flags.push(`${manager.name}: процент 0`);
  projectQuickLines(o).forEach(line => {
    const offering = serviceOffering(line.offeringId);
    const range = offering ? projectServicePriceRange(offering) : null;
    if (range && Number(range.min) > 0 && Number(line.qty) > 0 && Number(line.price) < Number(range.min) * Number(line.qty) - 0.5) flags.push(`${line.label}: цена ниже коридора (мин ${fmtMoney(Number(range.min) * Number(line.qty))})`);
    if (!line.catalogId && !projectQuickManualFilmName(line) && serviceOfferingNeedsSizes(offering) && !serviceOfferingNoFilm(offering)) flags.push(`${line.label}: плёнка не указана — материал $0`);
  });
  if (revenue > 0 && marginPct < 0.2) flags.push(`маржа ${(marginPct * 100).toFixed(0)} % — ниже 20 %`);
  if (orderDebt(o) > 0.5) flags.push(`остаток ${fmtMoney(orderDebt(o))} не оплачен`);
  return { revenue, pss, margin, marginPct, flags, payroll: pss.installers + pss.manager + pss.measurer };
}
function quickEntryAnalytics(orders) {
  const byDir = new Map();
  const bySource = new Map();
  let revenue = 0, margin = 0;
  orders.forEach(o => {
    const e = quickEntryEconomics(o);
    revenue += e.revenue; margin += e.margin;
    const key = o.serviceType || 'other';
    const d = byDir.get(key) || { key, title: primaryServiceInfo(key)?.title || key, count: 0, revenue: 0, margin: 0 };
    d.count += 1; d.revenue += e.revenue; d.margin += e.margin; byDir.set(key, d);
    const src = o.leadSource || getClient(o.clientId)?.source || 'direct';
    bySource.set(src, (bySource.get(src) || 0) + 1);
  });
  return { revenue, margin, directions: [...byDir.values()].sort((a, b) => b.revenue - a.revenue), sources: [...bySource.entries()].sort((a, b) => b[1] - a[1]) };
}
function quickEntryPeople(month) {
  const { start, end } = quickEntryMonthRange(month);
  return db.users.filter(u => u.active !== false && u.payConfig?.type && u.role !== 'client').map(u => {
    const pay = calcUserPayoutForPeriod(u.id, start, end);
    const pc = u.payConfig;
    const how = pc.type === 'salary' ? 'оклад' : pc.type === 'commission' ? managerPayTermsText(u) : pc.type === 'per_sqft' ? 'на сделке · по ставке услуги' : pc.type === 'fixed_per_job' ? `$${pc.fixedPerJob || 0} за заказ` : pc.type;
    return { user: u, total: pay.total, how, jobs: pay.breakdown.filter(b => b.orderId).length };
  }).filter(p => p.total > 0 || p.user.payConfig.type === 'salary').sort((a, b) => b.total - a.total);
}
function quickEntryFindOrCreateClient(f) {
  const selectedId = String(f.clientId || '').trim();
  if (selectedId) {
    const selected = visibleClientsForUser().find(client => client.id === selectedId);
    if (!selected) { alert('Выбранный клиент больше недоступен. Найдите его ещё раз.'); return null; }
    const street = String(f.street || '').trim(), city = String(f.city || '').trim();
    const address = buildAddress(street, city, 'CA', '', '');
    let addr = (selected.addresses || []).find(item => item.address === address || (street && item.street === street));
    if (!addr && address) {
      addr = makeClientAddressRecord({ label: 'Объект', street, city, state: 'CA', zip: '', address }, !(selected.addresses || []).length);
      selected.addresses = [...(selected.addresses || []), addr];
      if (!selected.primaryAddressId) selected.primaryAddressId = addr.id;
    }
    return { client: selected, address: addr || clientAddressById(selected, selected.primaryAddressId) || prepareExistingClientForOrder(selected) };
  }
  if (!f.clientNewConfirmed) {
    // Owner, 2026-11-21: «ввёл нового клиента — кнопки создать не видно». Если в CRM
    // нет похожего контакта ни по имени, ни по телефону, клиент создаётся сам; спрашиваем
    // только когда есть из кого выбрать, и сразу открываем список под полем.
    const name = String(f.client || '').trim();
    const phoneQuery = String(f.phone || '').trim();
    const candidates = [...new Map([...searchClientsFuzzy(name), ...(phoneQuery ? clientsMatchingContact(phoneQuery, '') : [])].map(c => [c.id, c])).values()];
    if (candidates.length) {
      alert(`Похожие клиенты уже есть в CRM: ${candidates.slice(0, 3).map(c => c.name || 'без имени').join(', ')}${candidates.length > 3 ? '…' : ''}. Выберите существующего клиента из найденных контактов или нажмите «Создать нового клиента».`);
      const input = document.getElementById('qe-client');
      if (input) { input.scrollIntoView({ block: 'center' }); input.focus(); }
      quickEntryClientInput(name);
      return null;
    }
    f.clientNewConfirmed = true;
  }
  const phone = String(f.phone || '').trim();
  const matches = phone ? clientsMatchingContact(phone, '') : [];
  if (matches.length > 1) { alert('Этот телефон есть у нескольких клиентов: ' + matches.map(c => c.name).join(', ') + '. Откройте «Клиенты» и объедините карточки.'); return null; }
  const street = String(f.street || '').trim(), city = String(f.city || '').trim();
  const address = buildAddress(street, city, 'CA', '', '');
  if (matches.length === 1) {
    const c = matches[0];
    let addr = (c.addresses || []).find(a => a.address === address || (street && a.street === street));
    if (!addr && address) { addr = makeClientAddressRecord({ label: 'Объект', street, city, state: 'CA', zip: '', address }, !(c.addresses || []).length); c.addresses = [...(c.addresses || []), addr]; if (!c.primaryAddressId) c.primaryAddressId = addr.id; }
    return { client: c, address: addr || clientAddressById(c, c.primaryAddressId) || prepareExistingClientForOrder(c) };
  }
  const addr = address ? makeClientAddressRecord({ label: 'Объект', street, city, state: 'CA', zip: '', address }, true) : null;
  const client = {
    id: 'c' + uid(), name: String(f.client || '').trim(), phone, email: '', address, whatsappPhone: phone,
    accountType: f.site === 'COMMERCIAL' ? 'b2b' : 'b2c', type: f.site === 'COMMERCIAL' ? 'commercial' : 'residential', relationshipType: f.source === 'repeat' ? 'regular' : 'one_time',
    preferredChannel: 'phone', preferredLanguage: 'en', smsConsent: false, emailOptOut: false, whatsappConsent: false,
    source: f.source || 'direct', primaryAddressId: addr?.id || null, addresses: addr ? [addr] : [],
    addressStreet: street, addressUnit: '', addressCity: city, addressState: 'CA', addressZip: '',
    referralCode: (client => client.substring(0, 3).toUpperCase() + '-' + Math.floor(Math.random() * 9000 + 1000))(String(f.client || 'CLI')),
    referredBy: null, createdAt: new Date().toISOString(), quickEntry: true,
  };
  db.clients.push(client);
  return { client, address: addr };
}
/** Заготовка исторического проекта: одна и та же для черновика и для ввода в одно окно. */
function quickEntryNewOrder(f, client, address, { managerId, date, measurementDate }) {
  const now = new Date().toISOString();
  const at = `${date}T12:00:00.000Z`;
  const num = 'R-' + date.slice(2).replace(/-/g, '') + '-' + String(projectNumberSequence()).padStart(3, '0');
  const o = {
    id: 'o' + uid(), number: num, clientId: client.id, status: 'new', managerId, measurerId: f.measurer || null, historicalMeasurementDate: measurementDate || null, installerIds: [],
    createdAt: at, pricePerM2: db.settings.pricePerM2, complexity: f.complexity || 'standard', distanceKm: 0, marketing: 0, paid: 0,
    paymentTerms: 'deposit_before_work', paymentTermsConfirmedAt: at, paymentTermsConfirmedBy: state.currentUserId,
    measurements: { rooms: [] }, siteType: normalizeOrderSiteType(f.site) || 'RESIDENTIAL',
    extraServices: [], extraExpenses: [], timeline: [{ at, key: 'orderCreated', by: state.currentUserId, note: 'Черновик выполненного проекта · перенос задним числом' }],
    notes: String(f.notes || '').trim(), offeringIds: [], offeringCatalogIds: {}, offeringUnits: {},
    offeringId: '', offeringName: '', serviceType: '', serviceTypes: [], serviceCategory: '',
    serviceWorkflow: [], leadIntentServiceType: '', leadIntentServiceLabel: '', leadSource: f.source || client.source || 'direct',
    leadIntentCapturedAt: at, leadIntentConfidence: 'captured', executionVariant: 'standard_project', executionVariantLabel: 'Стандартный проект', executionRoute: [],
    recommendedAddons: [], tags: [client.accountType].filter(Boolean), accountType: client.accountType, relationshipType: client.relationshipType,
    clientFlow: orderClientFlow(client.accountType, client.relationshipType), priceOverridePerSqft: null,
    quickEntry: true, quickEntryDraft: true, quickEntryAt: now, quickEntryBy: state.currentUserId,
  };
  if (address) stampOrderAddress(o, address);
  return o;
}
/** Создаёт черновик исторического проекта и передаёт его единому редактору услуг (путь без услуг в форме). */
function quickEntryCreateDraft() {
  if (!quickEntryCanUse()) return;
  const f = quickEntryReadForm();
  const actor = currentUser();
  const managerId = actor?.role === 'owner' ? f.manager : actor?.id;
  const date = projectQuickDateValue(f.date);
  const measurementDate = projectQuickDateValue(f.measurementDate);
  const problems = [];
  if (!date) problems.push('дата проекта');
  if (!String(f.client || '').trim()) problems.push('имя клиента');
  if (!String(f.phone || '').trim() && !String(f.street || '').trim()) problems.push('телефон или адрес');
  if (!managerId) problems.push('менеджер');
  if (f.measurer && !measurementDate) problems.push('фактическая дата замера');
  if (problems.length) { alert('Заполните: ' + problems.join(', ') + '.'); return; }
  const found = quickEntryFindOrCreateClient(f);
  if (!found) return;
  const { client, address } = found;
  const o = quickEntryNewOrder(f, client, address, { managerId, date, measurementDate });
  db.orders.push(o);
  save();
  const s = quickEntryState();
  s.form = quickEntryDefaultForm({ date: f.date, measurementDate: f.measurementDate, manager: managerId, measurer: f.measurer, method: f.method, account: f.account });
  s.notice = `${o.number} · ${client.name} — черновик создан`;
  openQuickProjectEntry(o.id);
}
/** Строка проекта из карточки услуги в форме: по замеру → quickProjectLine с плёнкой, без размеров → строка услуги из справочника. */
function quickEntryBuildLine(p) {
  const { line: src, date, endDate, offering, qty, price, installers, hired } = p;
  const supplyItems = (src.supplies || []).filter(item => item.supplyId && Number(item.qty) > 0).map(item => ({ id: 'qsi_' + uid(), supplyId: item.supplyId, qty: Number(item.qty), ...(item.auto ? { auto: true } : {}) }));
  let line;
  if (serviceOfferingNeedsSizes(offering)) {
    const noFilm = serviceOfferingNoFilm(offering);
    const film = !noFilm && src.film && src.film !== '__manual' ? getCatalogItem(src.film) : null;
    line = {
      id: uid(), quickProjectLine: true, serviceType: src.dir, offeringId: offering.id, offeringName: offering.name,
      catalogId: film?.id || '', manualFilmName: film || noFilm ? '' : String(src.filmManual || '').trim(), label: '',
      ...(noFilm ? { noFilm: true } : {}),
      qty, unit: 'sqft', unitPrice: qty > 0 ? price / qty : 0, price, pricingMode: 'total',
      startDate: date, endDate, installerIds: installers, supplyItems,
    };
    if (currentUser()?.role === 'owner') line.offeringInstallerRate = Number(offering.installerRatePerSqft) || 0;
    line.label = projectQuickLineLabel(line, film);
    projectEstimateSyncQuickLine(line);
  } else {
    line = projectOfferingLine(offering, qty, src.dir);
    line.price = price;
    line.unitPrice = qty > 0 ? price / qty : 0;
    Object.assign(line, { startDate: date, endDate, installerIds: installers, supplyItems });
  }
  if (hired > 0) line.hiredAmount = hired;
  return line;
}
async function quickEntryCommit({ closeProject = true } = {}) {
  if (!quickEntryCanUse()) return;
  if (quickEntryState().committing) return;
  const f = quickEntryReadForm();
  const actor = currentUser();
  const managerId = actor?.role === 'owner' ? f.manager : actor?.id;
  const measurementDate = projectQuickDateValue(f.measurementDate);
  const problems = [];
  if (!String(f.client || '').trim()) problems.push('имя клиента');
  if (!String(f.phone || '').trim() && !String(f.street || '').trim()) problems.push('телефон или адрес');
  if (!managerId) problems.push('менеджер');
  if (f.measurer && !measurementDate) problems.push('фактическая дата замера');
  // Каждая услуга — со своей датой, объёмом, суммой и тем, кто делал.
  const prepared = quickEntryLines().map((line, i) => {
    const n = `услуга ${i + 1}`;
    const date = projectQuickDateValue(line.date);
    const endDate = projectQuickDateValue(line.endDate || line.date);
    const offering = serviceOffering(line.offering);
    const qty = quickEntryEffectiveQty(line, offering), price = Number(line.price) || 0;
    const installers = [...new Set(line.installers || [])].filter(Boolean);
    const hired = Math.max(0, Number(line.hired) || 0);
    if (!date) problems.push(`${n}: дата начала работ`);
    if (!endDate) problems.push(`${n}: дата окончания работ`);
    if (date && endDate && endDate < date) problems.push(`${n}: окончание раньше начала`);
    if (!offering) problems.push(`${n}: услуга`);
    if (offering && serviceOfferingNeedsSizes(offering) && !serviceOfferingNoFilm(offering) && !line.film) problems.push(`${n}: плёнка`);
    if (offering && !serviceOfferingNoFilm(offering) && line.film === '__manual' && !String(line.filmManual || '').trim()) problems.push(`${n}: название плёнки`);
    if (!(qty > 0)) problems.push(`${n}: объём (sq ft / шт)`);
    if (!(price > 0)) problems.push(`${n}: сумма клиенту`);
    if (!installers.length && !(hired > 0)) problems.push(`${n}: хотя бы один исполнитель или наёмный с суммой`);
    if ((line.supplies || []).some(item => !item.supplyId || !(Number(item.qty) > 0))) problems.push(`${n}: незаполненный расходник`);
    return { line, date, endDate, offering, qty, price, installers, hired };
  });
  if (problems.length) { alert('Заполните: ' + problems.join(', ') + '.'); return; }
  const total = prepared.reduce((sum, p) => sum + p.price, 0);
  const paid = String(f.paid ?? '').trim() === '' ? total : Math.min(total, Math.max(0, Number(f.paid) || 0));
  if (closeProject && paid > 0 && !f.paidConfirmed) {
    alert(`Подтвердите оплату ${fmtMoney(paid)}: отметьте «Деньги получены» и выберите счёт. Если денег не было — поставьте «Оплачено» 0, проект закроется с долгом.`);
    return;
  }
  if (closeProject && paid > 0 && !f.account) { alert('Выберите счёт, на который пришли деньги.'); return; }
  const starts = prepared.map(p => p.date).sort();
  const ends = prepared.map(p => p.endDate).sort();
  const firstDate = starts[0], lastDate = ends[ends.length - 1];
  const found = quickEntryFindOrCreateClient(f);
  if (!found) return;
  const { client, address } = found;
  const o = quickEntryNewOrder(f, client, address, { managerId, date: firstDate, measurementDate });
  const now = new Date().toISOString();
  prepared.forEach(p => {
    const line = quickEntryBuildLine(p);
    o.extraServices.push(line);
    if (typeof expandBundleLine === 'function') expandBundleLine(o, line);
    // Наёмный специалист (электрик, подрядчик) — прямой расход проекта, как в карточке.
    if (p.hired > 0) {
      const expense = { id: uid(), type: 'subcontractor', label: `${String(p.line.hiredName || '').trim() || 'Наёмный специалист'} · ${line.label}`, amount: p.hired, projectDirect: true, date: p.date, createdAt: now, lineId: line.id };
      o.extraExpenses.push(expense);
      line.hiredExpenseId = expense.id;
    }
  });
  // Прямые расходы проекта (аренда, доставка, бензин, другое) — как в карточке «Прямые расходы».
  (Array.isArray(f.expenses) ? f.expenses : []).forEach(e => {
    const amount = Math.max(0, Number(e.amount) || 0);
    if (!amount) return;
    const typeLabel = (quickEntryExpenseTypes().find(([value]) => value === e.type) || ['other', 'Другое'])[1];
    o.extraExpenses.push({ id: uid(), type: quickEntryExpenseTypes().some(([value]) => value === e.type) ? e.type : 'other', label: String(e.label || '').trim() || typeLabel, amount, projectDirect: true, date: firstDate, createdAt: now });
  });
  syncProjectIncludedServices(o);
  projectEstimateSyncQuickServices(o);
  projectQuickSyncProjectInstallers(o);
  o.quickEntryPricingMode = f.pricingMode === 'manual' ? 'manual' : 'auto';
  if (o.quickEntryPricingMode === 'manual') o.manualProjectTotal = Math.round(total * 100) / 100;
  o.timeline[0].note = `Быстрый ввод в одно окно: ${(o.serviceTypes || []).map(d => primaryServiceInfo(d)?.title || d).join(' + ')} · ${prepared.length} ${projectPlural(prepared.length, 'услуга', 'услуги', 'услуг')}`;
  db.orders.push(o);
  const s = quickEntryState();
  const lastLine = prepared[prepared.length - 1].line;
  if (actor?.role !== 'owner' || !closeProject) {
    // Менеджер всегда оставляет черновик. Владелец может явно сохранить
    // заполненную карточку, не проводя склад, зарплату и финансовый результат.
    save();
    s.form = quickEntryDefaultForm({ date: lastLine.date, dir: lastLine.dir, measurementDate: f.measurementDate, manager: managerId, measurer: f.measurer, method: f.method, account: f.account });
    s.notice = actor?.role === 'owner'
      ? `${o.number} · ${client.name} · ${fmtMoney(total)} — черновик сохранён; склад и зарплата ещё не проведены`
      : `${o.number} · ${client.name} · ${fmtMoney(total)} — черновик сохранён, закроет владелец`;
    render();
    return;
  }
  const issues = projectQuickCompletionIssues(o);
  if (issues.length) {
    db.orders = db.orders.filter(item => item.id !== o.id);
    alert('Нельзя внести проект: ' + issues.join(', ') + '.');
    return;
  }
  // #587: сервер разрешает закрыть только тот исторический черновик, который
  // у него уже есть. Поэтому сначала подтверждённо сохраняем черновик и лишь
  // потом отдельным сохранением закрываем проект.
  const cloud = typeof cloudReady !== 'undefined' && cloudReady && typeof cloudPersistConfirmed === 'function';
  s.committing = true;
  try {
    save();
    if (cloud && !await cloudPersistConfirmed()) {
      s.form = quickEntryDefaultForm({ date: lastLine.date, dir: lastLine.dir, measurementDate: f.measurementDate, manager: managerId, measurer: f.measurer, method: f.method, account: f.account });
      s.notice = `${o.number} · ${client.name} — черновик ещё не сохранён на сервере, проект не закрыт. Когда вверху появится «Сохранено», закройте его в «Не завершён перенос».`;
      render();
      return;
    }
    // При конфликте ревизий cloudPersist() заменяет весь db слитой копией,
    // поэтому берём проект заново по id и закрываем именно текущий экземпляр.
    const current = db.orders.find(item => item.id === o.id);
    if (!current) {
      s.form = quickEntryDefaultForm({ date: lastLine.date, dir: lastLine.dir, measurementDate: f.measurementDate, manager: managerId, measurer: f.measurer, method: f.method, account: f.account });
      s.notice = `${o.number} · ${client.name} — черновик сохранён, но после обновления данных проект не найден, он не закрыт. Проверьте «Не завершён перенос».`;
      render();
      return;
    }
    const persistedDraft = cloud ? cloneCloudWorkspaceValue(cloudBaseSnapshot?.orders?.find(item => item.id === o.id) || null) : null;
    closeQuickProjectAsCompletedWith(current, { requestedPaid: paid, paidDate: lastDate, method: f.method || 'zelle', accountId: f.account || null, confirmed: !!f.paidConfirmed, silent: true });
    if (cloud && !await cloudPersistConfirmed()) {
      if (persistedDraft) {
        // Сервер не принял закрытие: возвращаем только этот проект к
        // сохранённому черновику. Остальные правки, сделанные за это время,
        // не трогаем.
        const index = db.orders.findIndex(item => item.id === o.id);
        if (index >= 0) db.orders[index] = persistedDraft;
        else db.orders.push(persistedDraft);
        save();
      }
      s.form = quickEntryDefaultForm({ date: lastLine.date, dir: lastLine.dir, measurementDate: f.measurementDate, manager: managerId, measurer: f.measurer, method: f.method, account: f.account });
      s.openProject = o.id;
      s.notice = `${o.number} · ${client.name} — черновик сохранён, но закрыть проект не удалось. Откройте его в «Не завершён перенос» и нажмите «Закрыть выполненный проект» ещё раз.`;
      render();
      return;
    }
    // Closed and confirmed by the server: now its film leaves the warehouse (Owner, 2026-12-04).
    if (historyIssueFilm(current, lastDate)) save();
  } finally {
    s.committing = false;
  }
  s.form = quickEntryDefaultForm({ date: lastLine.date, dir: lastLine.dir, measurementDate: f.measurementDate, manager: managerId, measurer: f.measurer, method: f.method, account: f.account });
  s.openProject = o.id;
  s.notice = `${o.number} · ${client.name} · ${prepared.length} ${projectPlural(prepared.length, 'услуга', 'услуги', 'услуг')} · ${fmtMoney(total)} — внесён`;
  render();
  setTimeout(() => document.getElementById('qe-client')?.focus(), 0);
}

/**
 * Живой итог утверждённого экрана. Это не вторая финансовая формула: временный
 * Project собирается из тех же строк, после чего его считают канонические
 * orderPSS() и projectProfitability(), как сохранённый Project.
 */
function quickEntryPreviewOrder(f = quickEntryState().form) {
  const prepared = quickEntryLines().map(line => {
    const offering = serviceOffering(line.offering);
    const qty = quickEntryEffectiveQty(line, offering);
    const price = Math.max(0, Number(line.price) || 0);
    const date = projectQuickDateValue(line.date);
    const endDate = projectQuickDateValue(line.endDate || line.date);
    if (!offering || !(qty > 0) || !(price > 0) || !date || !endDate || endDate < date) return null;
    return {
      line,
      offering,
      qty,
      price,
      date,
      endDate,
      installers: [...new Set(line.installers || [])].filter(Boolean),
      hired: Math.max(0, Number(line.hired) || 0),
    };
  }).filter(Boolean);
  const starts = prepared.map(item => item.date).sort();
  const ends = prepared.map(item => item.endDate).sort();
  const firstDate = starts[0] || localDateKey();
  const lastDate = ends[ends.length - 1] || firstDate;
  const now = new Date().toISOString();
  const order = {
    id: '__quick_entry_preview__', number: 'PREVIEW', status: 'completed',
    managerId: f.manager || null, measurerId: f.measurer || null,
    createdAt: `${firstDate}T12:00:00.000Z`, installationAt: `${firstDate}T12:00:00.000Z`, installationDoneAt: `${lastDate}T12:00:00.000Z`,
    complexity: f.complexity || 'standard', distanceKm: 0, marketing: 0, paid: 0,
    measurements: { rooms: [] }, extraServices: [], extraExpenses: [], installerIds: [],
    offeringIds: [], offeringCatalogIds: {}, offeringUnits: {}, serviceTypes: [],
    serviceType: prepared[0]?.line?.dir || '', quickEntry: true,
  };
  prepared.forEach(item => {
    const built = quickEntryBuildLine(item);
    order.extraServices.push(built);
    if (typeof expandBundleLine === 'function') expandBundleLine(order, built);
    if (item.hired > 0) order.extraExpenses.push({
      id: 'preview_' + uid(), type: 'subcontractor',
      label: `${String(item.line.hiredName || '').trim() || 'Наёмный специалист'} · ${built.label}`,
      amount: item.hired, projectDirect: true, date: item.date, createdAt: now, lineId: built.id,
    });
  });
  (Array.isArray(f.expenses) ? f.expenses : []).forEach(expense => {
    const amount = Math.max(0, Number(expense.amount) || 0);
    if (!amount) return;
    order.extraExpenses.push({ id: 'preview_' + uid(), type: expense.type || 'other', label: String(expense.label || '').trim(), amount, projectDirect: true, date: firstDate, createdAt: now });
  });
  syncProjectIncludedServices(order);
  projectEstimateSyncQuickServices(order);
  projectQuickSyncProjectInstallers(order);
  return order;
}
function quickEntryToggleProject(oid) {
  const s = quickEntryState();
  s.openProject = s.openProject === oid ? '' : oid;
  preservePositionForNextRender(); render();
}
/** Сводка по проверке формул за месяц: что панель нашла сама. */
function quickEntryChecks(orders) {
  const c = { projects: 0, payroll: 0, corridor: 0, material: 0, debt: 0, margin: 0 };
  orders.forEach(o => {
    const e = quickEntryEconomics(o);
    if (e.flags.length) c.projects += 1;
    e.flags.forEach(flag => {
      if (/насчитано \$0|схема оплаты|процент 0/.test(flag)) c.payroll += 1;
      else if (/ниже коридора/.test(flag)) c.corridor += 1;
      else if (/плёнка не указана/.test(flag)) c.material += 1;
      else if (/остаток/.test(flag)) c.debt += 1;
      else if (/маржа/.test(flag)) c.margin += 1;
    });
  });
  return c;
}
function quickEntryToggleFlags(oid) {
  const s = quickEntryState();
  s.openFlags = s.openFlags === oid ? '' : oid;
  preservePositionForNextRender(); render();
}
function renderQuickEntryLegacy() {
  if (!quickEntryCanUse()) return '<div class="card">Доступ только владельцу и менеджерам</div>';
  const s = quickEntryState();
  const f = s.form;
  const lines = quickEntryLines();
  const owner = currentUser()?.role === 'owner';
  const months = []; for (let i = 0; i < 12; i++) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - i); months.push(quickEntryMonthKey(d)); }
  const dirs = filmDirections();
  const installers = usersByRole('installer');
  const managers = quickEntryManagers();
  const managerChoices = owner ? managers : managers.filter(user => user.id === currentUser()?.id);
  const measurers = quickEntryMeasurers();
  const supplies = ensureSupplies();
  const coefs = db.settings.complexityCoefs || { standard: 1 };
  const coefName = k => ({ standard: 'Стандарт', ladder: 'Стремянка', tower: 'Тура', alpinism: 'Промальп', lift: 'Подъёмник' })[k] || (T(k) === k ? k : T(k));
  const toneOf = dir => typeof rpDir === 'function' ? rpDir(dir) : { color: '#2563eb', tint: '#eff6ff' };
  const opt = (value, label, current) => `<option value="${academyEsc(value)}" ${String(value) === String(current) ? 'selected' : ''}>${academyEsc(label)}</option>`;

  // Одна услуга проекта: направление → услуга → материал услуги → объём → сумма → дата; исполнители; расходники.
  const lineHtml = (line, i) => {
    const offerings = line.dir ? serviceOfferingsFor(serviceOfferingDirection(line.dir)) : [];
    const offering = serviceOffering(line.offering);
    const sized = offering ? serviceOfferingNeedsSizes(offering) : true;
    const films = offering && sized ? projectQuickLineFilms({ serviceType: line.dir, offeringId: line.offering, catalogId: line.film }, { allowOutOfStock: true }) : [];
    const tone = toneOf(line.dir);
    const range = offering ? projectServicePriceRange(offering) : null;
    const actualUnit = Number(line.qty) > 0 ? (Number(line.price) || 0) / Number(line.qty) : 0;
    const unitHint = offering ? `${actualUnit > 0 ? `сейчас ${fmtMoney(actualUnit)} · ` : ''}прайс ${fmtMoney(Number(offering.pricePerSqft) || Number(range?.min) || 0)} / ${serviceOfferingNeedsSizes(offering) ? 'sq ft' : academyEsc(serviceOfferingUnitShort(offering))}${range?.min ? ` · минимум ${fmtMoney(range.min)}` : ''}` : 'выберите услугу';
    const calc = quickEntryLineCalc(line, f.complexity);
    const hiredOn = Number(line.hired) > 0;
    const calcParts = [];
    const seniorInCrew = (line.installers || []).some(id => typeof teamIsSeniorInstaller === 'function' && teamIsSeniorInstaller(getUser(id)));
    if ((line.installers || []).length) calcParts.push(`З/п монтаж: <b>${fmtMoney(calc.payout)}</b> <span>(${fmtMoney(calc.rate)}/sq ft × ${calc.qty}${calc.complexityFactor !== 1 ? ` × ${calc.complexityFactor} сложность` : ''} ${calc.n > 1 ? `÷ ${calc.n}` : ''}${seniorInCrew ? ` · ⭐ старшему +${Number(db.settings?.seniorInstallerBonusPct ?? 10)} %` : ''})</span>`);
    if (hiredOn) calcParts.push(`Наёмный: <b>${fmtMoney(calc.hired)}</b>`);
    if (calc.film > 0) calcParts.push(`Плёнка: <b>${fmtMoney(calc.film)}</b> <span>(с отходом, по закупке)</span>`);
    if (calc.supplies > 0) calcParts.push(`Расходники: <b>${fmtMoney(calc.supplies)}</b>${!sized && offering && serviceOfferingHasSupplies(offering) ? ` <span>(по норме услуги: ${academyEsc(serviceOfferingSupplies(offering).filter(x => x.supply).map(x => `${x.supply.name} ${x.qtyPerUnit} ${supplyUnitLabel(x.supply.unit)}/${serviceOfferingUnitShort(offering)}`).join(', '))})</span>` : ''}`);
    if (calc.price > 0) calcParts.push(`Маржа строки: <b class="${calc.marginPct >= 0.2 ? 'qe-ok' : 'qe-warn'}">${fmtMoney(calc.margin)} · ${(calc.marginPct * 100).toFixed(0)} %</b>`);
    return `<div class="qe-svc" style="--qe-color:${academyEsc(tone.color)};--qe-tint:${academyEsc(tone.tint)}">
      <div class="qe-svc-head"><span class="qe-num">${i + 1}</span>
        <div class="qe-grid qe-grid-line">
          <label>Начало работ<input id="qe-l${i}-date" type="date" value="${academyEsc(line.date)}" onchange="quickEntrySetLine(${i}, 'date', this.value)"></label>
          <label>Окончание<input id="qe-l${i}-endDate" type="date" min="${academyEsc(line.date)}" value="${academyEsc(line.endDate || line.date)}" onchange="quickEntrySetLine(${i}, 'endDate', this.value)"></label>
          <label>Направление<select id="qe-l${i}-dir" onchange="quickEntrySetLine(${i}, 'dir', this.value)">${line.dir ? '' : '<option value="" selected disabled>Выберите направление</option>'}${dirs.map(d => opt(d.id, d.title, line.dir)).join('')}</select></label>
          <label>Услуга<select id="qe-l${i}-offering" onchange="quickEntrySetLine(${i}, 'offering', this.value)"><option value="">${!line.dir ? 'Сначала направление' : offerings.length ? 'Выберите услугу' : 'В направлении нет услуг — добавьте в «Услуги и цены»'}</option>${offerings.map(item => opt(item.id, `${item.name} · ${fmtMoney(Number(item.pricePerSqft) || 0)}/${serviceOfferingNeedsSizes(item) ? 'sq ft' : serviceOfferingUnitShort(item)}`, line.offering)).join('')}</select></label>
          ${sized && offering && serviceOfferingNoFilm(offering) ? `<label>Материал услуги<input readonly value="без плёнки · работа по площади${serviceOfferingHasSupplies(offering) ? ', расходники ниже' : ''}"></label>` : sized ? `<label>${offering ? `Материал услуги${serviceOfferingIncludes(offering).length ? ` · в пакете: ${academyEsc(serviceOfferingIncludes(offering).map(c => c.name).join(', '))}` : ''}` : 'Материал'}<select id="qe-l${i}-film" onchange="quickEntrySetLine(${i}, 'film', this.value)" ${offering ? '' : 'disabled'}><option value="">${offering ? 'выберите плёнку' : 'сначала услуга'}</option>${films.map(film => { const st = warehouseCatalogStockStats(film.id); return opt(film.id, `${catalogLabel(film)}${st.availableSqft > 0 ? ` · ${st.availableSqft.toFixed(0)} sq ft на складе` : ' · под заказ'}`, line.film); }).join('')}${opt('__manual', 'Другая — вписать название', line.film)}</select></label>` : `<label>Материал услуги<input readonly value="${academyEsc(offering && serviceOfferingIncludes(offering).length ? `в пакете: ${serviceOfferingIncludes(offering).map(c => c.name).join(', ')}` : (Number(offering?.materialCostPerUnit) > 0 ? `себестоимость ${fmtMoney(Number(offering.materialCostPerUnit))} / ${serviceOfferingUnitShort(offering)}` : 'Материал не нужен, только работа'))}"></label>`}
          ${line.film === '__manual' ? `<label>Название плёнки<input id="qe-l${i}-filmManual" value="${academyEsc(line.filmManual)}" placeholder="например, 3M Prestige 70"></label>` : ''}
          <label>Кол-во, ${sized ? 'sq ft' : academyEsc(quickEntryQtyUnit(offering))}<input id="qe-l${i}-qty" type="number" min="0" step="0.1" value="${academyEsc(line.qty)}" placeholder="${sized ? '' : '1'}" onchange="quickEntrySetLine(${i}, 'qty', this.value)"></label>
          <label>Сумма клиенту, $<input id="qe-l${i}-price" type="number" min="0" step="1" value="${academyEsc(line.price)}" onchange="quickEntrySetLine(${i}, 'price', this.value)"><span class="qe-hint">${unitHint}</span></label>
        </div>
        <button type="button" class="qe-x" title="Убрать услугу" onclick="quickEntryRemoveLine(${i})">×</button>
      </div>
      <div class="qe-svc-body">
        <div class="qe-field"><span>Исполнители</span><div class="qe-checks">${installers.map(u => `<label class="qe-check ${(line.installers || []).includes(u.id) ? 'on' : ''}"><input type="checkbox" data-qe-installer="${u.id}" data-qe-line="${i}" ${(line.installers || []).includes(u.id) ? 'checked' : ''} onchange="quickEntryReadForm(); preservePositionForNextRender(); render()">${academyEsc(typeof installerPickLabel === "function" ? installerPickLabel(u) : u.name)}${!u.payConfig?.type ? ' <small>нет схемы оплаты</small>' : ''}</label>`).join('') || '<span class="qe-muted">Нет монтажников в команде</span>'}
          <span class="qe-hired ${hiredOn ? 'on' : ''}"><input id="qe-l${i}-hiredName" value="${academyEsc(line.hiredName)}" placeholder="наёмный (электрик…)" title="Кто делал со стороны"><input id="qe-l${i}-hired" type="number" min="0" step="1" value="${academyEsc(line.hired)}" placeholder="$ фикс" title="Сколько заплатили наёмному" onchange="quickEntrySetLine(${i}, 'hired', this.value)"></span>
        </div></div>
        <div class="qe-field"><span>Расходники · со склада</span><div class="qe-supplies">${(line.supplies || []).map((item, j) => { const sp = supplies.find(x => x.id === item.supplyId); return `<span class="qe-supply ${item.auto ? 'qe-supply-auto' : ''}" title="${item.auto ? 'по норме услуги' : ''}">${item.auto ? '<em>норма</em>' : ''}<select id="qe-l${i}-s${j}-supplyId">${opt('', 'Выберите', item.supplyId)}${supplies.map(x => opt(x.id, `${x.name} · ${fmtMoney(Number(x.costPerUnit) || 0)}/${supplyUnitLabel(x.unit)}`, item.supplyId)).join('')}</select><input id="qe-l${i}-s${j}-qty" type="number" min="0" step="0.01" value="${academyEsc(item.qty)}" title="Количество">${sp ? `<em>${fmtMoney((Number(item.qty) || 0) * (Number(sp.costPerUnit) || 0))}</em>` : ''}<button type="button" class="qe-x" title="Убрать" onclick="quickEntryRemoveSupply(${i}, ${j})">×</button></span>`; }).join('')}<button type="button" class="qe-link" onclick="quickEntryAddSupply(${i})">${supplies.length ? '+ расходник' : '+ расходник (склад пуст — заведите в «Склад»)'}</button></div></div>
      </div>
      ${calcParts.length ? `<div class="qe-calc">${calcParts.join('<i></i>')}</div>` : ''}
    </div>`;
  };

  // Живой итог считает тот же Project и те же функции, что закрытие: никакой
  // отдельной арифметики экрана, которая потом расходится со складом/зарплатой.
  const previewOrder = quickEntryPreviewOrder(f);
  const previewPss = orderPSS(previewOrder);
  const previewProfitability = projectProfitability(previewOrder);
  const total = orderRevenue(previewOrder);
  const material = previewPss.film + previewPss.consumables + previewPss.extraServicesCost;
  const labor = previewPss.installers + previewPss.measurer;
  const managerPay = previewPss.manager;
  const projectExpenses = previewPss.gas + previewPss.rent + previewPss.manual + previewPss.marketing;
  const previewMargin = previewProfitability.grossProfit;
  // Owner, 2026-11-21: «резерв $10 287 при выручке $6 000». Постоянные расходы месяца
  // делятся между проектами месяца по выручке; первый внесённый проект месяца несёт их
  // целиком. Поэтому главная цифра — прибыль проекта, а доля постоянных показана
  // отдельно, с основанием, и считается неточной, пока в месяце мало проектов.
  const fixedShare = previewProfitability.fixedAllocation;
  const taxShare = previewProfitability.taxAllocation;
  const projectProfit = previewMargin - taxShare;
  const monthProjects = previewProfitability.projectCount;
  const fewMonthProjects = monthProjects < 3;
  const fixedBasis = `${previewProfitability.monthLabel}: постоянные ${fmtMoney(previewProfitability.fixedPool)} делятся между ${monthProjects} ${projectPlural(monthProjects, 'проектом', 'проектами', 'проектами')} месяца по выручке, доля этого проекта ${Math.round((previewProfitability.revenueShare || 0) * 100)} %`;
  const skippedLines = lines.map((l, i) => ({ i, reason: quickEntryLineSkipReason(l) })).filter(x => x.reason);
  const estimatedNet = previewProfitability.netProfit;
  const dates = lines.map(l => projectQuickDateValue(l.date)).filter(Boolean).sort();
  const endDates = lines.map(l => projectQuickDateValue(l.endDate || l.date)).filter(Boolean).sort();
  const paidShown = String(f.paid ?? '').trim() === '' ? total : Math.min(total, Math.max(0, Number(f.paid) || 0));
  const selectedClient = f.clientId ? visibleClientsForUser().find(client => client.id === f.clientId) : null;
  const selectedClientAddress = selectedClient ? (clientAddressById(selectedClient, selectedClient.primaryAddressId) || clientAddressBook(selectedClient)[0] || null) : null;
  const clientPicker = selectedClient ? `<label class="qe-client-picker">Клиент
      <input id="qe-client" type="hidden" value="${academyEsc(f.client)}"><input id="qe-clientId" type="hidden" value="${academyEsc(f.clientId)}"><input id="qe-clientNewConfirmed" type="hidden" value="0">
      <div class="qe-client-selected"><div><b>✓ ${academyEsc(selectedClient.name || 'Без имени')}</b><span>${academyEsc([selectedClient.phone, selectedClient.email, selectedClientAddress?.address].filter(Boolean).join(' · ') || 'контактные данные не заполнены')}</span></div><button type="button" onclick="quickEntryResetClient()">Сменить</button></div>
    </label>` : `<label class="qe-client-picker">Клиент
      <input id="qe-client" value="${academyEsc(f.client)}" placeholder="Начните вводить имя, телефон или компанию" autocomplete="off" oninput="quickEntryClientInput(this.value)" onfocus="if(this.value.trim()) quickEntryClientInput(this.value)">
      <input id="qe-clientId" type="hidden" value=""><input id="qe-clientNewConfirmed" type="hidden" value="${f.clientNewConfirmed ? '1' : '0'}">
      <div id="qe-client-results" class="qe-client-results" style="display:none"></div>
      <div id="qe-client-new-state">${f.clientNewConfirmed ? '<span class="qe-client-new">Новый клиент · CRM проверит телефон перед сохранением</span>' : String(f.client || '').trim() ? `<button type="button" class="qe-client-create" onclick="quickEntryConfirmNewClient()">+ Создать нового клиента «${academyEsc(String(f.client).trim())}»</button>` : '<span class="qe-client-help">Выберите контакт из CRM. Если его нет — создайте нового или просто впишите имя: без похожих контактов клиент создастся сам.</span>'}</div>
    </label>`;
  const form = `<section class="qe-form" onkeydown="if(event.key==='Enter'&&event.target.tagName==='INPUT'&&event.target.id!=='qe-client'){event.preventDefault();quickEntryCommit({ closeProject: false });}">
    <div class="qe-section-head"><b>1. Проект и клиент</b><span>Один проект — много услуг</span></div>
    <div class="qe-grid qe-grid-a">
      ${clientPicker}
      <label>Телефон<input id="qe-phone" value="${academyEsc(f.phone)}" placeholder="+1 310 …" inputmode="tel"></label>
      <label>Адрес объекта<input id="qe-street" value="${academyEsc(f.street)}" placeholder="улица, дом"></label>
      <label>Город<input id="qe-city" value="${academyEsc(f.city)}" placeholder="Los Angeles"></label>
      <label>Откуда лид<select id="qe-source">${quickEntrySources().map(([id, label]) => opt(id, label, f.source)).join('')}</select></label>
      <label>Объект<select id="qe-site">${opt('RESIDENTIAL', 'Жилой', f.site)}${opt('COMMERCIAL', 'Коммерческий', f.site)}</select></label>
      <label>Менеджер<select id="qe-manager" ${owner ? '' : 'disabled title="Менеджер создаёт исторический проект только на себя"'} onchange="quickEntrySet('manager', this.value)">${managerChoices.map(u => opt(u.id, `${u.name}${u.payConfig?.type === 'commission' ? ` · ${u.payConfig.commissionPct || 0} %` : u.payConfig?.type === 'salary' ? ' · оклад' : ''}`, f.manager)).join('')}</select></label>
      <label>Дата начала проекта<input id="qe-projectStart" type="date" value="${academyEsc(dates[0] || '')}" onchange="quickEntrySetProjectDate('start', this.value)"><span class="qe-hint">Меняет даты услуг ниже. У каждой услуги можно поставить свои</span></label>
      <label>Дата завершения<input id="qe-projectEnd" type="date" min="${academyEsc(dates[0] || '')}" value="${academyEsc(endDates[endDates.length - 1] || '')}" onchange="quickEntrySetProjectDate('end', this.value)"></label>
    </div>
    <div class="qe-section-head"><b>2. Как вводим сумму клиенту</b><span>В CRM остаётся одна итоговая цена</span></div>
    <div class="qe-pricing">
      <input id="qe-pricingMode" type="hidden" value="${academyEsc(f.pricingMode || 'auto')}">
      <div class="qe-pricing-tabs" role="group" aria-label="Способ ввода суммы проекта">
        <button type="button" class="${f.pricingMode !== 'manual' ? 'on' : ''}" onclick="quickEntrySetPricingMode('auto')">Авто · сумма из услуг</button>
        ${owner ? `<button type="button" class="${f.pricingMode === 'manual' ? 'on' : ''}" onclick="quickEntrySetPricingMode('manual')">Итог проекта вручную</button>` : ''}
      </div>
      ${owner && f.pricingMode === 'manual' ? `<div class="qe-manual-total"><label>Итоговая сумма проекта, $<input id="qe-manualTotal" type="number" min="0" step="1" inputmode="decimal" value="${academyEsc(f.manualTotal || total)}" placeholder="${total || 0}"></label><button type="button" class="btn-primary" onclick="quickEntryApplyManualTotal()">Распределить по услугам</button><span>CRM пропорционально изменит суммы строк и покажет новую цену за sq ft / единицу. Зарплата, склад и расходы продолжат считаться по своим правилам.</span></div>` : `<input id="qe-manualTotal" type="hidden" value=""><div class="qe-pricing-note">Сумма проекта складывается из услуг по ценам справочника. Цену каждой строки можно поправить отдельно.</div>`}
    </div>
    <div class="qe-section-head"><b>3. Услуги проекта · ${lines.length}</b><span>У каждой — материал, даты, исполнители и своя зарплата</span></div>
    ${lines.map(lineHtml).join('')}
    <button type="button" class="qe-add" onclick="quickEntryAddLine()">+ Добавить услугу</button>
    <div class="qe-section-head"><b>4. Прямые расходы проекта</b><span>Списываются в этот проект и уменьшают прибыль</span></div>
    <div class="qe-expenses">
      <div class="qe-expenses-head"><span>Аренда, доставка, бензин и другое</span><small>наёмный подрядчик указывается внутри своей услуги</small></div>
      ${quickEntryExpenses().map((e, j) => `<div class="qe-expense">
        <select id="qe-x${j}-type">${quickEntryExpenseTypes().map(([value, label]) => opt(value, label, e.type)).join('')}</select>
        <input id="qe-x${j}-label" value="${academyEsc(e.label || '')}" placeholder="что именно · например, тура 2 дня">
        <input id="qe-x${j}-amount" type="number" min="0" step="1" value="${academyEsc(e.amount)}" placeholder="$" onchange="quickEntryReadForm(); preservePositionForNextRender(); render();">
        <button type="button" class="qe-x" onclick="quickEntryRemoveExpense(${j})" title="Убрать">×</button>
      </div>`).join('')}
      <div class="qe-expense-add">${quickEntryExpenseTypes().map(([value, label]) => `<button type="button" class="qe-link" onclick="quickEntryAddExpense('${value}')">+ ${label.toLowerCase()}</button>`).join('')}</div>
    </div>
    <div class="qe-grid qe-grid-c">
      <label>Замерщик<select id="qe-measurer" onchange="quickEntrySet('measurer', this.value)"><option value="">не было замера</option>${measurers.map(u => opt(u.id, `${u.name}${u.role === 'owner' ? ' · владелец' : ''}`, f.measurer)).join('')}</select></label>
      ${f.measurer ? `<label>Фактическая дата замера<input id="qe-measurementDate" type="date" value="${academyEsc(f.measurementDate || '')}"></label>` : ''}
      <label>Сложность объекта<select id="qe-complexity" onchange="quickEntrySet('complexity', this.value)">${Object.entries(coefs).map(([k, v]) => opt(k, `${coefName(k)} ×${v}`, f.complexity)).join('')}</select><span class="qe-hint">умножает оплату монтажа плёнки</span></label>
      <label>Оплачено, $<input id="qe-paid" type="number" min="0" step="1" value="${academyEsc(f.paid)}" placeholder="= ${fmtMoney(total)}" onchange="quickEntrySet('paid', this.value)"></label>
      <label>Как<select id="qe-method">${PAYMENT_METHODS.map(m => opt(m.id, m.label, f.method)).join('')}</select></label>
      <label>Куда пришли деньги<select id="qe-account"><option value="">выберите счёт</option>${financePaymentAccounts().map(a => opt(a.id, a.name, f.account)).join('')}</select></label>
      <label class="qe-confirm"><input id="qe-paidConfirmed" type="checkbox" ${f.paidConfirmed ? 'checked' : ''} onchange="quickEntrySet('paidConfirmed', this.checked)"> Деньги получены — подтверждаю</label>
      <label>Заметка<input id="qe-notes" value="${academyEsc(f.notes)}" placeholder="необязательно"></label>
    </div>
    ${s.notice ? `<div class="qe-notice">✓ ${academyEsc(s.notice)}</div>` : ''}
  </section>`;

  const orders = quickEntryOrders(s.month);
  const drafts = quickEntryDraftOrders();
  const rows = orders.map(o => {
    const e = quickEntryEconomics(o);
    const c = getClient(o.clientId);
    const qlines = projectHistoricalEntryLines(o);
    const label = qlines.length ? qlines.map(l => l.label).join(', ') : orderServiceSummaryLabel(o);
    const qty = qlines.length ? `${qlines.reduce((sum, l) => sum + (Number(l.qty) || 0), 0).toFixed(0)} sq ft` : `${orderActualAreaSqft(o).toFixed(0)} sq ft`;
    const crew = (o.installerIds || []).map(id => getUser(id)?.name).filter(Boolean).join(', ') || '—';
    const dirKeys = [...new Set(qlines.map(l => l.serviceType).filter(Boolean))];
    if (!dirKeys.length) dirKeys.push(o.serviceType);
    const dots = dirKeys.map(k => `<span class="qe-dot" style="background:${academyEsc(toneOf(k).color)}"></span>`).join('');
    const range = projectQuickDateRange(o);
    const when = range.startDate && range.endDate && range.startDate !== range.endDate ? `${fmtDate(range.startDate)} → ${fmtDate(range.endDate)}` : fmtDate(o.installationDoneAt || o.installationAt || o.createdAt);
    const bad = e.flags.length > 0;
    const openFlags = s.openFlags === o.id;
    const openProject = s.openProject === o.id;
    const multi = qlines.length > 1;
    const detail = openProject ? qlines.map((l, i) => {
      const lc = quickEntryLineCalc(l, o.complexity);
      const lcrew = (l.installerIds || []).map(id => getUser(id)?.name).filter(Boolean).join(', ');
      const hiredRows = (o.extraExpenses || []).filter(x => x.type === 'subcontractor' && (x.lineId === l.id || String(x.label || '').endsWith(l.label)));
      const hiredSum = hiredRows.reduce((sum, x) => sum + (Number(x.amount) || 0), 0);
      return `<tr class="qe-line"><td></td><td>${fmtDate(l.startDate || l.endDate || o.installationAt)}</td><td colspan="2"><span class="qe-dot" style="background:${academyEsc(toneOf(l.serviceType).color)}"></span>${i + 1} · ${academyEsc(l.label)}</td><td>${academyEsc(l.catalogId ? catalogLabel(getCatalogItem(l.catalogId)) : projectQuickManualFilmName(l) || (l.unit && l.unit !== 'sqft' ? serviceOfferingUnitShort(l) : '—'))}</td><td class="r">${(Number(l.qty) || 0).toFixed(0)} ${academyEsc(l.unit === 'sqft' ? 'sq ft' : serviceOfferingUnitShort(l))}</td><td class="r">${fmtMoney(Number(l.price) || 0)}</td><td>${academyEsc(lcrew || hiredRows.map(x => x.label.split(' · ')[0]).join(', ') || '—')}</td><td class="r">${fmtMoney(lc.payout + hiredSum)}</td><td class="r">${fmtMoney(lc.film + lc.supplies)}</td><td></td></tr>`;
    }).join('') : '';
    return `<tr class="${bad ? 'qe-bad' : ''} ${openProject ? 'qe-open' : ''}">
      <td>${qlines.length ? `<button type="button" class="qe-link qe-caret" onclick="quickEntryToggleProject('${o.id}')">${openProject ? '▾' : '▸'}</button>` : ''}</td>
      <td>${when}</td>
      <td><a href="#/order/${o.id}" onclick="openOrder('${o.id}'); return false;">${academyEsc(c?.name || 'Без клиента')}</a><div class="qe-muted">${academyEsc(o.addressCity || o.address || '')}</div></td>
      <td>${academyEsc(quickEntrySourceLabel(o.leadSource || c?.source))}</td>
      <td>${dots}${multi ? `${qlines.length} ${projectPlural(qlines.length, 'услуга', 'услуги', 'услуг')}<div class="qe-muted">${academyEsc(label)}</div>` : academyEsc(label)}</td>
      <td class="r">${qty}</td>
      <td class="r"><b>${fmtMoney(e.revenue)}</b>${orderDebt(o) > 0.5 ? `<div class="qe-muted">долг ${fmtMoney(orderDebt(o))}</div>` : ''}</td>
      <td>${academyEsc(crew)}<div class="qe-muted">м. ${academyEsc(getUser(o.managerId)?.name || '—')}</div></td>
      <td class="r">${fmtMoney(e.payroll + e.pss.manual)}<div class="qe-muted">${fmtMoney(e.pss.installers)} + ${fmtMoney(e.pss.manager)}${e.pss.manual > 0 ? ` + ${fmtMoney(e.pss.manual)}` : ''}</div></td>
      <td class="r">${fmtMoney(e.pss.film + e.pss.consumables)}</td>
      <td class="r ${e.marginPct >= 0.2 ? 'qe-ok' : 'qe-warn'}">${(e.marginPct * 100).toFixed(0)} %</td>
      <td class="qe-actions">${bad ? `<button type="button" class="qe-link qe-warn" onclick="quickEntryToggleFlags('${o.id}')">${e.flags.length} ${projectPlural(e.flags.length, 'вопрос', 'вопроса', 'вопросов')}</button>` : ''}${owner && o.quickEntry ? `<button type="button" class="qe-link" onclick="quickEntryRemove('${o.id}')">удалить</button>` : ''}</td>
    </tr>${detail}${openFlags ? `<tr class="qe-flags"><td colspan="12"><b>Что проверить по ${academyEsc(o.number)}:</b> ${e.flags.map(academyEsc).join(' · ')}</td></tr>` : ''}`;
  }).join('');
  const a = quickEntryAnalytics(orders);
  const people = quickEntryPeople(s.month);
  const fund = people.reduce((sum, p) => sum + p.total, 0);
  const totalPayroll = orders.reduce((sum, o) => sum + quickEntryEconomics(o).payroll, 0);
  const totalMaterial = orders.reduce((sum, o) => { const p = quickEntryEconomics(o).pss; return sum + p.film + p.consumables; }, 0);
  const lineCount = orders.reduce((sum, o) => sum + Math.max(1, projectQuickLines(o).length), 0);
  const maxRev = Math.max(1, ...a.directions.map(d => d.revenue));
  const sampleOrder = orders.find(o => o.id === s.openProject) || orders[0];
  const sample = sampleOrder ? quickEntryEconomics(sampleOrder) : null;
  const checks = quickEntryChecks(orders);
  const pd = db.settings.pricingDefaults || {};
  const seniorPct = Number(db.settings?.seniorInstallerBonusPct) || 0;
  const liveSummary = `<section class="card qe-current-summary">
    <div class="qe-current-summary-head"><div><span class="qe-kicker">Итог проекта</span><small>CRM считает тем же механизмом, что склад и зарплата</small></div><span class="qe-current-status">Черновик · в расчёты не входит</span></div>
    <div class="qe-row qe-summary-client"><span>Клиенту</span><b>${fmtMoney(total)}</b></div>
    <div class="qe-row"><span>Оплачено</span><b>${fmtMoney(paidShown)}</b></div>
    <div class="qe-row"><span>Материалы</span><b>− ${fmtMoney(material)}</b></div>
    <div class="qe-row"><span>Зарплата монтажников и замерщика</span><b>− ${fmtMoney(labor)}</b></div>
    <div class="qe-row"><span>Менеджер</span><b>− ${fmtMoney(managerPay)}</b></div>
    <div class="qe-row"><span>Расходы проекта и реклама</span><b>− ${fmtMoney(projectExpenses)}</b></div>
    <div class="qe-summary-profit">
      <div class="qe-row"><span>Валовая прибыль</span><b>${fmtMoney(previewMargin)}</b></div>
      <div class="qe-row"><span>Налог (резерв)</span><b>− ${fmtMoney(taxShare)}</b></div>
      <div class="qe-row qe-total"><span>Прибыль проекта</span><b>${fmtMoney(projectProfit)}</b></div>
      <div class="qe-row qe-summary-fixed" style="${fewMonthProjects ? 'opacity:.6' : ''}"><span>Доля постоянных расходов месяца</span><b>− ${fmtMoney(fixedShare)}</b></div>
      <div class="qe-row qe-summary-fixed" style="${fewMonthProjects ? 'opacity:.6' : ''}"><span>Чистая после постоянных расходов</span><b>${fmtMoney(estimatedNet)}</b></div>
      <div class="qe-muted" style="font-size:.75rem">${academyEsc(fixedBasis)}${fewMonthProjects ? '. Пока в месяце меньше трёх проектов, эта цифра неточная' : ''}.</div>
    </div>
    ${skippedLines.length ? `<div class="qe-summary-warn qe-summary-skipped">${skippedLines.map(x => `Услуга ${x.i + 1} не входит в сумму: ${academyEsc(x.reason)}`).join('<br>')}</div>` : ''}
    <div class="qe-summary-warn">Перед закрытием CRM проверит даты, исполнителей, ставки, материал и оплату. Только после закрытия проект попадёт в склад, зарплату и аналитику.</div>
    <div class="qe-summary-actions">
      <button type="button" class="btn-ghost" onclick="quickEntryCommit({ closeProject: false })">Сохранить черновик</button>
      ${owner ? '<button type="button" class="btn-primary" onclick="quickEntryCommit()">Закрыть выполненный проект</button>' : ''}
    </div>
  </section>`;

  return `<div class="qe">
    <div class="qe-top">
      <div><span class="qe-kicker">Выполненные проекты · новый ввод</span><h2 class="qe-title">Внести выполненный проект</h2><div class="qe-muted">Один клиент → один проект → любое число услуг. У каждой услуги свои даты, материал, исполнители и расходы.</div></div>
      <label class="qe-month">Месяц<select onchange="quickEntrySetMonth(this.value)">${months.map(m => opt(m, quickEntryMonthLabel(m), s.month)).join('')}</select></label>
      ${typeof crmImportModePanelHtml === 'function' && !crmImportMode() ? '<span class="qe-pill">Совет: включите «Режим внедрения» в настройках, чтобы в карточках не было проверок</span>' : ''}
    </div>
    <div class="qe-body">
      <div class="qe-main">
        ${form}
        ${drafts.length ? `<section class="card qe-table-card"><div class="qe-table-head"><b>Не завершён перенос · ${drafts.length}</b><span class="qe-muted">Черновики не участвуют в зарплате и аналитике</span></div><div class="space-y-2">${drafts.map(o => { const c = getClient(o.clientId); return `<div class="qe-row"><span><b>${academyEsc(o.number)}</b> · ${academyEsc(c?.name || 'Без клиента')}<small>${academyEsc(orderAddress(o, c) || 'адрес не указан')}</small></span><span><button type="button" class="btn-primary text-sm" onclick="openQuickProjectEntry('${o.id}')">Продолжить →</button>${owner ? `<button type="button" class="btn-ghost text-sm" onclick="openArchiveProjectModal('${o.id}')">В архив</button>` : ''}</span></div>`; }).join('')}</div></section>` : ''}
        <section class="card qe-table-card">
          <div class="qe-table-head"><b>${quickEntryMonthLabel(s.month)} · ${orders.length} ${projectPlural(orders.length, 'проект', 'проекта', 'проектов')} · ${lineCount} ${projectPlural(lineCount, 'услуга', 'услуги', 'услуг')}</b><span class="qe-muted">▸ раскрыть проект — услуги по датам · красная строка — CRM насчитала что-то подозрительное, нажмите «вопросы»</span></div>
          <div class="qe-table-wrap"><table class="qe-table">
            <thead><tr><th></th><th>Даты</th><th>Клиент</th><th>Лид</th><th>Услуги · плёнка</th><th class="r">Объём</th><th class="r">Сумма</th><th>Исполнители · менеджер</th><th class="r">З/п</th><th class="r">Материалы</th><th class="r">Маржа</th><th></th></tr></thead>
            <tbody>${rows || `<tr><td colspan="12" class="qe-muted" style="padding:18px 12px">За ${quickEntryMonthLabel(s.month).toLowerCase()} выполненных заказов нет — внесите первый выше.</td></tr>`}</tbody>
          </table></div>
          <div class="qe-table-foot"><span></span><b>Итого: ${fmtMoney(a.revenue)} · материалы ${fmtMoney(totalMaterial)} · з/п по заказам ${fmtMoney(totalPayroll)} · маржа ${fmtMoney(a.margin)} · ${a.revenue > 0 ? (a.margin / a.revenue * 100).toFixed(0) : 0} %</b></div>
        </section>
      </div>
      <aside class="qe-side">
        ${liveSummary}
        ${sample ? `<section class="card"><span class="qe-kicker">${academyEsc(sampleOrder.number)} · как посчитано</span>
          <div class="qe-row"><span>Выручка</span><b>${fmtMoney(sample.revenue)}</b></div>
          <div class="qe-row"><span>Монтаж (ставка услуги × объём, поровну на бригаду${seniorPct ? `, старший +${seniorPct} %` : ''})</span><b>${fmtMoney(sample.pss.installers)}</b></div>
          <div class="qe-row"><span>Менеджер (% от выручки)</span><b>${fmtMoney(sample.pss.manager)}</b></div>
          <div class="qe-row"><span>Плёнка (закупка со склада + отход)</span><b>${fmtMoney(sample.pss.film)}</b></div>
          <div class="qe-row"><span>Расходники услуг</span><b>${fmtMoney(sample.pss.consumables)}</b></div>
          ${sample.pss.manual > 0 ? `<div class="qe-row"><span>Наёмные и прямые расходы</span><b>${fmtMoney(sample.pss.manual)}</b></div>` : ''}
          <div class="qe-row"><span>Прочее (бензин, аренда, реклама)</span><b>${fmtMoney(sample.pss.total - sample.pss.installers - sample.pss.manager - sample.pss.film - sample.pss.consumables - sample.pss.manual)}</b></div>
          <div class="qe-row qe-total"><span>Маржа</span><b class="${sample.marginPct >= 0.2 ? 'qe-ok' : 'qe-warn'}">${fmtMoney(sample.margin)} · ${(sample.marginPct * 100).toFixed(0)} %</b></div>
          <div class="qe-muted">Оклады в проект не входят — они в постоянных расходах месяца.</div></section>` : ''}
        <section class="card"><span class="qe-kicker">${quickEntryMonthLabel(s.month)} по направлениям</span>
          ${a.directions.map(d => { const t = toneOf(d.key); return `<div class="qe-bar-row"><div class="qe-bar-top"><span><span class="qe-dot" style="background:${academyEsc(t.color)}"></span>${academyEsc(d.title)} · ${d.count}</span><b>${fmtMoney(d.revenue)} · ${d.revenue > 0 ? (d.margin / d.revenue * 100).toFixed(0) : 0} %</b></div><div class="qe-bar"><i style="width:${(d.revenue / maxRev * 100).toFixed(0)}%;background:${academyEsc(t.color)}"></i></div></div>`; }).join('') || '<div class="qe-muted">Пока пусто</div>'}
          ${a.sources.length ? `<div class="qe-row"><span>Лиды</span><b>${a.sources.map(([k, n]) => `${academyEsc(quickEntrySourceLabel(k))} ${n}`).join(' · ')}</b></div>` : ''}
          ${orders.length ? `<div class="qe-row"><span>Средний чек проекта</span><b>${fmtMoney(a.revenue / orders.length)} · ${(lineCount / orders.length).toFixed(1)} ${projectPlural(Math.round(lineCount / orders.length) || 1, 'услуга', 'услуги', 'услуг')}</b></div>` : ''}
        </section>
        <section class="card"><span class="qe-kicker">Люди за ${quickEntryMonthLabel(s.month).toLowerCase()}</span>
          ${people.map(p => `<div class="qe-row"><span>${academyEsc(p.user.name)} <small>${academyEsc(p.how)}${p.jobs ? ` · ${p.jobs} ${projectPlural(p.jobs, 'заказ', 'заказа', 'заказов')}` : ''}</small></span><b>${fmtMoney(p.total)}</b></div>`).join('') || '<div class="qe-muted">У сотрудников не заданы схемы оплаты — «Ставки и расходы → Люди и оплата»</div>'}
          <div class="qe-row qe-total"><span>Фонд оплаты</span><b>${fmtMoney(fund)}${a.revenue > 0 ? ` · ${(fund / a.revenue * 100).toFixed(0)} % выручки` : ''}</b></div>
          <button type="button" class="btn-ghost" onclick="state.view='payroll'; render();">Открыть зарплату →</button>
        </section>
        <section class="card"><span class="qe-kicker">Как считает CRM</span>
          <div class="qe-row"><span>Монтажник на сделке</span><b>ставка услуги / sq ft × объём, поровну на бригаду</b></div>
          <div class="qe-row"><span>Старший монтажник</span><b>${seniorPct ? `+${seniorPct} % к своей доле` : 'надбавка не задана'}</b></div>
          <div class="qe-row"><span>Наёмный</span><b>фикс на строке услуги → прямой расход</b></div>
          <div class="qe-row"><span>Менеджер на проценте</span><b>% от выручки проекта${!(Number(pd.managerPct) > 0) ? '' : ` (по умолчанию ${pd.managerPct} %)`}</b></div>
          <div class="qe-row"><span>Оклады</span><b>в постоянных, не на проекте</b></div>
          <div class="qe-row"><span>Расходы проекта</span><b>аренда, доставка, бензин, другое — прямо в проект</b></div>
          <div class="qe-row"><span>Плёнка</span><b>объём + отход плёнки × закупка склада</b></div>
          <div class="qe-row"><span>Расходники</span><b>количество × цена со склада</b></div>
          <div class="qe-muted">Все ставки — «Ставки и расходы», цены и коридоры — «Услуги и цены», закупка — «Склад».</div>
        </section>
        <section class="card qe-checks-card"><span class="qe-kicker">Проверка формул · ${academyEsc(quickEntryMonthLabel(s.month).toLowerCase())}</span>
          <div class="qe-row"><span>проектов с вопросами</span><b class="${checks.projects ? 'qe-warn' : ''}">${checks.projects}</b></div>
          <div class="qe-row"><span>з/п насчитано $0 или нет схемы оплаты</span><b class="${checks.payroll ? 'qe-warn' : ''}">${checks.payroll}</b></div>
          <div class="qe-row"><span>цена ниже коридора услуги</span><b class="${checks.corridor ? 'qe-warn' : ''}">${checks.corridor}</b></div>
          <div class="qe-row"><span>плёнка не указана — материал $0</span><b class="${checks.material ? 'qe-warn' : ''}">${checks.material}</b></div>
          <div class="qe-row"><span>маржа ниже 20 %</span><b class="${checks.margin ? 'qe-warn' : ''}">${checks.margin}</b></div>
          <div class="qe-row"><span>остаток не оплачен</span><b class="${checks.debt ? 'qe-warn' : ''}">${checks.debt}</b></div>
        </section>
      </aside>
    </div>
  </div>`;
}

// ---------- ПЕРЕНОС НАПРАВЛЕНИЯ ПРОЕКТА (Owner, 2026-11-03) ----------
// «Ошибочно ввёл проект как солнцезащитный, внёс размеры, а по факту это
// защитная — и нет возможности удалить или сменить». Размеры окон — труд
// замерщика, они остаются; меняется направление: окна переходят в новое,
// услуги старого направления снимаются (у нового свои), материал подбирается
// заново.
// Owner, 2026-11-22 (#592): «С TintWiz загрузил проекты, но они там
// неправильно: там солнцезащитные, а по факту приватная — нужна возможность
// менять направление». Направление меняется и на закрытом проекте (монтаж
// сделан, оплачен). У закрытого проекта деньги не трогаются: цена, плёнка,
// оплаты, акт и выплаты остаются как были, меняется только направление. То,
// что привязано к услуге справочника старого направления, на закрытом проекте
// остаётся на месте — снять её значило бы поменять сумму и зарплату.
function projectDirectionCanMove(o, user = currentUser()) {
  // A closed project stays locked for a manager without the owner's grant.
  return !!o && !!user && orderUserCanSeeMoney(o, user) && !(typeof projectEditLocked === 'function' && projectEditLocked(o, user));
}
function projectDirectionMoveTargets(o, fromKey) {
  const have = new Set(projectDirectionGroups(o).map(direction => direction.key));
  return ORDER_PRIMARY_SERVICES.filter(service => !service.general && service.id !== fromKey && !have.has(service.id));
}
function projectDirectionMoveHtml(o, fromKey) {
  const targets = projectDirectionMoveTargets(o, fromKey);
  if (!targets.length) return '';
  const from = ORDER_PRIMARY_SERVICES.find(service => service.id === fromKey);
  const closed = CLOSED_PROJECT_STATUSES.includes(o.status);
  const hint = closed
    ? 'Проект закрыт: сумма, оплаты, акт и выплаты не изменятся. Окна и строки перейдут в новое направление вместе со своей ценой и плёнкой.'
    : 'Размеры окон и помещения останутся. Услуги и плёнка этого направления снимутся — у нового направления свои, выберите их заново.';
  return `<details class="rp-dirwin-move" ${closed || o._importSource === 'wiz' ? 'open' : ''}><summary>${closed ? 'Сменить направление' : 'Ошиблись направлением? Перенести'} «${academyEsc(from?.title || fromKey)}» в другое…</summary>
    <p class="rp-dirwin-hint">${hint}</p>
    <div class="rp-dirwin-move-row">${targets.map(service => { const tone = typeof rpDir === 'function' ? rpDir(service.id) : { color: '#2563eb', tint: '#eff6ff' }; return `<button type="button" class="rp-dirwin-pick" style="border-left:4px solid ${academyEsc(tone.color)}" onclick="projectDirectionMove('${o.id}','${jsQuote(fromKey)}','${jsQuote(service.id)}')"><b>${service.icon || ''} ${academyEsc(service.title)}</b><span>перенести сюда</span></button>`; }).join('')}</div>
  </details>`;
}
/** Windows of the direction: an old window without its own direction belongs to the project's direction. */
function projectDirectionMoveWindows(o, fromKey) {
  const defaultScope = orderMeasureScope(o);
  return measureAllWindows(o).filter(({ win }) => (win.measureScope || defaultScope) === fromKey);
}
/**
 * Moves one direction of the project into another and writes it to the
 * project's history. No confirm and no render: the card button and the bulk
 * fix of the TintWiz import both call it. Returns what moved, or null.
 */
function projectDirectionMoveApply(o, fromKey, toKey, by = state.currentUserId, source = '', { keepMoney = false } = {}) {
  const to = ORDER_PRIMARY_SERVICES.find(service => service.id === toKey);
  if (!o || !to) return null;
  const defaultScope = orderMeasureScope(o);
  fromKey = fromKey || defaultScope;
  if (fromKey === toKey) return null;
  // The bulk fix of an import keeps the money of every project, open or closed.
  const closed = keepMoney || CLOSED_PROJECT_STATUSES.includes(o.status);
  const from = ORDER_PRIMARY_SERVICES.find(service => service.id === fromKey);
  const fromTitle = from?.title || fromKey;
  const fromId = `direction:${fromKey}`, toId = `direction:${toKey}`;
  if (closed) {
    // Finished work is never merged into a direction the project already has:
    // two crews, stages or approvals under one service would change the pay.
    // Such a direction stays where it is and the owner moves it by hand.
    const keyed = id => (o.serviceSchedules || []).some(plan => plan.id === id)
      || (o.productionStages || []).some(stage => stage.serviceId === id)
      || !!o.serviceProgress?.[id];
    if (projectDirectionGroups(o).some(direction => direction.key === toKey) || keyed(toId)) {
      return { fromKey, toKey, fromTitle, toTitle: to.title, windows: 0, lines: 0, kept: 0, closed, skipped: 'target_exists' };
    }
    // Stages of finished work keep their service and pay: a closed project keeps its history.
    if ((o.productionStages || []).some(stage => stage.serviceId === fromId)) {
      return { fromKey, toKey, fromTitle, toTitle: to.title, windows: 0, lines: 0, kept: 0, closed, skipped: 'has_stages' };
    }
  }
  // Approvals that matched before the move are kept matching after it.
  const approvedBefore = closed && Array.isArray(o.serviceScopeApprovals) && typeof projectServiceGroups === 'function'
    ? (() => { const groups = projectServiceGroups(o); return o.serviceScopeApprovals.filter(approval => { const group = groups.find(item => item.id === approval.serviceId); return !!group && approval.scope === projectServiceScope(o, group); }); })()
    : [];
  const fromDir = serviceOfferingDirection(fromKey);
  const ownOffering = id => !!id && serviceOffering(id)?.direction === fromDir;
  let windowsMoved = 0, linesMoved = 0, kept = 0;
  projectDirectionMoveWindows(o, fromKey).forEach(({ room, win }) => {
    // A closed project keeps what is priced and paid by the old direction's service.
    if (closed && ownOffering(win.offeringId)) { kept++; return; }
    win.measureScope = toKey;
    windowsMoved++;
    if (closed) return; // price, film and pay of finished work stay as they are
    win.offeringId = ''; win.catalogId = ''; win.filmType = '';
    if (typeof normalizeMeasureWindowTypeForScope === 'function') win.winType = normalizeMeasureWindowTypeForScope(toKey, win.winType);
    if (typeof syncWindowPanelsForType === 'function') syncWindowPanelsForType(win, toKey);
    if (room?.defaultCatalogByScope) delete room.defaultCatalogByScope[fromKey];
  });
  const gone = new Set();
  o.extraServices = (o.extraServices || []).filter(line => {
    if (line.autoWindowRemoval) return true; // removal of old film is a general work
    const dirKey = line.serviceType || o.serviceType || defaultScope;
    if (dirKey !== fromKey) return true;
    const offering = serviceOffering(line.offeringId);
    if (line.quickProjectLine) {
      if (closed && ownOffering(line.offeringId)) { kept++; return true; }
      if (closed) {
        // The rate of a quick line follows its direction: keep the pay of finished work.
        if (line.offeringInstallerRate == null && typeof installerRateForQuickLine === 'function') line.offeringInstallerRate = installerRateForQuickLine(null, line);
        if (!line.label || line.label === fromTitle) line.label = to.title;
      } else {
        line.offeringId = ''; line.offeringName = ''; line.catalogId = ''; line.manualFilmName = ''; line.label = to.title;
      }
      line.serviceType = toKey; linesMoved++;
      return true;
    }
    if (offering && offering.direction !== fromDir) return true; // a service of another direction
    if (offering) {
      if (closed) { kept++; return true; }
      gone.add(line.offeringId);
      return false;
    }
    // A row without a directory service: on an open project it goes with the old
    // direction, as before. A closed project and a TintWiz import keep its price
    // (the TintWiz revenue line), so it moves with the project.
    if (!closed && !projectIsWizImport(o)) return false;
    line.serviceType = toKey; linesMoved++;
    return true;
  });
  if (!closed) {
    o.offeringIds = (o.offeringIds || []).filter(id => !gone.has(id) && !(serviceOffering(id) && serviceOffering(id).direction === fromDir && serviceOfferingNeedsSizes(serviceOffering(id))));
    if (o.offeringId && (gone.has(o.offeringId) || serviceOffering(o.offeringId)?.direction === fromDir)) { o.offeringId = ''; o.offeringName = ''; }
  }
  const stays = kept > 0; // the old direction keeps its paid service on a closed project
  const types = Array.isArray(o.serviceTypes) && o.serviceTypes.length ? o.serviceTypes : [o.serviceType || defaultScope];
  o.serviceTypes = [...new Set(types.flatMap(key => key === fromKey ? (stays ? [fromKey, toKey] : [toKey]) : [key]).filter(Boolean))];
  if (!o.serviceTypes.includes(toKey)) o.serviceTypes.push(toKey);
  if (!stays && (o.serviceType || defaultScope) === fromKey) {
    o.serviceType = toKey; o.serviceCategory = to.catalogCategory;
    if (!closed) o.serviceWorkflow = [...(to.workflow || [])];
  }
  if (!stays && o.measureScope === fromKey) o.measureScope = toKey;
  if (!stays && Array.isArray(o.tags) && from?.tag) {
    o.tags = o.tags.filter(tag => tag !== from.tag);
    if (to.tag && !o.tags.includes(to.tag)) o.tags.push(to.tag);
  }
  o.leadIntentServiceType = o.leadIntentServiceType === fromKey ? toKey : o.leadIntentServiceType;
  o.excludedProjectDirections = (o.excludedProjectDirections || []).filter(key => key !== fromKey && key !== toKey);
  // Direct costs of the moved work go with it, so the direction totals still show them.
  (o.extraExpenses || []).forEach(expense => {
    if (!expense || typeof expense !== 'object') return;
    if (expense.serviceId === fromId) expense.serviceId = toId;
    if (!stays && expense.direction === fromKey) expense.direction = toKey;
  });
  if (closed) {
    // Finished work keeps its dates, crew and progress under the new direction.
    const rekey = key => (key === fromKey ? toKey : key === fromId ? toId : key);
    if (o.serviceProgress) o.serviceProgress = Object.fromEntries(Object.entries(o.serviceProgress).map(([key, value]) => [rekey(key), value]));
    if (Array.isArray(o.serviceSchedules)) o.serviceSchedules.forEach(plan => { plan.id = rekey(plan.id); });
    if (Array.isArray(o.serviceScopeApprovals)) {
      o.serviceScopeApprovals.forEach(approval => { approval.serviceId = rekey(approval.serviceId); });
      if (approvedBefore.length) {
        const groups = projectServiceGroups(o);
        approvedBefore.forEach(approval => { const group = groups.find(item => item.id === approval.serviceId); if (group) approval.scope = projectServiceScope(o, group); });
      }
    }
    // This CRM's memory of done services follows the move, so nothing reopens.
    if (typeof projectDoneScopes !== 'undefined') projectDoneScopes.delete(o.id);
    if (typeof projectServiceSignatures !== 'undefined') projectServiceSignatures.delete(o.id);
  } else {
    if (o.serviceProgress) delete o.serviceProgress[fromKey];
    syncProjectIncludedServices(o);
    if (typeof projectPrunePlans === 'function') projectPrunePlans(o);
    if (typeof projectCardSyncCrew === 'function') projectCardSyncCrew(o);
    projectEstimateMarkChanged(o, `Направление «${fromTitle}» перенесено в «${to.title}»`);
  }
  // A paid directory service of the old direction stays: the project is not checked yet.
  if (kept) delete o._directionCheckedAt; else o._directionCheckedAt = new Date().toISOString();
  o.timeline = o.timeline || [];
  const parts = [
    windowsMoved ? `${windowsMoved} ${projectWindowsWord(windowsMoved)} с размерами` : '',
    closed ? 'сумма и оплаты без изменений' : '',
    kept ? `${kept} ${projectPlural(kept, 'услуга осталась', 'услуги остались', 'услуг осталось')} в «${fromTitle}»` : '',
    source,
  ].filter(Boolean);
  o.timeline.push({ at: new Date().toISOString(), key: 'direction_moved', by: by || null, from: fromKey, to: toKey, note: `Направление: ${fromTitle} → ${to.title}${parts.length ? ` · ${parts.join(' · ')}` : ''}` });
  return { fromKey, toKey, fromTitle, toTitle: to.title, windows: windowsMoved, lines: linesMoved, kept, closed };
}
/** Why a closed project keeps its direction: its finished work and pay stay as they are. */
function projectDirectionSkipNote(result) {
  return result.skipped === 'has_stages'
    ? `Направление «${result.fromTitle}» не сменилось: у этой работы есть этапы с начислениями, а закрытый проект сохраняет их как есть.`
    : `Направление «${result.fromTitle}» не сменилось: в проекте уже есть «${result.toTitle}», а выполненную работу двух направлений нельзя слить без изменения выплат.`;
}
/** A closed project keeps a paid directory service of the old direction where it is. */
function projectDirectionKeptNote(result) {
  return `В «${result.fromTitle}» ${projectPlural(result.kept, 'осталась оплаченная услуга', 'остались оплаченные услуги', 'осталось оплаченных услуг')} справочника (${result.kept}): её переносят вручную, а проект остаётся в списке непроверенных.`;
}
function projectDirectionMove(oid, fromKey, toKey) {
  const o = getOrder(oid);
  const to = ORDER_PRIMARY_SERVICES.find(service => service.id === toKey);
  if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return;
  if (!o || !to || !projectDirectionCanMove(o)) return;
  fromKey = fromKey || orderMeasureScope(o);
  if (fromKey === toKey) return;
  const closed = CLOSED_PROJECT_STATUSES.includes(o.status);
  const count = projectDirectionMoveWindows(o, fromKey).length;
  const fromTitle = ORDER_PRIMARY_SERVICES.find(service => service.id === fromKey)?.title || fromKey;
  const question = closed
    ? `Сменить направление «${fromTitle}» на «${to.title}»? Проект закрыт: сумма, оплаты, акт и выплаты не изменятся. В истории проекта останется запись.`
    : `Перенести «${fromTitle}» в «${to.title}»? ${count ? `${count} ${projectWindowsWord(count)} с размерами перейдут в новое направление, ` : ''}услуги и плёнка старого направления снимутся.`;
  if (!confirm(question)) return;
  let result = null;
  projectCardEdit(() => {
    result = projectDirectionMoveApply(o, fromKey, toKey, state.currentUserId);
    if (!result?.skipped) save();
  });
  if (result?.skipped) { alert(projectDirectionSkipNote(result)); return; }
  if (result?.kept) {
    alert(`${projectDirectionKeptNote(result)}${result.windows || result.lines ? '' : ' Ничего не перенесено.'}`);
    if (!result.windows && !result.lines) return;
  }
  state._directionWindow = { oid, key: toKey, step: 'services', pick: '' };
  openProjectDirectionWindow(oid, toKey, 'services');
}

// ---------- ИМПОРТ TINTWIZ: ПРОВЕРКА НАПРАВЛЕНИЯ (Owner, 2026-11-22, #592) ----------
// В выгрузке TintWiz нет направления, старый импорт ставил солнцезащитную всем.
// Карточка такого проекта просит проверить направление, а владелец может
// исправить сразу много проектов: отметить галочками и выбрать направление.
// Живая база скриптом не правится — правку делает владелец сам, и у каждого
// проекта остаётся запись в истории.
function projectIsWizImport(o) {
  return o?._importSource === 'wiz';
}
function projectMainDirectionKeys(o) {
  const keys = projectDirectionGroups(o).map(direction => direction.key).filter(key => !primaryServiceInfo(key)?.general);
  return keys.length ? keys : [orderMeasureScope(o)];
}
function projectWizDirectionNoticeHtml(o) {
  if (!projectIsWizImport(o) || o._directionCheckedAt || !projectDirectionCanMove(o)) return '';
  const keys = projectMainDirectionKeys(o);
  const titles = keys.map(key => primaryServiceInfo(key)?.title || key).join(', ');
  return `<div class="rp-wiz-direction" data-wiz-direction-notice>
    <div><b>Проект из TintWiz: проверьте направление</b><span>В выгрузке TintWiz нет направления. Сейчас стоит: ${academyEsc(titles)}.</span></div>
    <div class="rp-wiz-direction-actions"><button type="button" class="btn-primary" onclick="openProjectDirectionWindow('${o.id}','${jsQuote(keys[0])}','services')">Сменить направление</button><button type="button" class="btn-ghost" onclick="projectWizDirectionConfirm('${o.id}')">Направление верное</button></div>
  </div>`;
}
function projectWizDirectionConfirm(oid) {
  const o = getOrder(oid);
  if (!o || !projectDirectionCanMove(o)) return;
  o._directionCheckedAt = new Date().toISOString();
  o.timeline = o.timeline || [];
  o.timeline.push({ at: o._directionCheckedAt, key: 'direction_checked', by: state.currentUserId, note: `Направление проверено: ${projectMainDirectionKeys(o).map(key => primaryServiceInfo(key)?.title || key).join(', ')}` });
  save(); preservePositionForNextRender(); render();
}
function wizImportOrders() {
  return (db.orders || []).filter(projectIsWizImport);
}
function wizDirectionBulkRows() {
  const s = state._wizBulk || {};
  return wizImportOrders()
    .filter(o => !s.onlyUnchecked || !o._directionCheckedAt)
    .filter(o => !s.fromKey || projectMainDirectionKeys(o).includes(s.fromKey))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}
function openWizDirectionBulk() {
  if (currentUser()?.role !== 'owner') return;
  state._wizBulk = { picked: [], toKey: 'privacy_film', fromKey: '', onlyUnchecked: true };
  renderWizDirectionBulk();
}
function renderWizDirectionBulk() {
  state.modal = wizDirectionBulkHtml();
  render();
}
function wizDirectionBulkSet(field, value) {
  if (!state._wizBulk) return;
  state._wizBulk[field] = value;
  if (field !== 'toKey') state._wizBulk.picked = [];
  renderWizDirectionBulk();
}
function wizDirectionBulkToggle(oid, on) {
  const s = state._wizBulk;
  if (!s) return;
  s.picked = on ? [...new Set([...s.picked, oid])] : s.picked.filter(id => id !== oid);
  const btn = document.querySelector('[data-wiz-bulk-apply]');
  if (btn) btn.textContent = wizDirectionBulkApplyLabel();
}
function wizDirectionBulkPickAll(on) {
  const s = state._wizBulk;
  if (!s) return;
  s.picked = on ? wizDirectionBulkRows().map(o => o.id) : [];
  renderWizDirectionBulk();
}
function wizDirectionBulkApplyLabel() {
  const s = state._wizBulk || {};
  const n = (s.picked || []).length;
  return n ? `Сменить у ${n} ${projectPlural(n, 'проекта', 'проектов', 'проектов')} на «${primaryServiceInfo(s.toKey)?.title || ''}»` : 'Отметьте проекты';
}
function wizDirectionBulkHtml() {
  const s = state._wizBulk || {};
  const rows = wizDirectionBulkRows();
  const all = wizImportOrders();
  const targets = ORDER_PRIMARY_SERVICES.filter(service => !service.general);
  const picked = new Set(s.picked || []);
  const row = o => {
    const client = getClient(o.clientId);
    const dirs = projectMainDirectionKeys(o).map(key => primaryServiceInfo(key)?.short || primaryServiceInfo(key)?.title || key).join(', ');
    return `<label class="rp-wiz-bulk-row"><input type="checkbox" ${picked.has(o.id) ? 'checked' : ''} onchange="wizDirectionBulkToggle('${o.id}',this.checked)"><span><b>${academyEsc(o.number || '')}</b> ${academyEsc(client?.name || '')}</span><span>${academyEsc(dirs)}${o._directionCheckedAt ? ' · проверено' : ''}</span><span>${fmtMoney(orderRevenue(o))}</span></label>`;
  };
  return `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content p-5 rp-wiz-bulk" style="max-width:46rem" onclick="event.stopPropagation()" data-wiz-bulk role="dialog" aria-modal="true" aria-label="Импорт TintWiz: направление">
    <h3 class="text-lg font-semibold">Импорт TintWiz: направление</h3>
    <p class="text-sm text-gray-600 mt-1">В выгрузке TintWiz нет направления, поэтому старый импорт поставил всем солнцезащитную. Отметьте проекты и выберите правильное направление. Сумма, оплаты и выплаты не изменятся, у каждого проекта в истории будет запись.</p>
    <div class="rp-wiz-bulk-filters">
      <label>Сейчас стоит<select onchange="wizDirectionBulkSet('fromKey',this.value)"><option value="">любое</option>${targets.map(service => `<option value="${service.id}" ${s.fromKey === service.id ? 'selected' : ''}>${academyEsc(service.title)}</option>`).join('')}</select></label>
      <label class="rp-wiz-bulk-check"><input type="checkbox" ${s.onlyUnchecked ? 'checked' : ''} onchange="wizDirectionBulkSet('onlyUnchecked',this.checked)"> только непроверенные</label>
      <label>Новое направление<select onchange="wizDirectionBulkSet('toKey',this.value)">${targets.map(service => `<option value="${service.id}" ${s.toKey === service.id ? 'selected' : ''}>${academyEsc(service.title)}</option>`).join('')}</select></label>
    </div>
    <div class="rp-wiz-bulk-head"><span>Показано ${rows.length} из ${all.length}</span><span><button type="button" class="btn-ghost text-xs" onclick="wizDirectionBulkPickAll(true)">Отметить все показанные</button><button type="button" class="btn-ghost text-xs" onclick="wizDirectionBulkPickAll(false)">Снять отметки</button></span></div>
    <div class="rp-wiz-bulk-list">${rows.map(row).join('') || '<div class="p-4 text-sm text-gray-500">Нет проектов по этому фильтру.</div>'}</div>
    <div class="rp-wiz-bulk-foot"><button type="button" class="btn-ghost" onclick="closeModal()">Закрыть</button><button type="button" class="btn-primary" data-wiz-bulk-apply onclick="wizDirectionBulkApply()">${academyEsc(wizDirectionBulkApplyLabel())}</button></div>
  </div></div>`;
}
/** Moves every picked project into the chosen direction; one history entry per project. */
function wizDirectionBulkMove(ids, toKey, by = state.currentUserId, { wantSkipped = false } = {}) {
  let projects = 0, skipped = 0;
  ids.forEach(id => {
    const o = getOrder(id);
    if (!o || !projectIsWizImport(o)) return;
    const results = projectMainDirectionKeys(o).filter(key => key !== toKey)
      .map(key => projectDirectionMoveApply(o, key, toKey, by, 'массовая правка импорта TintWiz', { keepMoney: true }))
      .filter(Boolean);
    if (results.some(result => result.skipped || result.kept)) {
      // Part of the project is still in the old direction (finished work with stages,
      // a paid service of the old direction): it stays on the list to fix by hand.
      delete o._directionCheckedAt;
      skipped++; return;
    }
    if (!results.length) {
      // Already right: the owner's check is written to the history like a move.
      o._directionCheckedAt = new Date().toISOString();
      o.timeline = o.timeline || [];
      o.timeline.push({ at: o._directionCheckedAt, key: 'direction_checked', by: by || null, note: `Направление проверено: ${projectMainDirectionKeys(o).map(key => primaryServiceInfo(key)?.title || key).join(', ')} · массовая правка импорта TintWiz` });
    }
    projects++;
  });
  return wantSkipped ? { projects, skipped } : projects;
}
function wizDirectionBulkApply() {
  const s = state._wizBulk;
  if (!s || currentUser()?.role !== 'owner') return;
  const ids = (s.picked || []).filter(id => getOrder(id));
  const to = primaryServiceInfo(s.toKey);
  if (!ids.length) { alert('Отметьте проекты, которым нужно сменить направление.'); return; }
  if (!confirm(`Сменить направление у ${ids.length} ${projectPlural(ids.length, 'проекта', 'проектов', 'проектов')} на «${to.title}»?\n\nСумма, оплаты, акт и выплаты не изменятся. У каждого проекта в истории будет запись.`)) return;
  const { projects: n, skipped } = wizDirectionBulkMove(ids, s.toKey, state.currentUserId, { wantSkipped: true });
  save();
  state._wizBulk = { ...s, picked: [] };
  renderWizDirectionBulk();
  const rest = skipped ? `\n\nВ ${skipped} ${projectPlural(skipped, 'проекте', 'проектах', 'проектах')} часть работ осталась в прежнем направлении: там уже есть «${to.title}», этапы с начислениями или оплаченная услуга справочника, а выплаты по выполненной работе не меняются. Эти проекты остались в списке непроверенных.` : '';
  setTimeout(() => alert(`Готово: направление «${to.title}» у ${n} ${projectPlural(n, 'проекта', 'проектов', 'проектов')}.${rest}`), 0);
}

// ---------- ВАРИАНТЫ ПЛЁНКИ В КП: «КЛИЕНТ ВЫБИРАЕТ» (Owner, 2026-11-12) ----------
// «Часто даём клиенту несколько вариантов плёнки с разным пропусканием света,
// чтобы он выбрал позже». The first variant is the recommended one: the windows
// and the approved estimate use it, so every number in the CRM stays honest. The
// KP shows 2–3 variants as a single choice; when the client picks another one,
// «Забрать выбор клиента» puts that film on the same windows and re-approves.
function filmVariantGroup() { return 'film_variant'; }
function filmVariantMax() { return 3; }
function projectFilmVariantWindows(o) {
  return measureAllWindows(o).map(({ win }) => win).filter(win => !serviceOfferingNoFilm(serviceOffering(win.offeringId)));
}
/** Films the manager may offer: what the measured windows' services allow, else the project's film category. */
function projectFilmVariantCandidates(o) {
  const windows = projectFilmVariantTargetWindows(o);
  const allowed = new Set();
  windows.forEach(win => {
    const offering = serviceOffering(win.offeringId);
    if (offering) serviceOfferingAllowedFilmIds(offering).forEach(id => allowed.add(id));
  });
  const category = getCatalogItem((o.filmVariants || [])[0])?.category
    || windows.map(win => windowCatalog(win)?.category).find(Boolean)
    || primaryServiceInfo(o.serviceType)?.catalogCategory || '';
  const pool = (db.settings.catalog || []).filter(item => item && !item.archived && (allowed.size ? allowed.has(item.id) : (!category || item.category === category)));
  // Owner, 2026-12-20: «под каждый вид серии свои плёнки: Magnitronic серия, Magnitronic Silver серия…
  // Ceramic… Сейчас весь справочник выдаёт». The client chooses between films of one series: the
  // series of the recommended film, else of the film on the windows. Films already offered stay in
  // the list so the manager can take them off; a series with one film keeps the whole list.
  const anchor = getCatalogItem((o.filmVariants || [])[0]) || windows.map(win => windowCatalog(win)).find(Boolean);
  const series = projectFilmSeriesKey(anchor);
  if (!series) return pool;
  const offered = new Set(o.filmVariants || []);
  const same = pool.filter(item => projectFilmSeriesKey(item) === series);
  return same.length >= 2 ? pool.filter(item => projectFilmSeriesKey(item) === series || offered.has(item.id)) : pool;
}
/** A film's series: its brand and product line (Rolan PRO · Magnitronic Solar Prime, Rolan PRO MS · Vision). */
function projectFilmSeriesKey(item) {
  if (!item) return '';
  const name = String(item.series || item.productName || '').trim();
  if (!name) return '';
  return `${String(item.brand || '').trim()}|${name}`.toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');
}
function projectFilmVariants(o) {
  const ids = [...new Set((o?.filmVariants || []).filter(id => getCatalogItem(id)))];
  return ids.slice(0, filmVariantMax());
}
/** A client choice exists when at least two variants are offered and none was confirmed yet. */
function projectFilmChoiceOpen(o) {
  return projectFilmVariants(o).length >= 2 && !o.filmVariantChosenAt;
}
function projectFilmVariantLabel(item) {
  if (!item) return '';
  const vlt = item.vlt != null && item.vlt !== '' ? ` · ${Math.round(Number(item.vlt))}% света` : '';
  return `${catalogLabel(item)}${vlt}`;
}
function projectFilmVariantToggle(oid, catalogId) {
  const o = getOrder(oid);
  if (!o || !projectUserCanPickFilm(o) || !getCatalogItem(catalogId)) return;
  if (!projectFilmVariantCandidates(o).some(item => item.id === catalogId)) return;
  const current = projectFilmVariants(o);
  let next = current.includes(catalogId) ? current.filter(id => id !== catalogId) : [...current, catalogId];
  if (next.length > filmVariantMax()) { alert(`Не больше ${filmVariantMax()} вариантов — клиенту так проще выбрать.`); return; }
  const recommended = next[0];
  projectCardEdit(() => {
    o.filmVariants = next;
    o.filmVariantChosenAt = null;
    o.filmVariantChosenId = null;
    // The recommended film goes onto the windows that still wait for a film,
    // so the estimate, revenue and production keep working on real numbers.
    if (recommended) projectFilmVariantTargetWindows(o).forEach(win => {
      const offering = serviceOffering(win.offeringId);
      if (windowCatalog(win)) return;
      if (offering && !serviceOfferingAllowedFilmIds(offering).includes(recommended)) return;
      win.catalogId = recommended;
      win.filmType = catalogLabel(getCatalogItem(recommended));
    });
    if (next.length < 2) o.filmChoicePending = projectFilmOnSiteWindows(o).length > 0 || !projectFilmVariantWindows(o).every(win => windowCatalog(win));
    else o.filmChoicePending = true;
  });
  if (typeof invalidateProjectEstimate === 'function' && projectFilmOnSiteWindows(o).length) invalidateProjectEstimate(o, 'Изменены плёнки для выбора на месте');
  save();
  if (typeof openProposalWizard === 'function' && state._proposalWizard?.oid === oid) openProposalWizard(oid, 'compose');
  else if (typeof refreshManagerMeasureModal === 'function' && String(state.modal || '').includes('manager-measure-modal')) refreshManagerMeasureModal(oid);
}
/** Codex review #503: the manager can change the recommended film at any time before the client decides. */
function projectFilmVariantMakeRecommended(oid, catalogId) {
  const o = getOrder(oid);
  if (!o || !projectUserCanPickFilm(o) || o.filmVariantChosenAt) return;
  const current = projectFilmVariants(o);
  if (!current.includes(catalogId) || current[0] === catalogId) return;
  const previous = current[0];
  const film = getCatalogItem(catalogId);
  const wasApproved = projectEstimateIsApproved(o);
  let moved = 0;
  projectCardEdit(() => {
    o.filmVariants = [catalogId, ...current.filter(id => id !== catalogId)];
    // Codex review #508: only the windows that take the variants change.
    projectFilmVariantTargetWindows(o).forEach(win => {
      if (win.catalogId !== previous) return;
      const offering = serviceOffering(win.offeringId);
      if (offering && !serviceOfferingAllowedFilmIds(offering).includes(catalogId)) return;
      win.catalogId = catalogId;
      win.filmType = catalogLabel(film);
      moved++;
    });
  });
  // Codex review #508: a field worker's change goes back to the manager, never re-approved under them.
  if (moved && wasApproved) {
    if (orderUserCanSeeMoney(o, currentUser())) projectReapproveEstimate(o, `Рекомендуемая плёнка: ${catalogLabel(film)}`);
    else invalidateProjectEstimate(o, `Рекомендуемая плёнка: ${catalogLabel(film)}`);
  }
  save();
  if (typeof openProposalWizard === 'function' && state._proposalWizard?.oid === oid) openProposalWizard(oid, 'compose');
  else if (typeof refreshManagerMeasureModal === 'function' && String(state.modal || '').includes('manager-measure-modal')) refreshManagerMeasureModal(oid);
}
function projectFilmVariantsHtml(o) {
  if (!projectFilmVariantWindows(o).length) return '';
  const chosen = projectFilmVariants(o);
  const candidates = projectFilmVariantCandidates(o);
  if (!candidates.length) return '';
  const recommended = getCatalogItem(chosen[0]);
  const chips = candidates.map(item => {
    const index = chosen.indexOf(item.id);
    const on = index !== -1;
    const star = on && index > 0 && !o.filmVariantChosenAt
      ? `<button type="button" class="btn-ghost text-xs" data-film-variant-recommend="${academyEsc(item.id)}" title="Сделать рекомендуемой" onclick="projectFilmVariantMakeRecommended('${o.id}','${jsQuote(item.id)}')">☆ рекомендовать</button>`
      : '';
    const price = orderUserCanSeeMoney(o, currentUser()) ? ` · ${fmtMoney(Number(item.retailPerSqft) || 0)}/sqft` : '';
    return `<span style="display:inline-flex;gap:4px;align-items:center"><button type="button" class="rp-kpwin-option" data-film-variant="${academyEsc(item.id)}" aria-pressed="${on}" style="${on ? 'border-color:#2563eb;background:#eff6ff' : ''}" onclick="projectFilmVariantToggle('${o.id}','${jsQuote(item.id)}')"><span>${on ? (index === 0 ? '★' : String.fromCharCode(65 + index)) : '+'}</span> ${academyEsc(projectFilmVariantLabel(item))}${price}</button>${star}</span>`;
  }).join('');
  const status = o.filmVariantChosenAt
    ? `<div class="rp-kpwin-sent">✓ Клиент выбрал: ${academyEsc(projectFilmVariantLabel(getCatalogItem(o.filmVariantChosenId)))}</div>`
    : chosen.length >= 2
      ? `<div class="rp-dirwin-hint">В КП клиент выберет один из ${chosen.length} вариантов. ★ ${academyEsc(projectFilmVariantLabel(recommended))} — рекомендуем, по нему посчитан проект.</div>`
      : '<div class="rp-dirwin-hint">Отметьте 2–3 плёнки, если клиент хочет выбрать сам. Первая — рекомендуемая, по ней считается проект.</div>';
  return `<div class="rp-kpwin-options" data-film-variants><div class="rp-kpwin-options-head">Варианты плёнки — клиент выбирает</div>
    <div style="display:flex;flex-wrap:wrap;gap:6px">${chips}</div>${status}</div>`;
}
/**
 * Replaces the KP film lines of the variant windows with one line per variant:
 * a single choice for the client, the recommended one pre-selected. Prices of
 * the alternatives follow the KP's own rule for a client-chosen product, scaled
 * like the recommended line, so the pre-selected total equals the estimate.
 */
function projectFilmVariantsApply(order, items, calc, prop) {
  const variants = projectFilmVariants(order);
  if (variants.length < 2) return false;
  const recommendedId = variants[0];
  const filmItems = items.filter(item => item.item_kind === 'film' && Array.isArray(item.measurement_snapshot?.windows)
    && item.measurement_snapshot.windows.length
    && item.measurement_snapshot.windows.every(entry => {
      const win = measureAllWindows(order).find(row => row.win.id === entry.window_id)?.win;
      return win && (calc.byWindow?.[win.id]?.catalog?.id || premiumSelectedProductId(prop, win)) === recommendedId;
    }));
  if (!filmItems.length) return false;
  const windowIds = filmItems.flatMap(item => item.measurement_snapshot.windows.map(entry => entry.window_id));
  const windows = measureAllWindows(order).map(row => row.win).filter(win => windowIds.includes(win.id));
  const priceWith = catalogId => windows.reduce((sum, win) => sum + premiumNum(premiumWindowPrice({ selections: { products: { [win.id]: catalogId } } }, order, win).price), 0);
  const recommendedRaw = priceWith(recommendedId);
  const recommendedLine = filmItems.reduce((sum, item) => sum + premiumNum(item.line_price), 0);
  const factor = recommendedRaw > 0 ? recommendedLine / recommendedRaw : 1;
  const area = filmItems.reduce((sum, item) => sum + premiumNum(item.quantity), 0);
  const base = filmItems[0];
  filmItems.forEach(item => items.splice(items.indexOf(item), 1));
  variants.forEach((catalogId, index) => {
    const film = getCatalogItem(catalogId);
    const price = index === 0 ? recommendedLine : Math.round(priceWith(catalogId) * factor * 100) / 100;
    // UI stage 1 (b3): each alternative carries its own film's specs, the same way as a film line.
    // Review r2: VLT is shown only from these checked specs (client page and print draw film_specs);
    // the description no longer repeats a raw VLT (blank gave «0%», text gave «NaN%»).
    const filmSpecs = typeof premiumFilmSpecsList === 'function' ? premiumFilmSpecsList([film]) : [];
    items.push({
      service_code: base.service_code,
      room_name: base.room_name,
      title_en: `Option ${String.fromCharCode(65 + index)}${index === 0 ? ' (recommended)' : ''} — ${premiumCatalogTitleEn(film)}`,
      description_en: `${windows.length} opening${windows.length === 1 ? '' : 's'} · ${Math.round(area * 100) / 100} sq ft`,
      quantity: Math.round((area || 1) * 100) / 100,
      unit_label: 'sq ft',
      line_price: price,
      measurement_snapshot: { windows: filmItems.flatMap(item => item.measurement_snapshot.windows) },
      dynamic_fields: { choice_group: filmVariantGroup(), catalog_id: catalogId, recommended: index === 0, vlt: filmSpecs[0]?.vlt ?? null, window_ids: windowIds, materials: [premiumCatalogTitleEn(film)], ...(filmSpecs.length ? { film_specs: filmSpecs } : {}) },
      item_kind: 'film',
      is_optional: true,
      client_selected: index === 0,
    });
  });
  return true;
}
/** The client's film choice on the KP page goes onto the same windows. */
function projectApplyClientFilmChoice(order, items) {
  const chosen = (items || []).find(item => item.dynamic_fields?.choice_group === filmVariantGroup() && item.client_selected);
  const catalogId = chosen?.dynamic_fields?.catalog_id;
  const film = getCatalogItem(catalogId);
  if (!film || !projectFilmVariants(order).includes(catalogId)) return false;
  const windowIds = new Set(chosen.dynamic_fields.window_ids || []);
  const already = order.filmVariantChosenId === catalogId && order.filmVariantChosenAt;
  const accepted = typeof projectProposalAccepted === 'function' && projectProposalAccepted(order);
  if (already) return false;
  if (catalogId === projectFilmVariants(order)[0] && (!accepted || projectHasFilmOnSite(order))) return false; // still the default (or decided on site): nothing chosen yet
  const wasApproved = projectEstimateIsApproved(order);
  projectCardEdit(() => {
    measureAllWindows(order).forEach(({ win }) => {
      if (!windowIds.has(win.id)) return;
      win.catalogId = film.id;
      win.filmType = catalogLabel(film);
      win.filmOnSite = false;
    });
    order.filmVariantChosenId = film.id;
    order.filmVariantChosenAt = new Date().toISOString();
    order.filmChoicePending = false;
    order.timeline = order.timeline || [];
    order.timeline.push({ at: order.filmVariantChosenAt, key: 'kp_client_film', by: state.currentUserId, note: `Клиент выбрал плёнку в КП: ${catalogLabel(film)}` });
  });
  if (wasApproved || accepted) projectReapproveEstimate(order, `Клиент выбрал плёнку: ${catalogLabel(film)}`);
  return true;
}
/** A visible stage mark next to the status: the client is choosing the film / the film waits for the measurer. */
function orderFilmChoiceBadge(o) {
  if (!o || ['cancelled', 'completed', 'review_received'].includes(o.status)) return '';
  if (projectHasFilmOnSite(o)) return ` <span class="status-badge" data-film-choice-badge data-film-onsite-badge role="button" style="background:#f3e8ff;color:#6b21a8;cursor:pointer" onclick="event.stopPropagation();openFilmOnSiteChooser('${o.id}')">🎨 Плёнку выберут на месте${projectFilmVariants(o).length >= 2 ? ` · везём ${projectFilmVariants(o).length}` : ''}</span>`;
  if (projectFilmChoiceOpen(o)) return ' <span class="status-badge" data-film-choice-badge style="background:#fef3c7;color:#92400e">🎨 Клиент выбирает плёнку</span>';
  if (o.filmChoicePending && !projectFilmVariants(o).length && !measureAllWindows(o).some(({ win }) => windowCatalog(win))) return ' <span class="status-badge" data-film-choice-badge style="background:#e0f2fe;color:#075985">📐 Плёнку выберет замерщик</span>';
  return '';
}

/** Variants chosen at the cashier: windows measured without a film take the recommended one. */
function projectFilmVariantsEnsureWindows(o) {
  const variants = projectFilmVariants(o);
  if (variants.length < 2 || o.filmVariantChosenAt || !orderUserCanSeeMoney(o, currentUser())) return false;
  const recommended = getCatalogItem(variants[0]);
  let changed = 0;
  projectFilmVariantTargetWindows(o).forEach(win => {
    if (windowCatalog(win)) return;
    const offering = serviceOffering(win.offeringId);
    if (offering && !serviceOfferingAllowedFilmIds(offering).includes(recommended.id)) return;
    win.catalogId = recommended.id;
    win.filmType = catalogLabel(recommended);
    changed++;
  });
  return changed > 0;
}

// ---------- ВЫЕЗД ЗАМЕРЩИКА: «НАЧАЛ / ЗАКОНЧИЛ» (Owner, 2026-11-12) ----------
// «Когда замерщик приезжает на объект, он жмёт „Начал“, и система считает время,
// как в TintWiz; закончил — жмёт „Закончил“». The visit is stamped on the order,
// the manager gets a notice, and the duration lands in the project timeline.
function measureVisit(o) {
  return o?.measureVisit && typeof o.measureVisit === 'object' ? o.measureVisit : {};
}
function measureVisitMinutes(o, now = Date.now()) {
  const visit = measureVisit(o);
  if (!visit.startedAt) return 0;
  const end = visit.finishedAt ? new Date(visit.finishedAt).getTime() : now;
  return Math.max(0, Math.round((end - new Date(visit.startedAt).getTime()) / 60000));
}
function measureVisitDurationText(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}
function measureVisitCanAct(o) {
  const u = currentUser();
  return Boolean(o && u && o.status === 'measurement_scheduled' && (u.role === 'owner' || u.role === 'manager' || o.measurerId === u.id));
}
function measureVisitStart(oid) {
  const o = getOrder(oid);
  if (!measureVisitCanAct(o) || measureVisit(o).startedAt) return;
  const at = new Date().toISOString();
  o.measureVisit = { ...measureVisit(o), startedAt: at, startedBy: state.currentUserId, finishedAt: null, minutes: null };
  // Owner, 2026-12-18: arrival inside the window is on time; after it, CRM records the lateness.
  const arrival = typeof measureArrivalState === 'function' ? measureArrivalState(o, Date.parse(at)) : null;
  o.measureVisit.lateMinutes = arrival?.key === 'late' ? arrival.lateMinutes : 0;
  if (currentUser()?.role === 'measurer' && o.measurerId === state.currentUserId && !o.measurementAcceptedAt) o.measurementAcceptedAt = at;
  o.timeline = o.timeline || [];
  o.timeline.push({ at, key: 'measure_visit_started', by: state.currentUserId, note: [`Замерщик на объекте: ${currentUser()?.name || ''}`.trim(), arrival?.key === 'late' ? `опоздание ${measureVisitDurationText(arrival.lateMinutes)}` : arrival?.key === 'on_time' ? 'вовремя' : ''].filter(Boolean).join(' · ') });
  if (o.managerId && o.managerId !== state.currentUserId && typeof pushInAppNotification === 'function') {
    pushInAppNotification(o.managerId, `${o.number} · замер начался`, `${currentUser()?.name || 'Замерщик'} на объекте`, `#/order/${o.id}`);
  }
  save();
  measureVisitRefresh(oid);
}
/**
 * Owner, 2026-11-28: «по замеру — та же логика, что у бригады». «Выехал на замер»:
 * the client gets the visit link (who is coming: photo, name, phone), and from now
 * on the client page offers no self-service reschedule / cancel — only the manager.
 */
function measureVisitDepart(oid) {
  const o = getOrder(oid);
  if (!measureVisitCanAct(o) || measureVisit(o).enRouteAt || measureVisit(o).startedAt) return;
  // Owner, 2026-12-18: «Выехал» also opens the route — opened right in the tap, or the phone blocks it.
  if (o.measurerId === state.currentUserId) measureVisitOpenRoute(o);
  const at = new Date().toISOString();
  o.measureVisit = { ...measureVisit(o), enRouteAt: at, enRouteBy: state.currentUserId };
  if (currentUser()?.role === 'measurer' && o.measurerId === state.currentUserId && !o.measurementAcceptedAt) o.measurementAcceptedAt = at;
  o.timeline = o.timeline || [];
  o.timeline.push({ at, key: 'measure_en_route', by: state.currentUserId, note: `Замерщик выехал к клиенту: ${currentUser()?.name || ''}`.trim() });
  if (o.managerId && o.managerId !== state.currentUserId && typeof pushInAppNotification === 'function') {
    pushInAppNotification(o.managerId, `${o.number} · замерщик выехал`, `${currentUser()?.name || 'Замерщик'} едет к клиенту`, `#/order/${o.id}`);
  }
  save();
  measureVisitNotifyClientEnRoute(o);
  measureVisitRefresh(oid);
}
async function measureVisitNotifyClientEnRoute(o) {
  if (typeof crmImportMode === 'function' && crmImportMode()) return;
  if (typeof sendClientOperationalMessage !== 'function' || typeof getClient !== 'function') return;
  const c = getClient(o.clientId);
  if (!c) return;
  const link = typeof clientVisitLink === 'function' ? await clientVisitLink(o.id) : '';
  const subject = `Замерщик RolanPRO выехал — ${o.number}`;
  const body = `Здравствуйте, ${c.name || ''}!\n\nЗамерщик RolanPRO выехал к вам по заказу ${o.number}.${link ? `\nКто к вам едет (фото, имя, телефон): ${link}` : ''}\n\nRolanPRO`;
  const smsBody = `RolanPRO: your measurement specialist is on the way for ${o.number}.${link ? ` Who is coming: ${link}` : ''}`;
  sendClientOperationalMessage(o, subject, body, 'measure_en_route_client_notice', { smsBody, emailBody: body });
}
/** Stamped when the measurement is handed in («Сдать замер» / «Замер готов»). */
function measureVisitFinish(o) {
  const visit = measureVisit(o);
  if (!visit.startedAt || visit.finishedAt) return;
  const at = new Date().toISOString();
  o.measureVisit = { ...visit, finishedAt: at, finishedBy: state.currentUserId, minutes: measureVisitMinutes({ measureVisit: { startedAt: visit.startedAt, finishedAt: at } }) };
  o.timeline = o.timeline || [];
  o.timeline.push({ at, key: 'measure_visit_finished', by: state.currentUserId, note: `Замер закончен · на объекте ${measureVisitDurationText(o.measureVisit.minutes)}` });
}
function measureVisitBarHtml(o) {
  const visit = measureVisit(o);
  if (!visit.startedAt) {
    if (!measureVisitCanAct(o)) return '';
    const arrival = typeof measureArrivalBannerHtml === 'function' ? measureArrivalBannerHtml(o) : '';
    const depart = visit.enRouteAt
      ? `<div class="measure-visit-chip" data-measure-visit="en-route" style="flex:1 1 100%;padding:8px 12px;border:1px solid #bbf7d0;background:#f0fdf4;font-weight:700">🚗 Выехал в ${academyEsc(new Date(visit.enRouteAt).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }))} · клиенту ушла ссылка</div>`
      : `<button type="button" class="btn-ghost measure-visit-depart" data-measure-visit="depart" style="min-height:48px;flex:1 1 100%;font-size:16px" onclick="measureVisitDepart('${o.id}')">🚗 Выехал на замер — сообщить клиенту</button>`;
    return arrival + depart + `<button type="button" class="btn-primary measure-visit-start" data-measure-visit="start" style="min-height:56px;flex:1 1 100%;font-size:17px;background:#16a34a !important;border-color:#16a34a !important" onclick="measureVisitStart('${o.id}')">▶ Я на объекте — начал замер</button>`;
  }
  const started = new Date(visit.startedAt);
  const time = started.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const done = Boolean(visit.finishedAt);
  // Codex review #505: a visit left open (measurer drove away without «Закончил») is flagged.
  const forgotten = !done && measureVisitMinutes(o) >= 180;
  if (forgotten) return `<div class="measure-visit-chip" data-measure-visit="running" data-visit-forgotten style="flex:1 1 100%;padding:8px 12px;border:1px solid #fecaca;background:#fef2f2;color:#991b1b;font-weight:700">⚠ Замер открыт с ${academyEsc(time)} (<span data-visit-elapsed>${measureVisitDurationText(measureVisitMinutes(o))}</span>) — если уехали, нажмите «Закончил»</div>`;
  return `<div class="measure-visit-chip" data-measure-visit="${done ? 'done' : 'running'}" data-visit-start="${academyEsc(visit.startedAt)}" style="flex:1 1 100%;display:flex;justify-content:space-between;align-items:center;padding:8px 12px;border:1px solid ${done ? '#bbf7d0' : '#fde68a'};background:${done ? '#f0fdf4' : '#fffbeb'};font-weight:700">
    <span>${done ? '✓ Замер закончен' : '⏱ На объекте'} с ${academyEsc(time)}</span><span data-visit-elapsed>${measureVisitDurationText(measureVisitMinutes(o))}</span></div>`;
}
function measureVisitRefresh(oid) {
  if (typeof document === 'undefined') return;
  const o = getOrder(oid);
  if (state.modal && typeof renderManagerMeasureModal === 'function' && String(state.modal).includes('manager-measure-modal')) {
    if (typeof preservePositionForNextRender === 'function') preservePositionForNextRender();
    state.modal = renderManagerMeasureModal(oid);
    render();
  } else render();
  measureVisitStartTicker(oid);
}
/** Keeps the «На объекте … мин» chip live while the measurement window is open. */
function measureVisitStartTicker(oid) {
  if (typeof document === 'undefined') return;
  const o = getOrder(oid);
  if (state._measureVisitTicker) clearInterval(state._measureVisitTicker);
  state._measureVisitTicker = null;
  if (!measureVisit(o).startedAt || measureVisit(o).finishedAt) return;
  state._measureVisitTicker = setInterval(() => {
    const node = document.querySelector('[data-measure-visit="running"] [data-visit-elapsed]');
    if (!node) { clearInterval(state._measureVisitTicker); state._measureVisitTicker = null; return; }
    node.textContent = measureVisitDurationText(measureVisitMinutes(getOrder(oid)));
  }, 30000);
}

function measureVisitOpenRoute(o) {
  const address = typeof orderAddress === 'function' ? orderAddress(o, typeof getClient === 'function' ? getClient(o.clientId) : null) : String(o?.address || '');
  if (!address || typeof window === 'undefined' || typeof window.open !== 'function') return false;
  window.open(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}&travelmode=driving`, '_blank', 'noopener');
  return true;
}

// ---------- ОКНО ПРИЕЗДА ЗАМЕРЩИКА: «ЖДЁМ» И КРАСНЫЙ ФЛАГ (Owner, 2026-12-18) ----------
// «Менеджер ставит точное время или окно (например 8–9), клиент видит то же окно.
// За час до начала, если „Выехал“ не нажат, — напоминание замерщику и менеджеру.
// Началось окно, а замерщик не на объекте — жёлтое „Ждём“, это ещё не опоздание.
// Окно закончилось — красный флаг, пуш владельцу и менеджеру. Приехал после окна —
// CRM записывает опоздание.» For an exact time the window is that one minute:
// not on site by 10:00 means red at once. «Прибыл» is «▶ Я на объекте — начал замер».
function measureReminderMs() { return 60 * 60 * 1000; }
/** The bell keeps a flag or reminder this long; older ones are history, not news. */
function measureAlertFreshMs() { return 24 * 60 * 60 * 1000; }

/** The arrival window of the booked measurement, or null without a time. */
function measureWindow(o) {
  const start = Date.parse(o?.measurementAt || '');
  if (!Number.isFinite(start)) return null;
  const until = Date.parse(o?.measurementWindowEndAt || '');
  const end = Number.isFinite(until) && until > start ? until : start;
  return { start, end, exact: end === start };
}
function measureClockText(ms) {
  return new Date(ms).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Los_Angeles' });
}
/** «08:00–09:00» for a window, «08:00» for an exact time. */
function measureWindowTimeText(o) {
  const w = measureWindow(o);
  if (!w) return '';
  return w.exact ? measureClockText(w.start) : `${measureClockText(w.start)}–${measureClockText(w.end)}`;
}
/** Date and arrival window as the team and the client see it: «18.12.2026, 08:00–09:00». */
function measureWhenText(o) {
  const w = measureWindow(o);
  if (!w) return '';
  const base = typeof fmtDateTime === 'function' ? fmtDateTime(o.measurementAt) : new Date(w.start).toLocaleString('ru-RU');
  return w.exact ? base : `${base}–${measureClockText(w.end)}`;
}
/**
 * Where the measurer stands against the window: on_time / late once on site;
 * before that not_departed (the hour before, no «Выехал»), waiting (window open)
 * and missed (window over). Null when there is nothing to show.
 */
function measureArrivalState(o, now = Date.now()) {
  const w = measureWindow(o);
  if (!w) return null;
  if (typeof orderIsHistoricalDraft === 'function' && orderIsHistoricalDraft(o)) return null;
  const visit = measureVisit(o);
  // A «Выехал»/«Начал» from an earlier booking does not count for this one (as on the client page).
  const since = w.start - 24 * 60 * 60 * 1000;
  const stamp = value => { const t = Date.parse(value || ''); return Number.isFinite(t) && t >= since ? t : null; };
  const arrived = stamp(visit.startedAt);
  if (arrived) {
    // The last minute of the window still counts («до 9:00» includes 9:00).
    const late = arrived >= w.end + 60000 ? Math.max(1, Math.round((arrived - w.end) / 60000)) : 0;
    return late
      ? { ...w, key: 'late', tone: 'red', lateMinutes: late, label: `Опоздал на ${measureVisitDurationText(late)}` }
      : { ...w, key: 'on_time', tone: 'green', lateMinutes: 0, label: 'Приехал вовремя' };
  }
  if (o.status !== 'measurement_scheduled' || o.measurementDoneAt) return null;
  // Owner, 2026-12-18: sizes confirmed on site are proof the measurer was there, so no «Не прибыл».
  // Codex review #813: only the assigned measurer's own confirmation, made around the visit
  // (from 2 h before the window), counts; a manager confirming client sizes the evening before does not.
  const onSiteFrom = w.start - 2 * 60 * 60 * 1000;
  const verifiedOnSite = (o.timeline || []).some(entry => entry && entry.key === 'measurement_verified'
    && o.measurerId && String(entry.by || '') === String(o.measurerId) && (stamp(entry.at) || 0) >= onSiteFrom);
  if (verifiedOnSite) return null;
  const departed = Boolean(stamp(visit.enRouteAt));
  const until = measureClockText(w.end);
  if (now >= w.end) return { ...w, key: 'missed', tone: 'red', departed, label: `🚩 Не прибыл ${w.exact ? 'к' : 'до'} ${until}` };
  if (now >= w.start) return { ...w, key: 'waiting', tone: 'yellow', departed, label: `Ждём до ${until}` };
  if (now >= w.start - measureReminderMs() && !departed) return { ...w, key: 'not_departed', tone: 'amber', departed, label: 'Скоро замер — ещё не выехал' };
  return null;
}
function measureArrivalToneCss(tone) {
  return {
    green: 'background:#dcfce7;border-color:#86efac;color:#166534',
    yellow: 'background:#fef9c3;border-color:#fde047;color:#854d0e',
    amber: 'background:#ffedd5;border-color:#fdba74;color:#9a3412',
    red: 'background:#fee2e2;border-color:#fca5a5;color:#991b1b',
  }[tone] || '';
}
function measureArrivalBadgeHtml(o, now = Date.now()) {
  const s = measureArrivalState(o, now);
  if (!s) return '';
  const esc = typeof academyEsc === 'function' ? academyEsc : String;
  return `<span class="tag measure-arrival-badge" data-measure-arrival="${s.key}" style="border:1px solid;font-weight:700;${measureArrivalToneCss(s.tone)}">${esc(s.label)}</span>`;
}
/** A full-width line above the visit buttons while the measurer is awaited. */
function measureArrivalBannerHtml(o, now = Date.now()) {
  const s = measureArrivalState(o, now);
  if (!s || !['not_departed', 'waiting', 'missed'].includes(s.key)) return '';
  const esc = typeof academyEsc === 'function' ? academyEsc : String;
  const hint = s.key === 'missed' ? ' · позвоните клиенту' : ` · окно ${measureWindowTimeText(o)}`;
  return `<div class="measure-visit-chip" data-measure-arrival-banner="${s.key}" style="flex:1 1 100%;padding:8px 12px;border:1px solid;font-weight:700;${measureArrivalToneCss(s.tone)}">${esc(s.label + hint)}</div>`;
}
/**
 * Bell entries for one person: the reminder an hour before (measurer and
 * manager) and the red flag at the end of the window (owner and manager).
 * Ids are fixed per booking, so every tab and phone adds each one only once.
 */
function measureArrivalAlertsFor(userId, orders, users, now = Date.now()) {
  const me = (users || []).find(u => u && u.id === userId);
  if (!me) return [];
  const out = [];
  for (const o of orders || []) {
    const s = measureArrivalState(o, now);
    if (!s || !['not_departed', 'missed'].includes(s.key)) continue;
    const slot = measureWindowTimeText(o);
    const number = o.number || 'Проект';
    const measurer = (users || []).find(u => u && u.id === o.measurerId)?.name || 'Замерщик';
    if (s.key === 'not_departed' && (o.measurerId === userId || o.managerId === userId)) {
      out.push({ id: `n_measure_remind_${o.id}_${s.start}_${userId}`, userId, at: s.start - measureReminderMs(),
        title: `${number} · замер ${slot} — ещё не выехал`,
        body: o.measurerId === userId ? 'Через час замер. Нажмите «Выехал на замер», когда поедете — клиент получит ссылку.' : `${measurer} ещё не нажал «Выехал на замер».`,
        link: `#/order/${o.id}` });
    }
    if (s.key === 'missed' && now - s.end < measureAlertFreshMs() && (me.role === 'owner' || o.managerId === userId)) {
      out.push({ id: `n_measure_missed_${o.id}_${s.start}_${s.end}_${userId}`, userId, at: s.end,
        title: `🚩 ${number} · замерщик не прибыл`,
        body: `${measurer} не отметил «Я на объекте» ${s.exact ? 'к' : 'до'} ${measureClockText(s.end)}${s.departed ? ' (выехал)' : ''}.`,
        link: `#/order/${o.id}` });
    }
  }
  return out;
}
/** Adds the current user's due reminders and flags to the bell; saves only when something is new. */
function measureArrivalSweep(now = Date.now()) {
  if (typeof db === 'undefined' || !db || !Array.isArray(db.orders) || !state?.currentUserId) return 0;
  if (typeof crmImportMode === 'function' && crmImportMode()) return 0;
  db.notifications = Array.isArray(db.notifications) ? db.notifications : [];
  const have = new Set(db.notifications.map(n => n && n.id));
  const fresh = measureArrivalAlertsFor(state.currentUserId, db.orders, db.users, now).filter(n => !have.has(n.id));
  if (fresh.length) {
    for (const n of fresh) db.notifications.push({ id: n.id, userId: n.userId, title: n.title, body: n.body, link: n.link, readAt: null, createdAt: new Date(n.at).toISOString() });
    save();
  }
  // Badges turn yellow or red with the clock alone, so redraw whenever a state moves,
  // not only when the bell gets an entry.
  const signature = measureArrivalSignature(db.orders, now);
  const moved = signature !== state._measureArrivalSignature;
  state._measureArrivalSignature = signature;
  if (fresh.length || moved) measureArrivalRedraw();
  return fresh.length;
}
/** One line per booked measurement and its arrival state; changes only when a badge would. */
function measureArrivalSignature(orders, now = Date.now()) {
  return (orders || [])
    .filter(o => o && o.status === 'measurement_scheduled')
    .map(o => `${o.id}:${measureArrivalState(o, now)?.key || '-'}`)
    .join('|');
}
/** Background redraw: waits while someone is typing in a form, so a modal keeps its edits. */
function measureArrivalRedraw() {
  if (typeof renderBackground === 'function') renderBackground();
  else if (typeof render === 'function') render();
}
function measureArrivalStartSweep() {
  if (typeof setInterval !== 'function' || state._measureArrivalSweep) return;
  // The screen just drawn already shows today's badges: remember them, so the first
  // check redraws only if one changed since (no full redraw seconds after every open).
  try { state._measureArrivalSignature = measureArrivalSignature(typeof db !== 'undefined' && db ? db.orders : [], Date.now()); } catch (error) { /* drawn on the next change */ }
  const tick = () => { try { measureArrivalSweep(); } catch (error) { console.warn('[measure-arrival]', error); } };
  setTimeout(tick, 5000);
  state._measureArrivalSweep = setInterval(tick, 60000);
}

// ---------- ОКНО ПРИЕЗДА В НАЗНАЧЕНИИ ЗАМЕРА ----------
/** «Приедем с … до …»: exact time by default, quick +1/+2/+3 h, or any end time. */
function measureWindowFieldHtml(id, startIso, endIso) {
  const start = Date.parse(startIso || '');
  const end = Date.parse(endIso || '');
  const until = Number.isFinite(start) && Number.isFinite(end) && end > start ? scheduleLocalParts(endIso).time : '';
  const chips = [[0, 'Точно ко времени'], [1, '+1 час'], [2, '+2 часа'], [3, '+3 часа']]
    .map(([hours, label]) => `<button type="button" class="sched-chip ${hours === 0 && !until ? 'on' : ''}" data-window-hours="${hours}" onclick="measureWindowChip('${id}',${hours})">${label}</button>`).join('');
  return `<div class="sched-dt" data-measure-window="${id}">
    <div class="sched-dt-label">Окно приезда <span class="sched-req">клиент увидит то же время</span></div>
    <div class="sched-dt-chips">${chips}</div>
    <div class="sched-dt-row"><label>Приеду до<input type="time" id="${id}-until" step="900" value="${until}" oninput="measureWindowClearError('${id}')"></label></div>
    <div class="sched-error" id="${id}-until-error" hidden></div>
  </div>`;
}
function measureWindowChip(id, hours) {
  const time = document.getElementById(id + '-time')?.value || '';
  const input = document.getElementById(id + '-until');
  if (!input) return;
  if (hours && !time) {
    const box = document.getElementById(id + '-until-error');
    if (box) { box.textContent = 'Сначала выберите время начала.'; box.hidden = false; }
    return;
  }
  if (!hours) input.value = '';
  else {
    const [h, m] = time.split(':').map(Number);
    const total = Math.min(23 * 60 + 45, h * 60 + m + hours * 60);
    input.value = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
  }
  document.querySelectorAll(`[data-measure-window="${id}"] .sched-chip`).forEach(chip => chip.classList.toggle('on', Number(chip.dataset.windowHours) === hours));
  measureWindowClearError(id);
}
function measureWindowClearError(id) {
  const box = document.getElementById(id + '-until-error');
  if (box) box.hidden = true;
}
/**
 * The end of the window as ISO on the start's day: '' for an exact time,
 * null (with the error shown) when the end is not after the start.
 */
/** A moved measurement keeps the length of its arrival window (8–9 moved to 10 becomes 10–11). */
function measureWindowMove(o, nextStartIso) {
  const w = measureWindow(o);
  const next = Date.parse(nextStartIso || '');
  if (!w || w.exact || !Number.isFinite(next)) { delete o.measurementWindowEndAt; return; }
  o.measurementWindowEndAt = new Date(next + (w.end - w.start)).toISOString();
}
function measureReadWindowEnd(id, startIso) {
  const until = document.getElementById(id + '-until')?.value || '';
  if (!until) return '';
  const date = scheduleLocalParts(startIso).date;
  const endIso = date && typeof officeWallIso === 'function' ? officeWallIso(date, until) : '';
  if (endIso && Date.parse(endIso) > Date.parse(startIso)) return endIso;
  const box = document.getElementById(id + '-until-error');
  const text = 'Окно должно заканчиваться позже начала. Для точного времени нажмите «Точно ко времени».';
  if (box) { box.textContent = text; box.hidden = false; } else if (typeof alert === 'function') alert(text);
  document.getElementById(id + '-until')?.focus?.();
  return null;
}

// ---------------------------------------------------------------------------
// Plaud AI dictaphone (Owner, 2026-11-12): «диктофон с ИИ слушает разговор с
// клиентом и заполняет проект». Plaud → Zapier → /api/webhooks/plaud; the
// recordings appear in the measurement window, and one tap lets AI put the
// client's wishes into the project notes and the dictated sizes into rooms.
function plaudState() {
  state._plaud = state._plaud || { byOrder: {}, unassigned: null, loading: {}, open: {}, loadedAt: {} };
  return state._plaud;
}
function plaudRefreshMeasure(oid) {
  if (typeof document === 'undefined' || typeof render !== 'function') return;
  if (state.modal && typeof renderManagerMeasureModal === 'function' && String(state.modal).includes('manager-measure-modal') && String(state.modal).includes(`data-measure-order-id="${oid}"`)) {
    if (typeof preservePositionForNextRender === 'function') preservePositionForNextRender();
    state.modal = renderManagerMeasureModal(oid);
    render();
  }
}
async function plaudLoad(oid, force = false) {
  const s = plaudState();
  // Codex review #506: Plaud delivers minutes later — re-read at most once a minute.
  if (typeof fetch !== 'function' || s.loading[oid] || (!force && s.byOrder[oid] && Date.now() - (s.loadedAt[oid] || 0) < 60000)) return;
  s.loading[oid] = true;
  try {
    const get = async query => {
      const response = await fetch('/api/v1/plaud/recordings?' + query, { credentials: 'same-origin', cache: 'no-store' });
      if (!response.ok) throw new Error('plaud ' + response.status);
      return (await response.json())?.data?.recordings || [];
    };
    // The unmatched inbox is owner/manager only (any client's conversation).
    const privileged = ['owner', 'manager'].includes(currentUser()?.role);
    const [own, unassigned] = await Promise.all([get('orderId=' + encodeURIComponent(oid)), privileged ? get('unassigned=1').catch(() => []) : Promise.resolve([])]);
    s.byOrder[oid] = own;
    s.unassigned = unassigned;
  } catch (error) {
    s.byOrder[oid] = s.byOrder[oid] || [];
    s.failed = true;
  } finally {
    s.loading[oid] = false;
    const before = JSON.stringify(s._shown?.[oid] || null);
    s._shown = s._shown || {};
    s._shown[oid] = [(s.byOrder[oid] || []).map(rec => rec.id + rec.applied_at), (s.unassigned || []).map(rec => rec.id)];
    s.loadedAt[oid] = Date.now();
    // Re-render only when something changed, so a refresh never jumps the screen.
    if (force || before !== JSON.stringify(s._shown[oid])) plaudRefreshMeasure(oid);
  }
}
async function plaudPatch(body) {
  const response = await fetch('/api/v1/plaud/recordings', { method: 'PATCH', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error('plaud ' + response.status);
  return (await response.json())?.data?.recording;
}
function plaudRecordingDate(rec) {
  const at = new Date(rec.recorded_at || rec.received_at);
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}
function plaudRecordingHtml(oid, rec) {
  const minutes = rec.duration_sec ? ` · ${Math.max(1, Math.round(rec.duration_sec / 60))} мин` : '';
  const applied = rec.applied_at ? '<span style="color:#15803d;font-weight:700"> · ✓ внесено в проект</span>' : '';
  return `<div class="plaud-recording" data-plaud-id="${academyEsc(rec.id)}" style="border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-top:8px;background:#fff">
    <div style="font-weight:700">${academyEsc(rec.title)}</div>
    <div class="text-xs text-gray-500">${academyEsc(plaudRecordingDate(rec))}${minutes}${applied}</div>
    ${rec.summary ? `<div class="text-sm mt-2" style="white-space:pre-wrap;max-height:180px;overflow:auto">${academyEsc(rec.summary)}</div>` : ''}
    ${rec.transcript ? `<details class="mt-2"><summary class="text-xs" style="cursor:pointer">Полный текст разговора</summary><div class="text-xs mt-1" style="white-space:pre-wrap;max-height:260px;overflow:auto">${academyEsc(rec.transcript)}</div></details>` : ''}
    <button type="button" class="btn-primary mt-2" data-plaud-fill style="min-height:48px;width:100%" onclick="plaudAiFill('${oid}','${academyEsc(rec.id)}')">✨ ${rec.applied_at ? 'Заполнить ещё раз' : 'Заполнить проект из разговора'}</button>
  </div>`;
}
function plaudMeasureBlockHtml(o) {
  if (!o) return '';
  const s = plaudState();
  const own = s.byOrder[o.id];
  if (typeof setTimeout === 'function') setTimeout(() => plaudLoad(o.id), 0);
  if (!own) return '';
  const unassigned = (s.unassigned || []).slice(0, 5);
  if (!own.length && !unassigned.length) return '';
  const inbox = unassigned.length ? `<div class="text-xs font-bold text-slate-600 mt-3">Непривязанные записи — это разговор по этому проекту?</div>${unassigned.map(rec => `<div style="display:flex;gap:8px;align-items:center;justify-content:space-between;border:1px dashed #cbd5e1;border-radius:10px;padding:8px;margin-top:6px">
      <div><div class="text-sm font-semibold">${academyEsc(rec.title)}</div><div class="text-xs text-gray-500">${academyEsc(plaudRecordingDate(rec))}</div></div>
      <button type="button" class="btn-ghost" data-plaud-link style="min-height:44px" onclick="plaudLinkHere('${o.id}','${academyEsc(rec.id)}')">Привязать сюда</button></div>`).join('')}` : '';
  return `<details class="plaud-measure-block" ${s.open[o.id] ? 'open' : ''} ontoggle="plaudState().open['${o.id}']=this.open" style="margin-top:8px;border:1px solid #ddd6fe;background:#faf5ff;border-radius:12px;padding:8px 12px">
    <summary style="cursor:pointer;font-weight:800;min-height:40px">🎙 Диктофон Plaud · ${own.length} ${own.length === 1 ? 'запись' : 'записей'}${own.some(rec => !rec.applied_at) ? ' <span style="color:#7c3aed">· новая — нажмите</span>' : ''}${unassigned.length ? ` · ${unassigned.length} без проекта` : ''}</summary>
    ${own.map(rec => plaudRecordingHtml(o.id, rec)).join('')}
    ${inbox}
  </details>`;
}
async function plaudLinkHere(oid, id) {
  try {
    await plaudPatch({ id, orderId: oid });
    await plaudLoad(oid, true);
  } catch (error) {
    if (typeof crmNotice === 'function') crmNotice('Не получилось привязать запись. Попробуйте ещё раз.');
  }
}
/** Parses AI JSON into a clean, size-checked plan (pure — covered by tests). */
function plaudParsePlan(text) {
  let parsed = null;
  try { parsed = JSON.parse(String(text || '').match(/\{[\s\S]+\}/)?.[0] || ''); } catch (error) { parsed = null; }
  if (!parsed || typeof parsed !== 'object') return null;
  const str = (value, max = 300) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  const inch = value => { const n = Number(value); return Number.isFinite(n) && n >= 4 && n <= 600 ? Math.round(n * 100) / 100 : null; };
  const wishes = (Array.isArray(parsed.client_wishes) ? parsed.client_wishes : []).map(item => str(item, 200)).filter(Boolean).slice(0, 12);
  const rooms = (Array.isArray(parsed.rooms) ? parsed.rooms : []).slice(0, 30).map(room => ({
    name: str(room?.name, 80) || 'Комната',
    windows: (Array.isArray(room?.windows) ? room.windows : []).slice(0, 60).map(w => ({
      name: str(w?.name, 80),
      width_in: inch(w?.width_in),
      height_in: inch(w?.height_in),
      qty: Math.min(50, Math.max(1, Math.round(Number(w?.qty) || 1))),
      notes: str(w?.notes, 200),
    })).filter(w => w.width_in && w.height_in),
  })).filter(room => room.windows.length);
  return { wishes, budget: str(parsed.budget, 120), timing: str(parsed.timing, 120), notes: str(parsed.notes, 600), rooms };
}
/** Applies the plan: wishes → project note + timeline, sizes → rooms (marked «сверить»). */
function plaudApplyPlan(o, plan, recTitle = '') {
  if (!o || !plan) return { windows: 0, rooms: 0 };
  const parts = [];
  if (plan.wishes.length) parts.push('Пожелания: ' + plan.wishes.join('; '));
  if (plan.budget) parts.push('Бюджет: ' + plan.budget);
  if (plan.timing) parts.push('Сроки: ' + plan.timing);
  if (plan.notes) parts.push(plan.notes);
  if (parts.length) {
    const note = '🎙 Plaud: ' + parts.join(' · ');
    o.notes = o.notes ? `${o.notes}\n${note}` : note;
  }
  o.measurements = o.measurements || { rooms: [] };
  o.measurements.rooms = o.measurements.rooms || [];
  let windows = 0;
  let rooms = 0;
  plan.rooms.forEach(planRoom => {
    let room = o.measurements.rooms.find(r => String(r.name || '').trim().toLowerCase() === planRoom.name.toLowerCase());
    if (!room) {
      const defaultCatalogId = (typeof defaultCatalogIdForOrder === 'function' && defaultCatalogIdForOrder(o)) || null;
      const scope = typeof managerActiveMeasureScope === 'function' ? managerActiveMeasureScope(o) : '';
      room = { id: uid(), name: planRoom.name, windows: [], defaultCatalogId, defaultCatalogByScope: defaultCatalogId && scope ? { [scope]: defaultCatalogId } : {} };
      o.measurements.rooms.push(room);
      rooms += 1;
    }
    room.windows = room.windows || [];
    planRoom.windows.forEach(w => {
      const win = managerWindowDefaults(o, room, {});
      if (w.name) win.name = w.name;
      win.width = Math.round(inches_to_mm(w.width_in));
      win.height = Math.round(inches_to_mm(w.height_in));
      win.sizePlaceholder = { width: false, height: false };
      win.qty = w.qty;
      win.verificationStatus = 'UNVERIFIED';
      win.internalNotes = ['Из диктофона Plaud — сверить размер', w.notes].filter(Boolean).join(' · ');
      room.windows.push(win);
      windows += 1;
    });
  });
  o.timeline = o.timeline || [];
  o.timeline.push({ at: new Date().toISOString(), key: 'plaud_applied', by: state.currentUserId, note: `Диктофон Plaud${recTitle ? ` «${recTitle}»` : ''}: ${windows} размеров, ${plan.wishes.length} пожеланий` });
  if (windows && typeof invalidateProjectEstimate === 'function') invalidateProjectEstimate(o, 'Размеры из диктофона Plaud');
  return { windows, rooms };
}
async function plaudAiFill(oid, id) {
  const o = getOrder(oid);
  const rec = (plaudState().byOrder[oid] || []).find(item => item.id === id);
  if (!o || !rec) return;
  const prompt = `Это запись разговора замерщика оконной плёнки с клиентом (диктофон Plaud). Извлеки ТОЛЬКО то, что прямо сказано, ничего не выдумывай.
Верни СТРОГО JSON:
  {
  "client_wishes": ["жара в спальне", "приватность в ванной", ...],
  "budget": "<если клиент назвал бюджет, иначе пусто>",
  "timing": "<когда клиент хочет установку, иначе пусто>",
  "notes": "<прочее важное для проекта коротко, иначе пусто>",
  "rooms": [{ "name": "Спальня", "windows": [{ "name": "Окно 1", "width_in": 36, "height_in": 60, "qty": 1, "notes": "" }] }]
  }
Размеры переводи в дюймы (мм / 25.4, см / 2.54, футы × 12). Окно без обоих размеров не включай. Ответь на русском.

Название записи: ${rec.title}
Сводка Plaud:
${rec.summary.slice(0, 6000)}

Разговор:
${rec.transcript.slice(0, 60000)}`;
  if (typeof crmNotice === 'function') crmNotice('✨ AI читает разговор… 10–40 секунд');
  try {
    const plan = plaudParsePlan(await callClaude([{ role: 'user', content: prompt }], { model: 'claude-sonnet-4-6', maxTokens: 3000 }));
    if (!plan) { if (typeof crmNotice === 'function') crmNotice('AI не смог разобрать разговор. Посмотрите сводку и внесите вручную.'); return; }
    const sizes = plan.rooms.reduce((sum, room) => sum + room.windows.length, 0);
    const lines = [
      plan.wishes.length ? 'Пожелания: ' + plan.wishes.join('; ') : '',
      plan.budget ? 'Бюджет: ' + plan.budget : '',
      plan.timing ? 'Сроки: ' + plan.timing : '',
      sizes ? `Размеры: ${sizes} окон в ${plan.rooms.length} помещениях (${plan.rooms.map(room => room.name).join(', ')})` : 'Размеров в разговоре нет',
    ].filter(Boolean);
    if (!lines.length || !confirm('Внести в проект?\n\n' + lines.join('\n'))) return;
    const result = plaudApplyPlan(o, plan, rec.title);
    save();
    try { await plaudPatch({ id, applied: true }); rec.applied_at = new Date().toISOString(); } catch (error) {}
    if (typeof crmNotice === 'function') crmNotice(`Готово: ${result.windows} размеров внесено — сверьте их на объекте.`);
    if (typeof refreshManagerMeasureModal === 'function' && String(state.modal || '').includes('manager-measure-modal')) refreshManagerMeasureModal(oid);
    else plaudRefreshMeasure(oid);
  } catch (error) {
    if (typeof crmNotice === 'function') crmNotice('AI сейчас недоступен. Сводка разговора сохранена — попробуйте позже.');
  }
}

// ---------------------------------------------------------------------------
// ПЛЁНКА У КАЖДОГО ОКНА + «КЛИЕНТ ВЫБЕРЕТ НА МЕСТЕ» (Owner, 2026-11-12):
// «на одном окне матовую, на другом Black Silver» — a window may take a film
// of another direction (it moves to that direction's service); and «приезжайте
// с плёнкой, на месте выберем» — sizes, KP and the installation date go ahead,
// the KP is priced by the recommended of 2–3 films the crew brings, and the
// final film is picked on site.
function windowFilmOnSiteValue() { return '__onsite'; }
function projectFilmOnSiteWindows(o) {
  return measureAllWindows(o).map(({ win }) => win).filter(win => win.filmOnSite);
}
function projectHasFilmOnSite(o) {
  return projectFilmOnSiteWindows(o).length > 0 && !o.filmVariantChosenAt;
}
/** The assigned measurer picks films too — without prices. */
function projectUserCanPickFilm(o, user = currentUser()) {
  if (!o || !user) return false;
  if (orderUserCanSeeMoney(o, user)) return true;
  return user.role === 'measurer' && String(o.measurerId || '') === String(state.currentUserId || user.id || '');
}
/** Films outside the window's own service: shown as «другое направление — окно перейдёт». */
function projectWindowOtherDirectionFilms(o, win) {
  const scope = win.measureScope || o.serviceType || '';
  return (db.settings.catalog || []).filter(film => film && !film.archived && measureScopeByCatalog(film) !== measureScopeInfo(scope).key && projectOfferingForFilm(measureScopeByCatalog(film), film))
    .sort((a, b) => String(catalogShortLabel(a)).localeCompare(String(catalogShortLabel(b))));
}
function projectWindowExtraFilmOptionsHtml(o, win) {
  const other = projectWindowOtherDirectionFilms(o, win);
  const onsite = projectWindowCurrentFilmOptionHtml(o, win) + `<option value="${windowFilmFromListValue()}">📚 Выбрать из общего списка…</option><option value="${windowFilmOnSiteValue()}" ${win.filmOnSite ? 'selected' : ''}>🎨 Клиент выберет на месте</option>`;
  const groups = {};
  other.forEach(film => { const key = measureScopeInfo(measureScopeByCatalog(film)).short || 'Другое'; (groups[key] = groups[key] || []).push(film); });
  return onsite + Object.keys(groups).map(key => `<optgroup label="${academyEsc(key)} — окно перейдёт в это направление">${groups[key].map(film => `<option value="${academyEsc(film.id)}">${academyEsc(catalogShortLabel(film))}</option>`).join('')}</optgroup>`).join('');
}
function windowFilmOnSiteNoteHtml(o, win) {
  if (!win.filmOnSite) return '';
  const variants = projectFilmVariants(o).map(id => getCatalogItem(id)).filter(Boolean);
  return `<div class="text-xs" data-film-onsite-note style="color:#7c3aed;font-weight:700">🎨 Клиент выберет на месте${variants.length >= 2 ? `: ${academyEsc(variants.map(catalogShortLabel).join(' / '))}` : ' — отметьте 2–3 плёнки ниже'}</div>`;
}
/** Measurer's select (no prices): film of any direction or «выберет на месте». */
function windowFilmQuickSelectHtml(o, room, win) {
  if (!projectUserCanPickFilm(o)) return '';
  const own = measureScopeInfo(win.measureScope || o.serviceType).key;
  // Owner, 2026-12-18 («не могу выбрать плёнку», Madico 14 mil on a protective
  // window): a film placed «также в» this window's category is listed under it,
  // and the window's own film always shows as chosen.
  const ownCategory = windowScopeCategory(o, win);
  const inOwn = film => measureScopeByCatalog(film) === own || (typeof catalogItemInCategory === 'function' && catalogItemInCategory(film, ownCategory));
  const films = (db.settings.catalog || []).filter(film => film && !film.archived && (inOwn(film) || projectOfferingForFilm(measureScopeByCatalog(film), film)));
  const current = !win.filmOnSite ? windowCatalog(win) : null;
  if (current && !films.some(film => film.id === current.id)) films.unshift(current);
  const groups = {};
  films.forEach(film => { const key = (inOwn(film) ? measureScopeInfo(own).short : measureScopeInfo(measureScopeByCatalog(film)).short) || 'Плёнка'; (groups[key] = groups[key] || []).push(film); });
  const chosen = current ? `<div class="text-xs" data-window-film-chosen style="color:#14675d;font-weight:800;margin-top:4px">✓ Плёнка: ${academyEsc(catalogShortLabel(current))}</div>` : '';
  return `<label class="manager-window-field" data-window-film-quick>Плёнка этого окна<select onchange="projectSetWindowFilm('${o.id}','${room.id}','${win.id}',this.value,true)">
    <option value="">${current ? '' : 'Выберите плёнку'}</option>
    <option value="${windowFilmFromListValue()}">📚 Выбрать из общего списка…</option>
    <option value="${windowFilmOnSiteValue()}" ${win.filmOnSite ? 'selected' : ''}>🎨 Клиент выберет на месте</option>
    ${Object.keys(groups).map(key => `<optgroup label="${academyEsc(key)}">${groups[key].map(film => `<option value="${academyEsc(film.id)}" ${!win.filmOnSite && win.catalogId === film.id ? 'selected' : ''}>${academyEsc(catalogShortLabel(film))}</option>`).join('')}</optgroup>`).join('')}
  </select></label>${chosen}${windowFilmOnSiteNoteHtml(o, win)}`;
}
/** Picks a sized service of the film's direction that sells this film (or the first one). */
function projectOfferingForFilm(scopeKey, film) {
  const sized = serviceOfferingsFor(serviceOfferingDirection(scopeKey)).filter(item => serviceOfferingNeedsSizes(item) && !serviceOfferingNoFilm(item));
  // Codex review #508: never an unrelated service — no matching service, no move.
  return sized.find(item => serviceOfferingAllowedFilmIds(item).includes(film.id)) || null;
}
/**
 * Sets one window's film. Returns true when handled here: «на месте», or a film
 * of another direction (the window moves there with a matching service).
 * A film of the window's own service stays with projectSetWindowSolution.
 */
function projectSetWindowFilmSpecial(o, room, win, value) {
  if (value === windowFilmOnSiteValue()) {
    win.filmOnSite = true;
    const recommended = getCatalogItem(projectFilmVariants(o)[0]);
    if (recommended && measureScopeByCatalog(recommended) === measureScopeInfo(win.measureScope || o.serviceType).key) {
      win.catalogId = recommended.id;
      win.filmType = catalogLabel(recommended);
    } else { win.catalogId = ''; win.filmType = ''; }
    o.filmChoicePending = true;
    o.filmVariantChosenAt = null;
    o.filmVariantChosenId = null;
    return { moved: false };
  }
  const film = getCatalogItem(value);
  if (!film || film.archived) return null;
  const currentScope = measureScopeInfo(win.measureScope || o.serviceType).key;
  // Codex review #509: a film placed «также в» this window's category stays in this direction.
  const scope = typeof catalogItemInCategory === 'function' && catalogItemInCategory(film, windowScopeCategory(o, win)) ? currentScope : measureScopeByCatalog(film);
  if (scope === currentScope && serviceOffering(win.offeringId) && serviceOfferingAllowedFilmIds(serviceOffering(win.offeringId)).includes(film.id)) {
    win.filmOnSite = false;
    return null; // the window's own service: the usual path
  }
  win.filmOnSite = false;
  if (scope !== currentScope && !projectOfferingForFilm(scope, film)) return { rejected: true };
  if (scope !== currentScope) {
    win.measureScope = scope;
    win.winType = normalizeMeasureWindowTypeForScope(scope, win.winType);
    syncWindowPanelsForType(win, scope);
    const offering = projectOfferingForFilm(scope, film);
    applyWindowOffering(win, offering);
    if (offering) {
      o.offeringIds = [...new Set([...(o.offeringIds || []), offering.id])];
      o.offeringUnits = { ...(o.offeringUnits || {}), [offering.id]: o.offeringUnits?.[offering.id] || serviceOfferingUnit(offering) };
    }
    o.serviceTypes = [...new Set([...(Array.isArray(o.serviceTypes) ? o.serviceTypes : []), scope])];
  }
  win.catalogId = film.id;
  win.filmType = catalogLabel(film);
  return { moved: scope !== currentScope, scope };
}
function projectSetWindowFilm(oid, rid, wid, value, inMeasurement = false) {
  const o = getOrder(oid);
  const room = o?.measurements?.rooms?.find(item => item.id === rid);
  const win = room?.windows?.find(item => item.id === wid);
  if (!o || !win || !value || !projectUserCanPickFilm(o)) return false;
  if (value === windowFilmFromListValue()) { openWindowFilmListModal(oid, rid, wid, inMeasurement); return false; }
  const result = projectSetWindowFilmSpecial(o, room, win, value);
  if (result?.rejected) {
    alert('Эта плёнка не привязана ни к одной услуге своего направления. Владелец может привязать её в «Услуги и цены».');
    return false;
  }
  if (!result) {
    // Same-direction film for a window without a matching service: the measurer may still set it.
    const film = getCatalogItem(value);
    if (!film) return false;
    win.filmOnSite = false;
    win.catalogId = film.id;
    win.filmType = catalogLabel(film);
  }
  if (typeof syncProjectIncludedServices === 'function') syncProjectIncludedServices(o);
  invalidateProjectEstimate(o, 'Изменена плёнка окна');
  save();
  if (result?.moved) {
    state._managerActiveScopeByOrder = state._managerActiveScopeByOrder || {};
    state._managerActiveScopeByOrder[o.id] = result.scope;
    if (typeof crmNotice === 'function') crmNotice(`Окно перенесено в направление «${measureScopeInfo(result.scope).short}»`);
  }
  if (inMeasurement && typeof refreshManagerMeasureModal === 'function') refreshManagerMeasureModal(oid);
  else if (typeof refreshProjectEstimateWorkspace === 'function') refreshProjectEstimateWorkspace(oid);
  return true;
}
/** Measurement window: «какие плёнки везём» — the 2–3 variants for the on-site choice. */
function projectFilmOnSiteVariantsHtml(o) {
  if (!o || !projectFilmOnSiteWindows(o).length || o.filmVariantChosenAt || !projectUserCanPickFilm(o)) return '';
  return `<div data-film-onsite-variants style="margin-top:8px;border:1px solid #e9d5ff;background:#faf5ff;border-radius:12px;padding:8px 12px">
    <div style="font-weight:800">🎨 Клиент выберет плёнку на месте</div>
    <div class="text-xs text-gray-600">Отметьте 2–3 плёнки, которые везём на монтаж. ★ — рекомендуемая: по ней считается КП, клиент видит все варианты с ценами.</div>
    ${projectFilmVariantsHtml(o)}
  </div>`;
}
/** Not every window is on site: only those windows take the variants. */
function projectFilmVariantTargetWindows(o) {
  const onsite = projectFilmOnSiteWindows(o);
  return onsite.length ? onsite : projectFilmVariantWindows(o);
}
/** The choice made at the installation: the film goes onto the on-site windows and the estimate is re-approved. */
function projectChooseFilmOnSite(oid, catalogId) {
  const o = getOrder(oid);
  const film = getCatalogItem(catalogId);
  if (!o || !film || !orderUserCanSeeMoney(o, currentUser()) || !projectFilmVariants(o).includes(catalogId)) return false;
  const windows = projectFilmOnSiteWindows(o);
  if (!windows.length) return false;
  const wasApproved = projectEstimateIsApproved(o);
  projectCardEdit(() => {
    windows.forEach(win => { win.catalogId = film.id; win.filmType = catalogLabel(film); win.filmOnSite = false; win.filmChosenOnSite = true; });
    o.filmVariantChosenId = film.id;
    o.filmVariantChosenAt = new Date().toISOString();
    o.filmChoicePending = false;
    o.timeline = o.timeline || [];
    o.timeline.push({ at: o.filmVariantChosenAt, key: 'film_chosen_on_site', by: state.currentUserId, note: `Клиент выбрал плёнку на месте: ${catalogLabel(film)} (${windows.length} окон)` });
  });
  if (wasApproved) projectReapproveEstimate(o, `Плёнка выбрана на месте: ${catalogLabel(film)}`);
  save();
  return true;
}
function openFilmOnSiteChooser(oid) {
  const o = getOrder(oid);
  if (!o || !projectHasFilmOnSite(o)) return;
  const variants = projectFilmVariants(o).map(id => getCatalogItem(id)).filter(Boolean);
  const money = orderUserCanSeeMoney(o, currentUser());
  const list = variants.map((film, index) => `<button type="button" class="btn-ghost" data-onsite-choice="${academyEsc(film.id)}" style="min-height:56px;width:100%;text-align:left;margin-top:8px" ${money ? `onclick="if(projectChooseFilmOnSite('${o.id}','${jsQuote(film.id)}')){closeModal();}"` : 'disabled'}>${index === 0 ? '★ ' : ''}${academyEsc(projectFilmVariantLabel(film))}${money ? ` · ${fmtMoney(Number(film.retailPerSqft) || 0)}/sqft` : ''}</button>`).join('');
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeModal()"><div class="modal-content p-6" style="max-width:30rem" onclick="event.stopPropagation()">
    <h3 class="font-bold text-lg">🎨 Плёнку выбирают на месте</h3>
    <div class="text-sm text-gray-600 mt-1">Везём на монтаж: ${academyEsc(variants.map(catalogShortLabel).join(', ') || 'варианты ещё не отмечены')}. Окон с выбором: ${projectFilmOnSiteWindows(o).length}.</div>
    ${list || '<div class="text-sm mt-3">Отметьте 2–3 плёнки в окне замера.</div>'}
    ${money ? '<div class="text-xs text-gray-500 mt-2">После выбора расчёт пересчитается по этой плёнке.</div>' : '<div class="text-xs text-gray-500 mt-2">Выбор клиента фиксирует менеджер — сообщите ему.</div>'}
    <button type="button" class="btn-ghost mt-3" style="min-height:48px;width:100%" onclick="closeModal()">Закрыть</button>
  </div></div>`;
  render();
}

/** Codex review #508: a KP for an on-site choice is published only with 2–3 films to choose from. */
function projectFilmOnSiteProposalIssue(o) {
  if (!o || !projectHasFilmOnSite(o) || projectFilmVariants(o).length >= 2) return '';
  return 'Клиент выбирает плёнку на месте — отметьте 2–3 плёнки, которые везём (окно замера), и сформируйте КП заново.';
}

// ---------------------------------------------------------------------------
// ОБЩИЙ СПИСОК ПЛЁНОК (Owner, 2026-11-13): «нужен общий список плёнок по
// категориям; у услуги свой список — не могу выбрать из общего; нужна кнопка
// «выбрать плёнку из общего списка», а на складе — распределять плёнку между
// категориями». A window may take any film of the catalog; the warehouse shows
// every film in one list where the main category and «также в» are set.
function filmCategoryKeys() { return ['solar', 'protective', 'smart', 'privacy', 'decorative']; }
function windowFilmFromListValue() { return '__list'; }
function windowScopeCategory(o, win) {
  return canonicalCatalogCategory(String(win?.measureScope || o?.serviceType || '').replace(/_film$/, '')) || 'solar';
}
function openWindowFilmListModal(oid, rid, wid, inMeasurement = false) {
  const o = getOrder(oid);
  const room = o?.measurements?.rooms?.find(item => item.id === rid);
  const win = room?.windows?.find(item => item.id === wid);
  if (!o || !win || !projectUserCanPickFilm(o)) return;
  state._filmList = { oid, rid, wid, inMeasurement: !!inMeasurement, query: state._filmList?.wid === wid ? state._filmList.query || '' : '', brand: state._filmList?.wid === wid ? state._filmList.brand || '' : '' };
  renderWindowFilmListModal();
}
function renderWindowFilmListModal() {
  const ctx = state._filmList;
  const o = getOrder(ctx?.oid);
  const win = o?.measurements?.rooms?.find(item => item.id === ctx.rid)?.windows?.find(item => item.id === ctx.wid);
  if (!o || !win) return;
  const query = String(ctx.query || '').trim().toLowerCase();
  const own = windowScopeCategory(o, win);
  const groups = catalogByCategory();
  // Owner, 2026-11-13: the list opens on one manufacturer (Rolan PRO by default);
  // a search looks through every manufacturer.
  const allFilms = [...new Set(Object.values(groups).flat())];
  const brand = typeof filmBrandActive === 'function' ? filmBrandActive(allFilms, ctx.brand, windowCatalog(win)) : '__all';
  const inBrand = film => !!query || brand === '__all' || filmBrandKey(film) === brand;
  const order = [own, ...filmCategoryKeys().filter(key => key !== own), ...Object.keys(groups).filter(key => !filmCategoryKeys().includes(key))];
  const seen = new Set();
  const sections = order.filter(key => groups[key]?.length).map(key => {
    const films = groups[key].filter(film => inBrand(film) && !seen.has(film.id + key) && (!query || `${film.brand} ${film.model} ${catalogFilmCategory(film) || ''}`.toLowerCase().includes(query)));
    films.forEach(film => seen.add(film.id + key));
    if (!films.length) return '';
    return `<div style="margin-top:12px"><div class="text-xs font-bold text-slate-500">${filmWarehouseCategoryIcon(key)} ${academyEsc(catLabel(key))}${key === own ? ' · направление этого окна' : ''}</div>
      ${films.map(film => `<button type="button" class="btn-ghost" data-film-list-pick="${academyEsc(film.id)}" style="min-height:48px;width:100%;text-align:left;margin-top:6px;${win.catalogId === film.id ? 'border-color:#2563eb;background:#eff6ff' : ''}" onclick="projectPickWindowFilmFromList('${jsQuote(film.id)}')"><b>${academyEsc(catalogShortLabel(film))}</b>${catalogFilmCategory(film) ? ` <span class="text-xs text-gray-500">· ${academyEsc(catalogFilmCategory(film))}</span>` : ''}</button>`).join('')}</div>`;
  }).join('');
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this) closeWindowFilmListModal()"><div class="modal-content p-6" style="max-width:34rem;max-height:90vh;overflow:auto" onclick="event.stopPropagation()">
    <h3 class="font-bold text-lg">📚 Плёнка из общего списка</h3>
    <div class="text-sm text-gray-600">Окно: ${academyEsc(win.name || 'Окно')}. Все плёнки склада по категориям.</div>
    <input id="film-list-query" class="mt-3" value="${academyEsc(ctx.query || '')}" placeholder="🔎 Бренд, модель, серия" oninput="state._filmList.query=this.value;renderWindowFilmListModal();setTimeout(()=>{const el=document.getElementById('film-list-query');if(el){el.focus();el.setSelectionRange(el.value.length,el.value.length);}},0)">
    ${!query && typeof filmBrandChipsHtml === 'function' ? `<div class="mt-3">${filmBrandChipsHtml(allFilms, brand, 'windowFilmListPickBrand')}</div>` : ''}
    ${sections || '<div class="text-sm mt-4">Ничего не найдено.</div>'}
    <button type="button" class="btn-ghost mt-4" style="min-height:48px;width:100%" onclick="closeWindowFilmListModal()">Назад к замеру</button>
  </div></div>`;
  render();
}
function windowFilmListPickBrand(key) {
  if (!state._filmList) return;
  state._filmList.brand = String(key || '');
  renderWindowFilmListModal();
}
function closeWindowFilmListModal() {
  const ctx = state._filmList;
  if (ctx?.inMeasurement && typeof openManagerMeasureModal === 'function') { openManagerMeasureModal(ctx.oid); return; }
  closeModal();
  if (ctx && typeof refreshProjectEstimateWorkspace === 'function') refreshProjectEstimateWorkspace(ctx.oid);
}
/**
 * Any film from the list: a film of the window's category (main or «также в»)
 * goes straight onto the window, even if the service links other films; a film
 * of another direction moves the window when a service there sells it;
 * otherwise the owner/manager can add the film to this category in one tap.
 */
function projectPickWindowFilmFromList(catalogId) {
  const ctx = state._filmList;
  const o = getOrder(ctx?.oid);
  const room = o?.measurements?.rooms?.find(item => item.id === ctx.rid);
  const win = room?.windows?.find(item => item.id === ctx.wid);
  const film = getCatalogItem(catalogId);
  if (!o || !win || !film || film.archived || !projectUserCanPickFilm(o)) return false;
  const own = windowScopeCategory(o, win);
  let fits = catalogItemInCategory(film, own);
  if (!fits && !projectOfferingForFilm(measureScopeByCatalog(film), film)) {
    // Owner, 2026-12-18: the measurer on site puts the film on the window anyway;
    // only the owner/manager also files it into this category of the warehouse.
    if (['owner', 'manager'].includes(currentUser()?.role)) {
      if (!confirm(`Добавить «${catalogShortLabel(film)}» также в категорию «${catLabel(own)}» и поставить на это окно?`)) return false;
      film.extraCategories = [...new Set([...(Array.isArray(film.extraCategories) ? film.extraCategories : []), own])];
    }
    fits = true;
  }
  if (fits) {
    win.catalogId = film.id;
    win.filmType = catalogLabel(film);
    win.filmOnSite = false;
    win.filmFromGeneralList = true;
    invalidateProjectEstimate(o, 'Плёнка окна из общего списка');
    save();
  } else if (!projectSetWindowFilm(ctx.oid, ctx.rid, ctx.wid, film.id, false)) return false;
  closeWindowFilmListModal();
  return true;
}
/** The window's saved film is shown in its select even when the service links other films. */
function projectWindowCurrentFilmOptionHtml(o, win) {
  const film = windowCatalog(win);
  const offering = serviceOffering(win.offeringId);
  if (!film || win.filmOnSite || (offering && serviceOfferingAllowedFilmIds(offering).includes(film.id))) return '';
  return `<option value="${academyEsc(film.id)}" selected>${academyEsc(catalogShortLabel(film))} · из общего списка</option>`;
}

// Warehouse: one list of every film, the main category and «также в».
function filmCategoryCanEdit() { return ['owner', 'manager'].includes(currentUser()?.role); }
function filmCategoryEditorHtml(item) {
  if (!item) return '';
  const main = canonicalCatalogCategory(item.category);
  const extra = catalogExtraCategories(item);
  const editable = filmCategoryCanEdit();
  return `<div data-film-categories="${academyEsc(item.id)}" style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
    <select ${editable ? '' : 'disabled'} aria-label="Основная категория" style="min-height:40px;max-width:170px" onchange="setFilmMainCategory('${jsQuote(item.id)}',this.value)">${filmCategoryKeys().map(key => `<option value="${key}" ${main === key ? 'selected' : ''}>${academyEsc(catLabel(key))}</option>`).join('')}</select>
    ${filmCategoryKeys().filter(key => key !== main).map(key => `<button type="button" class="tag" data-film-extra="${key}" aria-pressed="${extra.includes(key)}" ${editable ? `onclick="event.stopPropagation();toggleFilmExtraCategory('${jsQuote(item.id)}','${key}')"` : 'disabled'} style="min-height:32px;border:1px solid ${extra.includes(key) ? '#2563eb' : '#e5e7eb'};background:${extra.includes(key) ? '#eff6ff' : '#fff'};color:${extra.includes(key) ? '#1d4ed8' : '#6b7280'}">${extra.includes(key) ? '✓ ' : '+ '}${academyEsc(catLabel(key))}</button>`).join('')}
  </div>`;
}
function setFilmMainCategory(id, category) {
  const item = getCatalogItem(id);
  const key = canonicalCatalogCategory(category);
  if (!item || !filmCategoryCanEdit() || !filmCategoryKeys().includes(key)) return;
  item.category = key;
  item.extraCategories = catalogExtraCategories(item).filter(k => k !== key);
  save();
  render();
}
function toggleFilmExtraCategory(id, category) {
  const item = getCatalogItem(id);
  const key = canonicalCatalogCategory(category);
  if (!item || !filmCategoryCanEdit() || !filmCategoryKeys().includes(key) || key === canonicalCatalogCategory(item.category)) return;
  const extra = catalogExtraCategories(item);
  item.extraCategories = extra.includes(key) ? extra.filter(k => k !== key) : [...extra, key];
  save();
  render();
}
/** Owner only: a film goes to the archive (hidden from every list) or comes back; nothing is deleted. */
function setFilmArchived(id, archived) {
  const item = getCatalogItem(id);
  if (!item || currentUser()?.role !== 'owner') return;
  if (archived && !confirm(`Убрать «${catalogShortLabel(item)}» в архив? Плёнка исчезнет из списков выбора, вернуть можно здесь же.`)) return;
  item.archived = !!archived;
  if (archived) { item.archiveReason = 'Убрана в архив владельцем'; item.archivedAt = new Date().toISOString(); }
  else { delete item.archiveReason; delete item.archivedAt; }
  save();
  render();
}
/** Brings every archived film of one manufacturer back at once. */
function restoreFilmBrand(key) {
  if (currentUser()?.role !== 'owner') return;
  const items = (db.settings.catalog || []).filter(item => item?.archived && filmBrandKey(item) === key);
  if (!items.length || !confirm(`Вернуть в работу ${items.length} плёнок «${filmBrandLabel(items[0])}»?`)) return;
  items.forEach(item => { item.archived = false; delete item.archiveReason; delete item.archivedAt; });
  save();
  render();
}
function renderAllFilmsList() {
  const query = String(state.inventoryFilmQuery || '').trim().toLowerCase();
  const owner = currentUser()?.role === 'owner';
  const matches = item => !query || `${item.brand} ${item.model} ${catalogFilmCategory(item) || ''}`.toLowerCase().includes(query);
  const byShelf = (a, b) => filmCategoryKeys().indexOf(canonicalCatalogCategory(a.category)) - filmCategoryKeys().indexOf(canonicalCatalogCategory(b.category)) || String(a.filmCategory || '').localeCompare(String(b.filmCategory || ''), 'ru') || String(catalogShortLabel(a)).localeCompare(String(catalogShortLabel(b)), 'ru', { numeric: true });
  const live = (db.settings.catalog || []).filter(item => item && !item.archived);
  const archive = (db.settings.catalog || []).filter(item => item && item.archived);
  const showArchive = owner && state.inventoryFilmArchive === true;
  const hasBrands = typeof filmBrandActive === 'function';
  const brand = hasBrands && !showArchive ? filmBrandActive(live, state.inventoryFilmBrand) : '__all';
  const items = (showArchive ? archive : live).filter(item => matches(item) && (query || brand === '__all' || filmBrandKey(item) === brand)).sort(byShelf);
  const archiveBrands = showArchive && hasBrands ? filmBrandOptions(archive) : [];
  const kept = owner && Array.isArray(db._filmBrandCleanup20261113?.kept) ? db._filmBrandCleanup20261113.kept.map(entry => ({ ...entry, item: getCatalogItem(entry.id) })).filter(entry => entry.item && !entry.item.archived && filmBrandKey(entry.item).startsWith('other:')) : [];
  return `<div class="card mb-4">
    <button class="btn-ghost text-sm mb-3" onclick="state.inventoryFilmCategory=null;state.inventoryFilmQuery='';state.inventoryFilmArchive=false;render();">← Категории плёнки</button>
    <div class="flex items-center justify-between gap-3 flex-wrap"><h3 class="font-black text-xl">${showArchive ? '🗄 Архив плёнок' : '📚 Все плёнки'}</h3>${owner && (archive.length || showArchive) ? `<button type="button" class="btn-ghost text-sm" data-film-archive-toggle style="min-height:40px" onclick="state.inventoryFilmArchive=${showArchive ? 'false' : 'true'};render();">${showArchive ? '← В работе' : `🗄 Архив · ${archive.length}`}</button>` : ''}</div>
    <p class="text-sm text-gray-500">${showArchive
      ? 'Скрытые плёнки. Они не удалены: «Вернуть» — и плёнка снова в списках выбора.'
      : `Основная категория — где плёнка живёт. «+ Категория» — где её ещё можно выбрать (матовая: декоративная и приватная). ${filmCategoryCanEdit() ? '' : 'Менять категории может менеджер или владелец.'}`}</p>
    <div class="mt-3"><input value="${academyEsc(state.inventoryFilmQuery || '')}" placeholder="🔎 Бренд, модель, серия" oninput="state.inventoryFilmQuery=this.value;render();"></div>
    ${!showArchive && !query && hasBrands ? `<div class="mt-3">${filmBrandChipsHtml(live, brand, 'setInventoryFilmBrand')}</div>` : ''}
    ${archiveBrands.length ? `<div class="mt-3" style="display:flex;gap:6px;flex-wrap:wrap">${archiveBrands.map(option => `<button type="button" class="btn-ghost text-sm" data-film-brand-restore="${academyEsc(option.key)}" style="min-height:40px" onclick="restoreFilmBrand('${jsQuote(option.key)}')">↩ Вернуть ${academyEsc(option.label)} · ${option.count}</button>`).join('')}</div>` : ''}
    ${!showArchive && kept.length ? `<div class="text-sm mt-3" data-film-kept style="background:#fffbeb;border:1px solid #fde68a;padding:10px">Не убраны в архив, потому что используются: ${kept.map(entry => `<b>${academyEsc(catalogShortLabel(entry.item))}</b> — ${academyEsc(entry.why)}`).join('; ')}. Убрать можно кнопкой «В архив» в строке плёнки.</div>` : ''}
  </div>
  <div class="card">${items.length ? items.map(item => `<div class="border-t" data-all-films-row style="padding:10px 0;display:flex;gap:10px;justify-content:space-between;align-items:center;flex-wrap:wrap">
      <button type="button" class="text-left" style="flex:1 1 220px" onclick="state.inventoryFilmCategory='${canonicalCatalogCategory(item.category)}';openFilmWarehouseModel('${jsQuote(item.id)}')"><b>${academyEsc(catalogShortLabel(item))}</b><div class="text-xs text-gray-500">${academyEsc([catLabel(canonicalCatalogCategory(item.category)), catalogFilmCategory(item)].filter(Boolean).join(' · '))}</div></button>
      ${showArchive ? '' : filmCardButtonHtml(item)}
      ${showArchive ? '' : filmCategoryEditorHtml(item)}
      ${owner ? `<button type="button" class="btn-ghost text-sm" data-film-archive="${academyEsc(item.id)}" style="min-height:40px" onclick="event.stopPropagation();setFilmArchived('${jsQuote(item.id)}',${showArchive ? 'false' : 'true'})">${showArchive ? '↩ Вернуть' : 'В архив'}</button>` : ''}
    </div>`).join('') : `<div class="empty-state"><div class="icon">🔎</div><div>${showArchive ? 'В архиве пусто.' : 'Плёнки не найдены.'}</div></div>`}</div>`;
}
function setInventoryFilmBrand(key) {
  state.inventoryFilmBrand = String(key || '');
  render();
}

// ---------------------------------------------------------------------------
// КАРТОЧКА ПЛЁНКИ: ФОТО И ЦЕНА (Owner, 2026-11-28): «напротив каждой модели нужна
// кнопка с возможностью добавить фото или карточку плёнки; нажав на неё, внести
// прайс и фото плёнки». Photos live on the catalog model (`media`), the price is
// the model's own `retailPerSqft` — no second catalog and no second price field.
function filmCardCanEdit() { return ['owner', 'manager'].includes(currentUser()?.role); }
function filmCardCanEditPrice() { return currentUser()?.role === 'owner'; }
function filmCardMedia(item) { return Array.isArray(item?.media) ? item.media.filter(Boolean) : []; }
function filmCardIsPicture(entry) { return /^data:image\//.test(String(entry?.dataUrl || '')) || String(entry?.mime || '').startsWith('image/'); }
function filmCardPriceLabel(item) {
  const price = Number(item?.retailPerSqft);
  return item?.retailPerSqft != null && item.retailPerSqft !== '' && Number.isFinite(price) && price > 0 ? `$${price.toFixed(2)} / sq ft` : '';
}
/** The button in a list row: a thumbnail and the price once they are filled, a call to fill them otherwise. */
function filmCardButtonHtml(item) {
  if (!item) return '';
  const media = filmCardMedia(item);
  const picture = media.find(filmCardIsPicture);
  const price = filmCardPriceLabel(item);
  const empty = !media.length && !price;
  if (empty && !filmCardCanEdit()) return '';
  const stack = typeof RPB_STACK_SVG === 'string' ? RPB_STACK_SVG : '';
  const thumb = `<span class="rpb-chip-thumb">${picture ? `<img src="${academyEsc(picture.dataUrl || picture.url)}" alt="">` : stack}</span>`;
  const text = empty ? 'Фото и цена' : [price || 'цена не указана', media.length ? `фото ${media.length}` : 'без фото'].join(' · ');
  return `<button type="button" class="rpb-chip" data-film-card="${academyEsc(item.id)}" onclick="event.stopPropagation();openFilmCardModal('${jsQuote(item.id)}')">${thumb}<span>${academyEsc(text)}</span></button>`;
}
function openFilmCardModal(id) {
  const item = getCatalogItem(id);
  if (!item) return;
  const editable = filmCardCanEdit();
  const priceEditable = filmCardCanEditPrice();
  const media = filmCardMedia(item);
  const group = (kind, title, hint, addLabel) => {
    const list = media.filter(entry => (entry.kind === 'card' ? 'card' : 'photo') === kind);
    return `<div class="rpb-section" data-film-card-group="${kind}">
      <div class="rpb-section-head"><div><b>${title}</b><small>${hint}</small></div>${editable && list.length ? `<button type="button" class="rpb-btn ghost" onclick="filmCardAddMedia('${jsQuote(item.id)}','${kind}')">+ Добавить</button>` : ''}</div>
      ${list.length ? `<div class="rpb-media">${list.map(entry => `<figure>
        <a href="${academyEsc(entry.url || entry.dataUrl)}" target="_blank" rel="noopener">${filmCardIsPicture(entry) ? `<img src="${academyEsc(entry.dataUrl || entry.url)}" alt="${academyEsc(entry.name || '')}">` : 'PDF · открыть'}</a>
        <figcaption><span>${academyEsc(entry.name || '')}</span>${editable ? `<button type="button" aria-label="Убрать файл" onclick="filmCardRemoveMedia('${jsQuote(item.id)}','${jsQuote(entry.id)}')">×</button>` : ''}</figcaption>
      </figure>`).join('')}</div>` : editable ? `<button type="button" class="rpb-drop" onclick="filmCardAddMedia('${jsQuote(item.id)}','${kind}')">${addLabel}</button>` : `<div class="rpb-note" style="margin-top:10px">Пока ничего не добавлено.</div>`}
    </div>`;
  };
  const line = [catLabel(canonicalCatalogCategory(item.category)), item.productName || catalogFilmCategory(item)].filter(Boolean).join(' · ');
  state.modal = `
  <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="rpb rpb-modal" data-film-card-modal="${academyEsc(item.id)}">
      <div class="rpb-hero"><div class="rpb-hero-top"><div><div class="rpb-eyebrow">${academyEsc(line)}</div><h3 class="rpb-title">${academyEsc(item.model || catalogShortLabel(item))}</h3>${item.composition ? `<div class="rpb-sub">${academyEsc(item.composition)}</div>` : ''}</div><button type="button" class="rpb-btn ghost" onclick="closeModal()">Закрыть</button></div></div>
      <div class="rpb-modal-body">
        <div class="rpb-section">
          <div class="rpb-section-head"><div><b>Цена клиенту</b><small>${priceEditable ? 'За квадратный фут. Закупка считается из прихода на склад.' : 'Цену меняет владелец.'}</small></div></div>
          <div class="rpb-price-row"><label>$<input id="film-card-price" type="number" inputmode="decimal" min="0" step="0.01" value="${item.retailPerSqft ?? ''}" placeholder="0.00" ${priceEditable ? '' : 'disabled'} onkeydown="if(event.key==='Enter')saveFilmCardPrice('${jsQuote(item.id)}')"><span>/ sq ft</span></label>${priceEditable ? `<button type="button" class="rpb-btn" style="min-height:48px" onclick="saveFilmCardPrice('${jsQuote(item.id)}')">Сохранить цену</button>` : ''}</div>
        </div>
        ${group('photo', 'Фото плёнки', 'Как плёнка выглядит на стекле: образец или объект.', '+ Добавить фото плёнки')}
        ${group('card', 'Карточка плёнки', 'Карточка образца или паспорт: фото или PDF.', '+ Добавить карточку плёнки')}
      </div>
    </div>
  </div>`;
  render();
}
function saveFilmCardPrice(id) {
  const item = getCatalogItem(id);
  if (!item || !filmCardCanEditPrice()) return;
  const raw = String(document.getElementById('film-card-price')?.value || '').trim().replace(',', '.');
  const value = raw === '' ? null : Number(raw);
  if (value !== null && (!Number.isFinite(value) || value < 0)) { alert('Цена — число, например 12.50'); return; }
  item.retailPerSqft = value;
  save();
  openFilmCardModal(id);
}
function filmCardAddMedia(id, kind = 'photo') {
  const item = getCatalogItem(id);
  if (!item || !filmCardCanEdit()) return;
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  const useStorage = typeof __crmStorageEnabled !== 'undefined' && __crmStorageEnabled === true;
  input.accept = kind === 'card' && useStorage ? 'image/*,application/pdf' : 'image/*';
  input.onchange = async () => {
    const target = getCatalogItem(id);
    if (!target) return;
    const stamp = () => ({ id: uid(), kind, uploadedAt: new Date().toISOString(), uploadedBy: state.currentUserId });
    let added = [];
    if (useStorage) {
      added = await crmAddMediaFiles(input.files, 'film-' + id, (file, uploaded) => ({ ...uploaded, ...stamp(), name: file.name, fileKind: uploaded.kind }));
    } else {
      for (const file of Array.from(input.files || [])) {
        // Without file storage the picture is kept inside the CRM data, so it is shrunk first.
        const dataUrl = await crmMakeThumb(file, 1280);
        if (!dataUrl) { alert('Не удалось прочитать ' + file.name); continue; }
        added.push({ ...stamp(), name: file.name, mime: 'image/jpeg', dataUrl });
      }
    }
    if (!added.length) return;
    target.media = [...filmCardMedia(target), ...added];
    save();
    openFilmCardModal(id);
  };
  input.click();
}
function filmCardRemoveMedia(id, mediaId) {
  const item = getCatalogItem(id);
  if (!item || !filmCardCanEdit()) return;
  if (!confirm('Убрать этот файл из карточки плёнки?')) return;
  item.media = filmCardMedia(item).filter(entry => entry.id !== mediaId);
  save();
  openFilmCardModal(id);
}


// ---------- КАРТОЧКА СОТРУДНИКА (Owner, 2026-12-03) ----------
// «Я просил касаемо зарплат, чтобы я мог открывать по каждому сотруднику карточку и в ней видел
// в разрезе месяца, недели и года зарплату, где и сколько часов он отработал, сколько миль он
// проезжал, сколько объектов он сделал, сколько и какой плёнки он поклеил. На основании этого
// я смогу вывести продуктивность и собирать данные».
// Everything is read from the projects: nothing is typed twice. Hours on site are the one thing
// the CRM did not hold, so the entry card got a field for them (o.laborHours[userId]).
function employeeCardRange(mode, shift = 0, today = new Date()) {
  const start = new Date(today); start.setHours(0, 0, 0, 0);
  let end;
  if (mode === 'week') {
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7) + shift * 7);
    end = new Date(start); end.setDate(end.getDate() + 6);
  } else if (mode === 'year') {
    start.setFullYear(start.getFullYear() + shift, 0, 1);
    end = new Date(start.getFullYear(), 11, 31);
  } else {
    start.setDate(1); start.setMonth(start.getMonth() + shift);
    end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
  }
  end.setHours(23, 59, 59, 999);
  return { start, end };
}
function employeeLineFilms(line) {
  const films = {};
  const add = (catalogId, sqft) => {
    if (!(sqft > 0)) return;
    const label = catalogId && getCatalogItem(catalogId) ? catalogLabel(getCatalogItem(catalogId)) : 'Плёнка не указана';
    films[label] = (films[label] || 0) + sqft;
  };
  if (line.kind === 'windows') (line.windows || []).forEach(win => add(win.catalogId, windowActualAreaSqft(win)));
  else if (line.unit === 'sqft' || (line.sources || [])[0]?.unit === 'sqft') add((line.sources || [])[0]?.catalogId, Number(line.qty) || 0);
  return films;
}
function employeeLineDates(o, line) {
  const days = new Set();
  (line.sources || []).forEach(source => {
    const from = projectQuickDateValue(source?.startDate) || projectQuickDateValue(source?.endDate);
    const to = projectQuickDateValue(source?.endDate) || from;
    if (!from) return;
    const cursor = new Date(`${from}T12:00:00.000Z`), last = new Date(`${to}T12:00:00.000Z`);
    for (let guard = 0; cursor <= last && guard < 120; guard += 1) { days.add(cursor.toISOString().slice(0, 10)); cursor.setUTCDate(cursor.getUTCDate() + 1); }
  });
  const fallback = line.installationAt || o.installationDoneAt || o.installationAt || '';
  if (!days.size && fallback) days.add(String(new Date(fallback).toISOString()).slice(0, 10));
  return [...days].sort();
}
/** What one employee did in a period: objects, film, miles, hours — and what was accrued and paid. */
function employeeWorkStats(user, start, end, orders = db.orders) {
  const inRange = day => { const at = new Date(`${day}T12:00:00`); return at >= start && at <= end; };
  const objects = [];
  const films = {};
  let measurements = 0, sales = 0, salesRevenue = 0;
  (orders || []).forEach(o => {
    const oneWay = typeof projectOneWayMiles === 'function' ? projectOneWayMiles(o) : (Number(o?.travel?.miles) > 0 ? Number(o.travel.miles) : (Number(o.distanceKm) > 0 ? Number(o.distanceKm) / 1.609 : 0));
    const visits = new Set();
    const own = {};
    let sqft = 0;
    projectLines(o).filter(line => (line.installerIds || []).includes(user.id)).forEach(line => {
      const days = employeeLineDates(o, line).filter(inRange);
      if (!days.length) return;
      days.forEach(day => visits.add(day));
      const crew = Math.max(1, new Set(line.installerIds || []).size);
      Object.entries(employeeLineFilms(line)).forEach(([label, area]) => { own[label] = (own[label] || 0) + area / crew; sqft += area / crew; });
    });
    if (visits.size) {
      Object.entries(own).forEach(([label, area]) => { films[label] = (films[label] || 0) + area; });
      objects.push({
        orderId: o.id, number: o.number || '', client: getClient(o.clientId)?.name || '—', address: orderAddress(o, getClient(o.clientId)) || '',
        // Owner, 2026-12-03: «пробег на каждый объект (автоматически, в одну сторону от офиса в Westlake Village)».
        days: [...visits].sort(), sqft, films: own, miles: oneWay * visits.size,
        hours: Math.max(0, Number(o.laborHours?.[user.id]) || 0), role: 'Монтаж', oneWay,
      });
    }
    const measuredOn = o.measurerId === user.id && o.measurementDoneAt ? String(new Date(o.measurementDoneAt).toISOString()).slice(0, 10) : '';
    if (measuredOn && inRange(measuredOn)) {
      measurements += 1;
      objects.push({ orderId: o.id, number: o.number || '', client: getClient(o.clientId)?.name || '—', address: orderAddress(o, getClient(o.clientId)) || '', days: [measuredOn], sqft: 0, films: {}, miles: oneWay, hours: 0, role: 'Замер', oneWay });
    }
    const soldOn = o.managerId === user.id && o.createdAt ? String(new Date(o.createdAt).toISOString()).slice(0, 10) : '';
    if (soldOn && inRange(soldOn)) { sales += 1; salesRevenue += orderRevenue(o); }
  });
  objects.sort((a, b) => String(b.days[0]).localeCompare(String(a.days[0])));
  const pay = calcUserPayoutForPeriod(user.id, start, end, orders);
  const paid = payrollPaidForPeriod(user.id, start, end);
  const installed = objects.filter(item => item.role === 'Монтаж');
  return {
    objects, films, measurements, sales, salesRevenue,
    installs: new Set(installed.map(item => item.orderId)).size,
    workDays: new Set(objects.flatMap(item => item.days)).size,
    sqft: installed.reduce((sum, item) => sum + item.sqft, 0),
    miles: objects.reduce((sum, item) => sum + item.miles, 0),
    hours: installed.reduce((sum, item) => sum + item.hours, 0),
    hoursMissing: installed.filter(item => !(item.hours > 0)).length,
    accrued: Number(pay.total) || 0, paid: Number(paid) || 0, breakdown: pay.breakdown || [],
    bonus: (pay.breakdown || []).filter(b => b.kind === 'bonus').reduce((sum, b) => sum + (Number(b.amount) || 0), 0),
    topUp: (pay.breakdown || []).filter(b => b.kind === 'weekly_minimum').reduce((sum, b) => sum + (Number(b.amount) || 0), 0),
    weeks: employeeCardWeeks(user, start, end, objects, pay.breakdown || []),
    payments: (db.payrollPayments || []).filter(p => p.userId === user.id && p.paidAt && new Date(p.paidAt) >= start && new Date(p.paidAt) <= end)
      .sort((a, b) => String(b.paidAt).localeCompare(String(a.paidAt))),
  };
}
/** Week by week (Monday to Sunday) inside the card's period: feet, objects, work, miles, accrued, paid. */
function employeeCardWeeks(user, start, end, objects, breakdown) {
  const weeks = [];
  const monday = payrollWeekMonday(start);
  for (let guard = 0; monday <= end && guard < 60; guard += 1, monday.setDate(monday.getDate() + 7)) {
    const from = new Date(Math.max(monday.getTime(), start.getTime()));
    const sunday = new Date(monday); sunday.setDate(sunday.getDate() + 6); sunday.setHours(23, 59, 59, 999);
    const to = new Date(Math.min(sunday.getTime(), end.getTime()));
    const inWeek = value => { const at = new Date(/^\d{4}-\d{2}-\d{2}$/.test(String(value)) ? `${value}T12:00:00` : value); return at >= from && at <= to; };
    const own = objects.filter(item => item.days.some(inWeek));
    const works = new Set();
    own.forEach(item => { works.add(item.role); Object.keys(item.films || {}).forEach(label => works.add(label)); });
    weeks.push({
      from, to,
      objects: new Set(own.map(item => item.orderId)).size,
      sqft: own.reduce((sum, item) => sum + item.sqft * item.days.filter(inWeek).length / Math.max(1, item.days.length), 0),
      miles: own.reduce((sum, item) => sum + (Number(item.oneWay) || 0) * item.days.filter(inWeek).length, 0),
      works: [...works],
      accrued: breakdown.filter(b => b.date && inWeek(b.date)).reduce((sum, b) => sum + (Number(b.amount) || 0), 0),
      paid: payrollPaidForPeriod(user.id, from, to),
    });
  }
  return weeks;
}
function openEmployeeCard(userId, mode, shift) {
  if (currentUser()?.role !== 'owner') return alert('Карточку сотрудника открывает только владелец.');
  const user = getUser(userId);
  if (!user) return;
  const view = { userId, mode: mode || state.employeeCard?.mode || 'month', shift: Number.isFinite(shift) ? shift : 0 };
  state.employeeCard = view;
  const payrollRange = view.mode === 'payroll' && state.payrollRange ? state.payrollRange : null;
  const { start, end } = payrollRange
    ? { start: new Date(payrollRange.start), end: new Date(payrollRange.end) }
    : employeeCardRange(view.mode, view.shift);
  const s = employeeWorkStats(user, start, end);
  const num = (value, digits = 0) => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: digits });
  const tile = (label, value, hint = '') => `<div class="emp-tile"><small>${label}</small><b>${value}</b>${hint ? `<span>${hint}</span>` : ''}</div>`;
  const perHour = s.hours > 0 ? `${num(s.sqft / s.hours, 1)} sq ft/час · ${fmtMoney(s.accrued / s.hours)}/час` : '';
  const tab = (key, label) => `<button type="button" class="${view.mode === key ? 'btn-primary' : 'btn-ghost'} text-sm" onclick="openEmployeeCard('${user.id}','${key}',0)">${label}</button>`;
  state.modal = `
  <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content emp-card p-6" style="max-width:980px" data-employee-card="${user.id}">
      <div class="flex items-center justify-between gap-3 flex-wrap mb-3">
        <div><h3 class="font-semibold text-lg">${academyEsc(user.name)}</h3><div class="text-xs text-gray-500">${T(user.role)}${user.payConfig ? '' : ' · схема оплаты не задана (Команда → 💰)'}</div></div>
        <div class="flex gap-2 flex-wrap">
          <button class="btn-ghost text-sm" data-employee-card-bonus onclick="openPayrollBonus('${user.id}', true)">🎁 Бонус</button>
          <button class="btn-ghost text-sm" data-employee-card-pdf onclick="employeeCardPdf('${user.id}')">📄 PDF</button>
          <button class="btn-ghost text-sm" onclick="closeModal()">Закрыть</button>
        </div>
      </div>
      <div class="flex items-center gap-2 flex-wrap mb-3">
        ${tab('week', 'Неделя')}${tab('month', 'Месяц')}${tab('year', 'Год')}
        <button type="button" class="btn-ghost text-sm" aria-label="Предыдущий период" onclick="${view.mode === 'payroll' ? `payrollShiftPeriod(-1); openEmployeeCard('${user.id}','payroll',0)` : `openEmployeeCard('${user.id}','${view.mode}',${view.shift - 1})`}">◀</button>
        <b class="text-sm">${payrollRange ? `${payrollRange.startYmd} — ${payrollRange.endYmd}` : `${fmtDate(start.toISOString())} — ${fmtDate(end.toISOString())}`}</b>
        <button type="button" class="btn-ghost text-sm" aria-label="Следующий период" onclick="${view.mode === 'payroll' ? `payrollShiftPeriod(1); openEmployeeCard('${user.id}','payroll',0)` : `openEmployeeCard('${user.id}','${view.mode}',${view.shift + 1})`}">▶</button>
      </div>
      <div class="emp-tiles">
        ${tile('Начислено', fmtMoney(s.accrued), `выплачено ${fmtMoney(s.paid)} · осталось ${fmtMoney(Math.max(0, s.accrued - s.paid))}${s.topUp > 0 ? ` · в т.ч. доплата до минимума ${fmtMoney(s.topUp)}` : ''}${s.bonus > 0 ? ` · бонус сверх сделки ${fmtMoney(s.bonus)}` : ''}`)}
        ${tile('Объектов', num(s.installs), `${s.workDays} раб. дн.${s.measurements ? ` · замеров ${s.measurements}` : ''}${s.sales ? ` · проектов как менеджер ${s.sales} на ${fmtMoney(s.salesRevenue)}` : ''}`)}
        ${tile('Поклеено', `${num(s.sqft)} sq ft`, s.installs ? `${num(s.sqft / s.installs)} sq ft на объект` : '')}
        ${tile('Миль', num(s.miles), 'в одну сторону от офиса до каждого объекта, по адресам')}
        ${tile('Часов на объектах', s.hours > 0 ? num(s.hours, 1) : '—', s.hoursMissing ? `не внесены в ${s.hoursMissing} объект.` : perHour)}
      </div>
      ${s.hours > 0 && s.hoursMissing ? `<div class="text-xs text-gray-500 mb-2">${perHour} — по объектам, где часы внесены.</div>` : ''}
      <h4 class="font-semibold mt-3 mb-1">Какая плёнка</h4>
      ${Object.keys(s.films).length ? `<table class="w-full text-sm"><tbody>${Object.entries(s.films).sort((a, b) => b[1] - a[1]).map(([label, area]) => `<tr class="border-t"><td class="p-1.5">${academyEsc(label)}</td><td class="p-1.5 text-right font-semibold">${num(area)} sq ft</td></tr>`).join('')}</tbody></table>` : '<div class="text-sm text-gray-500">За период плёнка не клеилась или монтажник не отмечен в услугах проектов.</div>'}
      <h4 class="font-semibold mt-4 mb-1">Где работал</h4>
      ${s.objects.length ? `<div style="overflow-x:auto"><table class="w-full text-sm"><thead><tr class="text-xs text-gray-500"><th class="text-left p-1">Дата</th><th class="text-left p-1">Проект</th><th class="text-left p-1">Адрес</th><th class="text-left p-1">Работа</th><th class="text-right p-1">sq ft</th><th class="text-right p-1">Часы</th><th class="text-right p-1">Мили (в одну сторону)</th></tr></thead><tbody>
        ${s.objects.map(item => `<tr class="border-t"><td class="p-1.5 text-xs">${academyEsc(item.days.length > 1 ? `${fmtDate(item.days[0])} – ${fmtDate(item.days[item.days.length - 1])}` : fmtDate(item.days[0]))}</td>
          <td class="p-1.5"><a class="text-blue-600 underline cursor-pointer" onclick="closeModal(); openOrder('${item.orderId}')">${academyEsc(item.number || 'Проект')}</a><div class="text-xs text-gray-500">${academyEsc(item.client)}</div></td>
          <td class="p-1.5 text-xs">${academyEsc(item.address || '—')}</td>
          <td class="p-1.5 text-xs">${item.role}${Object.keys(item.films).length ? `: ${academyEsc(Object.keys(item.films).join(', '))}` : ''}</td>
          <td class="p-1.5 text-right">${item.sqft > 0 ? num(item.sqft) : '—'}</td><td class="p-1.5 text-right">${item.hours > 0 ? num(item.hours, 1) : '—'}</td><td class="p-1.5 text-right">${item.miles > 0 ? num(item.miles) : '—'}</td></tr>`).join('')}
      </tbody></table></div>` : '<div class="text-sm text-gray-500">За период объектов нет.</div>'}
      <h4 class="font-semibold mt-4 mb-1">За что начислено</h4>
      ${s.breakdown.length ? `<table class="w-full text-sm"><tbody>${s.breakdown.map(b => `<tr class="border-t"><td class="p-1.5 text-xs">${b.date ? fmtDate(b.date) : '—'}</td><td class="p-1.5">${b.orderNumber ? academyEsc(b.orderNumber) : '—'}</td><td class="p-1.5 text-xs">${b.kind === 'bonus' ? '🎁 ' : b.kind === 'weekly_minimum' ? '🛡 ' : ''}${academyEsc(b.label || '')}</td><td class="p-1.5 text-right font-semibold">${b.preliminary ? `<span class="text-gray-500">${fmtMoney(b.pendingAmount)}</span>` : fmtMoney(b.amount)}</td><td class="p-1.5 text-xs">${b.paid ? 'выплачено' : b.preliminary ? 'предварительно' : 'к выплате'}${b.kind === 'bonus' && !b.paid ? ` <button type="button" class="btn-ghost text-xs" title="Убрать бонус" onclick="payrollRemoveBonus('${b.bonusId}', true)">✕</button>` : ''}</td></tr>`).join('')}</tbody></table>` : '<div class="text-sm text-gray-500">Начислений за период нет.</div>'}
      ${s.weeks.length > 1 ? `<h4 class="font-semibold mt-4 mb-1">По неделям</h4>
      <div style="overflow-x:auto"><table class="w-full text-sm" data-employee-card-weeks><thead><tr class="text-xs text-gray-500"><th class="text-left p-1">Неделя</th><th class="text-right p-1">Объектов</th><th class="text-right p-1">sq ft</th><th class="text-left p-1">Работы</th><th class="text-right p-1">Мили</th><th class="text-right p-1">Начислено</th><th class="text-right p-1">Выплачено</th></tr></thead><tbody>
        ${s.weeks.map(w => `<tr class="border-t"><td class="p-1.5 text-xs">${fmtDate(w.from.toISOString())} – ${fmtDate(w.to.toISOString())}</td><td class="p-1.5 text-right">${w.objects || '—'}</td><td class="p-1.5 text-right">${w.sqft > 0 ? num(w.sqft) : '—'}</td><td class="p-1.5 text-xs">${academyEsc(w.works.join(', ') || '—')}</td><td class="p-1.5 text-right">${w.miles > 0 ? num(w.miles) : '—'}</td><td class="p-1.5 text-right">${fmtMoney(w.accrued)}</td><td class="p-1.5 text-right">${fmtMoney(w.paid)}</td></tr>`).join('')}
      </tbody></table></div>` : ''}
      <h4 class="font-semibold mt-4 mb-1">Хронология выплат</h4>
      ${s.payments.length ? `<table class="w-full text-sm" data-employee-card-payments><tbody>${s.payments.map(p => `<tr class="border-t"><td class="p-1.5 text-xs">${fmtDate(p.paidAt)}</td><td class="p-1.5 text-xs">за ${p.periodStart ? fmtDate(p.periodStart) : '—'} – ${p.periodEnd ? fmtDate(p.periodEnd) : '—'}</td><td class="p-1.5 text-right font-semibold">${fmtMoney(p.amount)}</td></tr>`).join('')}</tbody></table>` : '<div class="text-sm text-gray-500">В этом периоде выплат не было.</div>'}
    </div>
  </div>`;
  render();
}
// Owner, 2026-12-03: «выгрузка PDF (владельцу и сотруднику)». The same page for both: what was
// done, where, how many miles, what was accrued and paid. The browser's print dialog saves it as PDF.
function employeeCardPdf(userId) {
  if (currentUser()?.role !== 'owner') return alert('Карточку сотрудника выгружает только владелец.');
  const user = getUser(userId);
  if (!user) return;
  const view = state.employeeCard?.userId === userId ? state.employeeCard : { mode: 'month', shift: 0 };
  const { start, end } = employeeCardRange(view.mode, view.shift);
  const s = employeeWorkStats(user, start, end);
  const esc = academyEsc;
  const num = (value, digits = 0) => Number(value || 0).toLocaleString('en-US', { maximumFractionDigits: digits });
  const period = `${fmtDate(start.toISOString())} — ${fmtDate(end.toISOString())}`;
  const table = (head, rows) => rows.length ? `<table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table>` : '<p class="muted">Нет данных за период.</p>';
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(user.name)} · ${esc(period)}</title>
  <style>body{font:12px/1.45 system-ui,-apple-system,sans-serif;color:#1f2a24;margin:24px}h1{font-size:20px;margin:0}h2{font-size:14px;margin:18px 0 6px}
  .muted{color:#6b7280}.tiles{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:12px 0}.tile{border:1px solid #d9e2dc;border-radius:8px;padding:8px}
  .tile b{display:block;font-size:16px}table{width:100%;border-collapse:collapse}th,td{border-top:1px solid #e5e7eb;padding:4px 6px;text-align:left;vertical-align:top}
  th{font-size:11px;color:#6b7280}td.r,th.r{text-align:right}@media print{body{margin:12mm}}</style></head><body>
  <h1>RolanPRO · ${esc(user.name)}</h1><div class="muted">${esc(T(user.role))} · ${esc(period)}</div>
  <div class="tiles">
    <div class="tile">Начислено<b>${fmtMoney(s.accrued)}</b><span class="muted">выплачено ${fmtMoney(s.paid)}</span></div>
    <div class="tile">Объектов<b>${num(s.installs)}</b><span class="muted">${s.workDays} раб. дн.</span></div>
    <div class="tile">Поклеено<b>${num(s.sqft)} sq ft</b></div>
    <div class="tile">Миль<b>${num(s.miles)}</b><span class="muted">в одну сторону</span></div>
    <div class="tile">Часов<b>${s.hours > 0 ? num(s.hours, 1) : '—'}</b></div>
  </div>
  ${s.topUp > 0 || s.bonus > 0 ? `<p>${s.topUp > 0 ? `Доплата до гарантированного минимума: <b>${fmtMoney(s.topUp)}</b>. ` : ''}${s.bonus > 0 ? `Бонус сверх сделки: <b>${fmtMoney(s.bonus)}</b>.` : ''}</p>` : ''}
  ${s.weeks.length > 1 ? `<h2>По неделям</h2>${table(['Неделя', 'Объектов', 'sq ft', 'Работы', 'Мили', 'Начислено', 'Выплачено'], s.weeks.map(w => [`${fmtDate(w.from.toISOString())} – ${fmtDate(w.to.toISOString())}`, w.objects, num(w.sqft), esc(w.works.join(', ')), num(w.miles), fmtMoney(w.accrued), fmtMoney(w.paid)]))}` : ''}
  <h2>Где работал</h2>${table(['Дата', 'Проект', 'Адрес', 'Работа', 'sq ft', 'Часы', 'Мили (в одну сторону)'], s.objects.map(item => [esc(item.days.length > 1 ? `${fmtDate(item.days[0])} – ${fmtDate(item.days[item.days.length - 1])}` : fmtDate(item.days[0])), `${esc(item.number || '')}<br><span class="muted">${esc(item.client)}</span>`, esc(item.address || '—'), esc(`${item.role}${Object.keys(item.films).length ? `: ${Object.keys(item.films).join(', ')}` : ''}`), item.sqft > 0 ? num(item.sqft) : '—', item.hours > 0 ? num(item.hours, 1) : '—', item.miles > 0 ? num(item.miles) : '—']))}
  <h2>Какая плёнка</h2>${table(['Плёнка', 'sq ft'], Object.entries(s.films).sort((a, b) => b[1] - a[1]).map(([label, area]) => [esc(label), num(area)]))}
  <h2>За что начислено</h2>${table(['Дата', 'Проект', 'Описание', 'Сумма', 'Статус'], s.breakdown.filter(b => !b.preliminary).map(b => [b.date ? fmtDate(b.date) : '—', esc(b.orderNumber || '—'), esc(b.label || ''), fmtMoney(b.amount), b.paid ? 'выплачено' : 'к выплате']))}
  <h2>Хронология выплат</h2>${table(['Дата выплаты', 'За период', 'Сумма'], s.payments.map(p => [fmtDate(p.paidAt), `${p.periodStart ? fmtDate(p.periodStart) : '—'} – ${p.periodEnd ? fmtDate(p.periodEnd) : '—'}`, fmtMoney(p.amount)]))}
  <p class="muted" style="margin-top:18px">Сформировано ${esc(fmtDate(new Date().toISOString()))} в CRM RolanPRO.</p>
  </body></html>`;
  rpOpenPrintableDocument(`${user.name} · ${period}`, html);
}
function historySetLaborHours(oid, userId, value) {
  const o = getOrder(oid);
  if (!historyCardEditable(o)) return;
  o.laborHours = o.laborHours || {};
  const hours = Math.max(0, Number(value) || 0);
  if (hours > 0) o.laborHours[userId] = hours; else delete o.laborHours[userId];
  save();
}

/**
 * Owner, 2026-12-17: «минимум — это не запрет, а маркер, насколько меньше продал менеджер».
 * The lines of a project priced under their service minimum, per unit: a window service by its
 * sq ft rate (before the complexity coefficient), a counted service by its unit price, a quick
 * row by its sum ÷ quantity. shortfall = (minimum − rate) × quantity.
 */
function projectBelowMinimumLines(o) {
  if (!o || typeof projectLines !== 'function') return [];
  const coefficient = Number(db.settings?.complexityCoefs?.[o.complexity || 'standard'] ?? 1) || 1;
  const out = [];
  for (const line of projectLines(o)) {
    if (line.excluded || !['windows', 'quantity', 'quick'].includes(line.kind)) continue;
    const range = projectServicePriceRange(serviceOffering(line.offeringId));
    if (!range || !(range.min > 0)) continue;
    const qty = Number(line.qty) || 0;
    if (!(qty > 0)) continue;
    const rate = line.kind === 'quick' ? (Number(line.price) || 0) / qty : projectLineUnitPrice(o, line);
    if (!(rate < range.min - 0.005)) continue;
    out.push({
      key: line.key,
      name: line.name,
      unit: line.kind === 'windows' ? 'sq ft' : (line.unitShort || 'ед.'),
      qty,
      rate: Math.round(rate * 100) / 100,
      min: range.min,
      shortfall: Math.round((range.min - rate) * qty * 100) / 100,
      // The money the project would have had at the minimum: a window line's price carries the
      // complexity coefficient (windowRetailPrice), so its gap does too.
      revenueGap: Math.round((range.min - rate) * qty * (line.kind === 'windows' ? coefficient : 1) * 100) / 100,
    });
  }
  return out;
}

/** Owner's report «Ниже минимума»: by manager, then the projects themselves. Owner only. */
function belowMinimumReportHtml(orders) {
  if (currentUser()?.role !== 'owner') return '';
  const byManager = new Map();
  const projects = [];
  for (const o of orders || []) {
    const lines = projectBelowMinimumLines(o);
    if (!lines.length) continue;
    const shortfall = Math.round(lines.reduce((sum, line) => sum + line.shortfall, 0) * 100) / 100;
    const key = o.managerId || '';
    const row = byManager.get(key) || { name: getUser(key)?.name || 'Без менеджера', projects: 0, shortfall: 0 };
    row.projects += 1;
    row.shortfall += shortfall;
    byManager.set(key, row);
    projects.push({ o, lines, shortfall });
  }
  const managers = [...byManager.values()].sort((a, b) => b.shortfall - a.shortfall);
  projects.sort((a, b) => String(b.o.createdAt || '').localeCompare(String(a.o.createdAt || '')));
  const body = !projects.length
    ? '<div class="text-sm text-gray-500">Все проекты проданы не ниже минимума услуг.</div>'
    : `<div class="overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-xs text-gray-500"><th class="text-left p-2">Менеджер</th><th class="text-left p-2">Проектов ниже минимума</th><th class="text-left p-2">Недобор до минимума</th></tr></thead>
        <tbody>${managers.map(m => `<tr class="border-t"><td class="p-2 font-medium">${academyEsc(m.name)}</td><td class="p-2">${m.projects}</td><td class="p-2 font-semibold text-red-700">${fmtMoney(Math.round(m.shortfall * 100) / 100)}</td></tr>`).join('')}</tbody>
      </table></div>
      <div class="mt-3 space-y-2">${projects.slice(0, 15).map(({ o, lines, shortfall }) => `
        <div class="border-t pt-2 text-sm"><button type="button" class="font-medium text-blue-700" onclick="openOrder('${o.id}')">${academyEsc(o.number || o.id)} · ${academyEsc(getClient(o.clientId)?.name || '')}</button>
          <span class="text-gray-500"> · ${academyEsc(getUser(o.managerId)?.name || 'без менеджера')} · недобор ${fmtMoney(shortfall)}</span>
          ${lines.map(line => `<div class="text-xs text-gray-600">${academyEsc(line.name)}: ${fmtMoney(line.rate)} вместо ${fmtMoney(line.min)} за ${academyEsc(line.unit)} × ${Math.round(line.qty * 100) / 100}</div>`).join('')}
        </div>`).join('')}</div>`;
  return `<div class="card mt-4" data-below-minimum-report>
    <h3 class="font-semibold mb-1 text-slate-800">Ниже минимума · по менеджерам</h3>
    <p class="text-xs text-gray-500 mb-3">Минимум услуги не запрещает продажу. Здесь видно, сколько менеджер недобрал до минимума: (минимум − цена) × количество.</p>
    ${body}
  </div>`;
}

/**
 * Owner, 2026-12-18: «если менеджер продает меньше ... я потом это должен увидеть в его статистике
 * в результативности. Сделал он там 40 проектов в месяц, из этих 40 проектов он продал меньше прайса
 * вот столько, то есть маржинальность. KPI будет привязываться именно к чистой прибыли, а не к валам.»
 * One manager's month: his projects, revenue, the project profit his pay is counted from
 * (orderGrossProfitForCommission), how many were sold under a service minimum, the shortfall and
 * what the profit and margin would have been at the minimum. A project falls in the month it was
 * paid, else the month it was created.
 */
function managerResultsMonthKey(o) {
  const at = new Date(o?.paidAt || o?.createdAt || '');
  if (Number.isNaN(at.getTime())) return '';
  return `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;
}
function managerResultsRows(orders, monthKey) {
  const rows = new Map();
  for (const o of orders || []) {
    if (managerResultsMonthKey(o) !== monthKey) continue;
    const revenue = Number(orderRevenue(o)) || 0;
    if (!(revenue > 0)) continue;
    const key = o.managerId || '';
    const row = rows.get(key) || { managerId: key, name: getUser(key)?.name || 'Без менеджера', projects: 0, revenue: 0, profit: 0, below: 0, shortfall: 0 };
    const lines = projectBelowMinimumLines(o);
    row.projects += 1;
    row.revenue += revenue;
    row.profit += Number(orderGrossProfitForCommission(o)) || 0;
    if (lines.length) {
      row.below += 1;
      row.shortfall += lines.reduce((sum, line) => sum + (Number(line.revenueGap ?? line.shortfall) || 0), 0);
    }
    rows.set(key, row);
  }
  const cents = value => Math.round(value * 100) / 100;
  const pct = (part, whole) => whole > 0 ? Math.round(part / whole * 1000) / 10 : 0;
  return [...rows.values()].map(row => ({
    ...row,
    revenue: cents(row.revenue),
    profit: cents(row.profit),
    shortfall: cents(row.shortfall),
    marginPct: pct(row.profit, row.revenue),
    profitAtMinimum: cents(row.profit + row.shortfall),
    marginPctAtMinimum: pct(row.profit + row.shortfall, row.revenue + row.shortfall),
  })).sort((a, b) => b.profit - a.profit);
}
function managerResultsShiftMonth(step) {
  const [year, month] = String(state.managerResultsMonth || managerResultsMonthKey({ createdAt: new Date().toISOString() })).split('-').map(Number);
  const at = new Date(year, month - 1 + step, 1);
  state.managerResultsMonth = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}`;
  render();
}
/** Owner's report «Результаты менеджеров»: profit, margin and sales under the minimum for a month. */
function managerResultsReportHtml(orders) {
  if (currentUser()?.role !== 'owner') return '';
  const monthKey = state.managerResultsMonth || managerResultsMonthKey({ createdAt: new Date().toISOString() });
  const [year, month] = monthKey.split('-').map(Number);
  const label = new Date(year, month - 1, 1).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
  const rows = managerResultsRows(orders, monthKey);
  const body = !rows.length
    ? '<div class="text-sm text-gray-500">В этом месяце нет проектов с ценой.</div>'
    : `<div class="overflow-x-auto"><table class="w-full text-sm">
        <thead><tr class="text-xs text-gray-500">
          <th class="text-left p-2">Менеджер</th><th class="text-left p-2">Проектов</th><th class="text-left p-2">Выручка</th>
          <th class="text-left p-2">Прибыль проектов</th><th class="text-left p-2">Маржа</th>
          <th class="text-left p-2">Ниже минимума</th><th class="text-left p-2">Недобор</th><th class="text-left p-2">Прибыль и маржа по минимуму</th>
        </tr></thead>
        <tbody>${rows.map(row => `<tr class="border-t" data-manager-results-row="${academyEsc(row.managerId)}">
          <td class="p-2 font-medium">${academyEsc(row.name)}</td>
          <td class="p-2">${row.projects}</td>
          <td class="p-2">${fmtMoney(row.revenue)}</td>
          <td class="p-2 font-semibold ${row.profit < 0 ? 'text-red-700' : 'text-slate-800'}">${fmtMoney(row.profit)}</td>
          <td class="p-2">${row.marginPct}%</td>
          <td class="p-2 ${row.below ? 'text-red-700 font-semibold' : 'text-gray-500'}">${row.below} из ${row.projects}</td>
          <td class="p-2 ${row.shortfall > 0 ? 'text-red-700 font-semibold' : 'text-gray-500'}">${fmtMoney(row.shortfall)}</td>
          <td class="p-2 text-gray-600">${fmtMoney(row.profitAtMinimum)} · ${row.marginPctAtMinimum}%</td>
        </tr>`).join('')}</tbody>
      </table></div>`;
  return `<div class="card mt-4" data-manager-results-report>
    <div class="flex items-center justify-between gap-2 mb-1">
      <h3 class="font-semibold text-slate-800">Результаты менеджеров · ${academyEsc(label)}</h3>
      <div class="flex gap-1">
        <button type="button" class="btn-ghost" onclick="managerResultsShiftMonth(-1)" aria-label="Прошлый месяц">‹</button>
        <button type="button" class="btn-ghost" onclick="managerResultsShiftMonth(1)" aria-label="Следующий месяц">›</button>
      </div>
    </div>
    <p class="text-xs text-gray-500 mb-3">KPI считается от прибыли проекта, а не от выручки: цена минус плёнка, монтажники, бензин, расходники, доп. услуги и расходы по проекту. «Ниже минимума» и «Недобор» показывают, сколько проектов продано дешевле минимума услуги и сколько денег проект недополучил (с коэффициентом сложности). Последняя колонка: прибыль и маржа, если бы всё продали по минимуму. Месяц проекта: месяц оплаты, а без оплаты месяц создания.</p>
    ${body}
  </div>`;
}

/**
 * Owner, 2026-12-17: projects already running come into the CRM with the deposit already in.
 * The manager marks «Аванс получен» and types the sum right in the card's row. It is a payment
 * like any other (orderPayments + markOrderDepositReceived), so «получено» and «долг» agree.
 * Not for a historical entry (its money is closed by the owner) or a closed project.
 */
function projectRunningDepositHtml(o, { canManage = false, money = false } = {}) {
  if (!o || !canManage || !money || o.depositReceived || o.quickEntry || o.quickEntryDraft) return '';
  // At «КП принято» the next-step card already asks for the deposit of the KP.
  if (CLOSED_PROJECT_STATUSES.includes(o.status) || o.status === 'proposal_accepted' || o.paymentTerms === 'after_completion') return '';
  const methods = typeof PAYMENT_METHODS !== 'undefined' ? PAYMENT_METHODS : [{ id: 'zelle', label: 'Zelle' }];
  return `<div class="project-feed-deposit" data-project-feed="deposit">
    <span class="project-feed-deposit-label">Аванс уже получен? Впишите сумму</span>
    <input id="running-deposit-${o.id}" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Сумма, $" aria-label="Сумма аванса">
    <select id="running-deposit-method-${o.id}" aria-label="Способ оплаты">${methods.map(m => `<option value="${m.id}">${academyEsc(m.label)}</option>`).join('')}</select>
    <button type="button" class="project-feed-btn" onclick="projectRecordRunningDeposit('${o.id}')">Аванс получен</button>
  </div>`;
}
function projectRecordRunningDeposit(oid) {
  const o = getOrder(oid);
  if (!o || o.depositReceived || o.quickEntry || o.quickEntryDraft || !orderUserCanSeeMoney(o, currentUser())) return false;
  if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return false;
  const typed = String(document.getElementById(`running-deposit-${oid}`)?.value ?? '').trim().replace(',', '.');
  const amount = Math.round((Number(typed) || 0) * 100) / 100;
  if (!(amount > 0)) { alert('Впишите сумму аванса.'); return false; }
  const method = document.getElementById(`running-deposit-method-${oid}`)?.value || 'zelle';
  addOrderPayment(oid, { amount, method, note: 'Аванс' });
  markOrderDepositReceived(o, amount);
  save();
  if (typeof syncServerDepositPaid === 'function') syncServerDepositPaid(o);
  if (typeof cloudStatus === 'function') cloudStatus(`Аванс ${fmtMoney(amount)} записан в оплаты проекта`, 'green');
  if (typeof preservePositionForNextRender === 'function') preservePositionForNextRender();
  render();
  return true;
}

/* ---------- Заказ недостающей плёнки к монтажу ----------
 * Owner, 2026-12-17: «той плёнки, которой нет, нужно заказать… уходит информация человеку, кто ответственный
 * за заказ… я поставлю Мишу за заказ плёнки… он будет присылать ссылку инвойса… как только он прикрепил
 * инвойс, мне, руководителю, будет приходить уведомление оплатить… если стоит дата монтажа, то к этой дате
 * должен быть таймер и задача». The CRM orders the film, the responsible person gets a task due before the
 * installation, attaches the supplier's invoice, and the owner is told to pay. The CRM never pays anything.
 */
function procurementResponsibleId() {
  const users = typeof activeUsers === 'function' ? activeUsers() : (db.users || []);
  const chosen = db.settings?.procurement?.responsibleUserId;
  if (chosen && users.some(u => u.id === chosen)) return chosen;
  // Default until the owner picks someone: Миша (the owner's words), otherwise nobody — the owner sees the request.
  const misha = users.find(u => ['manager', 'owner'].includes(u.role) && /(^|[\s(])(миша|михаил|misha|mikhail|michael)/i.test(String(u.name || '')));
  return misha?.id || null;
}
function setProcurementResponsible(userId) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.procurement = { ...(db.settings.procurement || {}), responsibleUserId: userId || null };
  save();
  render();
}
function procurementResponsibleControlHtml() {
  const me = currentUser();
  const current = procurementResponsibleId();
  const person = current ? getUser(current) : null;
  if (me?.role !== 'owner') return `<div class="text-sm text-gray-500" data-procurement-responsible>Заказ плёнки ведёт: <b>${academyEsc(person?.name || 'не назначен')}</b></div>`;
  const options = activeUsers(['owner', 'manager']).map(u => `<option value="${u.id}" ${u.id === current ? 'selected' : ''}>${academyEsc(u.name)}</option>`).join('');
  return `<label class="text-sm flex items-center gap-2 flex-wrap" data-procurement-responsible>Заказ плёнки ведёт
    <select style="width:auto" onchange="setProcurementResponsible(this.value)"><option value="">— не назначен —</option>${options}</select></label>${typeof materialReadinessSettingsHtml === 'function' ? materialReadinessSettingsHtml() : ''}`;
}
/** The first planned, not yet done installation of the project ('' when none is planned). */
function projectFirstInstallAt(o) {
  const rows = typeof installWindowRows === 'function' ? installWindowRows(o) : [];
  const times = rows.filter(row => row.planned && !row.done && row.plan?.installationAt).map(row => row.plan.installationAt)
    .filter(value => !Number.isNaN(Date.parse(value))).sort((a, b) => Date.parse(a) - Date.parse(b));
  return times[0] || '';
}
/** The film has to be in the shop the day before the installation, to be cut. */
function filmOrderNeededBy(installAt) {
  const time = Date.parse(installAt || '');
  if (Number.isNaN(time)) return '';
  const day = new Date(time);
  day.setDate(day.getDate() - 1);
  return localDateKey(day);
}
/** Whole days left until a date key (negative when it has passed). */
function filmOrderDaysLeft(dateKey) {
  if (!dateKey) return null;
  const [y, m, d] = String(dateKey).split('-').map(Number);
  if (!y || !m || !d) return null;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((new Date(y, m - 1, d).getTime() - today.getTime()) / 86400000);
}
/** A date key as a local day: new Date('2026-12-20') would be the evening before in Los Angeles. */
function filmOrderDateText(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return '—';
  return new Date(y, m - 1, d).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}
function filmOrderTimerText(dateKey) {
  const days = filmOrderDaysLeft(dateKey);
  if (days === null) return '';
  if (days < 0) return `срок прошёл ${Math.abs(days)} дн. назад`;
  if (days === 0) return 'нужно сегодня';
  return `осталось ${days} дн.`;
}
/** Film the project lacks on the shelf: catalog ids whose stock does not cover the cut plan. */
function projectShortFilmCatalogIds(o) {
  const usage = filmPlanUsageByCatalog(o, calcFilmPlan(o));
  return Object.entries(usage)
    .filter(([catalogId, material]) => catalogId !== '__no_catalog' && getCatalogItem(catalogId) && !filmPlanInventoryStatus(catalogId, material).enough)
    .map(([catalogId]) => catalogId);
}
/** A draft request for the film the project is short of (no save, no navigation). */
function projectShortFilmRequest(o, catalogId) {
  const catalog = getCatalogItem(catalogId);
  if (!o || !catalog) return null;
  const existing = activeProjectFilmPurchaseRequest(o.id, catalogId);
  if (existing) return existing;
  const usage = filmPlanUsageByCatalog(o, calcFilmPlan(o))[catalogId];
  const stock = usage ? filmPlanInventoryStatus(catalogId, usage) : null;
  const shortages = stock?.shortages || [];
  const metres = Math.max(0.5, Math.ceil(shortages.reduce((sum, row) => sum + row.shortage, 0) * 1.1 * 2) / 2);
  const now = new Date().toISOString();
  const request = {
    id: 'pr_' + uid(), number: purchaseRequestNumber(), kind: 'film', itemId: catalog.id,
    itemNameSnapshot: catalogLabel(catalog), qty: metres, unit: 'м', orderId: o.id,
    vendorId: catalog.vendorId || null, responsibleId: null, neededBy: null,
    note: `Не хватает на проект ${o.number || ''}: ${usage ? usage.consumedSqft.toFixed(1) : '?'} sq ft по раскрою.`,
    requirements: shortages.map(row => ({ widthMm: row.width, requiredM: row.need, availableM: row.available, shortageM: row.shortage })),
    status: 'draft', source: 'project_production_shortage', requestedBy: state.currentUserId || null, createdAt: now, updatedAt: now,
  };
  db.purchaseRequests = db.purchaseRequests || [];
  db.purchaseRequests.push(request);
  o.purchaseRequestIds = Array.from(new Set([...(o.purchaseRequestIds || []), request.id]));
  o.timeline = o.timeline || [];
  o.timeline.push({ at: now, key: 'purchase_requested', by: state.currentUserId, note: `Заявка на закупку ${request.number}: ${request.itemNameSnapshot}, ${metres} м` });
  return request;
}
function filmOrderTask(requestId) {
  return (db.tasks || []).find(t => t && t.purchaseRequestId === requestId) || null;
}
function filmOrderInstallText(installAt) {
  const time = Date.parse(installAt || '');
  return Number.isNaN(time) ? '' : new Date(time).toLocaleDateString('ru-RU', { weekday: 'short', day: 'numeric', month: 'short' });
}
/**
 * Brings the project's film orders in line with its installation date: missing film gets a request
 * (createMissing), every open film request gets the procurement person, a «нужно к» date the day before
 * the installation, and one task with that deadline. Returns true when something changed (the caller saves).
 */
function projectFilmOrderSync(o, { createMissing = false } = {}) {
  if (!o) return false;
  let changed = false;
  if (createMissing) {
    projectShortFilmCatalogIds(o).forEach(catalogId => {
      if (!activeProjectFilmPurchaseRequest(o.id, catalogId) && projectShortFilmRequest(o, catalogId)) changed = true;
    });
  }
  // A cancelled request (by hand, by archiving the project, or a draft the project no longer needs)
  // must not leave its «order film» task open and overdue.
  (db.purchaseRequests || []).forEach(p => {
    if (p && p.kind === 'film' && p.orderId === o.id && p.status === 'cancelled' && filmOrderCloseTask(p, 'purchase_cancelled')) changed = true;
  });
  const installAt = projectFirstInstallAt(o);
  const neededBy = filmOrderNeededBy(installAt);
  const responsible = procurementResponsibleId();
  const now = new Date().toISOString();
  const open = (db.purchaseRequests || []).filter(p => p && p.kind === 'film' && p.orderId === o.id && !['received', 'cancelled'].includes(p.status));
  db.tasks = db.tasks || [];
  open.forEach(p => {
    if (!p.responsibleId && responsible) { p.responsibleId = responsible; p.updatedAt = now; changed = true; }
    // A date someone typed by hand stays; the date the CRM set follows the installation.
    if (neededBy && (!p.neededBy || p.neededByAuto) && p.neededBy !== neededBy) { p.neededBy = neededBy; p.neededByAuto = true; p.updatedAt = now; changed = true; }
    if (installAt && p.installAt !== installAt) { p.installAt = installAt; changed = true; }
    if (!p.responsibleId) return;
    const dueAt = p.neededBy ? `${p.neededBy}T09:00:00` : null;
    const when = filmOrderInstallText(installAt);
    const notes = `Заявка ${p.number}: проверьте у поставщика наличие и срок доставки, затем заполните заявку — поставщик, метры, сумма, когда привезут. Владелец ответит «Купить» или «Нет».${when ? ` Монтаж ${when}.` : ''}`;
    const task = filmOrderTask(p.id);
    if (!task) {
      db.tasks.push({
        id: 't_' + uid(),
        title: `Заказать плёнку: ${p.itemNameSnapshot || 'плёнка'} · ${p.qty} ${p.unit || 'м'} — ${o.number || 'проект'}`,
        dueAt, teamIds: [p.responsibleId], responsibleId: p.responsibleId, clientId: o.clientId || null, notes,
        status: 'open', createdAt: now, createdBy: state.currentUserId || null, doneAt: null,
        source: 'film_order', purchaseRequestId: p.id, orderId: o.id,
      });
      if (p.responsibleId !== state.currentUserId) {
        db.notifications.push({ id: uid(), userId: p.responsibleId, kind: 'film_order', orderId: o.id,
          title: `Заказать плёнку для ${o.number || 'проекта'}`,
          body: `${p.itemNameSnapshot || 'Плёнка'} · ${p.qty} ${p.unit || 'м'}${p.neededBy ? ` · нужно к ${filmOrderDateText(p.neededBy)}` : ''}. Проверьте наличие и срок у поставщика и заполните заявку ${p.number}.`,
          link: `#/order/${o.id}`, readAt: null, createdAt: now });
      }
      changed = true;
    } else if (task.status === 'done' && task.closedReason === 'purchase_cancelled') {
      // The request came back (a restored project): its task opens again.
      task.status = 'open'; task.doneAt = null; delete task.closedReason;
      if (dueAt) task.dueAt = dueAt;
      task.notes = notes; changed = true;
    } else if (task.status !== 'done' && dueAt && task.dueAt !== dueAt) {
      task.dueAt = dueAt; task.notes = notes; changed = true;
    }
  });
  return changed;
}
/**
 * Owner, 2026-12-18 (call): «Миша отвечает за поставку, а деньги только через тебя». The procurement person
 * checks the supplier's stock and delivery date and fills the request (supplier from the base, model, metres,
 * amount, when it arrives); the owner answers «Купить» or «Нет». Statuses where that request can be filled or changed.
 */
function filmOrderCanAttachInvoice(p) {
  return p && ['draft', 'requested', 'approved', 'invoice_received', 'owner_decision'].includes(p.status)
    && !(p.status === 'approved' && p.decision?.choice === 'buy');
}
function purchaseUserCanWork(p, user = currentUser()) {
  return !!(user && p && (['owner', 'manager'].includes(user.role) || p.responsibleId === user.id));
}
function filmOrderOfferButtonLabel(p) {
  return p?.offer ? 'Изменить заявку' : 'Заполнить заявку';
}
function filmOrderVendorName(id) {
  const vendor = id ? (db.vendors || []).find(v => v.id === id) : null;
  return vendor?.name || '';
}
function openPurchaseInvoiceModal(id) {
  const p = (db.purchaseRequests || []).find(x => x.id === id);
  if (!p || !purchaseUserCanWork(p) || !filmOrderCanAttachInvoice(p)) return;
  const o = p.orderId ? getOrder(p.orderId) : null;
  const inv = p.invoice || {};
  const offer = p.offer || {};
  const vendorId = offer.vendorId || p.vendorId || '';
  const vendors = (db.vendors || []).filter(v => v.active !== false || v.id === vendorId);
  const declined = p.decision?.choice === 'no' ? `<div class="text-sm p-2 rounded bg-amber-50 text-amber-800 mb-3">Владелец ответил «Нет»${p.decision.reason ? `: ${academyEsc(p.decision.reason)}` : ''}. Можно предложить другого поставщика или срок.</div>` : '';
  state.modal = `<div class="modal-backdrop" onclick="if(event.target===this)closeModal()"><div class="modal-content workspace-modal p-6" style="max-width:36rem">
    <h3 class="font-semibold text-lg">Заявка на плёнку · ${academyEsc(p.number)}</h3>
    <p class="text-sm text-gray-500 mb-3">${academyEsc(p.itemNameSnapshot || 'Материал')}${o ? ` · ${academyEsc(warehouseOrderLabel(o))}` : ''}${p.neededBy ? ` · нужно к ${filmOrderDateText(p.neededBy)}` : ''}</p>
    ${declined}
    <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
      <div class="md:col-span-2"><label>Поставщик</label><select id="pi-vendor"><option value="">Выберите из базы поставщиков</option>${vendors.map(v => `<option value="${v.id}" ${v.id === vendorId ? 'selected' : ''}>${academyEsc(v.name)}</option>`).join('')}</select></div>
      <div><label>Метров</label><input id="pi-qty" type="number" min="0.5" step="0.5" value="${Number(offer.qty || p.qty) || ''}"></div>
      <div><label>Сумма, $</label><input id="pi-amount" type="number" min="0" step="0.01" value="${Number(offer.amount || inv.amount) || ''}"></div>
      <div class="md:col-span-2"><label>Когда привезут</label><input id="pi-eta" type="date" value="${academyEsc(offer.eta || '')}"></div>
      <div class="md:col-span-2"><label>Ссылка на счёт (если уже есть)</label><input id="pi-url" type="url" placeholder="https://…" value="${academyEsc(inv.url && !inv.fileKey ? inv.url : '')}"></div>
      <div class="md:col-span-2"><label>Или файл счёта (PDF или фото)</label><input id="pi-file" type="file" accept="application/pdf,image/*"></div>
      ${inv.fileName ? `<div class="md:col-span-2 text-xs text-gray-500">Сейчас приложен: ${academyEsc(inv.fileName)}</div>` : ''}
      <div class="md:col-span-2"><label>Комментарий</label><input id="pi-note" placeholder="Наличие, условия доставки…" value="${academyEsc(offer.note || inv.note || '')}"></div>
    </div>
    <p class="text-xs text-gray-500 mt-3">Заявка уходит владельцу с кнопками «Купить» и «Нет». CRM сама ничего не оплачивает.</p>
    <div class="flex justify-end gap-2 mt-4"><button class="btn-ghost" onclick="closeModal()">Отмена</button><button class="btn-primary" id="pi-save" onclick="savePurchaseInvoice('${p.id}')">Отправить владельцу</button></div>
  </div></div>`;
  render();
}
async function savePurchaseInvoice(id) {
  const p = (db.purchaseRequests || []).find(x => x.id === id);
  if (!p || !purchaseUserCanWork(p) || !filmOrderCanAttachInvoice(p)) return;
  const vendorId = String(document.getElementById('pi-vendor')?.value || '');
  const qty = Math.round((Number(document.getElementById('pi-qty')?.value) || 0) * 100) / 100;
  const amount = Math.round((Number(document.getElementById('pi-amount')?.value) || 0) * 100) / 100;
  const eta = String(document.getElementById('pi-eta')?.value || '').trim();
  const link = String(document.getElementById('pi-url')?.value || '').trim();
  const file = document.getElementById('pi-file')?.files?.[0] || null;
  const note = String(document.getElementById('pi-note')?.value || '').trim();
  if (!vendorId || !(db.vendors || []).some(v => v.id === vendorId)) return alert('Выберите поставщика из базы. Новый добавляется в Склад → Поставщики.');
  if (!(qty > 0)) return alert('Впишите, сколько метров заказать.');
  if (!(amount > 0)) return alert('Впишите сумму.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eta)) return alert('Укажите, когда поставщик привезёт плёнку.');
  if (link && !/^https?:\/\//i.test(link)) return alert('Ссылка должна начинаться с https://');
  const button = document.getElementById('pi-save');
  if (button) button.disabled = true;
  let uploaded = null;
  if (file) {
    try {
      crmUploadStatus(`Загружаю ${file.name}…`);
      uploaded = await crmUploadMedia(file, 'purchase-invoices');
    } catch (e) {
      crmUploadStatus(null);
      if (button) button.disabled = false;
      return alert('Не удалось загрузить счёт: ' + e.message);
    }
    crmUploadStatus(null);
  }
  const now = new Date().toISOString();
  if (uploaded || link) {
    p.invoice = {
      url: uploaded ? uploaded.url : link,
      fileKey: uploaded ? uploaded.key : '',
      fileName: uploaded ? file.name : '',
      amount, note, attachedAt: now, attachedBy: state.currentUserId || null,
    };
  }
  const resend = p.status === 'owner_decision';
  p.vendorId = vendorId;
  p.qty = qty;
  p.offer = { vendorId, qty, amount, eta, note, at: now, by: state.currentUserId || null };
  p.decision = null;
  p.status = 'owner_decision';
  p.decisionAskedAt = now;
  p.updatedAt = now;
  const o = p.orderId ? getOrder(p.orderId) : null;
  const vendorName = filmOrderVendorName(vendorId);
  const line = `${p.itemNameSnapshot || 'Плёнка'} · ${qty} ${p.unit || 'м'} · ${fmtMoney(amount)} · ${vendorName} · привезут ${filmOrderDateText(eta)}`;
  if (o) {
    o.timeline = o.timeline || [];
    o.timeline.push({ at: now, key: 'purchase_offer', by: state.currentUserId, note: `Заявка ${p.number} отправлена владельцу: ${line}` });
  }
  const task = filmOrderTask(p.id);
  if (task && task.status !== 'done') task.notes = `${String(task.notes || '').replace(/ Заявка отправлена владельцу[^.]*\./g, '')} Заявка отправлена владельцу ${fmtDate(now)} — ждёт «Купить» или «Нет».`.trim();
  activeUsers(['owner']).forEach(owner => {
    if (owner.id === state.currentUserId) return;
    db.notifications.push({ id: uid(), userId: owner.id, kind: 'purchase_decision', orderId: p.orderId || null, purchaseRequestId: p.id,
      title: `${resend ? 'Заявка изменена' : 'Купить плёнку?'} ${p.number}`,
      body: `${line}${o ? ` · ${warehouseOrderLabel(o)}` : ''}. Ответьте «Купить» или «Нет».`,
      link: o ? `#/order/${o.id}` : null, readAt: null, createdAt: now });
  });
  save();
  closeModal();
  render();
}
/** The owner marks the invoice paid (the payment itself happens outside the CRM). */
function markPurchaseInvoicePaid(id) {
  if (currentUser()?.role !== 'owner') return;
  const p = (db.purchaseRequests || []).find(x => x.id === id);
  if (!p || !filmOrderAwaitsPayment(p)) return;
  if (!confirm(`Отметить, что ${p.number} оплачен? CRM сама ничего не оплачивает — только записывает отметку.`)) return;
  const now = new Date().toISOString();
  p.status = 'paid';
  p.paidAt = now;
  p.paidBy = state.currentUserId || null;
  p.updatedAt = now;
  const o = p.orderId ? getOrder(p.orderId) : null;
  if (o) {
    o.timeline = o.timeline || [];
    o.timeline.push({ at: now, key: 'purchase_paid', by: state.currentUserId, note: `Счёт по ${p.number} оплачен` });
  }
  if (p.responsibleId && p.responsibleId !== state.currentUserId) {
    db.notifications.push({ id: uid(), userId: p.responsibleId, kind: 'purchase_paid', orderId: p.orderId || null, purchaseRequestId: p.id,
      title: `Оплачено: ${p.number}`,
      body: `${p.itemNameSnapshot || 'Материал'} · ${p.qty} ${p.unit || ''}. Подтвердите заказ у поставщика и отметьте «Заказано».`,
      link: o ? `#/order/${o.id}` : null, readAt: null, createdAt: now });
  }
  save();
  render();
}
/** «Заказано» / «Получено» close the responsible person's task; a cancelled request closes it too. */
function filmOrderCloseTask(p, reason = '') {
  const task = p ? filmOrderTask(p.id) : null;
  if (!task || task.status === 'done') return false;
  task.status = 'done';
  task.doneAt = new Date().toISOString();
  if (reason) task.closedReason = reason;
  return true;
}
function filmOrderInvoiceLinkHtml(p) {
  if (!p?.invoice?.url) return '';
  const url = String(p.invoice.url);
  if (!/^(https?:\/\/|\/api\/v1\/files\/view\?)/i.test(url)) return '';
  return `<a class="link text-xs" href="${academyEsc(url)}" target="_blank" rel="noopener">🧾 Счёт${p.invoice.fileName ? `: ${academyEsc(p.invoice.fileName)}` : ''}</a>`;
}
/** Deadline line under a purchase request: «нужно к 11 янв · осталось 5 дн.». */
function filmOrderDeadlineHtml(p) {
  if (!p?.neededBy || ['received', 'cancelled'].includes(p.status)) return '';
  const days = filmOrderDaysLeft(p.neededBy);
  const tone = days !== null && days < 0 ? 'text-red-600 font-semibold' : days !== null && days <= 3 ? 'text-amber-700 font-semibold' : 'text-gray-500';
  return `<div class="text-xs ${tone}" data-film-order-deadline>⏱ нужно к ${filmOrderDateText(p.neededBy)} · ${filmOrderTimerText(p.neededBy)}${p.installAt ? ` · монтаж ${filmOrderInstallText(p.installAt)}` : ''}</div>`;
}
/** The film order line on the responsible person's task: timer, status, invoice. */
function filmOrderTaskHtml(t) {
  const p = (db.purchaseRequests || []).find(x => x.id === t?.purchaseRequestId);
  if (!p) return '';
  const st = PURCHASE_STATUS[p.status] || PURCHASE_STATUS.requested;
  const action = filmOrderCanAttachInvoice(p) && purchaseUserCanWork(p)
    ? `<button class="btn-primary text-xs" onclick="openPurchaseInvoiceModal('${p.id}')">${filmOrderOfferButtonLabel(p)}</button>` : '';
  return `<div class="mt-2 flex flex-wrap items-center gap-2" data-film-order-task><span class="tag ${st[1]}">${st[0]}</span>${filmOrderDeadlineHtml(p)}${filmOrderEtaHtml(p)}${filmOrderInvoiceLinkHtml(p)}${action}</div>`;
}
/** The procurement person who is a manager sees the requests on him, beside the film in stock. */
function renderManagerFilmOrders() {
  const me = currentUser();
  if (!me) return '';
  const rows = (db.purchaseRequests || []).filter(p => p && p.responsibleId === me.id && !['received', 'cancelled'].includes(p.status))
    .sort((a, b) => String(a.neededBy || '9999').localeCompare(String(b.neededBy || '9999')));
  if (!rows.length && procurementResponsibleId() !== me.id) return '';
  return `<div class="card mb-4" data-manager-film-orders><h2 class="font-semibold text-lg">🧾 Мои заказы плёнки</h2>
    <p class="text-sm text-gray-500 mb-3">Проверьте наличие и срок у поставщика и заполните заявку — владелец ответит «Купить» или «Нет».</p>
    ${rows.length ? renderPurchaseTable(rows) : '<div class="text-sm text-gray-500">Сейчас заказывать нечего.</div>'}</div>`;
}

/* ---------- Решение владельца, срок доставки, «Заказы в производстве» ----------
 * Owner, 2026-12-18 (call): the owner gets the request with the model, metres, amount and delivery date and
 * answers «Купить» or «Нет»; no automatic charge — payment only after «Купить», and the CRM only records it.
 * The delivery date plus a day is the earliest installation date. The procurement person marks the film's
 * arrival and the installer sees the material is in. Projects waiting on film are their own category.
 */
/** After «Купить» (or an old invoice) the owner pays outside the CRM and marks it here. */
function filmOrderAwaitsPayment(p) {
  return !!p && (p.status === 'invoice_received' || (p.status === 'approved' && p.decision?.choice === 'buy'));
}
function decidePurchase(id, choice) {
  if (currentUser()?.role !== 'owner' || !['buy', 'no'].includes(choice)) return;
  const p = (db.purchaseRequests || []).find(x => x.id === id);
  if (!p || p.status !== 'owner_decision') return;
  let reason = '';
  if (choice === 'no') {
    const typed = prompt(`Не покупать ${p.number}? Можно написать почему — Миша увидит.`, '');
    if (typed === null) return;
    reason = String(typed).trim().slice(0, 300);
  }
  const now = new Date().toISOString();
  p.decision = { choice, at: now, by: state.currentUserId || null, ...(reason ? { reason } : {}) };
  p.status = choice === 'buy' ? 'approved' : 'draft';
  p.updatedAt = now;
  const o = p.orderId ? getOrder(p.orderId) : null;
  if (o) {
    o.timeline = o.timeline || [];
    o.timeline.push({ at: now, key: choice === 'buy' ? 'purchase_buy' : 'purchase_declined', by: state.currentUserId,
      note: choice === 'buy' ? `${p.number}: владелец решил купить` : `${p.number}: владелец ответил «Нет»${reason ? ` — ${reason}` : ''}` });
  }
  const task = filmOrderTask(p.id);
  if (task && task.status !== 'done') {
    task.notes = `${String(task.notes || '').replace(/ Заявка отправлена владельцу[^.]*\./g, '')} ${choice === 'buy' ? 'Владелец: купить — после оплаты закажите и отметьте «Заказано».' : `Владелец ответил «Нет»${reason ? `: ${reason}` : ''} — можно предложить другого поставщика или срок.`}`.trim();
  }
  if (p.responsibleId && p.responsibleId !== state.currentUserId) {
    db.notifications.push({ id: uid(), userId: p.responsibleId, kind: 'purchase_decided', orderId: p.orderId || null, purchaseRequestId: p.id,
      title: choice === 'buy' ? `Владелец: купить ${p.number}` : `Владелец ответил «Нет»: ${p.number}`,
      body: choice === 'buy'
        ? `${p.itemNameSnapshot || 'Плёнка'} · ${p.qty} ${p.unit || 'м'}. Владелец оплатит и отметит «Оплачено» — тогда закажите у поставщика.`
        : `${p.itemNameSnapshot || 'Плёнка'} · ${p.qty} ${p.unit || 'м'}.${reason ? ` ${reason}.` : ''} Можно предложить другого поставщика или срок.`,
      link: o ? `#/order/${o.id}` : null, readAt: null, createdAt: now });
  }
  save();
  render();
}
/** The supplier's new delivery date, once the film is paid or ordered. */
function filmOrderSetEta(id) {
  const p = (db.purchaseRequests || []).find(x => x.id === id);
  if (!p || !purchaseUserCanWork(p) || !['approved', 'paid', 'ordered'].includes(p.status) || !p.offer) return;
  const typed = prompt('Когда привезут плёнку? Дата в виде 2026-12-24', p.offer.eta || '');
  if (typed === null) return;
  const eta = String(typed).trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eta) || Number.isNaN(Date.parse(eta))) return alert('Дата в виде 2026-12-24.');
  p.offer = { ...p.offer, eta, etaChangedAt: new Date().toISOString(), etaChangedBy: state.currentUserId || null };
  p.updatedAt = p.offer.etaChangedAt;
  const o = p.orderId ? getOrder(p.orderId) : null;
  if (o) {
    o.timeline = o.timeline || [];
    o.timeline.push({ at: p.updatedAt, key: 'purchase_eta', by: state.currentUserId, note: `${p.number}: привезут ${filmOrderDateText(eta)}` });
  }
  save();
  render();
}
function filmOrderNextDayKey(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  if (!y || !m || !d) return '';
  return localDateKey(new Date(y, m - 1, d + 1));
}
/** Open film requests of a project that the owner has not turned down. */
function projectOpenFilmRequests(o) {
  if (!o) return [];
  return (db.purchaseRequests || []).filter(p => p && p.kind === 'film' && p.orderId === o.id && !['received', 'cancelled'].includes(p.status));
}
/** The earliest installation day: the latest delivery date of the film still on its way, plus one day. */
function filmOrderEarliestInstallKey(o) {
  const etas = projectOpenFilmRequests(o).filter(p => p.offer?.eta && p.decision?.choice !== 'no').map(p => p.offer.eta).sort();
  return etas.length ? filmOrderNextDayKey(etas[etas.length - 1]) : '';
}
/** true when the installation may be saved; an earlier date than the film allows asks first. */
function filmOrderInstallTooEarlyOk(o, installationAt) {
  const earliest = filmOrderEarliestInstallKey(o);
  const time = Date.parse(installationAt || '');
  if (!earliest || Number.isNaN(time) || localDateKey(new Date(time)) >= earliest) return true;
  return confirm(`Плёнку для этого проекта привезут только к ${filmOrderDateText(earliestMinusDay(earliest))}. Монтаж — не раньше ${filmOrderDateText(earliest)}. Всё равно сохранить эту дату?`);
}
function earliestMinusDay(dateKey) {
  const [y, m, d] = String(dateKey || '').split('-').map(Number);
  return y ? localDateKey(new Date(y, m - 1, d - 1)) : '';
}
function filmOrderEtaHtml(p) {
  if (!p?.offer?.eta || ['received', 'cancelled'].includes(p.status)) return '';
  return `<div class="text-xs text-gray-600" data-film-order-eta>🚚 привезут ${filmOrderDateText(p.offer.eta)} · монтаж не раньше ${filmOrderDateText(filmOrderNextDayKey(p.offer.eta))}</div>`;
}
/** «Купить» / «Нет» for the owner, with what he is deciding on. */
function filmOrderDecisionHtml(p) {
  if (!p || p.status !== 'owner_decision' || !p.offer) return '';
  const vendor = filmOrderVendorName(p.offer.vendorId || p.vendorId);
  const facts = `${academyEsc(p.itemNameSnapshot || 'Плёнка')} · ${Number(p.offer.qty || p.qty)} ${academyEsc(p.unit || 'м')} · <b>${fmtMoney(Number(p.offer.amount) || 0)}</b>${vendor ? ` · ${academyEsc(vendor)}` : ''} · привезут ${filmOrderDateText(p.offer.eta)}`;
  const buttons = currentUser()?.role === 'owner'
    ? `<button class="btn-primary text-xs" onclick="decidePurchase('${p.id}','buy')">Купить</button><button class="btn-ghost text-xs" onclick="decidePurchase('${p.id}','no')">Нет</button>`
    : '<span class="text-xs text-gray-500">Ждёт решения владельца</span>';
  return `<div class="mt-1 flex flex-wrap items-center gap-2" data-film-order-decision><span class="text-xs">${facts}</span>${buttons}</div>`;
}
/** The film orders of the project, in its card: what is ordered, where it stands, the owner's buttons. */
function projectFilmOrdersFeedHtml(o, { money = false } = {}) {
  const rows = projectOpenFilmRequests(o);
  if (!rows.length) return '';
  const me = currentUser();
  const earliest = filmOrderEarliestInstallKey(o);
  const items = rows.map(p => {
    const st = (typeof PURCHASE_STATUS !== 'undefined' && PURCHASE_STATUS[p.status]) || ['', ''];
    const decision = money || me?.role === 'owner' ? filmOrderDecisionHtml(p) : '';
    const fill = filmOrderCanAttachInvoice(p) && p.status !== 'owner_decision' && purchaseUserCanWork(p)
      ? `<button class="btn-ghost text-xs" onclick="openPurchaseInvoiceModal('${p.id}')">${filmOrderOfferButtonLabel(p)}</button>` : '';
    const declined = p.decision?.choice === 'no' && p.status === 'draft' ? `<div class="text-xs text-amber-700">Владелец ответил «Нет»${p.decision.reason ? `: ${academyEsc(p.decision.reason)}` : ''}</div>` : '';
    return `<div class="project-feed-row" data-film-order-row="${p.id}"><div class="min-w-0">
      <div><b>${academyEsc(p.itemNameSnapshot || 'Плёнка')}</b> · ${p.qty} ${academyEsc(p.unit || 'м')} <span class="tag ${st[1]}">${academyEsc(st[0])}</span></div>
      ${filmOrderEtaHtml(p)}${filmOrderDeadlineHtml(p)}${declined}${decision}${fill ? `<div class="mt-1">${fill}</div>` : ''}
    </div></div>`;
  }).join('');
  return `<div class="project-feed-services" data-project-feed="film-orders"><div class="project-feed-head"><h3>Плёнка под заказ</h3>${earliest ? `<span class="text-xs text-gray-600">монтаж не раньше ${filmOrderDateText(earliest)}</span>` : ''}</div>${items}</div>`;
}
/** For the installer's job card: is the film in (no money). */
function projectFilmMaterialBadgeHtml(o) {
  const all = (db.purchaseRequests || []).filter(p => p && p.kind === 'film' && p.orderId === o?.id && p.status !== 'cancelled');
  if (!all.length) return '';
  const open = all.filter(p => p.status !== 'received');
  if (!open.length) return '<div class="mt-2 text-sm p-2 rounded bg-emerald-50 text-emerald-800" data-film-material="in">🎞 Плёнка пришла — на складе</div>';
  const etas = open.map(p => p.offer?.eta).filter(Boolean).sort();
  const onTheWay = open.every(p => ['paid', 'ordered'].includes(p.status)) && etas.length;
  return `<div class="mt-2 text-sm p-2 rounded bg-amber-50 text-amber-800" data-film-material="waiting">${onTheWay ? `🚚 Плёнка в пути — привезут ${filmOrderDateText(etas[etas.length - 1])}` : '⏳ Плёнку ещё заказывают'}</div>`;
}
/** «Заказы в производстве»: projects whose film is being ordered or is on its way. */
function projectWaitingOnFilm(o) {
  const closed = typeof CLOSED_PROJECT_STATUSES !== 'undefined' ? CLOSED_PROJECT_STATUSES : ['completed', 'cancelled'];
  return !!o && !closed.includes(o.status) && projectOpenFilmRequests(o).length > 0;
}

// ---------- PERIOD EARNINGS: company and each employee ----------
// Owner, 2026-12-20: «Раздел зарплаты нет и в аналитики нет … месяц год день … понимаешь?» and earlier
// «Я должен увидеть статистику в разрезе недели сколько компания заработала и сотрудники».
// One period — day, week, month or year, moved by ◀ ▶ — and what the company and each employee earned in it.
function earningsPeriodRange(mode = 'week', shift = 0, today = new Date()) {
  if (mode === 'day') {
    const start = new Date(today); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() + (Number(shift) || 0));
    const end = new Date(start); end.setHours(23, 59, 59, 999);
    return { start, end };
  }
  return employeeCardRange(['week', 'month', 'year'].includes(mode) ? mode : 'week', Number(shift) || 0, today);
}
/** The day a project's work counts as done: installed, act signed, or paid — the first real date. */
function earningsOrderDoneAt(o) {
  return [o?.installationDoneAt, o?.actSignedAt, o?.paidAt].find(value => value && !Number.isNaN(new Date(value).getTime())) || '';
}
function companyPeriodEarnings(start, end, { orders = db.orders || [], users = db.users || [], rows = null, onlyUserId = null } = {}) {
  const inRange = value => {
    if (!value) return false;
    const date = typeof financeDate === 'function' ? financeDate(value) : new Date(value);
    return !Number.isNaN(date.getTime()) && date >= start && date <= end;
  };
  const done = (typeof financialOrders === 'function' ? financialOrders(orders) : orders)
    .filter(o => o && !['cancelled', 'lost'].includes(o.status) && inRange(earningsOrderDoneAt(o)));
  const money = rows || (typeof financeAllRows === 'function' ? financeAllRows() : []);
  const sum = (list, pick) => Number(list.reduce((total, item) => total + (Number(pick(item)) || 0), 0).toFixed(2));
  const people = users
    .filter(u => u && u.role !== 'owner' && u.active !== false && u.payConfig && (!onlyUserId || u.id === onlyUserId))
    .map(u => {
      const calc = calcUserPayoutForPeriod(u.id, start, end);
      const earned = Math.max(0, Number(calc.total) || 0);
      const paid = Math.max(0, typeof payrollPaidForPeriod === 'function' ? Number(payrollPaidForPeriod(u.id, start, end)) || 0 : 0);
      const jobs = new Set((calc.breakdown || []).filter(item => item.orderId && Number(item.amount) > 0).map(item => item.orderId)).size;
      return { user: u, earned: Number(earned.toFixed(2)), paid: Number(paid.toFixed(2)), left: Number(Math.max(0, earned - paid).toFixed(2)), jobs };
    })
    .filter(p => p.earned > 0 || p.paid > 0)
    .sort((a, b) => b.earned - a.earned);
  return {
    projects: done.length,
    revenue: sum(done, orderRevenue),
    profit: sum(done, orderMargin),
    collected: sum(money.filter(row => row.type === 'income' && inRange(row.date)), row => row.amount),
    spent: sum(money.filter(row => row.type === 'expense' && inRange(row.date)), row => row.amount),
    payroll: sum(people, p => p.earned),
    payrollPaid: sum(people, p => p.paid),
    people,
  };
}
function earningsPeriodControls(mode, shift, start, end, setter) {
  const label = mode === 'day' ? fmtDate(start.toISOString())
    : mode === 'year' ? String(start.getFullYear())
    : mode === 'month' ? start.toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
    : `${fmtDate(start.toISOString())} — ${fmtDate(end.toISOString())}`;
  return `<div class="flex items-center gap-2 flex-wrap" data-earnings-period>
    <button type="button" class="btn-ghost text-sm" title="Предыдущий период" aria-label="Предыдущий период" onclick="${setter}(null,-1)">◀</button>
    <select class="w-auto" onchange="${setter}(this.value,0)">${[['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год']].map(([value, text]) => `<option value="${value}" ${mode === value ? 'selected' : ''}>${text}</option>`).join('')}</select>
    <button type="button" class="btn-ghost text-sm" title="Следующий период" aria-label="Следующий период" onclick="${setter}(null,1)">▶</button>
    <span class="text-sm text-gray-600">${academyEsc(label)}</span>
    ${shift ? `<button type="button" class="btn-ghost text-xs" onclick="${setter}(null,null)">↺ к текущему</button>` : ''}
  </div>`;
}
/** mode: a new mode (resets the shift); step: ◀ -1 / ▶ +1, null = back to the current period. */
function reportsSetEarningsPeriod(mode, step) {
  if (mode) { state.reportsPeriod = mode; state.reportsShift = 0; }
  else if (step === null) state.reportsShift = 0;
  else state.reportsShift = (Number(state.reportsShift) || 0) + step;
  render();
}
function earningsPeriodHtml(start, end, { showCompany = true, onlyUserId = null } = {}) {
  const s = companyPeriodEarnings(start, end, { onlyUserId });
  const owner = currentUser()?.role === 'owner';
  const kpi = (label, value, color, note = '') => `<div class="card"><div class="text-sm text-gray-500">${label}</div><div class="kpi-value ${color}">${fmtMoney(value)}</div>${note ? `<div class="text-xs text-gray-500 mt-1">${note}</div>` : ''}</div>`;
  const company = showCompany ? `<div class="grid grid-cols-2 md:grid-cols-5 gap-3 mb-3" data-company-earnings>
      ${kpi('Выручка выполненных', s.revenue, 'text-slate-800', `${s.projects} объектов`)}
      ${kpi('Заработала компания', s.profit, s.profit >= 0 ? 'text-emerald-700' : 'text-red-600', 'прибыль с объектов')}
      ${kpi('Пришло денег', s.collected, 'text-emerald-700')}
      ${kpi('Ушло денег', s.spent, 'text-red-600')}
      ${kpi('Заработали сотрудники', s.payroll, 'text-blue-700', `выплачено ${fmtMoney(s.payrollPaid)}`)}
    </div>
    <p class="text-xs text-gray-500 mb-3">Прибыль с объектов — выручка выполненных объектов минус плёнка, монтажники, менеджер и прямые расходы проекта. Аренда офиса и другие общие расходы в ней не вычтены, они в «Ушло денег».</p>` : '';
  const table = s.people.length ? `<div class="overflow-x-auto"><table class="w-full text-sm" data-employee-earnings>
      <thead><tr class="text-xs text-gray-500"><th class="text-left p-2">Сотрудник</th><th class="text-right p-2">Объектов</th><th class="text-right p-2">Заработал</th><th class="text-right p-2">Выплачено</th><th class="text-right p-2">Осталось</th></tr></thead>
      <tbody>${s.people.map(p => `<tr class="border-t ${owner ? 'cursor-pointer' : ''}" ${owner ? `onclick="openEmployeeCard('${p.user.id}')"` : ''}><td class="p-2"><div class="font-semibold">${academyEsc(p.user.name || '')}</div><div class="text-xs text-gray-500">${academyEsc(T(p.user.role))}</div></td><td class="p-2 text-right">${p.jobs}</td><td class="p-2 text-right font-bold text-emerald-700">${fmtMoney(p.earned)}</td><td class="p-2 text-right">${fmtMoney(p.paid)}</td><td class="p-2 text-right ${p.left > 0 ? 'text-amber-700 font-semibold' : 'text-gray-500'}">${fmtMoney(p.left)}</td></tr>`).join('')}</tbody>
      ${s.people.length > 1 ? `<tfoot><tr class="border-t font-bold"><td class="p-2">Итого</td><td></td><td class="p-2 text-right text-emerald-700">${fmtMoney(s.payroll)}</td><td class="p-2 text-right">${fmtMoney(s.payrollPaid)}</td><td class="p-2 text-right">${fmtMoney(Math.max(0, s.payroll - s.payrollPaid))}</td></tr></tfoot>` : ''}
    </table></div>` : '<div class="text-sm text-gray-500">За этот период сотрудникам ничего не начислено.</div>';
  return `${company}<h4 class="font-semibold mb-2">Сколько заработал каждый сотрудник</h4>${table}`;
}
function renderReportsEarningsPeriod() {
  const me = currentUser();
  const mode = state.reportsPeriod || 'week';
  const shift = Number(state.reportsShift) || 0;
  const { start, end } = earningsPeriodRange(mode, shift);
  const owner = me?.role === 'owner';
  return `<div class="card mb-4" data-reports-earnings>
    <div class="flex items-center justify-between gap-3 flex-wrap mb-3"><h3 class="font-semibold">📅 ${owner ? 'Сколько заработали компания и сотрудники' : 'Сколько я заработал'}</h3>${earningsPeriodControls(mode, shift, start, end, 'reportsSetEarningsPeriod')}</div>
    ${earningsPeriodHtml(start, end, { showCompany: owner, onlyUserId: owner ? null : me?.id })}
  </div>`;
}

// Owner, 2026-12-22: staff are paid by the week, Monday to Sunday in Los Angeles.
function payrollLaYmd(value = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(value instanceof Date ? value : new Date(value));
}
function payrollLaWeekday(ymd) {
  const noon = payrollLaWall(ymd, 12, 0, 0, 0);
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short' }).format(noon);
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[name];
}
function payrollAddDays(ymd, days) {
  const [year, month, day] = ymd.split('-').map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}
function payrollLaWall(ymd, hour, minute, second, ms) {
  const guess = Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10)), hour, minute, second, ms);
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(guess));
  const got = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const shown = Date.UTC(Number(got.year), Number(got.month) - 1, Number(got.day), Number(got.hour), Number(got.minute), Number(got.second), ms);
  return new Date(guess - (shown - guess));
}
function payrollPeriodBounds(mode = 'week', shift = 0, customStart = '', customEnd = '', now = new Date()) {
  const today = payrollLaYmd(now);
  const step = Number(shift) || 0;
  if (mode === 'month') {
    const [year, month] = today.split('-').map(Number);
    const first = new Date(Date.UTC(year, month - 1 + step, 1));
    const startYmd = first.toISOString().slice(0, 10);
    const endYmd = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    return { start: payrollLaWall(startYmd, 0, 0, 0, 0), end: payrollLaWall(endYmd, 23, 59, 59, 999), startYmd, endYmd, week: false };
  }
  if (mode === 'custom') {
    const startYmd = /^\d{4}-\d{2}-\d{2}$/.test(customStart) ? customStart : today.slice(0, 8) + '01';
    const endYmd = /^\d{4}-\d{2}-\d{2}$/.test(customEnd) ? customEnd : today;
    return { start: payrollLaWall(startYmd, 0, 0, 0, 0), end: payrollLaWall(endYmd, 23, 59, 59, 999), startYmd, endYmd, week: false };
  }
  const weekday = payrollLaWeekday(today);
  const monday = payrollAddDays(today, -((weekday + 6) % 7) + step * 7);
  const sunday = payrollAddDays(monday, 6);
  return { start: payrollLaWall(monday, 0, 0, 0, 0), end: payrollLaWall(sunday, 23, 59, 59, 999), startYmd: monday, endYmd: sunday, week: true };
}
function payrollActiveWeekMark(userId, weekStart) {
  return (db.payrollWeekMarks || []).find(mark => mark.userId === userId && mark.weekStart === weekStart && !mark.undoneAt) || null;
}
function payrollWeekPaid(userId, start, end, weekStart) {
  const recorded = typeof payrollPaidForPeriod === 'function' ? Number(payrollPaidForPeriod(userId, start, end)) || 0 : 0;
  const mark = weekStart ? payrollActiveWeekMark(userId, weekStart) : null;
  return Number((recorded + (mark ? Number(mark.amount) || 0 : 0)).toFixed(2));
}
function payrollCarryStart() {
  const times = (db.orders || []).flatMap(order => [order.createdAt, order.installationDoneAt, order.actSignedAt, order.paidAt])
    .map(value => new Date(value).getTime()).filter(time => Number.isFinite(time));
  (db.users || []).forEach(user => {
    const since = user?.payConfig?.guaranteedSince || user?.hiredAt || user?.createdAt;
    const time = since ? new Date(since).getTime() : NaN;
    if (Number.isFinite(time)) times.push(time);
  });
  if (!times.length) return payrollLaWall(payrollAddDays(payrollLaYmd(new Date()), -366), 0, 0, 0, 0);
  return new Date(Math.min(...times));
}
function payrollCarryBefore(userId, start) {
  const before = new Date(start.getTime() - 1);
  const from = payrollCarryStart();
  if (before < from) return 0;
  const earned = Number(calcUserPayoutForPeriod(userId, from, before).total) || 0;
  const paid = typeof payrollPaidForPeriod === 'function' ? Number(payrollPaidForPeriod(userId, from, before)) || 0 : 0;
  const marked = (db.payrollWeekMarks || []).filter(mark => mark.userId === userId && !mark.undoneAt && mark.weekStart < payrollLaYmd(start)).reduce((sum, mark) => sum + (Number(mark.amount) || 0), 0);
  return Number(Math.max(0, earned - paid - marked).toFixed(2));
}
function payrollMarkWeekPaid(userId, weekStart) {
  if (currentUser()?.role !== 'owner') return alert('Отметить неделю может только владелец.');
  const bounds = payrollPeriodBounds('week', 0, '', '', payrollLaWall(weekStart, 12, 0, 0, 0));
  if (bounds.startYmd !== weekStart) return alert('Отметка ставится только на неделю с понедельника.');
  if (payrollActiveWeekMark(userId, weekStart)) return alert('Эта неделя уже отмечена.');
  const accrued = Number(calcUserPayoutForPeriod(userId, bounds.start, bounds.end).total) || 0;
  const paid = payrollWeekPaid(userId, bounds.start, bounds.end, weekStart);
  const carry = payrollCarryBefore(userId, bounds.start);
  const amount = Number(Math.max(0, accrued + carry - paid).toFixed(2));
  if (!(amount > 0)) return alert('За эту неделю нечего отмечать.');
  if (!confirm(`Отметить выплаченным ${fmtMoney(amount)} за неделю ${weekStart}? Деньги никуда не переводятся.`)) return;
  db.payrollWeekMarks = db.payrollWeekMarks || [];
  db.payrollAudit = db.payrollAudit || [];
  const at = new Date().toISOString();
  db.payrollWeekMarks.push({ id: 'wk_' + uid(), userId, weekStart, amount, markedAt: at, markedBy: state.currentUserId });
  db.payrollAudit.push({ at, by: state.currentUserId, action: 'week_paid', userId, weekStart, amount });
  save(); render();
}
function payrollLineKind(line) {
  const name = String(line?.name || '');
  if (/силикон|silicone/i.test(name)) return 'silicone';
  if (/снят|removal|old film/i.test(name) || line?.sources?.[0]?.autoWindowRemoval) return 'removal';
  return 'service';
}
function installerStaffCrew(ids) {
  return [...new Set((ids || []).filter(id => getUser(id)?.role === 'installer'))];
}
function installerLineContractorOnly(line) {
  const hired = (line?.hiredNames || []).map(name => String(name || '').trim()).filter(Boolean);
  const staff = installerStaffCrew(line?.installerIds);
  return Number(line?.contractorPayout) > 0 || (hired.length > 0 && staff.length === 0);
}
function installerLineCoefficient(order, line) {
  const french = (line?.windows || []).some(win => typeof installerFrenchFactor === 'function' && installerFrenchFactor(win) > 1);
  const complex = Boolean(order?.complexity && order.complexity !== 'standard');
  return french || complex ? 1.2 : 1;
}
function installerLineRate(line) {
  if ((line?.windows || []).length && typeof installerRateForWindow === 'function') {
    const windowRate = Number(installerRateForWindow(null, line.windows[0])) || 0;
    if (windowRate > 0) return windowRate;
  }
  if (typeof installerRateForQuickLine === 'function') {
    const quickRate = Number(installerRateForQuickLine(null, line)) || 0;
    if (quickRate > 0) return quickRate;
  }
  if (line?.offeringId && typeof serviceOfferingInstallerRate === 'function') {
    const offeringRate = Number(serviceOfferingInstallerRate(line)) || 0;
    if (offeringRate > 0) return offeringRate;
  }
  const sourceRate = Number(line?.sources?.[0]?.offeringInstallerRate);
  return sourceRate > 0 ? sourceRate : 0;
}
/** One installer share: qty × rate × k ÷ staff on that service. Contractor work pays the installer nothing. */
function installerServiceShareLines(order, userId) {
  if (!order || !userId || typeof projectLines !== 'function') return [];
  const lines = projectLines(order);
  const windowOfferings = new Set(lines.filter(line => (line.windows || []).length && line.offeringId).map(line => line.offeringId));
  return lines.flatMap(line => {
    if (installerLineContractorOnly(line)) return [];
    if (!(line.windows || []).length && line.offeringId && windowOfferings.has(line.offeringId)) return [];
    const crewIds = installerStaffCrew((line.installerIds || []).length ? line.installerIds : order.installerIds);
    if (!crewIds.includes(userId)) return [];
    const crew = Math.max(1, crewIds.length);
    const qty = Number(line.qty) || 0;
    const rate = installerLineRate(line);
    const coef = installerLineCoefficient(order, line);
    const total = Math.round(qty * rate * coef * 100) / 100;
    const amount = Math.round((total / crew) * 100) / 100;
    return [{ name: line.name || 'Услуга', direction: line.direction || '', kind: payrollLineKind(line), qty, unit: line.unitShort || line.unit || '', rate, coef, crew, amount, total }];
  });
}
function installerServiceShare(order, userId) {
  return Math.round(installerServiceShareLines(order, userId).reduce((sum, line) => sum + (Number(line.amount) || 0), 0) * 100) / 100;
}
function installerPayStatus(order, userId) {
  const amount = typeof orderInstallerPayoutForUser === 'function' ? orderInstallerPayoutForUser(order, userId) : installerServiceShare(order, userId);
  if (!order?.actSignedAt) return { amount, label: `${fmtMoney(amount)} — к выплате после закрытия` };
  const paid = typeof payrollWeekPaid === 'function' && order.installationDoneAt
    ? payrollWeekPaid(userId, new Date(order.installationDoneAt), new Date(order.installationDoneAt), '') > 0
    : Boolean(order.installerPaidAt || order.paidAt);
  return { amount, label: `${fmtMoney(amount)} — ${paid ? 'выплачено' : 'начислено'}` };
}
function payrollStatementServices(user, order) {
  return installerServiceShareLines(order, user?.id);
}
function payrollWeekStatementHtml(user, breakdown, start, end) {
  const rows = Array.isArray(breakdown) ? breakdown : [];
  if (!rows.length) return '<div class="text-sm text-gray-500">За период начислений нет.</div>';
  const weeks = new Map();
  rows.forEach(item => {
    const day = item.date ? payrollLaYmd(new Date(item.date)) : payrollLaYmd(start);
    const bounds = payrollPeriodBounds('week', 0, '', '', payrollLaWall(day, 12, 0, 0, 0));
    const key = bounds.startYmd;
    if (!weeks.has(key)) weeks.set(key, { bounds, items: [] });
    weeks.get(key).items.push(item);
  });
  return [...weeks.values()].map(week => {
    const accrued = week.items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const paid = typeof payrollWeekPaid === 'function' ? payrollWeekPaid(user.id, week.bounds.start, week.bounds.end, week.bounds.startYmd) : 0;
    const lines = week.items.map(item => {
      const order = item.orderId ? getOrder(item.orderId) : null;
      const client = order ? (getClient(order.clientId)?.name || '') : '';
      const closed = Boolean(order?.actSignedAt);
      const services = order ? payrollStatementServices(user, order) : [];
      const hours = order ? Math.max(0, Number(order.laborHours?.[user.id]) || 0) : 0;
      const miles = order ? (Number(order.travel?.miles) > 0 ? Number(order.travel.miles) : (Number(order.distanceKm) > 0 ? Number(order.distanceKm) / 1.609 : 0)) : 0;
      const silicone = services.filter(line => line.kind === 'silicone').reduce((sum, line) => sum + line.qty, 0);
      const removal = services.filter(line => line.kind === 'removal').reduce((sum, line) => sum + line.qty, 0);
      const detail = services.length ? services.map(line => `${academyEsc(line.name)}${line.direction ? ` · ${academyEsc(line.direction)}` : ''}: ${line.qty || '—'} ${academyEsc(line.unit)} × ${fmtMoney(line.rate)} × ${line.coef} ÷ ${line.crew} = ${fmtMoney(line.amount)}`).join('<br>') : academyEsc(item.label || '');
      const status = item.kind === 'bonus' ? 'Бонус' : order && !closed ? 'ожидает закрытия' : item.paid ? 'выплачено' : 'к выплате';
      return `<div class="payroll-statement-line" style="border-top:1px solid rgb(185 211 200 / .35);padding:.45rem 0">
        <div><b>${item.date ? academyEsc(fmtDate(item.date)) : '—'}</b> · ${order ? `<a class="text-blue-600 underline cursor-pointer" onclick="openOrder('${order.id}')">${academyEsc(order.number || 'Проект')}</a>` : '—'}${client ? ` (${academyEsc(client)})` : ''}</div>
        <div class="text-sm">${item.kind === 'bonus' ? `Бонус${item.label ? `: ${academyEsc(String(item.label).replace(/^Бонус:?\s*/, ''))}` : ''}` : detail}</div>
        <div class="text-xs text-gray-500">Силикон: ${silicone > 0 ? `${silicone} sq ft` : 'нет'} · Снятие плёнки: ${removal > 0 ? `${removal} sq ft` : 'нет'} · Часы: ${hours > 0 ? hours : '—'} · Мили: ${miles > 0 ? miles.toFixed(1) : '—'}</div>
        <div><b>${item.preliminary ? fmtMoney(item.pendingAmount) : fmtMoney(item.amount)}</b> · ${status}${item.kind === 'bonus' && !item.paid && currentUser()?.role === 'owner' ? ` <button type="button" class="btn-ghost text-xs" onclick="payrollRemoveBonus('${item.bonusId}')">✕</button>` : ''}</div>
      </div>`;
    }).join('');
    return `<section class="payroll-week-statement" data-payroll-week="${week.bounds.startYmd}" style="margin:.6rem 0">
      <h4 class="font-semibold">Неделя ${week.bounds.startYmd} — ${week.bounds.endYmd}</h4>
      ${lines}
      <div class="text-sm" style="margin-top:.4rem"><b>Итого недели ${fmtMoney(accrued)}</b> · выплачено ${fmtMoney(paid)} · остаток ${fmtMoney(Math.max(0, accrued - paid))}</div>
    </section>`;
  }).join('') + `<button type="button" class="btn-ghost text-sm" onclick="window.print()">Печать ведомости</button>`;
}
function payrollUndoWeekPaid(userId, weekStart) {
  if (currentUser()?.role !== 'owner') return alert('Снять отметку может только владелец.');
  const mark = payrollActiveWeekMark(userId, weekStart);
  if (!mark) return;
  if (!confirm('Снять отметку выплаты за эту неделю?')) return;
  mark.undoneAt = new Date().toISOString();
  mark.undoneBy = state.currentUserId;
  db.payrollAudit = db.payrollAudit || [];
  db.payrollAudit.push({ at: mark.undoneAt, by: state.currentUserId, action: 'week_paid_undo', userId, weekStart, amount: mark.amount });
  save(); render();
}

function measureCaptureHtml(o) {
  if (!o || db.settings?.measurementCaptureEnabled !== true) return '';
  const draft = o.measurementDraft && !o.measurementDraft.confirmedAt ? o.measurementDraft : null;
  const rows = (draft?.rows || []).map(row => `<div class="text-sm">${academyEsc(row.room)} · ${academyEsc(row.name)} · ${row.widthIn}×${row.heightIn} × ${row.qty}</div>`).join('');
  return `<div class="card mt-2" data-measure-capture>
    <div class="font-semibold">Замер голосом или фото</div>
    <div class="text-xs text-gray-500">Черновик не попадает в проект, пока вы его не подтвердите.</div>
    <div class="flex flex-wrap gap-2 mt-2">
      <button type="button" class="btn-ghost" onclick="measureCaptureListen('${o.id}')">Диктофон</button>
      <label class="btn-ghost" style="display:inline-flex;align-items:center">Фото<input type="file" accept="image/*" hidden onchange="measureCapturePhoto('${o.id}', this.files && this.files[0])"></label>
    </div>
    <textarea id="measure-capture-text" class="mt-2" rows="3" style="width:100%" placeholder="Спальня, окно 36 x 60"></textarea>
    <button type="button" class="btn-primary mt-2" onclick="measureCaptureDraft('${o.id}')">Сделать черновик</button>
    ${draft ? `<div class="mt-2">${rows || 'В черновике нет размеров.'}</div><button type="button" class="btn-primary mt-2" onclick="measureCaptureConfirm('${o.id}')">Подтвердить черновик</button>` : ''}
  </div>`;
}
function measureCaptureDraft(oid) {
  const o = getOrder(oid);
  const text = document.getElementById('measure-capture-text')?.value || '';
  if (!o || db.settings?.measurementCaptureEnabled !== true) return;
  const rows = [];
  let room = 'Комната';
  String(text).split(/\n+/).forEach(raw => {
    const line = raw.trim();
    const size = line.match(/(\d+(?:[.,]\d+)?)\s*(?:x|х|×|\*)\s*(\d+(?:[.,]\d+)?)/i);
    if (!size) { if (line && line.length <= 40 && !/\d/.test(line)) room = line.replace(/[:：]$/, ''); return; }
    const widthIn = Number(String(size[1]).replace(',', '.'));
    const heightIn = Number(String(size[2]).replace(',', '.'));
    if (!(widthIn >= 4 && widthIn <= 600 && heightIn >= 4 && heightIn <= 600)) return;
    const qty = Math.min(50, Math.max(1, Number((line.match(/(\d+)\s*(?:шт|окон|окна)/i) || [])[1]) || 1));
    rows.push({ room, name: line.replace(size[0], '').trim() || 'Окно', widthIn, heightIn, qty });
  });
  if (!rows.length) return alert('Не нашёл размер вида 36 x 60.');
  o.measurementDraft = { rows, source: 'crm', createdAt: new Date().toISOString(), confirmedAt: null };
  o.measureCaptures = o.measureCaptures || [];
  o.measureCaptures.push({ at: new Date().toISOString(), kind: 'text', text: String(text).slice(0, 4000) });
  save(); render();
}
function measureCaptureConfirm(oid) {
  const o = getOrder(oid);
  const draft = o?.measurementDraft;
  if (!o || !draft || draft.confirmedAt || db.settings?.measurementCaptureEnabled !== true) return;
  o.measurements = o.measurements || { rooms: [] };
  o.measurements.rooms = o.measurements.rooms || [];
  (draft.rows || []).forEach(row => {
    let room = o.measurements.rooms.find(item => String(item.name || '').trim().toLowerCase() === String(row.room || '').trim().toLowerCase());
    if (!room) { room = { id: uid(), name: row.room || 'Комната', windows: [] }; o.measurements.rooms.push(room); }
    room.windows = room.windows || [];
    const win = typeof managerWindowDefaults === 'function' ? managerWindowDefaults(o, room, {}) : { id: uid(), name: 'Окно' };
    win.name = row.name || win.name;
    win.width = Math.round(Number(row.widthIn) * 25.4);
    win.height = Math.round(Number(row.heightIn) * 25.4);
    win.qty = row.qty || 1;
    win.internalNotes = 'сверить размер';
    room.windows.push(win);
  });
  draft.confirmedAt = new Date().toISOString();
  save(); render();
}
function measureCaptureListen(oid) {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return alert('Диктовка в этом браузере недоступна. Вставьте текст.');
  const rec = new Speech();
  rec.lang = 'ru-RU';
  rec.onresult = event => {
    const box = document.getElementById('measure-capture-text');
    if (box) box.value = Array.from(event.results).map(item => item[0].transcript).join('\n');
  };
  rec.start();
}
async function measureCapturePhoto(oid, file) {
  const o = getOrder(oid);
  if (!o || !file || db.settings?.measurementCaptureEnabled !== true) return;
  const dataUrl = await new Promise(resolve => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || '')); reader.readAsDataURL(file); });
  o.photos = o.photos || [];
  o.photos.push({ id: uid(), dataUrl, name: file.name || 'замер', kind: 'measure-capture', at: new Date().toISOString() });
  o.measureCaptures = o.measureCaptures || [];
  o.measureCaptures.push({ at: new Date().toISOString(), kind: 'photo', name: file.name || 'замер' });
  save();
  const mediaType = file.type || 'image/jpeg';
  const image = String(dataUrl).split(',')[1] || '';
  try {
    const response = await fetch('/api/v1/measurements/capture', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mediaType, image }),
    });
    const body = await response.json().catch(() => null);
    const text = body?.data?.text || body?.text || '';
    const box = document.getElementById('measure-capture-text');
    if (text && box) box.value = text;
    else alert('Фото сохранено. Размеры с фото AI не прочитал — впишите их и сделайте черновик.');
  } catch (error) {
    alert('Фото сохранено. Размеры впишите вручную и сделайте черновик.');
  }
}

// ---------- ПОДГОТОВКА МАТЕРИАЛА (Owner, 2026-12-22) ----------
// After the deposit the project can carry a material tracker. Automatic start, the
// «Заказать материал» task and the hard install guard stay behind a setting that is OFF.
// Internal bell notices to the project manager are ON unless the owner turns them off.
// Client messages are drafted only and never sent from this tracker.

function materialReadinessSettings() {
  const raw = (typeof db !== 'undefined' && db.settings && db.settings.materialReadiness) || {};
  const buffers = raw.categoryBuffers && typeof raw.categoryBuffers === 'object' ? raw.categoryBuffers : {};
  const leads = raw.leadDays && typeof raw.leadDays === 'object' ? raw.leadDays : {};
  return {
    enabled: raw.enabled === true,
    notifyManager: raw.notifyManager !== false,
    bufferDays: Number(raw.bufferDays) > 0 ? Number(raw.bufferDays) : 2,
    smartBufferDays: Number(raw.smartBufferDays) > 0 ? Number(raw.smartBufferDays) : 5,
    slaHours: Number(raw.slaHours) > 0 ? Number(raw.slaHours) : 24,
    categoryBuffers: buffers,
    leadDays: {
      solar: Number(leads.solar) > 0 ? Number(leads.solar) : 7,
      protective: Number(leads.protective) > 0 ? Number(leads.protective) : 5,
      smart: Number(leads.smart) > 0 ? Number(leads.smart) : 14,
      privacy: Number(leads.privacy) > 0 ? Number(leads.privacy) : 7,
      decorative: Number(leads.decorative) > 0 ? Number(leads.decorative) : 7,
    },
  };
}
function materialReadinessStages() {
  return [
    { id: 'order', label: 'Заказ материала' },
    { id: 'ordered', label: 'Заказано' },
    { id: 'transit', label: 'В пути' },
    { id: 'received', label: 'Прибыло на склад' },
    { id: 'prep', label: 'Подготовка' },
    { id: 'ready', label: 'Готово к монтажу' },
  ];
}
function materialReadinessStageLabel(id, stockReserved) {
  if (id === 'order' && stockReserved) return 'На складе, зарезервировано';
  return (materialReadinessStages().find(stage => stage.id === id) || {}).label || id;
}
function materialReadinessDateKey(value) {
  const text = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? text : '';
}
function materialReadinessAddBusinessDays(dateKey, days) {
  const key = materialReadinessDateKey(dateKey);
  const count = Math.max(0, Math.round(Number(days) || 0));
  if (!key) return '';
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  let left = count;
  while (left > 0) {
    date.setDate(date.getDate() + 1);
    const day = date.getDay();
    if (day !== 0 && day !== 6) left -= 1;
  }
  const yy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}
function materialReadinessDaysLate(etaKey, todayKey) {
  const eta = materialReadinessDateKey(etaKey);
  const today = materialReadinessDateKey(todayKey) || (typeof localDateKey === 'function' ? localDateKey(new Date()) : '');
  if (!eta || !today) return 0;
  const a = Date.parse(eta + 'T12:00:00');
  const b = Date.parse(today + 'T12:00:00');
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / 86400000));
}
function materialReadinessProjectFilms(o) {
  const films = [];
  try {
    if (typeof calcFilmPlan !== 'function' || typeof filmPlanUsageByCatalog !== 'function') return films;
    const usage = filmPlanUsageByCatalog(o, calcFilmPlan(o));
    Object.keys(usage || {}).forEach(catalogId => {
      if (catalogId === '__no_catalog') return;
      const catalog = typeof getCatalogItem === 'function' ? getCatalogItem(catalogId) : null;
      if (!catalog) return;
      const stock = typeof filmPlanInventoryStatus === 'function' ? filmPlanInventoryStatus(catalogId, usage[catalogId]) : null;
      films.push({ catalogId, category: catalog.category || '', vendorId: catalog.vendorId || '', enough: !!stock?.enough, name: typeof catalogLabel === 'function' ? catalogLabel(catalog) : (catalog.model || catalogId) });
    });
  } catch (error) { /* the card still draws without a cut plan */ }
  return films;
}
function materialReadinessIsSmart(o) {
  return materialReadinessProjectFilms(o).some(film => film.category === 'smart') || String(o?.measureScope || o?.direction || '') === 'smart';
}
function materialReadinessBufferDays(o) {
  const settings = materialReadinessSettings();
  const films = materialReadinessProjectFilms(o);
  let days = settings.bufferDays;
  films.forEach(film => {
    const own = Number(settings.categoryBuffers[film.category]);
    if (own > 0) days = Math.max(days, own);
    else if (film.category === 'smart') days = Math.max(days, settings.smartBufferDays);
  });
  if (!films.length && materialReadinessIsSmart(o)) days = Math.max(days, settings.smartBufferDays);
  return days;
}
function materialReadinessLeadDays(o) {
  const settings = materialReadinessSettings();
  const films = materialReadinessProjectFilms(o);
  let days = 0;
  films.forEach(film => {
    const vendor = film.vendorId && typeof db !== 'undefined' ? (db.vendors || []).find(item => item.id === film.vendorId) : null;
    const vendorDays = Number(vendor?.leadTimeDays);
    const categoryDays = settings.leadDays[film.category] || settings.leadDays.solar;
    days = Math.max(days, vendorDays > 0 ? vendorDays : categoryDays);
  });
  if (!days) days = materialReadinessIsSmart(o) ? settings.leadDays.smart : settings.leadDays.solar;
  return days;
}
function materialReadinessStockReady(o) {
  const films = materialReadinessProjectFilms(o);
  return films.length > 0 && films.every(film => film.enough);
}
function materialReadinessEarliestInstall(o) {
  const tracker = o?.materialReadiness;
  const ready = materialReadinessDateKey(tracker?.readyDate || tracker?.eta);
  if (!ready) {
    const today = typeof localDateKey === 'function' ? localDateKey(new Date()) : '';
    const guess = materialReadinessAddBusinessDays(today, materialReadinessLeadDays(o));
    return materialReadinessAddBusinessDays(guess, materialReadinessBufferDays(o));
  }
  return materialReadinessAddBusinessDays(ready, materialReadinessBufferDays(o));
}
function materialReadinessProgress(tracker) {
  const stages = materialReadinessStages();
  const index = Math.max(0, stages.findIndex(stage => stage.id === (tracker?.stage || 'order')));
  return Math.round(((index + (tracker?.stage === 'ready' ? 1 : 0.35)) / stages.length) * 100);
}
function materialReadinessEnsure(o) {
  if (!o) return null;
  if (o.materialReadiness && o.materialReadiness.stage) return o.materialReadiness;
  const now = new Date().toISOString();
  const stock = materialReadinessStockReady(o);
  const responsible = typeof procurementResponsibleId === 'function' ? procurementResponsibleId() : null;
  o.materialReadiness = {
    stage: stock ? 'ready' : 'order',
    stockReserved: stock,
    readyDate: stock ? (typeof localDateKey === 'function' ? localDateKey(new Date()) : '') : '',
    eta: '',
    supplier: '',
    po: '',
    cost: '',
    tracking: '',
    receivedQty: '',
    responsibleId: responsible || '',
    startedAt: now,
    stages: {},
    late: false,
    clientDraft: '',
    overrides: [],
  };
  return o.materialReadiness;
}
function materialReadinessNotify(o, title, body) {
  if (!o || !materialReadinessSettings().notifyManager) return;
  const managerId = o.managerId;
  if (!managerId) return;
  db.notifications = db.notifications || [];
  db.notifications.push({
    id: 'n_' + (typeof uid === 'function' ? uid() : Date.now()),
    userId: managerId,
    kind: 'material_stage',
    orderId: o.id,
    title,
    body,
    link: `#/order/${o.id}/material`,
    readAt: null,
    createdAt: new Date().toISOString(),
  });
}
function materialReadinessNotifyOwners(o, title, body) {
  (db.users || []).filter(user => user.role === 'owner' && user.active !== false).forEach(user => {
    if (user.id === o.managerId) return;
    db.notifications = db.notifications || [];
    db.notifications.push({
      id: 'n_' + (typeof uid === 'function' ? uid() : Date.now()),
      userId: user.id,
      kind: 'material_stage',
      orderId: o.id,
      title,
      body,
      link: `#/order/${o.id}/material`,
      readAt: null,
      createdAt: new Date().toISOString(),
    });
  });
}
function materialReadinessCreateTask(o) {
  const tracker = o.materialReadiness;
  if (!tracker || tracker.stockReserved || tracker.taskId) return;
  const responsible = tracker.responsibleId || (typeof procurementResponsibleId === 'function' ? procurementResponsibleId() : null);
  if (!responsible) return;
  const settings = materialReadinessSettings();
  const due = new Date(Date.now() + settings.slaHours * 3600000).toISOString();
  db.tasks = db.tasks || [];
  const task = {
    id: 't_' + (typeof uid === 'function' ? uid() : Date.now()),
    title: `Заказать материал — ${o.number || 'проект'}`,
    dueAt: due,
    teamIds: [responsible],
    responsibleId: responsible,
    clientId: o.clientId || null,
    notes: 'Укажите дату готовности материала. Без неё этап «Заказ материала» не закрывается.',
    status: 'open',
    createdAt: new Date().toISOString(),
    createdBy: state.currentUserId || null,
    doneAt: null,
    source: 'material_readiness',
    orderId: o.id,
  };
  db.tasks.push(task);
  tracker.taskId = task.id;
  tracker.responsibleId = responsible;
}
function materialReadinessOnDeposit(o) {
  if (!o || !materialReadinessSettings().enabled) return false;
  if (o.materialReadiness?.startedAt) return false;
  const tracker = materialReadinessEnsure(o);
  if (!tracker.stockReserved) materialReadinessCreateTask(o);
  o.timeline = o.timeline || [];
  o.timeline.push({ at: tracker.startedAt, key: 'material_readiness', by: state.currentUserId || null, note: tracker.stockReserved ? 'Материал на складе, зарезервирован' : 'Подготовка материала начата' });
  const number = o.number || 'проект';
  if (tracker.stockReserved) materialReadinessNotify(o, `Готово к монтажу — можно ставить дату`, `${number}: плёнка на складе, зарезервирована.`);
  else materialReadinessNotify(o, `Заказать материал — ${number}`, 'Аванс получен. Нужна дата готовности материала.');
  return true;
}
function materialReadinessCheckSlip(o) {
  const tracker = o?.materialReadiness;
  if (!tracker) return false;
  const eta = materialReadinessDateKey(tracker.eta || tracker.readyDate);
  const install = materialReadinessDateKey(o.installationAt);
  if (!eta || !install) { tracker.late = false; return false; }
  const earliest = materialReadinessAddBusinessDays(eta, materialReadinessBufferDays(o));
  const slipped = install < earliest;
  if (slipped && !tracker.late) {
    tracker.late = true;
    tracker.suggestedDate = earliest;
    tracker.clientDraft = `Здравствуйте! Материал для вашего проекта ${o.number || ''} ожидается позже. Предлагаем перенести монтаж на ${earliest}. Это черновик, клиенту не отправлено.`;
    const title = `ETA сдвинулся — ${o.number || 'проект'}`;
    const body = `Монтаж ${install} раньше готовности ${earliest}. Черновик клиенту сохранён и не отправлен.`;
    materialReadinessNotify(o, title, body);
    materialReadinessNotifyOwners(o, title, body);
  }
  if (!slipped) tracker.late = false;
  return slipped;
}
function materialReadinessSetStage(oid, stage, fields) {
  const o = typeof getOrder === 'function' ? getOrder(oid) : null;
  if (!o || !materialReadinessSettings().enabled) return false;
  const tracker = materialReadinessEnsure(o);
  const next = materialReadinessStages().some(item => item.id === stage) ? stage : '';
  if (!next) return false;
  const patch = fields || {};
  if (patch.readyDate) tracker.readyDate = materialReadinessDateKey(patch.readyDate);
  if (patch.eta) tracker.eta = materialReadinessDateKey(patch.eta);
  if (patch.supplier != null) tracker.supplier = String(patch.supplier);
  if (patch.po != null) tracker.po = String(patch.po);
  if (patch.cost != null) tracker.cost = String(patch.cost);
  if (patch.tracking != null) tracker.tracking = String(patch.tracking);
  if (patch.receivedQty != null) tracker.receivedQty = String(patch.receivedQty);
  if (patch.responsibleId) tracker.responsibleId = String(patch.responsibleId);
  if (next !== 'order' && !materialReadinessDateKey(tracker.readyDate)) return false;
  const prev = tracker.stage;
  tracker.stage = next;
  tracker.stages = tracker.stages || {};
  tracker.stages[next] = { at: new Date().toISOString(), by: state.currentUserId || '', responsibleId: tracker.responsibleId || '' };
  const number = o.number || 'проект';
  if (next === 'received') materialReadinessNotify(o, `Плёнка для ${number} прибыла на склад`, 'Материал принят. Дальше подготовка к монтажу.');
  else if (next === 'ready') materialReadinessNotify(o, 'Готово к монтажу — можно ставить дату', `${number}: материал готов.`);
  else if (next !== prev) materialReadinessNotify(o, `${materialReadinessStageLabel(next, tracker.stockReserved)} — ${number}`, 'Этап подготовки материала изменён.');
  if (tracker.taskId && next !== 'order') {
    const task = (db.tasks || []).find(item => item.id === tracker.taskId);
    if (task && task.status !== 'done') { task.status = 'done'; task.doneAt = new Date().toISOString(); }
  }
  materialReadinessCheckSlip(o);
  if (typeof save === 'function') save();
  if (typeof render === 'function') render();
  return true;
}
function materialReadinessSaveFields(oid) {
  const o = typeof getOrder === 'function' ? getOrder(oid) : null;
  if (!o) return;
  const tracker = materialReadinessEnsure(o);
  const val = id => (typeof document !== 'undefined' ? document.getElementById(id)?.value : '') || '';
  const readyDate = materialReadinessDateKey(val('mr-ready'));
  const eta = materialReadinessDateKey(val('mr-eta'));
  const prevEta = tracker.eta;
  tracker.readyDate = readyDate || tracker.readyDate;
  tracker.eta = eta || tracker.eta;
  tracker.supplier = val('mr-supplier') || tracker.supplier;
  tracker.po = val('mr-po') || tracker.po;
  tracker.cost = val('mr-cost') || tracker.cost;
  tracker.tracking = val('mr-tracking') || tracker.tracking;
  tracker.receivedQty = val('mr-qty') || tracker.receivedQty;
  if (eta && prevEta && eta !== prevEta) materialReadinessNotify(o, `ETA сдвинулся — ${o.number || 'проект'}`, `Новая дата материала: ${eta}.`);
  materialReadinessCheckSlip(o);
  if (typeof save === 'function') save();
  if (typeof render === 'function') render();
}
function materialReadinessAdvance(oid) {
  const o = typeof getOrder === 'function' ? getOrder(oid) : null;
  if (!o) return;
  materialReadinessSaveFields(oid);
  const tracker = o.materialReadiness;
  if (!materialReadinessDateKey(tracker.readyDate)) {
    if (typeof alert === 'function') alert('Укажите дату готовности материала — без неё этап не закрывается.');
    return;
  }
  const stages = materialReadinessStages();
  const index = stages.findIndex(stage => stage.id === tracker.stage);
  const next = stages[Math.min(stages.length - 1, index + 1)];
  if (next.id === 'received') {
    const request = (db.purchaseRequests || []).find(item => item.orderId === o.id && item.kind === 'film' && !['received', 'cancelled'].includes(item.status));
    if (request && typeof receivePurchaseRequest === 'function') receivePurchaseRequest(request.id);
  }
  materialReadinessSetStage(oid, next.id, {});
}
function materialReadinessToggle(oid) {
  state._materialTrackerOpen = state._materialTrackerOpen === oid ? null : oid;
  if (typeof render === 'function') render();
}
function materialReadinessOpenNotice(id) {
  const note = (db.notifications || []).find(item => item.id === id);
  if (!note) return;
  if (!note.readAt) note.readAt = new Date().toISOString();
  const orderId = note.orderId || String(note.link || '').split('/')[2];
  state._materialTrackerOpen = orderId || null;
  if (note.link) location.hash = note.link;
  else if (typeof render === 'function') render();
}
function materialReadinessInstallOk(o, installationAt) {
  if (!materialReadinessSettings().enabled || !o?.materialReadiness) return true;
  const earliest = materialReadinessEarliestInstall(o);
  const day = materialReadinessDateKey(installationAt) || (installationAt && typeof localDateKey === 'function' ? localDateKey(new Date(installationAt)) : '');
  if (!earliest || !day || day >= earliest) return true;
  const owner = typeof currentUser === 'function' && currentUser()?.role === 'owner';
  if (!owner) {
    if (typeof alert === 'function') alert(`Монтаж не раньше ${earliest}: дата готовности плюс ${materialReadinessBufferDays(o)} раб. дн. Раньше может только владелец, с причиной.`);
    return false;
  }
  const reason = typeof prompt === 'function' ? prompt(`Монтаж раньше ${earliest}. Причина решения владельца:`) : '';
  if (!reason || !String(reason).trim()) return false;
  o.materialReadiness.overrides = o.materialReadiness.overrides || [];
  o.materialReadiness.overrides.push({ at: new Date().toISOString(), by: currentUser()?.id || '', installationAt, earliest, reason: String(reason).trim() });
  o.timeline = o.timeline || [];
  o.timeline.push({ at: new Date().toISOString(), key: 'material_override', by: currentUser()?.id || '', note: `Монтаж раньше готовности: ${String(reason).trim()}` });
  return true;
}
function materialReadinessGuardHtml(o) {
  if (!materialReadinessSettings().enabled) return '';
  const earliest = materialReadinessEarliestInstall(o);
  if (!earliest) return '';
  const late = o.materialReadiness?.late;
  return `<div class="rp-material-guard" data-material-guard style="margin:8px 0;padding:10px 12px;border-radius:8px;border:1px solid ${late ? '#ff6b6b' : '#8FD0B4'};background:rgba(8,40,44,.72);color:#f4fff9">
    <b>Монтаж не раньше ${academyEsc(earliest)}</b>
    <div style="margin-top:4px;font-size:.78rem;color:#c9e7dc">Дата готовности плюс ${materialReadinessBufferDays(o)} раб. дн.${materialReadinessIsSmart(o) ? ' · смарт-плёнка' : ''}. Раньше — только владелец, с причиной в журнале.</div>
    ${late ? `<div style="margin-top:6px;color:#ffb4b4">ETA позже назначенного монтажа. Предлагаемая дата: ${academyEsc(o.materialReadiness.suggestedDate || earliest)}. Черновик клиенту не отправлен.</div>` : ''}
  </div>`;
}
function materialReadinessApprovedHintHtml(o) {
  if (!o || !['proposal_accepted', 'installation_scheduled'].includes(o.status)) return '';
  const earliest = materialReadinessEarliestInstall(o);
  if (!earliest) return '';
  return `<div class="text-xs" data-material-earliest style="color:#8FD0B4">Монтаж не раньше ${academyEsc(earliest)} · срок поставки ${materialReadinessLeadDays(o)} дн.</div>`;
}
function materialReadinessTrackerHtml(o) {
  if (!o) return '';
  const settings = materialReadinessSettings();
  const tracker = o.materialReadiness;
  if (!tracker && !settings.enabled) return '';
  if (!tracker && !o.depositReceived) return materialReadinessApprovedHintHtml(o);
  const view = tracker || { stage: 'order', readyDate: '', eta: '', stockReserved: false };
  const open = state._materialTrackerOpen === o.id;
  const pct = materialReadinessProgress(view);
  const eta = materialReadinessDateKey(view.eta || view.readyDate);
  const label = materialReadinessStageLabel(view.stage, view.stockReserved);
  const chip = `<button type="button" class="rp-material-chip" data-material-chip onclick="materialReadinessToggle('${o.id}')" aria-expanded="${open ? 'true' : 'false'}" style="display:flex;align-items:center;gap:8px;width:100%;min-height:44px;padding:8px 10px;border-radius:8px;border:1px solid ${view.late ? '#ff6b6b' : '#8FD0B4'};background:rgba(8,40,44,.78);color:#f4fff9;text-align:left">
    <b style="white-space:nowrap">${academyEsc(label)}</b>
    <span style="opacity:.85;font-size:.75rem">${eta ? 'ETA ' + academyEsc(eta) : 'дата готовности не указана'}</span>
    <span style="flex:1;height:6px;border-radius:99px;background:rgba(143,208,180,.2);overflow:hidden"><i style="display:block;height:100%;width:${pct}%;background:#8FD0B4;box-shadow:0 0 8px #8FD0B4"></i></span>
    <span style="font-size:.72rem">${open ? 'Свернуть' : 'Подробнее'}</span>
  </button>`;
  if (!open) return `<div class="project-feed-services" data-material-tracker="collapsed">${chip}${materialReadinessApprovedHintHtml(o)}</div>`;
  const stages = materialReadinessStages().map(stage => {
    const done = materialReadinessStages().findIndex(item => item.id === view.stage) >= materialReadinessStages().findIndex(item => item.id === stage.id);
    const mark = view.stages?.[stage.id];
    return `<div style="display:flex;justify-content:space-between;gap:8px;font-size:.78rem;color:${done ? '#f4fff9' : '#9bb8b0'}"><span>${done ? '●' : '○'} ${academyEsc(materialReadinessStageLabel(stage.id, view.stockReserved && stage.id === 'order'))}</span><span>${mark?.at ? academyEsc(String(mark.at).slice(0, 10)) : ''}</span></div>`;
  }).join('');
  const who = view.responsibleId && typeof getUser === 'function' ? (getUser(view.responsibleId)?.name || '') : '';
  return `<div class="project-feed-services" data-material-tracker="open" style="display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:10px;background:rgba(6,28,32,.72);border:1px solid rgba(143,208,180,.35)">
    ${chip}
    <div style="color:#8FD0B4;font-size:.75rem">Подготовка материала · ${academyEsc(who || 'ответственный не назначен')}</div>
    ${stages}
    <label style="font-size:.75rem;color:#c9e7dc">Дата готовности<input id="mr-ready" type="date" value="${academyEsc(view.readyDate || '')}" style="display:block;width:100%;min-height:40px"></label>
    <label style="font-size:.75rem;color:#c9e7dc">Поставщик<input id="mr-supplier" value="${academyEsc(view.supplier || '')}" style="display:block;width:100%;min-height:40px"></label>
    <label style="font-size:.75rem;color:#c9e7dc">Заказ / PO<input id="mr-po" value="${academyEsc(view.po || '')}" style="display:block;width:100%;min-height:40px"></label>
    <label style="font-size:.75rem;color:#c9e7dc">Стоимость<input id="mr-cost" inputmode="decimal" value="${academyEsc(view.cost || '')}" style="display:block;width:100%;min-height:40px"></label>
    <label style="font-size:.75rem;color:#c9e7dc">ETA<input id="mr-eta" type="date" value="${academyEsc(view.eta || '')}" style="display:block;width:100%;min-height:40px"></label>
    <label style="font-size:.75rem;color:#c9e7dc">Трек-номер<input id="mr-tracking" value="${academyEsc(view.tracking || '')}" style="display:block;width:100%;min-height:40px"></label>
    <label style="font-size:.75rem;color:#c9e7dc">Принято, кол-во<input id="mr-qty" inputmode="decimal" value="${academyEsc(view.receivedQty || '')}" style="display:block;width:100%;min-height:40px"></label>
    ${view.clientDraft ? `<div data-material-draft style="font-size:.75rem;color:#ffe7a3">${academyEsc(view.clientDraft)}</div>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" class="btn-ghost" onclick="materialReadinessSaveFields('${o.id}')">Сохранить</button>
      ${view.stage !== 'ready' ? `<button type="button" class="btn-primary" onclick="materialReadinessAdvance('${o.id}')">Закрыть этап</button>` : ''}
    </div>
    ${materialReadinessGuardHtml(o)}
  </div>`;
}
function materialReadinessSettingsHtml() {
  if (typeof currentUser !== 'function' || currentUser()?.role !== 'owner') return '';
  const s = materialReadinessSettings();
  return `<div class="text-sm" data-material-settings style="margin-top:8px">
    <label><input type="checkbox" ${s.enabled ? 'checked' : ''} onchange="materialReadinessSetEnabled(this.checked)"> Подготовка материала после аванса</label>
    <label style="display:block;margin-top:4px"><input type="checkbox" ${s.notifyManager ? 'checked' : ''} onchange="materialReadinessSetNotify(this.checked)"> Уведомлять менеджера о смене этапа</label>
    <div class="text-xs text-gray-500">Автозапуск и запрет раннего монтажа выключены, пока галочка снята. Сообщения клиенту из этого трекера не уходят.</div>
  </div>`;
}
function materialReadinessSetEnabled(on) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.materialReadiness = { ...(db.settings.materialReadiness || {}), enabled: !!on };
  save(); render();
}
function materialReadinessSetNotify(on) {
  if (currentUser()?.role !== 'owner') return;
  db.settings.materialReadiness = { ...(db.settings.materialReadiness || {}), notifyManager: !!on };
  save(); render();
}
function crmShellMaterialsWait(user) {
  const today = typeof localDateKey === 'function' ? localDateKey(new Date()) : '';
  const orders = typeof crmShellOrders === 'function' ? crmShellOrders(user) : (db.orders || []);
  const rows = orders.filter(order => order?.materialReadiness && order.materialReadiness.stage !== 'ready').map(order => {
    const tracker = order.materialReadiness;
    const eta = materialReadinessDateKey(tracker.eta || tracker.readyDate);
    const client = typeof getClient === 'function' ? getClient(order.clientId) : null;
    return {
      id: order.id,
      number: order.number || '',
      client: client?.name || 'Клиент',
      stage: materialReadinessStageLabel(tracker.stage, tracker.stockReserved),
      eta,
      daysLate: materialReadinessDaysLate(eta, today),
      late: !!tracker.late,
      progress: materialReadinessProgress(tracker),
      installAt: order.installationAt || '',
    };
  }).sort((a, b) => b.daysLate - a.daysLate || String(a.eta).localeCompare(String(b.eta)));
  return { user: typeof crmShellUser === 'function' ? crmShellUser(user) : user, enabled: materialReadinessSettings().enabled, rows };
}

/** Item 18 stays off until the owner turns it on. A return is a new movement, never a deleted write-off. */
function warehouseReturnOn() {
  return db.settings?.automations?.warehouseReturn === true;
}
function warehouseReturnProjectFilm(o, reason) {
  if (!warehouseReturnOn() || !o || o._inventoryReturnedAt) return null;
  const log = Array.isArray(o._inventoryLog) ? o._inventoryLog : [];
  if (!log.length) return null;
  const at = new Date().toISOString();
  log.forEach(entry => {
    const roll = (db.inventory || []).find(item => item.id === entry.rollId);
    if (!roll || !(Number(entry.lengthM) > 0)) return;
    roll.remainingLengthM = Number((Number(roll.remainingLengthM) + Number(entry.lengthM)).toFixed(6));
    if (typeof recordInventoryMovement === 'function') {
      recordInventoryMovement({ at, kind: 'film', itemId: roll.id, itemName: entry.catId || roll.id, direction: 'receipt', qty: entry.lengthM, unit: 'м', orderId: o.id, materialCost: entry.materialCost, reason });
    }
  });
  o._inventoryReturnedAt = at;
  o.timeline = o.timeline || [];
  o.timeline.push({ at, key: 'inventory_returned', by: state.currentUserId || null, note: reason });
  return log;
}
function warehouseReissueProjectFilm(o) {
  if (!warehouseReturnOn() || !o?._inventoryReturnedAt) return null;
  delete o._inventoryReturnedAt;
  o._inventoryDeducted = false;
  delete o._historyFilmIssuedAt;
  return typeof historyIssueFilm === 'function' ? historyIssueFilm(o, o.installationDoneAt || o.installationAt || '') : null;
}
