// «Создать событие» в проекте (Owner, 2026-12-28, voice): «в рамках проекта… должно быть создать событие…
// и выбрать список событий, которые он хочет по этому проекту. Консультация, доп. метраж, либо рекламация».
//
// Composed into the legacy page by composeProductionHtml(), so only top-level functions live here. The window
// only chooses the type: a consultation, a measurement and an installation open the forms the project already
// has, a claim opens the one claim form. New here is only the additional measurement (order.extraMeasurements):
// a second trip to the same project that touches neither the first measurement's date nor the project's stage.

/** The types in the order of the work. The colours are the calendar's own (CALENDAR_KIND_COLORS). */
function projectEventTypes() {
  return [
    { id: 'consultation', title: 'Консультация', color: '#3b82f6', hint: 'Встреча или звонок с клиентом: кто и когда.' },
    { id: 'measure', title: 'Замер', color: '#f5b82e', hint: 'Основной замер проекта. Можно назначить или перенести.' },
    { id: 'extra', title: 'Доп. замер', color: '#f5b82e', hint: 'Ещё один выезд. Дата основного замера и этап не меняются.' },
    { id: 'install', title: 'Монтаж', color: '#22c55e', hint: 'Бригада, дата и время по каждой услуге.' },
    { id: 'complaint', title: 'Рекламация', color: '#ef4444', hint: 'Попадёт в раздел «Рекламации». Дату выезда назначают там же.' },
  ];
}
function projectEventAllowed(o, u = currentUser()) {
  return !!o && !!u && (u.role === 'owner' || u.role === 'manager') && orderUserCanSeeMoney(o, u);
}
function projectExtraMeasures(o) {
  return (Array.isArray(o?.extraMeasurements) ? o.extraMeasurements : []).filter(visit => visit && visit.at && !visit.cancelledAt);
}
function projectEventHead(o) {
  return [o.number, getClient(o.clientId)?.name].filter(Boolean).join(' · ');
}
function projectEventOpen(oid) {
  const o = getOrder(oid);
  if (!projectEventAllowed(o)) return;
  const id = jsQuote(o.id);
  const booked = projectExtraMeasures(o).slice().sort((a, b) => String(a.at).localeCompare(String(b.at)));
  state.modal = `
  <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content workspace-modal p-6" data-project-event-window>
      <h3 class="font-semibold text-lg mb-1">Создать событие</h3>
      <p class="text-sm text-gray-500 mb-3">${academyEsc(projectEventHead(o))}</p>
      <div class="measure-paths">
        ${projectEventTypes().map(type => `<button type="button" class="measure-path" data-event-type="${type.id}" style="border-left:5px solid ${type.color}" onclick="projectEventPick('${id}','${type.id}')"><b>${type.title}</b><span>${type.hint}</span></button>`).join('')}
      </div>
      ${booked.length ? `<div class="mt-2" data-extra-measures>
        <div class="font-semibold text-sm mb-1">Назначенные доп. замеры</div>
        ${booked.map(visit => `<div class="flex flex-wrap items-center gap-2 py-1" data-extra-measure="${academyEsc(visit.id)}">
          <span class="text-sm" style="flex:1 1 12rem">${academyEsc([fmtDateTime(visit.at), getUser(visit.measurerId)?.name, visit.note].filter(Boolean).join(' · '))}</span>
          <button type="button" class="btn-ghost text-sm" onclick="projectExtraMeasurePrompt('${id}','${jsQuote(visit.id)}')">Изменить</button>
          <button type="button" class="btn-ghost text-sm" onclick="projectExtraMeasureCancel('${id}','${jsQuote(visit.id)}')">Отменить</button>
        </div>`).join('')}
      </div>` : ''}
      <div class="flex gap-2 mt-4 justify-end"><button type="button" class="btn-ghost" onclick="closeModal()">Закрыть</button></div>
    </div>
  </div>`;
  render();
}
/** Opens the form of the chosen type. The calendar's own window calls it too, with the project chosen there. */
function projectEventPick(oid, type, day = '') {
  const o = getOrder(oid);
  if (!projectEventAllowed(o)) return false;
  closeModal();
  if (type === 'consultation') scheduleConsultationPrompt(o.id);
  else if (type === 'measure') scheduleMeasurementPrompt(o.id);
  else if (type === 'extra') projectExtraMeasurePrompt(o.id);
  else if (type === 'install') scheduleInstallationPrompt(o.id);
  else if (type === 'complaint') claimOpenCreate(o.id);
  else return false;
  // From the calendar the day the person stood on is already in the form; a day booked before stays as it is.
  if (/^\d{4}-\d{2}-\d{2}$/.test(day) && typeof state.modal === 'string') state.modal = state.modal.replace(/(id="[cmx]sch-date" value=")(")/, `$1${day}$2`);
  return true;
}

function projectExtraMeasurePrompt(oid, visitId = '') {
  if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return;
  const o = getOrder(oid);
  if (!projectEventAllowed(o)) return;
  const visit = projectExtraMeasures(o).find(item => item.id === visitId) || null;
  const chosen = visit?.measurerId || o.measurerId || defaultMeasurerId();
  const opts = usersByRole('measurer').map(m => `<option value="${academyEsc(m.id)}" ${chosen === m.id ? 'selected' : ''}>${academyEsc(m.name)}</option>`).join('');
  state.modal = `
  <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
    <div class="modal-content workspace-modal p-6" data-extra-measure-form>
      <h3 class="font-semibold text-lg mb-1">${visit ? 'Доп. замер: изменить' : 'Назначить доп. замер'}</h3>
      <p class="text-sm text-gray-500 mb-3">${academyEsc(projectEventHead(o))}</p>
      ${orderAddress(o) ? '' : `<div class="rounded-lg border border-amber-300 bg-amber-50 p-3 mb-3" data-measure-address-required>
        <label class="font-semibold text-amber-900" for="msch-address">Адрес объекта — без него замер не назначить</label>
        <input id="msch-address" placeholder="Улица, дом, город, CA, zip" autocomplete="street-address">
      </div>`}
      <label for="xsch-measurer">Замерщик</label>
      <select id="xsch-measurer">${opts}</select>
      ${scheduleDateTimeHtml('xsch', visit?.at, 'Когда доп. замер')}
      <label for="xsch-note">Что замерить</label>
      <textarea id="xsch-note" rows="2" maxlength="500" placeholder="Например: два окна на втором этаже">${academyEsc(visit?.note || '')}</textarea>
      <p class="text-xs text-gray-500 mt-2">Появится в календаре жёлтым, как замер. Клиенту ничего не уходит.</p>
      <div class="flex gap-2 mt-4 justify-end">
        <button type="button" class="btn-ghost" onclick="closeModal()">Отмена</button>
        <button type="button" class="btn-primary" onclick="projectExtraMeasureSave('${jsQuote(o.id)}','${jsQuote(visit?.id || '')}')">Сохранить</button>
      </div>
    </div>
  </div>`;
  render();
}
function projectExtraMeasureLog(o, key, text) {
  o.timeline = o.timeline || [];
  o.timeline.push({ at: new Date().toISOString(), key, by: state.currentUserId, note: text });
}
function projectExtraMeasureSave(oid, visitId = '') {
  const o = getOrder(oid);
  if (!projectEventAllowed(o)) return;
  const at = scheduleReadDateTime('xsch', 'доп. замера');
  if (!at) return;
  if (!measurementAddressReady(o)) return;
  const measurerId = document.getElementById('xsch-measurer')?.value || defaultMeasurerId() || '';
  if (!measurerId) return alert('В команде нет замерщика. Добавьте его в разделе «Команда».');
  const note = String(document.getElementById('xsch-note')?.value || '').trim().slice(0, 500);
  const now = new Date().toISOString();
  const visit = projectExtraMeasures(o).find(item => item.id === visitId);
  if (visitId && !visit) return alert('Этот доп. замер уже отменён.');
  if (visit) Object.assign(visit, { at, measurerId, note, updatedAt: now, updatedBy: state.currentUserId });
  else {
    o.extraMeasurements = Array.isArray(o.extraMeasurements) ? o.extraMeasurements : [];
    o.extraMeasurements.push({ id: 'xm_' + uid(), at, measurerId, note, createdAt: now, createdBy: state.currentUserId });
  }
  projectExtraMeasureLog(o, 'extra_measurement_booked', `${visit ? 'Доп. замер изменён' : 'Назначен доп. замер'}: ${[fmtDateTime(at), getUser(measurerId)?.name].filter(Boolean).join(', ')}`);
  save();
  closeModal();
  render();
}
function projectExtraMeasureCancel(oid, visitId) {
  if (typeof projectEditBlocked === 'function' && projectEditBlocked(oid)) return;
  const o = getOrder(oid);
  if (!projectEventAllowed(o)) return;
  const visit = projectExtraMeasures(o).find(item => item.id === visitId);
  if (!visit || !confirm(`Отменить доп. замер ${fmtDateTime(visit.at)}?`)) return;
  visit.cancelledAt = new Date().toISOString();
  visit.cancelledBy = state.currentUserId;
  projectExtraMeasureLog(o, 'extra_measurement_cancelled', `Доп. замер ${fmtDateTime(visit.at)} отменён`);
  save();
  projectEventOpen(oid);
}

/** The measurer of an additional trip opens the project the same way as the measurer of the first one. */
function orderUserCanMeasure(order, user = currentUser()) {
  return !!order && !!user && (typeof userHasRole === 'function' ? userHasRole(user, 'measurer') : user.role === 'measurer')
    && (order.measurerId === user.id || projectExtraMeasures(order).some(visit => visit.measurerId === user.id));
}
